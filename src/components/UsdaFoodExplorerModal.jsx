import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import ThemedSelect from './ThemedSelect';
import {
  applyCookedHydrationToFood,
  computeUsdaPortionSnapshot,
  getAvailablePortionUnits,
  getCookedHydrationFactor,
  isDryGrainOrLegumeFood,
  parseUsdaSearchQuery,
  pickBestUsdaFoodMatch,
} from './MealPlanAddonsBuilder';
import './UsdaFoodExplorerModal.css';

const ORDERED_16_MICROS = [
  { name: 'Dietary Fiber', unit: 'g' },
  { name: 'Sodium', unit: 'mg' },
  { name: 'Saturated Fat', unit: 'g' },
  { name: 'Potassium', unit: 'mg' },
  { name: 'Iron', unit: 'mg' },
  { name: 'Calcium', unit: 'mg' },
  { name: 'Magnesium', unit: 'mg' },
  { name: 'Zinc', unit: 'mg' },
  { name: 'Vitamin C', unit: 'mg' },
  { name: 'Vitamin A', unit: 'mcg' },
  { name: 'Folate', unit: 'mcg' },
  { name: 'Vitamin K', unit: 'mcg' },
  { name: 'Vitamin B6', unit: 'mg' },
  { name: 'Vitamin E', unit: 'mg' },
  { name: 'Vitamin B12', unit: 'mcg' },
  { name: 'Selenium', unit: 'mcg' },
];

const MEAL_SLOT_OPTIONS = [
  { value: 'breakfast', label: '🌅 Breakfast' },
  { value: 'lunch', label: '☀️ Lunch' },
  { value: 'dinner', label: '🌙 Dinner' },
  { value: 'snack', label: '🍎 Snack' },
];

const QUICK_EXAMPLES = [
  '1 medium orange',
  '1 cup cooked quinoa',
  '100g raw spinach',
  '2 tbsp chia seeds',
];

function getLocalTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function UsdaFoodExplorerModal({
  isOpen,
  onClose,
  defaultDate,
  defaultSlot = 'snack',
  onAddedToMealPlan,
  promptAddToMealPlan = true,
  hideMealPlannerLink = false,
}) {
  const { user } = useAuth();
  const isPremiumOrAdmin = Boolean(
    user &&
      (user.is_admin === 1 ||
        user.is_admin === '1' ||
        user.is_admin === true ||
        user.role === 'admin' ||
        user.is_premium === 1 ||
        user.is_premium === '1' ||
        user.is_premium === true)
  );
  const [query, setQuery] = useState('');
  const searchInputRef = useRef(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [results, setResults] = useState([]);
  const [hasSearched, setHasSearched] = useState(false);

  const [selectedFood, setSelectedFood] = useState(null);
  const [amount, setAmount] = useState(1);
  const [unitId, setUnitId] = useState('serving');
  const [showAllMicros, setShowAllMicros] = useState(false);
  const [microsViewMode, setMicrosViewMode] = useState('grid'); // 'grid' | 'table'
  const [prepState, setPrepState] = useState('cooked'); // 'cooked' | 'dry'

  const [planDate, setPlanDate] = useState(defaultDate || getLocalTodayIso());
  const [mealSlot, setMealSlot] = useState(defaultSlot || 'snack');
  const [addingToPlan, setAddingToPlan] = useState(false);
  const [addSuccessMsg, setAddSuccessMsg] = useState('');
  const [addErrorMsg, setAddErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setPlanDate(defaultDate || getLocalTodayIso());
      setMealSlot(defaultSlot || 'snack');
      setAddSuccessMsg('');
      setAddErrorMsg('');
      setShowAllMicros(false);
    }
  }, [isOpen, defaultDate, defaultSlot]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const applyFoodSelection = (food, parsedAmount = null, parsedUnit = null) => {
    setSelectedFood(food);
    setAddSuccessMsg('');
    setAddErrorMsg('');
    if (!food) return;

    const units = getAvailablePortionUnits(food);
    const unitValues = new Set(units.map((u) => u.id));

    let nextAmount = parsedAmount ?? (Number(food.defaultAmount) || 1);
    let nextUnit = parsedUnit || food.defaultUnit || units[0]?.id || 'serving';

    if (parsedUnit && unitValues.has(parsedUnit)) {
      nextUnit = parsedUnit;
    } else if (parsedUnit === 'medium' && unitValues.has('whole')) {
      nextUnit = 'whole';
    } else if (!unitValues.has(nextUnit)) {
      nextUnit = units[0]?.id || 'serving';
    }

    setAmount(nextAmount);
    setUnitId(nextUnit);
  };

  const runSearch = async (rawInput) => {
    const trimmed = String(rawInput ?? query).trim();
    if (!trimmed) return;

    setSearching(true);
    setSearchError(null);
    setHasSearched(true);
    setAddSuccessMsg('');
    setAddErrorMsg('');

    try {
      const parsed = parseUsdaSearchQuery(trimmed);
      const searchTerm = parsed.searchQuery || trimmed;
      const wantsDry = /\b(dry|raw|uncooked)\b/i.test(trimmed);
      setPrepState(wantsDry ? 'dry' : 'cooked');
      const res = await api.searchUsdaCondiments(searchTerm, { explorer: true });

      if (!res?.success) {
        setSearchError(res?.message || 'Unable to search USDA database.');
        setResults([]);
        setSelectedFood(null);
        return;
      }

      const foods = Array.isArray(res.foods) ? res.foods : [];
      setResults(foods);

      if (foods.length > 0) {
        const best = pickBestUsdaFoodMatch(foods, searchTerm) || foods[0];
        applyFoodSelection(best, parsed.parsedAmount, parsed.parsedUnit);
      } else {
        setSelectedFood(null);
      }
    } catch (err) {
      setSearchError(err?.message || 'USDA search failed. Please try again.');
      setResults([]);
      setSelectedFood(null);
    } finally {
      setSearching(false);
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    runSearch(query);
  };

  const handleQuickExample = (example) => {
    setQuery(example);
    runSearch(example);
  };

  const availableUnits = useMemo(() => {
    if (!selectedFood) return [];
    return getAvailablePortionUnits(selectedFood);
  }, [selectedFood]);

  const isDryStapleSelected = useMemo(
    () => isDryGrainOrLegumeFood(selectedFood),
    [selectedFood]
  );

  const effectiveFood = useMemo(() => {
    if (!selectedFood) return null;
    if (isDryStapleSelected && prepState === 'cooked') {
      return applyCookedHydrationToFood(selectedFood);
    }
    return selectedFood;
  }, [selectedFood, isDryStapleSelected, prepState]);

  const snapshot = useMemo(() => {
    if (!effectiveFood) return null;
    const safeAmount = Math.max(0.05, Number(amount) || 1);
    const snap = computeUsdaPortionSnapshot(effectiveFood, safeAmount, unitId, 'side');
    if (isDryStapleSelected && prepState === 'cooked' && snap?.title && !/\bcooked\b/i.test(snap.title)) {
      return { ...snap, title: `${snap.title} (Cooked)` };
    }
    return snap;
  }, [effectiveFood, amount, unitId, isDryStapleSelected, prepState]);

  const microsMap = useMemo(() => {
    const map = new Map();
    if (Array.isArray(snapshot?.micros)) {
      snapshot.micros.forEach((m) => {
        const key = String(m.nutrient_name || m.name || '').trim().toLowerCase();
        if (key) map.set(key, m);
      });
    }
    return map;
  }, [snapshot]);

  const enrichedMicros = useMemo(() => {
    if (!snapshot) return [];
    return ORDERED_16_MICROS.map(({ name, unit: defaultUnit }) => {
      const m = microsMap.get(name.toLowerCase());
      const isFiberFallback = !m && name === 'Dietary Fiber' && Number(snapshot.fiber_g) > 0;
      const amt = isFiberFallback ? snapshot.fiber_g : (m?.amount ?? 0);
      const unit = m?.unit || defaultUnit;
      const dv = isFiberFallback
        ? Math.round((Number(snapshot.fiber_g) / 28) * 1000) / 10
        : (m?.daily_value_percentage ?? 0);
      const barPct = Math.min(100, Math.max(0, Number(dv) || 0));
      return { name, amt, unit, dv, barPct };
    });
  }, [snapshot, microsMap]);

  const displayedMicros = useMemo(() => {
    if (showAllMicros) return enrichedMicros;
    return [...enrichedMicros].sort((a, b) => b.dv - a.dv).slice(0, 6);
  }, [enrichedMicros, showAllMicros]);

  const handleAddToMealPlan = async () => {
    if (!snapshot || !user) return;
    setAddingToPlan(true);
    setAddSuccessMsg('');
    setAddErrorMsg('');
    try {
      const res = await api.addMealPlanEntry({
        entry_type: 'usda',
        custom_item: snapshot,
        plan_date: planDate,
        meal_slot: mealSlot,
        servings: 1,
        notes: '',
        addons: [],
      });

      if (res?.success) {
        const slotLabel =
          MEAL_SLOT_OPTIONS.find((s) => s.value === mealSlot)?.label.replace(/^[^\s]+\s/, '') ||
          mealSlot;
        setAddSuccessMsg(`Added "${snapshot.title}" to ${planDate} (${slotLabel})!`);
        onAddedToMealPlan?.({ snapshot, planDate, mealSlot });
      } else {
        setAddErrorMsg(res?.message || 'Unable to add food to your Meal Plan.');
      }
    } catch (err) {
      setAddErrorMsg(err?.message || 'Unable to add food to your Meal Plan.');
    } finally {
      setAddingToPlan(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="usda-explorer-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="usda-explorer-title"
    >
      <div className="usda-explorer-modal">
        <div className="usda-explorer-header">
          <div>
            <div className="usda-explorer-badge">
              {isPremiumOrAdmin ? '🔬 PREMIUM • ZERO AI TOKENS' : '🔬 FREE USDA LOOKUP • CORE MACROS'}
            </div>
            <h2 id="usda-explorer-title" className="usda-explorer-title">
              USDA Food Explorer
            </h2>
            <p className="usda-explorer-subtitle">
              {isPremiumOrAdmin
                ? 'Look up exact macros & all 16 micronutrients from USDA FoodData Central.'
                : 'Unlimited USDA searches for Calories, Protein, Carbs, Fat & Fiber.'}
            </p>
          </div>
          <button
            type="button"
            className="usda-explorer-close-btn"
            onClick={onClose}
            aria-label="Close USDA Food Explorer"
          >
            ✕
          </button>
        </div>

        <form className="usda-explorer-search-form" onSubmit={handleSearchSubmit}>
          <div className="usda-explorer-search-input-wrap">
            <input
              ref={searchInputRef}
              type="text"
              className="usda-explorer-search-input"
              placeholder='Try "1 medium orange", "2 cups cooked quinoa", or "raw kale"...'
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
            {query && (
              <button
                type="button"
                className="usda-explorer-clear-btn"
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label="Clear search"
                title="Clear search"
              >
                ×
              </button>
            )}
          </div>
          <button
            type="submit"
            className="usda-explorer-search-btn"
            disabled={searching || !query.trim()}
          >
            {searching ? 'Searching...' : '🔍 Look Up'}
          </button>
        </form>

        <div className="usda-explorer-examples">
          <span className="usda-explorer-examples-label">Quick try:</span>
          {QUICK_EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              className="usda-explorer-example-chip"
              onClick={() => handleQuickExample(ex)}
            >
              {ex}
            </button>
          ))}
        </div>

        {searchError && (
          <div className="usda-explorer-alert usda-explorer-alert--error">
            ⚠️ {searchError}
          </div>
        )}

        {hasSearched && !searching && !searchError && results.length === 0 && (
          <div className="usda-explorer-empty">
            No USDA FoodData Central matches found for &ldquo;{query}&rdquo;. Try a simpler whole-food term like &ldquo;orange&rdquo; or &ldquo;black beans&rdquo;.
          </div>
        )}

        {results.length > 0 && (
          <div className="usda-explorer-body">
            {/* Match switcher */}
            <div className="usda-explorer-matches">
              <div className="usda-explorer-section-label">
                USDA Matches ({results.length})
              </div>
              <div className="usda-explorer-match-list">
                {results.map((food) => {
                  const fdcKey = food.fdc_id ?? food.fdcId;
                  const active = (selectedFood?.fdc_id ?? selectedFood?.fdcId) === fdcKey;
                  const dataTypeLabel = food.data_type ?? food.dataType;
                  return (
                    <button
                      key={fdcKey}
                      type="button"
                      className={`usda-explorer-match-item ${active ? 'active' : ''}`}
                      onClick={() => applyFoodSelection(food)}
                    >
                      <span className="usda-explorer-match-name">{food.description}</span>
                      <span className="usda-explorer-match-meta">
                        {food.calories ?? food.per100g?.calories ?? 0} kcal / 100g
                        {dataTypeLabel ? ` • ${dataTypeLabel}` : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Food Breakdown */}
            {selectedFood && snapshot && (
              <div className="usda-explorer-detail">
                <div className="usda-explorer-food-head">
                  <div>
                    <h3 className="usda-explorer-food-name">{snapshot.title}</h3>
                    <span className="usda-explorer-food-fdc">
                      FDC #{snapshot.fdcId} • {snapshot.grams}g total portion
                    </span>
                  </div>
                </div>

                {/* Portion Adjuster */}
                <div className="usda-explorer-portion-bar">
                  <label className="usda-explorer-portion-label">
                    Amount
                    <input
                      type="number"
                      min="0.1"
                      step="0.25"
                      className="usda-explorer-amount-input"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                  </label>
                  <div className="usda-explorer-unit-select">
                    <span className="usda-explorer-portion-label-text">Unit</span>
                    <ThemedSelect
                      value={unitId}
                      onChange={(e) => setUnitId(e.target.value)}
                      aria-label="Portion unit"
                    >
                      {availableUnits.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.label}
                        </option>
                      ))}
                    </ThemedSelect>
                  </div>
                </div>

                {isDryStapleSelected && (
                  <div className="usda-explorer-prep-bar">
                    <div className="usda-explorer-prep-info">
                      <strong>Preparation State</strong>
                      <span>
                        {prepState === 'cooked'
                          ? `Adjusted for cooked water absorption (${getCookedHydrationFactor(selectedFood)}× weight)`
                          : 'Showing raw / dry uncooked USDA density'}
                      </span>
                    </div>
                    <div className="usda-explorer-prep-toggle" role="group" aria-label="Preparation state">
                      <button
                        type="button"
                        className={`usda-explorer-prep-btn ${prepState === 'cooked' ? 'active' : ''}`}
                        onClick={() => setPrepState('cooked')}
                      >
                        🍲 Cooked
                      </button>
                      <button
                        type="button"
                        className={`usda-explorer-prep-btn ${prepState === 'dry' ? 'active' : ''}`}
                        onClick={() => setPrepState('dry')}
                      >
                        🌾 Dry / Uncooked
                      </button>
                    </div>
                  </div>
                )}

                {/* Macros */}
                <div className="usda-explorer-macros-grid">
                  <div className="usda-explorer-macro-card calories">
                    <span className="macro-val">{Math.round(snapshot.calories)}</span>
                    <span className="macro-lbl">Calories</span>
                  </div>
                  <div className="usda-explorer-macro-card">
                    <span className="macro-val">{snapshot.protein_g}g</span>
                    <span className="macro-lbl">Protein</span>
                  </div>
                  <div className="usda-explorer-macro-card">
                    <span className="macro-val">{snapshot.carbs_g}g</span>
                    <span className="macro-lbl">Carbs</span>
                  </div>
                  <div className="usda-explorer-macro-card">
                    <span className="macro-val">{snapshot.fat_g}g</span>
                    <span className="macro-lbl">Fat</span>
                  </div>
                  <div className="usda-explorer-macro-card">
                    <span className="macro-val">{snapshot.fiber_g}g</span>
                    <span className="macro-lbl">Fiber</span>
                  </div>
                </div>

                {/* All 16 Micronutrients */}
                {isPremiumOrAdmin ? (
                  <>
                    <div className="usda-explorer-micros-header">
                      <span className="usda-explorer-section-label">
                        {showAllMicros ? 'All 16 Detailed Micronutrients' : 'Top 6 Micronutrients'}
                      </span>
                      <div className="usda-explorer-micros-header-right">
                        <span className="usda-explorer-micros-note">
                          Per {snapshot.amount} {snapshot.unit} ({snapshot.grams}g)
                        </span>
                        <button
                          type="button"
                          className="usda-explorer-view-toggle-btn"
                          onClick={() =>
                            setMicrosViewMode((prev) => (prev === 'grid' ? 'table' : 'grid'))
                          }
                          title={
                            microsViewMode === 'grid'
                              ? 'Switch to compact table view'
                              : 'Switch to card grid view'
                          }
                        >
                          {microsViewMode === 'grid' ? '📋 Table' : '⊞ Grid'}
                        </button>
                      </div>
                    </div>
                    {microsViewMode === 'grid' ? (
                      <div className="usda-explorer-micros-grid">
                        {displayedMicros.map(({ name, amt, unit, dv, barPct }) => (
                          <div key={name} className="usda-explorer-micro-card">
                            <div className="usda-explorer-micro-top">
                              <span className="usda-explorer-micro-name">{name}</span>
                              <span className="usda-explorer-micro-dv">{dv}% DV</span>
                            </div>
                            <div className="usda-explorer-micro-amt">
                              {amt} {unit}
                            </div>
                            <div className="usda-explorer-micro-bar">
                              <div
                                className="usda-explorer-micro-bar-fill"
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="usda-explorer-micros-table-wrap">
                        <table className="usda-explorer-micros-table">
                          <thead>
                            <tr>
                              <th>Nutrient</th>
                              <th>Amount</th>
                              <th>% DV</th>
                            </tr>
                          </thead>
                          <tbody>
                            {displayedMicros.map(({ name, amt, unit, dv }) => (
                              <tr key={name}>
                                <td className="micro-col-name">{name}</td>
                                <td className="micro-col-amt">
                                  {amt} {unit}
                                </td>
                                <td className="micro-col-dv">
                                  <span className="usda-explorer-micro-dv">{dv}%</span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <button
                      type="button"
                      className="usda-explorer-micros-toggle-btn"
                      onClick={() => setShowAllMicros((prev) => !prev)}
                    >
                      {showAllMicros ? 'Show Top 6 Micros ⬆' : 'View All 16 Micros ⬇'}
                    </button>
                  </>
                ) : (
                  <div className="usda-explorer-locked-box">
                    <span>
                      🔒 <strong>All 16 Detailed Micronutrients (% DV)</strong> are unlocked with Premium Membership.
                    </span>
                    <Link to="/buy-tokens" className="usda-explorer-upgrade-link" onClick={onClose}>
                      Upgrade to Premium →
                    </Link>
                  </div>
                )}

                {/* Add to Meal Planner Prompt */}
                {promptAddToMealPlan && user && (
                  <div className={`usda-explorer-mealplan-box ${!isPremiumOrAdmin ? 'locked' : ''}`}>
                    {isPremiumOrAdmin ? (
                      <>
                        <div className="usda-explorer-mealplan-prompt">
                          📅 Want to add <strong>{snapshot.title}</strong> to your Meal Planner for daily nutrition tracking?
                        </div>
                        <div className="usda-explorer-mealplan-controls">
                          <input
                            type="date"
                            className="usda-explorer-date-input"
                            value={planDate}
                            onChange={(e) => setPlanDate(e.target.value)}
                            aria-label="Meal plan date"
                          />
                          <div className="usda-explorer-slot-select">
                            <ThemedSelect
                              value={mealSlot}
                              onChange={(e) => setMealSlot(e.target.value)}
                              aria-label="Meal slot"
                            >
                              {MEAL_SLOT_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </ThemedSelect>
                          </div>
                          <button
                            type="button"
                            className="usda-explorer-add-plan-btn"
                            onClick={handleAddToMealPlan}
                            disabled={addingToPlan}
                          >
                            {addingToPlan ? 'Adding...' : '➕ Add to Meal Plan'}
                          </button>
                        </div>
                        {addSuccessMsg && (
                          <div className="usda-explorer-alert usda-explorer-alert--success">
                            <span>✅ {addSuccessMsg}</span>
                            {!hideMealPlannerLink && (
                              <Link
                                to="/meal-planner"
                                className="usda-explorer-plan-link"
                                onClick={onClose}
                              >
                                View Meal Planner →
                              </Link>
                            )}
                          </div>
                        )}
                        {addErrorMsg && (
                          <div className="usda-explorer-alert usda-explorer-alert--error">
                            ⚠️ {addErrorMsg}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="usda-explorer-locked-plan-row">
                        <span>
                          🔒 <strong>Add to Meal Plan</strong> is a Premium feature for full daily macro &amp; micro tracking.
                        </span>
                        <Link to="/buy-tokens" className="usda-explorer-upgrade-link" onClick={onClose}>
                          Upgrade to Premium →
                        </Link>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
