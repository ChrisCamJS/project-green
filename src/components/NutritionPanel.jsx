import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import './NutritionPanel.css';

const formatIngredientLabel = (rawLabel = '') => {
    const cleaned = String(rawLabel || '')
        .replace(/,\s*raw\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return '';
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
};

const formatMacroBreakdownDetail = (detail = '') =>
    String(detail || '')
        .replace(/\bC\b/g, 'carbs')
        .replace(/\bF\b/g, 'fat')
        .replace(/\bP\b/g, 'protein')
        .replace(/\s*per\s+srv\b/gi, '')
        .replace(/\s*\/\s*/g, ' · ')
        .trim();

const parseUsdaMathSummary = (rawText = '') => {
    const trimmed = String(rawText || '').trim();
    if (!trimmed) return null;

    const match = trimmed.match(/^USDA FoodData Central\s*\(([^)]+)\):\s*(.+)$/i);
    if (!match) return null;

    const meta = match[1].replace(/,\s*/g, ' · ').trim();
    const items = match[2]
        .split(';')
        .map((chunk) => chunk.trim())
        .filter(Boolean)
        .map((chunk) => {
            const parts = chunk.match(/^([\d.]+\s*g)\s+(.+?)\s*\(([^)]+)\)$/i);
            if (!parts) {
                return { grams: '', ingredient: chunk, detail: '', rawDetail: '' };
            }
            return {
                grams: parts[1].replace(/\s+/g, ''),
                ingredient: formatIngredientLabel(parts[2]),
                detail: formatMacroBreakdownDetail(parts[3]),
                rawDetail: parts[3],
            };
        });

    return { meta, items };
};

const parseIngredientMacroValue = (rawDetail = '', macroKey = 'protein') => {
    const text = String(rawDetail || '');
    if (macroKey === 'calories') {
        const m = text.match(/([\d.]+)\s*kcal/i);
        if (m) return parseFloat(m[1]) || 0;
        const p = parseIngredientMacroValue(text, 'protein');
        const f = parseIngredientMacroValue(text, 'fat');
        const c = parseIngredientMacroValue(text, 'carbs');
        return Math.round(p * 4 + f * 9 + c * 4);
    }
    if (macroKey === 'protein') {
        const m = text.match(/([\d.]+)\s*g\s*(?:P|protein)\b/i);
        return m ? parseFloat(m[1]) || 0 : 0;
    }
    if (macroKey === 'fat') {
        const m = text.match(/([\d.]+)\s*g\s*(?:F|fat)\b/i);
        return m ? parseFloat(m[1]) || 0 : 0;
    }
    if (macroKey === 'carbs') {
        const m = text.match(/([\d.]+)\s*g\s*(?:C|carbs?)\b/i);
        return m ? parseFloat(m[1]) || 0 : 0;
    }
    return 0;
};

const parseMicroSourcesList = (rawText = '') => {
    const trimmed = String(rawText || '').trim();
    if (!trimmed || /\(0 in matched ingredients\)/i.test(trimmed)) {
        return [];
    }
    const stripped = trimmed
        .replace(/^USDA\s+FDC\s*(?:—|-|--)\s*primary\s+sources:\s*/i, '')
        .trim();
    if (!stripped) return [];

    // New format uses ';' between ingredients; legacy format had comma-separated USDA names without amounts
    const chunks = stripped.includes(';') ? stripped.split(';') : [stripped];

    return chunks
        .map((chunk) => chunk.trim())
        .filter(Boolean)
        .map((chunk) => {
            const m = chunk.match(/^(.+?)\s*\(([\d.]+)\s*([a-zA-Zµμ]+)?\)$/);
            if (!m) {
                return { name: formatIngredientLabel(chunk), amount: null, unit: '' };
            }
            return {
                name: formatIngredientLabel(m[1]),
                amount: parseFloat(m[2]) || 0,
                unit: m[3] || '',
            };
        });
};

