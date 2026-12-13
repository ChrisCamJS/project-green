import { useState, useEffect, useRef, useCallback } from 'react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { resolveRecipeImageUrl } from '../utils/mealPlanUtils';

const FEMALE_GB_HINTS = [
  'sonia',
  'libby',
  'maisie',
  'hazel',
  'serena',
  'stephanie',
  'kate',
  'susan',
  'martha',
  'fiona',
  'female',
];

const MALE_GB_HINTS = ['male', 'george', 'ryan', 'daniel', 'oliver', 'arthur', 'thomas'];

function cleanTextForSpeech(rawText = '') {
  return String(rawText || '')
    .replace(/<RECIPE_IDEAS>[\s\S]*?<\/RECIPE_IDEAS>/gi, '')
    .replace(/<MEAL_PLAN_ACTIONS>[\s\S]*?<\/MEAL_PLAN_ACTIONS>/gi, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*`_~]+/g, '')
    .trim();
}

/**
 * Ranks available browser voices to pick the most lifelike British female voice
 * (e.g. Microsoft Sonia/Libby Online Natural, Google UK English Female, Apple Enhanced)
 * over legacy desktop voices.
 */
function pickFemaleBritishVoice(voices = []) {
  if (!Array.isArray(voices) || voices.length === 0) return null;

  const gbVoices = voices.filter((v) =>
    String(v.lang || '').toLowerCase().replace('_', '-').startsWith('en-gb')
  );

  if (gbVoices.length > 0) {
    const scored = gbVoices
      .map((v) => {
        const n = String(v.name || '').toLowerCase();
        const isExplicitMale = MALE_GB_HINTS.some((hint) =>
          new RegExp(`\\b${hint}\\b`, 'i').test(n)
        );
        if (isExplicitMale) return { voice: v, score: -100 };

        let score = 10;
        if (n.includes('natural') || n.includes('neural')) score += 50;
        if (n.includes('online')) score += 25;
        if (n.includes('enhanced') || n.includes('premium')) score += 30;
        if (n.includes('google uk english female')) score += 40;
        if (n.includes('sonia') || n.includes('libby')) score += 25;
        if (FEMALE_GB_HINTS.some((hint) => n.includes(hint))) score += 15;
        if (v.localService === false) score += 10;

        return { voice: v, score };
      })
      .sort((a, b) => b.score - a.score);

    if (scored[0] && scored[0].score > 0) {
      return scored[0].voice;
    }
    return gbVoices[0];
  }

  return voices[0] || null;
}

export const useEmmaVoice = () => {
  const { user } = useAuth();
  const hasUpgradedVoice = Boolean(
    user?.is_admin ||
      (user?.account_tier === 'premium' && user?.tier_privileges?.premium_upgraded_audio !== false)
  );
  const [speechState, setSpeechState] = useState('idle');
  const [activeKey, setActiveKey] = useState(null);
  const voicesRef = useRef([]);
  const activeKeyRef = useRef(null);
  const activeTextRef = useRef(null);
  const playbackIdRef = useRef(0);
  const audioRef = useRef(null);
  const utteranceRef = useRef(null);
  const ttsUnavailableRef = useRef(false);
  const ttsFailedKeysRef = useRef(new Set());

  useEffect(() => {
    const synth = window.speechSynthesis;

    const loadVoices = () => {
      const list = synth?.getVoices?.();
      if (Array.isArray(list) && list.length > 0) {
        voicesRef.current = list;
      }
    };

    const stopOnTabHide = () => {
      if (!document.hidden) return;
      playbackIdRef.current += 1;
      utteranceRef.current = null;
      synth?.cancel();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
        audioRef.current = null;
      }
      activeKeyRef.current = null;
      activeTextRef.current = null;
      setActiveKey(null);
      setSpeechState('idle');
    };

    loadVoices();
    synth?.addEventListener?.('voiceschanged', loadVoices);
    document.addEventListener('visibilitychange', stopOnTabHide);

    return () => {
      playbackIdRef.current += 1;
      utteranceRef.current = null;
      synth?.removeEventListener?.('voiceschanged', loadVoices);
      document.removeEventListener('visibilitychange', stopOnTabHide);
      synth?.cancel();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
        audioRef.current = null;
      }
      activeKeyRef.current = null;
      activeTextRef.current = null;
      setActiveKey(null);
      setSpeechState('idle');
    };
  }, []);

  const speakWithBrowser = useCallback(
    (cleanText, sourceKey = null) => {
      if (!cleanText || !window.speechSynthesis) return;

      const isSameSource =
        sourceKey !== null &&
        activeKeyRef.current === sourceKey &&
        activeTextRef.current === cleanText;
      const shouldToggleCurrent =
        (sourceKey === null && activeTextRef.current === cleanText) || isSameSource;

      if (shouldToggleCurrent && speechState === 'playing') {
        window.speechSynthesis.pause();
        setSpeechState('paused');
        return;
      }
      if (shouldToggleCurrent && speechState === 'paused') {
        window.speechSynthesis.resume();
        setSpeechState('playing');
        return;
      }

      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
        audioRef.current = null;
      }

      const textChunks = cleanText.split('\n').filter((line) => line.trim() !== '');
      if (textChunks.length === 0) return;

      const playbackId = ++playbackIdRef.current;
      window.speechSynthesis.cancel();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      activeKeyRef.current = sourceKey;
      activeTextRef.current = cleanText;
      setActiveKey(sourceKey);
      setSpeechState('playing');

      const liveVoices = window.speechSynthesis.getVoices();
      const availableVoices = liveVoices.length > 0 ? liveVoices : voicesRef.current;
      const britishVoice = pickFemaleBritishVoice(availableVoices);

      const speakNextChunk = (index) => {
        if (playbackIdRef.current !== playbackId) return;
        if (index >= textChunks.length) {
          utteranceRef.current = null;
          activeKeyRef.current = null;
          activeTextRef.current = null;
          setActiveKey(null);
          setSpeechState('idle');
          return;
        }

        const utterance = new SpeechSynthesisUtterance(textChunks[index]);
        utterance.lang = 'en-GB';
        if (britishVoice) utterance.voice = britishVoice;
        utterance.rate = 1.02;
        utterance.pitch = 1.0;

        utterance.onend = () => {
          if (playbackIdRef.current !== playbackId) return;
          speakNextChunk(index + 1);
        };
        utterance.onerror = () => {
          if (playbackIdRef.current !== playbackId) return;
          utteranceRef.current = null;
          activeKeyRef.current = null;
          activeTextRef.current = null;
          setActiveKey(null);
          setSpeechState('idle');
        };

        utteranceRef.current = utterance;
        window.speechSynthesis.speak(utterance);
      };

      speakNextChunk(0);
    },
    [speechState]
  );

  const handleSpeak = useCallback(
    async (textToRead, sourceKey = null) => {
      if (!textToRead) return;
      const cleanText = cleanTextForSpeech(textToRead);
      if (!cleanText) return;

      const isSameSource =
        sourceKey !== null &&
        activeKeyRef.current === sourceKey &&
        activeTextRef.current === cleanText;
      const shouldToggleCurrent =
        (sourceKey === null && activeTextRef.current === cleanText) || isSameSource;

      if (!hasUpgradedVoice || ttsUnavailableRef.current) {
        speakWithBrowser(cleanText, sourceKey);
        return;
      }

      if (shouldToggleCurrent && audioRef.current) {
        if (speechState === 'playing') {
          audioRef.current.pause();
          setSpeechState('paused');
          return;
        }
        if (speechState === 'paused') {
          try {
            await audioRef.current.play();
            setSpeechState('playing');
          } catch {
            audioRef.current = null;
            speakWithBrowser(cleanText, sourceKey);
          }
          return;
        }
      }

      if (speechState === 'loading' && shouldToggleCurrent) {
        return;
      }

      const playbackId = ++playbackIdRef.current;
      window.speechSynthesis?.cancel();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }

      activeKeyRef.current = sourceKey;
      activeTextRef.current = cleanText;
      setActiveKey(sourceKey);
      setSpeechState('loading');

      try {
        const res = await api.getEmmaTts({ text: cleanText });
        if (playbackIdRef.current !== playbackId) return;

        if (!res?.success || !res?.audioUrl) {
          throw new Error('No TTS audio URL returned.');
        }

        const fullUrl = resolveRecipeImageUrl(res.audioUrl);
        const audio = new Audio(fullUrl);
        audioRef.current = audio;

        audio.onended = () => {
          if (playbackIdRef.current !== playbackId) return;
          audioRef.current = null;
          activeKeyRef.current = null;
          activeTextRef.current = null;
          setActiveKey(null);
          setSpeechState('idle');
        };

        audio.onerror = () => {
          if (playbackIdRef.current !== playbackId) return;
          audioRef.current = null;
          activeKeyRef.current = null;
          activeTextRef.current = null;
          speakWithBrowser(cleanText, sourceKey);
        };

        await audio.play();
        if (playbackIdRef.current !== playbackId) {
          audio.pause();
          return;
        }
        setSpeechState('playing');
      } catch (err) {
        if (playbackIdRef.current !== playbackId) return;
        const msg = String(err?.message || err || '');
        if (err?.status === 404 || err?.status === 403 || /404|not found|failed to fetch|network/i.test(msg)) {
          ttsUnavailableRef.current = true;
        }
        audioRef.current = null;
        activeKeyRef.current = null;
        activeTextRef.current = null;
        speakWithBrowser(cleanText, sourceKey);
      }
    },
    [hasUpgradedVoice, speechState, speakWithBrowser]
  );

  const stopSpeech = useCallback(() => {
    playbackIdRef.current += 1;
    window.speechSynthesis?.cancel();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    activeKeyRef.current = null;
    activeTextRef.current = null;
    setActiveKey(null);
    setSpeechState('idle');
  }, []);

  /**
   * Plays cached Gemini TTS audio for static recipe sections (falls back to Web Speech if unavailable).
   */
  const handlePlayCachedRecipeAudio = useCallback(
    async ({ recipeId, section, text, sourceKey }) => {
      const cleanText = cleanTextForSpeech(text);
      if (!cleanText) return;

      const cacheKey = `${recipeId}:${section}`;
      if (ttsUnavailableRef.current || ttsFailedKeysRef.current.has(cacheKey)) {
        speakWithBrowser(cleanText, sourceKey);
        return;
      }

      if (
        sourceKey &&
        activeKeyRef.current === sourceKey &&
        activeTextRef.current === cleanText &&
        audioRef.current
      ) {
        if (speechState === 'playing') {
          audioRef.current.pause();
          setSpeechState('paused');
          return;
        }
        if (speechState === 'paused') {
          try {
            await audioRef.current.play();
            setSpeechState('playing');
          } catch {
            stopSpeech();
          }
          return;
        }
      }

      if (speechState === 'loading' && activeKeyRef.current === sourceKey) {
        return;
      }

      const playbackId = ++playbackIdRef.current;
      window.speechSynthesis?.cancel();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }

      activeKeyRef.current = sourceKey;
      activeTextRef.current = cleanText;
      setActiveKey(sourceKey);
      setSpeechState('loading');

      try {
        const res = await api.getRecipeTts({ recipeId, section, text: cleanText });
        if (playbackIdRef.current !== playbackId) return;

        if (!res?.success || !res?.audioUrl) {
          throw new Error('No cached TTS audio URL returned.');
        }

        const fullUrl = resolveRecipeImageUrl(res.audioUrl);
        const audio = new Audio(fullUrl);
        audioRef.current = audio;

        audio.onended = () => {
          if (playbackIdRef.current !== playbackId) return;
          audioRef.current = null;
          activeKeyRef.current = null;
          activeTextRef.current = null;
          setActiveKey(null);
          setSpeechState('idle');
        };

        audio.onerror = () => {
          if (playbackIdRef.current !== playbackId) return;
          audioRef.current = null;
          ttsFailedKeysRef.current.add(cacheKey);
          activeKeyRef.current = null;
          activeTextRef.current = null;
          speakWithBrowser(cleanText, sourceKey);
        };

        await audio.play();
        if (playbackIdRef.current !== playbackId) {
          audio.pause();
          return;
        }
        setSpeechState('playing');
      } catch (err) {
        if (playbackIdRef.current !== playbackId) return;
        const msg = String(err?.message || err || '');
        if (err?.status === 404 || /404|not found|failed to fetch|network/i.test(msg)) {
          ttsUnavailableRef.current = true;
        } else {
          ttsFailedKeysRef.current.add(cacheKey);
        }
        console.warn('Gemini recipe TTS unavailable, falling back to browser voice:', msg);
        audioRef.current = null;
        activeKeyRef.current = null;
        activeTextRef.current = null;
        speakWithBrowser(cleanText, sourceKey);
      }
    },
    [speechState, speakWithBrowser, stopSpeech]
  );

  return { speechState, activeKey, handleSpeak, handlePlayCachedRecipeAudio, stopSpeech };
};
