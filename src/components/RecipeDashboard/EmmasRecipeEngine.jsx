// src/components/RecipeDashboard/EmmasRecipeEngine.jsx

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import EmmaMarkdown from '../EmmaMarkdown';
import ThemedSelect from '../ThemedSelect';
import RecipeIdeaActions from '../RecipeIdeaActions';
import VoiceDictationButton from '../VoiceDictationButton';
import { getSystemInstructions, cleanRecipeTitle } from '../../utils/promptBuilder';
import { tryAnswerNutritionFromUsda } from '../../utils/emmaUsdaQa';
import { extractRecipeIdeas } from '../../utils/recipeIdeas';
import { extractQuickReplies } from '../../utils/quickReplies';
import {
    fetchPublishedRecipesCatalog,
    buildPublishedRecipesPromptSection,
} from '../../utils/emmaRecipeContext';
import {
    sendChatMessage,
    generateRecipeImage,
    DEFAULT_IMAGE_STYLE_OPTIONS,
} from '../../services/geminiApi';
import {
    ACCEPTED_REFERENCE_EXTENSIONS,
    buildReferencePayload,
    formatFileSize,
    parseReferenceFile,
} from '../../utils/referenceDocument';
import {
    loadRecentChats,
    saveChatSession,
    deleteChatSession,
    clearAllChatSessions,
    getDaysRemaining,
    deriveChatTitle,
} from '../../utils/chatStorage';
import { exportChatToTxt, exportChatToPdf } from '../../utils/chatExport';
import { useEmmaVoice } from '../../hooks/useEmmaVoice';
import { useEmmaSuggestionsVisibility } from '../../hooks/useEmmaSuggestionsVisibility';
import { useAuth } from '../../context/AuthContext';
import { showAlert } from '../../utils/alertModal';
import RecipeForm from './RecipeForm';
import RecipeResult from './RecipeResult';
import RecipeBlueprintModal from './RecipeBlueprintModal';
import LiveChat from '../LiveChat'; 
import './EmmasRecipeEngine.css';

