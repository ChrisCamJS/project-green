import { api } from '../services/api';
import {
  pickBestUsdaFoodMatch,
  computeUsdaPortionSnapshot,
  getAvailablePortionUnits,
  getWholeFoodFallbackPortions,
  parseUsdaSearchQuery,
} from '../components/MealPlanAddonsBuilder';

const NUTRIENT_MATCHERS = [
  { key: 'calories', label: 'Calories', regex: /\b(calories|kcal|energy)\b/i },
  { key: 'protein_g', label: 'Protein', regex: /\b(protein)\b/i },
  { key: 'carbs_g', label: 'Carbs', regex: /\b(carbs?|carbohydrates?)\b/i },
  { key: 'fat_g', label: 'Fat', regex: /\b(fats?|lipids?)\b/i },
  { key: 'fiber_g', label: 'Dietary Fiber', regex: /\b(fiber|dietary\s+fiber)\b/i },
  { key: 'Vitamin C', label: 'Vitamin C', regex: /\b(vitamin\s*c|vit\s*c|ascorbic\s+acid)\b/i },
  { key: 'Vitamin A', label: 'Vitamin A', regex: /\b(vitamin\s*a|vit\s*a|beta\s*carotene|retinol)\b/i },
  { key: 'Vitamin B12', label: 'Vitamin B12', regex: /\b(vitamin\s*b-?12|b-?12|cobalamin)\b/i },
  { key: 'Vitamin B6', label: 'Vitamin B6', regex: /\b(vitamin\s*b-?6|b-?6)\b/i },
  { key: 'Vitamin E', label: 'Vitamin E', regex: /\b(vitamin\s*e|vit\s*e)\b/i },
  { key: 'Vitamin K', label: 'Vitamin K', regex: /\b(vitamin\s*k|vit\s*k)\b/i },
  { key: 'Folate', label: 'Folate', regex: /\b(folate|folic\s+acid|vitamin\s*b-?9|b-?9)\b/i },
  { key: 'Iron', label: 'Iron', regex: /\b(iron)\b/i },
  { key: 'Calcium', label: 'Calcium', regex: /\b(calcium)\b/i },
  { key: 'Potassium', label: 'Potassium', regex: /\b(potassium)\b/i },
  { key: 'Magnesium', label: 'Magnesium', regex: /\b(magnesium)\b/i },
  { key: 'Zinc', label: 'Zinc', regex: /\b(zinc)\b/i },
  { key: 'Selenium', label: 'Selenium', regex: /\b(selenium)\b/i },
  { key: 'Sodium', label: 'Sodium', regex: /\b(sodium|salt)\b/i },
  { key: 'Saturated Fat', label: 'Saturated Fat', regex: /\b(saturated\s+fat)\b/i },
];

/**
 * Extracts a clean food lookup query from conversational nutrition questions like:
 * - "Hey Emma, how much vitamin c is in an orange?"
 * - "How many calories in 2 cups cooked quinoa?"
 * - "What are the nutrients in 100g spinach?"
 */