const formatMicroSourceNote = (rawText = '') => {
    const trimmed = String(rawText || '').trim();
    if (!trimmed || /\(0 in matched ingredients\)/i.test(trimmed)) {
        return null;
    }

    const stripped = trimmed
        .replace(/^USDA\s+FDC\s*(?:—|-|--)\s*primary\s+sources:\s*/i, '')
        .replace(/,\s*raw\b/gi, '')
        .trim();

    if (!stripped) return null;
    return `Sources: ${stripped}`;
};

const NutritionPanel = ({
    macros,
    micros,
    canRecalculate = false,
    isRecalculating = false,
    onRecalculate = null,
    recalculateMessage = null,
}) => {
    const [isExpanded, setIsExpanded] = useState(false);
    const [showUsdaBreakdown, setShowUsdaBreakdown] = useState(false);
    const [showMacroMath, setShowMacroMath] = useState(() => {
        try {
            return localStorage.getItem('vv_recipe_macro_math') === '1';
        } catch {
            return false;
        }
    });
    const [microGridView, setMicroGridView] = useState(() => {
        try {
            return localStorage.getItem('vv_recipe_micro_grid') !== '0';
        } catch {
            return true;
        }
    });
    const [sourceModal, setSourceModal] = useState(null);

    const toggleMacroMath = () => {
        setShowMacroMath((prev) => {
            const next = !prev;
            try {
                localStorage.setItem('vv_recipe_macro_math', next ? '1' : '0');
            } catch {
                // Ignore storage errors
            }
            return next;
        });
    };

    const toggleMicroGrid = () => {
        setMicroGridView((prev) => {
            const next = !prev;
            try {
                localStorage.setItem('vv_recipe_micro_grid', next ? '1' : '0');
            } catch {
                // Ignore storage errors
            }
            return next;
        });
    };

    const hasMacros = Boolean(macros);
    const safeMicros = Array.isArray(micros) ? micros : [];

    // Guard clause: if both are missing or empty, show the fallback (plus owner USDA calculate button)
    if (!hasMacros && safeMicros.length === 0) {
        return (
            <div className="nutrition-panel">
                <div className="nutrition-panel-header">
                    <h3>Macro &amp; Math Transparency</h3>
                    {canRecalculate && onRecalculate && (
                        <button
                            type="button"
                            className="recalculate-usda-btn no-print"
                            onClick={onRecalculate}
                            disabled={isRecalculating}
                            title="Calculate nutrition directly from USDA FoodData Central"
                        >
                            {isRecalculating ? '🧮 Calculating USDA...' : '🔬 Calculate with USDA'}
                        </button>
                    )}
                </div>
                {recalculateMessage && (
                    <p className="recalculate-usda-feedback no-print" role="status">
                        {recalculateMessage}
                    </p>
                )}
                <p className="vault-error">Nutritional data is missing. Check back later.</p>
            </div>
        );
    }

    const proteinGrams = macros?.protein_g ? parseFloat(macros.protein_g) : 0;
    const fatGrams = macros?.fat_g ? parseFloat(macros.fat_g) : 0;
    const carbGrams = macros?.carbs_g ? parseFloat(macros.carbs_g) : 0;

    const proteinCals = Math.round(proteinGrams * 4);
    const fatCals = Math.round(fatGrams * 9);
    const carbCals = Math.round(carbGrams * 4);
    const totalCalculatedCals = proteinCals + fatCals + carbCals;

    const usdaSummary = parseUsdaMathSummary(macros?.math_calculations);
    const displayedMicros = isExpanded ? safeMicros : safeMicros.slice(0, 6);

    const openMacroSources = (macroKey, label, totalVal, unit) => {
        const items = (usdaSummary?.items || [])
            .map((it) => {
                const amt = parseIngredientMacroValue(it.rawDetail, macroKey);
                return {
                    name: it.ingredient,
                    grams: it.grams,
                    amount: Math.round(amt * 10) / 10,
                    unit,
                };
            })
            .filter((it) => it.amount > 0)
            .sort((a, b) => b.amount - a.amount);

        const sumFromItems = items.reduce((acc, it) => acc + it.amount, 0);
        const denom = sumFromItems > 0 ? sumFromItems : totalVal;

        setSourceModal({
            title: `${label} Sources`,
            totalStr: `${totalVal} ${unit}`,
            dvStr: null,
            sources: items.map((it) => ({
                ...it,
                sharePct: denom > 0 ? Math.min(100, Math.round((it.amount / denom) * 100)) : 0,
            })),
            fallbackNote:
                items.length === 0
                    ? macros?.math_calculations || 'Ingredient-level macro breakdown is available for USDA-calculated recipes.'
                    : null,
        });
    };

    const openMicroSources = (micro) => {
        const totalAmt = parseFloat(micro.amount) || 0;
        const dvVal = parseFloat(micro.daily_value_percentage) || 0;
        const parsed = parseMicroSourcesList(micro.math_calculations);

        setSourceModal({
            title: `${micro.nutrient_name} Sources`,
            totalStr: `${totalAmt} ${micro.unit}`,
            dvStr: dvVal > 0 ? `${dvVal}% DV` : null,
            sources: parsed.map((src) => ({
                name: src.name,
                grams: '',
                amount: src.amount,
                unit: src.unit || micro.unit,
                sharePct:
                    src.amount !== null && totalAmt > 0
                        ? Math.min(100, Math.round((src.amount / totalAmt) * 100))
                        : 0,
            })),
            fallbackNote:
                parsed.length === 0
                    ? 'Primary ingredient sources were not recorded for this micronutrient.'
                    : null,
        });
    };

    return (
        <div className="nutrition-panel">
            <div className="nutrition-panel-header">
                <h3>Macro &amp; Math Transparency</h3>
                <div className="nutrition-panel-header-actions no-print">
                    {canRecalculate && onRecalculate && (
                        <button
                            type="button"
                            className="recalculate-usda-btn"
                            onClick={onRecalculate}
                            disabled={isRecalculating}
                            title="Recalculate macros & micronutrients from USDA FoodData Central (Free)"
                        >
                            {isRecalculating ? '🧮 Calculating USDA...' : '🔬 Recalculate (USDA)'}
                        </button>
                    )}
                    <button
                        type="button"
                        className="toggle-math-btn"
                        onClick={toggleMacroMath}
                        aria-expanded={showMacroMath}
                        title="Show or hide macro calorie math equations"
                    >
                        {showMacroMath ? 'Hide Math' : 'Show Math'}
                    </button>
                </div>
            </div>

            {recalculateMessage && (
                <div className="recalculate-usda-feedback no-print" role="status">
                    {recalculateMessage}
                </div>
            )}

            <div className="macro-proofs">
                <button
                    type="button"
                    className="macro-proof-row is-clickable"
                    onClick={() => openMacroSources('protein', 'Protein', proteinGrams, 'g')}
                    title="Click to see which ingredients provide Protein"
                >
                    <span className="macro-proof-label"><strong>Protein:</strong> {proteinGrams}g</span>
                    {showMacroMath && (
                        <span className="macro-proof-math">{proteinGrams}g × 4 kcal = {proteinCals} kcal</span>
                    )}
                </button>
                <button
                    type="button"
                    className="macro-proof-row is-clickable"
                    onClick={() => openMacroSources('fat', 'Fat', fatGrams, 'g')}
                    title="Click to see which ingredients provide Fat"
                >
                    <span className="macro-proof-label"><strong>Fat:</strong> {fatGrams}g</span>
                    {showMacroMath && (
                        <span className="macro-proof-math">{fatGrams}g × 9 kcal = {fatCals} kcal</span>
                    )}
                </button>
                <button
                    type="button"
                    className="macro-proof-row is-clickable"
                    onClick={() => openMacroSources('carbs', 'Carbs', carbGrams, 'g')}
                    title="Click to see which ingredients provide Carbs"
                >
                    <span className="macro-proof-label"><strong>Carbs:</strong> {carbGrams}g</span>
                    {showMacroMath && (
                        <span className="macro-proof-math">{carbGrams}g × 4 kcal = {carbCals} kcal</span>
                    )}
                </button>
                <button
                    type="button"
                    className="macro-proof-total is-clickable"
                    onClick={() => openMacroSources('calories', 'Calories', totalCalculatedCals, 'kcal')}
                    title="Click to see calorie breakdown by ingredient"
                >
                    <strong>Total Calculated Energy:</strong>
                    <span>{totalCalculatedCals} kcal</span>
                </button>

                {usdaSummary ? (
                    <div className="usda-calc-card">
                        <div className="usda-calc-header">
                            <div className="usda-calc-title-group">
                                <span className="usda-badge">✅ USDA FoodData Central</span>
                                <span className="usda-meta">{usdaSummary.meta}</span>
                            </div>
                            {usdaSummary.items.length > 0 && (
                                <button
                                    type="button"
                                    className="usda-toggle-btn no-print"
                                    onClick={() => setShowUsdaBreakdown((prev) => !prev)}
                                    aria-expanded={showUsdaBreakdown}
                                >
                                    {showUsdaBreakdown ? 'Hide breakdown ▴' : 'Show breakdown ▾'}
                                </button>
                            )}
                        </div>
                        {showUsdaBreakdown && usdaSummary.items.length > 0 && (
                            <ul className="usda-breakdown-list">
                                {usdaSummary.items.map((item, idx) => (
                                    <li key={`${item.ingredient}-${idx}`} className="usda-breakdown-item">
                                        <div className="usda-breakdown-top">
                                            <span className="usda-breakdown-name">{item.ingredient}</span>
                                            {item.grams && (
                                                <span className="usda-breakdown-grams">{item.grams} batch</span>
                                            )}
                                        </div>
                                        {item.detail && (
                                            <div className="usda-breakdown-detail">
                                                Per serving: {item.detail}
                                            </div>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                ) : (
                    macros?.math_calculations && (
                        <div className="legacy-calc-note">
                            <strong>Engine Calculations:</strong> {macros.math_calculations}
                        </div>
                    )
                )}
            </div>

            {safeMicros.length > 0 && (
                <>
                    <div className="micro-section-header">
                        <h4 className="micro-heading">Detailed Micronutrients</h4>
                        <div className="micro-header-controls">
                            <span className="micro-serving-tag">Per serving</span>
                            <button
                                type="button"
                                className="toggle-math-btn no-print"
                                onClick={toggleMicroGrid}
                                title="Switch between compact grid and detailed table"
                            >
                                {microGridView ? '📋 Table' : '⊞ Grid'}
                            </button>
                        </div>
                    </div>

                    {microGridView ? (
                        <div className="micro-compact-grid">
                            {displayedMicros.map((micro) => {
                                const dvValue = parseFloat(micro.daily_value_percentage) || 0;
                                const barWidth = Math.min(100, Math.max(0, dvValue));
                                return (
                                    <button
                                        key={micro.id || micro.nutrient_name}
                                        type="button"
                                        className="micro-compact-card"
                                        onClick={() => openMicroSources(micro)}
                                        title={`Click to see ${micro.nutrient_name} sources`}
                                    >
                                        <div className="micro-compact-top">
                                            <strong>{micro.nutrient_name}</strong>
                                            <span className="micro-compact-dv">{dvValue}%</span>
                                        </div>
                                        <div className="micro-compact-amt">
                                            {parseFloat(micro.amount)} {micro.unit}
                                        </div>
                                        <div className="micro-dv-bar" aria-hidden="true">
                                            <div
                                                className="micro-dv-fill"
                                                style={{ width: `${barWidth}%` }}
                                            />
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    ) : (
                        <table className="micro-table">
                            <thead>
                                <tr>
                                    <th className="micro-th-left">Nutrient</th>
                                    <th className="micro-th-right">Amount</th>
                                    <th className="micro-th-right">% DV</th>
                                </tr>
                            </thead>
                            <tbody>
                                {displayedMicros.map((micro) => {
                                    const dvValue = parseFloat(micro.daily_value_percentage) || 0;
                                    const barWidth = Math.min(100, Math.max(0, dvValue));
                                    const sourceNote = formatMicroSourceNote(micro.math_calculations);

                                    return (
                                        <tr
                                            key={micro.id || micro.nutrient_name}
                                            className="micro-row-clickable"
                                            onClick={() => openMicroSources(micro)}
                                            title={`Click to see ${micro.nutrient_name} sources`}
                                        >
                                            <td className="micro-name-cell">
                                                <span className="micro-name-title">{micro.nutrient_name}</span>
                                                {sourceNote && (
                                                    <span className="micro-source-note">{sourceNote}</span>
                                                )}
                                            </td>
                                            <td className="micro-num-cell">
                                                {parseFloat(micro.amount)} {micro.unit}
                                            </td>
                                            <td className="micro-dv-cell">
                                                <span className="micro-dv-value">{dvValue}%</span>
                                                <div className="micro-dv-bar" aria-hidden="true">
                                                    <div
                                                        className="micro-dv-fill"
                                                        style={{ width: `${barWidth}%` }}
                                                    />
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}

                    {safeMicros.length > 6 && (
                        <button
                            type="button"
                            className="toggle-micros-btn no-print"
                            onClick={() => setIsExpanded(!isExpanded)}
                        >
                            {isExpanded ? 'Collapse Micros ⬆️' : `View All ${safeMicros.length} Micros ⬇️`}
                        </button>
                    )}
                </>
            )}

            {sourceModal &&
                createPortal(
                    <div
                        className="np-source-backdrop"
                        role="dialog"
                        aria-modal="true"
                        aria-label={sourceModal.title}
                        onClick={(e) => {
                            if (e.target === e.currentTarget) setSourceModal(null);
                        }}
                    >
                        <div className="np-source-modal" onClick={(e) => e.stopPropagation()}>
                            <div className="np-source-header">
                                <h3>🧬 {sourceModal.title}</h3>
                                <button
                                    type="button"
                                    className="np-source-close"
                                    onClick={() => setSourceModal(null)}
                                    aria-label="Close modal"
                                >
                                    ✕
                                </button>
                            </div>

                            <div className="np-source-summary">
                                <span>
                                    Per Serving: <strong>{sourceModal.totalStr}</strong>
                                </span>
                                {sourceModal.dvStr && (
                                    <span className="np-source-dv-pill">{sourceModal.dvStr}</span>
                                )}
                            </div>

                            {sourceModal.sources.length === 0 ? (
                                <p className="np-source-empty">{sourceModal.fallbackNote}</p>
                            ) : (
                                <div className="np-source-list">
                                    {sourceModal.sources.map((src, idx) => (
                                        <div key={`${src.name}-${idx}`} className="np-source-row">
                                            <div className="np-source-row-top">
                                                <strong>{src.name}</strong>
                                                {src.amount !== null && (
                                                    <span className="np-source-val">
                                                        {src.amount} {src.unit}
                                                        {src.sharePct > 0 ? ` (${src.sharePct}%)` : ''}
                                                    </span>
                                                )}
                                            </div>
                                            {src.amount === null && (
                                                <div className="np-source-sub">
                                                    {canRecalculate
                                                        ? 'Click "Recalculate (USDA)" above to load per-ingredient amounts.'
                                                        : 'Per-ingredient amounts are available after USDA recalculation.'}
                                                </div>
                                            )}
                                            {src.grams && (
                                                <div className="np-source-sub">{src.grams} batch</div>
                                            )}
                                            {src.sharePct > 0 && (
                                                <div className="micro-dv-bar" aria-hidden="true">
                                                    <div
                                                        className="micro-dv-fill"
                                                        style={{ width: `${src.sharePct}%` }}
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}

                            <div className="np-source-footer">
                                <button
                                    type="button"
                                    className="toggle-micros-btn"
                                    onClick={() => setSourceModal(null)}
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
};

export default NutritionPanel;