const EmmasRecipeEngine = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const initialPrefill = location.state?.prefillPrompt ? location.state : null;
    const { user, spendToken, confirmTokenUsage, promptPurchaseTokens, syncTokenBalance } = useAuth();
    const currentUserName = user?.username || 'Love';

    const { speechState, handleSpeak } = useEmmaVoice();
    const [showSuggestions, toggleSuggestions] = useEmmaSuggestionsVisibility();

    const [chatHistory, setChatHistory] = useState([]);
    const [currentSessionId, setCurrentSessionId] = useState(null);
    const [recentChats, setRecentChats] = useState([]);
    const [showRecentChats, setShowRecentChats] = useState(false);
    const [chatSearchQuery, setChatSearchQuery] = useState('');
    const [chatModeFilter, setChatModeFilter] = useState('all');
    const [chatDateFilter, setChatDateFilter] = useState('all');
    const [publishedRecipes, setPublishedRecipes] = useState([]);

    const activeSessionStorageKey = `veggieVault_activeForgeSession_${user?.id || 'guest'}`;
    const hasRestoredSessionRef = useRef(false);

    useEffect(() => {
        let active = true;
        loadRecentChats(user?.id).then((chats) => {
            if (!active) return;
            setRecentChats(chats);

            if (!hasRestoredSessionRef.current && !initialPrefill) {
                hasRestoredSessionRef.current = true;
                try {
                    const savedSessionId = window.sessionStorage.getItem(activeSessionStorageKey);
                    if (savedSessionId) {
                        const matched = (chats || []).find(
                            (c) => String(c.id) === String(savedSessionId)
                        );
                        if (matched) {
                            setCurrentSessionId(matched.id);
                            setEngineMode(matched.engineMode || 'chat');
                            setDietaryPrefs(
                                matched.dietaryPrefs || { oilFree: true, glutenFree: false, sugarFree: true }
                            );
                            setChatHistory(matched.chatHistory || []);
                            setShowRecentChats(false);
                        } else {
                            window.sessionStorage.removeItem(activeSessionStorageKey);
                        }
                    }
                } catch {
                    // ignore storage errors
                }
            }
        });
        return () => {
            active = false;
        };
    }, [user?.id, activeSessionStorageKey, initialPrefill]);

    useEffect(() => {
        if (!currentSessionId) return;
        try {
            window.sessionStorage.setItem(activeSessionStorageKey, String(currentSessionId));
        } catch {
            // ignore storage errors
        }
    }, [currentSessionId, activeSessionStorageKey]);

    useEffect(() => {
        let active = true;
        fetchPublishedRecipesCatalog(false, user?.id).then((catalog) => {
            if (active && Array.isArray(catalog)) {
                setPublishedRecipes(catalog);
            }
        });
        return () => {
            active = false;
        };
    }, [user?.id]);

    const publishedCatalogVocal = useMemo(
        () => buildPublishedRecipesPromptSection(publishedRecipes, 150, { vocalMode: true, currentUser: user }),
        [publishedRecipes, user]
    );
    
    const [showWelcomeModal, setShowWelcomeModal] = useState(() => {
        return localStorage.getItem('emmaEngineWelcomeDismissed') !== 'true';
    });
    
    const [dontShowAgain, setDontShowAgain] = useState(true);

    const handleDismissWelcome = () => {
        if (dontShowAgain) {
            localStorage.setItem('emmaEngineWelcomeDismissed', 'true');
        }
        setShowWelcomeModal(false);
    };

    const [showMasterpieceSaveModal, setShowMasterpieceSaveModal] = useState(false);
    const [dontShowMasterpieceSaveAgain, setDontShowMasterpieceSaveAgain] = useState(false);

    // Pre-generation Recipe Blueprint Preview state (for draft & masterpiece modes)
    const [blueprintModalOpen, setBlueprintModalOpen] = useState(false);
    const [blueprintLoading, setBlueprintLoading] = useState(false);
    const [blueprintData, setBlueprintData] = useState(null);
    const [blueprintError, setBlueprintError] = useState(null);
    const [pendingForgeRequest, setPendingForgeRequest] = useState(null);

    const handleDismissMasterpieceSaveModal = () => {
        if (dontShowMasterpieceSaveAgain) {
            localStorage.setItem('emmaMasterpieceSaveReminderDismissed', 'true');
        }
        setShowMasterpieceSaveModal(false);
    };

    const [recipeImage, setRecipeImage] = useState(null);
    const [isGeneratingImage, setIsGeneratingImage] = useState(false);
    const [imageGenFailed, setImageGenFailed] = useState(false);
    const [lastImagePrompt, setLastImagePrompt] = useState('');
    const [imageStyleOptions, setImageStyleOptions] = useState({ ...DEFAULT_IMAGE_STYLE_OPTIONS });
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState(null);
    const chatContainerRef = useRef(null);
    const shouldAutoScrollRef = useRef(true);

    const handleChatScroll = () => {
        const el = chatContainerRef.current;
        if (!el) return;
        const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        shouldAutoScrollRef.current = distanceFromBottom < 120;
    };

    useEffect(() => {
        const isActive = chatHistory.length > 0;
        document.body.classList.toggle('forge-chat-active', isActive);
        return () => {
            document.body.classList.remove('forge-chat-active');
        };
    }, [chatHistory.length]);

    useEffect(() => {
        if (chatHistory.length === 0) {
            shouldAutoScrollRef.current = true;
            return;
        }
        const el = chatContainerRef.current;
        if (!el || !shouldAutoScrollRef.current) return;
        requestAnimationFrame(() => {
            el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
        });
    }, [chatHistory.length, isLoading, isGeneratingImage]);
    
    const [followUpText, setFollowUpText] = useState('');
    const [showFollowUpRef, setShowFollowUpRef] = useState(false);
    const [followUpPastedRef, setFollowUpPastedRef] = useState('');
    const [followUpUploadedDoc, setFollowUpUploadedDoc] = useState(null);
    const [isParsingFollowUpFile, setIsParsingFollowUpFile] = useState(false);
    const [followUpFileError, setFollowUpFileError] = useState(null);
    const [dietaryPrefs, setDietaryPrefs] = useState({
        oilFree: true,
        glutenFree: false,
        sugarFree: true 
    });

    const [engineMode, setEngineMode] = useState(() =>
        initialPrefill ? (initialPrefill.prefillMode === 'full' ? 'full' : 'draft') : 'full'
    );
    const [prefillPrompt, setPrefillPrompt] = useState(() =>
        String(initialPrefill?.prefillPrompt || '')
    );
    const [prefillKey, setPrefillKey] = useState(() =>
        initialPrefill?.prefillPrompt ? 1 : 0
    );
    const [showBottomBin, setShowBottomBin] = useState(false);
    const [showInlineLiveChat, setShowInlineLiveChat] = useState(false);
    const inlineLivePanelRef = useRef(null);
    const followUpInputRef = useRef(null);
    const followUpRefPasteRef = useRef(null);

    useEffect(() => {
        const el = followUpInputRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
    }, [followUpText]);

    useEffect(() => {
        const el = followUpRefPasteRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
    }, [followUpPastedRef, showFollowUpRef]);

    useEffect(() => {
        const handleScroll = () => {
            if (window.scrollY > 300) {
                setShowBottomBin(true);
            } else {
                setShowBottomBin(false);
            }
        };

        window.addEventListener('scroll', handleScroll);
        return () => window.removeEventListener('scroll', handleScroll);
    }, []);

    const handleFocusFollowUpInput = () => {
        const el = followUpInputRef.current;
        if (!el) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => {
            el.focus({ preventScroll: true });
        }, 300);
    };

    const extractGeneratedDishPrompt = (markdown = '', fallbackHint = '') => {
        const titleMatch = markdown.match(/^#\s+(.+)$/m);
        const rawTitle = titleMatch && titleMatch[1] ? cleanRecipeTitle(titleMatch[1]) : '';
        if (!rawTitle) {
            return fallbackHint || 'Whole-Food Plant-Based Dish';
        }
        const afterTitle = markdown.slice((titleMatch.index ?? 0) + titleMatch[0].length);
        const introMatch = afterTitle.match(/^\s*\n+([^#\n*>-][^\n]{10,220})/);
        const introLine = introMatch
            ? introMatch[1].replace(/[*_`]/g, '').trim()
            : '';
        if (introLine) {
            const firstSentence = introLine.split(/(?<=[.!?])\s+/)[0].slice(0, 160).trim();
            if (firstSentence) {
                return `${rawTitle} — ${firstSentence}`;
            }
        }
        return rawTitle;
    };

    const triggerMasterpieceImageGeneration = async (promptText, styleOpts = imageStyleOptions) => {
        setIsGeneratingImage(true);
        setImageGenFailed(false);
        try {
            const base64Data = await generateRecipeImage(promptText, styleOpts);
            if (base64Data) {
                const dataUrl = `data:image/jpeg;base64,${base64Data}`;
                setRecipeImage(dataUrl);
                setImageGenFailed(false);
                return dataUrl;
            } else {
                setImageGenFailed(true);
                return null;
            }
        } catch (err) {
            console.error("The image generation threw a pear:", err);
            setImageGenFailed(true);
            return null;
        } finally {
            setIsGeneratingImage(false);
        }
    };

    // Free retry (0 tokens) when initial Masterpiece image generation fails or user reports a visual mismatch
    const handleRetryMasterpieceImage = async (
        fallbackTitle = '',
        styleOptsOverride = null,
        correctiveNote = ''
    ) => {
        const basePrompt = lastImagePrompt || fallbackTitle || 'Whole-food plant-based dish';
        const promptToUse = correctiveNote
            ? `${basePrompt}. Important visual correction: ${correctiveNote}`
            : basePrompt;
        const styleToUse = styleOptsOverride || imageStyleOptions;
        if (styleOptsOverride) {
            setImageStyleOptions(styleOptsOverride);
        }
        return await triggerMasterpieceImageGeneration(promptToUse, styleToUse);
    };

    const processChatTurn = async (
        newUserMessageText,
        prefs,
        baseHistory = chatHistory,
        sessionIdOverride = currentSessionId,
        referenceData = null,
        imageOptionsOverride = null
    ) => {
        if (engineMode === 'full' && baseHistory.length === 0) {
            if (Number(user?.generation_tokens ?? 0) < 1) {
                await promptPurchaseTokens(1, 'Creating a Full Masterpiece Recipe');
                return;
            }

            const tokenResult = await spendToken(1, 'Creating a Full Masterpiece Recipe');

            if (tokenResult?.cancelled) {
                return;
            }
            
            if (!tokenResult?.success) {
                showAlert(`Cheeky! The till wouldn't open: ${tokenResult?.message || 'Unable to verify tokens.'}`);
                return; 
            }
        }

        const activeSessionId = sessionIdOverride || currentSessionId || `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        setIsLoading(true);
        setError(null);
        setDietaryPrefs(prefs);

        const { apiParts, displayParts, imageSubjectHint } = buildReferencePayload({
            userPrompt: newUserMessageText,
            pastedReference: referenceData?.pastedReference || '',
            uploadedDoc: referenceData?.uploadedDoc || null,
            engineMode,
            isInitialTurn: baseHistory.length === 0,
        });

        const updatedHistory = [
            ...baseHistory, 
            { role: 'user', parts: apiParts, displayParts }
        ];

        // Show the user's message immediately so Emma's typing bubble appears inside the chat thread
        shouldAutoScrollRef.current = true;
        setChatHistory(updatedHistory);
        setCurrentSessionId(activeSessionId);

        // Clean payload for the Gemini API (strips UI-only displayParts and inline blueprint cards)
        const apiHistory = updatedHistory
            .filter((msg) => msg.type !== 'blueprint')
            .map(({ role, parts }) => ({ role, parts }));

        try {
            const isChatActive = engineMode === 'chat';
            const catalogToUse =
                publishedRecipes.length > 0 ? publishedRecipes : await fetchPublishedRecipesCatalog(false, user?.id);
            const publishedCatalogSection = buildPublishedRecipesPromptSection(catalogToUse, 150, {
                currentUser: user,
            });
            const systemInstructions = getSystemInstructions(
                prefs,
                currentUserName,
                isChatActive,
                publishedCatalogSection,
                user?.allergies || '',
                user?.dietary_preferences || ''
            );
            
            const activeImageOpts = imageOptionsOverride || imageStyleOptions;
            const isFreeChatMode = engineMode === 'chat';
            const isDraftMode = engineMode === 'draft';
            const chatPurpose = isFreeChatMode
                ? 'free_chat'
                : isDraftMode
                    ? 'recipe_draft'
                    : null;
            const usdaReply = isFreeChatMode
                ? await tryAnswerNutritionFromUsda(newUserMessageText, user)
                : null;
            const modelReplyText =
                usdaReply ||
                (await sendChatMessage(
                    isFreeChatMode ? apiHistory.slice(-12) : apiHistory,
                    systemInstructions,
                    {
                        ...(chatPurpose ? { purpose: chatPurpose } : {}),
                        confirmTokenUsage,
                        promptPurchaseTokens,
                        syncTokenBalance,
                    }
                ));

            const hasFormattedRecipe =
                !isChatActive &&
                /^#\s+.+/m.test(modelReplyText) &&
                /##\s*(?:Ingredients|Instructions)/i.test(modelReplyText);

            let emmaCommentary = '';
            let recipeMarkdown = '';

            if (isChatActive) {
                recipeMarkdown = modelReplyText;
            } else if (hasFormattedRecipe) {
                const titleMatchIndex = modelReplyText.search(/^#\s+/m);
                if (titleMatchIndex > 0) {
                    emmaCommentary = modelReplyText.substring(0, titleMatchIndex).trim();
                    recipeMarkdown = modelReplyText.substring(titleMatchIndex).trim();
                } else {
                    recipeMarkdown = modelReplyText.trim();
                }
                recipeMarkdown = recipeMarkdown.replace(
                    /^(#\s+)(?:\*+\s*)?\[([^\]]+)\](?:\s*\*+)?(\s*(?:\r?\n|$))/,
                    '$1$2$3'
                );
            } else {
                // Emma asked substitution or clarification questions before generating the recipe
                emmaCommentary = modelReplyText.trim();
                recipeMarkdown = '';
            }

            const finalHistory = [
                ...updatedHistory,
                { 
                    role: 'model', 
                    engineMode,
                    parts: [{ text: modelReplyText }], 
                    displayParts: { commentary: emmaCommentary, recipe: recipeMarkdown } 
                }
            ];

            setChatHistory(finalHistory);
            setCurrentSessionId(activeSessionId);

            const shouldGenerateMasterpieceNow =
                engineMode === 'full' &&
                hasFormattedRecipe &&
                !recipeImage;

            if (shouldGenerateMasterpieceNow) {
                setIsGeneratingImage(true);
                setImageGenFailed(false);
                const resolvedImagePrompt = extractGeneratedDishPrompt(recipeMarkdown, imageSubjectHint);
                setLastImagePrompt(resolvedImagePrompt);
                triggerMasterpieceImageGeneration(resolvedImagePrompt, activeImageOpts);

                if (localStorage.getItem('emmaMasterpieceSaveReminderDismissed') !== 'true') {
                    setShowMasterpieceSaveModal(true);
                }
            }

            const { chats } = await saveChatSession(user?.id, {
                id: activeSessionId,
                engineMode,
                dietaryPrefs: prefs,
                chatHistory: finalHistory,
            });
            setRecentChats(chats);

        } catch (err) {
            console.error("Dashboard caught an error:", err);
            setIsGeneratingImage(false);
            setChatHistory(baseHistory);
            if (!err?.cancelled) {
                setError(err.message || "Something went wrong. Try again.");
            }
        } finally {
            setIsLoading(false);
        }
    };

    const buildBlueprintConversationContext = (history = []) => {
        if (!Array.isArray(history) || history.length === 0) return '';

        const recentTurns = history
            .filter((msg) => msg && msg.type !== 'blueprint')
            .slice(-8)
            .map((msg) => {
                if (msg.role === 'user') {
                    const userTextParts = (msg.parts || [])
                        .filter((part) => part && typeof part.text === 'string')
                        .map((part) => part.text.trim())
                        .filter(Boolean);
                    const fullUserTurn =
                        userTextParts.join('\n') || msg.displayParts?.userText || '';
                    if (!fullUserTurn) return null;
                    const clipped =
                        fullUserTurn.length > 1200
                            ? `${fullUserTurn.slice(0, 1200).trim()}... [truncated]`
                            : fullUserTurn;
                    return `${currentUserName}: ${clipped}`;
                }

                const emmaText = (
                    msg.parts?.[0]?.text ||
                    msg.displayParts?.recipe ||
                    msg.displayParts?.commentary ||
                    ''
                ).trim();
                if (!emmaText) return null;
                const clipped =
                    emmaText.length > 1200
                        ? `${emmaText.slice(0, 1200).trim()}... [truncated]`
                        : emmaText;
                return `Emma: ${clipped}`;
            })
            .filter(Boolean);

        return recentTurns.length > 0
            ? `\nRecent conversation context (use this if the user refers to what you just discussed):\n${recentTurns.join('\n\n')}`
            : '';
    };

    const appendClarificationToChat = async (
        userRequest,
        question,
        formPrefs,
        baseHistory,
        sessionId
    ) => {
        const activeSessionId =
            sessionId || currentSessionId || `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const cleanUserText = String(userRequest || '').trim();
        const userTurn = cleanUserText
            ? {
                  role: 'user',
                  parts: [{ text: cleanUserText }],
                  displayParts: { userText: cleanUserText },
              }
            : null;
        const emmaTurn = {
            role: 'model',
            engineMode,
            parts: [{ text: question }],
            displayParts: { commentary: question, recipe: '' },
        };

        const nextHistory = [
            ...(Array.isArray(baseHistory) ? baseHistory : []),
            ...(userTurn ? [userTurn] : []),
            emmaTurn,
        ];

        setBlueprintModalOpen(false);
        setBlueprintLoading(false);
        setBlueprintError(null);
        setPendingForgeRequest(null);
        setPrefillPrompt('');
        setShowRecentChats(false);
        setCurrentSessionId(activeSessionId);
        setDietaryPrefs(formPrefs);
        setChatHistory(nextHistory);

        try {
            const { chats } = await saveChatSession(user?.id, {
                id: activeSessionId,
                engineMode,
                dietaryPrefs: formPrefs,
                chatHistory: nextHistory,
            });
            setRecentChats(chats);
        } catch (saveErr) {
            console.warn('Could not save clarification chat turn:', saveErr);
        }
    };

    const requestRecipeBlueprint = async (
        userRequest,
        formPrefs,
        referenceData,
        resolvedStyleOpts,
        newSessionId,
        options = {}
    ) => {
        const baseHistory = Array.isArray(options.baseHistory) ? options.baseHistory : [];
        const cleanRequest = String(userRequest || '').trim();
        const hasRef = Boolean(
            String(referenceData?.pastedReference || '').trim() || referenceData?.uploadedDoc
        );
        const conversationContext = buildBlueprintConversationContext(baseHistory);

        // Catch completely blank requests with no reference or prior chat context before hitting the API
        if (!cleanRequest && !hasRef && !conversationContext) {
            await appendClarificationToChat(
                '',
                "I'd love to whip something up for you! What dish, flavor profile, or ingredients are you in the mood for?",
                formPrefs,
                baseHistory,
                newSessionId
            );
            return;
        }

        const blueprintId = `bp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const activeSessionId =
            newSessionId || currentSessionId || `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        setPendingForgeRequest({
            blueprintId,
            userRequest,
            formPrefs,
            referenceData,
            resolvedStyleOpts,
            newSessionId: activeSessionId,
            isFollowUp: Boolean(options.isFollowUp),
            baseHistory,
        });
        setBlueprintData(null);
        setBlueprintError(null);
        setBlueprintLoading(true);
        setBlueprintModalOpen(false);

        const userTurnPreview = {
            role: 'user',
            parts: [{ text: cleanRequest || 'Attached reference' }],
            displayParts: { userText: cleanRequest || 'Attached reference' },
        };
        const loadingCard = {
            role: 'model',
            type: 'blueprint',
            blueprintId,
            engineMode,
            status: 'loading',
            blueprint: null,
            error: null,
            summary: null,
            parts: [{ text: 'Sketching recipe blueprint preview...' }],
            displayParts: { commentary: '', recipe: '' },
        };

        // Transition immediately into the chat view with the inline blueprint card
        shouldAutoScrollRef.current = true;
        setPrefillPrompt('');
        setShowRecentChats(false);
        setCurrentSessionId(activeSessionId);
        setDietaryPrefs(formPrefs);
        if (!options.isFollowUp) {
            setRecipeImage(null);
            setIsGeneratingImage(false);
            setImageGenFailed(false);
            setLastImagePrompt('');
            setImageStyleOptions(resolvedStyleOpts);
        }
        setChatHistory([...baseHistory, userTurnPreview, loadingCard]);

        const prefFlags = [
            formPrefs?.oilFree ? '100% Oil-Free' : null,
            formPrefs?.glutenFree ? 'Gluten-Free' : null,
            formPrefs?.sugarFree ? 'Refined Sugar-Free' : null,
        ].filter(Boolean).join(', ');
        const allergiesNote = user?.allergies ? `Strictly AVOID allergens: ${user.allergies}.` : '';
        const refSnippet = referenceData?.pastedReference
            ? `\nReference text provided:\n${String(referenceData.pastedReference).slice(0, 1200)}`
            : '';

        const sysPrompt =
            'You are Emma, a Whole-Food Plant-Based chef. Output ONLY valid JSON with no markdown fences or extra commentary. ' +
            'If the user request is blank, gibberish, meaningless, or too vague to know what dish to make — AND there is no clear dish or recipe idea in the recent conversation context or reference text — do NOT invent a random recipe. Instead output: ' +
            '{"needsClarification":true,"question":"A warm, concise 1-2 sentence question asking what dish or ingredients they would like to make."} ' +
            'Otherwise, if a dish can be determined from the user request, the recent conversation context, or the reference text, output: ' +
            '{"title":"string","method":"brief cooking method overview (e.g. One-pot stovetop simmer, ~25 mins)","ingredients":[{"name":"ingredient name","amount":"quantity","substitutes":["sub1","sub2","sub3"]}]} ' +
            'Include 6-12 core plant-based ingredients and 2-3 practical WFPB substitutes per ingredient.';

        const userPrompt =
            `User request: "${cleanRequest || '(empty)'}"\n` +
            `Dietary rules: ${prefFlags || 'Whole-Food Plant-Based'}. ${allergiesNote}` +
            `${refSnippet}${conversationContext}`;

        try {
            const raw = await sendChatMessage(
                [{ role: 'user', parts: [{ text: userPrompt }] }],
                sysPrompt,
                { purpose: 'free_chat' }
            );
            const cleaned = String(raw || '')
                .replace(/^```(?:json)?\s*/i, '')
                .replace(/\s*```$/i, '')
                .trim();
            const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
            if (!jsonMatch) {
                throw new Error('Could not parse the recipe preview.');
            }
            const parsed = JSON.parse(jsonMatch[0]);
            if (parsed?.needsClarification) {
                const question =
                    String(parsed.question || '').trim() ||
                    "I'm not quite sure what you'd like me to make yet! Tell me a dish name, flavor, or a couple of ingredients to get started.";
                await appendClarificationToChat(
                    cleanRequest,
                    question,
                    formPrefs,
                    baseHistory,
                    activeSessionId
                );
                return;
            }
            if (!parsed || !Array.isArray(parsed.ingredients) || parsed.ingredients.length === 0) {
                throw new Error('Preview returned no ingredients.');
            }
            setBlueprintData(parsed);
            setChatHistory((prev) =>
                prev.map((msg) =>
                    msg.blueprintId === blueprintId
                        ? { ...msg, status: 'ready', blueprint: parsed, error: null }
                        : msg
                )
            );
        } catch (err) {
            const errMsg = err?.message || 'Unable to generate ingredient preview right now.';
            setBlueprintError(errMsg);
            setChatHistory((prev) =>
                prev.map((msg) =>
                    msg.blueprintId === blueprintId
                        ? { ...msg, status: 'error', error: errMsg }
                        : msg
                )
            );
        } finally {
            setBlueprintLoading(false);
        }
    };

    const handleConfirmBlueprint = (approved) => {
        if (!pendingForgeRequest) return;
        const {
            blueprintId,
            userRequest,
            formPrefs,
            referenceData,
            resolvedStyleOpts,
            newSessionId,
            isFollowUp,
            baseHistory,
        } = pendingForgeRequest;
        setBlueprintModalOpen(false);
        setPendingForgeRequest(null);

        const keptCount = (approved.keptIngredients || []).length;
        const summaryText = approved.title
            ? `Approved ${keptCount} ingredient${keptCount === 1 ? '' : 's'} for "${approved.title}"`
            : `Approved ${keptCount} ingredient${keptCount === 1 ? '' : 's'}`;

        const collapsedCard = {
            role: 'model',
            type: 'blueprint',
            blueprintId,
            engineMode,
            status: 'confirmed',
            blueprint: null,
            error: null,
            summary: summaryText,
            parts: [{ text: summaryText }],
            displayParts: { commentary: '', recipe: '' },
        };

        const keptList = (approved.keptIngredients || [])
            .map((i) => `${i.amount ? `${i.amount} ` : ''}${i.name}`)
            .join(', ');
        const removedList = (approved.removedIngredients || [])
            .map((i) => i.name)
            .join(', ');

        const parts = [userRequest];
        if (approved.title) parts.push(`\nApproved dish title: ${approved.title}`);
        if (approved.method) parts.push(`Cooking method: ${approved.method}`);
        if (keptList) parts.push(`Approved ingredients to use: ${keptList}`);
        if (removedList) parts.push(`STRICTLY EXCLUDE these removed ingredients: ${removedList}`);
        if (approved.extraNotes) parts.push(`Additional user requests: ${approved.extraNotes}`);

        const enrichedPrompt = parts.join('\n');

        if (!isFollowUp) {
            setPrefillPrompt('');
            setCurrentSessionId(newSessionId);
            setShowRecentChats(false);
            setRecipeImage(null);
            setIsGeneratingImage(false);
            setImageGenFailed(false);
            setLastImagePrompt('');
            setImageStyleOptions(resolvedStyleOpts);
        }

        const nextBaseHistory = [...baseHistory, collapsedCard];
        processChatTurn(
            enrichedPrompt,
            formPrefs,
            nextBaseHistory,
            newSessionId,
            referenceData,
            resolvedStyleOpts
        );
    };

    const handleSkipBlueprintToDirect = () => {
        if (!pendingForgeRequest) return;
        const {
            blueprintId,
            userRequest,
            formPrefs,
            referenceData,
            resolvedStyleOpts,
            newSessionId,
            isFollowUp,
            baseHistory,
        } = pendingForgeRequest;
        setBlueprintModalOpen(false);
        setPendingForgeRequest(null);

        const collapsedCard = {
            role: 'model',
            type: 'blueprint',
            blueprintId,
            engineMode,
            status: 'cancelled',
            blueprint: null,
            error: null,
            summary: 'Skipped preview — generating directly',
            parts: [{ text: 'Skipped preview — generating directly' }],
            displayParts: { commentary: '', recipe: '' },
        };

        if (!isFollowUp) {
            setPrefillPrompt('');
            setCurrentSessionId(newSessionId);
            setShowRecentChats(false);
            setRecipeImage(null);
            setIsGeneratingImage(false);
            setImageGenFailed(false);
            setLastImagePrompt('');
            setImageStyleOptions(resolvedStyleOpts);
        }

        const nextBaseHistory = [...baseHistory, collapsedCard];
        processChatTurn(
            userRequest,
            formPrefs,
            nextBaseHistory,
            newSessionId,
            referenceData,
            resolvedStyleOpts
        );
    };

    const handleCancelBlueprint = () => {
        const bpId = pendingForgeRequest?.blueprintId;
        setBlueprintModalOpen(false);
        setBlueprintLoading(false);
        setBlueprintError(null);
        setPendingForgeRequest(null);

        if (bpId) {
            setChatHistory((prev) =>
                prev.map((msg) =>
                    msg.blueprintId === bpId
                        ? {
                              ...msg,
                              status: 'cancelled',
                              blueprint: null,
                              error: null,
                              summary: 'Blueprint preview cancelled',
                              parts: [{ text: 'Blueprint preview cancelled' }],
                          }
                        : msg
                )
            );
        }
    };

    const handleInitialGenerate = (userRequest, formPrefs, referenceData = null, formImageOptions = DEFAULT_IMAGE_STYLE_OPTIONS) => {
        const newSessionId = `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const resolvedStyleOpts = formImageOptions || { ...DEFAULT_IMAGE_STYLE_OPTIONS };

        // Show the interactive Blueprint Preview modal before forging Drafts or Masterpieces
        if (engineMode === 'draft' || engineMode === 'full') {
            requestRecipeBlueprint(userRequest, formPrefs, referenceData, resolvedStyleOpts, newSessionId);
            return;
        }

        setPrefillPrompt('');
        setCurrentSessionId(newSessionId);
        setShowRecentChats(false);
        setChatHistory([]);
        setRecipeImage(null);
        setIsGeneratingImage(false);
        setImageGenFailed(false);
        setLastImagePrompt('');
        setImageStyleOptions(resolvedStyleOpts);

        processChatTurn(userRequest, formPrefs, [], newSessionId, referenceData, resolvedStyleOpts);
    };

    const handleFollowUpFileChange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setIsParsingFollowUpFile(true);
        setFollowUpFileError(null);
        try {
            const parsed = await parseReferenceFile(file);
            setFollowUpUploadedDoc(parsed);
        } catch (err) {
            setFollowUpFileError(err.message || 'Could not process the selected file.');
            setFollowUpUploadedDoc(null);
        } finally {
            setIsParsingFollowUpFile(false);
            if (e.target) {
                e.target.value = '';
            }
        }
    };

    const hasFollowUpRef = Boolean(followUpPastedRef.trim() || followUpUploadedDoc);
    const canSubmitFollowUp = Boolean(followUpText.trim() || hasFollowUpRef);

    const handleFollowUpSubmit = (e) => {
        e.preventDefault();
        if (!canSubmitFollowUp || isParsingFollowUpFile) return;

        const messageToSend = followUpText;
        const refData = hasFollowUpRef
            ? { pastedReference: followUpPastedRef, uploadedDoc: followUpUploadedDoc }
            : null;

        setFollowUpText('');
        setFollowUpPastedRef('');
        setFollowUpUploadedDoc(null);
        setFollowUpFileError(null);
        setShowFollowUpRef(false);

        if (engineMode === 'draft' || engineMode === 'full') {
            requestRecipeBlueprint(
                messageToSend,
                dietaryPrefs,
                refData,
                imageStyleOptions,
                currentSessionId,
                { isFollowUp: true, baseHistory: chatHistory }
            );
            return;
        }

        processChatTurn(messageToSend, dietaryPrefs, chatHistory, currentSessionId, refData);
    };

    const isBroke = user?.generation_tokens <= 0;

    const buildChatContextForLive = () => {
        if (!Array.isArray(chatHistory) || chatHistory.length === 0) return null;

        const activeDietFlags = [
            dietaryPrefs?.oilFree ? 'Oil-Free' : 'Oil Allowed',
            dietaryPrefs?.glutenFree ? 'Gluten-Free' : null,
            dietaryPrefs?.sugarFree ? 'Refined Sugar-Free' : 'Refined Sugar Allowed',
        ]
            .filter(Boolean)
            .join(', ');

        const recentTurns = chatHistory.slice(-6).map((msg) => {
            if (msg.role === 'user') {
                const userTextParts = (msg.parts || [])
                    .filter((part) => part && typeof part.text === 'string')
                    .map((part) => part.text.trim())
                    .filter(Boolean);
                const fullUserTurn = userTextParts.join('\n') || msg.displayParts?.userText || '';
                const clipped =
                    fullUserTurn.length > 1200
                        ? `${fullUserTurn.slice(0, 1200).trim()}... [truncated]`
                        : fullUserTurn;
                return `${currentUserName}: ${clipped}`;
            }

            const emmaText = (msg.parts?.[0]?.text || msg.displayParts?.recipe || '').trim();
            const clipped =
                emmaText.length > 1200
                    ? `${emmaText.slice(0, 1200).trim()}... [truncated]`
                    : emmaText;
            return `Emma: ${clipped}`;
        });

        return `Active Dietary Settings: ${activeDietFlags}\n\nConversation Transcript:\n${recentTurns.join('\n\n')}`;
    };

    const handleLiveTranscriptTurn = ({ role, text }) => {
        const cleanText = String(text || '').trim();
        if (!cleanText) return;

        const activeSessionId =
            currentSessionId || `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        if (!currentSessionId) {
            setCurrentSessionId(activeSessionId);
        }

        setChatHistory((prev) => {
            const next = [...prev];
            if (next.length === 0 && role === 'model') {
                next.push({
                    role: 'user',
                    parts: [{ text: 'Started Live Audio session with Emma.' }],
                    displayParts: {
                        userText: 'Started Live Audio session',
                        isVoice: true,
                    },
                });
            }

            const last = next[next.length - 1];
            if (last && last.role === role) {
                const prevText = (last.parts?.[0]?.text || '').trim();
                const mergedText = prevText ? `${prevText}\n${cleanText}` : cleanText;
                const updatedDisplayParts =
                    role === 'user'
                        ? {
                              ...last.displayParts,
                              userText: mergedText,
                              isVoice: true,
                          }
                        : {
                              ...last.displayParts,
                              recipe: mergedText,
                              isVoice: true,
                          };
                next[next.length - 1] = {
                    ...last,
                    parts: [{ text: mergedText }],
                    displayParts: updatedDisplayParts,
                };
            } else if (role === 'user') {
                next.push({
                    role: 'user',
                    parts: [{ text: cleanText }],
                    displayParts: {
                        userText: cleanText,
                        isVoice: true,
                    },
                });
            } else {
                next.push({
                    role: 'model',
                    parts: [{ text: cleanText }],
                    displayParts: {
                        commentary: null,
                        recipe: cleanText,
                        isVoice: true,
                    },
                });
            }

            saveChatSession(user?.id, {
                id: activeSessionId,
                engineMode: engineMode === 'live' ? 'chat' : engineMode,
                dietaryPrefs,
                chatHistory: next,
            })
                .then(({ chats }) => {
                    if (Array.isArray(chats)) setRecentChats(chats);
                })
                .catch((err) => {
                    console.warn('Could not save live transcript to recent chats:', err);
                });

            return next;
        });
    };

    const handleToggleInlineLiveChat = () => {
        if (showInlineLiveChat) {
            setShowInlineLiveChat(false);
            return;
        }

        setShowInlineLiveChat(true);
        setTimeout(() => {
            inlineLivePanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 60);
    };

    const handleModeChange = async (nextMode) => {
        if (nextMode === 'full' && engineMode !== 'full' && Number(user?.generation_tokens ?? 0) < 1) {
            await promptPurchaseTokens(1, 'Creating a Full Masterpiece Recipe');
        }
        // Freeze existing model messages to their current display mode so switching the composer pill
        // only affects the next turn — preventing scroll jumps & layout shift above the composer.
        setChatHistory((prev) => {
            if (prev.length === 0 || prev.every((m) => m.role !== 'model' || Boolean(m.engineMode))) {
                return prev;
            }
            return prev.map((m) => (m.role === 'model' && !m.engineMode ? { ...m, engineMode } : m));
        });
        setShowInlineLiveChat(false);
        setEngineMode(nextMode);
    };

    const handleResetEngine = useCallback(() => {
        try {
            window.sessionStorage.removeItem(activeSessionStorageKey);
        } catch {
            // ignore storage errors
        }
        setCurrentSessionId(null);
        setChatHistory([]);
        setRecipeImage(null);
        setIsGeneratingImage(false);
        setImageGenFailed(false);
        setLastImagePrompt('');
        setImageStyleOptions({ ...DEFAULT_IMAGE_STYLE_OPTIONS });
        setFollowUpText('');
        setShowFollowUpRef(false);
        setFollowUpPastedRef('');
        setFollowUpUploadedDoc(null);
        setFollowUpFileError(null);
        setShowInlineLiveChat(false);
        setShowBottomBin(false);
        setPrefillPrompt('');
        setError(null);
        window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
        window.requestAnimationFrame(() => {
            window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
        });
    }, [activeSessionStorageKey]);

    const handleLaunchIdeaInForge = useCallback(
        ({ mode, prompt }) => {
            const targetMode = mode === 'full' ? 'full' : 'draft';
            handleResetEngine();
            setShowRecentChats(false);
            setEngineMode(targetMode);
            setPrefillPrompt(String(prompt || ''));
            setPrefillKey((prev) => prev + 1);
            window.scrollTo({ top: 0, behavior: 'smooth' });
            if (targetMode === 'full' && Number(user?.generation_tokens ?? 0) < 1) {
                promptPurchaseTokens(1, 'Creating a Full Masterpiece Recipe');
            }
        },
        [handleResetEngine, promptPurchaseTokens, user?.generation_tokens]
    );

    const hasHandledInitialPrefillRef = useRef(false);
    useEffect(() => {
        const state = location.state;
        if (!state || typeof state !== 'object' || !state.prefillPrompt) return;

        const targetMode = state.prefillMode === 'full' ? 'full' : 'draft';
        const isFirstMountConsume = !hasHandledInitialPrefillRef.current;
        hasHandledInitialPrefillRef.current = true;

        window.scrollTo({ top: 0, behavior: 'smooth' });
        navigate('/engine', { replace: true, state: null });

        if (targetMode === 'full' && Number(user?.generation_tokens ?? 0) < 1) {
            promptPurchaseTokens(1, 'Creating a Full Masterpiece Recipe');
        }

        if (!isFirstMountConsume) {
            const timer = setTimeout(() => {
                handleLaunchIdeaInForge({
                    mode: targetMode,
                    prompt: state.prefillPrompt,
                });
            }, 0);
            return () => clearTimeout(timer);
        }
        return undefined;
    }, [location.state, navigate, promptPurchaseTokens, user?.generation_tokens, handleLaunchIdeaInForge]);

    const handleLoadSession = (session) => {
        if (session?.engineMode === 'meal_planner') {
            navigate(`/meal-planner?chatSession=${encodeURIComponent(session.id)}`);
            return;
        }
        setCurrentSessionId(session.id);
        setEngineMode(session.engineMode || 'chat');
        setDietaryPrefs(session.dietaryPrefs || { oilFree: true, glutenFree: false, sugarFree: true });
        setChatHistory(session.chatHistory || []);
        setRecipeImage(null);
        setIsGeneratingImage(false);
        setImageGenFailed(false);
        setLastImagePrompt('');
        setShowFollowUpRef(false);
        setFollowUpPastedRef('');
        setFollowUpUploadedDoc(null);
        setFollowUpFileError(null);
        setShowInlineLiveChat(false);
        setError(null);
        setShowRecentChats(false);
    };

    const handleDeleteSession = async (e, sessionId) => {
        e.stopPropagation();
        const updated = await deleteChatSession(user?.id, sessionId);
        setRecentChats(updated);
        if (sessionId === currentSessionId) {
            handleResetEngine();
        }
    };

    const handleClearAllSessions = async () => {
        if (window.confirm('Clear all saved chats?')) {
            const updated = await clearAllChatSessions(user?.id);
            setRecentChats(updated);
            setShowRecentChats(false);
            try {
                window.sessionStorage.removeItem(activeSessionStorageKey);
            } catch {
                // ignore storage errors
            }
        }
    };

    const activeSession = recentChats.find((c) => c.id === currentSessionId);

    const getCurrentExportPayload = () => ({
        chatHistory,
        userName: currentUserName,
        title: activeSession?.title || deriveChatTitle(chatHistory, engineMode),
        createdAt: activeSession?.createdAt || Date.now(),
        engineMode,
    });

    const handleExportCurrentPdf = () => {
        if (chatHistory.length === 0) return;
        exportChatToPdf(getCurrentExportPayload());
    };

    const handleExportSessionTxt = (e, session) => {
        e.stopPropagation();
        exportChatToTxt({
            chatHistory: session.chatHistory || [],
            userName: currentUserName,
            title: session.title,
            createdAt: session.createdAt,
            engineMode: session.engineMode || 'chat',
        });
    };

    const handleExportSessionPdf = (e, session) => {
        e.stopPropagation();
        exportChatToPdf({
            chatHistory: session.chatHistory || [],
            userName: currentUserName,
            title: session.title,
            createdAt: session.createdAt,
            engineMode: session.engineMode || 'chat',
        });
    };

    const getModeIcon = (mode) => {
        if (mode === 'full') return '📸';
        if (mode === 'draft') return '📝';
        if (mode === 'meal_planner') return '📅';
        return '💬';
    };

    const hasActiveChatFilters =
        chatSearchQuery.trim() !== '' || chatModeFilter !== 'all' || chatDateFilter !== 'all';

    const filteredRecentChats = useMemo(() => {
        const q = chatSearchQuery.trim().toLowerCase();
        const nowMs = Date.now();
        const cutoffMs =
            chatDateFilter === '24h'
                ? nowMs - 24 * 60 * 60 * 1000
                : chatDateFilter === '7d'
                    ? nowMs - 7 * 24 * 60 * 60 * 1000
                    : chatDateFilter === '14d'
                        ? nowMs - 14 * 24 * 60 * 60 * 1000
                        : chatDateFilter === '30d'
                            ? nowMs - 30 * 24 * 60 * 60 * 1000
                            : null;

        return recentChats.filter((session) => {
            const mode = session.engineMode || 'chat';
            if (chatModeFilter !== 'all' && mode !== chatModeFilter) {
                return false;
            }
            if (cutoffMs !== null) {
                const ts = new Date(session.updatedAt || session.createdAt || 0).getTime();
                if (!Number.isFinite(ts) || ts < cutoffMs) {
                    return false;
                }
            }
            if (q) {
                const titleMatch = String(session.title || 'Chat with Emma').toLowerCase().includes(q);
                const msgMatch = Array.isArray(session.chatHistory)
                    ? session.chatHistory.some((msg) =>
                        String(
                            msg?.displayText ||
                            msg?.displayParts?.userText ||
                            msg?.parts?.[0]?.text ||
                            msg?.text ||
                            msg?.content ||
                            ''
                        ).toLowerCase().includes(q)
                    )
                    : false;
                if (!titleMatch && !msgMatch) {
                    return false;
                }
            }
            return true;
        });
    }, [recentChats, chatSearchQuery, chatModeFilter, chatDateFilter]);

    useEffect(() => {
        if (!showRecentChats) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                setShowRecentChats(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [showRecentChats]);

    const groupedRecentChats = useMemo(() => {
        const now = new Date();
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const startOfYesterday = startOfToday - 86400000;
        const startOf7Days = startOfToday - 6 * 86400000;

        const buckets = [
            { label: 'Today', items: [] },
            { label: 'Yesterday', items: [] },
            { label: 'Previous 7 Days', items: [] },
            { label: 'Older', items: [] },
        ];

        filteredRecentChats.forEach((session) => {
            const ts = new Date(session.updatedAt || session.createdAt).getTime();
            if (ts >= startOfToday) {
                buckets[0].items.push(session);
            } else if (ts >= startOfYesterday) {
                buckets[1].items.push(session);
            } else if (ts >= startOf7Days) {
                buckets[2].items.push(session);
            } else {
                buckets[3].items.push(session);
            }
        });

        return buckets.filter((b) => b.items.length > 0);
    }, [filteredRecentChats]);

    return (
        <div className={`recipe-dashboard-container${chatHistory.length > 0 ? ' has-active-chat' : ''}`}>

            {/* Welcome Modal Restored */}
            {showWelcomeModal && (
                <div className="welcome-modal-overlay">
                    <div className="welcome-modal-content">
                        <h3>Welcome to the Flavor Forge, {currentUserName}! 👩‍🍳</h3>
                        <p>Right then, let’s get one thing straight: I am not just a glorified recipe dispenser; I am your new culinary confidante.</p>
                        <p><strong>Chatting /w Emma and Creating Basic Recipes</strong> are absolutely free of charge. </p>
                        <p>However, if you fancy something truly spectacular, switch over to <strong>Masterpiece Mode</strong>. That will cost you a shiny token, but it forces me to do all the tedious macro-math and paint you a gorgeous picture of the dish.</p>
                        
                        <div className="modal-preferences">
                            <label className="checkbox-label">
                                <input 
                                    type="checkbox" 
                                    checked={dontShowAgain}
                                    onChange={(e) => setDontShowAgain(e.target.checked)}
                                />
                                Don't show this bloody message again
                            </label>
                        </div>

                        <button 
                            className="dismiss-modal-btn" 
                            onClick={handleDismissWelcome}
                        >
                            Right, let's get cooking!
                        </button>
                    </div>
                </div>
            )}

            {showMasterpieceSaveModal && (
                <div className="welcome-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="masterpiece-save-title">
                    <div className="welcome-modal-content">
                        <h3 id="masterpiece-save-title">Save Your Masterpiece!</h3>
                        <p>
                            Your Masterpiece recipe is ready! Be sure to click <strong>Save Full Recipe</strong> below the recipe card to publish it to The Veggie Vault and keep it permanently.
                        </p>
                        <p>
                            While this conversation is stored in your Recent Chats for 30 days, saving the recipe to the Vault prevents losing it and shares it with the community.
                        </p>

                        <div className="modal-preferences">
                            <label className="checkbox-label">
                                <input
                                    type="checkbox"
                                    checked={dontShowMasterpieceSaveAgain}
                                    onChange={(e) => setDontShowMasterpieceSaveAgain(e.target.checked)}
                                />
                                Don&apos;t show this reminder again
                            </label>
                        </div>

                        <button
                            type="button"
                            className="dismiss-modal-btn"
                            onClick={handleDismissMasterpieceSaveModal}
                        >
                            Got it!
                        </button>
                    </div>
                </div>
            )}

            <header className="dashboard-header forge-dashboard-header">
                <div className="forge-header-pill-row">
                    <button
                        type="button"
                        className={`forge-history-trigger-btn forge-compact-pill ${showRecentChats ? 'active' : ''}`}
                        onClick={() => setShowRecentChats(true)}
                        aria-label="Open chat history drawer"
                        title="Open saved chat history (30-day retention)"
                    >
                        <span>History</span>
                        <span className="forge-history-count">{recentChats.length}</span>
                    </button>
                    {chatHistory.length > 0 && engineMode !== 'live' && (
                        <button
                            type="button"
                            onClick={handleExportCurrentPdf}
                            disabled={isLoading}
                            className="forge-history-trigger-btn forge-compact-pill forge-save-pdf-pill"
                            title="Download this chat as a formatted PDF (.pdf) file"
                        >
                            <span>PDF</span>
                        </button>
                    )}
                    {chatHistory.length > 0 && (
                        <button
                            type="button"
                            onClick={handleResetEngine}
                            disabled={isLoading}
                            className="forge-history-trigger-btn forge-compact-pill forge-new-chat-pill"
                            title="Start a new chat"
                            aria-label="Start a new chat"
                        >
                            <svg
                                width="15"
                                height="15"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.1"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                            >
                                <path d="M12 20h9" />
                                <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
                            </svg>
                        </button>
                    )}
                </div>
                <h2>Emma's Flavor Forge</h2>
                <p>Plant-based masterpieces, custom-forged for your exact cravings and dietary quirks.</p>
                {user?.allergies && (
                    <div
                        style={{
                            marginTop: '0.75rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.5rem',
                            flexWrap: 'wrap',
                            padding: '0.4rem 0.9rem',
                            borderRadius: '9999px',
                            backgroundColor: '#fef2f2',
                            border: '1px solid #fecaca',
                            color: '#991b1b',
                            fontSize: '0.84rem',
                            fontWeight: 600,
                        }}
                    >
                        <span>🛡️ Allergy Protection Active — Auto-avoiding: <strong>{user.allergies}</strong></span>
                        <Link to="/profile" style={{ color: '#991b1b', textDecoration: 'underline', fontWeight: 700 }}>
                            Edit
                        </Link>
                    </div>
                )}
                {user?.dietary_preferences && (
                    <div
                        style={{
                            marginTop: '0.6rem',
                            marginLeft: user?.allergies ? '0.5rem' : 0,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.5rem',
                            flexWrap: 'wrap',
                            padding: '0.4rem 0.9rem',
                            borderRadius: '9999px',
                            backgroundColor: '#ecfdf5',
                            border: '1px solid #bbf7d0',
                            color: '#166534',
                            fontSize: '0.84rem',
                            fontWeight: 600,
                        }}
                    >
                        <span>🥗 Dietary Preferences Active: <strong>{user.dietary_preferences}</strong></span>
                        <Link to="/profile" style={{ color: '#166534', textDecoration: 'underline', fontWeight: 700 }}>
                            Edit
                        </Link>
                    </div>
                )}
            </header>

            {chatHistory.length === 0 && (
                <div className="forge-unified-empty-shell">
                    <RecipeForm 
                        key={prefillKey}
                        onGenerate={handleInitialGenerate} 
                        isLoading={isLoading} 
                        isBroke={isBroke && engineMode === 'full'} 
                        engineMode={engineMode}
                        onModeChange={handleModeChange}
                        onToggleLiveChat={engineMode === 'chat' ? handleToggleInlineLiveChat : null}
                        showLiveChat={showInlineLiveChat}
                        initialPrompt={prefillPrompt}
                        shouldFocusPrompt={prefillKey > 0}
                    />
                    <div className="forge-starter-section">
                        <div className="forge-starter-toggle-row">
                            <button
                                type="button"
                                className="forge-suggestions-toggle-btn"
                                onClick={toggleSuggestions}
                                aria-expanded={showSuggestions}
                            >
                                {showSuggestions ? 'Hide suggestions' : 'Show suggestions'}
                            </button>
                        </div>
                        {showSuggestions && (
                            <div className="forge-starter-chips" aria-label="Quick starter prompts">
                                <button
                                    type="button"
                                    className="forge-starter-chip"
                                    onClick={() => {
                                        handleModeChange('chat');
                                        setPrefillPrompt('What are the best oil-free ways to roast crispy vegetables?');
                                        setPrefillKey((k) => k + 1);
                                    }}
                                >
                                    💬 Crisp oil-free veggies
                                </button>
                                <button
                                    type="button"
                                    className="forge-starter-chip"
                                    onClick={() => {
                                        handleModeChange('draft');
                                        setPrefillPrompt('A cozy 30-minute red lentil & tomato soup');
                                        setPrefillKey((k) => k + 1);
                                    }}
                                >
                                    📝 30-min lentil soup draft
                                </button>
                                <button
                                    type="button"
                                    className="forge-starter-chip"
                                    onClick={() => {
                                        handleModeChange('full');
                                        setPrefillPrompt('Creamy Tuscan white bean pasta with spinach & garlic');
                                        setPrefillKey((k) => k + 1);
                                    }}
                                >
                                    ✨ Tuscan bean pasta
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {error && (
                <div className="error-banner">
                    <p><strong>Oi!</strong> {error}</p>
                </div>
            )}

            <div
                className={`forge-history-backdrop ${showRecentChats ? 'is-open' : ''}`}
                onClick={() => setShowRecentChats(false)}
                aria-hidden={!showRecentChats}
            />
            <aside
                className={`forge-history-drawer ${showRecentChats ? 'is-open' : ''}`}
                aria-label="Saved chat history"
                aria-hidden={!showRecentChats}
            >
                <div className="forge-history-drawer-header">
                    <div className="forge-history-drawer-title">
                        <h3>🕒 Chat History</h3>
                        <span>Saved 30 days</span>
                    </div>
                    <div className="forge-history-drawer-header-actions">
                        {recentChats.length > 0 && (
                            <button
                                type="button"
                                onClick={handleClearAllSessions}
                                className="clear-chats-btn forge-drawer-clear-btn"
                            >
                                Clear All
                            </button>
                        )}
                        <button
                            type="button"
                            className="forge-history-close-btn"
                            onClick={() => setShowRecentChats(false)}
                            aria-label="Close chat history"
                        >
                            ✕
                        </button>
                    </div>
                </div>

                <div className="forge-history-drawer-controls">
                    <input
                        type="search"
                        className="recent-chats-search-input"
                        placeholder="Search chats..."
                        value={chatSearchQuery}
                        onChange={(e) => setChatSearchQuery(e.target.value)}
                        aria-label="Search saved conversations"
                    />
                    <div className="forge-history-filter-row">
                        <ThemedSelect
                            className="recent-chats-filter-select"
                            value={chatModeFilter}
                            onChange={(e) => setChatModeFilter(e.target.value)}
                            aria-label="Filter saved chats by type"
                        >
                            <option value="all">All Types</option>
                            <option value="chat">💬 Chat</option>
                            <option value="draft">📝 Draft</option>
                            <option value="full">✨ Masterpiece</option>
                            <option value="meal_planner">📅 Meal Planner</option>
                        </ThemedSelect>
                        <ThemedSelect
                            className="recent-chats-filter-select"
                            value={chatDateFilter}
                            onChange={(e) => setChatDateFilter(e.target.value)}
                            aria-label="Filter saved chats by date"
                        >
                            <option value="all">Any Time (30d)</option>
                            <option value="24h">Last 24h</option>
                            <option value="7d">Last 7d</option>
                            <option value="14d">Last 14d</option>
                            <option value="30d">Last 30d</option>
                        </ThemedSelect>
                    </div>
                    {hasActiveChatFilters && (
                        <div className="recent-chats-filter-status">
                            <span>
                                <strong>{filteredRecentChats.length}</strong> of {recentChats.length} shown
                            </span>
                            <button
                                type="button"
                                className="recent-chats-reset-btn"
                                onClick={() => {
                                    setChatSearchQuery('');
                                    setChatModeFilter('all');
                                    setChatDateFilter('all');
                                }}
                            >
                                Reset
                            </button>
                        </div>
                    )}
                </div>

                <div className="forge-history-drawer-list">
                    {recentChats.length === 0 ? (
                        <div className="recent-chats-empty-filter">
                            No saved chats yet. Start a conversation with Emma!
                        </div>
                    ) : filteredRecentChats.length === 0 ? (
                        <div className="recent-chats-empty-filter">
                            No saved conversations match your search or filter.
                        </div>
                    ) : (
                        groupedRecentChats.map((group) => (
                            <div key={group.label} className="forge-history-group">
                                <div className="forge-history-group-label">{group.label}</div>
                                {group.items.map((session) => {
                                    const isActiveSession = session.id === currentSessionId;
                                    const msgCount = session.chatHistory?.length || 0;
                                    const daysLeft = getDaysRemaining(session);
                                    return (
                                        <div
                                            key={session.id}
                                            className={`forge-history-item ${isActiveSession ? 'active-session' : ''}`}
                                            onClick={() => handleLoadSession(session)}
                                            role="button"
                                            tabIndex={0}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' || e.key === ' ') {
                                                    e.preventDefault();
                                                    handleLoadSession(session);
                                                }
                                            }}
                                        >
                                            <span className="forge-history-item-icon" aria-hidden="true">
                                                {getModeIcon(session.engineMode)}
                                            </span>
                                            <div className="forge-history-item-body">
                                                <div className="forge-history-item-title">
                                                    {session.title || 'Chat with Emma'}
                                                </div>
                                                <div className="forge-history-item-meta">
                                                    {msgCount} {msgCount === 1 ? 'msg' : 'msgs'} · {daysLeft}d left
                                                </div>
                                            </div>
                                            <div className="forge-history-item-actions">
                                                <button
                                                    type="button"
                                                    className="forge-history-mini-btn"
                                                    onClick={(e) => handleExportSessionTxt(e, session)}
                                                    title="Export as .txt"
                                                    aria-label={`Export ${session.title} as TXT`}
                                                >
                                                    📄
                                                </button>
                                                <button
                                                    type="button"
                                                    className="forge-history-mini-btn"
                                                    onClick={(e) => handleExportSessionPdf(e, session)}
                                                    title="Export as .pdf"
                                                    aria-label={`Export ${session.title} as PDF`}
                                                >
                                                    📕
                                                </button>
                                                <button
                                                    type="button"
                                                    className="forge-history-mini-btn delete"
                                                    onClick={(e) => handleDeleteSession(e, session.id)}
                                                    title="Delete saved chat"
                                                    aria-label={`Delete ${session.title}`}
                                                >
                                                    🗑️
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        ))
                    )}
                </div>
            </aside>

            {/* Chat Container Restored! */}
            <div
                ref={chatContainerRef}
                onScroll={handleChatScroll}
                className="chat-container"
            >
                {chatHistory.map((msg, index) => {
                    if (msg.type === 'blueprint') {
                        const isActiveCard =
                            pendingForgeRequest?.blueprintId === msg.blueprintId &&
                            (msg.status === 'loading' || msg.status === 'ready' || msg.status === 'error');
                        if (isActiveCard) {
                            return (
                                <RecipeBlueprintModal
                                    key={msg.blueprintId || index}
                                    inline={true}
                                    isOpen={true}
                                    isLoadingPreview={msg.status === 'loading'}
                                    blueprint={msg.blueprint}
                                    engineMode={msg.engineMode || engineMode}
                                    previewError={msg.status === 'error' ? msg.error : null}
                                    onCancel={handleCancelBlueprint}
                                    onConfirm={handleConfirmBlueprint}
                                    onSkipToDirect={handleSkipBlueprintToDirect}
                                />
                            );
                        }
                        const isConfirmed = msg.status === 'confirmed';
                        return (
                            <div
                                key={msg.blueprintId || index}
                                className={`blueprint-collapsed-chip ${isConfirmed ? 'is-confirmed' : 'is-cancelled'}`}
                            >
                                <span aria-hidden="true">{isConfirmed ? '✅' : '✕'}</span>
                                <span>{msg.summary || (isConfirmed ? 'Blueprint approved' : 'Blueprint preview closed')}</span>
                            </div>
                        );
                    }
                    if (msg.role === 'user') {
                        const userDisplayText = msg.displayParts?.userText || msg.parts?.[0]?.text || '';
                        const rawBadges = msg.displayParts?.referenceBadges || [];
                        const isVoiceTurn = Boolean(
                            msg.displayParts?.isVoice || rawBadges.includes('🎙️ Live Audio')
                        );
                        const refBadges = rawBadges.filter((b) => b !== '🎙️ Live Audio');
                        return (
                            <div key={index} className="user-message">
                                <div>
                                    {isVoiceTurn && (
                                        <span title="Live Audio" aria-label="Live Audio">🎙️ </span>
                                    )}
                                    <strong>{currentUserName}:</strong> {userDisplayText}
                                </div>
                                {refBadges.length > 0 && (
                                    <div className="user-ref-badges">
                                        {refBadges.map((badge, badgeIdx) => (
                                            <span key={badgeIdx} className="user-ref-badge">
                                                {badge}
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    } else {
                        const rawCommentary = msg.displayParts?.commentary;
                        const rawRecipeText =
                            msg.displayParts?.recipe !== undefined
                                ? msg.displayParts.recipe
                                : (msg.parts?.[0]?.text || '');
                        const { cleanText: cleanCommentaryBeforeQuick, ideas: commentaryIdeas } = rawCommentary
                            ? extractRecipeIdeas(rawCommentary)
                            : { cleanText: '', ideas: [] };
                        const { cleanText: cleanCommentary, options: quickReplyOptions } =
                            extractQuickReplies(cleanCommentaryBeforeQuick);
                        const { cleanText: cleanRecipeText, ideas: recipeIdeas } = extractRecipeIdeas(rawRecipeText);
                        const showQuickReplies =
                            quickReplyOptions.length > 0 &&
                            !cleanRecipeText &&
                            index === chatHistory.length - 1;
                        const mergedIdeas = [...recipeIdeas, ...commentaryIdeas].filter(
                            (idea, idx, arr) =>
                                arr.findIndex(
                                    (other) => other.title.toLowerCase() === idea.title.toLowerCase()
                                ) === idx
                        );

                        return (
                            <React.Fragment key={index}>
                                {cleanCommentary && (
                                    <div className="emma-banter-bubble" style={{ 
                                        backgroundColor: '#faf5ff', 
                                        padding: '1.2rem', 
                                        borderRadius: '12px', 
                                        marginBottom: '1rem', 
                                        color: '#4a5568', 
                                        borderLeft: '4px solid #805ad5',
                                        boxShadow: '0 2px 4px rgba(0,0,0,0.05)'
                                    }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <strong>Emma:</strong> 
                                            <button
                                                onClick={() => handleSpeak(cleanCommentary)}
                                                style={{
                                                    background: 'transparent',
                                                    border: 'none',
                                                    cursor: 'pointer',
                                                    fontSize: '1.2rem',
                                                    opacity: '0.5',
                                                    padding: '0',
                                                    transition: 'opacity 0.2s ease'
                                                }}
                                                title="Listen to Emma"
                                                onMouseEnter={(e) => e.target.style.opacity = '1'}
                                                onMouseLeave={(e) => e.target.style.opacity = '0.5'}
                                            >
                                                {speechState === 'playing' ? '⏸️' : '🔊'}
                                            </button>
                                        </div>
                                        <div style={{ marginTop: '0.5rem', lineHeight: '1.5' }}>
                                            <EmmaMarkdown>{cleanCommentary}</EmmaMarkdown>
                                        </div>
                                        {showQuickReplies && (
                                            <div className="emma-quick-reply-row" role="group" aria-label="Quick reply options">
                                                {quickReplyOptions.map((opt) => (
                                                    <button
                                                        key={opt}
                                                        type="button"
                                                        className="emma-quick-reply-btn"
                                                        disabled={isLoading}
                                                        onClick={() =>
                                                            processChatTurn(
                                                                opt,
                                                                dietaryPrefs,
                                                                chatHistory,
                                                                currentSessionId
                                                            )
                                                        }
                                                    >
                                                        {opt}
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}
                                
                                {cleanRecipeText && (() => {
                                const msgMode = msg.engineMode || (msg.isPublishedMasterpiece ? 'full' : engineMode);
                                return (
                                <RecipeResult 
                                    recipeMarkdown={cleanRecipeText} 
                                    imageUrl={msgMode === 'full' ? recipeImage : null} 
                                    isDraft={msgMode === 'draft'} 
                                    isChat={msgMode === 'chat'}
                                    dietaryPrefs={dietaryPrefs}
                                    isGeneratingImage={msgMode === 'full' ? isGeneratingImage : false}
                                    imageGenFailed={msgMode === 'full' ? imageGenFailed : false}
                                    onRetryImage={msgMode === 'full' ? handleRetryMasterpieceImage : null}
                                    imageStyleOptions={imageStyleOptions}
                                    onUpdateImageStyleOptions={setImageStyleOptions}
                                    onEditRecipe={handleFocusFollowUpInput}
                                    initialSavedRecipeId={msg.savedRecipeId || null}
                                    initialIsPublished={Boolean(msg.isPublishedMasterpiece)}
                                    onRecipeSaved={(recipeId, isPublic) => {
                                        setChatHistory((prev) => {
                                            const next = prev.map((item, idx) =>
                                                idx === index
                                                    ? { ...item, savedRecipeId: recipeId, isPublishedMasterpiece: Boolean(isPublic) }
                                                    : item
                                            );
                                            if (currentSessionId) {
                                                saveChatSession(user?.id, {
                                                    id: currentSessionId,
                                                    engineMode,
                                                    dietaryPrefs,
                                                    chatHistory: next,
                                                }).then(({ chats }) => {
                                                    if (Array.isArray(chats)) setRecentChats(chats);
                                                }).catch(() => {});
                                            }
                                            return next;
                                        });
                                    }}
                                />
                                );
                                })()}
                                {mergedIdeas.length > 0 && (
                                    <RecipeIdeaActions
                                        ideas={mergedIdeas}
                                        onSelectIdea={handleLaunchIdeaInForge}
                                    />
                                )}
                            </React.Fragment>
                        );
                    }
                })}
                {(isLoading || isGeneratingImage) && (
                    <div
                        className={`emma-typing-bubble ${engineMode === 'full' || isGeneratingImage ? 'is-masterpiece' : ''}`}
                        role="status"
                        aria-live="polite"
                    >
                        <span>
                            {isGeneratingImage
                                ? '🎨 Emma is painting your Masterpiece photo'
                                : engineMode === 'full'
                                  ? '✨ Emma is crafting your Masterpiece'
                                  : engineMode === 'draft'
                                    ? '📝 Emma is drafting your recipe'
                                    : '👩‍🍳 Emma is thinking'}
                        </span>
                        <span className="emma-typing-dots" aria-hidden="true">
                            <span />
                            <span />
                            <span />
                        </span>
                    </div>
                )}
            </div>

            {showInlineLiveChat && engineMode !== 'live' && (
                <section ref={inlineLivePanelRef} className="inline-live-chat-panel" aria-label="Live Audio Chat with Emma">
                    <div className="inline-live-chat-header">
                        <div>
                            <strong>🎙️ Live Audio Session Active</strong>
                            <span>Talk with Emma out loud — everything spoken is transcribed into this conversation and saved to Recent Chats.</span>
                        </div>
                        <button
                            type="button"
                            className="close-inline-live-btn"
                            onClick={() => {
                                setShowInlineLiveChat(false);
                            }}
                        >
                            Close Panel
                        </button>
                    </div>
                    <LiveChat
                        compact={true}
                        chatContext={buildChatContextForLive()}
                        publishedRecipesContext={publishedCatalogVocal}
                        onTranscriptTurn={handleLiveTranscriptTurn}
                        autoStart={true}
                    />
                </section>
            )}

            {/* Follow-up Form with Unified Composer */}
            {chatHistory.length > 0 && (
                <form onSubmit={handleFollowUpSubmit} className="follow-up-form-wrapper">
                    <div className="follow-up-form follow-up-form--sleek forge-unified-composer">
                        <div className="forge-inline-mode-bar" role="tablist" aria-label="Flavor Forge Mode">
                            <div className="forge-inline-mode-pills">
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={engineMode === 'chat'}
                                    className={`forge-inline-mode-pill ${engineMode === 'chat' ? 'active' : ''}`}
                                    onClick={() => handleModeChange('chat')}
                                    disabled={isLoading}
                                >
                                    💬 Chat
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={engineMode === 'draft'}
                                    className={`forge-inline-mode-pill ${engineMode === 'draft' ? 'active' : ''}`}
                                    onClick={() => handleModeChange('draft')}
                                    disabled={isLoading}
                                >
                                    📝 Draft
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={engineMode === 'full'}
                                    className={`forge-inline-mode-pill masterpiece ${engineMode === 'full' ? 'active' : ''}`}
                                    onClick={() => handleModeChange('full')}
                                    disabled={isLoading}
                                >
                                    ✨ Masterpiece
                                    <span className="forge-mode-cost-tag">1 Token</span>
                                </button>
                            </div>
                        </div>
                        <div className="follow-up-input-wrap">
                            <textarea
                                ref={followUpInputRef}
                                rows={2}
                                value={followUpText}
                                onChange={(e) => setFollowUpText(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.shiftKey) {
                                        e.preventDefault();
                                        if (canSubmitFollowUp && !isLoading && !isParsingFollowUpFile) {
                                            handleFollowUpSubmit(e);
                                        }
                                    }
                                }}
                                placeholder={
                                    engineMode === 'chat'
                                        ? "E.g., Let's natter about plant protein, or adapt an attached recipe..."
                                        : "Chat with Emma or ask her to tweak/iterate on this recipe..."
                                }
                                disabled={isLoading}
                                className="follow-up-input"
                            />
                        </div>
                        {(followUpUploadedDoc || followUpFileError) && (
                            <div className="mobile-attached-bar">
                                {followUpUploadedDoc && (
                                    <>
                                        <span className="reference-summary-pill">
                                            📄 {followUpUploadedDoc.fileName} ({formatFileSize(followUpUploadedDoc.fileSize)})
                                        </span>
                                        <button
                                            type="button"
                                            className="mobile-attached-remove-btn"
                                            onClick={() => {
                                                setFollowUpUploadedDoc(null);
                                                setFollowUpFileError(null);
                                            }}
                                            disabled={isLoading}
                                            aria-label="Remove attached file"
                                        >
                                            ✕
                                        </button>
                                    </>
                                )}
                                {followUpFileError && (
                                    <div className="reference-error-msg" role="alert">
                                        {followUpFileError}
                                    </div>
                                )}
                            </div>
                        )}
                        <div className="forge-composer-action-row forge-composer-action-row--three-zone">
                            <div className="forge-composer-left-tools">
                                <button
                                    type="button"
                                    className={`forge-row-live-btn ${showInlineLiveChat ? 'active' : ''}`}
                                    onClick={handleToggleInlineLiveChat}
                                    disabled={isLoading}
                                    title={showInlineLiveChat ? 'Close Live Audio panel' : 'Talk with Emma Live (0.10 Tokens/min)'}
                                >
                                    {showInlineLiveChat ? '🛑 Close Live' : '🎙️ Live'}
                                </button>
                            </div>
                            <div className="forge-composer-center-tools" />
                            <div className="forge-composer-right-send">
                                <label
                                    className={`forge-row-tool-btn ${hasFollowUpRef ? 'has-ref' : ''} ${(isLoading || isParsingFollowUpFile) ? 'disabled' : ''}`}
                                    title="Attach a file or image for Emma"
                                    aria-label="Attach a file or image for Emma"
                                >
                                    <span aria-hidden="true">{isParsingFollowUpFile ? '⏳' : '📎'}</span>
                                    {hasFollowUpRef && <span className="mobile-attach-dot" aria-hidden="true" />}
                                    <input
                                        type="file"
                                        accept={ACCEPTED_REFERENCE_EXTENSIONS}
                                        onChange={handleFollowUpFileChange}
                                        disabled={isLoading || isParsingFollowUpFile}
                                        hidden
                                    />
                                </label>
                                <VoiceDictationButton
                                    value={followUpText}
                                    onChange={setFollowUpText}
                                    disabled={isLoading}
                                />
                                <button 
                                    type="submit" 
                                    className="forge-sleek-send-btn"
                                    disabled={isLoading || isParsingFollowUpFile || !canSubmitFollowUp}
                                    aria-label={isLoading ? 'Thinking...' : 'Send to Emma'}
                                    title={isLoading ? 'Thinking...' : 'Send to Emma'}
                                >
                                    {isLoading ? (
                                        <span style={{ fontSize: '0.85rem', lineHeight: 1 }} aria-hidden="true">⏳</span>
                                    ) : (
                                        <svg
                                            width="17"
                                            height="17"
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            stroke="currentColor"
                                            strokeWidth="2.2"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            aria-hidden="true"
                                        >
                                            <line x1="22" y1="2" x2="11" y2="13" />
                                            <polygon points="22 2 15 22 11 13 2 9 22 2" />
                                        </svg>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>

                    {showFollowUpRef && (
                        <div className="follow-up-ref-drawer">
                            <div className="reference-upload-row">
                                <label className={`reference-upload-btn ${(isLoading || isParsingFollowUpFile) ? 'disabled' : ''}`}>
                                    <span>
                                        {isParsingFollowUpFile
                                            ? '⏳ Reading Document...'
                                            : '📄 Upload Document (.txt, .md, .docx, .pdf, .csv, .json, or image)'}
                                    </span>
                                    <input
                                        type="file"
                                        accept={ACCEPTED_REFERENCE_EXTENSIONS}
                                        onChange={handleFollowUpFileChange}
                                        disabled={isLoading || isParsingFollowUpFile}
                                        hidden
                                    />
                                </label>

                                {followUpUploadedDoc && (
                                    <div className="reference-file-chip">
                                        <span className="reference-chip-name">
                                            📄 {followUpUploadedDoc.fileName} ({formatFileSize(followUpUploadedDoc.fileSize)})
                                        </span>
                                        <button
                                            type="button"
                                            className="reference-remove-btn"
                                            onClick={() => {
                                                setFollowUpUploadedDoc(null);
                                                setFollowUpFileError(null);
                                            }}
                                            disabled={isLoading}
                                            aria-label="Remove follow-up document"
                                        >
                                            ✕
                                        </button>
                                    </div>
                                )}
                            </div>

                            {followUpFileError && (
                                <div className="reference-error-msg" role="alert">
                                    {followUpFileError}
                                </div>
                            )}

                            <div className="reference-paste-group">
                                <div className="reference-paste-header">
                                    <label htmlFor="followup-reference-paste">
                                        📋 Or paste a recipe / reference text for this turn
                                    </label>
                                    {followUpPastedRef && (
                                        <button
                                            type="button"
                                            className="reference-clear-paste-btn"
                                            onClick={() => setFollowUpPastedRef('')}
                                            disabled={isLoading}
                                        >
                                            Clear Text
                                        </button>
                                    )}
                                </div>
                                <textarea
                                    ref={followUpRefPasteRef}
                                    id="followup-reference-paste"
                                    className="reference-paste-textarea"
                                    rows="3"
                                    value={followUpPastedRef}
                                    onChange={(e) => setFollowUpPastedRef(e.target.value)}
                                    placeholder="Paste a recipe or notes here and ask Emma to adapt or analyze it..."
                                    disabled={isLoading}
                                />
                            </div>
                        </div>
                    )}
                </form>
            )}
        </div>
    );
};

export default EmmasRecipeEngine;