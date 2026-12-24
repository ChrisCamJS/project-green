import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../services/api';
import { sendChatMessage } from '../services/geminiApi';
import { useAuth } from '../context/AuthContext';
import { useEmmaVoice } from '../hooks/useEmmaVoice';
import { useEmmaSuggestionsVisibility } from '../hooks/useEmmaSuggestionsVisibility';
import { loadRecentChats, saveChatSession } from '../utils/chatStorage';
import SEOHead from '../components/SEOHead';
import EmmaMarkdown from '../components/EmmaMarkdown';
import RecipeIdeaActions from '../components/RecipeIdeaActions';
import VoiceDictationButton from '../components/VoiceDictationButton';
import { showAlert, showConfirm } from '../utils/alertModal';
import UsdaFoodExplorerModal from '../components/UsdaFoodExplorerModal';
import { tryAnswerNutritionFromUsda } from '../utils/emmaUsdaQa';
import { extractRecipeIdeas } from '../utils/recipeIdeas';
import FitnessTrackerPanel from '../components/FitnessTrackerPanel';
import LiveChat from '../components/LiveChat';
import ThemedSelect from '../components/ThemedSelect';
import ThemedDateInput from '../components/ThemedDateInput';
import MealPlanAddonsBuilder, {
  UsdaFoodSearchPicker,
  computeUsdaPortionSnapshot,
  pickBestUsdaFoodMatch,
} from '../components/MealPlanAddonsBuilder';
import {
  MEAL_SLOTS,
  getMealSlotMeta,
  formatDateYMD,
  parseDateYMD,
  addDaysYMD,
  resolveRecipeImageUrl,
  getUsdaFoodEmoji,
} from '../utils/mealPlanUtils';
import { getRecipeDietaryFlags } from '../utils/dietaryUtils';
import {
  COMMON_NUTRIENT_TARGETS,
  MEAL_PLANNER_LIVE_TOOLS,
  aggregateDailyNutrients,
  computeEntryTotalNutrients,
  buildMealPlannerEmmaSystemPrompt,
  extractMealPlanActions,
  fetchPublishedRecipesCatalog,
} from '../utils/emmaRecipeContext';
import './MealPlanner.css';

