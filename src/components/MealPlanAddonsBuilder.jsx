import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../services/api';
import { resolveRecipeImageUrl, getUsdaFoodEmoji } from '../utils/mealPlanUtils';
import ThemedSelect from './ThemedSelect';

const USDA_PORTION_UNITS = [
  { id: 'tbsp', label: 'tbsp (15g)', gramsPerUnit: 15 },
  { id: 'tsp', label: 'tsp (5g)', gramsPerUnit: 5 },
  { id: '1/4 cup', label: '1/4 cup (60g)', gramsPerUnit: 60 },
  { id: '1/2 cup', label: '1/2 cup (120g)', gramsPerUnit: 120 },
  { id: 'cup', label: 'cup (240g)', gramsPerUnit: 240 },
  { id: 'oz', label: 'oz (28.35g)', gramsPerUnit: 28.35 },
  { id: 'lb', label: 'lb (453.6g)', gramsPerUnit: 453.59 },
  { id: 'packet', label: 'packet (10g)', gramsPerUnit: 10 },
  { id: 'serving', label: 'USDA serving', gramsPerUnit: null },
  { id: 'g', label: 'grams (g)', gramsPerUnit: 1 },
];

const normalizeUnitKey = (unitId) => {
  const raw = String(unitId || '').trim().toLowerCase();
  if (!raw) return 'serving';
  if (raw === 'g' || raw === 'gram' || raw === 'grams') return 'g';
  if (raw === 'oz' || raw === 'ounce' || raw === 'ounces') return 'oz';
  if (raw === 'lb' || raw === 'lbs' || raw === 'pound' || raw === 'pounds') return 'lb';
  if (raw === 'cup' || raw === 'cups') return 'cup';
  if (raw === 'tbsp' || raw === 'tbsps' || raw === 'tablespoon' || raw === 'tablespoons') return 'tbsp';
  if (raw === 'tsp' || raw === 'tsps' || raw === 'teaspoon' || raw === 'teaspoons') return 'tsp';
  if (raw === 'ml' || raw === 'milliliter' || raw === 'milliliters') return 'g';
  return raw;
};

const WHOLE_FOOD_PORTION_FALLBACKS = [
  { test: /\bbananas?\b/i, portions: [{ id: 'medium', label: 'medium (118g)', gramsPerUnit: 118 }, { id: 'large', label: 'large (136g)', gramsPerUnit: 136 }, { id: 'small', label: 'small (101g)', gramsPerUnit: 101 }] },
  { test: /\bpears?\b|\bbartlett\b/i, portions: [{ id: 'medium', label: 'medium (178g)', gramsPerUnit: 178 }, { id: 'large', label: 'large (230g)', gramsPerUnit: 230 }, { id: 'small', label: 'small (148g)', gramsPerUnit: 148 }] },
  { test: /\bapples?\b/i, portions: [{ id: 'medium', label: 'medium (182g)', gramsPerUnit: 182 }, { id: 'large', label: 'large (223g)', gramsPerUnit: 223 }, { id: 'small', label: 'small (149g)', gramsPerUnit: 149 }] },
  { test: /\bmedjool\b/i, portions: [{ id: 'whole', label: 'whole date (24g)', gramsPerUnit: 24 }, { id: 'large', label: 'large (24g)', gramsPerUnit: 24 }] },
  { test: /\bdates?\b/i, portions: [{ id: 'whole', label: 'whole date (8g)', gramsPerUnit: 8 }, { id: 'large', label: 'large (24g)', gramsPerUnit: 24 }] },
  { test: /\boranges?\b/i, portions: [{ id: 'medium', label: 'medium (131g)', gramsPerUnit: 131 }, { id: 'large', label: 'large (184g)', gramsPerUnit: 184 }, { id: 'small', label: 'small (96g)', gramsPerUnit: 96 }] },
  { test: /\bavocados?\b/i, portions: [{ id: 'whole', label: 'whole (150g)', gramsPerUnit: 150 }, { id: 'medium', label: 'medium (150g)', gramsPerUnit: 150 }, { id: 'half', label: '1/2 avocado (75g)', gramsPerUnit: 75 }] },
  { test: /\bsweet\s*potato(es)?\b/i, portions: [{ id: 'medium', label: 'medium (130g)', gramsPerUnit: 130 }, { id: 'large', label: 'large (180g)', gramsPerUnit: 180 }] },
  { test: /\bpotato(es)?\b/i, portions: [{ id: 'medium', label: 'medium (173g)', gramsPerUnit: 173 }, { id: 'large', label: 'large (299g)', gramsPerUnit: 299 }, { id: 'small', label: 'small (138g)', gramsPerUnit: 138 }] },
  { test: /\btomato(es)?\b/i, portions: [{ id: 'medium', label: 'medium (123g)', gramsPerUnit: 123 }, { id: 'large', label: 'large (182g)', gramsPerUnit: 182 }, { id: 'small', label: 'small (91g)', gramsPerUnit: 91 }] },
  { test: /\bmang(o|oes)\b/i, portions: [{ id: 'whole', label: 'whole (207g)', gramsPerUnit: 207 }, { id: 'cup', label: 'cup pieces (165g)', gramsPerUnit: 165 }] },
  { test: /\bkiwis?\b/i, portions: [{ id: 'medium', label: 'medium (69g)', gramsPerUnit: 69 }] },
  { test: /\bpeach(es)?\b/i, portions: [{ id: 'medium', label: 'medium (150g)', gramsPerUnit: 150 }] },
  { test: /\bquinoa\b/i, portions: [{ id: 'cup', label: 'cup cooked (185g)', gramsPerUnit: 185 }] },
  { test: /\brice\b/i, portions: [{ id: 'cup', label: 'cup cooked (158g)', gramsPerUnit: 158 }, { id: '1/2 cup', label: '1/2 cup cooked (79g)', gramsPerUnit: 79 }] },
  { test: /\b(oats?|oatmeal)\b/i, portions: [{ id: 'cup', label: 'cup cooked (234g)', gramsPerUnit: 234 }, { id: '1/2 cup', label: '1/2 cup (117g)', gramsPerUnit: 117 }] },
  { test: /\b(pasta|spaghetti|macaroni|penne|noodles?)\b/i, portions: [{ id: 'cup', label: 'cup cooked (140g)', gramsPerUnit: 140 }] },
  { test: /\b(black\s*beans?|chickpeas?|garbanzo|lentils?|kidney\s*beans?|pinto\s*beans?)\b/i, portions: [{ id: 'cup', label: 'cup cooked (172g)', gramsPerUnit: 172 }, { id: '1/2 cup', label: '1/2 cup cooked (86g)', gramsPerUnit: 86 }] },
];

