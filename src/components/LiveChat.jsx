// src/components/LiveChat.jsx
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { EMMA_SYSTEM_INSTRUCTIONS } from '../config/emmaSystemPrompt';
import './LiveChat.css';
import { useAudioStream } from '../hooks/useAudioStream';
import { AudioPlayer } from '../utils/AudioPlayer';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import {
  fetchPublishedRecipesCatalog,
  buildPublishedRecipesPromptSection,
} from '../utils/emmaRecipeContext';

const LIVE_AUDIO_TOKENS_PER_MIN = 0.1;

const formatElapsedTime = (totalSeconds) => {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

const LiveChat = ({
  recipeContext = null,
  chatContext = null,
  publishedRecipesContext = null,
  mealPlanContext = null,
  tools = null,
  onToolCall = null,
  onTranscriptTurn = null,
  autoStart = false,
  preConfirmed = false,
  compact = false,
}) => {
  // 1. ALL HOOKS MUST LIVE AT THE VERY TOP!
  const [isLive, setIsLive] = useState(false);
  const [status, setStatus] = useState('Disconnected');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [sessionTokensSpent, setSessionTokensSpent] = useState(0);
  const [autoPublishedCatalogText, setAutoPublishedCatalogText] = useState('');
  const { user, spendToken, confirmTokenUsage, promptPurchaseTokens } = useAuth();
  const isFreeMealPlannerLive = Boolean(
    mealPlanContext &&
      (user?.is_admin ||
        (user?.account_tier === 'premium' && user?.tier_privileges?.premium_free_meal_planner !== false))
  );
  const liveOveragePaidRef = useRef(false);
  const { startRecording, stopRecording, audioError } = useAudioStream();

  const wsRef = useRef(null);
  const playerRef = useRef(null);
  const consumedPreConfirmRef = useRef(false);
  const onToolCallRef = useRef(onToolCall);
  const onTranscriptTurnRef = useRef(onTranscriptTurn);
  const spendTokenRef = useRef(spendToken);
  const stopRecordingRef = useRef(stopRecording);
  const pendingInputTranscriptRef = useRef('');
  const pendingOutputTranscriptRef = useRef('');

  useEffect(() => {
    onToolCallRef.current = onToolCall;
  }, [onToolCall]);

  useEffect(() => {
    onTranscriptTurnRef.current = onTranscriptTurn;
  }, [onTranscriptTurn]);

  const flushTranscriptRole = useCallback((role) => {
    const ref = role === 'user' ? pendingInputTranscriptRef : pendingOutputTranscriptRef;
    const text = ref.current.trim();
    if (!text) return;
    ref.current = '';
    if (typeof onTranscriptTurnRef.current === 'function') {
      onTranscriptTurnRef.current({ role, text });
    }
  }, []);

  const flushAllTranscripts = useCallback(() => {
    flushTranscriptRole('user');
    flushTranscriptRole('model');
  }, [flushTranscriptRole]);

  useEffect(() => {
    spendTokenRef.current = spendToken;
  }, [spendToken]);

  useEffect(() => {
    stopRecordingRef.current = stopRecording;
  }, [stopRecording]);

  useEffect(() => {
    if (publishedRecipesContext !== null || mealPlanContext !== null) {
      return undefined;
    }
    let active = true;
    fetchPublishedRecipesCatalog(false, user?.id).then((catalog) => {
      if (active && Array.isArray(catalog) && catalog.length > 0) {
        setAutoPublishedCatalogText(
          buildPublishedRecipesPromptSection(catalog, 150, {
            vocalMode: true,
            currentUser: user,
          })
        );
      }
    });
    return () => {
      active = false;
    };
  }, [publishedRecipesContext, mealPlanContext, user]);

  // Ensure microphone and WebSocket close cleanly if the inline Live Chat panel unmounts
  useEffect(() => {
    return () => {
      flushAllTranscripts();
      stopRecording();
      if (
        wsRef.current &&
        (wsRef.current.readyState === WebSocket.OPEN ||
          wsRef.current.readyState === WebSocket.CONNECTING)
      ) {
        wsRef.current.close();
      }
      playerRef.current?.stop();
    };
  }, [stopRecording, flushAllTranscripts]);

  // Metered per-minute billing & live elapsed timer while audio session is active
  useEffect(() => {
    if (!isLive) return undefined;

    const timerInterval = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);

    const billingInterval = isFreeMealPlannerLive
      ? setInterval(async () => {
          if (user?.is_admin) return;
          if (!liveOveragePaidRef.current) {
            try {
              const minRes = await api.aiLogLiveMinute();
              if (minRes?.success && Number(minRes.remainingMinutes ?? 1) <= 0) {
                stopRecordingRef.current();
                if (
                  wsRef.current &&
                  (wsRef.current.readyState === WebSocket.OPEN ||
                    wsRef.current.readyState === WebSocket.CONNECTING)
                ) {
                  wsRef.current.close();
                }
                playerRef.current?.stop();
                setIsLive(false);
                setStatus('Daily free Live Audio allowance reached (15 min/day). Restart to continue with tokens.');
              }
            } catch {
              // Non-fatal heartbeat failure
            }
          } else {
            const res = await spendTokenRef.current(LIVE_AUDIO_TOKENS_PER_MIN, {
              actionLabel: 'Live Audio Minute with Emma',
              skipConfirm: true,
            });
            if (res?.success) {
              setSessionTokensSpent((prev) => Number((prev + LIVE_AUDIO_TOKENS_PER_MIN).toFixed(2)));
            } else {
              stopRecordingRef.current();
              if (
                wsRef.current &&
                (wsRef.current.readyState === WebSocket.OPEN ||
                  wsRef.current.readyState === WebSocket.CONNECTING)
              ) {
                wsRef.current.close();
              }
              playerRef.current?.stop();
              setIsLive(false);
              setStatus('Session paused — out of tokens! Top up to keep chatting.');
            }
          }
        }, 60000)
      : setInterval(async () => {
          const res = await spendTokenRef.current(LIVE_AUDIO_TOKENS_PER_MIN, {
            actionLabel: 'Live Audio Minute with Emma',
            skipConfirm: true,
          });

          if (res?.success) {
            setSessionTokensSpent((prev) => Number((prev + LIVE_AUDIO_TOKENS_PER_MIN).toFixed(2)));
          } else {
            // Out of tokens mid-session: cleanly shut down the live audio connection
            stopRecordingRef.current();
            if (
              wsRef.current &&
              (wsRef.current.readyState === WebSocket.OPEN ||
                wsRef.current.readyState === WebSocket.CONNECTING)
            ) {
              wsRef.current.close();
            }
            playerRef.current?.stop();
            setIsLive(false);
            setStatus('Session paused — out of tokens! Top up to keep chatting.');
          }
        }, 60000);

    return () => {
      clearInterval(timerInterval);
      if (billingInterval) clearInterval(billingInterval);
    };
  }, [isLive, isFreeMealPlannerLive, user?.is_admin]);

  // 2. ONE BEAUTIFUL, UNIFIED FUNCTION
  const startLiveSession = async () => {
    liveOveragePaidRef.current = false;
    if (!isFreeMealPlannerLive) {
      // THE BOUNCER: check for at least 1 minute (0.10 tokens)
      if (Number(user?.generation_tokens ?? 0) < LIVE_AUDIO_TOKENS_PER_MIN) {
        setStatus('Skint! You need at least 0.10 tokens to start Live Audio.');
        await promptPurchaseTokens(LIVE_AUDIO_TOKENS_PER_MIN, 'Live Audio Session with Emma (0.10 Tokens/min)');
        return;
      }

      setStatus('Consulting the ledger...');

      // THE TOLLBOOTH: always confirm and deduct first minute (0.10 tokens) before going live
      const tokenResult = await spendToken(LIVE_AUDIO_TOKENS_PER_MIN, {
        actionLabel: 'Live Audio with Emma (0.10 Tokens/min)',
        skipConfirm: Boolean(preConfirmed && !consumedPreConfirmRef.current),
      });

      if (tokenResult?.cancelled) {
        setStatus('Disconnected');
        return;
      }

      if (!tokenResult?.success) {
        setStatus(`Cheeky! The till wouldn't open: ${tokenResult?.message || 'Unable to verify tokens.'}`);
        return;
      }

      setSessionTokensSpent(LIVE_AUDIO_TOKENS_PER_MIN);
    } else {
      setSessionTokensSpent(0);
    }

    consumedPreConfirmRef.current = true;
    setElapsedSeconds(0);
    setStatus('Connecting to Emma...');

    try {
      let resolvedPublishedText = publishedRecipesContext || autoPublishedCatalogText || '';
      if (!resolvedPublishedText && !mealPlanContext) {
        const catalog = await fetchPublishedRecipesCatalog(false, user?.id);
        resolvedPublishedText = buildPublishedRecipesPromptSection(catalog, 150, {
          vocalMode: true,
          currentUser: user,
        });
      }

      let tokenRes;
      try {
        tokenRes = await api.aiGetLiveToken(
          isFreeMealPlannerLive
            ? { purpose: 'meal_planner_live', confirm_token_fallback: liveOveragePaidRef.current }
            : {}
        );
      } catch (tokErr) {
        if (tokErr?.status === 429 && tokErr?.data?.code === 'DAILY_LIMIT_REACHED') {
          const confirmed = await confirmTokenUsage(
            LIVE_AUDIO_TOKENS_PER_MIN,
            tokErr.data.message || 'Daily 15-min free Meal Planner Live Audio limit reached (0.10 Tokens/min)'
          );
          if (!confirmed) {
            setStatus('Disconnected');
            return;
          }
          const overageTokenRes = await spendToken(LIVE_AUDIO_TOKENS_PER_MIN, {
            actionLabel: 'Meal Planner Live Audio (0.10 Tokens/min)',
            skipConfirm: true,
          });
          if (!overageTokenRes?.success) {
            setStatus('Disconnected');
            return;
          }
          liveOveragePaidRef.current = true;
          setSessionTokensSpent(LIVE_AUDIO_TOKENS_PER_MIN);
          tokenRes = await api.aiGetLiveToken({
            purpose: 'meal_planner_live',
            confirm_token_fallback: true,
          });
        } else {
          throw tokErr;
        }
      }

      if (isFreeMealPlannerLive && !liveOveragePaidRef.current && !user?.is_admin) {
        api.aiLogLiveMinute().catch(() => {});
      }

      if (!tokenRes?.token) {
        throw new Error(tokenRes?.message || 'Could not obtain a live audio session token.');
      }

      const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(tokenRes.token)}`;
      wsRef.current = new WebSocket(wsUrl);

      // WEBSOCKET EVENT: ON OPEN
      wsRef.current.onopen = () => {
        setStatus('Negotiating with the server...');

        playerRef.current = new AudioPlayer();
        let finalInstructions = EMMA_SYSTEM_INSTRUCTIONS;
        if (user?.allergies) {
          finalInstructions += `\n\nCRITICAL ALLERGY & SAFETY RESTRICTION (MANDATORY): The user has the following food allergies or sensitivities saved in their profile: ${user.allergies}. NEVER suggest or include any of these allergens or hidden derivatives in any recipe idea, substitution, or meal recommendation.`;
        }
        if (user?.dietary_preferences) {
          finalInstructions += `\n\nUSER PERSONAL DIETARY PREFERENCES (AUTO-APPLY): The user has the following ongoing dietary preferences saved in their profile: ${user.dietary_preferences}. Automatically honor these includes, exclusions, and cooking/flavor preferences in every recipe idea, substitution, or meal recommendation unless they explicitly ask otherwise.`;
        }
        if (mealPlanContext) {
          finalInstructions += `\n\n${mealPlanContext}`;
        } else if (resolvedPublishedText) {
          finalInstructions += resolvedPublishedText;
        }
        if (recipeContext) {
          finalInstructions += `\n\nCURRENT CONTEXT: The user is currently looking at a recipe with the following details: "${recipeContext}". If they ask a specific cooking question, assume it relates to this dish.`;
        }
        if (chatContext) {
          finalInstructions += `\n\nCURRENT CHAT CONVERSATION CONTEXT:\nYou and the user have been having the following conversation in text chat. Use this entire context (including any recipes, ingredients, nutritional questions, or reference documents discussed) to seamlessly continue the conversation out loud:\n${chatContext}`;
        }
        if (tokenRes?.adminContext) {
          finalInstructions += `\n\n${tokenRes.adminContext}`;
        }

        const setupConfig = {
          model: 'models/gemini-3.1-flash-live-preview',
          systemInstruction: {
            parts: [{ text: finalInstructions }],
          },
          generationConfig: {
            responseModalities: ['AUDIO'],
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        };

        if (Array.isArray(tools) && tools.length > 0) {
          setupConfig.tools = tools;
        }

        wsRef.current.send(JSON.stringify({ setup: setupConfig }));
      };

      // WEBSOCKET EVENT: ON MESSAGE
      wsRef.current.onmessage = async (event) => {
        try {
          let responseText = event.data;
          if (event.data instanceof Blob) {
            responseText = await event.data.text();
          }
          const data = JSON.parse(responseText);

          if (data.setupComplete) {
            setStatus('Emma is listening... (Live)');
            setIsLive(true);

            startRecording((base64Audio) => {
              const audioPayload = {
                realtimeInput: {
                  audio: {
                    mimeType: 'audio/pcm;rate=16000',
                    data: base64Audio,
                  },
                },
              };

              if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                wsRef.current.send(JSON.stringify(audioPayload));
              }
            });
            return;
          }

          if (data.toolCall && Array.isArray(data.toolCall.functionCalls)) {
            const functionResponses = [];
            for (const fc of data.toolCall.functionCalls) {
              let resultPayload = { success: false, message: 'No tool handler registered.' };
              if (typeof onToolCallRef.current === 'function') {
                try {
                  resultPayload = await onToolCallRef.current(fc);
                } catch (toolErr) {
                  resultPayload = {
                    success: false,
                    message: toolErr?.message || 'Error executing meal plan update.',
                  };
                }
              }
              functionResponses.push({
                id: fc.id,
                name: fc.name,
                response: resultPayload,
              });
            }

            if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
              wsRef.current.send(
                JSON.stringify({
                  toolResponse: {
                    functionResponses,
                  },
                })
              );
            }
            return;
          }

          if (data.serverContent) {
            const sc = data.serverContent;

            if (sc.inputTranscription?.text) {
              if (pendingOutputTranscriptRef.current.trim()) {
                flushTranscriptRole('model');
              }
              pendingInputTranscriptRef.current += sc.inputTranscription.text;
            }

            if (sc.outputTranscription?.text) {
              if (pendingInputTranscriptRef.current.trim()) {
                flushTranscriptRole('user');
              }
              pendingOutputTranscriptRef.current += sc.outputTranscription.text;
            }

            if (sc.modelTurn) {
              const parts = sc.modelTurn.parts || [];
              parts.forEach((part) => {
                if (part.inlineData && part.inlineData.data) {
                  if (playerRef.current) {
                    playerRef.current.playBase64Audio(part.inlineData.data);
                  }
                }
              });
            }

            if (sc.turnComplete || sc.interrupted) {
              flushAllTranscripts();
            }
          }
        } catch (err) {
          console.error('Error parsing incoming message:', err);
        }
      };

      // WEBSOCKET EVENT: ON ERROR
      wsRef.current.onerror = (error) => {
        console.error('WebSocket encountered an error:', error);
        setStatus('Error connecting to the posh British AI.');
        cleanupSession(true);
      };

      // WEBSOCKET EVENT: ON CLOSE
      wsRef.current.onclose = (event) => {
        console.warn(`WebSocket closed. Code: ${event.code}, Reason: ${event.reason}`);
        cleanupSession();
      };
    } catch (err) {
      console.error('Failed to start live session:', err);
      setStatus('Failed to open WebSocket.');
      cleanupSession(true);
    }
  };

  const autoStartedRef = useRef(false);

  useEffect(() => {
    if (autoStart && !autoStartedRef.current) {
      autoStartedRef.current = true;
      startLiveSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

  // CLEANUP LOGIC
  const cleanupSession = (preserveErrorStatus = false) => {
    flushAllTranscripts();
    stopRecording();
    if (
      wsRef.current &&
      (wsRef.current.readyState === WebSocket.OPEN ||
        wsRef.current.readyState === WebSocket.CONNECTING)
    ) {
      wsRef.current.close();
    }
    playerRef.current?.stop();
    setIsLive(false);
    if (!preserveErrorStatus) {
      setStatus((prev) =>
        prev === 'Error connecting to the posh British AI.' || prev === 'Failed to open WebSocket.'
          ? prev
          : 'Disconnected'
      );
    }
  };

  const contextLabel = mealPlanContext
    ? '🗓️ Emma has your Meal Planner calendar & full recipe catalog loaded'
    : chatContext
      ? '🧠 Emma has your current chat conversation in memory'
      : recipeContext
        ? '🧠 Emma has this recipe in memory'
        : publishedRecipesContext || autoPublishedCatalogText
          ? '📚 Emma has the published Veggie Vault recipe catalog in memory'
          : null;

  // RENDER UI
  if (compact) {
    return (
      <div className={`live-chat-compact-bar ${isLive ? 'is-live' : ''}`}>
        <span
          className={`live-chat-compact-status ${audioError ? 'is-error' : isLive ? 'is-live' : ''}`}
        >
          {audioError ? `⚠️ ${audioError}` : isLive ? `🔴 ${status}` : `🎙️ ${status}`}
        </span>
        <div className={`live-chat-compact-controls ${isLive ? 'is-live' : ''}`}>
          <span>⏱️ {formatElapsedTime(elapsedSeconds)}</span>
          <span>🪙 {sessionTokensSpent.toFixed(2)} tok</span>
          <button
            type="button"
            onClick={isLive ? () => cleanupSession() : startLiveSession}
            style={{
              padding: '0.26rem 0.65rem',
              fontSize: '0.76rem',
              fontWeight: 700,
              backgroundColor: isLive ? '#d9534f' : '#38a169',
              color: '#ffffff',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
            }}
          >
            {isLive ? 'End' : 'Start'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="live-chat-full-wrap">
      <h2>The Veggie Vault — Live Audio Mode</h2>
      <p className="live-chat-full-sub">
        Metered rate: <strong>0.10 tokens/min</strong> (0.10 tokens charged on start, then every 60s).
      </p>

      {contextLabel && (
        <div className="live-chat-context-pill">
          {contextLabel}
        </div>
      )}

      <p className={`live-chat-full-status ${audioError ? 'is-error' : ''}`}>
        Status: <strong>{audioError || status}</strong>
      </p>

      {(isLive || sessionTokensSpent > 0) && (
        <div className={`live-chat-session-pill ${isLive ? 'is-live' : ''}`}>
          <span>{isLive ? '🔴 LIVE' : 'Session Ended'}</span>
          <span>⏱️ {formatElapsedTime(elapsedSeconds)}</span>
          <span>🪙 {sessionTokensSpent.toFixed(2)} tokens used</span>
        </div>
      )}

      <div>
        <button
          type="button"
          onClick={isLive ? () => cleanupSession() : startLiveSession}
          style={{
            padding: '12px 24px',
            fontSize: '16px',
            fontWeight: 'bold',
            backgroundColor: isLive ? '#d9534f' : '#5cb85c',
            color: 'white',
            border: 'none',
            borderRadius: '8px',
            cursor: 'pointer',
            boxShadow: '0 4px 6px rgba(0,0,0,0.1)',
          }}
        >
          {isLive ? 'End Live Audio Chat' : '🎙️ Chat Live with Emma (0.10 Tokens / min)'}
        </button>
      </div>
      <p className="live-chat-full-note">
        Billed by usage at 0.10 tokens per minute (1 token = 10 mins).
      </p>
    </div>
  );
};

export default LiveChat;