const shiftYearMonth = (ymStr, deltaMonths) => {
  const [y, m] = String(ymStr || '').split('-').map((n) => parseInt(n, 10));
  if (!y || !m) {
    const now = new Date();
    now.setMonth(now.getMonth() + deltaMonths);
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }
  const dt = new Date(y, m - 1 + deltaMonths, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
};

const getWeekStartEnd = (anchorYmd) => {
  const anchor = parseDateYMD(anchorYmd);
  const startDt = new Date(anchor);
  startDt.setDate(anchor.getDate() - anchor.getDay());
  const start = formatDateYMD(startDt);
  const end = addDaysYMD(start, 6);
  return { start, end };
};

const getMonthStartEnd = (anchorYmd) => {
  const anchor = parseDateYMD(anchorYmd);
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  return { start: formatDateYMD(first), end: formatDateYMD(last) };
};

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const getVisibleRange = (viewMode, anchorDateYmd) => {
  const anchor = parseDateYMD(anchorDateYmd);

  if (viewMode === 'day') {
    return {
      start: anchorDateYmd,
      end: anchorDateYmd,
      days: [anchorDateYmd],
      label: anchor.toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      }),
    };
  }

  if (viewMode === 'week') {
    const startDt = new Date(anchor);
    startDt.setDate(anchor.getDate() - anchor.getDay());
    const days = [];
    for (let i = 0; i < 7; i += 1) {
      const d = new Date(startDt);
      d.setDate(startDt.getDate() + i);
      days.push(formatDateYMD(d));
    }
    const endDt = parseDateYMD(days[6]);
    const label = `${startDt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${endDt.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })}`;
    return { start: days[0], end: days[6], days, label };
  }

  // Month view: Sunday of first week through Saturday of last week
  const firstOfMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const lastOfMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);

  const gridStart = new Date(firstOfMonth);
  gridStart.setDate(firstOfMonth.getDate() - firstOfMonth.getDay());

  const gridEnd = new Date(lastOfMonth);
  gridEnd.setDate(lastOfMonth.getDate() + (6 - lastOfMonth.getDay()));

  const days = [];
  const cursor = new Date(gridStart);
  while (cursor <= gridEnd) {
    days.push(formatDateYMD(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }

  return {
    start: days[0],
    end: days[days.length - 1],
    days,
    label: firstOfMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
    activeMonth: anchor.getMonth(),
  };
};

const getCalendarSeason = (ymd = '') => {
  const match = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return 'fall';
  const month = Number(match[2]);
  const day = Number(match[3]);
  const mmdd = month * 100 + day;
  if (mmdd >= 320 && mmdd <= 620) return 'spring';
  if (mmdd >= 621 && mmdd <= 921) return 'summer';
  if (mmdd >= 922 && mmdd <= 1220) return 'fall';
  return 'winter';
};

const QUICK_CONCIERGE_PROMPTS = [
  'Suggest 4 delicious recipes from the Vault with links',
  'Fill in Gluten-Free dinners for this week',
  'Plan a high-protein full day of meals for today',
  'Which vitamins or minerals am I low on today?',
];

const MEAL_PLAN_CHAT_COST = 0.1;

export default function MealPlanner() {
  const todayYmd = formatDateYMD(new Date());
  const [searchParams, setSearchParams] = useSearchParams();
  const initialDateParam = searchParams.get('date');
  const initialViewParam = searchParams.get('view');
  const { user, spendToken, confirmTokenUsage, promptPurchaseTokens } = useAuth();
  const { speechState, handleSpeak } = useEmmaVoice();
  const currentUserName = user?.username || 'Love';
  const mealChatConfirmedRef = useRef(false);
  const [mealChatTokensSpent, setMealChatTokensSpent] = useState(0);

  const [viewMode, setViewMode] = useState(
    ['month', 'week', 'day'].includes(initialViewParam) ? initialViewParam : 'month'
  ); // 'month' | 'week' | 'day'
  const [anchorDate, setAnchorDate] = useState(
    initialDateParam && /^\d{4}-\d{2}-\d{2}$/.test(initialDateParam) ? initialDateParam : todayYmd
  );
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [calendarToast, setCalendarToast] = useState(null);

  const navigateToCalendarView = useCallback(
    (nextView, nextDate = anchorDate) => {
      const validView = ['month', 'week', 'day'].includes(nextView) ? nextView : 'month';
      const validDate = nextDate && /^\d{4}-\d{2}-\d{2}$/.test(nextDate) ? nextDate : anchorDate;
      setViewMode(validView);
      setAnchorDate(validDate);
      if (validView === 'month') {
        setSearchParams({}, { replace: false });
      } else {
        setSearchParams({ view: validView, date: validDate }, { replace: false });
      }
    },
    [anchorDate, setSearchParams]
  );

  useEffect(() => {
    const paramDate = searchParams.get('date');
    const paramView = searchParams.get('view');
    if (paramDate && /^\d{4}-\d{2}-\d{2}$/.test(paramDate)) {
      setAnchorDate(paramDate);
    }
    if (paramView && ['month', 'week', 'day'].includes(paramView)) {
      setViewMode(paramView);
    } else if (!paramView) {
      setViewMode('month');
    }
  }, [searchParams]);

  const showToastBanner = useCallback((msg, type = 'success') => {
    setCalendarToast({ msg, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!calendarToast) return undefined;
    const t = setTimeout(() => setCalendarToast(null), 5000);
    return () => clearTimeout(t);
  }, [calendarToast]);

  // Drag & drop state
  const [dragMode, setDragMode] = useState('move'); // 'move' | 'copy'
  const [dragPayload, setDragPayload] = useState(null);
  const [dropTargetKey, setDropTargetKey] = useState(null);
  const navigate = useNavigate();
  const [usdaExplorerOpen, setUsdaExplorerOpen] = useState(false);

  const handleOpenUsdaExplorer = () => {
    setUsdaExplorerOpen(true);
  };

  // Per-recipe detailed nutrition cache (hydrates micros/fiber even before backend upgrade)
  const [recipeDetailsMap, setRecipeDetailsMap] = useState({});
  const requestedRecipeDetailsRef = useRef(new Set());
  const [showAllDailyMicros, setShowAllDailyMicros] = useState(false);

  // Add Recipe / USDA Condiment Picker modal state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerEntryMode, setPickerEntryMode] = useState('recipe'); // 'recipe' | 'usda'
  const [pickerDate, setPickerDate] = useState(todayYmd);
  const [pickerSlot, setPickerSlot] = useState('dinner');
  const [pickerServings, setPickerServings] = useState(1);
  const [pickerNotes, setPickerNotes] = useState('');
  const [pickerFilter, setPickerFilter] = useState('all'); // 'all' | 'drafts' | 'favorites' | 'published'
  const [pickerSearch, setPickerSearch] = useState('');
  const [plannableRecipes, setPlannableRecipes] = useState([]);
  const [recipesLoading, setRecipesLoading] = useState(false);
  const [selectedRecipe, setSelectedRecipe] = useState(null);
  const [pickerUsdaItem, setPickerUsdaItem] = useState(null);
  const [pickerAddons, setPickerAddons] = useState([]);
  const [pickerQueue, setPickerQueue] = useState([]);
  const [pickerSaving, setPickerSaving] = useState(false);
  const [pickerError, setPickerError] = useState(null);

  // Edit / Quick-view entry modal state
  const [editingEntry, setEditingEntry] = useState(null);
  const [editDate, setEditDate] = useState('');
  const [editSlot, setEditSlot] = useState('dinner');
  const [editServings, setEditServings] = useState(1);
  const [editNotes, setEditNotes] = useState('');
  const [editAddons, setEditAddons] = useState([]);
  const [editSaving, setEditSaving] = useState(false);
  const [editFocusAddons, setEditFocusAddons] = useState(false);
  const [usdaDetailMeal, setUsdaDetailMeal] = useState(null);
  const [nutrientSourceModal, setNutrientSourceModal] = useState(null);
  const [macroGridView, setMacroGridView] = useState(() => {
    try {
      return localStorage.getItem('vv_mp_macro_grid') !== '0';
    } catch {
      return true;
    }
  });
  const [microGridView, setMicroGridView] = useState(() => {
    try {
      return localStorage.getItem('vv_mp_micro_grid') !== '0';
    } catch {
      return true;
    }
  });

  // Copy / Repeat modal state
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copyMode, setCopyMode] = useState('month'); // 'month' | 'week' | 'day'
  const [copySourceStart, setCopySourceStart] = useState(todayYmd);
  const [copyTargetStart, setCopyTargetStart] = useState(todayYmd);
  const [copySourceMonth, setCopySourceMonth] = useState(todayYmd.slice(0, 7));
  const [copyTargetMonth, setCopyTargetMonth] = useState(shiftYearMonth(todayYmd.slice(0, 7), 1));
  const [copyRepeatCount, setCopyRepeatCount] = useState(1);
  const [copyOverwrite, setCopyOverwrite] = useState(false);
  const [copyBusy, setCopyBusy] = useState(false);
  const [copyError, setCopyError] = useState(null);

  // Share Meal Plan modal state
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareScope, setShareScope] = useState('week'); // 'day' | 'week' | 'month'
  const [shareDate, setShareDate] = useState(todayYmd);
  const [shareTitle, setShareTitle] = useState('');
  const [shareDesc, setShareDesc] = useState('');
  const [shareBusy, setShareBusy] = useState(false);
  const [shareError, setShareError] = useState(null);
  const [shareResult, setShareResult] = useState(null);
  const [shareCopied, setShareCopied] = useState(false);

  // Emma Meal Planning Concierge state (Text Chat + Live Audio Mode)
  const [conciergeOpen, setConciergeOpen] = useState(false);
  const [showSuggestions, toggleSuggestions] = useEmmaSuggestionsVisibility();
  const [conciergeMode, setConciergeMode] = useState('chat'); // 'chat' | 'live'
  const [emmaChatHistory, setEmmaChatHistory] = useState([]);
  const [mealChatSessionId, setMealChatSessionId] = useState(null);
  const activeMealSessionStorageKey = `veggieVault_activeMealPlannerSession_${user?.id || 'guest'}`;
  const hasRestoredMealSessionRef = useRef(false);
  const [emmaInput, setEmmaInput] = useState('');
  const emmaInputRef = useRef(null);

  useEffect(() => {
    const el = emmaInputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [emmaInput]);

  useEffect(() => {
    if (!user?.id) return;
    const requestedSessionId = searchParams.get('chatSession');
    if (hasRestoredMealSessionRef.current && !requestedSessionId) return;

    let active = true;
    loadRecentChats(user.id).then((chats) => {
      if (!active) return;
      const targetId =
        requestedSessionId ||
        (() => {
          try {
            return window.sessionStorage.getItem(activeMealSessionStorageKey);
          } catch {
            return null;
          }
        })();

      hasRestoredMealSessionRef.current = true;
      if (!targetId) return;

      const matched = (chats || []).find(
        (c) => String(c.id) === String(targetId) && (c.engineMode === 'meal_planner' || requestedSessionId)
      );
      if (matched) {
        setMealChatSessionId(matched.id);
        setEmmaChatHistory(Array.isArray(matched.chatHistory) ? matched.chatHistory : []);
        setConciergeOpen(true);
        setConciergeMode('chat');
        try {
          window.sessionStorage.setItem(activeMealSessionStorageKey, String(matched.id));
        } catch {
          // Ignore storage failures
        }
      } else if (!requestedSessionId) {
        try {
          window.sessionStorage.removeItem(activeMealSessionStorageKey);
        } catch {
          // Ignore storage failures
        }
      }
    });

    return () => {
      active = false;
    };
  }, [user?.id, activeMealSessionStorageKey, searchParams]);

  useEffect(() => {
    if (!mealChatSessionId) return;
    try {
      window.sessionStorage.setItem(activeMealSessionStorageKey, String(mealChatSessionId));
    } catch {
      // Ignore storage failures
    }
  }, [mealChatSessionId, activeMealSessionStorageKey]);
  const [emmaBusy, setEmmaBusy] = useState(false);
  const [emmaError, setEmmaError] = useState(null);
  const [livePreConfirmed, setLivePreConfirmed] = useState(false);
  const [liveActionLog, setLiveActionLog] = useState([]);
  const [fitnessActivities, setFitnessActivities] = useState([]);

  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const plannableRecipesRef = useRef(plannableRecipes);
  plannableRecipesRef.current = plannableRecipes;
  const chatScrollRef = useRef(null);

  const visibleRange = useMemo(
    () => getVisibleRange(viewMode, anchorDate),
    [viewMode, anchorDate]
  );

  const ensurePlannableRecipes = useCallback(async (force = false) => {
    if (!force && plannableRecipesRef.current.length > 0) {
      return plannableRecipesRef.current;
    }
    setRecipesLoading(true);
    try {
      const [plannableRes, publicCatalog] = await Promise.allSettled([
        api.getPlannableRecipes(),
        fetchPublishedRecipesCatalog(force),
      ]);

      const rawPlannable =
        plannableRes.status === 'fulfilled' && Array.isArray(plannableRes.value?.recipes)
          ? plannableRes.value.recipes
          : [];
      const rawPublic =
        publicCatalog.status === 'fulfilled' && Array.isArray(publicCatalog.value)
          ? publicCatalog.value
          : [];

      const publicById = new Map(rawPublic.map((r) => [Number(r.id), r]));

      let merged = [];
      if (rawPlannable.length > 0) {
        merged = rawPlannable.map((r) => {
          const pub = publicById.get(Number(r.id));
          const combined = {
            ...pub,
            ...r,
            ingredients:
              Array.isArray(r.ingredients) && r.ingredients.length > 0
                ? r.ingredients
                : pub?.ingredients || [],
          };
          const flags = getRecipeDietaryFlags(combined, { useGlutenHeuristicFallback: true });
          return {
            ...combined,
            isOilFree: flags.oilFree,
            isGlutenFree: flags.glutenFree,
            isSugarFree: flags.sugarFree,
            dietary: flags,
          };
        });
      } else {
        merged = rawPublic.map((pub) => ({
          ...pub,
          id: Number(pub.id),
          isPublic: true,
          isDraft: false,
          isOwn: false,
        }));
      }

      setPlannableRecipes(merged);
      return merged;
    } catch (err) {
      setPickerError(err.message || 'Could not load recipes.');
      return plannableRecipesRef.current;
    } finally {
      setRecipesLoading(false);
    }
  }, []);

  useEffect(() => {
    ensurePlannableRecipes();
  }, [ensurePlannableRecipes]);

  const loadMealPlans = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, fitRes] = await Promise.all([
        api.getMealPlans(visibleRange.start, visibleRange.end),
        api.getFitnessActivities(visibleRange.start, visibleRange.end).catch(() => ({ activities: [] })),
      ]);
      setEntries(Array.isArray(res?.entries) ? res.entries : []);
      setFitnessActivities(Array.isArray(fitRes?.activities) ? fitRes.activities : []);
    } catch (err) {
      setError(err.message || 'Could not load your meal plan.');
    } finally {
      setLoading(false);
    }
  }, [visibleRange.start, visibleRange.end]);

  useEffect(() => {
    loadMealPlans();
  }, [loadMealPlans]);

  // Hydrate missing micros/notes/fiber for planned recipes AND recipe addons via single-recipe endpoint
  useEffect(() => {
    const idSet = new Set();
    entries.forEach((e) => {
      if (
        e.recipeId &&
        (!Array.isArray(e.micros) || e.micros.length === 0) &&
        !recipeDetailsMap[e.recipeId] &&
        !requestedRecipeDetailsRef.current.has(e.recipeId)
      ) {
        idSet.add(Number(e.recipeId));
      }
      if (Array.isArray(e.addons)) {
        e.addons.forEach((ad) => {
          if (
            ad?.type === 'recipe' &&
            ad.recipeId &&
            (!Array.isArray(ad.micros) || ad.micros.length === 0) &&
            !recipeDetailsMap[ad.recipeId] &&
            !requestedRecipeDetailsRef.current.has(ad.recipeId)
          ) {
            idSet.add(Number(ad.recipeId));
          }
        });
      }
    });
    const missingIds = Array.from(idSet);

    if (missingIds.length === 0) return undefined;

    missingIds.forEach((id) => requestedRecipeDetailsRef.current.add(id));
    let cancelled = false;

    Promise.allSettled(missingIds.map((id) => api.getRecipesById(id))).then((results) => {
      if (cancelled) return;
      const additions = {};
      results.forEach((res, idx) => {
        if (res.status === 'fulfilled' && res.value && !res.value.error) {
          additions[missingIds[idx]] = res.value;
        }
      });
      if (Object.keys(additions).length > 0) {
        setRecipeDetailsMap((prev) => ({ ...prev, ...additions }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [entries, recipeDetailsMap]);

  useEffect(() => {
    const onMealPlanUpdated = () => {
      loadMealPlans();
    };
    window.addEventListener('veggie-vault:meal-plan-updated', onMealPlanUpdated);
    return () => window.removeEventListener('veggie-vault:meal-plan-updated', onMealPlanUpdated);
  }, [loadMealPlans]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [emmaChatHistory, emmaBusy]);

  const entriesByDate = useMemo(() => {
    const grouped = {};
    for (const entry of entries) {
      if (!grouped[entry.planDate]) {
        grouped[entry.planDate] = [];
      }
      grouped[entry.planDate].push(entry);
    }
    return grouped;
  }, [entries]);

  const handleNavigateRange = (direction) => {
    if (viewMode === 'day') {
      setAnchorDate((prev) => addDaysYMD(prev, direction));
      return;
    }
    if (viewMode === 'week') {
      setAnchorDate((prev) => addDaysYMD(prev, direction * 7));
      return;
    }
    // Month navigation
    const dt = parseDateYMD(anchorDate);
    const nextMonth = new Date(dt.getFullYear(), dt.getMonth() + direction, 1);
    setAnchorDate(formatDateYMD(nextMonth));
  };

  const openPickerModal = async (dateYmd = anchorDate, slotId = 'dinner', entryMode = 'recipe') => {
    setPickerEntryMode(entryMode === 'usda' ? 'usda' : 'recipe');
    setPickerDate(dateYmd || todayYmd);
    setPickerSlot(slotId || 'dinner');
    setPickerServings(1);
    setPickerNotes('');
    setSelectedRecipe(null);
    setPickerUsdaItem(null);
    setPickerAddons([]);
    setPickerQueue([]);
    setPickerError(null);
    setPickerOpen(true);

    await ensurePlannableRecipes(plannableRecipes.length === 0);
  };

  const buildCurrentPickerQueueItem = () => {
    if (pickerEntryMode === 'usda') {
      if (!pickerUsdaItem) return null;
      const kcal = Math.round(Number(pickerUsdaItem.calories) || 0);
      const portion = pickerUsdaItem.amount
        ? `${pickerUsdaItem.amount} ${pickerUsdaItem.unit || 'serving'}`
        : `${pickerUsdaItem.grams || 100}g`;
      return {
        id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        entry_type: 'usda',
        title: pickerUsdaItem.title || 'USDA Food',
        metaLabel: `${portion}${kcal > 0 ? ` · ${kcal} kcal` : ''}`,
        payload: {
          entry_type: 'usda',
          custom_item: pickerUsdaItem,
          servings: 1,
          notes: pickerNotes.trim(),
          addons: [],
        },
      };
    }

    if (!selectedRecipe) return null;
    const srv = Number(pickerServings) || 1;
    const kcal = Math.round((Number(selectedRecipe.calories) || 0) * srv);
    return {
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      entry_type: 'recipe',
      title: selectedRecipe.title || 'Vault Recipe',
      metaLabel: `${srv} serv${srv === 1 ? '' : 's'}${kcal > 0 ? ` · ${kcal} kcal` : ''}`,
      payload: {
        entry_type: 'recipe',
        recipe_id: selectedRecipe.id,
        servings: srv,
        notes: pickerNotes.trim(),
        addons: [],
      },
    };
  };

  const handleQueuePickerItem = () => {
    const item = buildCurrentPickerQueueItem();
    if (!item) {
      setPickerError(
        pickerEntryMode === 'usda'
          ? 'Search and select a USDA food, ingredient, or condiment first.'
          : 'Select a recipe first, love.'
      );
      return;
    }
    setPickerQueue((prev) => [...prev, item]);
    setSelectedRecipe(null);
    setPickerUsdaItem(null);
    setPickerServings(1);
    setPickerNotes('');
    setPickerError(null);
  };

  const handleRemoveQueuedItem = (id) => {
    setPickerQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const handleAddFromPicker = async (e) => {
    e.preventDefault();
    const currentItem = buildCurrentPickerQueueItem();
    const itemsToSave = currentItem ? [...pickerQueue, currentItem] : [...pickerQueue];

    if (itemsToSave.length === 0) {
      setPickerError(
        pickerEntryMode === 'usda'
          ? 'Search and select a USDA food, ingredient, or condiment first.'
          : 'Select a recipe first, love.'
      );
      return;
    }

    setPickerSaving(true);
    setPickerError(null);
    try {
      let savedCount = 0;
      for (const item of itemsToSave) {
        const res = await api.addMealPlanEntry({
          ...item.payload,
          plan_date: pickerDate,
          meal_slot: pickerSlot,
        });
        if (!res?.success) {
          throw new Error(res?.message || `Unable to schedule "${item.title}".`);
        }
        savedCount += 1;
      }

      setPickerOpen(false);
      setPickerQueue([]);
      await loadMealPlans();
      showToastBanner(
        savedCount > 1
          ? `Added ${savedCount} items to your meal plan!`
          : 'Added to your meal plan!'
      );
    } catch (err) {
      setPickerError(err.message || 'Unable to save meal plan entry.');
    } finally {
      setPickerSaving(false);
    }
  };

  const openEditModal = (entry, focusAddonsSection = false) => {
    setEditingEntry(entry);
    setEditDate(entry.planDate);
    setEditSlot(entry.mealSlot || 'dinner');
    setEditServings(entry.servings || 1);
    setEditNotes(entry.notes || '');
    setEditAddons(Array.isArray(entry.addons) ? entry.addons : []);
    setEditFocusAddons(Boolean(focusAddonsSection));
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingEntry) return;
    setEditSaving(true);
    try {
      const res = await api.updateMealPlanEntry({
        id: editingEntry.id,
        plan_date: editDate,
        meal_slot: editSlot,
        servings: editingEntry.entryType === 'usda' ? 1 : Number(editServings) || 1,
        notes: editNotes.trim(),
        addons: editAddons,
      });
      if (res?.success) {
        setEditingEntry(null);
        await loadMealPlans();
        showToastBanner('Updated planned meal & nutrition totals!');
      }
    } catch (err) {
      showAlert(err.message || 'Could not update meal plan.');
    } finally {
      setEditSaving(false);
    }
  };

  // Drag & Drop handlers (Meals + Entire Days)
  const handleDragStartMeal = (e, mealEntry) => {
    const payload = { kind: 'meal', entry: mealEntry };
    setDragPayload(payload);
    try {
      e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'meal', entryId: mealEntry.id }));
      e.dataTransfer.effectAllowed = dragMode === 'copy' || e.altKey ? 'copy' : 'move';
    } catch {
      // Ignore synthetic events
    }
  };

  const handleDragStartDay = (e, sourceDate) => {
    const payload = { kind: 'day', sourceDate };
    setDragPayload(payload);
    try {
      e.dataTransfer.setData('text/plain', JSON.stringify(payload));
      e.dataTransfer.effectAllowed = dragMode === 'copy' || e.altKey ? 'copy' : 'move';
    } catch {
      // Ignore
    }
  };

  const handleCalendarDrop = async (e, targetDate, targetSlot = null) => {
    e.preventDefault();
    setDropTargetKey(null);
    if (!dragPayload || !targetDate) return;

    const activeDrag = dragPayload;
    setDragPayload(null);

    if (activeDrag.kind === 'day') {
      const sourceDate = activeDrag.sourceDate;
      if (!sourceDate || sourceDate === targetDate) return;
      const duplicate = dragMode === 'copy' || e.altKey || e.ctrlKey;
      try {
        if (duplicate) {
          const res = await api.copyMealPlanRange({
            mode: 'day',
            source_start: sourceDate,
            target_start: targetDate,
            overwrite: false,
          });
          if (res?.success) {
            await loadMealPlans();
            showToastBanner(`Copied ${res.copiedCount} meal(s) from ${sourceDate} to ${targetDate}!`);
          }
        } else {
          const sourceMeals = entriesByDate[sourceDate] || [];
          if (sourceMeals.length === 0) return;
          await Promise.all(
            sourceMeals.map((meal) =>
              api.updateMealPlanEntry({
                id: meal.id,
                plan_date: targetDate,
                meal_slot: meal.mealSlot || 'dinner',
              })
            )
          );
          await loadMealPlans();
          showToastBanner(`Moved ${sourceMeals.length} meal(s) from ${sourceDate} to ${targetDate}!`);
        }
      } catch (err) {
        showToastBanner(err.message || (duplicate ? 'Could not copy day.' : 'Could not move day.'), 'error');
      }
      return;
    }

    if (activeDrag.kind === 'meal' && activeDrag.entry) {
      const meal = activeDrag.entry;
      const nextSlot = targetSlot || meal.mealSlot || 'dinner';
      const duplicate = dragMode === 'copy' || e.altKey || e.ctrlKey;

      if (!duplicate && meal.planDate === targetDate && meal.mealSlot === nextSlot) {
        return;
      }

      try {
        if (duplicate) {
          const payload =
            meal.entryType === 'usda'
              ? {
                  entry_type: 'usda',
                  custom_item: meal.customItem,
                  plan_date: targetDate,
                  meal_slot: nextSlot,
                  servings: 1,
                  notes: meal.notes || '',
                  addons: meal.addons || [],
                }
              : {
                  entry_type: 'recipe',
                  recipe_id: meal.recipeId,
                  plan_date: targetDate,
                  meal_slot: nextSlot,
                  servings: Number(meal.servings) || 1,
                  notes: meal.notes || '',
                  addons: meal.addons || [],
                };
          const res = await api.addMealPlanEntry(payload);
          if (res?.success) {
            await loadMealPlans();
            showToastBanner(`Copied "${meal.title}" to ${targetDate} (${getMealSlotMeta(nextSlot).label}).`);
          }
        } else {
          const res = await api.updateMealPlanEntry({
            id: meal.id,
            plan_date: targetDate,
            meal_slot: nextSlot,
          });
          if (res?.success) {
            await loadMealPlans();
            showToastBanner(`Moved "${meal.title}" to ${targetDate} (${getMealSlotMeta(nextSlot).label}).`);
          }
        }
      } catch (err) {
        showToastBanner(err.message || 'Drag-and-drop update failed.', 'error');
      }
    }
  };

  // Copy / Repeat Modal handlers
  const openCopyModal = (initialMode = null, customSourceDate = null) => {
    const modeToUse = ['day', 'week', 'month'].includes(initialMode)
      ? initialMode
      : ['day', 'week', 'month'].includes(viewMode)
        ? viewMode
        : 'month';
    const baseDate = customSourceDate || anchorDate;
    const anchorMonth = baseDate.slice(0, 7);
    const weekInfo = getWeekStartEnd(baseDate);

    setCopyMode(modeToUse);
    setCopySourceMonth(anchorMonth);
    setCopyTargetMonth(shiftYearMonth(anchorMonth, 1));
    setCopySourceStart(modeToUse === 'week' ? weekInfo.start : baseDate);
    setCopyTargetStart(
      modeToUse === 'week' ? addDaysYMD(weekInfo.start, 7) : addDaysYMD(baseDate, 1)
    );
    setCopyRepeatCount(1);
    setCopyOverwrite(false);
    setCopyError(null);
    setCopyModalOpen(true);
  };

  const executeCopyRange = async (payload) => {
    setCopyBusy(true);
    setCopyError(null);
    try {
      const res = await api.copyMealPlanRange(payload);
      if (res?.success) {
        setCopyModalOpen(false);
        if (payload.mode === 'month' && payload.target_start) {
          const tMonthFirst = payload.target_start.length === 7 ? `${payload.target_start}-01` : payload.target_start;
          setAnchorDate(tMonthFirst);
          setViewMode('month');
        } else if (payload.target_start && /^\d{4}-\d{2}-\d{2}$/.test(payload.target_start)) {
          setAnchorDate(payload.target_start);
        }
        await loadMealPlans();
        showToastBanner(res.message || `Copied ${res.copiedCount} meal(s)!`);
      } else {
        setCopyError(res?.message || 'Unable to copy meals.');
      }
    } catch (err) {
      setCopyError(err.message || 'Could not copy meal plan.');
    } finally {
      setCopyBusy(false);
    }
  };

  const handleCopySubmit = async (e) => {
    e.preventDefault();
    if (copyMode === 'month') {
      await executeCopyRange({
        mode: 'month',
        source_start: copySourceMonth,
        target_start: copyTargetMonth,
        repeat_count: Number(copyRepeatCount) || 1,
        overwrite: copyOverwrite,
      });
    } else if (copyMode === 'week') {
      await executeCopyRange({
        mode: 'week',
        source_start: copySourceStart,
        source_end: addDaysYMD(copySourceStart, 6),
        target_start: copyTargetStart,
        repeat_count: Number(copyRepeatCount) || 1,
        overwrite: copyOverwrite,
      });
    } else {
      await executeCopyRange({
        mode: 'day',
        source_start: copySourceStart,
        target_start: copyTargetStart,
        repeat_count: Number(copyRepeatCount) || 1,
        overwrite: copyOverwrite,
      });
    }
  };

  // Share Meal Plan Modal handlers
  const getShareRangeBounds = useCallback(
    (scope, dateOverride = shareDate) => {
      const targetDate = dateOverride || anchorDate;
      if (scope === 'day') {
        return { start: targetDate, end: targetDate };
      }
      if (scope === 'month') {
        return getMonthStartEnd(targetDate);
      }
      return getWeekStartEnd(targetDate);
    },
    [anchorDate, shareDate]
  );

  const buildDefaultShareTitle = (scope, rangeStart) => {
    if (scope === 'day') {
      return `${currentUserName}'s WFPB Day Plan (${rangeStart})`;
    }
    if (scope === 'month') {
      return `${currentUserName}'s ${parseDateYMD(rangeStart).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })} Plan`;
    }
    return `${currentUserName}'s Weekly Meal Plan`;
  };

  const openShareModal = (scopeOverride = null) => {
    const scopeToUse = ['day', 'week', 'month'].includes(scopeOverride)
      ? scopeOverride
      : ['day', 'week', 'month'].includes(viewMode)
        ? viewMode
        : 'week';
    const initialDate = anchorDate || todayYmd;
    const range = getShareRangeBounds(scopeToUse, initialDate);
    setShareDate(initialDate);
    setShareScope(scopeToUse);
    setShareTitle(buildDefaultShareTitle(scopeToUse, range.start));
    setShareDesc('');
    setShareResult(null);
    setShareError(null);
    setShareCopied(false);
    setShareModalOpen(true);
  };

  const handleShareScopeChange = (nextScope) => {
    setShareScope(nextScope);
    const range = getShareRangeBounds(nextScope, shareDate);
    setShareResult(null);
    setShareError(null);
    setShareTitle(buildDefaultShareTitle(nextScope, range.start));
  };

  const handleShareDateChange = (nextDate) => {
    if (!nextDate) return;
    setShareDate(nextDate);
    const range = getShareRangeBounds(shareScope, nextDate);
    setShareResult(null);
    setShareError(null);
    setShareTitle(buildDefaultShareTitle(shareScope, range.start));
  };

  const handleCreateShare = async (e) => {
    e.preventDefault();
    const range = getShareRangeBounds(shareScope);
    setShareBusy(true);
    setShareError(null);
    try {
      const res = await api.createSharedMealPlan({
        scope: shareScope,
        start_date: range.start,
        end_date: range.end,
        title: shareTitle.trim(),
        description: shareDesc.trim(),
      });
      if (res?.success && res.shareToken) {
        const shareUrl = `${window.location.origin}/meal-planner/shared/${res.shareToken}`;
        setShareResult({ ...res, shareUrl });
      } else {
        setShareError(res?.message || 'Unable to generate share link.');
      }
    } catch (err) {
      setShareError(err.message || 'Could not share meal plan.');
    } finally {
      setShareBusy(false);
    }
  };

  const handleCopyShareUrl = async () => {
    if (!shareResult?.shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareResult.shareUrl);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2500);
    } catch {
      window.prompt('Copy this meal plan link:', shareResult.shareUrl);
    }
  };

  const handleDeleteEntry = async (entryId) => {
    try {
      const res = await api.deleteMealPlanEntry(entryId);
      if (res?.success) {
        setEntries((prev) => prev.filter((item) => item.id !== entryId));
        if (editingEntry?.id === entryId) {
          setEditingEntry(null);
        }
      }
    } catch (err) {
      showAlert(err.message || 'Failed to remove meal.');
    }
  };

  const filteredPickerRecipes = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return plannableRecipes.filter((r) => {
      if (pickerFilter === 'drafts' && !(r.isDraft && r.isOwn)) return false;
      if (pickerFilter === 'favorites' && !r.isFavorited) return false;
      if (pickerFilter === 'published' && !r.isPublic) return false;
      if (!q) return true;
      return (
        (r.title || '').toLowerCase().includes(q) ||
        (r.authorName || '').toLowerCase().includes(q)
      );
    });
  }, [plannableRecipes, pickerFilter, pickerSearch]);

  const draftCount = useMemo(
    () => plannableRecipes.filter((r) => r.isDraft && r.isOwn).length,
    [plannableRecipes]
  );

  const resolvedDetailsMap = useMemo(() => {
    const merged = {};
    plannableRecipes.forEach((r) => {
      if (r?.id) {
        merged[r.id] = r;
      }
    });
    Object.entries(recipeDetailsMap).forEach(([id, detail]) => {
      merged[id] = { ...(merged[id] || {}), ...detail };
    });
    return merged;
  }, [plannableRecipes, recipeDetailsMap]);

  // Day view & visible range nutrient intake stats
  const dayEntries = useMemo(
    () => entriesByDate[anchorDate] || [],
    [entriesByDate, anchorDate]
  );

  const dayNutritionTotals = useMemo(
    () => aggregateDailyNutrients(dayEntries, resolvedDetailsMap),
    [dayEntries, resolvedDetailsMap]
  );

  const activeNutrientTargets = useMemo(() => {
    const calTarget = Number(user?.calorie_target) > 0 ? Number(user.calorie_target) : 2000;
    const pTarget = Number(user?.protein_target_g) > 0 ? Number(user.protein_target_g) : 50;
    const cTarget = Number(user?.carbs_target_g) > 0 ? Number(user.carbs_target_g) : 275;
    const fTarget = Number(user?.fat_target_g) > 0 ? Number(user.fat_target_g) : 78;
    return {
      calories: { ...COMMON_NUTRIENT_TARGETS.calories, target: calTarget },
      protein: { ...COMMON_NUTRIENT_TARGETS.protein, target: pTarget },
      carbs: { ...COMMON_NUTRIENT_TARGETS.carbs, target: cTarget },
      fat: { ...COMMON_NUTRIENT_TARGETS.fat, target: fTarget },
      fiber: { ...COMMON_NUTRIENT_TARGETS.fiber, target: 28 },
    };
  }, [user?.calorie_target, user?.protein_target_g, user?.carbs_target_g, user?.fat_target_g]);

  const hasCustomWellnessTargets = Boolean(
    Number(user?.calorie_target) > 0 || Number(user?.protein_target_g) > 0
  );

  const nutrientsByDate = useMemo(() => {
    const map = {};
    for (const ymd of visibleRange.days) {
      const list = entriesByDate[ymd] || [];
      if (list.length > 0) {
        map[ymd] = aggregateDailyNutrients(list, resolvedDetailsMap);
      }
    }
    return map;
  }, [visibleRange.days, entriesByDate, resolvedDetailsMap]);

  // Execute meal plan calendar actions requested by Emma (Text Chat OR Live Audio)
  const executeMealPlanActions = useCallback(
    async (actions = []) => {
      if (!Array.isArray(actions) || actions.length === 0) {
        return { appliedCount: 0, summaries: [], errors: [] };
      }

      const catalog =
        plannableRecipesRef.current.length > 0
          ? plannableRecipesRef.current
          : await ensurePlannableRecipes();
      const recipeById = new Map(catalog.map((r) => [Number(r.id), r]));

      const normalizeSlot = (slot) => {
        const s = String(slot || 'dinner').toLowerCase().trim();
        return ['breakfast', 'lunch', 'dinner', 'snack'].includes(s) ? s : 'dinner';
      };

      const normalizeMealServings = (raw, fallback = 1) => {
        const num = Number(raw);
        if (!Number.isFinite(num) || num <= 0) return fallback;
        return Math.round(Math.max(0.25, Math.min(20, num)) * 4) / 4;
      };

      const isValidYmd = (val) => /^\d{4}-\d{2}-\d{2}$/.test(String(val || '').trim());

      const resolveRecipe = (act) => {
        const numericId = Number(act?.recipe_id);
        if (numericId > 0 && recipeById.has(numericId)) {
          return recipeById.get(numericId);
        }
        const rawTitle = String(act?.recipe_title || act?.title || '').trim().toLowerCase();
        if (rawTitle) {
          return catalog.find((r) => (r.title || '').toLowerCase() === rawTitle) || null;
        }
        return null;
      };

      const summaries = [];
      const errors = [];
      let appliedCount = 0;

      // Guardrail: cap single-turn batch to 40 actions so multi-year/runaway plans cannot flood the calendar
      const MAX_ACTIONS_PER_TURN = 40;
      const boundedActions = actions.slice(0, MAX_ACTIONS_PER_TURN);
      if (actions.length > MAX_ACTIONS_PER_TURN) {
        errors.push(`Capped at ${MAX_ACTIONS_PER_TURN} meal actions per turn (up to ~2 weeks at a time).`);
      }

      for (const act of boundedActions) {
        const actionType = String(act?.action || '').toLowerCase().trim();

        if (actionType === 'add_usda') {
          const foodQuery = String(act?.food_query || act?.query || act?.food_name || '').trim();
          const planDate = String(act?.plan_date || '').trim();
          const mealSlot = normalizeSlot(act?.meal_slot);
          const amount = Math.max(0.1, Number(act?.amount) || 1);
          const unit = String(act?.unit || 'serving').trim().slice(0, 40) || 'serving';
          const gramsOverride = Number(act?.grams) > 0 ? Number(act.grams) : null;
          const notes = String(act?.notes || '').trim().slice(0, 200);
          const category = String(act?.category || 'food').trim() || 'food';

          if (!foodQuery || !isValidYmd(planDate)) {
            errors.push(`Skipped invalid USDA food request (query=${foodQuery}, date=${planDate})`);
            continue;
          }

          try {
            const searchRes = await api.searchUsdaCondiments(foodQuery);
            const foods = Array.isArray(searchRes?.foods) ? searchRes.foods : [];
            const bestFood = pickBestUsdaFoodMatch(foods, foodQuery);

            if (!bestFood) {
              errors.push(`No USDA match found for "${foodQuery}"`);
              continue;
            }

            const customItem = computeUsdaPortionSnapshot(bestFood, amount, unit, category, gramsOverride);
            const res = await api.addMealPlanEntry({
              entry_type: 'usda',
              custom_item: customItem,
              plan_date: planDate,
              meal_slot: mealSlot,
              servings: 1,
              notes,
            });
            if (res?.success) {
              appliedCount += 1;
              summaries.push(
                `Added ${amount} ${unit} ${customItem.title} (${customItem.calories} kcal) to ${mealSlot} on ${planDate}`
              );
            }
          } catch (err) {
            errors.push(err?.message || `Failed to add USDA food "${foodQuery}"`);
          }
          continue;
        }

        if (actionType === 'add') {
          const matchedRecipe = resolveRecipe(act);
          const planDate = String(act?.plan_date || '').trim();
          const mealSlot = normalizeSlot(act?.meal_slot);
          const servings = normalizeMealServings(act?.servings, 1);
          const notes = String(act?.notes || '').trim().slice(0, 200);

          if (!matchedRecipe || !isValidYmd(planDate)) {
            errors.push(`Skipped invalid add request (recipe_id=${act?.recipe_id}, date=${planDate})`);
            continue;
          }

          try {
            const res = await api.addMealPlanEntry({
              recipe_id: Number(matchedRecipe.id),
              plan_date: planDate,
              meal_slot: mealSlot,
              servings,
              notes,
            });
            if (res?.success) {
              appliedCount += 1;
              const slotMeta = getMealSlotMeta(mealSlot);
              summaries.push(
                `Added "${matchedRecipe.title}" (${servings} ${servings === 1 ? 'serving' : 'servings'}) to ${slotMeta.label} on ${planDate}`
              );
            } else {
              errors.push(res?.message || `Could not add "${matchedRecipe.title}" on ${planDate}`);
            }
          } catch (err) {
            errors.push(err?.message || `Failed to add "${matchedRecipe.title}"`);
          }
          continue;
        }

        if (actionType === 'update') {
          const entryId = Number(act?.entry_id);
          if (!entryId) {
            errors.push('Skipped update without valid entry_id');
            continue;
          }
          const existing = entriesRef.current.find((e) => Number(e.id) === entryId);
          const payload = {
            id: entryId,
            plan_date: isValidYmd(act?.plan_date) ? act.plan_date.trim() : existing?.planDate,
            meal_slot: act?.meal_slot ? normalizeSlot(act.meal_slot) : existing?.mealSlot || 'dinner',
            servings:
              act?.servings !== undefined
                ? normalizeMealServings(act.servings, Number(existing?.servings || 1))
                : Number(existing?.servings || 1),
            notes: act?.notes !== undefined ? String(act.notes || '').trim().slice(0, 200) : existing?.notes || '',
          };
          let matchedRecipe = null;
          if (act?.recipe_id) {
            matchedRecipe = resolveRecipe(act);
            if (matchedRecipe) payload.recipe_id = Number(matchedRecipe.id);
          }

          try {
            const res = await api.updateMealPlanEntry(payload);
            if (res?.success) {
              appliedCount += 1;
              const updatedTitle = matchedRecipe?.title || existing?.title || `meal #${entryId}`;
              const slotMeta = getMealSlotMeta(payload.meal_slot);
              summaries.push(
                `Updated "${updatedTitle}" to ${payload.servings} ${payload.servings === 1 ? 'serving' : 'servings'} (${slotMeta.label} on ${payload.plan_date})`
              );
            } else {
              errors.push(res?.message || `Could not update entry #${entryId}`);
            }
          } catch (err) {
            errors.push(err?.message || `Failed to update entry #${entryId}`);
          }
          continue;
        }

        if (actionType === 'remove') {
          const entryId = Number(act?.entry_id);
          if (!entryId) continue;
          const existing = entriesRef.current.find((e) => Number(e.id) === entryId);
          try {
            const res = await api.deleteMealPlanEntry(entryId);
            if (res?.success) {
              appliedCount += 1;
              summaries.push(
                existing
                  ? `Removed "${existing.title}" from ${existing.planDate}`
                  : `Removed meal #${entryId}`
              );
            }
          } catch (err) {
            errors.push(err?.message || `Failed to remove entry #${entryId}`);
          }
          continue;
        }

        if (actionType === 'clear_day') {
          const planDate = String(act?.plan_date || '').trim();
          const slotFilter = act?.meal_slot ? normalizeSlot(act.meal_slot) : null;
          if (!isValidYmd(planDate)) continue;

          let dateEntries = entriesRef.current.filter((e) => e.planDate === planDate);
          if (dateEntries.length === 0) {
            try {
              const res = await api.getMealPlans(planDate, planDate);
              if (Array.isArray(res?.entries)) {
                dateEntries = res.entries;
              }
            } catch {
              dateEntries = [];
            }
          }

          const toDelete = slotFilter
            ? dateEntries.filter((e) => e.mealSlot === slotFilter)
            : dateEntries;

          for (const item of toDelete) {
            try {
              const delRes = await api.deleteMealPlanEntry(item.id);
              if (delRes?.success) {
                appliedCount += 1;
                summaries.push(`Removed "${item.title}" from ${planDate} (${item.mealSlot})`);
              }
            } catch (err) {
              errors.push(err?.message || `Failed to remove "${item.title}"`);
            }
          }
          continue;
        }

        if (actionType === 'copy_range') {
          try {
            const copyRes = await api.copyMealPlanRange({
              mode: act.mode || 'week',
              source_start: act.source_start,
              source_end: act.source_end,
              target_start: act.target_start,
              repeat_count: Number(act.repeat_count) || 1,
              overwrite: Boolean(act.overwrite),
            });
            if (copyRes?.success) {
              appliedCount += 1;
              summaries.push(copyRes.message || `Copied ${copyRes.copiedCount} meal(s) to ${act.target_start}`);
            } else {
              errors.push(copyRes?.message || 'Could not copy meal plan range.');
            }
          } catch (err) {
            errors.push(err?.message || 'Failed to copy meal plan range.');
          }
        }
      }

      if (appliedCount > 0) {
        await loadMealPlans();
      }

      return { appliedCount, summaries, errors };
    },
    [ensurePlannableRecipes, loadMealPlans]
  );

  // Live Audio Mode tool-call handler for Gemini BidiGenerateContent
  const handleLiveToolCall = useCallback(
    async (functionCall) => {
      const name = functionCall?.name;
      const args = functionCall?.args || {};

      if (name === 'schedule_meal_plan_entries') {
        const requested = Array.isArray(args.entries) ? args.entries : [];
        const actions = requested.map((e) => ({ action: 'add', ...e }));
        const result = await executeMealPlanActions(actions);
        if (result.summaries.length > 0) {
          setLiveActionLog((prev) => [...result.summaries, ...prev].slice(0, 12));
        }
        return {
          success: result.appliedCount > 0,
          scheduledCount: result.appliedCount,
          details: result.summaries,
          errors: result.errors,
        };
      }

      if (name === 'schedule_usda_foods') {
        const requested = Array.isArray(args.entries) ? args.entries : [];
        const actions = requested.map((e) => ({ action: 'add_usda', ...e }));
        const result = await executeMealPlanActions(actions);
        if (result.summaries.length > 0) {
          setLiveActionLog((prev) => [...result.summaries, ...prev].slice(0, 12));
        }
        return {
          success: result.appliedCount > 0,
          scheduledCount: result.appliedCount,
          details: result.summaries,
          errors: result.errors,
        };
      }

      if (name === 'update_meal_plan_entry') {
        const result = await executeMealPlanActions([{ action: 'update', ...args }]);
        if (result.summaries.length > 0) {
          setLiveActionLog((prev) => [...result.summaries, ...prev].slice(0, 12));
        }
        return {
          success: result.appliedCount > 0,
          updatedCount: result.appliedCount,
          details: result.summaries,
          errors: result.errors,
        };
      }

      if (name === 'update_meal_plan_entries') {
        const requested = Array.isArray(args.entries) ? args.entries : [];
        const actions = requested.map((e) => ({ action: 'update', ...e }));
        const result = await executeMealPlanActions(actions);
        if (result.summaries.length > 0) {
          setLiveActionLog((prev) => [...result.summaries, ...prev].slice(0, 12));
        }
        return {
          success: result.appliedCount > 0,
          updatedCount: result.appliedCount,
          details: result.summaries,
          errors: result.errors,
        };
      }

      if (name === 'copy_meal_plan_range') {
        const result = await executeMealPlanActions([{ action: 'copy_range', ...args }]);
        if (result.summaries.length > 0) {
          setLiveActionLog((prev) => [...result.summaries, ...prev].slice(0, 12));
        }
        return {
          success: result.appliedCount > 0,
          details: result.summaries,
          errors: result.errors,
        };
      }

      if (name === 'remove_meal_plan_entries') {
        const actions = [];
        if (Array.isArray(args.entry_ids)) {
          args.entry_ids.forEach((id) => {
            if (Number(id) > 0) {
              actions.push({ action: 'remove', entry_id: Number(id) });
            }
          });
        }
        if (args.clear_date) {
          actions.push({
            action: 'clear_day',
            plan_date: args.clear_date,
            meal_slot: args.meal_slot || undefined,
          });
        }
        const result = await executeMealPlanActions(actions);
        if (result.summaries.length > 0) {
          setLiveActionLog((prev) => [...result.summaries, ...prev].slice(0, 12));
        }
        return {
          success: result.appliedCount > 0,
          removedCount: result.appliedCount,
          details: result.summaries,
          errors: result.errors,
        };
      }

      return { success: false, message: `Unknown tool: ${name}` };
    },
    [executeMealPlanActions]
  );

  const isFreeMealPlanner = Boolean(
    user?.is_admin ||
      (user?.account_tier === 'premium' && user?.tier_privileges?.premium_free_meal_planner !== false)
  );

  const handleConciergeModeSwitch = async (nextMode) => {
    if (nextMode === conciergeMode) return;
    if (nextMode === 'live' && !isFreeMealPlanner) {
      const confirmed = await confirmTokenUsage(
        0.1,
        'Entering Live Audio Mode on your Meal Planner (0.10 Tokens/min)'
      );
      if (!confirmed) return;
      setLivePreConfirmed(true);
    } else if (nextMode === 'live') {
      setLivePreConfirmed(true);
    }
    setConciergeMode(nextMode);
  };

  const mealPlannerLiveContext = useMemo(
    () =>
      buildMealPlannerEmmaSystemPrompt({
        userName: currentUserName,
        viewMode,
        visibleRange,
        todayYmd,
        entries,
        plannableRecipes,
        dailyNutrientSummary: dayNutritionTotals,
        focusedDateYmd: anchorDate,
        wellnessProfile: user,
        vocalMode: true,
      }),
    [
      currentUserName,
      viewMode,
      visibleRange,
      todayYmd,
      entries,
      plannableRecipes,
      dayNutritionTotals,
      anchorDate,
      user,
    ]
  );

  const sendConciergeMessage = async (promptText) => {
    const trimmed = String(promptText || '').trim();
    if (!trimmed || emmaBusy) return;

    if (!isFreeMealPlanner) {
      if (Number(user?.generation_tokens ?? 0) < MEAL_PLAN_CHAT_COST) {
        await promptPurchaseTokens(
          MEAL_PLAN_CHAT_COST,
          'Chatting with Emma on Meal Planner (0.10 Tokens/message)'
        );
        return;
      }

      if (!mealChatConfirmedRef.current) {
        const confirmed = await confirmTokenUsage(
          MEAL_PLAN_CHAT_COST,
          'Chatting with Emma on Meal Planner (0.10 Tokens/message)'
        );
        if (!confirmed) return;
        mealChatConfirmedRef.current = true;
      }
    }

    setEmmaInput('');
    setEmmaError(null);
    setEmmaBusy(true);

    const nextHistory = [
      ...emmaChatHistory,
      { role: 'user', parts: [{ text: trimmed }], displayText: trimmed },
    ];
    setEmmaChatHistory(nextHistory);

    try {
      const usdaReply = await tryAnswerNutritionFromUsda(trimmed, user);
      if (usdaReply) {
        const finalHistory = [
          ...nextHistory,
          {
            role: 'model',
            parts: [{ text: usdaReply }],
            displayText: usdaReply,
          },
        ];
        setEmmaChatHistory(finalHistory);
        const activeSessionId =
          mealChatSessionId || `mp_chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        if (!mealChatSessionId) {
          setMealChatSessionId(activeSessionId);
        }
        saveChatSession(user?.id, {
          id: activeSessionId,
          engineMode: 'meal_planner',
          dietaryPrefs: null,
          chatHistory: finalHistory,
        });
        return;
      }

      const activeRecipes = await ensurePlannableRecipes();
      const systemInstructions = buildMealPlannerEmmaSystemPrompt({
        userName: currentUserName,
        viewMode,
        visibleRange,
        todayYmd,
        entries: entriesRef.current,
        plannableRecipes: activeRecipes,
        dailyNutrientSummary: dayNutritionTotals,
        focusedDateYmd: anchorDate,
        wellnessProfile: user,
        vocalMode: false,
      });

      const apiHistory = nextHistory.map(({ role, parts }) => ({ role, parts }));
      const rawReply = await sendChatMessage(apiHistory, systemInstructions);
      const { cleanText: afterActionsText, actions } = extractMealPlanActions(rawReply);
      const { cleanText, ideas: recipeIdeas } = extractRecipeIdeas(afterActionsText);

      let executionResult = { appliedCount: 0, summaries: [], errors: [] };
      if (actions.length > 0) {
        executionResult = await executeMealPlanActions(actions);
      }

      // Deduct usage-based token cost only after AI call succeeds (free for Premium/Admin)
      if (!isFreeMealPlanner) {
        const tokenRes = await spendToken(MEAL_PLAN_CHAT_COST, {
          actionLabel: 'Emma Meal Planner Chat',
          skipConfirm: true,
        });
        if (tokenRes?.success) {
          setMealChatTokensSpent((prev) => Number((prev + MEAL_PLAN_CHAT_COST).toFixed(2)));
        }
      }

      const finalHistory = [
        ...nextHistory,
        {
          role: 'model',
          parts: [{ text: rawReply }],
          displayText:
            cleanText ||
            (executionResult.appliedCount > 0
              ? 'Sorted! I have updated your meal plan calendar.'
              : rawReply),
          recipeIdeas,
          appliedActions: executionResult.summaries,
          actionErrors: executionResult.errors,
        },
      ];
      setEmmaChatHistory(finalHistory);

      const activeSessionId =
        mealChatSessionId || `mp_chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      if (!mealChatSessionId) {
        setMealChatSessionId(activeSessionId);
      }
      saveChatSession(user?.id, {
        id: activeSessionId,
        engineMode: 'meal_planner',
        chatHistory: finalHistory,
      });
    } catch (err) {
      const errorMsg = err?.message || 'Emma hit a snag connecting to the kitchen. Try again, love.';
      setEmmaError(errorMsg);
      setEmmaChatHistory([
        ...nextHistory,
        {
          role: 'model',
          parts: [{ text: 'Oh dear, my connection to the kitchen sputtered. Could you ask that again, darling?' }],
          displayText: 'Oh dear, my connection to the kitchen sputtered. Could you ask that again, darling?',
        },
      ]);
    } finally {
      setEmmaBusy(false);
    }
  };

  const handleConciergeSubmit = (e) => {
    e.preventDefault();
    sendConciergeMessage(emmaInput);
  };

  const toggleMacroGridView = () => {
    setMacroGridView((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('vv_mp_macro_grid', next ? '1' : '0');
      } catch {
        // Ignore storage failures
      }
      return next;
    });
  };

  const toggleMicroGridView = () => {
    setMicroGridView((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('vv_mp_micro_grid', next ? '1' : '0');
      } catch {
        // Ignore storage failures
      }
      return next;
    });
  };

  const openNutrientSourcesModal = (nutrient, isMacro = false) => {
    const totalAmount = isMacro
      ? Number(dayNutritionTotals[nutrient.key] || 0)
      : Number(nutrient.amount || 0);
    const targetAmount = isMacro ? Number(nutrient.target || 0) : Number(nutrient.dvTarget || 0);
    const dvPct = isMacro
      ? targetAmount > 0
        ? Math.round((totalAmount / targetAmount) * 100)
        : 0
      : Number(nutrient.dvPercent || 0);

    const sources = [];
    dayEntries.forEach((meal) => {
      const entryTotals = aggregateDailyNutrients([meal], resolvedDetailsMap);
      let contributed = 0;
      if (isMacro) {
        contributed = Number(entryTotals?.[nutrient.key] || 0);
      } else {
        const matched = (entryTotals.micros || []).find(
          (m) =>
            m.key === nutrient.key ||
            String(m.name || '').toLowerCase() === String(nutrient.name || '').toLowerCase()
        );
        contributed = Number(matched?.amount || 0);
      }

      if (contributed > 0) {
        const roundedAmt = Math.round(contributed * 100) / 100;
        const sharePct = totalAmount > 0 ? Math.min(100, Math.round((contributed / totalAmount) * 100)) : 0;
        sources.push({
          meal,
          amount: roundedAmt,
          sharePct,
          slotMeta: getMealSlotMeta(meal.mealSlot),
        });
      }
    });

    sources.sort((a, b) => b.amount - a.amount);

    setNutrientSourceModal({
      label: isMacro ? `${nutrient.icon} ${nutrient.label}` : `🧬 ${nutrient.name}`,
      unit: nutrient.unit,
      totalAmount: Math.round(totalAmount * 100) / 100,
      targetAmount,
      dvPct,
      sources,
    });
  };

  // Expose live Meal Planner context & action executor so Floating Emma can read/update the calendar
  useEffect(() => {
    window.__vvMealPlannerBridge = {
      getPromptContext: async () => {
        const activeRecipes = await ensurePlannableRecipes();
        return {
          viewMode,
          visibleRange,
          todayYmd,
          entries: entriesRef.current,
          plannableRecipes: activeRecipes,
          dailyNutrientSummary: dayNutritionTotals,
          focusedDateYmd: anchorDate,
          wellnessProfile: user,
        };
      },
      executeActions: async (actions) => executeMealPlanActions(actions),
    };
    return () => {
      delete window.__vvMealPlannerBridge;
    };
  }, [
    ensurePlannableRecipes,
    viewMode,
    visibleRange,
    todayYmd,
    dayNutritionTotals,
    anchorDate,
    user,
    executeMealPlanActions,
  ]);

  const handleResetMealChat = () => {
    setEmmaChatHistory([]);
    setMealChatSessionId(null);
    setEmmaError(null);
    setMealChatTokensSpent(0);
    try {
      window.sessionStorage.removeItem(activeMealSessionStorageKey);
    } catch {
      // Ignore storage failures
    }
  };

  return (
    <div className="meal-planner-page">
      <SEOHead
        title="Meal Planner Calendar"
        description="Plan your weekly and monthly whole-food, oil-free plant-based meals using published recipes and your private drafts."
        canonicalPath="/meal-planner"
        noindex={true}
      />
      <div className="mp-top-header">
        <div>
          <h1>📅 My Meal Planner</h1>
          <p>
            Schedule any published Masterpiece or your own private draft recipes, track daily calories &amp; common nutrients, or ask Emma to plan your week.
          </p>
        </div>
        <div className="mp-top-header-actions">
          <button
            type="button"
            className="mp-secondary-btn"
            onClick={() => openShareModal()}
            title="Share your Day, Week, or Month meal plan on any platform"
          >
            🔗 Share Plan
          </button>
          <button
            type="button"
            className={`mp-emma-toggle-btn ${conciergeOpen ? 'active' : ''}`}
            onClick={() => setConciergeOpen((prev) => !prev)}
          >
            👩‍🍳 {conciergeOpen ? 'Hide Emma' : 'Ask Emma to Plan'}
          </button>
          <button
            type="button"
            className="mp-usda-feature-btn"
            onClick={handleOpenUsdaExplorer}
            title="Look up any food in USDA FoodData Central (Premium)"
          >
            🔬 USDA Lookup
          </button>
          <button
            type="button"
            className="mp-primary-add-btn"
            onClick={() => openPickerModal(anchorDate, 'dinner')}
          >
            ➕ Add Meal to Plan
          </button>
        </div>
      </div>

      {calendarToast && (
        <div
          className={`mp-toast-banner ${calendarToast.type === 'error' ? 'error' : 'success'}`}
          role="status"
        >
          <span>{calendarToast.msg}</span>
          <button type="button" onClick={() => setCalendarToast(null)} aria-label="Dismiss notification">
            ✕
          </button>
        </div>
      )}

      {/* EMMA'S MEAL PLANNING CONCIERGE (CHAT + LIVE AUDIO MODE) */}
      {conciergeOpen && (
        <section className="mp-emma-concierge-card" aria-label="Emma Meal Planning Concierge">
          <div className="mp-emma-header">
            <div className="mp-emma-title-block">
              <span className="mp-emma-avatar" aria-hidden="true">👩‍🍳</span>
              <div>
                <h2>Emma&apos;s Meal Planning Concierge</h2>
                <p>
                  Full access to {plannableRecipes.length} Vault recipes &amp; your calendar — ask for recipe links, nutrition advice, or tell Emma to fill in days!
                </p>
              </div>
            </div>
            <button
              type="button"
              data-open-emma-trigger
              className="mp-secondary-btn"
              style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
              onClick={() => {
                setConciergeOpen(false);
                window.dispatchEvent(new CustomEvent('veggie-vault:open-emma'));
              }}
              title="Open Floating Emma for quick questions"
            >
              💬 Floating Emma
            </button>
          </div>

          {conciergeMode === 'chat' ? (
            <>
              <div className="mp-emma-suggestions-bar">
                <button
                  type="button"
                  className="mp-emma-suggestions-toggle"
                  onClick={toggleSuggestions}
                  aria-expanded={showSuggestions}
                >
                  {showSuggestions ? 'Hide suggestions' : 'Show suggestions'}
                </button>
              </div>
              {showSuggestions && (
                <div className="mp-emma-quick-chips">
                  {QUICK_CONCIERGE_PROMPTS.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      className="mp-emma-chip-btn"
                      onClick={() => sendConciergeMessage(suggestion)}
                      disabled={emmaBusy}
                    >
                      ✨ {suggestion}
                    </button>
                  ))}
                  {hasCustomWellnessTargets && (
                    <button
                      type="button"
                      className="mp-emma-chip-btn"
                      onClick={() =>
                        sendConciergeMessage(
                          "Adjust today's meal servings to match my daily calorie target"
                        )
                      }
                      disabled={emmaBusy}
                    >
                      ⚖️ Scale servings to match daily calories
                    </button>
                  )}
                </div>
              )}

              {emmaChatHistory.length > 0 && (
                <div className="mp-emma-chat-window" ref={chatScrollRef}>
                  {emmaChatHistory.map((msg, idx) => {
                    if (msg.role === 'user') {
                      return (
                        <div key={idx} className="mp-emma-msg user">
                          <div className="mp-emma-msg-bubble user">
                            <strong>{currentUserName}:</strong> {msg.displayText}
                          </div>
                        </div>
                      );
                    }

                    const parsedIdeas =
                      Array.isArray(msg.recipeIdeas)
                        ? msg.recipeIdeas
                        : extractRecipeIdeas(msg.displayText).ideas;

                    return (
                      <div key={idx} className="mp-emma-msg model">
                        <div className="mp-emma-msg-bubble model">
                          <div className="mp-emma-msg-top">
                            <strong>Emma</strong>
                            <button
                              type="button"
                              className="mp-emma-speak-btn"
                              onClick={() => handleSpeak(msg.displayText)}
                              title="Listen to Emma"
                            >
                              {speechState === 'playing' ? '⏸️' : '🔊'}
                            </button>
                          </div>
                          <div className="mp-emma-msg-markdown">
                            <EmmaMarkdown>{msg.displayText}</EmmaMarkdown>
                          </div>
                          <RecipeIdeaActions ideas={parsedIdeas} compact />
                          {Array.isArray(msg.appliedActions) && msg.appliedActions.length > 0 && (
                            <div className="mp-emma-applied-actions">
                              <strong>📅 Calendar Updated:</strong>
                              <ul>
                                {msg.appliedActions.map((line, i) => (
                                  <li key={i}>{line}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {Array.isArray(msg.actionErrors) && msg.actionErrors.length > 0 && (
                            <div className="mp-emma-action-warnings">
                              {msg.actionErrors.map((errLine, i) => (
                                <div key={i}>⚠️ {errLine}</div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {emmaBusy && (
                    <div className="mp-emma-msg model">
                      <div className="mp-emma-msg-bubble model typing">
                        Emma is checking the Vault recipes and your calendar...
                      </div>
                    </div>
                  )}
                </div>
              )}

              {emmaError && (
                <div className="mp-error-banner" role="alert">
                  {emmaError}
                </div>
              )}

              <form className="mp-emma-chat-form mp-emma-chat-form--sleek" onSubmit={handleConciergeSubmit}>
                <div className="mp-emma-input-wrap">
                  <textarea
                    ref={emmaInputRef}
                    rows={2}
                    value={emmaInput}
                    onChange={(e) => setEmmaInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if (!emmaBusy && emmaInput.trim()) {
                          handleConciergeSubmit(e);
                        }
                      }
                    }}
                    placeholder="E.g., Fill in Mon–Fri dinners with Gluten-Free meals, or show me iron-rich recipe links..."
                    className="mp-emma-chat-input mp-emma-chat-input--full"
                    disabled={emmaBusy}
                  />
                </div>
                <div className="mp-emma-action-row">
                  <div className="mp-emma-left-tools">
                    <button
                      type="button"
                      className={`forge-row-live-btn ${conciergeMode === 'live' ? 'active' : ''}`}
                      onClick={() => handleConciergeModeSwitch(conciergeMode === 'live' ? 'chat' : 'live')}
                      title={
                        isFreeMealPlanner
                          ? 'Talk live with Emma and let her populate your calendar in real time (Free for Premium Members)'
                          : 'Talk live with Emma and let her populate your calendar in real time (0.10 Tokens/min)'
                      }
                    >
                      {isFreeMealPlanner ? '🎙️ Live (Free)' : '🎙️ Live (0.10/min)'}
                    </button>
                    {emmaChatHistory.length > 0 && (
                      <button
                        type="button"
                        className="forge-row-new-chat-btn"
                        onClick={handleResetMealChat}
                        disabled={emmaBusy}
                        title="Start a fresh Meal Planner conversation (previous chats stay saved in your history)"
                      >
                        New Chat
                      </button>
                    )}
                  </div>
                  <div className="mp-emma-right-tools">
                    <VoiceDictationButton
                      value={emmaInput}
                      onChange={setEmmaInput}
                      disabled={emmaBusy}
                    />
                    <button
                      type="submit"
                      className="forge-sleek-send-btn"
                      disabled={emmaBusy || !emmaInput.trim()}
                      aria-label={emmaBusy ? 'Planning...' : 'Ask Emma'}
                      title={emmaBusy ? 'Planning...' : 'Send message to Emma'}
                    >
                      {emmaBusy ? (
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
              </form>
              <div className="mp-emma-usage-note" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem', color: '#64748b', marginTop: '0.45rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                {isFreeMealPlanner ? (
                  <span>✨ <strong>Free for Premium Members</strong></span>
                ) : (
                  <span>Usage-based: <strong>0.10 Tokens</strong> per message (10 messages = 1 Token)</span>
                )}
                {mealChatTokensSpent > 0 && (
                  <span style={{ fontWeight: 700, color: '#047857' }}>
                    Session used: {mealChatTokensSpent.toFixed(2)} tokens
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="mp-emma-live-panel">
              <div className="mp-emma-live-panel-header">
                <div>
                  <strong>🎙️ Live Audio Session Active</strong>
                  <span>
                    Speak naturally — ask Emma to suggest recipes, log USDA foods, or fill in days on your calendar while you talk.
                  </span>
                </div>
                <button
                  type="button"
                  className="mp-emma-close-live-btn"
                  onClick={() => handleConciergeModeSwitch('chat')}
                >
                  Close Panel
                </button>
              </div>
              <LiveChat
                compact={true}
                mealPlanContext={mealPlannerLiveContext}
                tools={MEAL_PLANNER_LIVE_TOOLS}
                onToolCall={handleLiveToolCall}
                preConfirmed={livePreConfirmed}
                autoStart={true}
              />
              {liveActionLog.length > 0 && (
                <div className="mp-emma-applied-actions">
                  <strong>📅 Live Calendar Updates:</strong>
                  <ul>
                    {liveActionLog.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Controls Bar */}
      <div className="mp-controls-bar mp-controls-bar--seasonal">
        {['spring', 'summer', 'fall', 'winter'].map((seasonKey) => (
          <div
            key={seasonKey}
            className={`mp-season-bg-layer ${getCalendarSeason(anchorDate) === seasonKey ? 'is-active' : ''}`}
            style={{ backgroundImage: `url('/images/calendar-images/${seasonKey}.jpg')` }}
            aria-hidden="true"
          />
        ))}
        <div className="mp-season-scrim" aria-hidden="true" />
        <div className="mp-controls-top-row">
          <button type="button" className="mp-nav-btn" onClick={() => handleNavigateRange(-1)}>
            &larr; Prev
          </button>
          <h2 className="mp-range-label">{visibleRange.label}</h2>
          <button type="button" className="mp-nav-btn" onClick={() => handleNavigateRange(1)}>
            Next &rarr;
          </button>
        </div>

        <div className="mp-controls-bottom-row">
          <div className="mp-view-switcher" role="group" aria-label="Calendar view">
            <button
              type="button"
              className={`mp-view-btn ${viewMode === 'month' ? 'active' : ''}`}
              onClick={() => navigateToCalendarView('month')}
            >
              📅 Month
            </button>
            <button
              type="button"
              className={`mp-view-btn ${viewMode === 'week' ? 'active' : ''}`}
              onClick={() => navigateToCalendarView('week')}
            >
              🗓️ Week
            </button>
            <button
              type="button"
              className={`mp-view-btn ${viewMode === 'day' ? 'active' : ''}`}
              onClick={() => navigateToCalendarView('day')}
            >
              🍽️ Day
            </button>
          </div>

          <div className="mp-bottom-actions">
            <button type="button" className="mp-today-btn" onClick={() => setAnchorDate(todayYmd)}>
              Today
            </button>
            <button
              type="button"
              className={`mp-drag-mode-btn ${dragMode === 'copy' ? 'copy-active' : ''}`}
              onClick={() => setDragMode((prev) => (prev === 'move' ? 'copy' : 'move'))}
              title="Toggle whether dragging a meal moves it or copies/duplicates it (hold Alt while dropping to always copy)"
            >
              {dragMode === 'copy' ? '📄 Duplicate' : '🔀 Move'}
            </button>
            <button
              type="button"
              className="mp-today-btn"
              onClick={() => openCopyModal()}
              title="Copy or repeat a Day, Week, or Month"
            >
              🔁 Copy / Repeat
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="mp-error-banner" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="mp-loading-card">Loading your meal plan calendar...</div>
      ) : (
        <>
          {/* MONTH VIEW */}
          {viewMode === 'month' && (
            <>
              <section className="mp-month-wrapper mp-month-wrapper--compact" aria-label="Monthly meal plan calendar">
                <div className="mp-weekday-header">
                  {WEEKDAY_NAMES.map((dayName) => (
                    <div key={dayName} className="mp-weekday-label">
                      {dayName}
                    </div>
                  ))}
                </div>

                <div className="mp-month-grid mp-month-grid--compact">
                  {visibleRange.days.map((ymd) => {
                    const dt = parseDateYMD(ymd);
                    const isToday = ymd === todayYmd;
                    const isSelected = ymd === anchorDate;
                    const isOutside = dt.getMonth() !== visibleRange.activeMonth;
                    const dayMeals = entriesByDate[ymd] || [];
                    const dayStats = nutrientsByDate[ymd];
                    const isDropTarget = dropTargetKey === `month-${ymd}`;
                    const filledSlots = MEAL_SLOTS.filter((slot) =>
                      dayMeals.some((m) => m.mealSlot === slot.id)
                    );

                    return (
                      <div
                        key={ymd}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isSelected}
                        aria-label={`${ymd}, ${filledSlots.length} planned ${filledSlots.length === 1 ? 'meal' : 'meals'}`}
                        onClick={() => setAnchorDate(ymd)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setAnchorDate(ymd);
                          }
                        }}
                        className={`mp-month-cell mp-month-cell--compact ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''} ${isOutside ? 'is-outside' : ''} ${dayMeals.length === 0 ? 'is-empty' : 'has-meals'} ${isDropTarget ? 'is-drop-target' : ''}`}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (dropTargetKey !== `month-${ymd}`) {
                            setDropTargetKey(`month-${ymd}`);
                          }
                        }}
                        onDragLeave={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget)) {
                            setDropTargetKey((prev) => (prev === `month-${ymd}` ? null : prev));
                          }
                        }}
                        onDrop={(e) => handleCalendarDrop(e, ymd)}
                      >
                        <div className="mp-month-cell-top">
                          <span className="mp-month-day-num">{dt.getDate()}</span>
                          {dayMeals.length > 0 && (
                            <div className="mp-month-cell-btns has-drag">
                              <span
                                draggable
                                onDragStart={(e) => handleDragStartDay(e, ymd)}
                                onDragEnd={() => {
                                  setDragPayload(null);
                                  setDropTargetKey(null);
                                }}
                                onClick={(e) => e.stopPropagation()}
                                className="mp-day-drag-handle"
                                title={
                                  dragMode === 'copy'
                                    ? 'Drag onto another date to copy all meals from this day'
                                    : 'Drag onto another date to move all meals from this day'
                                }
                                aria-label={`Drag to ${dragMode === 'copy' ? 'copy' : 'move'} meals from ${ymd}`}
                              >
                                ⠿
                              </span>
                              <button
                                type="button"
                                className="mp-month-cell-add"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openPickerModal(ymd, 'dinner');
                                }}
                                aria-label={`Add meal on ${ymd}`}
                                title="Add meal to this day"
                              >
                                +
                              </button>
                            </div>
                          )}
                        </div>

                        {dayMeals.length === 0 ? (
                          <div className="mp-month-empty-center">
                            <button
                              type="button"
                              className="mp-month-empty-add-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                setAnchorDate(ymd);
                                openPickerModal(ymd, 'dinner');
                              }}
                              aria-label={`Add meal to ${ymd}`}
                              title="Add a meal to this day"
                            >
                              +
                            </button>
                          </div>
                        ) : (
                          <div className="mp-month-compact-indicators">
                            <div className="mp-month-slot-icons" title={`${filledSlots.length} planned ${filledSlots.length === 1 ? 'meal' : 'meals'} (${dayMeals.length} items)`}>
                              {filledSlots.map((slot) => (
                                <span
                                  key={slot.id}
                                  className="mp-month-slot-dot"
                                  title={slot.label}
                                >
                                  {slot.icon}
                                </span>
                              ))}
                            </div>
                            <div className="mp-month-compact-meta">
                              <span className="mp-month-meal-count-pill">
                                {filledSlots.length} {filledSlots.length === 1 ? 'meal' : 'meals'}
                              </span>
                              {dayStats?.calories > 0 && (
                                <span className="mp-month-kcal-pill">
                                  {dayStats.calories} kcal
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Selected Day Drawer underneath the Compact Month Grid */}
              <section className="mp-month-day-drawer" aria-label="Selected day meal details">
                <div className="mp-month-drawer-header">
                  <div>
                    <div className="mp-month-drawer-title-row">
                      <h3 className="mp-month-drawer-title">
                        {parseDateYMD(anchorDate).toLocaleDateString(undefined, {
                          weekday: 'long',
                          month: 'long',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </h3>
                      {anchorDate === todayYmd && (
                        <span className="mp-month-drawer-today-badge">Today</span>
                      )}
                    </div>
                    {dayEntries.length > 0 && (
                      <div className="mp-month-drawer-macros">
                        <span>🔥 <strong>{dayNutritionTotals.calories}</strong> kcal</span>
                        <span>💪 <strong>{dayNutritionTotals.protein}g</strong> P</span>
                        <span>🥖 <strong>{dayNutritionTotals.carbs}g</strong> C</span>
                        <span>🥑 <strong>{dayNutritionTotals.fat}g</strong> F</span>
                        <span>🌾 <strong>{dayNutritionTotals.fiber}g</strong> Fiber</span>
                      </div>
                    )}
                  </div>
                  <div className="mp-month-drawer-actions">
                    <button
                      type="button"
                      className="mp-day-slot-add-btn"
                      onClick={() => openPickerModal(anchorDate, 'dinner')}
                    >
                      ➕ Add Meal
                    </button>
                    <button
                      type="button"
                      className="mp-today-btn"
                      onClick={() => navigateToCalendarView('day', anchorDate)}
                    >
                      Full Day View →
                    </button>
                  </div>
                </div>

                {dayEntries.length === 0 ? (
                  <div className="mp-month-drawer-empty">
                    <p>No meals planned for this day yet. Tap below to start tracking!</p>
                    <div className="mp-month-drawer-empty-btns">
                      <button
                        type="button"
                        className="mp-primary-add-btn"
                        onClick={() => openPickerModal(anchorDate, 'dinner')}
                      >
                        ➕ Add Meal to This Day
                      </button>
                      <button
                        type="button"
                        className="mp-usda-feature-btn"
                        onClick={handleOpenUsdaExplorer}
                      >
                        🔬 USDA Lookup
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mp-month-drawer-list">
                    {MEAL_SLOTS.map((slot) => {
                      const slotMeals = dayEntries.filter((m) => m.mealSlot === slot.id);
                      if (slotMeals.length === 0) return null;

                      let sCal = 0;
                      let sPro = 0;
                      let sCarb = 0;
                      let sFat = 0;
                      let sFib = 0;
                      const mealItems = slotMeals.map((meal) => {
                        const entryNutrition = computeEntryTotalNutrients(meal, resolvedDetailsMap);
                        const tm = entryNutrition.totalMacros;
                        sCal += Number(tm.calories) || 0;
                        sPro += Number(tm.protein) || 0;
                        sCarb += Number(tm.carbs) || 0;
                        sFat += Number(tm.fat) || 0;
                        sFib += Number(tm.fiber) || 0;
                        return { meal, entryNutrition };
                      });

                      const fmt1 = (n) => Math.round(n * 10) / 10;

                      return (
                        <section key={slot.id} className="mp-drawer-slot-group" aria-label={slot.label}>
                          <div className="mp-drawer-slot-header">
                            <div className="mp-drawer-slot-title-wrap">
                              <span className="mp-drawer-slot-title">
                                {slot.icon} {slot.label}
                              </span>
                              {slotMeals.length > 1 && (
                                <span className="mp-drawer-slot-count">
                                  {slotMeals.length} items
                                </span>
                              )}
                              <span className="mp-drawer-slot-macros">
                                {Math.round(sCal)} kcal • {fmt1(sPro)}g P • {fmt1(sCarb)}g C • {fmt1(sFat)}g F • {fmt1(sFib)}g Fiber
                              </span>
                            </div>
                            <button
                              type="button"
                              className="mp-drawer-slot-add-btn"
                              onClick={() => openPickerModal(anchorDate, slot.id, 'recipe')}
                              title={`Add item to ${slot.label}`}
                            >
                              + Add
                            </button>
                          </div>

                          <div className="mp-drawer-slot-items">
                            {mealItems.map(({ meal, entryNutrition }) => {
                              const isUsda = meal.entryType === 'usda';
                              const { calories: mCal, protein: mPro, carbs: mCarb, fat: mFat, fiber: mFib } =
                                entryNutrition.totalMacros;
                              const addons = Array.isArray(meal.addons) ? meal.addons : [];
                              return (
                                <article
                                  key={meal.id}
                                  className={`mp-day-meal-row mp-drawer-grouped-item ${isUsda ? 'is-usda-clickable' : ''}`}
                                  onClick={(e) => {
                                    if (!isUsda) return;
                                    if (e.target.closest('button, a')) return;
                                    setUsdaDetailMeal(meal);
                                  }}
                                >
                                  {isUsda ? (
                                    <div className="mp-day-meal-usda-thumb" aria-hidden="true">
                                      {getUsdaFoodEmoji(meal.title)}
                                    </div>
                                  ) : (
                                    <Link to={`/recipe/${meal.recipeId}`} className="mp-day-meal-img-link">
                                      <img
                                        src={resolveRecipeImageUrl(meal)}
                                        alt={meal.title}
                                        className="mp-day-meal-img"
                                        onError={(e) => {
                                          e.currentTarget.src = '/og-vault-preview.jpg';
                                        }}
                                      />
                                    </Link>
                                  )}

                                  <div className="mp-day-meal-info">
                                    <div className="mp-day-meal-badges">
                                      {isUsda ? (
                                        <span className="mp-status-pill usda">USDA Database</span>
                                      ) : (
                                        <span className={`mp-status-pill ${meal.isDraft ? 'draft' : 'published'}`}>
                                          {meal.isDraft ? '🔒 Draft' : '🌟 Published'}
                                        </span>
                                      )}
                                      <span className="mp-servings-pill">
                                        {isUsda ? meal.yields || '1 serving' : `${Number(meal.servings)} serving${Number(meal.servings) === 1 ? '' : 's'}`}
                                      </span>
                                    </div>

                                    <div className="mp-day-meal-title-row">
                                      {isUsda ? (
                                        <button
                                          type="button"
                                          className="mp-day-usda-title-btn"
                                          onClick={() => setUsdaDetailMeal(meal)}
                                        >
                                          {meal.title} <span className="mp-day-usda-view-hint">View Nutrition →</span>
                                        </button>
                                      ) : (
                                        <>
                                          <Link to={`/recipe/${meal.recipeId}`} className="mp-day-meal-title">
                                            {meal.title}
                                          </Link>
                                          <button
                                            type="button"
                                            className="mp-day-usda-view-hint mp-day-recipe-nutrition-btn"
                                            onClick={() => setUsdaDetailMeal(meal)}
                                            title="View nutrition scaled to your planned servings"
                                          >
                                            View Nutrition →
                                          </button>
                                        </>
                                      )}
                                    </div>

                                    <div className="mp-day-meal-macro-line">
                                      {mCal} kcal • {mPro}g P • {mCarb}g C • {mFat}g F • {mFib}g Fiber
                                      {addons.length > 0 && ` (+${addons.length} side${addons.length === 1 ? '' : 's'})`}
                                    </div>

                                    <div className="mp-day-meal-actions">
                                      <button
                                        type="button"
                                        className="mp-meal-action-btn"
                                        onClick={() => openEditModal(meal)}
                                      >
                                        Edit / Move
                                      </button>
                                      <button
                                        type="button"
                                        className="mp-meal-action-btn addon-btn"
                                        onClick={() => openEditModal(meal, true)}
                                      >
                                        + Sauce / Side
                                      </button>
                                      <button
                                        type="button"
                                        className="mp-meal-action-btn danger"
                                        onClick={() => handleDeleteEntry(meal.id)}
                                      >
                                        Remove
                                      </button>
                                    </div>
                                  </div>
                                </article>
                              );
                            })}
                          </div>
                        </section>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {/* WEEK VIEW */}
          {viewMode === 'week' && (
            <section className="mp-week-grid" aria-label="Weekly meal plan calendar">
              {visibleRange.days.map((ymd) => {
                const dt = parseDateYMD(ymd);
                const isToday = ymd === todayYmd;
                const dayMeals = entriesByDate[ymd] || [];
                const dayStats = nutrientsByDate[ymd];
                const isDropTarget = dropTargetKey === `week-${ymd}`;

                return (
                  <div
                    key={ymd}
                    className={`mp-week-day-col ${isToday ? 'is-today' : ''} ${isDropTarget ? 'is-drop-target' : ''}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dropTargetKey !== `week-${ymd}`) {
                        setDropTargetKey(`week-${ymd}`);
                      }
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget)) {
                        setDropTargetKey((prev) => (prev === `week-${ymd}` ? null : prev));
                      }
                    }}
                    onDrop={(e) => handleCalendarDrop(e, ymd)}
                  >
                    <div className="mp-week-col-header">
                      <button
                        type="button"
                        className="mp-week-day-btn"
                        onClick={() => navigateToCalendarView('day', ymd)}
                      >
                        <span className="mp-week-dow">
                          {dt.toLocaleDateString(undefined, { weekday: 'short' })}
                        </span>
                        <strong className="mp-week-date">
                          {dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                        </strong>
                      </button>
                      <div className="mp-week-col-actions">
                        {dayMeals.length > 0 && (
                          <span
                            draggable
                            onDragStart={(e) => handleDragStartDay(e, ymd)}
                            onDragEnd={() => {
                              setDragPayload(null);
                              setDropTargetKey(null);
                            }}
                            className="mp-day-drag-handle"
                            title="Drag onto another day to duplicate this day's meals"
                          >
                            ⠿
                          </span>
                        )}
                        <button
                          type="button"
                          className="mp-week-add-btn"
                          onClick={() => openPickerModal(ymd, 'dinner')}
                          title="Add meal to this day"
                        >
                          + Add
                        </button>
                      </div>
                    </div>

                    {dayStats && dayStats.totalMeals > 0 && (
                      <div className="mp-week-nutrition-box">
                        <div className="mp-week-cals-bar">🔥 {dayStats.calories} kcal planned</div>
                        <div className="mp-week-macro-mini">
                          <span>{Math.round(dayStats.protein)}g P</span>
                          <span>{Math.round(dayStats.carbs)}g C</span>
                          <span>{Math.round(dayStats.fat)}g F</span>
                          <span>{Math.round(dayStats.fiber)}g Fiber</span>
                        </div>
                        {dayStats.micros.length > 0 && (
                          <div className="mp-week-micro-pills">
                            {dayStats.micros.slice(0, 3).map((m) => (
                              <span key={m.key} title={`${m.name}: ${m.amount}${m.unit}`}>
                                {m.name}: {m.dvPercent}%
                              </span>
                            ))}
                          </div>
                        )}
                        <button
                          type="button"
                          className="mp-week-nutrients-link"
                          onClick={() => navigateToCalendarView('day', ymd)}
                        >
                          View Daily Nutrients &rarr;
                        </button>
                      </div>
                    )}

                    <div className="mp-week-meals-list">
                      {dayMeals.length === 0 ? (
                        <div className="mp-week-empty">
                          <span>No meals planned</span>
                          <button
                            type="button"
                            onClick={() => openPickerModal(ymd, 'dinner')}
                          >
                            + Schedule Meal
                          </button>
                        </div>
                      ) : (
                        dayMeals.map((meal) => {
                          const slotMeta = getMealSlotMeta(meal.mealSlot);
                          const isUsda = meal.entryType === 'usda';
                          const entryNutrition = computeEntryTotalNutrients(meal, resolvedDetailsMap);
                          const combinedCals = entryNutrition.totalMacros.calories;
                          const addons = Array.isArray(meal.addons) ? meal.addons : [];
                          return (
                            <article
                              key={meal.id}
                              draggable
                              onDragStart={(e) => handleDragStartMeal(e, meal)}
                              onDragEnd={() => {
                                setDragPayload(null);
                                setDropTargetKey(null);
                              }}
                              className="mp-week-meal-card"
                            >
                              {isUsda ? (
                                <div className="mp-week-usda-banner">
                                  <span>{getUsdaFoodEmoji(meal.title)} USDA Food</span>
                                  <span className="mp-week-slot-badge">
                                    {slotMeta.icon} {slotMeta.label}
                                  </span>
                                </div>
                              ) : (
                                <Link to={`/recipe/${meal.recipeId}`} className="mp-week-card-img-link">
                                  <img
                                    src={resolveRecipeImageUrl(meal)}
                                    alt={meal.title}
                                    className="mp-week-card-img"
                                    onError={(e) => {
                                      e.currentTarget.src = '/og-vault-preview.jpg';
                                    }}
                                  />
                                  <span className="mp-week-slot-badge">
                                    {slotMeta.icon} {slotMeta.label}
                                  </span>
                                  {meal.isDraft && (
                                    <span className="mp-draft-overlay-pill">🔒 Draft</span>
                                  )}
                                </Link>
                              )}

                              <div className="mp-week-card-body">
                                {isUsda ? (
                                  <div className="mp-week-card-title">{meal.title}</div>
                                ) : (
                                  <Link to={`/recipe/${meal.recipeId}`} className="mp-week-card-title">
                                    {meal.title}
                                  </Link>
                                )}
                                <div className="mp-week-card-sub">
                                  <span>
                                    {isUsda
                                      ? meal.yields || '1 serving'
                                      : `${Number(meal.servings)} serving${Number(meal.servings) === 1 ? '' : 's'}`}
                                  </span>
                                  {combinedCals > 0 ? <span>🔥 {combinedCals} kcal</span> : null}
                                </div>
                                {addons.length > 0 && (
                                  <div className="mp-card-addons-list">
                                    {addons.map((ad, idx) => (
                                      <span key={ad.id || idx} className="mp-card-addon-pill">
                                        {ad.type === 'usda' ? getUsdaFoodEmoji(ad.title) : '🥣'} {ad.title} (
                                        {ad.type === 'usda' ? `${ad.amount} ${ad.unit}` : `${ad.servings}x`})
                                      </span>
                                    ))}
                                  </div>
                                )}
                                {meal.notes && <p className="mp-week-card-notes">{meal.notes}</p>}
                                <div className="mp-week-card-actions">
                                  <button type="button" onClick={() => openEditModal(meal, false)}>
                                    Edit
                                  </button>
                                  <button type="button" onClick={() => openEditModal(meal, true)}>
                                    + Sauce
                                  </button>
                                  <button
                                    type="button"
                                    className="danger"
                                    onClick={() => handleDeleteEntry(meal.id)}
                                  >
                                    Remove
                                  </button>
                                </div>
                              </div>
                            </article>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {/* DAY VIEW */}
          {viewMode === 'day' && (
            <section className="mp-day-view" aria-label="Daily meal plan">
              <div className="mp-day-slots-grid">
                {MEAL_SLOTS.map((slot) => {
                  const slotMeals = dayEntries.filter((m) => m.mealSlot === slot.id);
                  const isSlotDrop = dropTargetKey === `day-${anchorDate}-${slot.id}`;
                  return (
                    <div
                      key={slot.id}
                      className={`mp-day-slot-card ${isSlotDrop ? 'is-drop-target' : ''}`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dropTargetKey !== `day-${anchorDate}-${slot.id}`) {
                          setDropTargetKey(`day-${anchorDate}-${slot.id}`);
                        }
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget)) {
                          setDropTargetKey((prev) =>
                            prev === `day-${anchorDate}-${slot.id}` ? null : prev
                          );
                        }
                      }}
                      onDrop={(e) => handleCalendarDrop(e, anchorDate, slot.id)}
                    >
                      <div className="mp-day-slot-header">
                        <h3>
                          {slot.icon} {slot.label}
                        </h3>
                        <button
                          type="button"
                          className="mp-day-slot-add-btn"
                          onClick={() => openPickerModal(anchorDate, slot.id)}
                        >
                          ➕ Add {slot.label}
                        </button>
                      </div>

                      {slotMeals.length === 0 ? (
                        <p className="mp-day-slot-empty">
                          Nothing scheduled for {slot.label.toLowerCase()} yet. Drop a meal here or click Add.
                        </p>
                      ) : (
                        <div className="mp-day-meals-list">
                          {slotMeals.map((meal) => {
                            const isUsda = meal.entryType === 'usda';
                            const entryNutrition = computeEntryTotalNutrients(meal, resolvedDetailsMap);
                            const { calories: mealCalories, protein: mealProtein, carbs: mealCarbs, fat: mealFat, fiber: mealFiber } =
                              entryNutrition.totalMacros;
                            const addons = Array.isArray(meal.addons) ? meal.addons : [];
                            return (
                              <article
                                key={meal.id}
                                draggable
                                onDragStart={(e) => handleDragStartMeal(e, meal)}
                                onDragEnd={() => {
                                  setDragPayload(null);
                                  setDropTargetKey(null);
                                }}
                                onClick={(e) => {
                                  if (!isUsda) return;
                                  if (e.target.closest('button, a')) return;
                                  setUsdaDetailMeal(meal);
                                }}
                                className={`mp-day-meal-row ${isUsda ? 'is-usda-clickable' : ''}`}
                                title={isUsda ? 'Click to view full USDA nutritional breakdown' : undefined}
                              >
                                {isUsda ? (
                                  <div className="mp-day-meal-usda-thumb" aria-hidden="true">
                                    {getUsdaFoodEmoji(meal.title)}
                                  </div>
                                ) : (
                                  <Link to={`/recipe/${meal.recipeId}`} className="mp-day-meal-img-link">
                                    <img
                                      src={resolveRecipeImageUrl(meal)}
                                      alt={meal.title}
                                      className="mp-day-meal-img"
                                      onError={(e) => {
                                        e.currentTarget.src = '/og-vault-preview.jpg';
                                      }}
                                    />
                                  </Link>
                                )}

                                <div className="mp-day-meal-info">
                                  <div className="mp-day-meal-badges">
                                    {isUsda ? (
                                      <span className="mp-status-pill usda">
                                        {getUsdaFoodEmoji(meal.title)} USDA Database
                                      </span>
                                    ) : (
                                      <span className={`mp-status-pill ${meal.isDraft ? 'draft' : 'published'}`}>
                                        {meal.isDraft ? '🔒 Private Draft' : '🌟 Published'}
                                      </span>
                                    )}
                                    <span className="mp-servings-pill">
                                      🍽️ {isUsda ? meal.yields || '1 serving' : `${Number(meal.servings)} serving${Number(meal.servings) === 1 ? '' : 's'}`}
                                    </span>
                                  </div>

                                  {isUsda ? (
                                    <div className="mp-day-meal-title">
                                      {meal.title} <span className="mp-usda-breakdown-hint">View Nutrition &rarr;</span>
                                    </div>
                                  ) : (
                                    <div className="mp-day-meal-title-row">
                                      <Link to={`/recipe/${meal.recipeId}`} className="mp-day-meal-title">
                                        {meal.title}
                                      </Link>
                                      <button
                                        type="button"
                                        className="mp-day-usda-view-hint mp-day-recipe-nutrition-btn"
                                        onClick={() => setUsdaDetailMeal(meal)}
                                        title="View nutrition scaled to your planned servings"
                                      >
                                        View Nutrition →
                                      </button>
                                    </div>
                                  )}

                                  <div className="mp-day-meal-meta">
                                    {!isUsda && <span>By {meal.authorName}</span>}
                                    {!isUsda && <span>Prep {meal.prepTime}m • Cook {meal.cookTime}m</span>}
                                    {(mealCalories > 0 || mealFiber > 0) ? (
                                      <span>
                                        {mealCalories ? `${mealCalories} kcal • ${mealProtein}g P • ${mealCarbs}g C • ${mealFat}g F • ` : ''}
                                        {mealFiber}g Fiber
                                      </span>
                                    ) : null}
                                  </div>

                                  {addons.length > 0 && (
                                    <div className="mp-day-addons-block">
                                      <strong>Sauces, Sides &amp; Condiments Included:</strong>
                                      <div className="mp-card-addons-list">
                                        {addons.map((ad, idx) => {
                                          const adCal =
                                            ad.type === 'usda'
                                              ? Math.round(Number(ad.calories) || 0)
                                              : Math.round((Number(ad.calories) || 0) * (Number(ad.servings) || 1));
                                          const portion =
                                            ad.type === 'usda'
                                              ? `${ad.amount} ${ad.unit} (${ad.grams}g)`
                                              : `${ad.servings} serving${Number(ad.servings) === 1 ? '' : 's'}`;
                                          return (
                                            <span key={ad.id || idx} className="mp-card-addon-pill">
                                              {ad.title} — {portion} (+{adCal} kcal)
                                            </span>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}

                                  {meal.notes && <p className="mp-day-meal-notes">{meal.notes}</p>}

                                  <div className="mp-day-meal-actions">
                                    {!isUsda && (
                                      <Link to={`/recipe/${meal.recipeId}`} className="mp-action-link">
                                        Open Recipe
                                      </Link>
                                    )}
                                    <button
                                      type="button"
                                      className="mp-action-btn"
                                      onClick={() => openEditModal(meal, false)}
                                    >
                                      Edit / Move
                                    </button>
                                    <button
                                      type="button"
                                      className="mp-action-btn accent"
                                      onClick={() => openEditModal(meal, true)}
                                    >
                                      + Sauce / Side
                                    </button>
                                    <button
                                      type="button"
                                      className="mp-action-btn danger"
                                      onClick={() => handleDeleteEntry(meal.id)}
                                    >
                                      Remove
                                    </button>
                                  </div>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mp-nutrition-dashboard">
                <div className="mp-day-summary-bar">
                  <div className="mp-day-summary-count">
                    <strong>{dayEntries.length}</strong>{' '}
                    {dayEntries.length === 1 ? 'Meal Planned' : 'Meals Planned'}
                  </div>
                  <div className="mp-day-summary-kcal-badge">
                    🔥 {dayNutritionTotals.calories} kcal Daily Total
                  </div>
                </div>

                {dayEntries.length > 0 && (
                  <>
                    <div className="mp-macro-targets-meta mp-macro-targets-row">
                      {hasCustomWellnessTargets ? (
                        <span className="mp-targets-badge custom">
                          🎯 Using your personalized targets from your <Link to="/wellness">Wellness Profile</Link>
                        </span>
                      ) : (
                        <span className="mp-targets-badge default">
                          ℹ️ Standard 2,000 kcal targets. <Link to="/wellness">Set custom targets in Wellness Tools</Link> to tailor daily goals &amp; Emma.
                        </span>
                      )}
                      <button
                        type="button"
                        className="mp-micro-expand-btn"
                        onClick={toggleMacroGridView}
                        title="Switch between detailed cards and compact grid"
                      >
                        {macroGridView ? '📋 Detailed Cards' : '⊞ Compact Grid'}
                      </button>
                    </div>

                    <div className={`mp-macro-cards-grid ${macroGridView ? 'is-compact-grid' : ''}`}>
                      {Object.values(activeNutrientTargets).map((spec) => {
                        const val = Number(dayNutritionTotals[spec.key] || 0);
                        const pct = spec.target > 0 ? Math.round((val / spec.target) * 100) : 0;
                        const fillWidth = Math.min(100, pct);
                        return (
                          <button
                            key={spec.key}
                            type="button"
                            className="mp-macro-stat-card is-clickable"
                            onClick={() => openNutrientSourcesModal(spec, true)}
                            title={`Click to see which foods provide ${spec.label}`}
                          >
                            <div className="mp-macro-card-top">
                              <span>{spec.icon} {spec.label}</span>
                              <span className="mp-dv-pill">{pct}% DV</span>
                            </div>
                            <div className="mp-macro-card-val">
                              <strong>{val}</strong> {spec.unit}
                            </div>
                            <div className="mp-progress-track">
                              <div
                                className={`mp-progress-fill ${pct >= 80 ? 'high' : pct >= 40 ? 'mid' : ''}`}
                                style={{ width: `${fillWidth}%` }}
                              />
                            </div>
                            {!macroGridView && (
                              <span className="mp-target-sub">Target: {spec.target} {spec.unit}</span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="mp-micro-intake-section">
                      <div className="mp-micro-intake-header">
                        <h3>🧬 Daily Intake of Common Nutrients</h3>
                        <div className="mp-micro-header-actions">
                          {dayNutritionTotals.micros.length > 0 && (
                            <button
                              type="button"
                              className="mp-micro-expand-btn"
                              onClick={toggleMicroGridView}
                              title="Switch between detailed cards and compact grid"
                            >
                              {microGridView ? '📋 Detailed Cards' : '⊞ Compact Grid'}
                            </button>
                          )}
                          {dayNutritionTotals.micros.length > 8 && (
                            <button
                              type="button"
                              className="mp-micro-expand-btn"
                              onClick={() => setShowAllDailyMicros((prev) => !prev)}
                            >
                              {showAllDailyMicros
                                ? 'Show Top 8 Nutrients'
                                : `Show All ${dayNutritionTotals.micros.length} Nutrients`}
                            </button>
                          )}
                        </div>
                      </div>

                      {dayNutritionTotals.micros.length === 0 ? (
                        <p className="mp-micro-empty-note">
                          No detailed micronutrient entries found on today&apos;s scheduled recipes yet. Recipes with Masterpiece Nutrition Deep Dive will automatically populate vitamins &amp; minerals here.
                        </p>
                      ) : (
                        <div className={`mp-micro-grid ${microGridView ? 'is-compact-grid' : ''}`}>
                          {(showAllDailyMicros
                            ? dayNutritionTotals.micros
                            : dayNutritionTotals.micros.slice(0, 8)
                          ).map((micro) => (
                            <button
                              key={micro.key}
                              type="button"
                              className="mp-micro-card is-clickable"
                              onClick={() => openNutrientSourcesModal(micro, false)}
                              title={`Click to see which foods provide ${micro.name}`}
                            >
                              <div className="mp-micro-card-top">
                                <strong>{micro.name}</strong>
                                <span
                                  className={`mp-micro-dv-badge ${
                                    micro.dvPercent >= 75
                                      ? 'great'
                                      : micro.dvPercent >= 35
                                        ? 'good'
                                        : 'low'
                                  }`}
                                >
                                  {micro.dvPercent}% DV
                                </span>
                              </div>
                              <div className="mp-micro-amount">
                                {micro.amount} {micro.unit}
                                {!microGridView && micro.dvTarget ? ` / ${micro.dvTarget} ${micro.unit}` : ''}
                              </div>
                              <div className="mp-progress-track">
                                <div
                                  className={`mp-progress-fill ${
                                    micro.dvPercent >= 75 ? 'high' : micro.dvPercent >= 35 ? 'mid' : ''
                                  }`}
                                  style={{ width: `${Math.min(100, micro.dvPercent)}%` }}
                                />
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>

              <FitnessTrackerPanel
                selectedDate={anchorDate}
                activities={fitnessActivities}
                onActivityAdded={(act) => setFitnessActivities((prev) => [...prev, act])}
                onActivityDeleted={(id) =>
                  setFitnessActivities((prev) => prev.filter((a) => a.id !== id))
                }
                dailyIntakeCalories={dayNutritionTotals.calories}
              />
            </section>
          )}
        </>
      )}

      {/* ADD MEAL PICKER MODAL */}
      {pickerOpen && (
        <div
          className="mp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mp-picker-title"
          onClick={() => setPickerOpen(false)}
        >
          <div className="mp-modal-panel mp-picker-panel" onClick={(e) => e.stopPropagation()}>
            <div className="mp-modal-header">
              <h3 id="mp-picker-title">➕ Add Meal or Food to Plan</h3>
              <button
                type="button"
                className="mp-modal-close"
                onClick={() => setPickerOpen(false)}
                aria-label="Close recipe picker"
              >
                ✕
              </button>
            </div>

            {pickerError && (
              <div className="mp-error-banner" role="alert">
                {pickerError}
              </div>
            )}

            <div className="mp-entry-mode-tabs" role="tablist">
              <button
                type="button"
                className={pickerEntryMode === 'recipe' ? 'active' : ''}
                onClick={() => setPickerEntryMode('recipe')}
              >
                📖 Vault Recipe (+ Optional Sauces / Sides)
              </button>
              <button
                type="button"
                className={pickerEntryMode === 'usda' ? 'active' : ''}
                onClick={() => setPickerEntryMode('usda')}
              >
                🔍 USDA Food / Ingredient
              </button>
            </div>

            {pickerEntryMode === 'recipe' ? (
              <>
                <div className="mp-picker-filters">
                  <input
                    type="search"
                    className="mp-picker-search"
                    placeholder="Search published or draft recipes..."
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                  />
                  <div className="mp-picker-tabs">
                    <button
                      type="button"
                      className={pickerFilter === 'all' ? 'active' : ''}
                      onClick={() => setPickerFilter('all')}
                    >
                      All ({plannableRecipes.length})
                    </button>
                    <button
                      type="button"
                      className={pickerFilter === 'drafts' ? 'active' : ''}
                      onClick={() => setPickerFilter('drafts')}
                    >
                      🔒 My Drafts ({draftCount})
                    </button>
                    <button
                      type="button"
                      className={pickerFilter === 'favorites' ? 'active' : ''}
                      onClick={() => setPickerFilter('favorites')}
                    >
                      ❤️ Favorites
                    </button>
                    <button
                      type="button"
                      className={pickerFilter === 'published' ? 'active' : ''}
                      onClick={() => setPickerFilter('published')}
                    >
                      🌟 Published
                    </button>
                  </div>
                </div>

                <div className="mp-picker-recipes-list">
                  {recipesLoading ? (
                    <p className="mp-picker-status">Loading your recipes and community masterpieces...</p>
                  ) : filteredPickerRecipes.length === 0 ? (
                    <p className="mp-picker-status">No matching recipes found.</p>
                  ) : (
                    filteredPickerRecipes.map((rec) => {
                      const isSelected = selectedRecipe?.id === rec.id;
                      return (
                        <button
                          key={rec.id}
                          type="button"
                          className={`mp-picker-recipe-item ${isSelected ? 'selected' : ''}`}
                          onClick={() => setSelectedRecipe(rec)}
                        >
                          <img
                            src={resolveRecipeImageUrl(rec)}
                            alt={rec.title}
                            className="mp-picker-recipe-thumb"
                            onError={(e) => {
                              e.currentTarget.src = '/og-vault-preview.jpg';
                            }}
                          />
                          <div className="mp-picker-recipe-meta">
                            <div className="mp-picker-recipe-badges">
                              <span className={`mp-status-pill ${rec.isDraft ? 'draft' : 'published'}`}>
                                {rec.isDraft ? '🔒 My Draft' : '🌟 Published'}
                              </span>
                              {rec.isFavorited && <span className="mp-fav-pill">❤️</span>}
                            </div>
                            <strong>{rec.title}</strong>
                            <span>
                              By {rec.authorName}
                              {rec.calories ? ` • ${rec.calories} kcal` : ''}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            ) : (
              <div className="mp-picker-usda-panel">
                {pickerUsdaItem && (
                  <div className="mp-usda-selected-banner">
                    <span>
                      ✅ Selected: <strong>{pickerUsdaItem.title}</strong> — {pickerUsdaItem.amount} {pickerUsdaItem.unit} ({pickerUsdaItem.grams}g, {pickerUsdaItem.calories} kcal)
                    </span>
                    <button type="button" onClick={() => setPickerUsdaItem(null)}>
                      Change
                    </button>
                  </div>
                )}
                <UsdaFoodSearchPicker
                  actionLabel="Select This USDA Item"
                  onSelectFood={(item) => setPickerUsdaItem(item)}
                  autoFocusSearch
                />
              </div>
            )}

            <form className="mp-picker-schedule-form" onSubmit={handleAddFromPicker}>
              <div className="mp-schedule-grid">
                <label>
                  <span>Date</span>
                  <ThemedDateInput
                    value={pickerDate}
                    onChange={(e) => setPickerDate(e.target.value)}
                    aria-label="Meal date"
                  />
                </label>

                <label>
                  <span>Meal Slot</span>
                  <ThemedSelect
                    value={pickerSlot}
                    onChange={(e) => setPickerSlot(e.target.value)}
                    aria-label="Meal Slot"
                  >
                    {MEAL_SLOTS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.icon} {s.label}
                      </option>
                    ))}
                  </ThemedSelect>
                </label>

                {pickerEntryMode === 'recipe' && (
                  <label>
                    <span>Servings</span>
                    <input
                      type="number"
                      min="0.25"
                      max="20"
                      step="0.25"
                      value={pickerServings}
                      onChange={(e) => setPickerServings(e.target.value)}
                    />
                  </label>
                )}
              </div>

              <label className="mp-notes-label">
                <span>Notes (Optional)</span>
                <input
                  type="text"
                  maxLength={200}
                  placeholder="E.g., Marinate tofu the night before"
                  value={pickerNotes}
                  onChange={(e) => setPickerNotes(e.target.value)}
                />
              </label>

              {(selectedRecipe || pickerUsdaItem) && (
                <div className="mp-queue-add-row">
                  <button
                    type="button"
                    className="mp-queue-add-btn"
                    onClick={handleQueuePickerItem}
                    disabled={pickerSaving}
                  >
                    + Add Another Item (keep window open)
                  </button>
                </div>
              )}

              {pickerQueue.length > 0 && (
                <div className="mp-queue-tray" aria-label="Items staged to add">
                  <div className="mp-queue-tray-header">
                    <strong>Items to Add ({pickerQueue.length})</strong>
                    <span>All saved to this slot together</span>
                  </div>
                  <ul className="mp-queue-list">
                    {pickerQueue.map((item) => (
                      <li key={item.id} className="mp-queue-item">
                        <span className={`mp-queue-badge ${item.entry_type}`}>
                          {item.entry_type === 'usda' ? 'USDA' : 'Recipe'}
                        </span>
                        <div className="mp-queue-item-body">
                          <span className="mp-queue-item-title">{item.title}</span>
                          {item.metaLabel && (
                            <span className="mp-queue-item-meta">{item.metaLabel}</span>
                          )}
                        </div>
                        <button
                          type="button"
                          className="mp-queue-remove-btn"
                          onClick={() => handleRemoveQueuedItem(item.id)}
                          aria-label={`Remove ${item.title} from queue`}
                        >
                          ✕
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="mp-modal-footer">
                <button
                  type="button"
                  className="mp-cancel-btn"
                  onClick={() => setPickerOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="mp-save-btn"
                  disabled={
                    pickerSaving ||
                    (pickerQueue.length === 0 &&
                      (pickerEntryMode === 'recipe' ? !selectedRecipe : !pickerUsdaItem))
                  }
                >
                  {(() => {
                    if (pickerSaving) return 'Saving...';
                    const hasCurrent = pickerEntryMode === 'recipe' ? Boolean(selectedRecipe) : Boolean(pickerUsdaItem);
                    const total = pickerQueue.length + (hasCurrent ? 1 : 0);
                    if (total > 1) return `Add All ${total} Items to Plan`;
                    if (pickerQueue.length === 1 && !hasCurrent) return `Add "${pickerQueue[0].title}"`;
                    if (pickerEntryMode === 'usda') {
                      return pickerUsdaItem ? `Add "${pickerUsdaItem.title}"` : 'Select a USDA Item Above';
                    }
                    return selectedRecipe ? `Add "${selectedRecipe.title}"` : 'Select a Recipe Above';
                  })()}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT / MOVE MEAL MODAL */}
      {editingEntry && (
        <div
          className="mp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mp-edit-title"
          onClick={() => setEditingEntry(null)}
        >
          <div className="mp-modal-panel mp-edit-panel" onClick={(e) => e.stopPropagation()}>
            <div className="mp-modal-header">
              <h3 id="mp-edit-title">✏️ Edit Planned Meal &amp; Sauces/Sides</h3>
              <button
                type="button"
                className="mp-modal-close"
                onClick={() => setEditingEntry(null)}
                aria-label="Close edit meal modal"
              >
                ✕
              </button>
            </div>

            <div className="mp-edit-preview">
              {editingEntry.entryType === 'usda' ? (
                <div className="mp-day-meal-usda-thumb" aria-hidden="true">
                  {getUsdaFoodEmoji(editingEntry.title)}
                </div>
              ) : (
                <img
                  src={resolveRecipeImageUrl(editingEntry)}
                  alt={editingEntry.title}
                  className="mp-edit-preview-img"
                  onError={(e) => {
                    e.currentTarget.src = '/og-vault-preview.jpg';
                  }}
                />
              )}
              <div>
                <span className={`mp-status-pill ${editingEntry.entryType === 'usda' ? 'usda' : editingEntry.isDraft ? 'draft' : 'published'}`}>
                  {editingEntry.entryType === 'usda' ? `${getUsdaFoodEmoji(editingEntry.title)} USDA Item` : editingEntry.isDraft ? '🔒 My Private Draft' : '🌟 Published Recipe'}
                </span>
                <h4>{editingEntry.title}</h4>
                {editingEntry.entryType !== 'usda' && editingEntry.recipeId && (
                  <Link to={`/recipe/${editingEntry.recipeId}`} className="mp-edit-recipe-link">
                    Open Full Recipe &rarr;
                  </Link>
                )}
              </div>
            </div>

            <form onSubmit={handleSaveEdit} className="mp-edit-form">
              <div className="mp-schedule-grid">
                <label>
                  <span>Date</span>
                  <ThemedDateInput
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    aria-label="Edit meal date"
                  />
                </label>

                <label>
                  <span>Meal Slot</span>
                  <ThemedSelect
                    value={editSlot}
                    onChange={(e) => setEditSlot(e.target.value)}
                    aria-label="Edit meal slot"
                  >
                    {MEAL_SLOTS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.icon} {s.label}
                      </option>
                    ))}
                  </ThemedSelect>
                </label>

                {editingEntry.entryType !== 'usda' && (
                  <label>
                    <span>Servings</span>
                    <input
                      type="number"
                      min="0.25"
                      max="20"
                      step="0.25"
                      value={editServings}
                      onChange={(e) => setEditServings(e.target.value)}
                    />
                  </label>
                )}
              </div>

              <label className="mp-notes-label">
                <span>Notes</span>
                <input
                  type="text"
                  maxLength={200}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Optional prep or serving notes"
                />
              </label>

              {editingEntry.entryType !== 'usda' && (
                <MealPlanAddonsBuilder
                  addons={editAddons}
                  onChange={setEditAddons}
                  plannableRecipes={plannableRecipes}
                  defaultTab={editFocusAddons ? 'usda' : 'recipe'}
                />
              )}

              <div className="mp-modal-footer mp-edit-footer">
                <button
                  type="button"
                  className="mp-delete-btn"
                  onClick={() => handleDeleteEntry(editingEntry.id)}
                >
                  🗑️ Remove Meal
                </button>
                <div className="mp-edit-footer-right">
                  <button
                    type="button"
                    className="mp-cancel-btn"
                    onClick={() => setEditingEntry(null)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="mp-save-btn" disabled={editSaving}>
                    {editSaving ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* COPY / REPEAT DAY, WEEK, OR MONTH MODAL */}
      {copyModalOpen && (
        <div
          className="mp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mp-copy-title"
          onClick={() => setCopyModalOpen(false)}
        >
          <div className="mp-modal-panel mp-copy-panel" onClick={(e) => e.stopPropagation()}>
            <div className="mp-modal-header">
              <h3 id="mp-copy-title">🔁 Copy or Repeat Meal Plan</h3>
              <button
                type="button"
                className="mp-modal-close"
                onClick={() => setCopyModalOpen(false)}
                aria-label="Close copy modal"
              >
                ✕
              </button>
            </div>

            {copyError && <div className="mp-error-banner">{copyError}</div>}

            <div className="mp-entry-mode-tabs">
              <button
                type="button"
                className={copyMode === 'month' ? 'active' : ''}
                onClick={() => setCopyMode('month')}
              >
                📅 Month
              </button>
              <button
                type="button"
                className={copyMode === 'week' ? 'active' : ''}
                onClick={() => setCopyMode('week')}
              >
                🗓️ Week
              </button>
              <button
                type="button"
                className={copyMode === 'day' ? 'active' : ''}
                onClick={() => setCopyMode('day')}
              >
                🍽️ Day
              </button>
            </div>

            {copyMode === 'month' && (
              <div className="mp-copy-presets">
                <button
                  type="button"
                  className="mp-preset-btn"
                  disabled={copyBusy}
                  onClick={() => {
                    const prevM = shiftYearMonth(anchorDate.slice(0, 7), -1);
                    const currM = anchorDate.slice(0, 7);
                    executeCopyRange({
                      mode: 'month',
                      source_start: prevM,
                      target_start: currM,
                      overwrite: copyOverwrite,
                    });
                  }}
                >
                  ⚡ Copy Previous Month &rarr; This Month
                </button>
                <button
                  type="button"
                  className="mp-preset-btn"
                  disabled={copyBusy}
                  onClick={() => {
                    const currM = anchorDate.slice(0, 7);
                    const nextM = shiftYearMonth(currM, 1);
                    executeCopyRange({
                      mode: 'month',
                      source_start: currM,
                      target_start: nextM,
                      overwrite: copyOverwrite,
                    });
                  }}
                >
                  ⚡ Copy This Month &rarr; Next Month
                </button>
              </div>
            )}

            {copyMode === 'week' && (
              <div className="mp-copy-presets">
                <button
                  type="button"
                  className="mp-preset-btn"
                  disabled={copyBusy}
                  onClick={() => {
                    const w = getWeekStartEnd(anchorDate);
                    const prevStart = addDaysYMD(w.start, -7);
                    executeCopyRange({
                      mode: 'week',
                      source_start: prevStart,
                      source_end: addDaysYMD(prevStart, 6),
                      target_start: w.start,
                      overwrite: copyOverwrite,
                    });
                  }}
                >
                  ⚡ Copy Previous Week &rarr; This Week
                </button>
                <button
                  type="button"
                  className="mp-preset-btn"
                  disabled={copyBusy}
                  onClick={() => {
                    const w = getWeekStartEnd(anchorDate);
                    executeCopyRange({
                      mode: 'week',
                      source_start: w.start,
                      source_end: w.end,
                      target_start: addDaysYMD(w.start, 7),
                      overwrite: copyOverwrite,
                    });
                  }}
                >
                  ⚡ Copy This Week &rarr; Next Week
                </button>
              </div>
            )}

            <form onSubmit={handleCopySubmit} className="mp-edit-form">
              {copyMode === 'month' ? (
                <div className="mp-schedule-grid">
                  <label>
                    <span>Copy From Month</span>
                    <input
                      type="month"
                      value={copySourceMonth}
                      onChange={(e) => setCopySourceMonth(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    <span>Into Starting Month</span>
                    <input
                      type="month"
                      value={copyTargetMonth}
                      onChange={(e) => setCopyTargetMonth(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    <span>Repeat Months</span>
                    <input
                      type="number"
                      min="1"
                      max="6"
                      value={copyRepeatCount}
                      onChange={(e) => setCopyRepeatCount(e.target.value)}
                    />
                  </label>
                </div>
              ) : (
                <div className="mp-schedule-grid">
                  <label>
                    <span>{copyMode === 'week' ? 'Source Week Starting' : 'Copy From Date'}</span>
                    <ThemedDateInput
                      value={copySourceStart}
                      onChange={(e) => setCopySourceStart(e.target.value)}
                      aria-label="Source start date"
                    />
                  </label>
                  <label>
                    <span>{copyMode === 'week' ? 'Target Week Starting' : 'Target Start Date'}</span>
                    <ThemedDateInput
                      value={copyTargetStart}
                      onChange={(e) => setCopyTargetStart(e.target.value)}
                      aria-label="Target start date"
                    />
                  </label>
                  <label>
                    <span>{copyMode === 'week' ? 'Repeat Weeks' : 'Repeat Consecutive Days'}</span>
                    <input
                      type="number"
                      min="1"
                      max="12"
                      value={copyRepeatCount}
                      onChange={(e) => setCopyRepeatCount(e.target.value)}
                    />
                  </label>
                </div>
              )}

              <label className="mp-checkbox-row">
                <input
                  type="checkbox"
                  checked={copyOverwrite}
                  onChange={(e) => setCopyOverwrite(e.target.checked)}
                />
                <span>
                  Replace existing meals in target dates (unchecked = merge alongside existing meals)
                </span>
              </label>

              <p className="mp-copy-hint">
                💡 Tip: You can also drag any individual meal (or the <strong>⠿</strong> handle on a day) directly onto another date on the calendar!
              </p>

              <div className="mp-modal-footer">
                <button
                  type="button"
                  className="mp-cancel-btn"
                  onClick={() => setCopyModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="mp-save-btn" disabled={copyBusy}>
                  {copyBusy ? 'Copying...' : `Copy ${copyMode === 'month' ? 'Month' : copyMode === 'week' ? 'Week' : 'Day'}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SHARE MEAL PLAN MODAL */}
      {shareModalOpen && (
        <div
          className="mp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mp-share-title"
          onClick={() => setShareModalOpen(false)}
        >
          <div className="mp-modal-panel mp-share-panel" onClick={(e) => e.stopPropagation()}>
            <div className="mp-modal-header">
              <h3 id="mp-share-title">🔗 Share Your Meal Plan</h3>
              <button
                type="button"
                className="mp-modal-close"
                onClick={() => setShareModalOpen(false)}
                aria-label="Close share modal"
              >
                ✕
              </button>
            </div>

            {shareError && <div className="mp-error-banner">{shareError}</div>}

            {!shareResult ? (
              <form onSubmit={handleCreateShare} className="mp-edit-form">
                <div className="mp-entry-mode-tabs">
                  <button
                    type="button"
                    className={shareScope === 'day' ? 'active' : ''}
                    onClick={() => handleShareScopeChange('day')}
                  >
                    🍽️ Day Plan
                  </button>
                  <button
                    type="button"
                    className={shareScope === 'week' ? 'active' : ''}
                    onClick={() => handleShareScopeChange('week')}
                  >
                    🗓️ Week Plan
                  </button>
                  <button
                    type="button"
                    className={shareScope === 'month' ? 'active' : ''}
                    onClick={() => handleShareScopeChange('month')}
                  >
                    📅 Month Plan
                  </button>
                </div>

                <label className="mp-notes-label">
                  <span>
                    {shareScope === 'day'
                      ? 'Select Day to Share'
                      : shareScope === 'month'
                        ? 'Month Containing Date'
                        : 'Week Containing Date'}
                  </span>
                  <ThemedDateInput
                    value={shareDate}
                    onChange={(e) => handleShareDateChange(e.target.value)}
                    aria-label="Date to share"
                    required
                  />
                </label>

                {(() => {
                  const r = getShareRangeBounds(shareScope);
                  const countInRange = entries.filter(
                    (e) => e.planDate >= r.start && e.planDate <= r.end
                  ).length;
                  return (
                    <div className="mp-share-range-preview">
                      <span>📆 Range: <strong>{r.start}</strong>{r.end !== r.start ? ` to ${r.end}` : ''}</span>
                      <span>🍽️ <strong>{countInRange}</strong> planned meal{countInRange === 1 ? '' : 's'} ready to share</span>
                    </div>
                  );
                })()}

                <label className="mp-notes-label">
                  <span>Share Title</span>
                  <input
                    type="text"
                    maxLength={150}
                    value={shareTitle}
                    onChange={(e) => setShareTitle(e.target.value)}
                    required
                  />
                </label>

                <label className="mp-notes-label">
                  <span>Note for Friends &amp; Followers (Optional)</span>
                  <input
                    type="text"
                    maxLength={400}
                    placeholder="E.g., High-fiber whole-food week — all gluten-free & oil-free!"
                    value={shareDesc}
                    onChange={(e) => setShareDesc(e.target.value)}
                  />
                </label>

                <p className="mp-copy-hint">
                  Anyone with the link can view this plan on The Veggie Vault, and logged-in Vault users can click one button to copy it straight into their own Meal Planner!
                </p>

                <div className="mp-modal-footer">
                  <button
                    type="button"
                    className="mp-cancel-btn"
                    onClick={() => setShareModalOpen(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="mp-save-btn" disabled={shareBusy}>
                    {shareBusy ? 'Creating Share Link...' : 'Create Shareable Link'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="mp-share-success-box">
                <div className="mp-share-success-banner">
                  ✅ Share link ready! ({shareResult.entryCount} meals from {shareResult.startDate}
                  {shareResult.endDate !== shareResult.startDate ? ` to ${shareResult.endDate}` : ''})
                </div>

                <div className="mp-share-url-row">
                  <input
                    type="text"
                    readOnly
                    value={shareResult.shareUrl}
                    onClick={(e) => e.currentTarget.select()}
                  />
                  <button type="button" className="mp-save-btn" onClick={handleCopyShareUrl}>
                    {shareCopied ? '✓ Copied!' : '📋 Copy Link'}
                  </button>
                </div>

                <div className="mp-social-share-row">
                  <a
                    href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareResult.title + ' — Copy my WFPB meal plan on The Veggie Vault!')}&url=${encodeURIComponent(shareResult.shareUrl)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mp-social-btn"
                  >
                    𝕏 Post
                  </a>
                  <a
                    href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareResult.shareUrl)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mp-social-btn"
                  >
                    📘 Facebook
                  </a>
                  <a
                    href={`https://api.whatsapp.com/send?text=${encodeURIComponent(shareResult.title + ': ' + shareResult.shareUrl)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mp-social-btn"
                  >
                    💬 WhatsApp
                  </a>
                  <a
                    href={`https://www.reddit.com/submit?url=${encodeURIComponent(shareResult.shareUrl)}&title=${encodeURIComponent(shareResult.title)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mp-social-btn"
                  >
                    👽 Reddit
                  </a>
                  <a
                    href={`mailto:?subject=${encodeURIComponent(shareResult.title)}&body=${encodeURIComponent('Check out my plant-based meal plan on The Veggie Vault and copy it to your calendar:\n\n' + shareResult.shareUrl)}`}
                    className="mp-social-btn"
                  >
                    ✉️ Email
                  </a>
                  {typeof navigator !== 'undefined' && navigator.share && (
                    <button
                      type="button"
                      className="mp-social-btn"
                      onClick={() =>
                        navigator
                          .share({ title: shareResult.title, url: shareResult.shareUrl })
                          .catch(() => {})
                      }
                    >
                      📤 Share
                    </button>
                  )}
                </div>

                <div className="mp-modal-footer">
                  <Link to={`/meal-planner/shared/${shareResult.shareToken}`} className="mp-action-link">
                    Preview Shared Plan &rarr;
                  </Link>
                  <button
                    type="button"
                    className="mp-cancel-btn"
                    onClick={() => setShareModalOpen(false)}
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* USDA MEAL NUTRITIONAL BREAKDOWN MODAL */}
      {usdaDetailMeal && (() => {
        const detailNutrition = aggregateDailyNutrients([usdaDetailMeal], resolvedDetailsMap);
        const { calories, protein, carbs, fat, fiber } = detailNutrition;
        const microList = Array.isArray(detailNutrition.micros)
          ? [...detailNutrition.micros].sort((a, b) => (b.dvPercent || 0) - (a.dvPercent || 0))
          : [];
        const customGrams = Number(usdaDetailMeal.customItem?.grams) || 0;
        const slotMeta = getMealSlotMeta(usdaDetailMeal.mealSlot);

        return (
          <div
            className="mp-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="USDA Meal Nutritional Breakdown"
            onClick={(e) => {
              if (e.target === e.currentTarget) setUsdaDetailMeal(null);
            }}
          >
            <div className="mp-modal-panel mp-usda-detail-modal">
              <div className="mp-modal-header">
                <h3>
                  {usdaDetailMeal.entryType === 'usda'
                    ? getUsdaFoodEmoji(usdaDetailMeal.title)
                    : '🍽️'}{' '}
                  {usdaDetailMeal.title}
                </h3>
                <button
                  type="button"
                  className="mp-modal-close"
                  onClick={() => setUsdaDetailMeal(null)}
                  aria-label="Close modal"
                >
                  ✕
                </button>
              </div>

              <div className="mp-usda-detail-sub">
                <span>{slotMeta.icon} {slotMeta.label}</span>
                <span>•</span>
                <span>
                  {usdaDetailMeal.entryType === 'usda'
                    ? `🍽️ ${usdaDetailMeal.yields || '1 serving'}${customGrams > 0 ? ` (${customGrams}g)` : ''}`
                    : `🍽️ ${Number(usdaDetailMeal.servings)} serving${Number(usdaDetailMeal.servings) === 1 ? '' : 's'}`}
                </span>
              </div>

              {usdaDetailMeal.notes && (
                <p className="mp-day-meal-notes" style={{ marginBottom: '0.85rem' }}>
                  📝 {usdaDetailMeal.notes}
                </p>
              )}

              <div className="mp-usda-detail-macros-grid">
                <div className="mp-usda-detail-macro-box">
                  <span>🔥 Calories</span>
                  <strong>{calories} kcal</strong>
                </div>
                <div className="mp-usda-detail-macro-box">
                  <span>💪 Protein</span>
                  <strong>{protein}g</strong>
                </div>
                <div className="mp-usda-detail-macro-box">
                  <span>🥖 Carbs</span>
                  <strong>{carbs}g</strong>
                </div>
                <div className="mp-usda-detail-macro-box">
                  <span>🥑 Fat</span>
                  <strong>{fat}g</strong>
                </div>
                <div className="mp-usda-detail-macro-box">
                  <span>🌾 Fiber</span>
                  <strong>{fiber}g</strong>
                </div>
              </div>

              <div className="mp-usda-detail-micros">
                <h4>🧬 Vitamins &amp; Minerals Breakdown</h4>
                {microList.length === 0 ? (
                  <p className="mp-micro-empty-note">
                    No micronutrient breakdown recorded for this USDA entry.
                  </p>
                ) : (
                  <div className="mp-usda-detail-micros-grid">
                    {microList.map((m) => (
                      <div key={m.key || m.name} className="mp-usda-detail-micro-row">
                        <span className="mp-usda-detail-micro-name">{m.name}</span>
                        <span className="mp-usda-detail-micro-val">
                          {m.amount} {m.unit}
                          {m.dvPercent > 0 ? (
                            <em className="mp-usda-detail-micro-dv"> ({m.dvPercent}% DV)</em>
                          ) : null}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="mp-modal-footer">
                <button
                  type="button"
                  className="mp-action-btn"
                  onClick={() => {
                    const target = usdaDetailMeal;
                    setUsdaDetailMeal(null);
                    openEditModal(target, false);
                  }}
                >
                  Edit / Move
                </button>
                <button
                  type="button"
                  className="mp-cancel-btn"
                  onClick={() => setUsdaDetailMeal(null)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* NUTRIENT SOURCES MODAL (CLICKED MACRO OR MICRO) */}
      {nutrientSourceModal && (
        <div
          className="mp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Nutrient Food Sources"
          onClick={(e) => {
            if (e.target === e.currentTarget) setNutrientSourceModal(null);
          }}
        >
          <div className="mp-modal-panel mp-nutrient-source-modal">
            <div className="mp-modal-header">
              <h3>{nutrientSourceModal.label} Sources</h3>
              <button
                type="button"
                className="mp-modal-close"
                onClick={() => setNutrientSourceModal(null)}
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            <div className="mp-nutrient-source-summary">
              <span>
                Daily Total: <strong>{nutrientSourceModal.totalAmount} {nutrientSourceModal.unit}</strong>
                {nutrientSourceModal.targetAmount > 0
                  ? ` / ${nutrientSourceModal.targetAmount} ${nutrientSourceModal.unit}`
                  : ''}
              </span>
              {nutrientSourceModal.dvPct > 0 && (
                <span className="mp-dv-pill">{nutrientSourceModal.dvPct}% DV</span>
              )}
            </div>

            {nutrientSourceModal.sources.length === 0 ? (
              <p className="mp-micro-empty-note">
                None of today&apos;s scheduled foods contributed {nutrientSourceModal.label}.
              </p>
            ) : (
              <div className="mp-nutrient-source-list">
                {nutrientSourceModal.sources.map(({ meal, amount, sharePct, slotMeta }) => {
                  const isUsda = meal.entryType === 'usda';
                  return (
                    <div key={meal.id} className="mp-nutrient-source-row">
                      <div className="mp-nutrient-source-top">
                        <div className="mp-nutrient-source-title">
                          <span aria-hidden="true">
                            {isUsda ? getUsdaFoodEmoji(meal.title) : slotMeta.icon}
                          </span>
                          {!isUsda && meal.recipeId ? (
                            <Link
                              to={`/recipe/${meal.recipeId}`}
                              onClick={() => setNutrientSourceModal(null)}
                            >
                              {meal.title}
                            </Link>
                          ) : (
                            <strong>{meal.title}</strong>
                          )}
                        </div>
                        <span className="mp-nutrient-source-val">
                          {amount} {nutrientSourceModal.unit} ({sharePct}%)
                        </span>
                      </div>
                      <div className="mp-nutrient-source-meta">
                        <span>{slotMeta.label}</span>
                        <span>•</span>
                        <span>
                          {isUsda
                            ? meal.yields || '1 serving'
                            : `${Number(meal.servings)} serving${Number(meal.servings) === 1 ? '' : 's'}`}
                        </span>
                      </div>
                      <div className="mp-progress-track">
                        <div
                          className="mp-progress-fill high"
                          style={{ width: `${sharePct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mp-modal-footer">
              <button
                type="button"
                className="mp-cancel-btn"
                onClick={() => setNutrientSourceModal(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      <UsdaFoodExplorerModal
        isOpen={usdaExplorerOpen}
        onClose={() => setUsdaExplorerOpen(false)}
        defaultDate={anchorDate}
        onAddedToMealPlan={() => loadMealPlans()}
        hideMealPlannerLink
      />
    </div>
  );
}