export const getWholeFoodFallbackPortions = (description = '') => {
  const desc = String(description || '');
  for (const rule of WHOLE_FOOD_PORTION_FALLBACKS) {
    if (rule.test.test(desc)) {
      return rule.portions;
    }
  }
  return [];
};

export const getAvailablePortionUnits = (food) => {
  const merged = [];
  const seen = new Set();
  const pushUnit = (u) => {
    if (!u?.id) return;
    const key = String(u.id).toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(u);
  };

  if (Array.isArray(food?.portions)) {
    food.portions.forEach(pushUnit);
  }
  getWholeFoodFallbackPortions(food?.description).forEach(pushUnit);
  USDA_PORTION_UNITS.forEach(pushUnit);
  return merged;
};

const WORD_NUMBER_MAP = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  dozen: 12,
  couple: 2,
};

const normalizeLeadingNumberWords = (input = '') => {
  let s = String(input || '').trim();
  if (!s) return s;

  // Common fractional phrases at start: "half a cup...", "a half cup...", "one and a half cups...", "a quarter cup..."
  const fractionRules = [
    [/^(?:a\s+)?half\s+(?:of\s+)?(?:a\s+|an\s+)?/i, '0.5 '],
    [/^(?:a\s+)?quarter\s+(?:of\s+)?(?:a\s+|an\s+)?/i, '0.25 '],
    [/^three[\s-]+quarters?\s+(?:of\s+)?(?:a\s+|an\s+)?/i, '0.75 '],
    [/^(?:a\s+)?third\s+(?:of\s+)?(?:a\s+|an\s+)?/i, '0.33 '],
    [/^two[\s-]+thirds?\s+(?:of\s+)?(?:a\s+|an\s+)?/i, '0.67 '],
    [/^(?:a\s+)?couple\s+(?:of\s+)?/i, '2 '],
  ];
  for (const [re, rep] of fractionRules) {
    if (re.test(s)) {
      return s.replace(re, rep);
    }
  }

  // "two and a half cups..." -> "2.5 cups..."
  const mixedWordFrac = s.match(
    /^([a-z]+(?:-[a-z]+)?)\s+and\s+(?:a\s+)?(half|quarter|third)\b\s*(.*)$/i
  );
  if (mixedWordFrac) {
    const baseWord = mixedWordFrac[1].toLowerCase();
    if (Object.prototype.hasOwnProperty.call(WORD_NUMBER_MAP, baseWord)) {
      const fracVal =
        mixedWordFrac[2].toLowerCase() === 'half'
          ? 0.5
          : mixedWordFrac[2].toLowerCase() === 'quarter'
            ? 0.25
            : 0.33;
      return `${WORD_NUMBER_MAP[baseWord] + fracVal} ${mixedWordFrac[3]}`.trim();
    }
  }

  // Compound tens or hundreds at start: "twenty-five", "twenty five", "two hundred"
  const hundredMatch = s.match(/^([a-z]+)\s+hundred(?:\s+(?:and\s+)?([a-z]+(?:[\s-][a-z]+)?))?\s+(.+)$/i);
  if (hundredMatch) {
    const hBase = WORD_NUMBER_MAP[hundredMatch[1].toLowerCase()];
    if (hBase && hBase >= 1 && hBase <= 9) {
      let total = hBase * 100;
      if (hundredMatch[2]) {
        const parts = hundredMatch[2].toLowerCase().split(/[\s-]+/);
        const extra = parts.reduce((acc, p) => acc + (WORD_NUMBER_MAP[p] || 0), 0);
        if (extra > 0) {
          total += extra;
          return `${total} ${hundredMatch[3]}`.trim();
        }
        return `${total} ${hundredMatch[2]} ${hundredMatch[3]}`.trim();
      }
      return `${total} ${hundredMatch[3]}`.trim();
    }
  }

  const compoundMatch = s.match(
    /^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]+(one|two|three|four|five|six|seven|eight|nine)\b\s+(.+)$/i
  );
  if (compoundMatch) {
    const val =
      WORD_NUMBER_MAP[compoundMatch[1].toLowerCase()] +
      WORD_NUMBER_MAP[compoundMatch[2].toLowerCase()];
    return `${val} ${compoundMatch[3]}`.trim();
  }

  // Single leading number word ("two cups of...", "twelve almonds")
  const singleWordMatch = s.match(/^([a-z]+)\s+(.+)$/i);
  if (singleWordMatch) {
    const w = singleWordMatch[1].toLowerCase();
    if (Object.prototype.hasOwnProperty.call(WORD_NUMBER_MAP, w)) {
      return `${WORD_NUMBER_MAP[w]} ${singleWordMatch[2]}`.trim();
    }
    if (w === 'a' || w === 'an') {
      return `1 ${singleWordMatch[2]}`.trim();
    }
  }

  return s;
};

