import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import {
    sendChatMessage,
    generateRecipeImage,
    DEFAULT_IMAGE_STYLE_OPTIONS,
} from '../services/geminiApi';
import {
    getMicroCalculationInstructions,
    parseMicrosFromDeepDive,
    cleanRecipeYields,
} from '../utils/promptBuilder';
import { useAuth } from '../context/AuthContext';
import ImageStyleOptions from '../components/RecipeDashboard/ImageStyleOptions';
import styles from './EditRecipe.module.css';
import './RecipeDetails.css';
import { useToast } from '../context/ToastContext';
import { getRecipeDietaryFlags } from '../utils/dietaryUtils';

const API_URL = import.meta.env.VITE_API_BASE_URL || '';
const resolveImageSrc = (rawPath) => {
    if (!rawPath) return '/belle-house-fiesta-bowl.jpg';
    return (rawPath.startsWith('http') || rawPath.startsWith('data:')) ? rawPath : `${API_URL}${rawPath}`;
};

/**
 * Formats a numeric database value cleanly for display (strips trailing .00).
 */
const formatCleanNumber = (val) => {
    if (val === undefined || val === null || val === '') return '';
    const num = Number(val);
    if (Number.isNaN(num)) return String(val);
    return String(parseFloat(num.toFixed(2)));
};

/**
 * Normalizes recipe ingredients (relational row objects, JSON strings, or plain strings)
 * into newline-separated editable lines.
 */
const formatIngredientsForForm = (ingredients) => {
    if (!ingredients) return '';

    if (typeof ingredients === 'string') {
        const trimmed = ingredients.trim();
        if (!trimmed) return '';
        if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
            try {
                return formatIngredientsForForm(JSON.parse(trimmed));
            } catch {
                return ingredients;
            }
        }
        return ingredients;
    }

    if (Array.isArray(ingredients)) {
        return ingredients
            .map((item) => {
                if (typeof item === 'string') return item.trim();
                if (!item || typeof item !== 'object') return String(item || '').trim();

                const name = String(item.ingredient_name ?? item.name ?? item.ingredient ?? '').trim();
                const rawUnit = String(item.unit ?? '').trim();
                const hasRealUnit = rawUnit !== '' && rawUnit.toLowerCase() !== 'serving';
                const qtyNum = Number(item.quantity);
                const hasRealQty =
                    item.quantity !== undefined &&
                    item.quantity !== null &&
                    item.quantity !== '' &&
                    !Number.isNaN(qtyNum) &&
                    qtyNum > 0 &&
                    !(qtyNum === 1 && !hasRealUnit);

                const qtyStr = hasRealQty ? formatCleanNumber(qtyNum) : '';
                const prefix = [qtyStr, hasRealUnit ? rawUnit : ''].filter(Boolean).join(' ');

                let line = name;
                if (prefix && !name.toLowerCase().startsWith(prefix.toLowerCase())) {
                    const startsWithQtyOnly = qtyStr && !hasRealUnit && name.toLowerCase().startsWith(qtyStr.toLowerCase());
                    if (!startsWithQtyOnly) {
                        line = `${prefix} ${name}`.trim();
                    }
                }

                const ingNotes = String(item.notes ?? '').trim();
                if (ingNotes && !line.includes(ingNotes)) {
                    line = line ? `${line} (${ingNotes})` : ingNotes;
                }
                return line;
            })
            .filter(Boolean)
            .join('\n');
    }

    if (typeof ingredients === 'object') {
        return JSON.stringify(ingredients, null, 2);
    }

    return String(ingredients);
};

/**
 * Normalizes recipe instructions (relational row objects ordered by step_number, JSON strings,
 * or plain strings) into newline-separated editable lines.
 */
const formatInstructionsForForm = (instructions) => {
    if (!instructions) return '';

    if (typeof instructions === 'string') {
        const trimmed = instructions.trim();
        if (!trimmed) return '';
        if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
            try {
                return formatInstructionsForForm(JSON.parse(trimmed));
            } catch {
                return instructions;
            }
        }
        return instructions;
    }

    if (Array.isArray(instructions)) {
        const sorted = [...instructions].sort(
            (a, b) => Number(a?.step_number ?? 0) - Number(b?.step_number ?? 0)
        );
        return sorted
            .map((item) => {
                if (typeof item === 'string') return item.trim();
                if (!item || typeof item !== 'object') return String(item || '').trim();
                return String(item.instruction_text ?? item.text ?? item.step ?? '').trim();
            })
            .filter(Boolean)
            .join('\n');
    }

    if (typeof instructions === 'object') {
        return JSON.stringify(instructions, null, 2);
    }

    return String(instructions);
};

/**
 * Normalizes relational `macros` and `micros` tables (with optional legacy fallback)
 * into human-readable newline-separated nutrition lines.
 */
