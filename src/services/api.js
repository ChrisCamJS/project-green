import { saveLoginRedirect } from '../utils/authRedirect';

// base url from .env file
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;

/**
 * A generic helper function to handle fetch requests and catch errors.
 * @param {string} endpoint - The API route (e.g., '/recipes')
 * @param {Object} options - Fetch options (method, headers, body)
 */
async function fetchWrapper(endpoint, options = {}) {
    // check if we are sending files (like images)
    const isFormData = options.body instanceof FormData;
    
    // Conditionally build our headers
    const headers = { ...options.headers };
    if (!isFormData) {
        headers['Content-Type'] = 'application/json';
    }

    try {
        const response = await fetch(`${API_BASE_URL}${endpoint}`, {
            ...options,
            credentials: 'include',
            headers,
        });

        const rawText = await response.text();
        let data = {};
        if (rawText) {
            try {
                data = JSON.parse(rawText);
            } catch {
                data = {};
            }
        }

        if (!response.ok) {
            // If PHP says our session died (401) on a user-initiated route, clear out the ghost login
            const isBackgroundCheck =
                endpoint === '/notifications' ||
                endpoint === '/users/following' ||
                endpoint.startsWith('/meal-plans/recipes');
            if (response.status === 401 && endpoint !== '/login' && endpoint !== '/register' && !isBackgroundCheck) {
                localStorage.removeItem('vault_user');
                const currentPath =
                    typeof window !== 'undefined'
                        ? saveLoginRedirect(`${window.location.pathname}${window.location.search}${window.location.hash}`)
                        : '';
                window.location.href = currentPath
                    ? `/login?redirect=${encodeURIComponent(currentPath)}`
                    : '/login'; // Or reload so AuthContext resets
            }
            const apiErr = new Error(data.error || data.message || 'Something went wrong with the API!');
            apiErr.status = response.status;
            apiErr.data = data;
            throw apiErr;
        }

        const method = String(options.method || 'GET').toUpperCase();
        const isMutation = method === 'POST' || method === 'PUT' || method === 'DELETE';
        const isSkippedEndpoint =
            endpoint.startsWith('/notifications') ||
            endpoint.startsWith('/ai/') ||
            endpoint === '/login' ||
            endpoint === '/register' ||
            endpoint === '/logout';
        if (isMutation && !isSkippedEndpoint && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('vault:activity-mutated'));
        }

        return data;
    } catch (error) {
        console.error(`API Error at ${endpoint}:`, error);
        throw error;
    }
}

