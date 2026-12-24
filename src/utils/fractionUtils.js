// Converts common culinary decimal quantities (e.g. 0.33, 0.5, 1.25) to clean fractions (1/3, 1/2, 1 1/4).
const CULINARY_FRACTIONS = [
  { dec: 0.125, str: '1/8' },
  { dec: 0.25, str: '1/4' },
  { dec: 1 / 3, str: '1/3' },
  { dec: 0.375, str: '3/8' },
  { dec: 0.5, str: '1/2' },
  { dec: 0.625, str: '5/8' },
  { dec: 2 / 3, str: '2/3' },
  { dec: 0.75, str: '3/4' },
  { dec: 0.875, str: '7/8' },
];

export function formatIngredientQuantity(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return '';

  const whole = Math.floor(num + 1e-9);
  const frac = num - whole;

  // Effectively a whole number
  if (frac < 0.03) {
    return String(whole);
  }
  if (frac > 0.97) {
    return String(whole + 1);
  }

  // Match against standard kitchen fractions (generous tolerance handles 0.33, 0.66, 0.67, etc.)
  let bestMatch = null;
  let bestDiff = Infinity;
  for (const candidate of CULINARY_FRACTIONS) {
    const diff = Math.abs(frac - candidate.dec);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestMatch = candidate;
    }
  }

  if (bestMatch && bestDiff <= 0.025) {
    return whole > 0 ? `${whole} ${bestMatch.str}` : bestMatch.str;
  }

  // Fallback for exact non-fraction decimals (e.g. 14.5 oz)
  return String(Number(num.toFixed(2)));
}
