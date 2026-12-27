// src/utils/ingredientChecker.js
// Zero-API client-side plant-based ingredient & label checker.
// Flags non-vegan ingredients, ambiguous "verify source" additives,
// and Veggie Vault dietary flags (oil, refined sugar, gluten).

const NON_VEGAN_RULES = [
  { term: 'milk', pattern: /\b(whole|skim|nonfat|dried|powdered|condensed|evaporated)?\s*milk\b/i, category: 'Dairy', reason: 'Animal-derived dairy product.', exclude: /\b(oat|almond|soy|coconut|rice|cashew|hemp|pea|flax|hazelnut|macadamia|plant|non-dairy|nondairy|milkweed)\s+milk\b/i },
  { term: 'whey', pattern: /\bwhey\b/i, category: 'Dairy', reason: 'Byproduct of cheese making derived from milk.' },
  { term: 'casein', pattern: /\b(casein|caseinate|sodium caseinate|calcium caseinate)\b/i, category: 'Dairy', reason: 'Milk protein.' },
  { term: 'lactose', pattern: /\blactose\b/i, category: 'Dairy', reason: 'Milk sugar.' },
  { term: 'butter', pattern: /\bbutter(fat|milk)?\b/i, category: 'Dairy', reason: 'Animal-derived dairy fat.', exclude: /\b(peanut|almond|cashew|shea|cocoa|coconut|apple|sunflower|pumpkin|seed|nut|vegan|plant|dairy-free)\s+butter\b/i },
  { term: 'ghee', pattern: /\bghee\b/i, category: 'Dairy', reason: 'Clarified butter made from milk.' },
  { term: 'cream', pattern: /\b(heavy|whipping|sour|sweet)?\s*cream\b/i, category: 'Dairy', reason: 'Animal-derived dairy.', exclude: /\b(cream of tartar|coconut cream|oat cream|cashew cream|soy cream|ice cream bean|non-dairy cream)\b/i },
  { term: 'cheese', pattern: /\bcheese\b/i, category: 'Dairy', reason: 'Typically made from animal milk and sometimes rennet.', exclude: /\b(vegan|plant-based|dairy-free|cashew|almond|nut|cream cheese style)\s+cheese\b/i },
  { term: 'yogurt', pattern: /\byog(h)?urt\b/i, category: 'Dairy', reason: 'Cultured milk product.', exclude: /\b(coconut|almond|soy|oat|cashew|vegan|plant-based|dairy-free)\s+yog(h)?urt\b/i },
  { term: 'egg', pattern: /\b(eggs?|egg whites?|egg yolks?|albumen|albumin|ovalbumin|lysozyme|meringue)\b/i, category: 'Egg', reason: 'Derived from eggs.', exclude: /\beggplant\b/i },
  { term: 'mayonnaise', pattern: /\b(mayonnaise|mayo)\b/i, category: 'Egg', reason: 'Traditionally contains egg yolks.', exclude: /\b(vegan|plant-based|egg-free)\s+(mayonnaise|mayo)\b/i },
  { term: 'gelatin', pattern: /\bgelatin(e)?\b/i, category: 'Animal', reason: 'Derived from animal collagen (skin, bones, connective tissue).' },
  { term: 'collagen', pattern: /\bcollagen\b/i, category: 'Animal', reason: 'Animal-derived structural protein (unless explicitly labeled vegan).' },
  { term: 'lard', pattern: /\blard\b/i, category: 'Animal', reason: 'Rendered pork fat.' },
  { term: 'tallow', pattern: /\b(tallow|suet)\b/i, category: 'Animal', reason: 'Rendered beef or mutton fat.' },
  { term: 'rennet', pattern: /\brennet\b/i, category: 'Animal', reason: 'Enzyme traditionally taken from calf stomach lining (some microbial versions exist).' },
  { term: 'pepsin', pattern: /\b(pepsin|trypsin)\b/i, category: 'Animal', reason: 'Digestive enzyme commonly sourced from animal stomachs.' },
  { term: 'carmine', pattern: /\b(carmine|cochineal|natural red 4|e120)\b/i, category: 'Insect', reason: 'Red food dye made from crushed cochineal insects.' },
  { term: 'shellac', pattern: /\b(shellac|confectioner'?s glaze|resinous glaze|e904)\b/i, category: 'Insect', reason: 'Shiny coating secreted by the female lac bug.' },
  { term: 'honey', pattern: /\b(honey|royal jelly|propolis)\b/i, category: 'Bee', reason: 'Produced by honeybees.', exclude: /\b(honeydew|honeycrisp|honeysuckle)\b/i },
  { term: 'beeswax', pattern: /\b(beeswax|e901)\b/i, category: 'Bee', reason: 'Wax produced by honeybees.' },
  { term: 'l-cysteine', pattern: /\b(l-cysteine|e920)\b/i, category: 'Animal', reason: 'Dough conditioner often derived from duck feathers or pig hair.' },
  { term: 'lanolin', pattern: /\blanolin\b/i, category: 'Animal', reason: 'Wax extracted from sheep wool.' },
  { term: 'isinglass', pattern: /\bisinglass\b/i, category: 'Fish', reason: 'Collagen from fish swim bladders used to fine beer/wine.' },
  { term: 'anchovy', pattern: /\b(anchovy|anchovies|fish sauce|oyster sauce|worcestershire)\b/i, category: 'Fish / Seafood', reason: 'Contains fish or shellfish (check for vegan Worcestershire/sauce versions).' },
  { term: 'meat', pattern: /\b(beef|pork|chicken|turkey|duck|bacon|ham|veal|lamb|mutton|poultry|bone broth|chicken broth|beef broth|meat|pepperoni|sausage|prosciutto)\b/i, category: 'Meat', reason: 'Animal flesh or animal-derived broth.', exclude: /\b(vegan|plant-based|meatless|faux|mock|coconut)\s+(bacon|ham|beef|chicken|turkey|sausage|meat|broth)\b/i },
  { term: 'seafood', pattern: /\b(salmon|tuna|cod|shrimp|prawn|crab|lobster|oyster|clam|mussel|scallop|squid|calamari|octopus|sardine|caviar|krill)\b/i, category: 'Fish / Seafood', reason: 'Fish or shellfish.' },
  { term: 'castoreum', pattern: /\bcastoreum\b/i, category: 'Animal', reason: 'Secretion from beaver scent sacs occasionally used in flavoring.' },
];

const CAUTION_RULES = [
  { term: 'natural flavors', pattern: /\b(natural flavou?rs?|natural flavou?ring)\b/i, category: 'Ambiguous', reason: 'Can be plant- or animal-derived. Contact manufacturer to confirm.' },
  { term: 'mono- & diglycerides', pattern: /\b(mono-?\s*(and|&)?\s*diglycerides?|monoglycerides?|diglycerides?|e471)\b/i, category: 'Ambiguous', reason: 'Emulsifier that can come from vegetable oil or animal fat.' },
  { term: 'glycerin', pattern: /\b(glycerin|glycerine|glycerol|e422)\b/i, category: 'Ambiguous', reason: 'Can be plant-based (vegetable glycerin) or animal-derived.' },
  { term: 'lecithin', pattern: /\blecithin\b/i, category: 'Ambiguous', reason: 'Usually soy or sunflower, but occasionally derived from egg yolks.', exclude: /\b((soy|sunflower|rapeseed|canola)\s+lecithin|lecithin\s*\(\s*(soy|sunflower|rapeseed|canola))/i },
  { term: 'vitamin d3', pattern: /\b(vitamin d3|cholecalciferol)\b/i, category: 'Ambiguous', reason: 'Often derived from sheep wool (lanolin) unless explicitly labeled vegan (lichen).' },
  { term: 'stearic acid', pattern: /\b(stearic acid|magnesium stearate|calcium stearate|e570|e470b)\b/i, category: 'Ambiguous', reason: 'Fatty acid that can be sourced from plants or animal fat.' },
  { term: 'polysorbate', pattern: /\bpolysorbate\s*(60|65|80)?\b/i, category: 'Ambiguous', reason: 'Emulsifier that may contain animal- or plant-derived oleic acid.' },
  { term: 'sodium stearoyl lactylate', pattern: /\b(sodium stearoyl lactylate|calcium stearoyl lactylate|e481|e482)\b/i, category: 'Ambiguous', reason: 'Dough conditioner that can be derived from plants or animal fat.' },
  { term: 'enzymes', pattern: /\benzymes?\b/i, category: 'Ambiguous', reason: 'Can be microbial, plant, or animal-derived (e.g., rennet).' },
  { term: 'lactic acid', pattern: /\blactic acid\b/i, category: 'Ambiguous', reason: 'Usually fermented from plants, though historically linked to dairy — verify if strict.' },
  { term: 'sugar', pattern: /\b(sugar|cane sugar|white sugar|granulated sugar)\b/i, category: 'Ambiguous', reason: 'Conventional refined sugar is sometimes filtered with bone char (organic/raw/beet sugar is typically vegan).', exclude: /\b(organic|beet|coconut|date|maple|unrefined|raw|demerara|turbinado)\s+sugar\b/i },
  { term: 'omega-3', pattern: /\b(omega-?3|dha|epa)\b/i, category: 'Ambiguous', reason: 'Check whether sourced from algae (vegan) or fish oil (not vegan).' },
  { term: 'bone phosphate', pattern: /\b(bone phosphate|e542)\b/i, category: 'Ambiguous', reason: 'Mineral compound often derived from animal bones.' },
  { term: 'datem', pattern: /\b(datem|e472e)\b/i, category: 'Ambiguous', reason: 'Emulsifier typically plant-based, occasionally animal-derived.' },
];

const OIL_RULES = [
  { term: 'Added Oil', pattern: /\b(olive|canola|vegetable|soybean|sunflower|safflower|corn|palm|palm kernel|coconut|avocado|sesame|peanut|cottonseed|grapeseed|rapeseed|rice bran|walnut|flaxseed|hydrogenated|partially hydrogenated)\s+oil\b/i },
  { term: 'Shortening / Margarine', pattern: /\b(shortening|margarine)\b/i },
];

const SUGAR_RULES = [
  {
    term: 'Refined Sugar / Syrup',
    pattern: /\b(cane sugar|white sugar|granulated sugar|brown sugar|powdered sugar|confectioners'? sugar|high fructose corn syrup|corn syrup|glucose syrup|invert sugar|dextrose|sucrose|maltose|maltodextrin|sugar)\b/i,
    exclude: /\b(date|coconut|maple|unrefined|raw|demerara|turbinado)\s+sugar\b|\bsugar[-\s]?free\b|\bno\s+(?:added\s+)?sugar\b|\bzero\s+sugar\b/i,
  },
];

const GLUTEN_RULES = [
  { term: 'Gluten Grain', pattern: /\b(wheat|barley|rye|malt|semolina|durum|spelt|farro|kamut|triticale|vital wheat gluten|seitan|brewer'?s yeast)\b/i, exclude: /\b(gluten-free|buckwheat)\b/i },
  { term: 'Soy Sauce', pattern: /\bsoy sauce\b/i, exclude: /\b(gluten-free|tamari)\b/i },
];

function matchRules(text, rules) {
  const hits = [];
  const seen = new Set();

  for (const rule of rules) {
    const match = text.match(rule.pattern);
    if (!match) continue;
    if (rule.exclude && rule.exclude.test(text)) {
      // Only skip if ALL occurrences are excluded (check a stripped copy)
      const stripped = text.replace(new RegExp(rule.exclude.source, 'gi'), '');
      if (!rule.pattern.test(stripped)) continue;
    }
    const key = rule.term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    hits.push({
      term: rule.term,
      matched: match[0].trim(),
      category: rule.category || '',
      reason: rule.reason || '',
    });
  }
  return hits;
}

export function checkIngredientsText(rawText) {
  const text = String(rawText || '').trim();
  if (!text) {
    return null;
  }

  const nonVegan = matchRules(text, NON_VEGAN_RULES);
  const caution = matchRules(text, CAUTION_RULES);
  const oilHits = matchRules(text, OIL_RULES);
  const sugarHits = matchRules(text, SUGAR_RULES);
  const glutenHits = matchRules(text, GLUTEN_RULES);

  let status = 'vegan';
  if (nonVegan.length > 0) {
    status = 'not-vegan';
  } else if (caution.length > 0) {
    status = 'caution';
  }

  const itemCount = text
    .split(/[,;\n()]+/)
    .map((s) => s.trim())
    .filter(Boolean).length;

  return {
    status,
    nonVegan,
    caution,
    dietaryFlags: {
      hasOil: oilHits.length > 0,
      oilMatches: oilHits.map((h) => h.matched),
      hasRefinedSugar: sugarHits.length > 0,
      sugarMatches: sugarHits.map((h) => h.matched),
      hasGluten: glutenHits.length > 0,
      glutenMatches: glutenHits.map((h) => h.matched),
    },
    itemCount,
    rawText: text,
  };
}

export function buildEmmaCheckPrompt(result) {
  if (!result) return '';
  const snippet = result.rawText.length > 280
    ? `${result.rawText.slice(0, 280)}...`
    : result.rawText;
  return `Check this ingredient list. Start your VERY FIRST line (before any greeting or banter) with the vegan verdict: **✅ Vegan**, **⚠️ Verify Source**, or **❌ Not Vegan**. Then briefly give the WFPB verdict, explain any non-vegan/tricky additives, and suggest a simple whole-food swap if helpful.\n\n${snippet}`;
}

export const EXAMPLE_LABELS = [
  {
    label: 'Clean Oat Milk',
    text: 'Filtered water, organic whole grain oats, sea salt',
  },
  {
    label: 'Sneaky Non-Vegan',
    text: 'Wheat flour, sugar, palm oil, whey powder, natural flavors, carmine, L-cysteine',
  },
  {
    label: 'Ambiguous Label',
    text: 'Rolled oats, cane sugar, sunflower oil, mono- and diglycerides, lecithin, vitamin D3',
  },
];