function parseNutritionQuestion(rawText = '') {
  const text = String(rawText || '').trim();
  if (!text || text.length > 180) return null;

  // Never intercept recipe creation, meal scheduling, or multi-sentence requests
  if (
    /\b(recipe|make me|create|cook|schedule|add .* to .* (plan|calendar|day|breakfast|lunch|dinner|snack)|remove|delete|swap|substitut)\b/i.test(
      text
    )
  ) {
    return null;
  }

  const isNutritionQuestion =
    /\b(how much|how many|what(?:'s| is| are) the|nutrition(?:al)?|nutrients|macros|micros|calories|kcal|vitamin|protein|carbs?|fiber|iron|calcium|potassium|magnesium|zinc|selenium|folate|sodium)\b/i.test(
      text
    ) && /\b(in|for|of|per)\b/i.test(text);

  if (!isNutritionQuestion) return null;

  const requestedNutrients = NUTRIENT_MATCHERS.filter((m) => m.regex.test(text));

  // Extract food phrase after "in / of / for"
  const foodMatch = text.match(
    /(?:\b(?:is|are)\s+(?:there\s+)?in|\bin|\bof|\bfor)\s+(?:a|an|the\s+)?([^?!.,;]+)[?!.]*$/i
  );
  let foodPhrase = foodMatch ? foodMatch[1].trim() : '';
  foodPhrase = foodPhrase
    .replace(/^(?:a|an|the|some)\s+/i, '')
    .replace(/\b(?:please|thanks|thank you|emma)\b/gi, '')
    .trim();

  if (!foodPhrase || foodPhrase.length < 2) return null;

  return {
    foodPhrase,
    requestedNutrients,
  };
}

/**
 * Answers direct food nutrition questions directly from the USDA FoodData Central DB
 * for Premium & Admin users — costing 0 Gemini tokens.
 * Returns null if the prompt isn't a direct USDA food lookup or no match is found.
 */
export async function tryAnswerNutritionFromUsda(rawMessage, user) {
  const isPremiumOrAdmin = Boolean(
    user &&
      (user.is_admin === 1 ||
        user.is_admin === '1' ||
        user.is_admin === true ||
        user.account_tier === 'premium')
  );
  if (!isPremiumOrAdmin) return null;

  const parsed = parseNutritionQuestion(rawMessage);
  if (!parsed) return null;

  const { searchQuery, parsedAmount, parsedUnit } = parseUsdaSearchQuery(parsed.foodPhrase);
  const queryToSearch = (searchQuery || parsed.foodPhrase).trim();
  if (!queryToSearch) return null;

  try {
    const res = await api.searchUsdaCondiments(queryToSearch, { explorer: true });
    const foods = Array.isArray(res?.foods) ? res.foods : [];
    if (foods.length === 0) return null;

    const bestFood = pickBestUsdaFoodMatch(foods, queryToSearch);
    if (!bestFood) return null;

    const unitsForFood = getAvailablePortionUnits(bestFood);
    const fallbackPortions = getWholeFoodFallbackPortions(bestFood.description);

    const amount = parsedAmount || bestFood.defaultAmount || 1;
    let unit = bestFood.defaultUnit || 'serving';
    if (parsedUnit) {
      const exact = unitsForFood.find((u) => u.id.toLowerCase() === parsedUnit.toLowerCase());
      const partial = unitsForFood.find((u) => u.id.toLowerCase().includes(parsedUnit.toLowerCase()));
      unit = exact?.id || partial?.id || unitsForFood[0]?.id || unit;
    } else {
      unit =
        (Array.isArray(bestFood.portions) && bestFood.portions[0]?.id) ||
        fallbackPortions[0]?.id ||
        bestFood.defaultUnit ||
        'serving';
    }

    const snap = computeUsdaPortionSnapshot(bestFood, amount, unit, 'food');
    const microsMap = new Map(
      (snap.micros || []).map((m) => [String(m.nutrient_name || m.name || '').toLowerCase(), m])
    );

    const lines = [];
    lines.push(
      `Here is the exact **USDA FoodData Central** data for **${snap.amount} ${snap.unit} of ${snap.title}** (${snap.grams}g):`
    );

    if (parsed.requestedNutrients.length > 0) {
      const highlights = parsed.requestedNutrients
        .map((req) => {
          if (req.key === 'calories') return `🔥 **Calories:** ${snap.calories} kcal`;
          if (req.key === 'protein_g') return `💪 **Protein:** ${snap.protein_g}g`;
          if (req.key === 'carbs_g') return `🥖 **Carbs:** ${snap.carbs_g}g`;
          if (req.key === 'fat_g') return `🥑 **Fat:** ${snap.fat_g}g`;
          if (req.key === 'fiber_g') return `🌾 **Dietary Fiber:** ${snap.fiber_g}g`;
          const foundMicro = microsMap.get(req.key.toLowerCase());
          if (foundMicro) {
            return `🧬 **${foundMicro.name}:** ${foundMicro.amount} ${foundMicro.unit} (${foundMicro.daily_value_percentage}% DV)`;
          }
          return `🧬 **${req.label}:** 0 (negligible / not detected in this USDA entry)`;
        })
        .filter(Boolean);
      if (highlights.length > 0) {
        lines.push('', highlights.join('\n'));
      }
    }

    lines.push(
      '',
      `**Macros:** ${snap.calories} kcal · ${snap.protein_g}g protein · ${snap.carbs_g}g carbs · ${snap.fat_g}g fat · ${snap.fiber_g}g fiber`
    );

    const topMicros = [...(snap.micros || [])]
      .sort((a, b) => (b.daily_value_percentage || 0) - (a.daily_value_percentage || 0))
      .slice(0, 6);
    if (topMicros.length > 0) {
      lines.push(
        `**Top Micronutrients:** ${topMicros
          .map((m) => `${m.name} ${m.amount}${m.unit} (${m.daily_value_percentage}% DV)`)
          .join(' · ')}`
      );
    }

    lines.push('', '_Pulled directly from the USDA database (0 AI tokens used)._');
    return lines.join('\n');
  } catch {
    return null;
  }
}