export const parseUsdaSearchQuery = (rawQuery = '') => {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) return { searchQuery: '', parsedAmount: null, parsedUnit: null };

  const normalizedInput = normalizeLeadingNumberWords(trimmed);
  const match = normalizedInput.match(
    /^(?:(\d+)\s+(\d+)\/(\d+)|(\d+)\/(\d+)|(\d+(?:\.\d+)?))\s*(?:(cups?|tbsps?|tablespoons?|tsps?|teaspoons?|oz|ounces?|lbs?|pounds?|g|grams?|small|medium|large|whole|pieces?)\b\s*)?(?:of\s+)?(.+)$/i
  );
  if (!match) {
    return { searchQuery: trimmed, parsedAmount: null, parsedUnit: null };
  }

  let amount = null;
  if (match[1] && match[2] && match[3]) {
    amount = Number(match[1]) + Number(match[2]) / Number(match[3]);
  } else if (match[4] && match[5]) {
    amount = Number(match[4]) / Number(match[5]);
  } else if (match[6]) {
    amount = Number(match[6]);
  }

  const rawUnit = match[7] ? normalizeUnitKey(match[7]) : null;
  const normalizedUnit =
    rawUnit === 'pieces' || rawUnit === 'piece'
      ? 'whole'
      : rawUnit;
  const rest = String(match[8] || '').trim();

  if (!rest || !Number.isFinite(amount) || amount <= 0) {
    return { searchQuery: trimmed, parsedAmount: null, parsedUnit: null };
  }

  return {
    searchQuery: rest,
    parsedAmount: Math.round(amount * 100) / 100,
    parsedUnit: normalizedUnit,
  };
};

