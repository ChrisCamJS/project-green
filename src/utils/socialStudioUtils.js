import { SITE_URL, DEFAULT_OG_IMAGE, cleanSeoText } from './seoUtils';
import { getRecipeDietaryFlags } from './dietaryUtils';
import { cleanRecipeYields } from './promptBuilder';

const API_URL = import.meta.env.VITE_API_BASE_URL || 'https://theveggievault.com/pantry-rebuild-api';

const KEYWORD_HASHTAG_RULES = [
  { pattern: /\b(breakfast|muffin|pancake|waffle|oatmeal|oat|granola|toast|scramble)\b/i, tags: ['#PlantBasedBreakfast', '#HealthyBreakfast'] },
  { pattern: /\b(smoothie|shake|juice|lassi)\b/i, tags: ['#SmoothieRecipe', '#HealthySmoothie'] },
  { pattern: /\b(soup|stew|chili|chowder|broth|bisque)\b/i, tags: ['#VeganSoup', '#CozyFood'] },
  { pattern: /\b(salad|bowl|buddha|slaw|poke)\b/i, tags: ['#NourishBowl', '#HealthyLunch'] },
  { pattern: /\b(pasta|noodle|spaghetti|ramen|lasagna|penne|fettuccine|mac)\b/i, tags: ['#VeganPasta', '#PlantBasedDinner'] },
  { pattern: /\b(taco|burrito|enchilada|quesadilla|fiesta|salsa|fajita|nachos)\b/i, tags: ['#VeganTacos', '#MeatlessMonday'] },
  { pattern: /\b(curry|tikka|masala|dal|daal|tofu|tempeh|stir[- ]?fry)\b/i, tags: ['#PlantProtein', '#VeganDinner'] },
  { pattern: /\b(dessert|cake|cookie|brownie|pie|pudding|ice cream|nice cream|strudel|tart|crisp)\b/i, tags: ['#HealthyDessert', '#PlantBasedDessert'] },
  { pattern: /\b(bread|loaf|sourdough|focaccia|biscuit|roll|bagel)\b/i, tags: ['#VeganBaking', '#HomemadeBread'] },
  { pattern: /\b(sauce|dressing|dip|hummus|pesto|gravy|cheese|queso|aioli|mayo)\b/i, tags: ['#HomemadeSauce', '#OilFreeDressing'] },
  { pattern: /\b(instant pot|slow cooker|air fryer|one[- ]?pot|sheet pan|quick|easy|15[- ]?min|20[- ]?min)\b/i, tags: ['#EasyVeganRecipes', '#WeeknightDinner'] },
  { pattern: /\b(lentil)\b/i, tags: ['#LentilRecipes'] },
  { pattern: /\b(chickpea|garbanzo)\b/i, tags: ['#ChickpeaRecipes'] },
  { pattern: /\b(sweet potato|yam)\b/i, tags: ['#SweetPotato'] },
  { pattern: /\b(black bean|pinto bean|kidney bean|cannellini|white bean|beans)\b/i, tags: ['#BeansAndGreens'] },
  { pattern: /\b(mushroom|portobello|shiitake|cremini)\b/i, tags: ['#MushroomRecipes'] },
  { pattern: /\b(kale|spinach|arugula|chard|greens)\b/i, tags: ['#LeafyGreens'] },
  { pattern: /\b(quinoa)\b/i, tags: ['#Quinoa'] },
  { pattern: /\b(avocado)\b/i, tags: ['#Avocado'] },
];

export const resolveRecipeShareImageUrl = (recipe) => {
  const rawPath = String(recipe?.imageUrl || recipe?.image_url || recipe?.image || '').trim();
  if (!rawPath) return DEFAULT_OG_IMAGE;
  if (/^(https?:|data:|blob:)/i.test(rawPath)) return rawPath;
  if (rawPath.startsWith('/')) {
    return rawPath.includes('pantry-rebuild-api') ? `${SITE_URL}${rawPath}` : `${API_URL}${rawPath}`;
  }
  return `${API_URL}/${rawPath}`;
};

const extractIngredientText = (recipe) => {
  const list = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
  return list
    .map((item) => (typeof item === 'string' ? item : [item?.name, item?.item, item?.ingredient].filter(Boolean).join(' ')))
    .join(' ');
};

export const buildRecipeHashtags = (recipe, maxCount = 15) => {
  const tags = ['#WholeFoodPlantBased', '#WFPB', '#PlantBased', '#TheVeggieVault'];
  const flags = getRecipeDietaryFlags(recipe || {});

  if (flags.isOilFree) tags.push('#OilFree', '#SOSFree');
  if (flags.isGlutenFree) tags.push('#GlutenFree');
  if (flags.isSugarFree) tags.push('#RefinedSugarFree');

  const corpus = [
    recipe?.title || '',
    recipe?.description || '',
    extractIngredientText(recipe),
  ].join(' ');

  for (const rule of KEYWORD_HASHTAG_RULES) {
    if (rule.pattern.test(corpus)) {
      tags.push(...rule.tags);
    }
  }

  tags.push('#VeganRecipes', '#HealthyEating', '#WholeFoods');

  const seen = new Set();
  const unique = [];
  for (const tag of tags) {
    const key = tag.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(tag);
    }
    if (unique.length >= maxCount) break;
  }
  return unique;
};

const parseMacroNumber = (val) => {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};