const formatNutritionForForm = (macros, micros, fallbackNutrition) => {
    const lines = [];

    if (macros && typeof macros === 'object') {
        if (macros.calories !== undefined && macros.calories !== null) {
            lines.push(`Calories: ${formatCleanNumber(macros.calories)} kcal`);
        }
        if (macros.protein_g !== undefined && macros.protein_g !== null) {
            lines.push(`Protein: ${formatCleanNumber(macros.protein_g)} g`);
        }
        if (macros.carbs_g !== undefined && macros.carbs_g !== null) {
            lines.push(`Carbs: ${formatCleanNumber(macros.carbs_g)} g`);
        }
        if (macros.fat_g !== undefined && macros.fat_g !== null) {
            lines.push(`Fat: ${formatCleanNumber(macros.fat_g)} g`);
        }
        if (macros.fiber_g !== undefined && macros.fiber_g !== null) {
            lines.push(`Fiber: ${formatCleanNumber(macros.fiber_g)} g`);
        }
    }

    if (Array.isArray(micros) && micros.length > 0) {
        micros.forEach((m) => {
            if (typeof m === 'string') {
                if (m.trim()) lines.push(m.trim());
                return;
            }
            if (!m || typeof m !== 'object') return;
            const name = String(m.nutrient_name ?? m.name ?? '').trim();
            if (!name) return;
            const amt = formatCleanNumber(m.amount);
            const unit = String(m.unit ?? '').trim();
            const dv = formatCleanNumber(m.daily_value_percentage ?? m.dv);
            lines.push(
                `${name}: ${amt}${unit ? ` ${unit}` : ''}${dv !== '' ? ` (${dv}% DV)` : ''}`
            );
        });
    }

    if (lines.length > 0) {
        return lines.join('\n');
    }

    if (!fallbackNutrition) return '';
    if (Array.isArray(fallbackNutrition)) {
        return fallbackNutrition.map((item) => String(item || '').trim()).filter(Boolean).join('\n');
    }
    if (typeof fallbackNutrition === 'string') {
        const trimmed = fallbackNutrition.trim();
        if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
            try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) {
                    return parsed.map((item) => String(item || '').trim()).filter(Boolean).join('\n');
                }
            } catch {
                return fallbackNutrition;
            }
        }
        return fallbackNutrition;
    }
    return String(fallbackNutrition);
};