const computeUsdaGrams = (food, amount, unitId) => {
  const qty = Math.max(0.1, Number(amount) || 1);
  const normUnit = normalizeUnitKey(unitId);

  const foodPortions = Array.isArray(food?.portions) ? food.portions : [];
  const matchedFoodPortion = foodPortions.find(
    (p) => String(p.id).toLowerCase() === String(unitId || '').toLowerCase() || String(p.id).toLowerCase() === normUnit
  );
  if (matchedFoodPortion && Number(matchedFoodPortion.gramsPerUnit) > 0) {
    return Math.round(qty * Number(matchedFoodPortion.gramsPerUnit) * 10) / 10;
  }

  const fallbackPortions = getWholeFoodFallbackPortions(food?.description);
  const matchedFallback = fallbackPortions.find(
    (p) => String(p.id).toLowerCase() === String(unitId || '').toLowerCase() || String(p.id).toLowerCase() === normUnit
  );
  if (matchedFallback && Number(matchedFallback.gramsPerUnit) > 0) {
    return Math.round(qty * Number(matchedFallback.gramsPerUnit) * 10) / 10;
  }

  if (normUnit === 'serving') {
    return Math.round(qty * (Number(food?.servingGrams) || 100) * 10) / 10;
  }
  if (normUnit === 'tbsp' && food?.defaultUnit === 'tbsp' && Number(food?.servingGrams) > 0 && Number(food?.defaultAmount) > 0) {
    const perDefaultTbsp = Number(food.servingGrams) / Number(food.defaultAmount);
    return Math.round(qty * perDefaultTbsp * 10) / 10;
  }
  if (normUnit === 'tsp' && food?.defaultUnit === 'tsp' && Number(food?.servingGrams) > 0 && Number(food?.defaultAmount) > 0) {
    const perDefaultTsp = Number(food.servingGrams) / Number(food.defaultAmount);
    return Math.round(qty * perDefaultTsp * 10) / 10;
  }
  const spec = USDA_PORTION_UNITS.find((u) => u.id === normUnit);
  const perUnit = spec?.gramsPerUnit ?? (Number(food?.servingGrams) || 100);
  return Math.round(qty * perUnit * 10) / 10;
};

const UNREQUESTED_MODIFIERS = [
  'overripe',
  'unripe',
  'underripe',
  'babyfood',
  'chips',
  'candied',
  'dehydrated',
  'freeze-dried',
];

const DRY_STAPLE_REGEX =
  /\b(rice|quinoa|oats?|oatmeal|pasta|spaghetti|macaroni|penne|noodles?|lentils?|chickpeas?|beans?|farro|barley|couscous|bulgur|millet|buckwheat|polenta|grits|amaranth|teff)\b/i;

export const isDryGrainOrLegumeFood = (food) => {
  if (!food) return false;
  const desc = String(food.description || '').toLowerCase();
  if (!DRY_STAPLE_REGEX.test(desc)) return false;
  if (/\b(cooked|boiled|steamed|canned|prepared)\b/i.test(desc)) return false;
  const kcalPer100g = Number(food.calories ?? food.per100g?.calories ?? 0);
  return /\b(uncooked|dry|raw)\b/i.test(desc) || kcalPer100g >= 240;
};

export const getCookedHydrationFactor = (food) => {
  const desc = String(food?.description || '').toLowerCase();
  if (/\b(pasta|spaghetti|macaroni|penne|noodles?|oats?|oatmeal)\b/i.test(desc)) {
    return 2.3;
  }
  return 2.75;
};

export const applyCookedHydrationToFood = (food) => {
  if (!food || !isDryGrainOrLegumeFood(food)) return food;
  const factor = getCookedHydrationFactor(food);
  const p = food.per100g || {};
  const scaleVal = (v) => Math.round(((Number(v) || 0) / factor) * 100) / 100;
  return {
    ...food,
    calories: Math.round((Number(food.calories ?? p.calories ?? 0) / factor) * 10) / 10,
    per100g: {
      ...p,
      calories: Math.round((Number(p.calories || 0) / factor) * 10) / 10,
      protein_g: scaleVal(p.protein_g),
      carbs_g: scaleVal(p.carbs_g),
      fat_g: scaleVal(p.fat_g),
      fiber_g: scaleVal(p.fiber_g),
      microsList: Array.isArray(p.microsList)
        ? p.microsList.map((m) => ({
            ...m,
            amount: scaleVal(m.amount),
          }))
        : [],
    },
  };
};

export const pickBestUsdaFoodMatch = (foods = [], query = '') => {
  if (!Array.isArray(foods) || foods.length === 0) return null;
  const qLower = String(query || '').toLowerCase();
  const tokens = qLower
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
  const isDryQuery = DRY_STAPLE_REGEX.test(qLower);
  const wantsDry = /\b(dry|raw|uncooked)\b/i.test(qLower);

  let best = foods[0];
  let bestScore = -Infinity;

  foods.forEach((food, idx) => {
    const desc = String(food?.description || '').toLowerCase();
    const dataType = String(food?.data_type || '').toLowerCase();
    let score = 0;

    if (dataType.includes('sr legacy')) score += 25;
    else if (dataType.includes('foundation')) score += 23;
    else if (dataType.includes('survey')) score += 16;
    else if (dataType.includes('curated')) score += 14;
    else if (dataType.includes('branded')) score -= 12;

    tokens.forEach((tok) => {
      if (desc.includes(tok)) score += 15;
    });

    if (isDryQuery && !wantsDry) {
      const kcalPer100g = Number(food?.calories ?? food?.per100g?.calories ?? 0);
      if (/\b(cooked|boiled|steamed)\b/i.test(desc)) score += 28;
      else if (/\b(uncooked|dry|raw)\b/i.test(desc)) score -= 28;
      // Penalize concentrated/oiled Branded cooked-grain pouches (>= 180 kcal/100g) vs plain cooked grains (~110-145 kcal/100g)
      if (dataType.includes('branded') && kcalPer100g >= 180) score -= 26;
    }

    UNREQUESTED_MODIFIERS.forEach((mod) => {
      if (desc.includes(mod) && !qLower.includes(mod)) {
        score -= 14;
      }
    });

    // Prefer entries with fuller micronutrient profiles (e.g., Bananas, raw vs sparse Foundation samples)
    const microsCount = Array.isArray(food?.per100g?.microsList)
      ? food.per100g.microsList.filter((m) => Number(m?.amount) > 0).length
      : 0;
    score += Math.min(15, microsCount);

    // Slight preference for shorter, cleaner descriptions and earlier API order
    score -= Math.min(12, desc.length / 12);
    score -= idx * 0.4;

    if (score > bestScore) {
      bestScore = score;
      best = food;
    }
  });

  return best;
};

