// src/services/geminiApi.js
import { api } from './api';

export const sendChatMessage = async (chatHistory, systemInstructionText, options = {}) => {
  // Strip UI-only properties (such as displayParts) so Gemini's strict schema doesn't reject follow-up turns
  const apiContents = chatHistory.map(({ role, parts }) => ({
    role,
    parts,
  }));

  const purpose = options?.purpose || null;

  try {
    const data = await api.aiChat(
      apiContents,
      { parts: [{ text: systemInstructionText }] },
      purpose
    );
    if (data?.tokensRemaining !== undefined && options?.syncTokenBalance) {
      options.syncTokenBalance(data.tokensRemaining);
    }
    return data.text;
  } catch (error) {
    const errData = error?.data;
    if (error?.status === 429 && errData?.code === 'DAILY_LIMIT_REACHED') {
      const tokenCost = Number(errData.token_cost ?? 0.05);
      const dailyLimit = Number(errData.daily_limit ?? (errData.limit_type === 'recipe_draft' ? 10 : 20));
      const actionLabel =
        errData.limit_type === 'recipe_draft'
          ? `Continue Recipe Drafts past ${dailyLimit}/day (${tokenCost} Tokens/prompt)`
          : `Continue Emma Chat past ${dailyLimit}/day (${tokenCost} Tokens/msg)`;

      if (!errData.can_continue_with_tokens) {
        if (options?.promptPurchaseTokens) {
          await options.promptPurchaseTokens(tokenCost, actionLabel);
        }
        throw error;
      }

      if (options?.confirmTokenUsage) {
        const confirmed = await options.confirmTokenUsage(tokenCost, actionLabel);
        if (!confirmed) {
          const cancelErr = new Error('Token usage cancelled.');
          cancelErr.cancelled = true;
          throw cancelErr;
        }
        const paidData = await api.aiChat(
          apiContents,
          { parts: [{ text: systemInstructionText }] },
          purpose,
          { confirmTokenFallback: true }
        );
        if (paidData?.tokensRemaining !== undefined && options?.syncTokenBalance) {
          options.syncTokenBalance(paidData.tokensRemaining);
        }
        return paidData.text;
      }
    }
    console.error("Gemini Chat API Error:", error);
    throw error;
  }
};


export const DEFAULT_IMAGE_STYLE_OPTIONS = {
  kitchenColorScheme: '',
  servingVessel: '',
  surfaceStyle: '',
  lightingStyle: '',
  cameraAngle: '',
  customDetails: '',
};

export const buildRecipeImagePrompt = (dishName, imageOptions = {}) => {
  const {
    kitchenColorScheme = '',
    servingVessel = '',
    surfaceStyle = '',
    lightingStyle = '',
    cameraAngle = '',
    customDetails = '',
  } = imageOptions || {};

  const cleanDish = (dishName || 'Whole-Food Plant-Based dish')
    .replace(/^I want a recipe for:\s*/i, '')
    .trim();
  const vesselClause = servingVessel
    ? `Presented and served in ${servingVessel}.`
    : '';
  const surfaceClause = surfaceStyle
    ? `Placed on ${surfaceStyle}.`
    : 'Placed on a rustic butcher block counter.';
  const kitchenColorClause = kitchenColorScheme?.trim()
    ? `Set in a kitchen featuring a ${kitchenColorScheme.trim()} color scheme.`
    : '';
  const lightingClause = lightingStyle
    ? `Lighting: ${lightingStyle}.`
    : 'Beautiful, natural window lighting.';
  const angleClause = cameraAngle
    ? `Camera angle and framing: ${cameraAngle}.`
    : '';
  const customClause = customDetails?.trim()
    ? `Additional scene and styling details: ${customDetails.trim()}.`
    : '';
  const noPeopleClause =
    'Composition must focus strictly on the prepared food, dishware, and tabletop styling. Strictly NO people, persons, human figures, chefs, grandmothers, grandpas, family members, hands, faces, silhouettes, or background characters — food and table setting only in the scene.';

  return [
    `A professional, mouth-watering, high-resolution food photography shot of ${cleanDish} (prepared 100% vegan, whole-food plant-based, and oil-free).`,
    vesselClause,
    surfaceClause,
    kitchenColorClause,
    lightingClause,
    angleClause,
    customClause,
    noPeopleClause,
  ]
    .filter(Boolean)
    .join(' ');
};

/**
 * Fires off a prompt to the Gemini 3.1 Flash Image model.
 * @param {string} dishName - What we want it to draw.
 * @param {Object} imageOptions - Optional kitchen color scheme, surface, lighting, framing, and custom visual details.
 * @returns {Promise<string>} The base64 image string.
 */
export const generateRecipeImage = async (dishName, imageOptions = {}) => {
  const imagePrompt = buildRecipeImagePrompt(dishName, imageOptions);

  try {
    const data = await api.aiGenerateImage(imagePrompt);
    return data?.imageBase64 || null;
  } catch (error) {
    console.error("Gemini Image API Error:", error);
    return null;
  }
};