const EditRecipe = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const { addToast } = useToast();
    const { user, spendToken, promptPurchaseTokens } = useAuth();

    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [hasUnlockedMicros, setHasUnlockedMicros] = useState(false);
    const [isGeneratingAiImage, setIsGeneratingAiImage] = useState(false);
    const [aiImagePaid, setAiImagePaid] = useState(false);
    const [isUpgradingNutrition, setIsUpgradingNutrition] = useState(false);
    const [isPublishingWorkshop, setIsPublishingWorkshop] = useState(false);
    const [upgradeFeedback, setUpgradeFeedback] = useState(null);
    const [imageStyleOptions, setImageStyleOptions] = useState({ ...DEFAULT_IMAGE_STYLE_OPTIONS });
    const [galleryImages, setGalleryImages] = useState([]);
    const [isGeneratingGalleryAiImage, setIsGeneratingGalleryAiImage] = useState(false);
    const [galleryPhotoBusy, setGalleryPhotoBusy] = useState(false);
    const [recipeForm, setRecipeForm] = useState({
        title: '',
        description: '',
        yields: '',
        prepTime: 0,
        cookTime: 0,
        ingredients: '',
        instructions: '',
        nutritionInfo: '',
        notes: '',
        imageUrl: '',
        imageSource: 'none',
        isDraft: false,
        isOilFree: true,
        isGlutenFree: false,
        isSugarFree: true,
    });

    useEffect(() => {
        const fetchRecipe = async () => {
            try {
                const data = await api.getRecipesById(id);

                const resolvedPublic =
                    data.is_public !== undefined
                        ? Number(data.is_public) === 1
                        : Boolean(data.isPublic);

                setHasUnlockedMicros(Array.isArray(data.micros) && data.micros.length > 0);
                setRecipeForm({
                    title: data.title || '',
                    description: data.description || '',
                    yields: data.yields || '',
                    prepTime: data.prep_time_mins ?? data.prep_time ?? data.prepTime ?? 0,
                    cookTime: data.cook_time_mins ?? data.cook_time ?? data.cookTime ?? 0,
                    ingredients: formatIngredientsForForm(data.ingredients),
                    instructions: formatInstructionsForForm(data.instructions),
                    nutritionInfo: formatNutritionForForm(data.macros, data.micros, data.nutrition_info),
                    notes: data.notes || data.oil_rationale || '',
                    imageUrl: data.image_url || data.imageUrl || '',
                    imageSource: data.image_source || data.imageSource || 'none',
                    isDraft: !resolvedPublic,
                    isOilFree: Boolean(Number(data.is_oil_free ?? (data.isOilFree ? 1 : 1))),
                    isGlutenFree: Boolean(Number(data.is_gluten_free ?? (data.isGlutenFree ? 1 : 0))) || getRecipeDietaryFlags(data).glutenFree,
                    isSugarFree: Boolean(Number(data.is_sugar_free ?? (data.isSugarFree ? 1 : 1))),
                });

                const primaryImg = data.image_url || data.imageUrl || '';
                const imgSource = data.image_source || data.imageSource || 'none';
                if (Array.isArray(data.images) && data.images.length > 0) {
                    setGalleryImages(data.images);
                } else if (primaryImg && !String(primaryImg).includes('default-veggie-vault-placeholder')) {
                    setGalleryImages([{ id: 0, image_url: primaryImg, source: imgSource }]);
                } else {
                    setGalleryImages([]);
                }
            } catch (err) {
                console.error('Failed to fetch recipe for editing:', err);
                addToast('Could not find that recipe in the Vault.', 'error');
                navigate('/admin', { state: { activeTab: 'manage' } });
            } finally {
                setIsLoading(false);
            }
        };

        fetchRecipe();
    }, [id, navigate, addToast]);

    const handleFormChange = (e) => {
        const { name, value, type, checked } = e.target;
        setRecipeForm((prev) => ({
            ...prev,
            [name]: type === 'checkbox' ? checked : value,
        }));
    };

    const handleImageUpload = async (e) => {
        const files = e.target.files;
        if (!files || !files.length) return;

        const formData = new FormData();
        for (let i = 0; i < files.length; i++) {
            formData.append('images[]', files[i]);
        }

        try {
            const response = await api.uploadImages(formData);
            if (response?.success && Array.isArray(response.urls) && response.urls.length > 0) {
                const newUrls = response.urls.join(',');
                setRecipeForm((prev) => ({
                    ...prev,
                    imageUrl: prev.imageUrl ? `${prev.imageUrl},${newUrls}` : newUrls,
                    imageSource: 'user',
                }));
                addToast('Images uploaded!', 'success');
            } else {
                addToast(response?.message || 'Image upload failed.', 'error');
            }
        } catch (err) {
            console.error('Upload failed:', err);
            addToast(err?.message || 'Upload failed.', 'error');
        }
    };

    const hasRealImage = Boolean(
        recipeForm.imageUrl &&
        !String(recipeForm.imageUrl).includes('default-veggie-vault-placeholder') &&
        recipeForm.imageSource !== 'none'
    );
    const hasMicros = Boolean(
        hasUnlockedMicros ||
        String(recipeForm.notes || '').includes('Advanced Nutritional Analysis') ||
        /\([0-9.]+%\s*DV\)/i.test(String(recipeForm.nutritionInfo || ''))
    );
    const canPublishMasterpiece = hasRealImage && hasMicros;

    const runNutritionUpgradeRequest = async () => {
        try {
            return await api.upgradeRecipeNutrition(id, '', []);
        } catch (usdaErr) {
            console.warn('USDA nutrition unavailable during recipe upgrade, falling back to Emma Deep Dive:', usdaErr);
            const ingredientsText = String(recipeForm.ingredients || '')
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean)
                .map((line) => (line.startsWith('*') ? line : `* ${line}`))
                .join('\n');
            const instructionsText = String(recipeForm.instructions || '')
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean)
                .map((line, idx) => `${idx + 1}. ${line}`)
                .join('\n');
            const recipeSummary = [
                `# ${recipeForm.title || 'Whole Food Plant-Based Dish'}`,
                recipeForm.description || '',
                `Yields: ${cleanRecipeYields(recipeForm.yields) || '4 servings'}`,
                '## Ingredients',
                ingredientsText,
                '## Instructions',
                instructionsText,
            ].filter(Boolean).join('\n\n');
            const instructions = getMicroCalculationInstructions();
            const mathResult = await sendChatMessage(
                [{ role: 'user', parts: [{ text: `Here is the recipe I need you to deeply analyze:\n\n${recipeSummary}` }] }],
                instructions
            );
            const parsedMicros = parseMicrosFromDeepDive(mathResult);
            return await api.upgradeRecipeNutrition(id, mathResult, parsedMicros);
        }
    };

    const handleWorkshopGenerateAiImage = async () => {
        if (!aiImagePaid && Number(user?.generation_tokens ?? 0) < 0.5) {
            await promptPurchaseTokens(0.5, 'Generating an AI Dish Photo');
            return;
        }

        setIsGeneratingAiImage(true);
        setUpgradeFeedback(null);
        try {
            if (!aiImagePaid) {
                const tokenRes = await spendToken(0.5, 'Generating an AI Dish Photo');
                if (tokenRes?.cancelled) return;
                if (!tokenRes?.success) {
                    addToast(tokenRes?.message || 'Unable to deduct 0.5 tokens.', 'error');
                    return;
                }
                setAiImagePaid(true);
            }

            const base64Data = await generateRecipeImage(
                recipeForm.title || 'Whole Food Plant-Based Dish',
                imageStyleOptions
            );
            if (!base64Data) {
                const retryMsg = "Emma's camera jammed! Click retry to try generating your AI photo again at no cost (0 tokens).";
                setUpgradeFeedback(retryMsg);
                addToast(retryMsg, 'error');
                return;
            }

            const res = await api.publishWithPhoto(id, `data:image/jpeg;base64,${base64Data}`, 'ai');
            if (res?.success) {
                setAiImagePaid(false);
                setRecipeForm((prev) => ({
                    ...prev,
                    imageUrl: res.imageUrl || prev.imageUrl,
                    imageSource: 'ai',
                    isDraft: res.isPublic ? false : prev.isDraft,
                }));
                setUpgradeFeedback(res.message || 'AI image attached to your recipe!');
                addToast('AI dish photo generated!', 'success');
            }
        } catch (err) {
            console.error('Failed to generate AI image:', err);
            addToast(err?.message || 'Could not generate AI image.', 'error');
        } finally {
            setIsGeneratingAiImage(false);
        }
    };

    const handleAdminGenerateGalleryAiImage = async () => {
        if (isGeneratingGalleryAiImage || galleryPhotoBusy) return;
        setIsGeneratingGalleryAiImage(true);
        try {
            const base64Data = await generateRecipeImage(
                recipeForm.title || 'Whole Food Plant-Based Dish',
                imageStyleOptions
            );
            if (!base64Data) {
                addToast("Emma's camera jammed while generating the image. Please try again.", 'error');
                return;
            }
            const res = await api.addRecipePhotos(
                id,
                [`data:image/jpeg;base64,${base64Data}`],
                false,
                'ai'
            );
            if (res?.success) {
                if (Array.isArray(res.images)) setGalleryImages(res.images);
                if (res.image_url) {
                    setRecipeForm((prev) => ({
                        ...prev,
                        imageUrl: res.image_url,
                        imageSource: prev.imageSource === 'none' ? 'ai' : prev.imageSource,
                    }));
                }
                addToast('New AI dish image added! Click "Set as Main" to use it as the display image.', 'success');
            }
        } catch (err) {
            addToast(err?.message || 'Could not generate AI image.', 'error');
        } finally {
            setIsGeneratingGalleryAiImage(false);
        }
    };

    const handleSetPrimaryGalleryPhoto = async (imageUrl) => {
        if (!imageUrl || galleryPhotoBusy) return;
        setGalleryPhotoBusy(true);
        try {
            const res = await api.setPrimaryRecipePhoto(id, imageUrl);
            if (res?.success) {
                if (Array.isArray(res.images)) setGalleryImages(res.images);
                setRecipeForm((prev) => ({
                    ...prev,
                    imageUrl: res.image_url || imageUrl,
                    imageSource: res.image_source || prev.imageSource,
                }));
                addToast('Main display image updated!', 'success');
            }
        } catch (err) {
            addToast(err?.message || 'Could not set main display image.', 'error');
        } finally {
            setGalleryPhotoBusy(false);
        }
    };

    const handleDeleteGalleryPhoto = async (imageId) => {
        if (!imageId || galleryPhotoBusy) return;
        setGalleryPhotoBusy(true);
        try {
            const res = await api.deleteRecipePhoto(id, imageId);
            if (res?.success) {
                if (Array.isArray(res.images)) setGalleryImages(res.images);
                if (res.image_url) {
                    setRecipeForm((prev) => ({
                        ...prev,
                        imageUrl: res.image_url,
                    }));
                }
                addToast('Photo removed from gallery.', 'info');
            }
        } catch (err) {
            addToast(err?.message || 'Could not remove photo.', 'error');
        } finally {
            setGalleryPhotoBusy(false);
        }
    };

    const handleWorkshopPhotoUpload = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onloadend = async () => {
            setIsPublishingWorkshop(true);
            setUpgradeFeedback(null);
            try {
                const res = await api.publishWithPhoto(id, reader.result, 'user');
                if (res?.success) {
                    setRecipeForm((prev) => ({
                        ...prev,
                        imageUrl: res.imageUrl || prev.imageUrl,
                        imageSource: 'user',
                        isDraft: res.isPublic ? false : prev.isDraft,
                    }));
                    setUpgradeFeedback(res.message || 'Dish photo uploaded!');
                    addToast('Dish photo uploaded!', 'success');
                }
            } catch (err) {
                console.error('Failed to publish photo:', err);
                addToast(err?.message || 'Failed to upload dish photo.', 'error');
            } finally {
                setIsPublishingWorkshop(false);
            }
        };
        reader.readAsDataURL(file);
    };

    const handleWorkshopUpgradeNutrition = async () => {
        if (Number(user?.generation_tokens ?? 0) < 0.5) {
            await promptPurchaseTokens(0.5, 'Generating Masterpiece Nutritional Analysis');
            return;
        }

        setIsUpgradingNutrition(true);
        setUpgradeFeedback(null);
        try {
            const tokenRes = await spendToken(0.5, 'Generating Masterpiece Nutritional Analysis');
            if (tokenRes?.cancelled) return;
            if (!tokenRes?.success) {
                addToast(tokenRes?.message || 'Unable to deduct 0.5 tokens.', 'error');
                return;
            }

            const res = await runNutritionUpgradeRequest();
            if (res?.success) {
                setHasUnlockedMicros(true);
                setRecipeForm((prev) => ({
                    ...prev,
                    notes: res.notes || prev.notes,
                    nutritionInfo: formatNutritionForForm(res.macros, res.micros, prev.nutritionInfo),
                    isDraft: res.isPublic ? false : prev.isDraft,
                }));
                setUpgradeFeedback(res.message || 'Masterpiece nutrition unlocked!');
                addToast('Masterpiece nutrition unlocked!', 'success');
            }
        } catch (err) {
            console.error('Failed to upgrade recipe nutrition:', err);
            addToast(err?.message || 'Could not generate Masterpiece nutrition.', 'error');
        } finally {
            setIsUpgradingNutrition(false);
        }
    };

    const handleWorkshopUpgradeFullMasterpiece = async () => {
        if (isGeneratingAiImage || isUpgradingNutrition || isPublishingWorkshop) return;
        if (Number(user?.generation_tokens ?? 0) < 1) {
            await promptPurchaseTokens(1, 'Upgrading Recipe to a Full Masterpiece');
            return;
        }

        const tokenRes = await spendToken(1, 'Upgrading Recipe to a Full Masterpiece');
        if (tokenRes?.cancelled) return;
        if (!tokenRes?.success) {
            addToast(tokenRes?.message || 'Unable to deduct 1 token.', 'error');
            return;
        }

        setIsGeneratingAiImage(true);
        setIsUpgradingNutrition(true);
        setUpgradeFeedback(null);
        try {
            const base64Data = await generateRecipeImage(
                recipeForm.title || 'Whole Food Plant-Based Dish',
                imageStyleOptions
            );
            let photoRes = null;
            if (base64Data) {
                photoRes = await api.publishWithPhoto(id, `data:image/jpeg;base64,${base64Data}`, 'ai');
            } else {
                setAiImagePaid(true);
            }

            const nutRes = await runNutritionUpgradeRequest();
            if (nutRes?.success) {
                setHasUnlockedMicros(true);
            }

            const nowPublic = Boolean(photoRes?.isPublic || nutRes?.isPublic);
            setRecipeForm((prev) => ({
                ...prev,
                ...(photoRes?.imageUrl ? { imageUrl: photoRes.imageUrl, imageSource: 'ai' } : {}),
                ...(nutRes?.success
                    ? {
                          notes: nutRes.notes || prev.notes,
                          nutritionInfo: formatNutritionForForm(nutRes.macros, nutRes.micros, prev.nutritionInfo),
                      }
                    : {}),
                isDraft: nowPublic ? false : prev.isDraft,
            }));

            const msg = base64Data
                ? 'Smashing! Your draft has been upgraded to a published Masterpiece with AI photo and full nutritional analysis!'
                : "Masterpiece nutrition unlocked! Emma's camera jammed on the photo—click Retry AI Image (Free — 0 Tokens) to finish publishing.";
            setUpgradeFeedback(msg);
            addToast(msg, base64Data ? 'success' : 'error');
        } catch (err) {
            console.error('Failed to upgrade draft to full Masterpiece:', err);
            addToast(err?.message || 'Could not complete full Masterpiece upgrade.', 'error');
        } finally {
            setIsGeneratingAiImage(false);
            setIsUpgradingNutrition(false);
        }
    };

    const handleWorkshopPublishMasterpiece = async () => {
        if (!canPublishMasterpiece) return;
        setIsPublishingWorkshop(true);
        setUpgradeFeedback(null);
        try {
            const res = await api.publishDraft(id);
            if (res?.success) {
                setRecipeForm((prev) => ({ ...prev, isDraft: false }));
                setUpgradeFeedback(res.message || 'Your recipe is now a published Masterpiece!');
                addToast('Published Masterpiece to feed!', 'success');
            }
        } catch (err) {
            console.error('Failed to publish draft:', err);
            addToast(err?.message || 'Could not publish recipe.', 'error');
        } finally {
            setIsPublishingWorkshop(false);
        }
    };

    const handleUpdateSubmit = async (e) => {
        e.preventDefault();
        setIsSaving(true);

        const formattedData = {
            ...recipeForm,
            prepTime: Number(recipeForm.prepTime) || 0,
            cookTime: Number(recipeForm.cookTime) || 0,
            isPublic: recipeForm.isDraft ? 0 : 1,
            isDraft: Boolean(recipeForm.isDraft),
            imageSource: recipeForm.imageSource || 'none',
            isOilFree: Boolean(recipeForm.isOilFree),
            isGlutenFree: Boolean(recipeForm.isGlutenFree),
            isSugarFree: Boolean(recipeForm.isSugarFree),
            ingredients: recipeForm.ingredients.split('\n').map((line) => line.trim()).filter(Boolean),
            instructions: recipeForm.instructions.split('\n').map((line) => line.trim()).filter(Boolean),
            nutritionInfo: recipeForm.nutritionInfo.split('\n').map((line) => line.trim()).filter(Boolean),
        };

        try {
            const response = await api.updateRecipe(id, formattedData);
            if (response?.success) {
                addToast('Recipe Successfully Vaulted!', 'success');
                navigate('/admin', { state: { activeTab: 'manage' } });
            } else {
                addToast(response?.message || 'Failed to update recipe.', 'error');
            }
        } catch (err) {
            console.error('Update failed:', err);
            addToast(err?.message || 'Failed to update recipe.', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    if (isLoading) {
        return (
            <div className={styles.adminContainer}>
                <h2 style={{ textAlign: 'center', marginTop: '50px' }}>Fetching Masterpiece...</h2>
            </div>
        );
    }

    return (
        <div className={styles.adminContainer}>
            <header className={styles.adminHeader}>
                <h2>Edit Recipe #{id}</h2>
                <p className={styles.editSubtitle}>
                    Editing: <strong>{recipeForm.title}</strong>
                </p>
            </header>

            <main className={styles.adminContentArea}>
                <section className={styles.addRecipeSection}>
                    {(recipeForm.isDraft || !hasRealImage || !hasMicros) && (
                        <div className="draft-workshop-card" style={{ marginBottom: '1.75rem' }}>
                            <div className="draft-workshop-header">
                                <div>
                                    <h3>✨ Draft-to-Masterpiece Workshop</h3>
                                    <p>
                                        {recipeForm.isDraft
                                            ? 'Both a dish photo (AI-generated or uploaded) and full Masterpiece nutritional details are required to publish this draft to the community feed.'
                                            : 'Your recipe is published! You can still enhance any remaining Masterpiece details below.'}
                                    </p>
                                </div>
                                <span className={`workshop-status-pill ${recipeForm.isDraft ? 'draft' : 'published'}`}>
                                    {recipeForm.isDraft ? '🔒 Private Draft' : '🌟 Published Masterpiece'}
                                </span>
                            </div>

                            <div className="workshop-checklist">
                                <span className={`workshop-check ${hasRealImage ? 'done' : 'pending'}`}>
                                    <strong>Dish Image:</strong>{' '}
                                    {hasRealImage
                                        ? `✅ Added (${recipeForm.imageSource === 'ai' ? 'AI Generated' : 'Uploaded'})`
                                        : 'Pending'}
                                </span>
                                <span className={`workshop-check ${hasMicros ? 'done' : 'pending'}`}>
                                    <strong>Masterpiece Nutrition:</strong> {hasMicros ? '✅ Unlocked' : 'Pending'}
                                </span>
                            </div>

                            {upgradeFeedback && (
                                <div className="workshop-feedback">
                                    {upgradeFeedback}
                                </div>
                            )}

                            <div className="workshop-style-section">
                                <ImageStyleOptions
                                    value={imageStyleOptions}
                                    onChange={setImageStyleOptions}
                                    disabled={isGeneratingAiImage || isPublishingWorkshop || isUpgradingNutrition}
                                    compact
                                />
                            </div>

                            <div className="workshop-actions">
                                {!hasRealImage && !hasMicros && !aiImagePaid && (
                                    <button
                                        type="button"
                                        onClick={handleWorkshopUpgradeFullMasterpiece}
                                        disabled={isGeneratingAiImage || isPublishingWorkshop || isUpgradingNutrition}
                                        className="workshop-btn masterpiece-all-btn"
                                        title="Auto-generate both an AI Dish Photo and full Masterpiece Nutritional Analysis (1 Token)"
                                    >
                                        {(isGeneratingAiImage && isUpgradingNutrition)
                                            ? '✨ Upgrading to Masterpiece...'
                                            : '✨ Upgrade to Masterpiece (1 Token)'}
                                    </button>
                                )}

                                <button
                                    type="button"
                                    onClick={handleWorkshopGenerateAiImage}
                                    disabled={isGeneratingAiImage || isPublishingWorkshop || isUpgradingNutrition}
                                    className="workshop-btn ai-image-btn"
                                >
                                    {isGeneratingAiImage
                                        ? '🎨 Painting AI Dish...'
                                        : (aiImagePaid ? '🔄 Retry AI Image (Free — 0 Tokens)' : '🎨 Generate AI Image (0.5 Tokens)')}
                                </button>

                                <label className={`workshop-btn upload-photo-btn ${(isPublishingWorkshop || isGeneratingAiImage) ? 'disabled' : ''}`}>
                                    {isPublishingWorkshop ? '📤 Uploading...' : '📸 Upload Own Photo (Free)'}
                                    <input
                                        type="file"
                                        accept="image/*"
                                        onChange={handleWorkshopPhotoUpload}
                                        disabled={isPublishingWorkshop || isGeneratingAiImage || isUpgradingNutrition}
                                        hidden
                                    />
                                </label>

                                {!hasMicros && (
                                    <button
                                        type="button"
                                        onClick={handleWorkshopUpgradeNutrition}
                                        disabled={isUpgradingNutrition || isGeneratingAiImage || isPublishingWorkshop}
                                        className="workshop-btn nutrition-btn"
                                    >
                                        {isUpgradingNutrition
                                            ? '🧮 Crunching Micros...'
                                            : '🔬 Generate Masterpiece Nutrition (0.5 Tokens)'}
                                    </button>
                                )}

                                {recipeForm.isDraft && (
                                    <button
                                        type="button"
                                        onClick={handleWorkshopPublishMasterpiece}
                                        disabled={!canPublishMasterpiece || isPublishingWorkshop || isGeneratingAiImage || isUpgradingNutrition}
                                        className="workshop-btn publish-btn"
                                        title={!canPublishMasterpiece ? 'Add a photo and generate Masterpiece nutrition first' : 'Publish to the public Masterpiece feed'}
                                    >
                                        {isPublishingWorkshop ? '🚀 Publishing...' : '🚀 Publish Masterpiece to Feed'}
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    <form onSubmit={handleUpdateSubmit} className={styles.adminForm}>
                        <div className={styles.statusToggleBar}>
                            <span className={styles.statusLabel}>Current Status:</span>
                            <button
                                type="button"
                                onClick={() => setRecipeForm((prev) => ({ ...prev, isDraft: !prev.isDraft }))}
                                className={recipeForm.isDraft ? styles.draftBadge : styles.publishBadge}
                            >
                                {recipeForm.isDraft ? 'DRAFT (Hidden)' : 'PUBLISHED (Live)'}
                            </button>
                        </div>

                        <div className={styles.formRow}>
                            <div className={styles.formGroup}>
                                <label>Recipe Title</label>
                                <input
                                    type="text"
                                    name="title"
                                    value={recipeForm.title}
                                    onChange={handleFormChange}
                                    required
                                />
                            </div>
                            <div className={styles.formGroup}>
                                <label>Yields</label>
                                <input
                                    type="text"
                                    name="yields"
                                    value={recipeForm.yields}
                                    onChange={handleFormChange}
                                    placeholder="e.g. 4 servings"
                                />
                            </div>
                        </div>

                        <div className={styles.formGroup}>
                            <label>Description</label>
                            <textarea
                                name="description"
                                rows="3"
                                value={recipeForm.description}
                                onChange={handleFormChange}
                                required
                            />
                        </div>

                        <div className={styles.formRow}>
                            <div className={styles.formGroup}>
                                <label>Prep Time (mins)</label>
                                <input
                                    type="number"
                                    name="prepTime"
                                    min="0"
                                    value={recipeForm.prepTime}
                                    onChange={handleFormChange}
                                    required
                                />
                            </div>
                            <div className={styles.formGroup}>
                                <label>Cook Time (mins)</label>
                                <input
                                    type="number"
                                    name="cookTime"
                                    min="0"
                                    value={recipeForm.cookTime}
                                    onChange={handleFormChange}
                                    required
                                />
                            </div>
                        </div>

                        <div className={styles.formGroup}>
                            <label>Dietary Badges</label>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', paddingTop: '0.25rem' }}>
                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', textTransform: 'none', fontSize: '0.92rem', cursor: 'pointer' }}>
                                    <input
                                        type="checkbox"
                                        name="isOilFree"
                                        checked={Boolean(recipeForm.isOilFree)}
                                        onChange={handleFormChange}
                                    />
                                    100% Oil-Free
                                </label>
                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', textTransform: 'none', fontSize: '0.92rem', cursor: 'pointer' }}>
                                    <input
                                        type="checkbox"
                                        name="isGlutenFree"
                                        checked={Boolean(recipeForm.isGlutenFree)}
                                        onChange={handleFormChange}
                                    />
                                    Gluten-Free
                                </label>
                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', textTransform: 'none', fontSize: '0.92rem', cursor: 'pointer' }}>
                                    <input
                                        type="checkbox"
                                        name="isSugarFree"
                                        checked={Boolean(recipeForm.isSugarFree)}
                                        onChange={handleFormChange}
                                    />
                                    Refined Sugar-Free
                                </label>
                            </div>
                        </div>

                        <div className={styles.formRow}>
                            <div className={styles.formGroup}>
                                <label>Ingredients (One per line)</label>
                                <textarea
                                    name="ingredients"
                                    rows="8"
                                    value={recipeForm.ingredients}
                                    onChange={handleFormChange}
                                    required
                                />
                            </div>
                            <div className={styles.formGroup}>
                                <label>Instructions (One step per line)</label>
                                <textarea
                                    name="instructions"
                                    rows="8"
                                    value={recipeForm.instructions}
                                    onChange={handleFormChange}
                                    required
                                />
                            </div>
                        </div>

                        <div className={styles.formRow}>
                            <div className={styles.formGroup}>
                                <label>Nutrition Info (Macros &amp; Micros, one per line)</label>
                                <textarea
                                    name="nutritionInfo"
                                    rows="6"
                                    value={recipeForm.nutritionInfo}
                                    onChange={handleFormChange}
                                    placeholder={'Calories: 350 kcal\nProtein: 14 g\nCarbs: 58 g\nFat: 6 g\nFiber: 12 g\nIron: 4.5 mg (25% DV)'}
                                />
                            </div>
                            <div className={styles.formGroup}>
                                <label>Oil-Free Rationale / Emma&apos;s Notes</label>
                                <textarea
                                    name="notes"
                                    rows="6"
                                    value={recipeForm.notes}
                                    onChange={handleFormChange}
                                    placeholder="Optional culinary notes or Emma's Deep Dive analysis..."
                                />
                            </div>
                        </div>

                        <div className={styles.galleryCard}>
                            <div className={styles.galleryHeader}>
                                <div>
                                    <h3 className={styles.galleryTitle}>🎨 Dish Photos &amp; AI Image Manager</h3>
                                    <p className={styles.gallerySub}>
                                        Generate a new AI dish photo at any time and choose which image is used as the main display photo.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={handleAdminGenerateGalleryAiImage}
                                    disabled={isGeneratingGalleryAiImage || galleryPhotoBusy}
                                    className={styles.galleryAiBtn}
                                >
                                    {isGeneratingGalleryAiImage ? '🎨 Painting AI Photo...' : '🎨 Generate New AI Image'}
                                </button>
                            </div>

                            <div style={{ marginBottom: '0.85rem' }}>
                                <ImageStyleOptions
                                    value={imageStyleOptions}
                                    onChange={setImageStyleOptions}
                                    disabled={isGeneratingGalleryAiImage || galleryPhotoBusy}
                                    compact
                                />
                            </div>

                            {galleryImages.length === 0 ? (
                                <p className={styles.galleryEmpty}>
                                    No dish photos in this recipe&apos;s gallery yet. Generate an AI image above or upload one below.
                                </p>
                            ) : (
                                <div className={styles.galleryGrid}>
                                    {galleryImages.map((img, idx) => {
                                        const isPrimary = String(img.image_url || '') === String(recipeForm.imageUrl || '').split(',')[0].trim();
                                        return (
                                            <div
                                                key={img.id || `${img.image_url}-${idx}`}
                                                className={`${styles.galleryItem} ${isPrimary ? styles.galleryItemPrimary : ''}`}
                                            >
                                                <img
                                                    src={resolveImageSrc(img.image_url)}
                                                    alt={`Dish option ${idx + 1}`}
                                                    className={styles.galleryThumb}
                                                />
                                                <div className={styles.galleryItemFooter}>
                                                    <span className={styles.gallerySourceTag}>
                                                        {img.source === 'ai' ? '✨ AI' : '📷 Upload'}
                                                    </span>
                                                    {isPrimary ? (
                                                        <span className={styles.galleryMainBadge}>✓ Main Photo</span>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleSetPrimaryGalleryPhoto(img.image_url)}
                                                            disabled={galleryPhotoBusy || isGeneratingGalleryAiImage}
                                                            className={styles.gallerySetMainBtn}
                                                        >
                                                            Set as Main
                                                        </button>
                                                    )}
                                                    {img.id > 0 && galleryImages.length > 1 && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDeleteGalleryPhoto(img.id)}
                                                            disabled={galleryPhotoBusy || isGeneratingGalleryAiImage}
                                                            className={styles.galleryDelBtn}
                                                            title="Delete photo from gallery"
                                                        >
                                                            ×
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        <div className={styles.formRow}>
                            <div className={styles.formGroup}>
                                <label>Image URLs (Comma separated)</label>
                                <input
                                    type="text"
                                    name="imageUrl"
                                    value={recipeForm.imageUrl}
                                    onChange={handleFormChange}
                                    placeholder="/images/dish.jpg"
                                />
                            </div>
                            <div className={styles.formGroup}>
                                <label>Upload Image Directly to Vault</label>
                                <input
                                    type="file"
                                    multiple
                                    accept="image/*"
                                    onChange={handleImageUpload}
                                    style={{ padding: '0.55rem 0' }}
                                />
                            </div>
                        </div>

                        <div className={styles.formActions}>
                            <button
                                type="button"
                                onClick={() => navigate('/admin', { state: { activeTab: 'manage' } })}
                                className={styles.cancelBtn}
                                disabled={isSaving}
                            >
                                Cancel
                            </button>
                            <button type="submit" className={styles.saveBtn} disabled={isSaving}>
                                {isSaving ? 'Saving...' : 'Update Recipe'}
                            </button>
                        </div>
                    </form>
                </section>
            </main>
        </div>
    );
};

export default EditRecipe;