export const computeUsdaPortionSnapshot = (
  food,
  amount,
  unitId,
  category = 'condiment',
  gramsOverride = null
) => {
  const qty = Math.max(0.1, Number(amount) || 1);
  const parsedOverride = Number(gramsOverride);
  const grams =
    Number.isFinite(parsedOverride) && parsedOverride > 0
      ? Math.round(parsedOverride * 10) / 10
      : computeUsdaGrams(food, qty, unitId);
  const scale = grams / 100;
  const p = food?.per100g || {};

  const microsList = Array.isArray(p.microsList)
    ? p.microsList
        .map((m) => {
          const amt = Math.round((Number(m.amount) || 0) * scale * 100) / 100;
          const dvTarget = Number(m.dvTarget) || 0;
          return {
            nutrient_name: m.nutrient_name || m.name,
            name: m.name || m.nutrient_name,
            amount: amt,
            unit: m.unit || 'mg',
            daily_value_percentage: dvTarget > 0 ? Math.round((amt / dvTarget) * 1000) / 10 : 0,
          };
        })
        .filter((m) => m.amount > 0)
    : [];

  return {
    id: `usda-${food?.fdc_id || 'custom'}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    type: 'usda',
    category,
    fdcId: Number(food?.fdc_id || 0),
    title: String(food?.description || 'USDA Condiment').slice(0, 180),
    dataType: String(food?.data_type || 'USDA FDC'),
    amount: qty,
    unit: unitId,
    grams,
    calories: Math.round((Number(p.calories) || 0) * scale),
    protein_g: Math.round((Number(p.protein_g) || 0) * scale * 10) / 10,
    carbs_g: Math.round((Number(p.carbs_g) || 0) * scale * 10) / 10,
    fat_g: Math.round((Number(p.fat_g) || 0) * scale * 10) / 10,
    fiber_g: Math.round((Number(p.fiber_g) || 0) * scale * 10) / 10,
    micros: microsList,
    per100g: p,
  };
};

export function UsdaFoodSearchPicker({
  onSelectFood,
  actionLabel = 'Add to Meal',
  defaultCategory = 'condiment',
  autoFocusSearch = false,
}) {
  const [query, setQuery] = useState('');
  const [foods, setFoods] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [selectedFood, setSelectedFood] = useState(null);
  const [amount, setAmount] = useState(1);
  const [unit, setUnit] = useState('tbsp');
  const [prepState, setPrepState] = useState('cooked'); // 'cooked' | 'dry'

  const parsedQuery = useMemo(() => parseUsdaSearchQuery(query), [query]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      setSearchError(null);
      try {
        const res = await api.searchUsdaCondiments(parsedQuery.searchQuery);
        if (!active) return;
        const nextFoods = Array.isArray(res?.foods) ? res.foods : [];
        setFoods(nextFoods);
        if (parsedQuery.searchQuery.trim() !== '' && nextFoods.length > 0) {
          const best = pickBestUsdaFoodMatch(nextFoods, parsedQuery.searchQuery);
          if (best) handleChooseFood(best);
        }
      } catch (err) {
        if (!active) return;
        setSearchError(err?.message || 'Unable to search USDA database.');
      } finally {
        if (active) setLoading(false);
      }
    }, parsedQuery.searchQuery.trim() === '' ? 0 : 280);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [parsedQuery.searchQuery]);

  const availableUnits = useMemo(() => getAvailablePortionUnits(selectedFood), [selectedFood]);

  const handleChooseFood = (food) => {
    setSelectedFood(food);
    setPrepState(/\b(dry|raw|uncooked)\b/i.test(query) ? 'dry' : 'cooked');
    const unitsForFood = getAvailablePortionUnits(food);
    const fallbackPortions = getWholeFoodFallbackPortions(food.description);

    if (parsedQuery.parsedAmount) {
      setAmount(parsedQuery.parsedAmount);
      if (parsedQuery.parsedUnit) {
        const exactMatch = unitsForFood.find(
          (u) => u.id.toLowerCase() === parsedQuery.parsedUnit.toLowerCase()
        );
        const partialMatch = unitsForFood.find(
          (u) => u.id.toLowerCase().includes(parsedQuery.parsedUnit.toLowerCase())
        );
        if (exactMatch) setUnit(exactMatch.id);
        else if (partialMatch) setUnit(partialMatch.id);
        else setUnit(unitsForFood[0]?.id || food.defaultUnit || 'serving');
      } else {
        // e.g. "5 bananas" -> prefer food's first whole-food / USDA measure
        const preferred =
          (Array.isArray(food.portions) && food.portions[0]?.id) ||
          fallbackPortions[0]?.id ||
          food.defaultUnit ||
          'serving';
        setUnit(preferred);
      }
    } else {
      setAmount(food.defaultAmount || 1);
      const preferred =
        (Array.isArray(food.portions) && food.portions[0]?.id) ||
        fallbackPortions[0]?.id ||
        food.defaultUnit ||
        'tbsp';
      setUnit(preferred);
    }
  };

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

  const livePreview = useMemo(() => {
    if (!effectiveFood) return null;
    const snap = computeUsdaPortionSnapshot(effectiveFood, amount, unit, defaultCategory);
    if (isDryStapleSelected && prepState === 'cooked' && snap?.title && !/\bcooked\b/i.test(snap.title)) {
      return { ...snap, title: `${snap.title} (Cooked)` };
    }
    return snap;
  }, [effectiveFood, amount, unit, defaultCategory, isDryStapleSelected, prepState]);

  return (
    <div className="mp-usda-search-box">
      <div className="mp-usda-search-input-row">
        <input
          type="search"
          className="mp-picker-search"
          placeholder='Search USDA foods, fruits, grains, or condiments (e.g., "5 bananas", "2 cups quinoa", "ketchup")...'
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus={autoFocusSearch}
        />
      </div>

      {searchError && <div className="mp-error-banner">{searchError}</div>}

      <div className="mp-usda-results-list">
        {loading ? (
          <p className="mp-picker-status">Searching USDA FoodData Central...</p>
        ) : foods.length === 0 ? (
          <p className="mp-picker-status">No USDA foods found for &ldquo;{query}&rdquo;.</p>
        ) : (
          foods.map((food, idx) => {
            const isSel = selectedFood?.description === food.description && selectedFood?.fdc_id === food.fdc_id;
            return (
              <button
                key={`${food.fdc_id}-${food.description}-${idx}`}
                type="button"
                className={`mp-usda-item ${isSel ? 'selected' : ''}`}
                onClick={() => handleChooseFood(food)}
              >
                <div className="mp-usda-item-main">
                  <strong>{food.description}</strong>
                  <span className="mp-usda-item-sub">
                    {food.data_type} • {food.servingLabel}: {food.sampleCalories} kcal
                  </span>
                </div>
                <span className="mp-usda-pick-pill">{isSel ? 'Selected' : 'Select'}</span>
              </button>
            );
          })
        )}
      </div>

      {selectedFood && livePreview && (
        <div className="mp-usda-portion-bar">
          <div className="mp-usda-portion-inputs">
            <label>
              <span>Amount</span>
              <input
                type="number"
                min="0.1"
                max="1000"
                step="0.25"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <label>
              <span>Unit</span>
              <ThemedSelect value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Portion Unit">
                {availableUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.label}
                  </option>
                ))}
              </ThemedSelect>
            </label>
          </div>

          {isDryStapleSelected && (
            <div className="mp-usda-prep-bar">
              <div className="mp-usda-prep-info">
                <strong>Prep State</strong>
                <span>
                  {prepState === 'cooked'
                    ? `Cooked (${getCookedHydrationFactor(selectedFood)}× hydration)`
                    : 'Dry / Uncooked'}
                </span>
              </div>
              <div className="mp-usda-prep-toggle" role="group" aria-label="Preparation state">
                <button
                  type="button"
                  className={`mp-usda-prep-btn ${prepState === 'cooked' ? 'active' : ''}`}
                  onClick={() => setPrepState('cooked')}
                >
                  🍲 Cooked
                </button>
                <button
                  type="button"
                  className={`mp-usda-prep-btn ${prepState === 'dry' ? 'active' : ''}`}
                  onClick={() => setPrepState('dry')}
                >
                  🌾 Dry
                </button>
              </div>
            </div>
          )}

          <div className="mp-usda-preview-summary">
            <span>
              <strong>{livePreview.title}</strong> ({livePreview.grams}g)
            </span>
            <span>
              {livePreview.calories} kcal • {livePreview.protein_g}g P • {livePreview.carbs_g}g C • {livePreview.fat_g}g F • {livePreview.fiber_g}g Fiber
            </span>
          </div>

          <button
            type="button"
            className="mp-save-btn mp-usda-confirm-btn"
            onClick={() => {
              onSelectFood(livePreview);
              setSelectedFood(null);
            }}
          >
            {actionLabel}
          </button>
        </div>
      )}
    </div>
  );
}

const SAUCE_SIDE_KEYWORDS = /\b(sauce|dressing|gravy|dip|salsa|hummus|guacamole|pesto|glaze|aioli|mayo|tahini|ketchup|chutney|mustard|broth|slaw|side|fries|salad|broccoli|rice|beans|vegetables)\b/i;

export default function MealPlanAddonsBuilder({
  addons = [],
  onChange,
  plannableRecipes = [],
  defaultTab = 'usda',
}) {
  const [sourceTab, setSourceTab] = useState(defaultTab); // 'usda' | 'recipe'
  const [recipeQuery, setRecipeQuery] = useState('');
  const [selectedAddonRecipeId, setSelectedAddonRecipeId] = useState('');
  const [recipeServings, setRecipeServings] = useState(0.5);
  const [recipeCategory, setRecipeCategory] = useState('sauce');

  const sortedAddonRecipes = useMemo(() => {
    const q = recipeQuery.trim().toLowerCase();
    return [...plannableRecipes]
      .filter((r) => {
        if (!q) return true;
        return (
          (r.title || '').toLowerCase().includes(q) ||
          (r.authorName || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aMatch = SAUCE_SIDE_KEYWORDS.test(a.title || '') ? 0 : 1;
        const bMatch = SAUCE_SIDE_KEYWORDS.test(b.title || '') ? 0 : 1;
        if (aMatch !== bMatch) return aMatch - bMatch;
        return (a.title || '').localeCompare(b.title || '');
      });
  }, [plannableRecipes, recipeQuery]);

  const handleAddRecipeAddon = () => {
    const rid = Number(selectedAddonRecipeId);
    const rec = plannableRecipes.find((r) => Number(r.id) === rid);
    if (!rec) return;
    const serv = Math.max(0.25, Math.min(20, Math.round((Number(recipeServings) || 1) * 4) / 4));
    const nextAddon = {
      id: `rec-${rec.id}-${Date.now()}`,
      type: 'recipe',
      category: recipeCategory,
      recipeId: Number(rec.id),
      title: rec.title,
      imageUrl: rec.imageUrl || null,
      isPublic: Boolean(rec.isPublic),
      servings: serv,
      calories: Number(rec.calories || 0),
      protein_g: Number(rec.protein_g || 0),
      carbs_g: Number(rec.carbs_g || 0),
      fat_g: Number(rec.fat_g || 0),
      fiber_g: Number(rec.fiber_g || 0),
      micros: Array.isArray(rec.micros) ? rec.micros : [],
    };
    onChange([...addons, nextAddon]);
    setSelectedAddonRecipeId('');
  };

  const handleRemoveAddon = (id) => {
    onChange(addons.filter((item) => item.id !== id));
  };

  const handleUpdateRecipeServings = (id, delta) => {
    onChange(
      addons.map((item) => {
        if (item.id !== id) return item;
        if (item.type === 'usda') {
          const nextAmt = Math.max(0.25, Math.round(((Number(item.amount) || 1) + delta) * 4) / 4);
          if (item.per100g) {
            return {
              ...computeUsdaPortionSnapshot(
                {
                  fdc_id: item.fdcId,
                  description: item.title,
                  data_type: item.dataType,
                  defaultAmount: item.amount,
                  defaultUnit: item.unit,
                  servingGrams: item.grams / Math.max(0.1, Number(item.amount) || 1),
                  per100g: item.per100g,
                },
                nextAmt,
                item.unit,
                item.category
              ),
              id: item.id,
            };
          }
          const ratio = nextAmt / Math.max(0.1, Number(item.amount) || 1);
          return {
            ...item,
            amount: nextAmt,
            grams: Math.round((Number(item.grams) || 15) * ratio * 10) / 10,
            calories: Math.round((Number(item.calories) || 0) * ratio),
            protein_g: Math.round((Number(item.protein_g) || 0) * ratio * 10) / 10,
            carbs_g: Math.round((Number(item.carbs_g) || 0) * ratio * 10) / 10,
            fat_g: Math.round((Number(item.fat_g) || 0) * ratio * 10) / 10,
            fiber_g: Math.round((Number(item.fiber_g) || 0) * ratio * 10) / 10,
          };
        }
        const nextServ = Math.max(0.25, Math.min(20, Math.round(((Number(item.servings) || 1) + delta) * 4) / 4));
        return { ...item, servings: nextServ };
      })
    );
  };

  return (
    <div className="mp-addons-builder">
      <div className="mp-addons-header">
        <div>
          <h4>🥣 Sauces, Sides &amp; Condiments</h4>
          <p>Added servings and USDA condiments are automatically counted in your daily tally.</p>
        </div>
      </div>

      {addons.length > 0 && (
        <div className="mp-addons-chip-list">
          {addons.map((ad) => {
            const isUsda = ad.type === 'usda';
            const cal = isUsda
              ? Math.round(Number(ad.calories) || 0)
              : Math.round((Number(ad.calories) || 0) * (Number(ad.servings) || 1));
            const portionStr = isUsda
              ? `${ad.amount} ${ad.unit} (${ad.grams}g)`
              : `${ad.servings} serving${Number(ad.servings) === 1 ? '' : 's'}`;
            return (
              <div key={ad.id} className={`mp-addon-chip ${isUsda ? 'usda' : 'recipe'}`}>
                <span className="mp-addon-chip-icon">{isUsda ? getUsdaFoodEmoji(ad.title) : ad.category === 'side' ? '🥗' : '🥣'}</span>
                <div className="mp-addon-chip-text">
                  <strong>{ad.title}</strong>
                  <span>
                    {portionStr} • +{cal} kcal
                  </span>
                </div>
                <div className="mp-addon-chip-controls">
                  <button
                    type="button"
                    onClick={() => handleUpdateRecipeServings(ad.id, -0.25)}
                    title="Decrease portion"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUpdateRecipeServings(ad.id, 0.25)}
                    title="Increase portion"
                  >
                    +
                  </button>
                  <button
                    type="button"
                    className="remove"
                    onClick={() => handleRemoveAddon(ad.id)}
                    title="Remove sauce/side"
                  >
                    ✕
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mp-addons-tabs" role="tablist">
        <button
          type="button"
          className={sourceTab === 'usda' ? 'active' : ''}
          onClick={() => setSourceTab('usda')}
        >
          🔍 Search USDA Condiments &amp; Sides
        </button>
        <button
          type="button"
          className={sourceTab === 'recipe' ? 'active' : ''}
          onClick={() => setSourceTab('recipe')}
        >
          📖 Attach Vault Sauce / Side Recipe
        </button>
      </div>

      {sourceTab === 'usda' ? (
        <UsdaFoodSearchPicker
          actionLabel="+ Attach Condiment / Side"
          onSelectFood={(usdaPortion) => onChange([...addons, usdaPortion])}
        />
      ) : (
        <div className="mp-recipe-addon-panel">
          <div className="mp-recipe-addon-filters">
            <input
              type="search"
              className="mp-picker-search"
              placeholder="Search Vault sauce, dip, gravy, or side recipes..."
              value={recipeQuery}
              onChange={(e) => setRecipeQuery(e.target.value)}
            />
            <ThemedSelect
              value={recipeCategory}
              onChange={(e) => setRecipeCategory(e.target.value)}
              className="mp-recipe-addon-cat"
              aria-label="Sauce or side category"
            >
              <option value="sauce">🥣 Sauce / Dressing</option>
              <option value="side">🥗 Side Dish</option>
            </ThemedSelect>
          </div>

          <div className="mp-recipe-addon-select-row">
            <ThemedSelect
              value={selectedAddonRecipeId}
              onChange={(e) => setSelectedAddonRecipeId(e.target.value)}
              className="mp-recipe-addon-dropdown"
              aria-label="Choose a Vault Sauce or Side Recipe"
            >
              <option value="">-- Choose a Vault Sauce / Side Recipe --</option>
              {sortedAddonRecipes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title} {r.calories ? `(${r.calories} kcal/srv)` : ''}
                </option>
              ))}
            </ThemedSelect>

            <label className="mp-recipe-addon-servings">
              <span>Servings</span>
              <input
                type="number"
                min="0.25"
                max="20"
                step="0.25"
                value={recipeServings}
                onChange={(e) => setRecipeServings(e.target.value)}
              />
            </label>

            <button
              type="button"
              className="mp-save-btn"
              disabled={!selectedAddonRecipeId}
              onClick={handleAddRecipeAddon}
            >
              + Attach
            </button>
          </div>

          {sortedAddonRecipes.length > 0 && !selectedAddonRecipeId && (
            <div className="mp-recipe-quick-thumbs">
              {sortedAddonRecipes.slice(0, 6).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className="mp-recipe-quick-chip"
                  onClick={() => setSelectedAddonRecipeId(String(r.id))}
                >
                  <img
                    src={resolveRecipeImageUrl(r)}
                    alt=""
                    onError={(e) => {
                      e.currentTarget.src = '/og-vault-preview.jpg';
                    }}
                  />
                  <span>{r.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
