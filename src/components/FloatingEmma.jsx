// src/components/FloatingEmma.jsx
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useEmmaSuggestionsVisibility } from '../hooks/useEmmaSuggestionsVisibility';
import { api } from '../services/api';
import { sendChatMessage } from '../services/geminiApi';
import { getSystemInstructions } from '../utils/promptBuilder';
import { tryAnswerNutritionFromUsda } from '../utils/emmaUsdaQa';
import {
  fetchPublishedRecipesCatalog,
  buildPublishedRecipesPromptSection,
  buildMealPlannerEmmaSystemPrompt,
  extractMealPlanActions,
} from '../utils/emmaRecipeContext';
import {
  getPageMeta,
  buildFloatingEmmaPageContext,
} from '../utils/emmaSiteContext';
import EmmaMarkdown from './EmmaMarkdown';
import RecipeIdeaActions from './RecipeIdeaActions';
import VoiceDictationButton from './VoiceDictationButton';
import LiveChat from './LiveChat';
import { extractRecipeIdeas } from '../utils/recipeIdeas';
import { useEmmaVoice } from '../hooks/useEmmaVoice';
import './FloatingEmma.css';

const STORAGE_UI_STATE_KEY = 'vault_floating_emma_ui_state';

const HIDE_ON_PREFIXES = [
  '/engine',
  '/login',
  '/register',
  '/verify-email',
  '/forgot-password',
  '/reset-password',
];

const DEFAULT_PREFS = {
  oilFree: true,
  glutenFree: false,
  sugarFree: true,
};