export const api = {
    // CORE RECIPE CRUD
    getRecipes: (options = {}) => {
        const query = options?.summary ? '?summary=1' : '';
        return fetchWrapper(`/recipes${query}`, { method: 'GET', cache: 'no-store' });
    },
    
    getRecipesById: (id) => {
        return fetchWrapper(`/recipes/single?id=${id}`, { method: 'GET' });
    },

    getRecipeLineage: (id) => {
        return fetchWrapper(`/recipes/lineage?id=${encodeURIComponent(id)}`, { method: 'GET' });
    },
    
    addRecipe: (recipeData) => {
        return fetchWrapper('/recipes', {
            method: 'POST',
            body: JSON.stringify(recipeData),
        });
    },

    updateRecipe: (id, recipeData) => {
        return fetchWrapper(`/recipes?id=${id}`, {
            method: 'PUT',
            body: JSON.stringify({ ...recipeData, id }), 
        });
    },

    deleteRecipe: (id) => {
        return fetchWrapper(`/recipes?id=${id}`, { method: 'DELETE' });
    },

    rateRecipe: (recipeId, rating) => {
        return fetchWrapper('/recipes/rate', {
            method: 'POST',
            body: JSON.stringify({ recipe_id: recipeId, rating }),
        });
    },

    // COMMENTS & ENGAGEMENT
    getComments: (recipeId) => {
        return fetchWrapper(`/recipes/comments?recipe_id=${recipeId}`, { 
            method: 'GET',
            cache: 'no-store' // Keeps the banter fresh
        });
    },

    addComment: (commentData) => {
        // commentData should include: recipe_id, parent_id (optional), author_name, body, and image (base64 string)
        return fetchWrapper('/recipes/comments', {
            method: 'POST',
            body: JSON.stringify(commentData),
        });
    },

    voteComment: (commentId, voteType) => {
        // voteType must be exactly 'like' or 'dislike'
        return fetchWrapper('/recipes/comments/vote', {
            method: 'POST',
            body: JSON.stringify({ comment_id: commentId, vote_type: voteType }),
        });
    },

    deleteComment: (commentId) => {
        return fetchWrapper(`/recipes/comments?id=${encodeURIComponent(commentId)}`, {
            method: 'DELETE',
        });
    },

    updateComment: (commentId, body) => {
        return fetchWrapper('/recipes/comments', {
            method: 'PUT',
            body: JSON.stringify({ comment_id: commentId, body }),
        });
    },

    getStoryComments: (storyId) => {
        return fetchWrapper(`/stories/comments?story_id=${storyId}`, {
            method: 'GET',
            cache: 'no-store',
        });
    },

    addStoryComment: (commentData) => {
        return fetchWrapper('/stories/comments', {
            method: 'POST',
            body: JSON.stringify(commentData),
        });
    },

    voteStoryComment: (commentId, voteType) => {
        return fetchWrapper('/stories/comments/vote', {
            method: 'POST',
            body: JSON.stringify({ comment_id: commentId, vote_type: voteType }),
        });
    },

    deleteStoryComment: (commentId) => {
        return fetchWrapper(`/stories/comments?id=${encodeURIComponent(commentId)}`, {
            method: 'DELETE',
        });
    },

    updateStoryComment: (commentId, body) => {
        return fetchWrapper('/stories/comments', {
            method: 'PUT',
            body: JSON.stringify({ comment_id: commentId, body }),
        });
    },

    // RECIPE MANAGEMENT & EXTRAS
    toggleDraft: async (id, isPublicStatus) => {
        const response = await fetch(`${API_BASE_URL}/recipes/draft`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ id, is_public: isPublicStatus })
        });
    return response.json();
    },

    uploadImages: (formData) => {
        return fetchWrapper('/upload', {
            method: 'POST',
            body: formData,
        });
    },

    saveGeneratedRecipe: (recipeData) => {
        return fetchWrapper('/recipes/save-generated', {
            method: 'POST',
            body: JSON.stringify(recipeData),
        });
    },

    // AUTHENTICATION & USERS
    register: (userData) => {
        return fetchWrapper('/register', {
            method: 'POST',
            body: JSON.stringify(userData),
        });
    },

    login: (credentials) => {
        return fetchWrapper('/login', {
            method: 'POST',
            body: JSON.stringify(credentials),
        });
    },

    googleAuth: (credential, inviteCode = '') => {
        return fetchWrapper('/auth/google', {
            method: 'POST',
            body: JSON.stringify({ credential, inviteCode }),
        });
    },

    logout: () => {
        return fetchWrapper('/logout', { method: 'POST' });
    },

    getPushPublicKey: () => fetchWrapper('/notifications/push-key', { method: 'GET' }),
    subscribePush: (subscription) =>
        fetchWrapper('/notifications/push-subscribe', { method: 'POST', body: JSON.stringify(subscription) }),
    unsubscribePush: (endpoint = '') =>
        fetchWrapper('/notifications/push-unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint }) }),
    sendTestPush: () =>
        fetchWrapper('/notifications/push-test', { method: 'POST', body: '{}' }),

    deductToken: (cost = 1) => {
        return fetchWrapper('/users/deduct-token', { 
            method: 'POST',
            body: JSON.stringify({ cost })
        });
    },

    getAdminUsageAnalytics: (period = 'all') => {
        const qs = period && period !== 'all' ? `?period=${encodeURIComponent(period)}` : '';
        return fetchWrapper(`/admin/usage${qs}`, {
            method: 'GET',
            cache: 'no-store',
        });
    },

    deleteAdminUser: (userId) => {
        return fetchWrapper(`/admin/users?id=${encodeURIComponent(userId)}`, {
            method: 'DELETE',
        });
    },

    grantAdminUserTokens: ({ userId = null, identifier = '', amount, reason = '' }) => {
        return fetchWrapper('/admin/users/grant-tokens', {
            method: 'POST',
            body: JSON.stringify({
                user_id: userId,
                identifier,
                amount,
                reason,
            }),
        });
    },

    toggleAdminUserSuspension: (userId, suspend, reason = '') => {
        return fetchWrapper('/admin/users/suspend', {
            method: 'PUT',
            body: JSON.stringify({ user_id: userId, suspend, reason }),
        });
    },
    // FAVORITES & DRAFT GRADUATION
    toggleFavorite: (recipeId) => {
        return fetchWrapper('/recipes/favorite', {
            method: 'POST',
            body: JSON.stringify({ recipe_id: recipeId }),
        });
    },

    getFavorites: () => {
        return fetchWrapper('/recipes/favorites', {
            method: 'GET',
            cache: 'no-store',
        });
    },

    publishWithPhoto: (recipeId, base64Image, source = 'user', publish = null) => {
        return fetchWrapper('/recipes/attach-photo', {
            method: 'POST',
            body: JSON.stringify({ recipe_id: recipeId, image: base64Image, source, publish }),
        });
    },

    upgradeRecipeNutrition: (recipeId, deepDive = '', micros = [], publish = null) => {
        return fetchWrapper('/recipes/upgrade-nutrition', {
            method: 'POST',
            body: JSON.stringify({ recipe_id: recipeId, deep_dive: deepDive, micros, publish }),
        });
    },

    publishDraft: (recipeId) => {
        return fetchWrapper('/recipes/publish-draft', {
            method: 'POST',
            body: JSON.stringify({ recipe_id: recipeId }),
        });
    },

    // USER PROFILES & FOLLOWING
    getUserProfile: (identifier = '') => {
        const query = identifier ? `?identifier=${encodeURIComponent(identifier)}` : '';
        return fetchWrapper(`/users/profile${query}`, {
            method: 'GET',
            cache: 'no-store',
        });
    },

    updateUserProfile: (profileData) => {
        return fetchWrapper('/users/profile', {
            method: 'PUT',
            body: JSON.stringify(profileData),
        });
    },

    updateUserWellness: (wellnessData) => {
        return fetchWrapper('/users/wellness', {
            method: 'PUT',
            body: JSON.stringify(wellnessData),
        });
    },

    updateUserEmail: (emailData) => {
        return fetchWrapper('/users/email', {
            method: 'PUT',
            body: JSON.stringify(emailData),
        });
    },

    updateUserPassword: (passwordData) => {
        return fetchWrapper('/users/password', {
            method: 'PUT',
            body: JSON.stringify(passwordData),
        });
    },

    deleteOwnAccount: (password) => {
        return fetchWrapper('/users/me', {
            method: 'DELETE',
            body: JSON.stringify({ password }),
        });
    },

    toggleFollowUser: (followedIdOrPayload, action = null) => {
        const payload = typeof followedIdOrPayload === 'object' && followedIdOrPayload !== null
            ? followedIdOrPayload
            : { followed_id: followedIdOrPayload, action };
        return fetchWrapper('/users/follow', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    getFollowedUsers: () => {
        return fetchWrapper('/users/following', {
            method: 'GET',
            cache: 'no-store',
        });
    },

    // PAYMENTS & TOKEN PURCHASES
    getPaymentConfig: () => {
        return fetchWrapper('/payments/config', {
            method: 'GET',
            cache: 'no-store',
        });
    },

    createCheckoutSession: (tokens, paymentMethod = 'card') => {
        return fetchWrapper('/payments/create-checkout-session', {
            method: 'POST',
            body: JSON.stringify({ tokens, paymentMethod }),
        });
    },

    verifyCheckoutSession: (sessionId) => {
        return fetchWrapper('/payments/verify-session', {
            method: 'POST',
            body: JSON.stringify({ session_id: sessionId }),
        });
    },

    // MEAL PLANNER
    getMealPlans: (startDate, endDate) => {
        const params = new URLSearchParams();
        if (startDate) params.set('start', startDate);
        if (endDate) params.set('end', endDate);
        const query = params.toString();
        return fetchWrapper(`/meal-plans${query ? `?${query}` : ''}`, {
            method: 'GET',
            cache: 'no-store',
        });
    },

    getPlannableRecipes: ({ lite = false } = {}) => {
        return fetchWrapper(lite ? '/meal-plans/recipes?lite=1' : '/meal-plans/recipes', {
            method: 'GET',
            cache: 'no-store',
        });
    },

    addMealPlanEntry: (payload) => {
        return fetchWrapper('/meal-plans', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    updateMealPlanEntry: (payload) => {
        return fetchWrapper('/meal-plans', {
            method: 'PUT',
            body: JSON.stringify(payload),
        });
    },

    deleteMealPlanEntry: (id) => {
        return fetchWrapper(`/meal-plans?id=${encodeURIComponent(id)}`, {
            method: 'DELETE',
        });
    },

    searchUsdaCondiments: (query = '', { explorer = false } = {}) => {
        return fetchWrapper(
            `/meal-plans/usda-search?q=${encodeURIComponent(query)}${explorer ? '&explorer=1' : ''}`,
            {
                method: 'GET',
            }
        );
    },

    copyMealPlanRange: (payload) => {
        return fetchWrapper('/meal-plans/copy-range', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    createSharedMealPlan: (payload) => {
        return fetchWrapper('/meal-plans/share', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    getSharedMealPlan: (token) => {
        return fetchWrapper(`/meal-plans/share?token=${encodeURIComponent(token)}`, {
            method: 'GET',
            cache: 'no-store',
        });
    },

    importSharedMealPlan: (payload) => {
        return fetchWrapper('/meal-plans/import-share', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    // RECENT CHATS (30-DAY DB STORAGE)
    getRecentChats: () => {
        return fetchWrapper('/chats', {
            method: 'GET',
            cache: 'no-store',
        });
    },

    saveRecentChat: (payload) => {
        return fetchWrapper('/chats', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    deleteRecentChat: (id) => {
        return fetchWrapper(`/chats?id=${encodeURIComponent(id)}`, {
            method: 'DELETE',
        });
    },

    clearRecentChats: () => {
        return fetchWrapper('/chats?all=1', {
            method: 'DELETE',
        });
    },

    // ADMIN RECIPES (FREE EMMA DB ASSISTANT)
    adminGetRecipes: () => {
        return fetchWrapper('/admin/recipes', {
            method: 'GET',
            cache: 'no-store',
        });
    },

    adminUpdateRecipes: (actions) => {
        return fetchWrapper('/admin/recipes', {
            method: 'PUT',
            body: JSON.stringify({ actions }),
        });
    },

    // NOTIFICATIONS
    getNotifications: () => {
        return fetchWrapper('/notifications', {
            method: 'GET',
            cache: 'no-store',
        });
    },

    markNotificationRead: (id) => {
        return fetchWrapper('/notifications/read', {
            method: 'PUT',
            body: JSON.stringify({ id }),
        });
    },

    markAllNotificationsRead: () => {
        return fetchWrapper('/notifications/read', {
            method: 'PUT',
            body: JSON.stringify({ all: true }),
        });
    },

    deleteNotification: (id) => {
        return fetchWrapper(`/notifications?id=${encodeURIComponent(id)}`, {
            method: 'DELETE',
        });
    },

    // EMAIL VERIFICATION
    verifyEmail: (token) => {
        return fetchWrapper('/verify-email', {
            method: 'POST',
            body: JSON.stringify({ token }),
        });
    },

    resendVerification: (email) => {
        return fetchWrapper('/resend-verification', {
            method: 'POST',
            body: JSON.stringify({ email }),
        });
    },

    // FITNESS ACTIVITIES
    getFitnessActivities: (startDate, endDate) => {
        const params = new URLSearchParams();
        if (startDate) params.set('start', startDate);
        if (endDate) params.set('end', endDate);
        const query = params.toString();
        return fetchWrapper(`/fitness-activities${query ? `?${query}` : ''}`, {
            method: 'GET',
            cache: 'no-store',
        });
    },

    addFitnessActivity: (payload) => {
        return fetchWrapper('/fitness-activities', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    deleteFitnessActivity: (id) => {
        return fetchWrapper(`/fitness-activities?id=${encodeURIComponent(id)}`, {
            method: 'DELETE',
        });
    },

    // AI PROXY (KEEPS GEMINI API KEY SERVER-SIDE)
    aiChat: (contents, systemInstruction, purpose = null, extra = {}) => {
        const body = { contents, systemInstruction };
        if (purpose) {
            body.purpose = purpose;
        }
        if (extra?.confirmTokenFallback) {
            body.confirm_token_fallback = true;
        }
        return fetchWrapper('/ai/chat', {
            method: 'POST',
            body: JSON.stringify(body),
        });
    },

    aiGenerateImage: (prompt) => {
        return fetchWrapper('/ai/image', {
            method: 'POST',
            body: JSON.stringify({ prompt }),
        });
    },

    aiGetLiveToken: (payload = {}) => {
        return fetchWrapper('/ai/live-token', {
            method: 'POST',
            body: JSON.stringify(payload || {}),
        });
    },

    aiLogLiveMinute: () => {
        return fetchWrapper('/ai/live-minute', {
            method: 'POST',
            body: JSON.stringify({}),
        });
    },

    // RECIPE PHOTO GALLERY
    addRecipePhotos: (recipeId, images, setPrimary = false, source = 'user') => {
        return fetchWrapper('/recipes/photos', {
            method: 'POST',
            body: JSON.stringify({ recipe_id: recipeId, images, set_primary: setPrimary, source }),
        });
    },

    setPrimaryRecipePhoto: (recipeId, imageUrl) => {
        return fetchWrapper('/recipes/primary-photo', {
            method: 'PUT',
            body: JSON.stringify({ recipe_id: recipeId, image_url: imageUrl }),
        });
    },

    deleteRecipePhoto: (recipeId, imageId) => {
        return fetchWrapper(`/recipes/photos?recipe_id=${encodeURIComponent(recipeId)}&image_id=${encodeURIComponent(imageId)}`, {
            method: 'DELETE',
        });
    },

    updateRecipeTitle: (recipeId, title) => {
        return fetchWrapper('/recipes/title', {
            method: 'PUT',
            body: JSON.stringify({ recipe_id: recipeId, title }),
        });
    },

    recalculateRecipeNutrition: (recipeId) => {
        return fetchWrapper('/recipes/calculate-nutrition', {
            method: 'POST',
            body: JSON.stringify({ recipe_id: recipeId }),
        });
    },

    optimizeAdminRecipeImage: (recipeId, force = false) => {
        return fetchWrapper('/admin/recipes/optimize-image', {
            method: 'POST',
            body: JSON.stringify({ recipe_id: recipeId, force: Boolean(force) }),
        });
    },

    optimizeAdminAvatars: () => {
        return fetchWrapper('/admin/avatars/optimize', {
            method: 'POST',
        });
    },

    calculateNutritionFromIngredients: (ingredients, yields = '4 servings', title = '') => {
        return fetchWrapper('/recipes/calculate-nutrition', {
            method: 'POST',
            body: JSON.stringify({ ingredients, yields, title }),
        });
    },

    getRecipeTts: ({ recipeId, section, text }) => {
        return fetchWrapper('/ai/recipe-tts', {
            method: 'POST',
            body: JSON.stringify({ recipe_id: recipeId, section, text }),
        });
    },

    createRecipeVariant: (payload) => {
        return fetchWrapper('/recipes/create-variant', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    // ADMIN EMMA CONTEXT DOCUMENT
    getAdminEmmaContext: () => {
        return fetchWrapper('/admin/emma-context', {
            method: 'GET',
            cache: 'no-store',
        });
    },

    saveAdminEmmaContext: (payload) => {
        return fetchWrapper('/admin/emma-context', {
            method: 'PUT',
            body: JSON.stringify(payload),
        });
    },

    deleteAdminEmmaContext: () => {
        return fetchWrapper('/admin/emma-context', {
            method: 'DELETE',
        });
    },

    // RECIPE STORIES (USER BLOG POSTS & SOCIAL SHARING)
    getAdminStories: () => {
        return fetchWrapper('/admin/stories', {
            method: 'GET',
            cache: 'no-store',
        });
    },

    getStories: ({ recipeId, userId, page = 1, perPage = 6, includeDrafts = false } = {}) => {
        const params = new URLSearchParams();
        if (recipeId) params.set('recipe_id', String(recipeId));
        if (userId) params.set('user_id', String(userId));
        params.set('page', String(page));
        params.set('per_page', String(perPage));
        if (includeDrafts) params.set('include_drafts', '1');
        return fetchWrapper(`/stories?${params.toString()}`, {
            method: 'GET',
            cache: 'no-store',
        });
    },

    getStoryBySlug: (slug) => {
        return fetchWrapper(`/stories/single?slug=${encodeURIComponent(slug)}`, {
            method: 'GET',
            cache: 'no-store',
        });
    },

    createStory: (payload) => {
        return fetchWrapper('/stories', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    updateStory: (payload) => {
        return fetchWrapper('/stories', {
            method: 'PUT',
            body: JSON.stringify(payload),
        });
    },

    deleteStory: (id) => {
        return fetchWrapper(`/stories?id=${encodeURIComponent(id)}`, {
            method: 'DELETE',
        });
    },

    uploadStoryImage: (image, role = 'inline') => {
        return fetchWrapper('/stories/upload-image', {
            method: 'POST',
            body: JSON.stringify({ image, role }),
        });
    },

    toggleStoryLike: (storyId) => {
        return fetchWrapper('/stories/like', {
            method: 'POST',
            body: JSON.stringify({ story_id: storyId }),
        });
    },

    submitContactForm: (payload) => {
        return fetchWrapper('/contact', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    fetchGoogleDriveFile: (urlOrPayload) => {
        const body = typeof urlOrPayload === 'string'
            ? { url: urlOrPayload }
            : (urlOrPayload || {});
        return fetchWrapper('/ai/google-drive-fetch', {
            method: 'POST',
            body: JSON.stringify(body),
        });
    },

    getBetaFeedbackStatus: () => {
        return fetchWrapper('/beta-feedback/status');
    },

    submitBetaFeedback: (payload) => {
        return fetchWrapper('/beta-feedback', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    getAdminBetaFeedback: () => {
        return fetchWrapper('/admin/beta-feedback');
    },

    toggleBetaTracker: (enabled) => {
        return fetchWrapper('/admin/beta-feedback/toggle', {
            method: 'POST',
            body: JSON.stringify({ enabled: Boolean(enabled) }),
        });
    },

    updateBetaFeedbackItem: (payload) => {
        return fetchWrapper('/admin/beta-feedback', {
            method: 'PUT',
            body: JSON.stringify(payload),
        });
    },

    deleteBetaFeedbackItem: (id) => {
        return fetchWrapper(`/admin/beta-feedback?id=${encodeURIComponent(id)}`, {
            method: 'DELETE',
        });
    },

    getAdminSignupTokensSetting: () => {
        return fetchWrapper('/admin/settings/signup-tokens');
    },

    saveAdminSignupTokensSetting: (defaultSignupTokens) => {
        return fetchWrapper('/admin/settings/signup-tokens', {
            method: 'PUT',
            body: JSON.stringify({ default_signup_tokens: Number(defaultSignupTokens) }),
        });
    },

    getAdminAiLimitsSetting: () => {
        return fetchWrapper('/admin/settings/ai-limits');
    },

    saveAdminAiLimitsSetting: ({ dailyFreeChatLimit, dailyFreeDraftLimit, dailyFreeIngredientChecksLimit }) => {
        return fetchWrapper('/admin/settings/ai-limits', {
            method: 'PUT',
            body: JSON.stringify({
                daily_free_chat_limit: Number(dailyFreeChatLimit),
                daily_free_draft_limit: Number(dailyFreeDraftLimit),
                ...(dailyFreeIngredientChecksLimit !== undefined
                    ? { daily_free_ingredient_checks_limit: Number(dailyFreeIngredientChecksLimit) }
                    : {}),
            }),
        });
    },

    getAdminTierPrivilegesSetting: () => {
        return fetchWrapper('/admin/settings/tier-privileges');
    },

    saveAdminTierPrivilegesSetting: (privileges) => {
        return fetchWrapper('/admin/settings/tier-privileges', {
            method: 'PUT',
            body: JSON.stringify(privileges || {}),
        });
    },

    createMembershipCheckoutSession: () => {
        return fetchWrapper('/payments/create-membership-checkout', {
            method: 'POST',
            body: JSON.stringify({}),
        });
    },

    createPortalSession: () => {
        return fetchWrapper('/payments/create-portal-session', {
            method: 'POST',
            body: JSON.stringify({}),
        });
    },

    getEmmaTts: ({ text }) => {
        return fetchWrapper('/ai/tts', {
            method: 'POST',
            body: JSON.stringify({ text }),
        });
    },

    giftAdminUserPremium: ({ identifier, months = 1, includeTokens = true }) => {
        return fetchWrapper('/admin/users/gift-premium', {
            method: 'POST',
            body: JSON.stringify({
                identifier,
                months: Number(months),
                include_tokens: Boolean(includeTokens),
            }),
        });
    },

    getAdminSecurityAlerts: () => {
        return fetchWrapper('/admin/security-alerts');
    },

    handleAdminSecurityAlertAction: (alertId, action) => {
        return fetchWrapper('/admin/security-alerts/action', {
            method: 'POST',
            body: JSON.stringify({
                alert_id: Number(alertId),
                action,
            }),
        });
    }
};