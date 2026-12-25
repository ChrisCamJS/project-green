import React, { useState, useEffect } from 'react';
import './RecipeBlueprintModal.css';

const RecipeBlueprintModal = ({
  isOpen,
  isLoadingPreview = false,
  blueprint = null,
  engineMode = 'draft',
  previewError = null,
  onCancel,
  onConfirm,
  onSkipToDirect = null,
  inline = false,
}) => {
  const [title, setTitle] = useState('');
  const [method, setMethod] = useState('');
  const [ingredients, setIngredients] = useState([]);
  const [extraNotes, setExtraNotes] = useState('');
  const [newIngAmount, setNewIngAmount] = useState('');
  const [newIngName, setNewIngName] = useState('');
  const [activeSwapIdx, setActiveSwapIdx] = useState(null);
  const [customSwapText, setCustomSwapText] = useState('');

  useEffect(() => {
    if (!isOpen || !blueprint) return;
    setTitle(blueprint.title || '');
    setMethod(blueprint.method || '');
    setIngredients(
      Array.isArray(blueprint.ingredients)
        ? blueprint.ingredients.map((item, idx) => ({
            id: `ing_${idx}_${Date.now()}`,
            name: String(item.name || '').trim(),
            amount: String(item.amount || '').trim(),
            substitutes: Array.isArray(item.substitutes)
              ? item.substitutes.map((s) => String(s).trim()).filter(Boolean)
              : [],
            removed: false,
            swappedFrom: null,
          }))
        : []
    );
    setExtraNotes('');
    setNewIngAmount('');
    setNewIngName('');
    setActiveSwapIdx(null);
    setCustomSwapText('');
  }, [isOpen, blueprint]);

  useEffect(() => {
    if (!isOpen || inline) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onCancel?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, inline, onCancel]);

  if (!isOpen) return null;

  const isMasterpiece = engineMode === 'full';

  const handleToggleRemove = (idx) => {
    setIngredients((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, removed: !item.removed } : item))
    );
    if (activeSwapIdx === idx) {
      setActiveSwapIdx(null);
      setCustomSwapText('');
    }
  };

  const handleApplySwap = (idx, replacementName) => {
    const clean = String(replacementName || '').trim();
    if (!clean) return;
    setIngredients((prev) =>
      prev.map((item, i) =>
        i === idx
          ? {
              ...item,
              swappedFrom: item.swappedFrom || item.name,
              name: clean,
              removed: false,
            }
          : item
      )
    );
    setActiveSwapIdx(null);
    setCustomSwapText('');
  };

  const handleAddIngredient = () => {
    const cleanName = newIngName.trim();
    if (!cleanName) return;
    setIngredients((prev) => [
      ...prev,
      {
        id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        amount: newIngAmount.trim(),
        substitutes: [],
        removed: false,
        swappedFrom: null,
      },
    ]);
    setNewIngAmount('');
    setNewIngName('');
  };

  const handleConfirm = () => {
    const kept = ingredients.filter((i) => !i.removed);
    const removed = ingredients.filter((i) => i.removed);
    const swapped = ingredients.filter((i) => !i.removed && i.swappedFrom);
    onConfirm?.({
      title: title.trim(),
      method: method.trim(),
      keptIngredients: kept,
      removedIngredients: removed,
      swappedIngredients: swapped,
      extraNotes: extraNotes.trim(),
    });
  };

  const keptCount = ingredients.filter((i) => !i.removed).length;

  const cardContent = (
    <div className={`blueprint-modal-card${inline ? ' is-inline-card' : ''}`}>
      <div className="blueprint-modal-header">
        <div>
          <span className="blueprint-modal-kicker">
            {isMasterpiece ? '✨ Masterpiece Blueprint · 1 Token' : '📝 Recipe Blueprint · Free Draft'}
          </span>
          <h3 id={inline ? undefined : 'blueprint-modal-title'}>Review Before Emma Cooks</h3>
        </div>
        <button
          type="button"
          className="blueprint-close-btn"
          onClick={onCancel}
          aria-label="Close preview"
        >
          ✕
        </button>
      </div>

        <div className="blueprint-modal-body">
          {isLoadingPreview ? (
            <div className="blueprint-loading-state">
              <div className="blueprint-spinner" aria-hidden="true" />
              <p><strong>Emma is sketching your recipe plan...</strong></p>
              <span>Gathering ingredients, cooking method, and smart swaps.</span>
            </div>
          ) : previewError ? (
            <div className="blueprint-error-state">
              <p><strong>Couldn&apos;t load preview:</strong> {previewError}</p>
              {onSkipToDirect && (
                <button
                  type="button"
                  className="blueprint-confirm-btn"
                  onClick={onSkipToDirect}
                >
                  Generate Recipe Directly
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="blueprint-field-group">
                <label htmlFor="blueprint-title-input">Dish Name</label>
                <input
                  id="blueprint-title-input"
                  type="text"
                  className="blueprint-text-input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Proposed recipe title"
                />
              </div>

              <div className="blueprint-field-group">
                <label htmlFor="blueprint-method-input">Cooking Method Overview</label>
                <input
                  id="blueprint-method-input"
                  type="text"
                  className="blueprint-text-input"
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                  placeholder="e.g., One-pot stovetop simmer, ~25 mins"
                />
              </div>

              <div className="blueprint-field-group">
                <div className="blueprint-section-label-row">
                  <label>Ingredients ({keptCount} kept)</label>
                  <span className="blueprint-section-hint">
                    Tap <strong>✕</strong> to remove or <strong>⇄</strong> to swap
                  </span>
                </div>

                <ul className="blueprint-ingredient-list">
                  {ingredients.map((item, idx) => {
                    const isSwapping = activeSwapIdx === idx;
                    return (
                      <li
                        key={item.id}
                        className={`blueprint-ingredient-item ${item.removed ? 'is-removed' : ''}`}
                      >
                        <div className="blueprint-ingredient-main">
                          <div className="blueprint-ingredient-text">
                            {item.amount && (
                              <span className="blueprint-ing-amount">{item.amount}</span>
                            )}
                            <span className="blueprint-ing-name">{item.name}</span>
                            {item.swappedFrom && !item.removed && (
                              <span className="blueprint-swapped-pill">
                                swapped from {item.swappedFrom}
                              </span>
                            )}
                          </div>
                          <div className="blueprint-ingredient-actions">
                            <button
                              type="button"
                              className="blueprint-ing-btn swap"
                              onClick={() => {
                                if (isSwapping) {
                                  setActiveSwapIdx(null);
                                  setCustomSwapText('');
                                } else {
                                  setActiveSwapIdx(idx);
                                  setCustomSwapText('');
                                }
                              }}
                              title="Swap this ingredient"
                              aria-label={`Swap ${item.name}`}
                            >
                              ⇄
                            </button>
                            <button
                              type="button"
                              className={`blueprint-ing-btn ${item.removed ? 'undo' : 'remove'}`}
                              onClick={() => handleToggleRemove(idx)}
                              title={item.removed ? 'Restore ingredient' : 'Remove ingredient'}
                              aria-label={item.removed ? `Restore ${item.name}` : `Remove ${item.name}`}
                            >
                              {item.removed ? '↩' : '✕'}
                            </button>
                          </div>
                        </div>

                        {(isSwapping || (item.removed && item.substitutes.length > 0)) && (
                          <div className="blueprint-swap-panel">
                            {item.substitutes.length > 0 && (
                              <div className="blueprint-swap-chips">
                                {item.substitutes.map((sub) => (
                                  <button
                                    key={sub}
                                    type="button"
                                    className="blueprint-swap-chip"
                                    onClick={() => handleApplySwap(idx, sub)}
                                  >
                                    Use {sub}
                                  </button>
                                ))}
                              </div>
                            )}
                            {isSwapping && (
                              <div className="blueprint-custom-swap-row">
                                <input
                                  type="text"
                                  className="blueprint-custom-swap-input"
                                  placeholder={`Replace "${item.name}" with...`}
                                  value={customSwapText}
                                  onChange={(e) => setCustomSwapText(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      handleApplySwap(idx, customSwapText);
                                    }
                                  }}
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  className="blueprint-apply-swap-btn"
                                  onClick={() => handleApplySwap(idx, customSwapText)}
                                  disabled={!customSwapText.trim()}
                                >
                                  Swap
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>

                <div className="blueprint-add-row">
                  <input
                    type="text"
                    className="blueprint-add-amount"
                    placeholder="Amt"
                    value={newIngAmount}
                    onChange={(e) => setNewIngAmount(e.target.value)}
                  />
                  <input
                    type="text"
                    className="blueprint-add-name"
                    placeholder="Add ingredient..."
                    value={newIngName}
                    onChange={(e) => setNewIngName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddIngredient();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="blueprint-add-btn"
                    onClick={handleAddIngredient}
                    disabled={!newIngName.trim()}
                  >
                    + Add
                  </button>
                </div>
              </div>

              <div className="blueprint-field-group">
                <label htmlFor="blueprint-notes-input">Anything else to tweak?</label>
                <textarea
                  id="blueprint-notes-input"
                  rows={2}
                  className="blueprint-textarea"
                  placeholder="E.g., Make it spicier, cook in an Instant Pot instead, or scale for 6 servings..."
                  value={extraNotes}
                  onChange={(e) => setExtraNotes(e.target.value)}
                />
              </div>
            </>
          )}
        </div>

        <div className="blueprint-modal-footer">
          <button
            type="button"
            className="blueprint-cancel-btn"
            onClick={onCancel}
          >
            Cancel
          </button>
          {!isLoadingPreview && !previewError && (
            <button
              type="button"
              className={`blueprint-confirm-btn ${isMasterpiece ? 'masterpiece' : ''}`}
              onClick={handleConfirm}
              disabled={keptCount === 0}
            >
              {isMasterpiece ? (
                <>
                  <span>✨ Forge Masterpiece</span>
                  <span className="blueprint-confirm-cost">1T</span>
                </>
              ) : (
                <>
                  <span>📝 Forge Draft</span>
                  <span className="blueprint-confirm-cost">Free</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
  );

  if (inline) {
    return <div className="blueprint-inline-wrapper">{cardContent}</div>;
  }

  return (
    <div
      className="blueprint-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="blueprint-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isLoadingPreview) onCancel?.();
      }}
    >
      {cardContent}
    </div>
  );
};

export default RecipeBlueprintModal;