const buildXPost = (title, shortDesc, shareUrl, hashtags) => {
  const topTags = hashtags.slice(0, 4).join(' ');
  const full = `${title} 🌱\n\n${shortDesc}\n\n${shareUrl}\n${topTags}`;
  if (full.length <= 280) return full;

  const compact = `${title} 🌱 — ${shareUrl} ${hashtags.slice(0, 3).join(' ')}`;
  if (compact.length <= 280) return compact;

  const urlLen = shareUrl.length + 2;
  const maxTitleLen = Math.max(40, 280 - urlLen - 20);
  const clippedTitle = title.length > maxTitleLen ? `${title.slice(0, maxTitleLen - 3).trim()}...` : title;
  return `${clippedTitle} 🌱\n${shareUrl} #WFPB #PlantBased`;
};

export const buildSocialKit = (recipe) => {
  if (!recipe || !recipe.id) return null;

  const shareUrl = `${SITE_URL}/recipe/${recipe.id}`;
  const imageUrl = resolveRecipeShareImageUrl(recipe);
  const title = cleanSeoText(recipe.title || 'Whole-Food Plant-Based Recipe', 120);
  const shortTitle = cleanSeoText(recipe.title || 'Whole-Food Plant-Based Recipe', 70);
  const description = cleanSeoText(
    recipe.description || `Try ${title} — a wholesome, oil-free plant-based recipe from The Veggie Vault.`,
    260
  );
  const shortDescription = cleanSeoText(description, 130);

  const flags = getRecipeDietaryFlags(recipe);
  const dietaryLabels = [];
  if (flags.isOilFree) dietaryLabels.push('Oil-Free');
  if (flags.isGlutenFree) dietaryLabels.push('Gluten-Free');
  if (flags.isSugarFree) dietaryLabels.push('Refined Sugar-Free');

  const prepMins = parseMacroNumber(recipe.prep_time_mins);
  const cookMins = parseMacroNumber(recipe.cook_time_mins);
  const totalMins = prepMins + cookMins;
  const yieldsText = cleanRecipeYields(recipe.yields || '');

  const macros = recipe.macros || recipe;
  const protein = parseMacroNumber(macros.protein_g);
  const carbs = parseMacroNumber(macros.carbs_g);
  const fat = parseMacroNumber(macros.fat_g);
  const calories = protein || carbs || fat ? Math.round(protein * 4 + carbs * 4 + fat * 9) : 0;

  const highlightParts = [];
  if (totalMins > 0) highlightParts.push(`⏱️ ${totalMins} mins`);
  if (yieldsText) highlightParts.push(`🍽️ ${yieldsText}`);
  if (calories > 0) highlightParts.push(`🔥 ~${calories} kcal (${protein}g P · ${carbs}g C · ${fat}g F)`);
  if (dietaryLabels.length > 0) highlightParts.push(`🌿 ${dietaryLabels.join(' · ')}`);
  const highlights = highlightParts.join('  •  ');

  const hashtags = buildRecipeHashtags(recipe, 15);
  const hashtagsText = hashtags.join(' ');

  const instagram = [
    `🌱 ${title}`,
    '',
    description,
    highlights ? `\n${highlights}` : '',
    '',
    `👉 Get the full recipe + nutrient breakdown on The Veggie Vault:`,
    shareUrl,
    '',
    hashtagsText,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');

  const facebook = [
    `Have you tried making ${title}? 🥗✨`,
    '',
    description,
    highlights ? `\n${highlights}` : '',
    '',
    `Full ingredients, step-by-step instructions & macro breakdown here:`,
    shareUrl,
    '',
    hashtags.slice(0, 8).join(' '),
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');

  const x = buildXPost(shortTitle, shortDescription, shareUrl, hashtags);

  const pinterest = [
    `${title} | Whole-Food Plant-Based Recipe`,
    '',
    `${description}${dietaryLabels.length ? ` (${dietaryLabels.join(', ')})` : ''}`,
    highlights ? `\n${highlights}` : '',
    '',
    `Save this pin and grab the full recipe at ${shareUrl}`,
    '',
    hashtags.slice(0, 10).join(' '),
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');

  const tiktok = [
    `✨ Make ${shortTitle} with me! 🌱`,
    '',
    `${shortDescription}`,
    totalMins > 0 ? `Ready in ~${totalMins} mins!` : 'Simple whole-food ingredients, zero oil.',
    '',
    `Full recipe at TheVeggieVault.com (search "${shortTitle}") 🔗`,
    '',
    hashtags.slice(0, 10).join(' '),
  ].join('\n');

  return {
    recipeId: recipe.id,
    shareUrl,
    imageUrl,
    title,
    shortTitle,
    description,
    shortDescription,
    dietaryLabels,
    totalMins,
    yieldsText,
    calories,
    macros: { protein, carbs, fat },
    highlights,
    hashtags,
    hashtagsText,
    platforms: {
      instagram,
      facebook,
      x,
      pinterest,
      tiktok,
    },
  };
};

export const slugifyFilename = (text = 'recipe-image') =>
  String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'recipe-image';

export const downloadRecipeImage = async (imageUrl, title = 'recipe') => {
  const safeBase = slugifyFilename(title);
  try {
    const response = await fetch(imageUrl, { mode: 'cors' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    const mime = blob.type || '';
    let ext = 'jpg';
    if (mime.includes('png')) ext = 'png';
    else if (mime.includes('webp')) ext = 'webp';
    else if (/\.png(\?|$)/i.test(imageUrl)) ext = 'png';
    else if (/\.webp(\?|$)/i.test(imageUrl)) ext = 'webp';

    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `${safeBase}.${ext}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    return { method: 'download' };
  } catch {
    window.open(imageUrl, '_blank', 'noopener,noreferrer');
    return { method: 'tab' };
  }
};
