// Shared helpers for Meal Planner calendar formatting, slots, and recipe image URLs

export const MEAL_SLOTS = [
  { id: 'breakfast', label: 'Breakfast', icon: '🌅' },
  { id: 'lunch', label: 'Lunch', icon: '🥗' },
  { id: 'dinner', label: 'Dinner', icon: '🍽️' },
  { id: 'snack', label: 'Snack', icon: '🍎' },
];

export const getMealSlotMeta = (slotId) =>
  MEAL_SLOTS.find((s) => s.id === slotId) || MEAL_SLOTS[2];

export const formatDateYMD = (dateObj) => {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const parseDateYMD = (ymd) => {
  if (!ymd || typeof ymd !== 'string') return new Date();
  const [y, m, d] = ymd.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d);
};

export const addDaysYMD = (ymd, deltaDays) => {
  const dt = parseDateYMD(ymd);
  dt.setDate(dt.getDate() + deltaDays);
  return formatDateYMD(dt);
};

export const resolveRecipeImageUrl = (recipeOrPath, apiBaseUrl = import.meta.env.VITE_API_BASE_URL) => {
  const raw =
    typeof recipeOrPath === 'string'
      ? recipeOrPath
      : recipeOrPath?.imageUrl || recipeOrPath?.image_url || '';

  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.includes('default-veggie-vault-placeholder')) {
    return '/og-vault-preview.jpg';
  }
  if (trimmed.startsWith('http') || trimmed.startsWith('data:')) {
    return trimmed;
  }
  const cleanBase = String(apiBaseUrl || '').replace(/\/+$/, '');
  return `${cleanBase}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
};

/**
 * Derives the lightweight *_thumb.webp URL for a resolved recipe image URL.
 * Returns the original URL unchanged for placeholders, external hosts, data URIs,
 * OG preview images, or already-thumbnailed paths.
 */
export const deriveThumbUrl = (resolvedUrl) => {
  const url = String(resolvedUrl || '').trim();
  if (!url || url.startsWith('data:') || url.includes('default-veggie-vault-placeholder') || url.includes('/og-vault-preview.jpg')) {
    return url;
  }

  const qIdx = url.indexOf('?');
  const hIdx = url.indexOf('#');
  const cut = [qIdx, hIdx].filter((i) => i !== -1).sort((a, b) => a - b)[0];
  const base = cut !== undefined ? url.slice(0, cut) : url;
  const suffix = cut !== undefined ? url.slice(cut) : '';

  const match = base.match(/^(.*\/images\/)([^/?#]+)\.(jpg|jpeg|png|webp|gif)$/i);
  if (!match) return url;

  const [, prefix, stem] = match;
  if (/_thumb$/i.test(stem) || /^og_/i.test(stem)) {
    return url;
  }

  return `${prefix}${stem}_thumb.webp${suffix}`;
};

const USDA_FOOD_EMOJI_RULES = [
  // Fruits (specific first)
  [/\bbananas?\b/i, '🍌'],
  [/\bpears?\b|\bbartlett\b/i, '🍐'],
  [/\bapples?\b|\bapplesauce\b/i, '🍎'],
  [/\boranges?\b|\bmandarins?\b|\btangerines?\b|\bclementines?\b/i, '🍊'],
  [/\blemon(s|ade)?\b/i, '🍋'],
  [/\blimes?\b/i, '🍋‍🟩'],
  [/\bwatermelons?\b/i, '🍉'],
  [/\bmelons?\b|\bcantaloupe\b|\bhoneydew\b/i, '🍈'],
  [/\bgrapes?\b|\braisins?\b/i, '🍇'],
  [/\bstrawberr(y|ies)\b/i, '🍓'],
  [/\bblueberr(y|ies)\b/i, '🫐'],
  [/\bberr(y|ies)\b|\braspberr|\bblackberr|\bcranberr/i, '🫐'],
  [/\bcherri?e?s?\b/i, '🍒'],
  [/\bpeach(es)?\b|\bnectarines?\b|\bapricots?\b|\bplums?\b/i, '🍑'],
  [/\bmang(o|oes)\b/i, '🥭'],
  [/\bpineapples?\b/i, '🍍'],
  [/\bkiwis?\b/i, '🥝'],
  [/\bcoconuts?\b/i, '🥥'],
  [/\bavocados?\b|\bguacamole\b/i, '🥑'],
  [/\bdates?\b|\bmedjool\b|\bdeglet\b|\bfigs?\b/i, '🌴'],

  // Vegetables & Fungi
  [/\bsweet\s*potato(es)?\b|\byams?\b/i, '🍠'],
  [/\bpotato(es)?\b/i, '🥔'],
  [/\btomato(es)?\b|\bketchup\b|\bmarinara\b|\bsalsa\b/i, '🍅'],
  [/\beggplants?\b|\baubergine\b/i, '🍆'],
  [/\bbroccoli\b/i, '🥦'],
  [/\bcarrots?\b/i, '🥕'],
  [/\bcorn\b|\bmaize\b|\bpopcorn\b/i, '🌽'],
  [/\bpeppers?\b|\bjalapeno\b|\bchili\b|\bpoblano\b|\bhabanero\b/i, '🌶️'],
  [/\bbell\s*pepper/i, '🫑'],
  [/\bcucumbers?\b|\bpickles?\b/i, '🥒'],
  [/\bmushrooms?\b/i, '🍄'],
  [/\bonions?\b|\bshallots?\b|\bscallions?\b/i, '🧅'],
  [/\bgarlic\b/i, '🧄'],
  [/\bspinach\b|\bkale\b|\blettuce\b|\barugula\b|\bcabbage\b|\bgreens\b|\bsalad\b|\bcelery\b|\basparagus\b|\bzucchini\b/i, '🥬'],
  [/\bpeas?\b|\bedamame\b|\bsnap\s*peas?\b/i, '🫛'],
  [/\bolives?\b/i, '🫒'],

  // Beans, Legumes, Grains & Breads
  [/\bbeans?\b|\bchickpeas?\b|\bgarbanzo\b|\blentils?\b|\bhummus\b/i, '🫘'],
  [/\brice\b|\bquinoa\b|\bmillet\b|\bbarley\b|\bfarro\b|\bbulgur\b/i, '🍚'],
  [/\boats?\b|\boatmeal\b|\bporridge\b|\bgranola\b|\bcereal\b/i, '🥣'],
  [/\bbread\b|\btoast\b|\bsourdough\b|\bbaguette\b|\bpita\b|\btortilla\b/i, '🍞'],
  [/\bbagels?\b/i, '🥯'],
  [/\bpancakes?\b/i, '🥞'],
  [/\bwaffles?\b/i, '🧇'],
  [/\bpasta\b|\bspaghetti\b|\bnoodles?\b|\bmacaroni\b|\bramen\b/i, '🍝'],

  // Nuts, Seeds, Soy & Condiments
  [/\bpeanuts?\b|\balmonds?\b|\bwalnuts?\b|\bcashews?\b|\bpistachios?\b|\bpecans?\b|\bhazelnuts?\b|\bmadamia\b|\bnut\s*butter\b/i, '🥜'],
  [/\bchestnuts?\b|\bseeds?\b|\bchia\b|\bflax\b|\bhemp\b|\bsunflower\b|\bpumpkin\s*seed\b|\bsesame\b|\btahini\b/i, '🌰'],
  [/\btofu\b|\btempeh\b|\bseitan\b/i, '🌱'],
  [/\bmilk\b|\bsoy\s*milk\b|\boat\s*milk\b|\balmond\s*milk\b/i, '🥛'],
  [/\bcoffee\b|\bespresso\b/i, '☕'],
  [/\btea\b|\bmatcha\b/i, '🍵'],
  [/\bjuice\b|\bsmoothie\b/i, '🧃'],
  [/\bchocolate\b|\bcacao\b|\bcocoa\b/i, '🍫'],
  [/\bsyrup\b|\bmaple\b|\bagave\b|\bmolasses\b/i, '🍯'],
  [/\bsalt\b/i, '🧂'],
];

/**
 * Picks a matching food emoji for a USDA item title/description,
 * falling back to the generic USDA icon when no specific match is found.
 */
export const getUsdaFoodEmoji = (title = '', fallback = '🥫') => {
  const text = String(title || '').trim();
  if (!text) return fallback;
  for (const [pattern, emoji] of USDA_FOOD_EMOJI_RULES) {
    if (pattern.test(text)) {
      return emoji;
    }
  }
  return fallback;
};
