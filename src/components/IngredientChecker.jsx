// src/components/IngredientChecker.jsx
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useEmmaSuggestionsVisibility } from '../hooks/useEmmaSuggestionsVisibility';
import { showConfirm } from '../utils/alertModal';
import {
  checkIngredientsText,
  buildEmmaCheckPrompt,
  EXAMPLE_LABELS,
} from '../utils/ingredientChecker';
import './IngredientChecker.css';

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

export default function IngredientChecker() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [input, setInput] = useState('');
  const [showExamples, toggleExamples] = useEmmaSuggestionsVisibility();
  const textareaRef = useRef(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 220);
    el.style.height = `${Math.max(nextHeight, 76)}px`;
    el.style.overflowY = el.scrollHeight > 220 ? 'auto' : 'hidden';
  }, [input]);

  const result = useMemo(() => checkIngredientsText(input), [input]);
  const verdict = result ? VERDICT_META[result.status] : null;

  const handleAskEmma = async () => {
    if (!user) {
      const goLogin = await showConfirm(
        'Sign in or create a free account to ask Emma for deeper ingredient checks and whole-food swaps!',
        { title: 'Free Account Required', okLabel: 'Log In', cancelLabel: 'Not Now' }
      );
      if (goLogin) {
        navigate('/login');
      }
      return;
    }
    const prompt = buildEmmaCheckPrompt(result);
    window.dispatchEvent(
      new CustomEvent('veggie-vault:open-emma', { detail: { prompt } })
    );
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
        {input && (
          <div className="ing-checker-input-actions">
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
          </div>
        )}
      </div>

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