export default function FloatingEmma() {
  const { user, confirmTokenUsage, promptPurchaseTokens, syncTokenBalance } = useAuth();
  const { pathname } = useLocation();
  const { speechState, activeKey, handleSpeak, stopSpeech } = useEmmaVoice();

  const [uiState, setUiState] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_UI_STATE_KEY);
      if (saved === 'open' || saved === 'minimized' || saved === 'hidden') return saved;
    } catch {
      // Ignore storage failures
    }
    return 'minimized';
  });
  const [isExpanded, setIsExpanded] = useState(false);
  const [chatHistory, setChatHistory] = useState([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showLiveAudio, setShowLiveAudio] = useState(false);
  const [showSuggestions, toggleSuggestions] = useEmmaSuggestionsVisibility();

  const [publishedCatalog, setPublishedCatalog] = useState([]);
  const [currentRecipe, setCurrentRecipe] = useState(null);

  const drawerRef = useRef(null);
  const inputRef = useRef(null);
  const messagesContainerRef = useRef(null);
  const latestModelMsgRef = useRef(null);

  const shouldHideWidget =
    !user || HIDE_ON_PREFIXES.some((prefix) => pathname.startsWith(prefix));

  const pageMeta = useMemo(() => getPageMeta(pathname, currentRecipe), [pathname, currentRecipe]);
  const currentUserName = user?.username || 'Love';

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_UI_STATE_KEY, uiState);
    } catch {
      // Ignore storage failures
    }
  }, [uiState]);

  // Minimize Emma when clicking or tapping outside the open chat drawer
  useEffect(() => {
    if (uiState !== 'open') return undefined;
    const handleOutsideTap = (e) => {
      if (e.target?.closest?.('[data-open-emma-trigger]')) return;
      if (drawerRef.current && !drawerRef.current.contains(e.target)) {
        setUiState('minimized');
      }
    };
    document.addEventListener('mousedown', handleOutsideTap);
    document.addEventListener('touchstart', handleOutsideTap, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutsideTap);
      document.removeEventListener('touchstart', handleOutsideTap);
    };
  }, [uiState]);

  // Allow any page/button to open Floating Emma (optionally prefilling a prompt)
  useEffect(() => {
    const handleOpenEmma = (e) => {
      const prompt = e?.detail?.prompt;
      setUiState('open');
      if (typeof prompt === 'string' && prompt.trim()) {
        setInputText(prompt);
      }
      setTimeout(() => {
        inputRef.current?.focus();
      }, 80);
    };
    window.addEventListener('veggie-vault:open-emma', handleOpenEmma);
    return () => window.removeEventListener('veggie-vault:open-emma', handleOpenEmma);
  }, []);

  useEffect(() => {
    if (uiState !== 'open' || shouldHideWidget) return;
    let active = true;
    fetchPublishedRecipesCatalog(false, user?.id).then((catalog) => {
      if (active && Array.isArray(catalog)) {
        setPublishedCatalog(catalog);
      }
    });
    return () => {
      active = false;
    };
  }, [uiState, shouldHideWidget, user?.id]);

  // Load current recipe details when viewing /recipe/:id so Emma knows the dish
  useEffect(() => {
    if (shouldHideWidget || !pathname.startsWith('/recipe/')) {
      setCurrentRecipe(null);
      return;
    }
    const recipeId = pathname.split('/recipe/')[1]?.split('/')[0];
    if (!recipeId) return;

    let active = true;
    api
      .getRecipesById(recipeId)
      .then((res) => {
        if (active && res && !res.error) {
          setCurrentRecipe(res);
        }
      })
      .catch(() => {
        // Non-blocking context fetch
      });
    return () => {
      active = false;
    };
  }, [pathname, shouldHideWidget]);

  // Auto-expand textarea height to keep all typed/dictated text visible
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [inputText, uiState]);

  useEffect(() => {
    if (uiState !== 'open') return;
    const container = messagesContainerRef.current;
    if (!container) return;

    const lastMsg = chatHistory[chatHistory.length - 1];
    if (lastMsg?.role === 'model' && !isLoading && latestModelMsgRef.current) {
      const containerRect = container.getBoundingClientRect();
      const targetRect = latestModelMsgRef.current.getBoundingClientRect();
      const targetTop = container.scrollTop + (targetRect.top - containerRect.top) - 10;
      container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
      return;
    }

    container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
  }, [chatHistory, isLoading, showLiveAudio, uiState]);

  const quickPrompts = useMemo(() => {
    if (pathname === '/') {
      return [
        'Find me a quick oil-free dinner on the site',
        'How do I filter recipes by chefs I follow?',
        'Where do I create a new recipe or Masterpiece?',
      ];
    }
    if (pathname.startsWith('/recipe/')) {
      return [
        'How can I adapt this recipe or swap an ingredient?',
        'Give me the key nutrition highlights of this dish',
        'How do I add this to my Meal Planner?',
      ];
    }
    if (pathname.startsWith('/meal-planner')) {
      return [
        'How do I sync my Wellness targets here?',
        'Suggest published Vault recipes for my week',
      ];
    }
    if (pathname.startsWith('/favorites')) {
      return [
        'How do I organize drafts, variants, and stories in Your Vault?',
        'How do I manage chefs I follow?',
      ];
    }
    if (pathname.startsWith('/privacy-policy')) {
      return [
        'Summarize how my account and recipe data are handled',
        'How do I update my email or password?',
      ];
    }
    if (pathname.startsWith('/sitemap')) {
      return [
        'Help me find a specific page or recipe on the site',
        'Where do I open Flavor Forge or Meal Planner?',
      ];
    }
    if (pathname.startsWith('/contact')) {
      return [
        'How do I contact The Veggie Vault team?',
        'Where can I get help with my account or tokens?',
      ];
    }
    return [
      'What can I do on this page?',
      'Find me a cozy WFPB recipe in the Vault',
      'Explain how tokens & Flavor Forge work',
    ];
  }, [pathname]);

  if (shouldHideWidget) {
    return null;
  }

  const buildChatContextForLive = () => {
    if (!Array.isArray(chatHistory) || chatHistory.length === 0) return null;
    const recent = chatHistory.slice(-6).map((msg) => {
      const text = (msg.parts?.[0]?.text || msg.displayParts?.userText || '').trim();
      const clipped = text.length > 1000 ? `${text.slice(0, 1000)}...` : text;
      return `${msg.role === 'user' ? currentUserName : 'Emma'}: ${clipped}`;
    });
    const pageCtx = buildFloatingEmmaPageContext({
      pathname,
      currentRecipe,
      assistantMode: 'helper',
    });
    return `${pageCtx}\n\nConversation Transcript:\n${recent.join('\n\n')}`;
  };

  const handleLiveTranscriptTurn = ({ role, text }) => {
    const cleanText = String(text || '').trim();
    if (!cleanText) return;

    setChatHistory((prev) => {
      const next = [...prev];
      if (next.length === 0 && role === 'model') {
        next.push({
          role: 'user',
          parts: [{ text: 'Started Live Audio session with Emma.' }],
          displayParts: { userText: 'Started Live Audio session', isVoice: true },
        });
      }
      const last = next[next.length - 1];
      if (last && last.role === role) {
        const prevText = (last.parts?.[0]?.text || '').trim();
        const merged = prevText ? `${prevText}\n${cleanText}` : cleanText;
        next[next.length - 1] = {
          ...last,
          parts: [{ text: merged }],
          displayParts:
            role === 'user'
              ? { ...last.displayParts, userText: merged, isVoice: true }
              : last.displayParts,
        };
      } else if (role === 'user') {
        next.push({
          role: 'user',
          parts: [{ text: cleanText }],
          displayParts: { userText: cleanText, isVoice: true },
        });
      } else {
        next.push({
          role: 'model',
          parts: [{ text: cleanText }],
        });
      }
      return next;
    });
  };

  const handleSend = async (overridePrompt = null) => {
    const textToSend = (overridePrompt !== null ? overridePrompt : inputText).trim();
    if (!textToSend || isLoading) return;

    if (overridePrompt === null) {
      setInputText('');
    }
    setError(null);
    setIsLoading(true);

    const updatedHistory = [
      ...chatHistory,
      {
        role: 'user',
        parts: [{ text: textToSend }],
        displayParts: { userText: textToSend },
      },
    ];
    const apiHistory = updatedHistory.slice(-10).map(({ role, parts }) => ({ role, parts }));

    try {
      const usdaReply = await tryAnswerNutritionFromUsda(textToSend, user);
      if (usdaReply) {
        setChatHistory([
          ...updatedHistory,
          {
            role: 'model',
            parts: [{ text: usdaReply }],
          },
        ]);
        return;
      }

      const mpBridge = pathname.startsWith('/meal-planner') ? window.__vvMealPlannerBridge : null;

      if (mpBridge) {
        const ctx = await mpBridge.getPromptContext();
        const mpSystemInstructions = buildMealPlannerEmmaSystemPrompt({
          ...ctx,
          userName: currentUserName,
          wellnessProfile: ctx?.wellnessProfile || user,
          vocalMode: false,
        });

        const rawReply = await sendChatMessage(apiHistory, mpSystemInstructions, {
          purpose: 'free_chat',
          confirmTokenUsage,
          promptPurchaseTokens,
          syncTokenBalance,
        });

        const { cleanText: afterActionsText, actions } = extractMealPlanActions(rawReply);
        let finalReply = (afterActionsText || '').trim();

        if (actions.length > 0) {
          const execRes = await mpBridge.executeActions(actions);
          const statusLines = [
            ...(execRes?.summaries || []).map((s) => `- ✅ ${s}`),
            ...(execRes?.errors || []).map((errStr) => `- ⚠️ ${errStr}`),
          ];
          if (statusLines.length > 0) {
            finalReply = [
              finalReply || 'Sorted! I updated your meal plan calendar.',
              statusLines.join('\n'),
            ].join('\n\n');
          } else if (!finalReply) {
            finalReply = 'Sorted! I updated your meal plan calendar.';
          }
        } else if (!finalReply) {
          finalReply = rawReply;
        }

        setChatHistory([
          ...updatedHistory,
          {
            role: 'model',
            parts: [{ text: finalReply }],
          },
        ]);
        return;
      }

      const catalogToUse =
        publishedCatalog.length > 0 ? publishedCatalog : await fetchPublishedRecipesCatalog(false, user?.id);
      const catalogSection = buildPublishedRecipesPromptSection(catalogToUse, 25, {
        currentUser: user,
        query: textToSend,
        compact: true,
      });
      const baseInstructions = getSystemInstructions(
        DEFAULT_PREFS,
        currentUserName,
        true,
        catalogSection,
        user?.allergies || '',
        user?.dietary_preferences || ''
      );
      const pageContextBlock = buildFloatingEmmaPageContext({
        pathname,
        currentRecipe,
        assistantMode: 'helper',
      });
      const helperBoundary =
        'FLOATING HELPER ROLE:\nYou are acting as the site-wide floating guide. Keep replies concise and punchy (2–4 short paragraphs or bullets). Help users find published recipes (linking as [Title](/recipe/<id>)), answer nutrition/cooking questions, explain how to use site features, and direct them to the right page. If pitching new recipe ideas, include at most 2–3 ideas in <RECIPE_IDEAS>. If the user asks to generate/forge a brand-new Recipe Draft or Full Masterpiece Recipe with AI photo & macros, warmly direct them to [Emma\'s Flavor Forge](/engine) to create it there.';
      const fullSystemInstructions = `${baseInstructions}\n\n${helperBoundary}\n\n${pageContextBlock}`;

      const replyText = await sendChatMessage(apiHistory, fullSystemInstructions, {
        purpose: 'free_chat',
        confirmTokenUsage,
        promptPurchaseTokens,
        syncTokenBalance,
      });

      setChatHistory([
        ...updatedHistory,
        {
          role: 'model',
          parts: [{ text: replyText }],
        },
      ]);
    } catch (err) {
      if (!err?.cancelled) {
        setError(err?.message || 'Emma hit a snag. Please try again.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetChat = () => {
    stopSpeech();
    setShowLiveAudio(false);
    setChatHistory([]);
    setError(null);
  };

  if (uiState === 'hidden') {
    return (
      <button
        type="button"
        className="floating-emma-hidden-tab"
        onClick={() => setUiState('minimized')}
        title="Show Emma Assistant"
      >
        👩‍🍳 Emma
      </button>
    );
  }

  if (uiState === 'minimized') {
    return (
      <div className="floating-emma-pill-wrap">
        <button
          type="button"
          className="floating-emma-pill"
          onClick={() => setUiState('open')}
          title="Ask Emma for recipes, site help, or live audio chat"
        >
          <span>👩‍🍳 Ask Emma</span>
          <span className="floating-emma-pill-sub">
            {showLiveAudio ? '🎙️ Live' : pageMeta.label}
          </span>
        </button>
        <button
          type="button"
          className="floating-emma-hide-pill-btn"
          onClick={() => {
            stopSpeech();
            setShowLiveAudio(false);
            setUiState('hidden');
          }}
          title="Hide Emma"
          aria-label="Hide Emma"
        >
          ×
        </button>
      </div>
    );
  }

  const publishedCatalogVocal = buildPublishedRecipesPromptSection(publishedCatalog, 150, {
    vocalMode: true,
    currentUser: user,
  });

  return (
    <aside
      ref={drawerRef}
      className={`floating-emma-drawer ${isExpanded ? 'expanded' : ''}`}
      aria-label="Emma Site Assistant"
    >
      <div className="floating-emma-header">
        <div className="floating-emma-title-wrap">
          <span className="floating-emma-title">👩‍🍳 Emma · Vault Concierge</span>
          <span className="floating-emma-page-badge">
            📍 {pageMeta.label}
          </span>
        </div>
        <div className="floating-emma-header-actions">
          <button
            type="button"
            className="floating-emma-icon-btn"
            onClick={() => setIsExpanded((prev) => !prev)}
            title={isExpanded ? 'Compact size' : 'Expand size'}
          >
            {isExpanded ? '⤡' : '⤢'}
          </button>
          <button
            type="button"
            className="floating-emma-icon-btn"
            onClick={() => setUiState('minimized')}
            title="Minimize Emma"
          >
            —
          </button>
          <button
            type="button"
            className="floating-emma-icon-btn"
            onClick={() => {
              stopSpeech();
              setShowLiveAudio(false);
              setUiState('hidden');
            }}
            title="Hide Emma"
          >
            ×
          </button>
        </div>
      </div>

      <div ref={messagesContainerRef} className="floating-emma-messages">
        {chatHistory.length === 0 ? (
          <div className="floating-emma-empty">
            <strong>Hi {currentUserName}!</strong> I can see you’re on{' '}
            <strong>{pageMeta.label}</strong>.{' '}
            {pathname.startsWith('/privacy-policy')
              ? 'Ask me anything about how your data and privacy work here, or tap '
              : pathname.startsWith('/sitemap')
                ? 'Ask me to point you to any page or recipe in the directory, or tap '
                : pathname.startsWith('/contact')
                  ? 'Ask me how to reach our team or get quick help with any feature, or tap '
                  : pathname.startsWith('/favorites')
                    ? 'Ask me about your saved recipes, drafts, variants, or stories, or tap '
                    : 'Ask me to find recipes, explain any feature, or tap '}
            <strong>🎙️ Live</strong> below to talk out loud. Need to forge a brand-new
            recipe or Masterpiece? Head to <Link to="/engine">Flavor Forge</Link>!
            <div className="floating-emma-suggestions-bar">
              <button
                type="button"
                className="floating-emma-suggestions-toggle"
                onClick={toggleSuggestions}
                aria-expanded={showSuggestions}
              >
                {showSuggestions ? 'Hide suggestions' : 'Show suggestions'}
              </button>
            </div>
            {showSuggestions && (
              <div className="floating-emma-quick-prompts">
                {quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="floating-emma-quick-chip"
                    onClick={() => handleSend(prompt)}
                    disabled={isLoading}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          chatHistory.map((msg, idx) => {
            if (msg.role === 'user') {
              const userText = msg.displayParts?.userText || msg.parts?.[0]?.text || '';
              return (
                <div key={idx} className="floating-emma-msg-user">
                  <div>{userText}</div>
                  {msg.displayParts?.isVoice && (
                    <span className="floating-emma-voice-badge">🎙️ Live Audio</span>
                  )}
                </div>
              );
            }

            const replyText = msg.parts?.[0]?.text || '';
            const { cleanText, ideas } = extractRecipeIdeas(replyText);
            const msgSpeechKey = `floating-msg-${idx}`;
            const isSpeakingThis = speechState === 'playing' && activeKey === msgSpeechKey;
            return (
              <div
                key={idx}
                ref={idx === chatHistory.length - 1 ? latestModelMsgRef : null}
                className="floating-emma-msg-model"
              >
                <div className="floating-emma-msg-model-header">
                  <span className="floating-emma-msg-sender">Emma</span>
                  <button
                    type="button"
                    className={`floating-emma-speak-btn ${isSpeakingThis ? 'playing' : ''}`}
                    onClick={() => handleSpeak(cleanText, msgSpeechKey)}
                    title={isSpeakingThis ? 'Pause Emma' : 'Listen to Emma'}
                    aria-label={isSpeakingThis ? 'Pause Emma' : 'Listen to Emma'}
                  >
                    {isSpeakingThis ? '⏸️' : '🔊'}
                  </button>
                </div>
                <EmmaMarkdown>{cleanText}</EmmaMarkdown>
                <RecipeIdeaActions
                  ideas={ideas}
                  compact
                  onBeforeNavigate={() => {
                    stopSpeech();
                    setUiState('minimized');
                  }}
                />
              </div>
            );
          })
        )}
        {isLoading && (
          <div className="emma-typing-bubble" role="status" aria-live="polite">
            <span aria-hidden="true">👩‍🍳</span>
            <span>Emma is typing</span>
            <span className="emma-typing-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          </div>
        )}
      </div>

      {showLiveAudio && (
        <div className="floating-emma-live-box">
          <LiveChat
            chatContext={buildChatContextForLive()}
            publishedRecipesContext={publishedCatalogVocal}
            recipeContext={
              currentRecipe
                ? `${currentRecipe.title}: ${currentRecipe.description || ''}`
                : null
            }
            onTranscriptTurn={handleLiveTranscriptTurn}
            autoStart={true}
            compact={true}
          />
        </div>
      )}

      {error && (
        <div className="floating-emma-error" role="alert">
          {error}
        </div>
      )}

      <form
        className="floating-emma-input-bar"
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
      >
        <div className="floating-emma-composer-shell">
          <textarea
            ref={inputRef}
            rows={2}
            className="floating-emma-textarea floating-emma-textarea--full"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder={`Ask Emma about ${pageMeta.label} or anything in the Vault...`}
            disabled={isLoading}
          />
          <div className="floating-emma-action-row">
            <div className="floating-emma-left-tools">
              {chatHistory.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetChat}
                  disabled={isLoading}
                  className="floating-emma-new-chat-pill"
                  title="Start a new chat"
                >
                  New Chat
                </button>
              )}
              <button
                type="button"
                className={`forge-row-live-btn ${showLiveAudio ? 'active' : ''}`}
                onClick={() => {
                  if (!showLiveAudio) stopSpeech();
                  setShowLiveAudio((prev) => !prev);
                }}
                title="Toggle Live Audio in this chat (0.10 Tokens/min)"
              >
                {showLiveAudio ? '🛑 Close Live' : '🎙️ Live'}
              </button>
            </div>
            <div className="floating-emma-right-tools">
              <VoiceDictationButton
                value={inputText}
                onChange={setInputText}
                disabled={isLoading}
              />
              <button
                type="submit"
                className="forge-sleek-send-btn"
                disabled={isLoading || !inputText.trim()}
                aria-label={isLoading ? 'Sending...' : 'Send message'}
                title={isLoading ? 'Sending...' : 'Send message'}
              >
                {isLoading ? (
                  <span style={{ fontSize: '0.85rem', lineHeight: 1 }} aria-hidden="true">⏳</span>
                ) : (
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <line x1="22" y1="2" x2="11" y2="13" />
                    <polygon points="22 2 15 22 11 13 2 9 22 2" />
                  </svg>
                )}
              </button>
            </div>
          </div>
        </div>
        <div className="floating-emma-footer-links">
          <span>💬 Text &amp; Live Audio unified</span>
          <Link to="/engine" onClick={() => setUiState('minimized')}>
            Create Recipes in Flavor Forge ↗
          </Link>
        </div>
      </form>
    </aside>
  );
}
