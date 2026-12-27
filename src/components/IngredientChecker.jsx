// src/components/IngredientChecker.jsx
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useEmmaSuggestionsVisibility } from '../hooks/useEmmaSuggestionsVisibility';
import { useEmmaVoice } from '../hooks/useEmmaVoice';
import { showConfirm } from '../utils/alertModal';
import { sendChatMessage } from '../services/geminiApi';
import EmmaMarkdown from './EmmaMarkdown';
import {
  checkIngredientsText,
  buildEmmaCheckPrompt,
  EXAMPLE_LABELS,
} from '../utils/ingredientChecker';
import './IngredientChecker.css';

async function compressImageForScan(file, maxDim = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const base64 = dataUrl.split(',')[1] || '';
        resolve({ dataUrl, base64, mimeType: 'image/jpeg' });
      };
      img.onerror = () => reject(new Error('Could not load selected image.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

const VERDICT_META = {
  vegan: {
    icon: '✅',
    title: 'Appears Plant-Based',
    subtitle: 'No common animal-derived or sneaky additive flags detected.',
  },
  caution: {
    icon: '⚠️',
    title: 'Verify Source',
    subtitle: 'Contains ambiguous ingredient(s) that can be plant- or animal-derived.',
  },
  'not-vegan': {
    icon: '❌',
    title: 'Not Plant-Based',
    subtitle: 'Detected one or more common animal-derived ingredient(s).',
  },
};

const OVER_LIMIT_TOKEN_COST = 0.25;
const ROLLING_WINDOW_MS = 24 * 60 * 60 * 1000;

function getCheckTimestamps(userId) {
  if (!userId) return [];
  try {
    const raw = localStorage.getItem(`vv_ingredient_emma_checks_${userId}`);
    const list = raw ? JSON.parse(raw) : [];
    const cutoff = Date.now() - ROLLING_WINDOW_MS;
    return Array.isArray(list) ? list.filter((ts) => typeof ts === 'number' && ts > cutoff) : [];
  } catch {
    return [];
  }
}

function recordCheckTimestamp(userId) {
  if (!userId) return;
  try {
    const next = [...getCheckTimestamps(userId), Date.now()];
    localStorage.setItem(`vv_ingredient_emma_checks_${userId}`, JSON.stringify(next));
  } catch {
    // Ignore storage failures
  }
}

export default function IngredientChecker() {
  const { user, spendToken } = useAuth();
  const navigate = useNavigate();
  const [input, setInput] = useState('');
  const [showExamples, toggleExamples] = useEmmaSuggestionsVisibility();
  const { speechState, activeKey, handleSpeak, stopSpeech } = useEmmaVoice();
  const [isScanningPhoto, setIsScanningPhoto] = useState(false);
  const [photoScanResult, setPhotoScanResult] = useState(null); // { dataUrl, reply }
  const [photoScanError, setPhotoScanError] = useState(null);
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);

  const isUnlimitedUser = Boolean(user?.is_admin || user?.account_tier === 'premium');
  const dailyFreeLimit = Number.isFinite(Number(user?.tier_privileges?.basic_daily_ingredient_check_limit))
    ? Math.max(0, Number(user.tier_privileges.basic_daily_ingredient_check_limit))
    : 5;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const minH = input ? 104 : 76;
    const nextHeight = Math.min(el.scrollHeight, 220);
    el.style.height = `${Math.max(nextHeight, minH)}px`;
    el.style.overflowY = el.scrollHeight > 220 ? 'auto' : 'hidden';
  }, [input]);

  const result = useMemo(() => checkIngredientsText(input), [input]);
  const verdict = result ? VERDICT_META[result.status] : null;

  const consumeIngredientCheckQuota = async () => {
    if (!user) {
      const goLogin = await showConfirm(
        'Sign in or create a free account to ask Emma for deeper ingredient checks, photo label scans, and whole-food swaps!',
        { title: 'Free Account Required', okLabel: 'Log In', cancelLabel: 'Not Now' }
      );
      if (goLogin) {
        navigate('/login');
      }
      return false;
    }

    if (isUnlimitedUser) return true;

    const usedToday = getCheckTimestamps(user.id).length;
    if (usedToday < dailyFreeLimit) {
      recordCheckTimestamp(user.id);
      return true;
    }

    const balance = Number(user?.generation_tokens ?? 0);
    if (balance >= OVER_LIMIT_TOKEN_COST) {
      const useTokens = await showConfirm(
        `You've used all ${dailyFreeLimit} free Emma ingredient checks for today.\n\nEach extra check costs ${OVER_LIMIT_TOKEN_COST.toFixed(2)} tokens (your balance: ${balance.toFixed(2)}).\n\nWant to continue with tokens now? You can also upgrade to Premium for unlimited free checks, or come back after 24 hours.`,
        {
          title: 'Daily Free Limit Reached',
          variant: 'premium',
          okLabel: `Use ${OVER_LIMIT_TOKEN_COST.toFixed(2)} Tokens`,
          cancelLabel: 'Maybe Later',
        }
      );
      if (!useTokens) return false;
      const spendRes = await spendToken(OVER_LIMIT_TOKEN_COST, {
        actionLabel: 'Ingredient Check (Emma)',
        skipConfirm: true,
      });
      return Boolean(spendRes?.success);
    }

    const goPremium = await showConfirm(
      `You've used all ${dailyFreeLimit} free Emma ingredient checks for today.\n\nGo Premium for unlimited free ingredient checks, or return after 24 hours when your free limit resets. (Extra checks also cost ${OVER_LIMIT_TOKEN_COST.toFixed(2)} tokens each.)`,
      {
        title: 'Daily Free Limit Reached',
        variant: 'premium',
        okLabel: 'Go Premium',
        cancelLabel: 'Come Back Later',
      }
    );
    if (goPremium) {
      navigate('/buy-tokens');
    }
    return false;
  };

  const handleAskEmma = async () => {
    const allowed = await consumeIngredientCheckQuota();
    if (!allowed) return;
    const prompt = buildEmmaCheckPrompt(result);
    window.dispatchEvent(
      new CustomEvent('veggie-vault:open-emma', { detail: { prompt } })
    );
  };

  const handleCameraClick = async () => {
    if (isScanningPhoto) return;
    if (!user) {
      const goLogin = await showConfirm(
        'Sign in or create a free account to snap a photo of an ingredients label for Emma to review!',
        { title: 'Free Account Required', okLabel: 'Log In', cancelLabel: 'Not Now' }
      );
      if (goLogin) {
        navigate('/login');
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handlePhotoSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const allowed = await consumeIngredientCheckQuota();
    if (!allowed) return;

    setIsScanningPhoto(true);
    setPhotoScanError(null);
    setPhotoScanResult(null);

    try {
      stopSpeech();
      const { dataUrl, base64, mimeType } = await compressImageForScan(file);
      const sysPrompt =
        'You are Emma, a warm, concise Whole-Food Plant-Based nutritionist. The user snapped a photo of a grocery product ingredients label. ' +
        'Your VERY FIRST line (before any greeting, banter, or intro sentence) MUST be the clear vegan verdict: **✅ Vegan**, **⚠️ Verify Source**, or **❌ Not Vegan**. ' +
        'On the next line, give a brief one-line WFPB note (e.g. "WFPB Status: Not WFPB — contains oil/refined sugar" or "WFPB Status: Great whole-food choice!"). ' +
        'Then for readers who want the details, list: (1) any non-vegan or ambiguous ingredients spotted (e.g. whey, gelatin, carmine, natural flavors, mono- & diglycerides, vitamin D3), ' +
        '(2) quick Oil-Free / Refined Sugar-Free / Gluten-Free flags, and (3) a brief whole-food swap tip if needed. If the label is blurry or unreadable, politely ask for a clearer shot.';

      const reply = await sendChatMessage(
        [
          {
            role: 'user',
            parts: [
              { text: 'Please inspect the ingredients list in this photo and tell me if it is vegan and whole-food plant-based.' },
              { inlineData: { mimeType, data: base64 } },
            ],
          },
        ],
        sysPrompt,
        { purpose: 'free_chat' }
      );
      setPhotoScanResult({ dataUrl, reply: reply || 'Sorry, I could not read that label clearly.' });
    } catch (err) {
      setPhotoScanError(err?.message || 'Could not scan that photo right now. Please try again.');
    } finally {
      setIsScanningPhoto(false);
    }
  };

  return (
    <div className="ing-checker">
      <div className="ing-checker-header">
        <div>
          <h2 className="ing-checker-title">🔍 Plant-Based Ingredient Checker</h2>
          <p className="ing-checker-subtitle">
            Paste a single ingredient or a full grocery label for an instant, free check — zero tokens used.
          </p>
        </div>
        <span className="ing-checker-badge">⚡ Instant · Free</span>
      </div>

      <div className={`ing-checker-input-wrap ${input ? 'has-actions' : ''}`}>
        <textarea
          ref={textareaRef}
          rows={3}
          className="ing-checker-textarea"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Paste ingredients (e.g., water, wheat flour, whey, natural flavors, carmine)..."
          aria-label="Ingredient or label text to check"
        />
        <div className="ing-checker-input-actions">
          <button
            type="button"
            className="ing-checker-camera-btn"
            onClick={handleCameraClick}
            disabled={isScanningPhoto}
            aria-label="Snap or upload label photo"
            title="Snap or upload an ingredients label photo for Emma to review"
          >
            {isScanningPhoto ? '⏳' : '📷'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handlePhotoSelected}
            hidden
          />
          {input && (
            <>
              <button
                type="button"
                className="ing-checker-clear-btn"
                onClick={() => setInput('')}
                aria-label="Clear ingredient text"
              >
                Clear
              </button>
              <button
                type="button"
                data-open-emma-trigger
                className="ing-ask-emma-btn"
                onClick={handleAskEmma}
              >
                Ask Emma
              </button>
            </>
          )}
        </div>
      </div>

      {(isScanningPhoto || photoScanError || photoScanResult) && (
        <div className="ing-photo-scan-card" role="status" aria-live="polite">
          {isScanningPhoto && (
            <p className="ing-photo-scan-status">📷 Emma is reading your ingredients photo...</p>
          )}
          {photoScanError && (
            <div className="ing-photo-scan-error">
              <span>⚠️ {photoScanError}</span>
              <button
                type="button"
                className="ing-checker-clear-btn"
                onClick={() => setPhotoScanError(null)}
              >
                Dismiss
              </button>
            </div>
          )}
          {photoScanResult && (
            <div className="ing-photo-scan-body">
              <div className="ing-photo-scan-head">
                <img
                  src={photoScanResult.dataUrl}
                  alt="Scanned ingredients label"
                  className="ing-photo-scan-thumb"
                />
                <div className="ing-photo-scan-head-meta">
                  <strong>Emma&apos;s Photo Label Review</strong>
                  <span>Counts toward your daily free ingredient checks</span>
                </div>
                <button
                  type="button"
                  className={`ing-photo-scan-speak-btn ${speechState === 'playing' && activeKey === 'ing-photo-scan' ? 'playing' : ''}`}
                  onClick={() => handleSpeak(photoScanResult.reply, 'ing-photo-scan')}
                  title={speechState === 'playing' && activeKey === 'ing-photo-scan' ? 'Pause Emma' : 'Listen to Emma'}
                  aria-label={speechState === 'playing' && activeKey === 'ing-photo-scan' ? 'Pause Emma' : 'Listen to Emma'}
                >
                  {speechState === 'playing' && activeKey === 'ing-photo-scan' ? '⏸️' : '🔊'}
                </button>
                <button
                  type="button"
                  className="ing-checker-clear-btn"
                  onClick={() => {
                    stopSpeech();
                    setPhotoScanResult(null);
                  }}
                >
                  Clear
                </button>
              </div>
              <div className="ing-photo-scan-reply">
                <EmmaMarkdown>{photoScanResult.reply}</EmmaMarkdown>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="ing-checker-examples">
        {showExamples && (
          <>
            <span className="ing-checker-examples-label">Try an example:</span>
            {EXAMPLE_LABELS.map((ex) => (
              <button
                key={ex.label}
                type="button"
                className="ing-checker-example-pill"
                onClick={() => setInput(ex.text)}
              >
                {ex.label}
              </button>
            ))}
          </>
        )}
        <button
          type="button"
          className="ing-checker-examples-toggle"
          onClick={toggleExamples}
          aria-expanded={showExamples}
        >
          {showExamples ? 'Hide examples' : 'Show examples'}
        </button>
      </div>

      {result && verdict && (
        <div className="ing-checker-results" role="status" aria-live="polite">
          <div className={`ing-verdict-banner is-${result.status}`}>
            <span className="ing-verdict-icon" aria-hidden="true">{verdict.icon}</span>
            <div className="ing-verdict-copy">
              <strong>{verdict.title}</strong>
              <span>{verdict.subtitle}</span>
            </div>
          </div>

          <div className="ing-diet-flags">
            <span className={`ing-diet-pill ${result.dietaryFlags.hasOil ? 'is-flagged' : 'is-clean'}`}>
              {result.dietaryFlags.hasOil
                ? `🛢️ Oil: ${result.dietaryFlags.oilMatches.slice(0, 2).join(', ')}`
                : '✅ Oil-Free'}
            </span>
            <span className={`ing-diet-pill ${result.dietaryFlags.hasRefinedSugar ? 'is-flagged' : 'is-clean'}`}>
              {result.dietaryFlags.hasRefinedSugar
                ? `🍬 Sugar: ${result.dietaryFlags.sugarMatches.slice(0, 2).join(', ')}`
                : '✅ Refined Sugar-Free'}
            </span>
            <span className={`ing-diet-pill ${result.dietaryFlags.hasGluten ? 'is-flagged' : 'is-clean'}`}>
              {result.dietaryFlags.hasGluten
                ? `🌾 Gluten: ${result.dietaryFlags.glutenMatches.slice(0, 2).join(', ')}`
                : '✅ Gluten-Free'}
            </span>
          </div>

          {(result.nonVegan.length > 0 || result.caution.length > 0) && (
            <div className="ing-flags-list">
              {result.nonVegan.map((item) => (
                <div key={`nv-${item.term}`} className="ing-flag-item is-not-vegan">
                  <div className="ing-flag-top">
                    <span className="ing-flag-name">❌ {item.matched}</span>
                    <span className="ing-flag-cat">{item.category}</span>
                  </div>
                  <p className="ing-flag-reason">{item.reason}</p>
                </div>
              ))}
              {result.caution.map((item) => (
                <div key={`ca-${item.term}`} className="ing-flag-item is-caution">
                  <div className="ing-flag-top">
                    <span className="ing-flag-name">⚠️ {item.matched}</span>
                    <span className="ing-flag-cat">{item.category}</span>
                  </div>
                  <p className="ing-flag-reason">{item.reason}</p>
                </div>
              ))}
            </div>
          )}

          <div className="ing-checker-footer">
            <span className="ing-checker-disclaimer">
              Quick local scan ({result.itemCount} {result.itemCount === 1 ? 'item' : 'items'}). Always verify packaging for allergens.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
