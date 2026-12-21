import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useParams, Link, useNavigate, useLocation } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import RecipeCard from '../components/RecipeCard';
import StoryCard from '../components/StoryCard';
import UserHoverFollow from '../components/UserHoverFollow';
import AchievementsSection from '../components/AchievementsSection';
import Paginator from '../components/Paginator';
import SEOHead from '../components/SEOHead';
import RecipeFilterToolbar from '../components/RecipeFilterToolbar';
import { filterRecipesList } from '../utils/recipeFilterUtils';
import { SITE_URL, cleanSeoText } from '../utils/seoUtils';
import { navigateToLogin } from '../utils/authRedirect';
import {
  isPushSupported,
  getPushStatus,
  enablePushNotifications,
  disablePushNotifications,
} from '../utils/devicePermissions';
import { getStoredTheme, applyTheme } from '../utils/themeUtils';
import { showAlert } from '../utils/alertModal';
import './Profile.css';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;
const STORIES_PER_PAGE = 6;

const isUserVariantRecipe = (recipe) =>
  Boolean(recipe?.isVariant || recipe?.parentRecipeId || recipe?.parent_recipe_id);

const COMMON_ALLERGENS = [
  'Peanuts',
  'Tree Nuts',
  'Soy',
  'Gluten / Wheat',
  'Sesame',
  'Coconut',
  'Corn',
  'Mustard',
  'Nightshades',
  'Legumes',
];

const COMMON_DIETARY_PREFERENCES = [
  'Low-Sodium',
  'No Mushrooms',
  'No Cilantro',
  'No Eggplant',
  'No Olives',
  'No Bell Peppers',
  'High-Protein',
  'High-Fiber',
  'Mild / Low-Spice',
  'Extra Spicy',
  'Quick 30-Min Meals',
  'Budget-Friendly',
];

const parseCommaTokens = (raw) =>
  String(raw || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const toggleCommaToken = (raw, token) => {
  const currentList = parseCommaTokens(raw);
  const exists = currentList.some((item) => item.toLowerCase() === token.toLowerCase());
  const nextList = exists
    ? currentList.filter((item) => item.toLowerCase() !== token.toLowerCase())
    : [...currentList, token];
  return nextList.join(', ');
};

const resolveAssetUrl = (path) => {
  if (!path) return null;
  if (path.startsWith('http') || path.startsWith('data:')) return path;
  return `${API_BASE_URL}${path}`;
};

export default function Profile() {
  const { identifier } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user: currentUser, updateUser, logoutContext } = useAuth();

  const [profile, setProfile] = useState(null);
  const [recipes, setRecipes] = useState([]);
  const [stories, setStories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'edit' | 'security'

  // Follow button state
  const [followBusy, setFollowBusy] = useState(false);
  const [followMsg, setFollowMsg] = useState('');

  // Edit profile form state
  const [profileForm, setProfileForm] = useState({
    username: '',
    display_name: '',
    location: '',
    pronouns: '',
    favorite_cuisine: '',
    dietary_focus: '',
    allergies: '',
    dietary_preferences: '',
    website_url: '',
    bio: '',
  });
  const [avatarPreview, setAvatarPreview] = useState(null);
  const [pendingAvatarBase64, setPendingAvatarBase64] = useState('');
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState({ type: '', text: '' });
  const [profileLinkCopied, setProfileLinkCopied] = useState(false);
  const [membershipPortalBusy, setMembershipPortalBusy] = useState(false);
  const followersSectionRef = useRef(null);
  const storiesSectionRef = useRef(null);
  const [storiesPage, setStoriesPage] = useState(1);
  const [showVisitorStories, setShowVisitorStories] = useState(false);

  // Delete account modal state
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    if (!showDeleteAccountModal) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !deletingAccount) {
        setShowDeleteAccountModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showDeleteAccountModal, deletingAccount]);

  const handleOpenDeleteModal = () => {
    setDeletePassword('');
    setDeleteConfirmed(false);
    setDeleteError('');
    setShowDeleteAccountModal(true);
  };

  const handleConfirmDeleteAccount = async (e) => {
    e.preventDefault();
    if (!deleteConfirmed) {
      setDeleteError('Please check the confirmation box to proceed.');
      return;
    }
    if (!deletePassword) {
      setDeleteError('Please enter your current password to verify.');
      return;
    }
    setDeletingAccount(true);
    setDeleteError('');
    try {
      const res = await api.deleteOwnAccount(deletePassword);
      if (res?.success) {
        setShowDeleteAccountModal(false);
        await logoutContext();
        showAlert('Your account and data have been permanently deleted. We hope to see you back in the Vault someday!');
        navigate('/');
      } else {
        setDeleteError(res?.message || 'Could not delete your account. Please try again.');
      }
    } catch (err) {
      setDeleteError(err?.message || 'Incorrect password or unable to delete account.');
    } finally {
      setDeletingAccount(false);
    }
  };
  const [followingList, setFollowingList] = useState([]);
  const [followingLoading, setFollowingLoading] = useState(false);

  const handleOpenFollowersSection = () => {
    setActiveTab('followers');
    setTimeout(() => {
      followersSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const handleOpenStoriesSection = () => {
    setStoriesPage(1);
    if (profile?.is_own_profile) {
      setActiveTab('stories');
    } else {
      setShowVisitorStories(true);
    }
    setTimeout(() => {
      storiesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };
  const [recipeKindFilter, setRecipeKindFilter] = useState('all'); // 'all' | 'originals' | 'variants'
  const [recipeSearchQuery, setRecipeSearchQuery] = useState('');
  const [recipeActiveFilters, setRecipeActiveFilters] = useState({
    glutenFree: false,
    oilFree: false,
    sugarFree: false,
  });
  const [recipeMinRating, setRecipeMinRating] = useState(0);
  const [defaultHomeFeed, setDefaultHomeFeed] = useState(() => {
    try {
      return window.localStorage.getItem('veggieVault_defaultHomeFeed') === 'stories' ? 'stories' : 'recipes';
    } catch {
      return 'recipes';
    }
  });
  const [homeFeedSavedMsg, setHomeFeedSavedMsg] = useState('');
  const [themeMode, setThemeMode] = useState(() => getStoredTheme());
  const [themeSavedMsg, setThemeSavedMsg] = useState('');
  const [recipeChecklistEnabled, setRecipeChecklistEnabled] = useState(() => {
    try {
      return window.localStorage.getItem('veggieVault_recipeChecklist') !== 'false';
    } catch {
      return true;
    }
  });
  const [checklistSavedMsg, setChecklistSavedMsg] = useState('');

  const handleChangeRecipeChecklist = (enabled) => {
    const next = Boolean(enabled);
    setRecipeChecklistEnabled(next);
    try {
      window.localStorage.setItem('veggieVault_recipeChecklist', next ? 'true' : 'false');
    } catch {
      // ignore storage errors
    }
    setChecklistSavedMsg('Saved!');
    setTimeout(() => setChecklistSavedMsg(''), 2000);
  };

  const handleChangeTheme = (nextTheme) => {
    const applied = applyTheme(nextTheme);
    setThemeMode(applied);
    setThemeSavedMsg(applied === 'dark' ? '✓ Dark mode enabled' : '✓ Light mode enabled');
    setTimeout(() => setThemeSavedMsg(''), 2500);
  };

  const handleChangeDefaultHomeFeed = (nextFeed) => {
    const normalized = nextFeed === 'stories' ? 'stories' : 'recipes';
    setDefaultHomeFeed(normalized);
    try {
      window.localStorage.setItem('veggieVault_defaultHomeFeed', normalized);
      const rawGrid = window.sessionStorage.getItem('veggieVault_homeGridState');
      if (rawGrid) {
        const parsed = JSON.parse(rawGrid);
        if (parsed && typeof parsed === 'object') {
          window.sessionStorage.setItem(
            'veggieVault_homeGridState',
            JSON.stringify({ ...parsed, feedType: normalized, currentPage: 1, endlessCount: 10 })
          );
        }
      }
    } catch {
      // Ignore storage errors
    }
    setHomeFeedSavedMsg(normalized === 'stories' ? '✓ Default set to Stories' : '✓ Default set to Recipes');
    setTimeout(() => setHomeFeedSavedMsg(''), 2500);
  };

  // Email change form state
  const [emailForm, setEmailForm] = useState({
    email: '',
    currentPassword: '',
  });
  const [savingEmail, setSavingEmail] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState({ type: '', text: '' });

  // Push notifications state
  const [pushStatus, setPushStatus] = useState({ supported: false, permission: 'default', subscribed: false });
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState({ type: '', text: '' });

  const loadDeviceSecurityState = useCallback(async () => {
    if (isPushSupported()) {
      const status = await getPushStatus();
      setPushStatus(status);
    } else {
      setPushStatus({ supported: false, permission: 'unsupported', subscribed: false });
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'security') {
      loadDeviceSecurityState();
    }
  }, [activeTab, loadDeviceSecurityState]);

  const handleTogglePush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushFeedback({ type: '', text: '' });
    try {
      if (pushStatus.subscribed) {
        const res = await disablePushNotifications();
        setPushFeedback({ type: 'success', text: res?.message || 'Push notifications disabled.' });
      } else {
        const res = await enablePushNotifications();
        setPushFeedback({ type: 'success', text: res?.message || 'Push notifications enabled on this device!' });
      }
      await loadDeviceSecurityState();
    } catch (err) {
      setPushFeedback({ type: 'error', text: err?.message || 'Could not update push notification settings.' });
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestPush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushFeedback({ type: '', text: '' });
    try {
      const res = await api.sendTestPush();
      setPushFeedback({
        type: res?.success ? 'success' : 'error',
        text: res?.message || 'Test notification dispatched.',
      });
    } catch (err) {
      setPushFeedback({ type: 'error', text: err?.message || 'Failed to send test notification.' });
    } finally {
      setPushBusy(false);
    }
  };

  // Password change form state
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState({ type: '', text: '' });

  const loadProfile = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const target = identifier || '';
      const data = await api.getUserProfile(target);
      if (!data?.success || !data?.profile) {
        throw new Error(data?.message || 'Unable to load profile.');
      }

      const p = data.profile;
      setProfile(p);
      setRecipes(Array.isArray(data.recipes) ? data.recipes : []);
      setStories(Array.isArray(data.stories) ? data.stories : []);

      setProfileForm({
        username: p.username || '',
        display_name: p.display_name || '',
        location: p.location || '',
        pronouns: p.pronouns || '',
        favorite_cuisine: p.favorite_cuisine || '',
        dietary_focus: p.dietary_focus || '',
        allergies: p.allergies || '',
        dietary_preferences: p.dietary_preferences || '',
        website_url: p.website_url || '',
        bio: p.bio || '',
      });
      setAvatarPreview(resolveAssetUrl(p.profile_image));
      setPendingAvatarBase64('');
      setRemoveAvatar(false);
      setEmailForm({ email: p.email || '', currentPassword: '' });

      if (p.is_own_profile) {
        setFollowingLoading(true);
        api.getFollowedUsers()
          .then((followData) => {
            setFollowingList(Array.isArray(followData?.following) ? followData.following : []);
          })
          .catch(() => {
            setFollowingList([]);
          })
          .finally(() => {
            setFollowingLoading(false);
          });
      } else {
        setFollowingList([]);
      }
    } catch (err) {
      setError(err.message || 'Chef profile could not be found.');
    } finally {
      setLoading(false);
    }
  }, [identifier]);

  useEffect(() => {
    setActiveTab('overview');
    setStoriesPage(1);
    setShowVisitorStories(false);
    setRecipeKindFilter('all');
    setFollowMsg('');
    setProfileFeedback({ type: '', text: '' });
    setEmailFeedback({ type: '', text: '' });
    setPasswordFeedback({ type: '', text: '' });
    loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    if (loading || !profile || location.hash !== '#achievements') return undefined;
    const rafId = window.requestAnimationFrame(() => {
      document.getElementById('achievements')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [loading, profile, location.hash]);

  const handleToggleFollow = async () => {
    if (!currentUser) {
      navigateToLogin(navigate, location);
      return;
    }
    if (!profile || followBusy) return;

    setFollowBusy(true);
    setFollowMsg('');
    try {
      const res = await api.toggleFollowUser(profile.id);
      if (res?.success) {
        setProfile((prev) => ({
          ...prev,
          is_following: res.isFollowing,
          follower_count: res.followerCount,
        }));
        setFollowMsg(res.message || '');
      }
    } catch (err) {
      setFollowMsg(err.message || 'Could not update follow status.');
    } finally {
      setFollowBusy(false);
    }
  };

  const handleAvatarChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setProfileFeedback({ type: 'error', text: 'Please select an image smaller than 5 MB.' });
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setPendingAvatarBase64(reader.result);
      setAvatarPreview(reader.result);
      setRemoveAvatar(false);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveAvatar = () => {
    setPendingAvatarBase64('');
    setAvatarPreview(null);
    setRemoveAvatar(true);
  };

  const activeAllergensList = useMemo(() => parseCommaTokens(profileForm.allergies), [profileForm.allergies]);
  const activePreferencesList = useMemo(
    () => parseCommaTokens(profileForm.dietary_preferences),
    [profileForm.dietary_preferences]
  );

  const handleToggleAllergen = (allergen) => {
    setProfileForm((prev) => ({
      ...prev,
      allergies: toggleCommaToken(prev.allergies, allergen),
    }));
  };

  const handleTogglePreference = (pref) => {
    setProfileForm((prev) => ({
      ...prev,
      dietary_preferences: toggleCommaToken(prev.dietary_preferences, pref),
    }));
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileFeedback({ type: '', text: '' });

    if (profileForm.username.trim().length < 3) {
      setProfileFeedback({ type: 'error', text: 'Username must be at least 3 characters.' });
      return;
    }

    setSavingProfile(true);
    try {
      const payload = {
        ...profileForm,
        username: profileForm.username.trim(),
        profile_image_base64: pendingAvatarBase64 || undefined,
        remove_avatar: removeAvatar,
      };
      const res = await api.updateUserProfile(payload);
      if (res?.success && res?.user) {
        updateUser(res.user);
        setProfile((prev) => ({
          ...prev,
          ...res.user,
          is_own_profile: true,
        }));
        setAvatarPreview(resolveAssetUrl(res.user.profile_image));
        setPendingAvatarBase64('');
        setRemoveAvatar(false);
        setProfileFeedback({ type: 'success', text: res.message || 'Profile updated successfully!' });
      }
    } catch (err) {
      setProfileFeedback({ type: 'error', text: err.message || 'Failed to save profile changes.' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleUpdateEmail = async (e) => {
    e.preventDefault();
    setEmailFeedback({ type: '', text: '' });

    if (!emailForm.email.trim() || !emailForm.currentPassword) {
      setEmailFeedback({ type: 'error', text: 'Please provide both a new email address and your current password.' });
      return;
    }

    setSavingEmail(true);
    try {
      const res = await api.updateUserEmail({
        email: emailForm.email.trim(),
        currentPassword: emailForm.currentPassword,
      });
      if (res?.success) {
        updateUser({ email: res.email });
        setProfile((prev) => ({ ...prev, email: res.email }));
        setEmailForm({ email: res.email, currentPassword: '' });
        setEmailFeedback({ type: 'success', text: res.message || 'Email updated successfully!' });
      }
    } catch (err) {
      setEmailFeedback({ type: 'error', text: err.message || 'Could not update email.' });
    } finally {
      setSavingEmail(false);
    }
  };

  const handleUpdatePassword = async (e) => {
    e.preventDefault();
    setPasswordFeedback({ type: '', text: '' });

    if (passwordForm.newPassword.length < 8) {
      setPasswordFeedback({ type: 'error', text: 'New password must be at least 8 characters long.' });
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordFeedback({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }

    setSavingPassword(true);
    try {
      const res = await api.updateUserPassword(passwordForm);
      if (res?.success) {
        setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
        setPasswordFeedback({ type: 'success', text: res.message || 'Password updated successfully!' });
      }
    } catch (err) {
      setPasswordFeedback({ type: 'error', text: err.message || 'Could not update password.' });
    } finally {
      setSavingPassword(false);
    }
  };

  const variantRecipesCount = useMemo(
    () => recipes.filter((r) => isUserVariantRecipe(r)).length,
    [recipes]
  );

  const originalRecipesCount = recipes.length - variantRecipesCount;

  const recipesByKind = useMemo(() => {
    if (recipeKindFilter === 'variants') {
      return recipes.filter((r) => isUserVariantRecipe(r));
    }
    if (recipeKindFilter === 'originals') {
      return recipes.filter((r) => !isUserVariantRecipe(r));
    }
    return recipes;
  }, [recipes, recipeKindFilter]);

  const filteredProfileRecipes = useMemo(
    () =>
      filterRecipesList(recipesByKind, {
        searchQuery: recipeSearchQuery,
        activeFilters: recipeActiveFilters,
        minRating: recipeMinRating,
      }),
    [recipesByKind, recipeSearchQuery, recipeActiveFilters, recipeMinRating]
  );

  const profileSeo = useMemo(() => {
    if (!profile) return null;
    const name = profile.display_name || profile.username || 'Chef Profile';
    const shareSlug = profile.username || profile.id;
    const path = shareSlug
      ? `/profile/${encodeURIComponent(shareSlug)}`
      : '/profile';
    const desc = cleanSeoText(
      profile.bio ||
        `Explore ${recipes.length} published whole-food plant-based recipes shared by ${name} on The Veggie Vault.`,
      160
    );
    const avatar = resolveAssetUrl(profile.profile_image);
    const ogCompositeImage =
      API_BASE_URL && (profile.username || shareSlug)
        ? `${API_BASE_URL.replace(/\/+$/, '')}/users/profile-og-image?identifier=${encodeURIComponent(profile.username || shareSlug)}`
        : undefined;
    return {
      title: `${name} (@${profile.username}) — Chef Profile`,
      description: desc,
      canonicalPath: path,
      ogType: 'profile',
      image: ogCompositeImage || avatar || undefined,
      noindex: !identifier && !shareSlug,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'ProfilePage',
        url: `${SITE_URL}${path}`,
        mainEntity: {
          '@type': 'Person',
          name,
          alternateName: `@${profile.username}`,
          description: desc,
          ...(avatar ? { image: avatar } : {}),
        },
      },
    };
  }, [profile, identifier, recipes.length]);

  if (loading) {
    return (
      <div className="profile-page-container">
        <div className="profile-loading-card">Loading chef profile...</div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="profile-page-container">
        <div className="profile-error-card">
          <h2>Chef Not Found</h2>
          <p>{error || 'We could not find that profile in the Vault.'}</p>
          <Link to="/" className="profile-back-btn">&larr; Back to Home Feed</Link>
        </div>
      </div>
    );
  }

  const displayTitle = profile.display_name || profile.username;
  const avatarSrc = resolveAssetUrl(profile.profile_image);
  const avatarInitial = (displayTitle || 'V').charAt(0).toUpperCase();
  const memberSince = profile.created_at
    ? new Date(profile.created_at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    : 'Recently joined';

  return (
    <div className="profile-page-container">
      {profileSeo && <SEOHead {...profileSeo} />}
      <div className="profile-top-nav">
        <Link to="/" className="profile-back-link">&larr; Back to Recipes</Link>
        {profile.is_own_profile && (
          <Link to="/favorites" className="profile-vault-link">Open My Vault &rarr;</Link>
        )}
      </div>

      {/* HERO PROFILE CARD */}
      <section className="profile-hero-card">
        <div className="profile-hero-main">
          <div className="profile-avatar-wrapper">
            {avatarSrc ? (
              <img src={avatarSrc} alt={`${displayTitle}'s avatar`} className="profile-avatar-img" />
            ) : (
              <div className="profile-avatar-fallback" aria-label={displayTitle}>
                {avatarInitial}
              </div>
            )}
          </div>

          <div className="profile-identity">
            <div className="profile-name-row">
              <h1>
                <UserHoverFollow
                  userId={profile.id}
                  username={profile.username}
                  displayName={displayTitle}
                >
                  {displayTitle}
                </UserHoverFollow>
              </h1>
              {profile.account_tier === 'premium' && (
                <span className="profile-tier-badge">✨ Premium Chef</span>
              )}
              {profile.pronouns && (
                <span className="profile-pronouns-pill">{profile.pronouns}</span>
              )}
            </div>

            <div className="profile-handle-row">
              <span className="profile-username">@{profile.username}</span>
              {profile.location && (
                <span className="profile-meta-chip">📍 {profile.location}</span>
              )}
              <span className="profile-meta-chip">📅 Joined {memberSince}</span>
              {profile.website_url && (
                <a
                  href={profile.website_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="profile-website-link"
                >
                  🔗 {profile.website_url.replace(/^https?:\/\//i, '')}
                </a>
              )}
            </div>

            <p className="profile-bio">
              {profile.bio || (profile.is_own_profile
                ? 'Tell the community about your plant-based kitchen! Click "Edit Profile" below to add your bio, location, and specialty.'
                : 'Whole-food plant-based explorer in The Veggie Vault.')}
            </p>

            {(profile.favorite_cuisine || profile.dietary_focus || (profile.is_own_profile && (profile.allergies || profile.dietary_preferences))) && (
              <div className="profile-tags-row">
                {profile.favorite_cuisine && (
                  <span className="profile-interest-tag">🥘 Favorite Cuisine: {profile.favorite_cuisine}</span>
                )}
                {profile.dietary_focus && (
                  <span className="profile-interest-tag">🌱 Dietary Focus: {profile.dietary_focus}</span>
                )}
                {profile.is_own_profile && profile.allergies && (
                  <span className="profile-interest-tag allergy-tag">🛡️ Allergies (Emma Auto-Avoids): {profile.allergies}</span>
                )}
                {profile.is_own_profile && profile.dietary_preferences && (
                  <span className="profile-interest-tag preference-tag">🥗 Preferences (Emma Applies): {profile.dietary_preferences}</span>
                )}
              </div>
            )}
          </div>

          <div className="profile-actions-col">
            <button
              type="button"
              onClick={async () => {
                const sharePath = `/profile/${encodeURIComponent(profile.username || profile.id)}`;
                const shareUrl = `${window.location.origin}${sharePath}`;
                try {
                  if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(shareUrl);
                  } else {
                    window.prompt('Copy this profile link:', shareUrl);
                  }
                  setProfileLinkCopied(true);
                  setTimeout(() => setProfileLinkCopied(false), 2500);
                } catch {
                  window.prompt('Copy this profile link:', shareUrl);
                }
              }}
              className="profile-share-btn"
              title="Copy a shareable link to this chef profile"
            >
              {profileLinkCopied ? '✓ Profile Link Copied!' : '🔗 Share Profile'}
            </button>

            {profile.is_own_profile && !currentUser?.is_admin && (
              profile.account_tier === 'premium' ? (
                <button
                  type="button"
                  disabled={membershipPortalBusy}
                  onClick={async () => {
                    setMembershipPortalBusy(true);
                    try {
                      const res = await api.createPortalSession();
                      if (res?.success && res.portalUrl) {
                        window.location.assign(res.portalUrl);
                        return;
                      }
                      navigate('/buy-tokens');
                    } catch (err) {
                      const msg = String(err?.message || '');
                      if (/no active stripe/i.test(msg)) {
                        navigate('/buy-tokens');
                      } else {
                        showAlert(msg || 'Could not open membership billing portal.');
                      }
                    } finally {
                      setMembershipPortalBusy(false);
                    }
                  }}
                  className="profile-share-btn"
                >
                  {membershipPortalBusy ? 'Opening Billing...' : 'Manage / Cancel Membership'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate('/buy-tokens')}
                  className="profile-share-btn"
                >
                  Upgrade to Premium
                </button>
              )
            )}

            {!profile.is_own_profile && (
              <button
                type="button"
                onClick={handleToggleFollow}
                disabled={followBusy}
                className={`profile-follow-btn ${profile.is_following ? 'following' : ''}`}
              >
                {followBusy
                  ? 'Updating...'
                  : (profile.is_following ? '✓ Following Chef' : `➕ Follow @${profile.username}`)}
              </button>
            )}
            {followMsg && <p className="follow-status-msg">{followMsg}</p>}
          </div>
        </div>

        <div className="profile-stats-bar">
          <div className="profile-stat">
            <strong>{recipes.length}</strong>
            <span>Published Masterpieces</span>
          </div>
          <div
            className="profile-stat clickable"
            onClick={handleOpenStoriesSection}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleOpenStoriesSection();
              }
            }}
            title={`Click to view recipe stories by ${displayTitle}`}
          >
            <strong>{stories.length}</strong>
            <span>Recipe Stories</span>
          </div>
          <div
            className={`profile-stat ${profile.is_own_profile ? 'clickable' : ''}`}
            onClick={profile.is_own_profile ? handleOpenFollowersSection : undefined}
            role={profile.is_own_profile ? 'button' : undefined}
            tabIndex={profile.is_own_profile ? 0 : undefined}
            onKeyDown={
              profile.is_own_profile
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenFollowersSection();
                    }
                  }
                : undefined
            }
            title={profile.is_own_profile ? 'Click to view your followers' : undefined}
          >
            <strong>{profile.follower_count ?? 0}</strong>
            <span>Followers</span>
          </div>
          <div className="profile-stat">
            <strong>{profile.following_count ?? 0}</strong>
            <span>Following</span>
          </div>
          {profile.is_own_profile && (
            <div className="profile-stat">
              <strong>{Number(Number(profile.generation_tokens ?? 0).toFixed(1))}</strong>
              <span>Emma Tokens</span>
              <Link to="/buy-tokens" className="profile-buy-tokens-link">
                + Buy More
              </Link>
            </div>
          )}
        </div>

        {profile.is_own_profile && (
          <div className="profile-tabs" role="tablist" aria-label="Profile navigation">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'overview'}
              className={`profile-tab-btn ${activeTab === 'overview' ? 'active' : ''}`}
              onClick={() => setActiveTab('overview')}
            >
              My Masterpieces ({recipes.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'stories'}
              className={`profile-tab-btn ${activeTab === 'stories' ? 'active' : ''}`}
              onClick={() => setActiveTab('stories')}
            >
              My Stories ({stories.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'achievements'}
              className={`profile-tab-btn ${activeTab === 'achievements' ? 'active' : ''}`}
              onClick={() => setActiveTab('achievements')}
            >
              Achievements
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'followers'}
              className={`profile-tab-btn ${activeTab === 'followers' ? 'active' : ''}`}
              onClick={() => setActiveTab('followers')}
            >
              Followers ({profile.follower_count ?? 0})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'following'}
              className={`profile-tab-btn ${activeTab === 'following' ? 'active' : ''}`}
              onClick={() => setActiveTab('following')}
            >
              Following ({profile.following_count ?? followingList.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'edit'}
              className={`profile-tab-btn ${activeTab === 'edit' ? 'active' : ''}`}
              onClick={() => setActiveTab('edit')}
            >
              Edit Profile
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'wellness'}
              className={`profile-tab-btn ${activeTab === 'wellness' ? 'active' : ''}`}
              onClick={() => setActiveTab('wellness')}
            >
              Wellness &amp; Targets
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'security'}
              className={`profile-tab-btn ${activeTab === 'security' ? 'active' : ''}`}
              onClick={() => setActiveTab('security')}
            >
              Email &amp; Password
            </button>
          </div>
        )}

        {(!profile.is_own_profile || activeTab === 'achievements') && (
          <AchievementsSection
            achievements={profile.achievements}
            ownerProfile={{
              id: profile.id,
              username: profile.username,
              displayName: displayTitle,
              profileImage: avatarSrc,
            }}
          />
        )}
      </section>

      {/* TAB 1: PUBLISHED RECIPES */}
      {(!profile.is_own_profile || activeTab === 'overview') && (
        <section className="profile-recipes-section">
          <h2 className="profile-section-heading">
            Published Recipes by {displayTitle}
          </h2>
          {recipes.length > 0 ? (
            <>
              <div className="profile-recipe-kind-tabs" role="group" aria-label="Filter by recipe type">
                <button
                  type="button"
                  className={`profile-kind-pill ${recipeKindFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setRecipeKindFilter('all')}
                  aria-pressed={recipeKindFilter === 'all'}
                >
                  All Recipes ({recipes.length})
                </button>
                <button
                  type="button"
                  className={`profile-kind-pill ${recipeKindFilter === 'originals' ? 'active' : ''}`}
                  onClick={() => setRecipeKindFilter('originals')}
                  aria-pressed={recipeKindFilter === 'originals'}
                >
                  Originals ({originalRecipesCount})
                </button>
                <button
                  type="button"
                  className={`profile-kind-pill ${recipeKindFilter === 'variants' ? 'active' : ''}`}
                  onClick={() => setRecipeKindFilter('variants')}
                  aria-pressed={recipeKindFilter === 'variants'}
                >
                  Variants ({variantRecipesCount})
                </button>
              </div>
              <RecipeFilterToolbar
                recipes={recipesByKind}
                filteredCount={filteredProfileRecipes.length}
                searchQuery={recipeSearchQuery}
                onSearchChange={setRecipeSearchQuery}
                activeFilters={recipeActiveFilters}
                onToggleFilter={(key) =>
                  setRecipeActiveFilters((prev) => ({ ...prev, [key]: !prev[key] }))
                }
                minRating={recipeMinRating}
                onRatingChange={setRecipeMinRating}
                onClearFilters={() => {
                  setRecipeKindFilter('all');
                  setRecipeSearchQuery('');
                  setRecipeActiveFilters({ glutenFree: false, oilFree: false, sugarFree: false });
                  setRecipeMinRating(0);
                }}
                placeholder="Search recipes by title, description, or ingredient..."
              />
              {filteredProfileRecipes.length > 0 ? (
                <div className="profile-recipes-grid">
                  {filteredProfileRecipes.map((recipe) => (
                    <RecipeCard key={recipe.id} recipe={recipe} />
                  ))}
                </div>
              ) : (
                <div className="profile-empty-recipes">
                  <p>
                    {recipeKindFilter === 'variants' && variantRecipesCount === 0
                      ? (profile.is_own_profile
                          ? 'You have not published any recipe variants yet.'
                          : `${displayTitle} has not published any recipe variants yet.`)
                      : 'No published recipes match your search or filters.'}
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className="profile-empty-recipes">
              <p>
                {profile.is_own_profile
                  ? 'You have not published any Masterpieces yet. Visit the Flavor Forge to craft and publish a recipe!'
                  : `${displayTitle} has not published any community Masterpieces yet.`}
              </p>
              {profile.is_own_profile && (
                <Link to="/engine" className="profile-cta-link">Open Emma&apos;s Flavor Forge</Link>
              )}
            </div>
          )}
        </section>
      )}

      {/* TAB / SECTION: PUBLISHED STORIES */}
      {((!profile.is_own_profile && (stories.length > 0 || showVisitorStories)) ||
        (profile.is_own_profile && activeTab === 'stories')) && (
        <section
          ref={storiesSectionRef}
          className="profile-recipes-section"
          aria-label={`Recipe stories by ${displayTitle}`}
        >
          <h2 className="profile-section-heading">
            📖 Recipe Stories by {displayTitle} ({stories.length})
          </h2>
          {stories.length > 0 ? (
            (() => {
              const totalStoryPages = Math.max(1, Math.ceil(stories.length / STORIES_PER_PAGE));
              const safeStoriesPage = Math.min(storiesPage, totalStoryPages);
              const startIdx = (safeStoriesPage - 1) * STORIES_PER_PAGE;
              const visibleStories = stories.slice(startIdx, startIdx + STORIES_PER_PAGE);
              return (
                <>
                  <div className="profile-recipes-grid">
                    {visibleStories.map((story) => (
                      <StoryCard key={story.id} story={story} showRecipeTag />
                    ))}
                  </div>
                  {stories.length > STORIES_PER_PAGE && (
                    <Paginator
                      totalItems={stories.length}
                      itemsPerPage={STORIES_PER_PAGE}
                      currentPage={safeStoriesPage}
                      onPageChange={(page) => {
                        setStoriesPage(page);
                        storiesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      scrollToTop={false}
                    />
                  )}
                </>
              );
            })()
          ) : (
            <div className="profile-empty-recipes">
              <p>
                {profile.is_own_profile
                  ? 'You haven\u2019t written any Recipe Stories yet. Visit any recipe page and click "Write a Story" to share your cooking experience!'
                  : `${displayTitle} has not published any Recipe Stories yet.`}
              </p>
            </div>
          )}
        </section>
      )}

      {/* TAB: FOLLOWERS (OWN PROFILE ONLY) */}
      {profile.is_own_profile && activeTab === 'followers' && (
        <section ref={followersSectionRef} className="profile-panel-card" aria-label="Your Followers">
          <h2>👥 Your Followers ({profile.follower_count ?? 0})</h2>
          <p className="profile-panel-subtitle">
            Chefs and community members following your Veggie Vault recipes.
          </p>

          {Array.isArray(profile.followers) && profile.followers.length > 0 ? (
            <div className="profile-followers-grid">
              {profile.followers.map((follower) => {
                const fAvatar = resolveAssetUrl(follower.profile_image);
                const fName = follower.display_name || follower.username;
                const fInitial = (fName || 'C').charAt(0).toUpperCase();
                return (
                  <Link
                    key={follower.id}
                    to={`/profile/${encodeURIComponent(follower.username || follower.id)}`}
                    className="profile-follower-card"
                  >
                    {fAvatar ? (
                      <img src={fAvatar} alt={fName} className="profile-follower-avatar" />
                    ) : (
                      <div className="profile-follower-avatar-fallback">{fInitial}</div>
                    )}
                    <div className="profile-follower-info">
                      <strong>{fName}</strong>
                      <span>@{follower.username}</span>
                      <small>
                        🍽️ {Number(follower.recipe_count || 0)}{' '}
                        {Number(follower.recipe_count || 0) === 1 ? 'Recipe' : 'Recipes'}
                        {follower.location ? ` · 📍 ${follower.location}` : ''}
                      </small>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="profile-empty-recipes">
              <p>You don&apos;t have any followers yet. Share your profile link or publish a Masterpiece to grow your following!</p>
            </div>
          )}
        </section>
      )}

      {/* TAB: FOLLOWING (OWN PROFILE ONLY) */}
      {profile.is_own_profile && activeTab === 'following' && (
        <section className="profile-panel-card" aria-label="Chefs You Follow">
          <h2>🤝 Chefs You Follow ({profile.following_count ?? followingList.length})</h2>
          <p className="profile-panel-subtitle">
            Chefs you follow — their recipes appear first in your Home feed.
          </p>

          {followingLoading ? (
            <div className="profile-empty-recipes">
              <p>Loading followed chefs...</p>
            </div>
          ) : followingList.length > 0 ? (
            <div className="profile-followers-grid">
              {followingList.map((chef) => {
                const cAvatar = resolveAssetUrl(chef.profile_image);
                const cName = chef.display_name || chef.username;
                const cInitial = (cName || 'C').charAt(0).toUpperCase();
                return (
                  <Link
                    key={chef.id}
                    to={`/profile/${encodeURIComponent(chef.username || chef.id)}`}
                    className="profile-follower-card"
                  >
                    {cAvatar ? (
                      <img src={cAvatar} alt={cName} className="profile-follower-avatar" />
                    ) : (
                      <div className="profile-follower-avatar-fallback">{cInitial}</div>
                    )}
                    <div className="profile-follower-info">
                      <strong>{cName}</strong>
                      <span>@{chef.username}</span>
                      <small>
                        🍽️ {Number(chef.recipe_count || 0)}{' '}
                        {Number(chef.recipe_count || 0) === 1 ? 'Recipe' : 'Recipes'}
                        {chef.location ? ` · 📍 ${chef.location}` : ''}
                      </small>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="profile-empty-recipes">
              <p>You aren&apos;t following any chefs yet. Explore the feed to discover plant-based creators!</p>
            </div>
          )}
        </section>
      )}

      {/* TAB 2: EDIT PROFILE */}
      {profile.is_own_profile && activeTab === 'edit' && (
        <section className="profile-panel-card">
          <h2>Edit Profile Information</h2>
          <p className="profile-panel-subtitle">
            Customize how other chefs see you across recipes, comments, and the community feed.
          </p>

          {profileFeedback.text && (
            <div className={`profile-alert ${profileFeedback.type}`}>
              {profileFeedback.text}
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="profile-edit-form">
            <div className="avatar-upload-box">
              <div className="avatar-preview-frame">
                {avatarPreview ? (
                  <img src={avatarPreview} alt="Avatar preview" className="profile-avatar-img" />
                ) : (
                  <div className="profile-avatar-fallback">{avatarInitial}</div>
                )}
              </div>
              <div className="avatar-upload-controls">
                <label className="avatar-file-label">
                  📸 Upload Profile Image
                  <input type="file" accept="image/*" onChange={handleAvatarChange} hidden />
                </label>
                {avatarPreview && (
                  <button type="button" onClick={handleRemoveAvatar} className="avatar-remove-btn">
                    Remove Photo
                  </button>
                )}
                <small>JPG, PNG, or WebP up to 5 MB.</small>
              </div>
            </div>

            <div className="profile-form-grid">
              <label className="profile-field">
                <span>Username *</span>
                <input
                  type="text"
                  value={profileForm.username}
                  onChange={(e) => setProfileForm((prev) => ({ ...prev, username: e.target.value }))}
                  minLength={3}
                  maxLength={50}
                  required
                />
              </label>

              <label className="profile-field">
                <span>Display Name</span>
                <input
                  type="text"
                  placeholder="e.g., Chef Emma Taylor"
                  value={profileForm.display_name}
                  onChange={(e) => setProfileForm((prev) => ({ ...prev, display_name: e.target.value }))}
                  maxLength={100}
                />
              </label>

              <label className="profile-field">
                <span>Location (City, State or Region)</span>
                <input
                  type="text"
                  placeholder="e.g., Austin, TX or Pacific Northwest"
                  value={profileForm.location}
                  onChange={(e) => setProfileForm((prev) => ({ ...prev, location: e.target.value }))}
                  maxLength={120}
                />
              </label>

              <label className="profile-field">
                <span>Pronouns</span>
                <input
                  type="text"
                  placeholder="e.g., she/her, he/him, they/them"
                  value={profileForm.pronouns}
                  onChange={(e) => setProfileForm((prev) => ({ ...prev, pronouns: e.target.value }))}
                  maxLength={50}
                />
              </label>

              <label className="profile-field">
                <span>Favorite Cuisine / Specialty</span>
                <input
                  type="text"
                  placeholder="e.g., Mediterranean Bowls, Oil-Free Baking"
                  value={profileForm.favorite_cuisine}
                  onChange={(e) => setProfileForm((prev) => ({ ...prev, favorite_cuisine: e.target.value }))}
                  maxLength={120}
                />
              </label>

              <label className="profile-field">
                <span>Dietary Focus</span>
                <input
                  type="text"
                  placeholder="e.g., 100% WFPB Oil-Free, Gluten-Free"
                  value={profileForm.dietary_focus}
                  onChange={(e) => setProfileForm((prev) => ({ ...prev, dietary_focus: e.target.value }))}
                  maxLength={120}
                />
              </label>
            </div>

            <div className="profile-allergies-box">
              <div className="profile-allergies-header">
                <span>🛡️ Allergies &amp; Food Sensitivities</span>
                <small>Emma will automatically exclude these ingredients and hidden derivatives whenever generating recipes or planning meals for you.</small>
              </div>
              <div className="profile-allergen-chips">
                {COMMON_ALLERGENS.map((allergen) => {
                  const isSelected = activeAllergensList.some(
                    (item) => item.toLowerCase() === allergen.toLowerCase()
                  );
                  return (
                    <button
                      key={allergen}
                      type="button"
                      className={`allergen-chip-btn ${isSelected ? 'selected' : ''}`}
                      onClick={() => handleToggleAllergen(allergen)}
                    >
                      {isSelected ? '✕ ' : '+ '}
                      {allergen}
                    </button>
                  );
                })}
              </div>
              <label className="profile-field full-width" style={{ marginBottom: 0 }}>
                <span>Saved Allergies (comma-separated, add any custom ones)</span>
                <input
                  type="text"
                  placeholder="e.g., Peanuts, Soy, Sesame, Kiwi, Cinnamon"
                  value={profileForm.allergies}
                  onChange={(e) => setProfileForm((prev) => ({ ...prev, allergies: e.target.value }))}
                />
              </label>
            </div>

            <div className="profile-preferences-box">
              <div className="profile-preferences-header">
                <span>🥗 Dietary Preferences &amp; Always Include / Exclude</span>
                <small>Tell Emma what to always favor or leave out (e.g., low-sodium, no mushrooms, extra garlic) so you never have to repeat it in every recipe prompt.</small>
              </div>
              <div className="profile-allergen-chips">
                {COMMON_DIETARY_PREFERENCES.map((pref) => {
                  const isSelected = activePreferencesList.some(
                    (item) => item.toLowerCase() === pref.toLowerCase()
                  );
                  return (
                    <button
                      key={pref}
                      type="button"
                      className={`preference-chip-btn ${isSelected ? 'selected' : ''}`}
                      onClick={() => handleTogglePreference(pref)}
                    >
                      {isSelected ? '✓ ' : '+ '}
                      {pref}
                    </button>
                  );
                })}
              </div>
              <label className="profile-field full-width" style={{ marginBottom: 0 }}>
                <span>Saved Dietary Preferences (comma-separated, add any custom rules)</span>
                <input
                  type="text"
                  placeholder="e.g., Low-Sodium, No Mushrooms, Always include leafy greens, Air fryer friendly"
                  value={profileForm.dietary_preferences}
                  onChange={(e) => setProfileForm((prev) => ({ ...prev, dietary_preferences: e.target.value }))}
                />
              </label>
            </div>

            <div className="profile-allergies-box">
              <div className="profile-allergies-header">
                <span>🏠 Default Home Screen Feed</span>
                <small>Choose whether the main Home screen opens to Recipes or community Recipe Stories by default.</small>
              </div>
              <div className="profile-default-feed-row">
                <button
                  type="button"
                  className={`profile-kind-pill ${defaultHomeFeed === 'recipes' ? 'active' : ''}`}
                  onClick={() => handleChangeDefaultHomeFeed('recipes')}
                  aria-pressed={defaultHomeFeed === 'recipes'}
                >
                  🍽️ Recipes
                </button>
                <button
                  type="button"
                  className={`profile-kind-pill ${defaultHomeFeed === 'stories' ? 'active' : ''}`}
                  onClick={() => handleChangeDefaultHomeFeed('stories')}
                  aria-pressed={defaultHomeFeed === 'stories'}
                >
                  📖 Stories
                </button>
                {homeFeedSavedMsg && (
                  <span className="profile-default-feed-saved">{homeFeedSavedMsg}</span>
                )}
              </div>
            </div>

            <div className="profile-allergies-box">
              <div className="profile-allergies-header">
                <span>🌗 Appearance Theme</span>
                <small>Switch between Light and Dark mode across The Veggie Vault on this device.</small>
              </div>
              <div className="profile-default-feed-row">
                <button
                  type="button"
                  className={`profile-kind-pill ${themeMode === 'light' ? 'active' : ''}`}
                  onClick={() => handleChangeTheme('light')}
                  aria-pressed={themeMode === 'light'}
                >
                  ☀️ Light
                </button>
                <button
                  type="button"
                  className={`profile-kind-pill ${themeMode === 'dark' ? 'active' : ''}`}
                  onClick={() => handleChangeTheme('dark')}
                  aria-pressed={themeMode === 'dark'}
                >
                  🌙 Dark
                </button>
                {themeSavedMsg && (
                  <span className="profile-default-feed-saved">{themeSavedMsg}</span>
                )}
              </div>
            </div>

            <div className="profile-allergies-box">
              <div className="profile-allergies-header">
                <span>☑️ Interactive Recipe Checklist</span>
                <small>Tap ingredient checkmarks or instruction step numbers on recipe pages to cross them off while cooking.</small>
              </div>
              <div className="profile-default-feed-row">
                <button
                  type="button"
                  className={`profile-kind-pill ${recipeChecklistEnabled ? 'active' : ''}`}
                  onClick={() => handleChangeRecipeChecklist(true)}
                  aria-pressed={recipeChecklistEnabled}
                >
                  ✅ Enabled
                </button>
                <button
                  type="button"
                  className={`profile-kind-pill ${!recipeChecklistEnabled ? 'active' : ''}`}
                  onClick={() => handleChangeRecipeChecklist(false)}
                  aria-pressed={!recipeChecklistEnabled}
                >
                  🚫 Disabled
                </button>
                {checklistSavedMsg && (
                  <span className="profile-default-feed-saved">{checklistSavedMsg}</span>
                )}
              </div>
            </div>

            <label className="profile-field full-width">
              <span>Website or Social Link</span>
              <input
                type="text"
                placeholder="https://yourkitchenblog.com"
                value={profileForm.website_url}
                onChange={(e) => setProfileForm((prev) => ({ ...prev, website_url: e.target.value }))}
                maxLength={255}
              />
            </label>

            <label className="profile-field full-width">
              <span>Chef Bio</span>
              <textarea
                rows={4}
                placeholder="Share your culinary story, favorite seasonal ingredients, and what inspires your meals..."
                value={profileForm.bio}
                onChange={(e) => setProfileForm((prev) => ({ ...prev, bio: e.target.value }))}
              />
            </label>

            <div className="profile-form-footer">
              <button type="submit" disabled={savingProfile} className="profile-save-btn">
                {savingProfile ? 'Saving Profile...' : '💾 Save Profile Changes'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* TAB 3: ACCOUNT SECURITY (EMAIL & PASSWORD) */}
      {profile.is_own_profile && activeTab === 'security' && (
        <div className="security-cards-grid">
          <section className="profile-panel-card">
            <h2>Change Email Address</h2>
            <p className="profile-panel-subtitle">
              Current email: <strong>{profile.email}</strong>
            </p>

            {emailFeedback.text && (
              <div className={`profile-alert ${emailFeedback.type}`}>
                {emailFeedback.text}
              </div>
            )}

            <form onSubmit={handleUpdateEmail} className="security-form">
              <label className="profile-field">
                <span>New Email Address</span>
                <input
                  type="email"
                  value={emailForm.email}
                  onChange={(e) => setEmailForm((prev) => ({ ...prev, email: e.target.value }))}
                  required
                />
              </label>

              <label className="profile-field">
                <span>Current Password (to confirm)</span>
                <input
                  type="password"
                  value={emailForm.currentPassword}
                  onChange={(e) => setEmailForm((prev) => ({ ...prev, currentPassword: e.target.value }))}
                  placeholder="Enter your current password"
                  required
                />
              </label>

              <button type="submit" disabled={savingEmail} className="profile-save-btn">
                {savingEmail ? 'Updating Email...' : '📧 Update Email Address'}
              </button>
            </form>
          </section>

          <section className="profile-panel-card">
            <h2>Change Password</h2>
            <p className="profile-panel-subtitle">
              Choose a strong password of at least 8 characters to keep your Vault safe.
            </p>

            {passwordFeedback.text && (
              <div className={`profile-alert ${passwordFeedback.type}`}>
                {passwordFeedback.text}
              </div>
            )}

            <form onSubmit={handleUpdatePassword} className="security-form">
              <label className="profile-field">
                <span>Current Password</span>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  value={passwordForm.currentPassword}
                  onChange={(e) => setPasswordForm((prev) => ({ ...prev, currentPassword: e.target.value }))}
                  required
                />
              </label>

              <label className="profile-field">
                <span>New Password</span>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  value={passwordForm.newPassword}
                  onChange={(e) => setPasswordForm((prev) => ({ ...prev, newPassword: e.target.value }))}
                  minLength={8}
                  required
                />
              </label>

              <label className="profile-field">
                <span>Confirm New Password</span>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  value={passwordForm.confirmPassword}
                  onChange={(e) => setPasswordForm((prev) => ({ ...prev, confirmPassword: e.target.value }))}
                  minLength={8}
                  required
                />
              </label>

              <label className="show-password-toggle">
                <input
                  type="checkbox"
                  checked={showPasswords}
                  onChange={(e) => setShowPasswords(e.target.checked)}
                />
                <span>Show passwords</span>
              </label>

              <button type="submit" disabled={savingPassword} className="profile-save-btn">
                {savingPassword ? 'Updating Password...' : '🔑 Update Password'}
              </button>
            </form>
          </section>

          <section className="profile-panel-card">
            <h2>🔔 Push Notifications</h2>
            <p className="profile-panel-subtitle">
              Get notified on your phone when someone comments on your recipe, creates a variant, or you unlock an achievement.
            </p>

            {pushFeedback.text && (
              <div className={`profile-alert ${pushFeedback.type}`}>
                {pushFeedback.text}
              </div>
            )}

            {!pushStatus.supported ? (
              <p className="profile-panel-subtitle" style={{ marginBottom: 0 }}>
                Push notifications require the installed PWA on iPhone/iPad (Share → Add to Home Screen) or a modern mobile/desktop browser over HTTPS.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div className="profile-push-status">
                  <strong>Status:</strong>{' '}
                  {pushStatus.subscribed
                    ? '✅ Enabled on this device'
                    : pushStatus.permission === 'denied'
                      ? '🚫 Blocked in browser/device settings'
                      : '⚪ Not enabled on this device'}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem' }}>
                  <button
                    type="button"
                    onClick={handleTogglePush}
                    disabled={pushBusy}
                    className="profile-save-btn"
                  >
                    {pushBusy
                      ? 'Updating...'
                      : (pushStatus.subscribed ? '🔕 Disable Push Notifications' : '🔔 Enable Push Notifications')}
                  </button>
                  {pushStatus.subscribed && (
                    <button
                      type="button"
                      onClick={handleSendTestPush}
                      disabled={pushBusy}
                      className="profile-secondary-btn"
                    >
                      📨 Send Test Notification
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          <section className="profile-panel-card profile-danger-card">
            <h2>⚠️ Delete Account</h2>
            <p className="profile-panel-subtitle">
              Permanently remove your Veggie Vault account along with your saved recipes, stories, meal plans, favorites, comments, saved chats, and remaining tokens.
            </p>
            {currentUser?.is_admin ? (
              <p className="profile-danger-note">
                Admin accounts are protected and cannot be self-deleted from profile settings.
              </p>
            ) : (
              <div>
                <button
                  type="button"
                  className="profile-danger-btn"
                  onClick={handleOpenDeleteModal}
                >
                  Delete My Account
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: WELLNESS & NUTRITION TARGETS */}
      {profile.is_own_profile && activeTab === 'wellness' && (
        <div className="profile-wellness-card animate-fade-in">
          <div className="profile-wellness-header">
            <div>
              <h2>🥗 My Wellness &amp; Nutrition Targets</h2>
              <p style={{ margin: '0.25rem 0 0', color: '#64748b', fontSize: '0.9rem' }}>
                These targets calibrate your daily intake progress in the Meal Planner and guide Emma when planning meals.
              </p>
            </div>
            <div className="profile-wellness-actions">
              <Link to="/wellness" className="profile-wellness-btn primary">
                ✏️ Open Wellness Calculators
              </Link>
              <Link to="/meal-planner" className="profile-wellness-btn secondary">
                📅 Open Meal Planner
              </Link>
            </div>
          </div>

          {(profile.calorie_target || profile.protein_target_g || profile.bmi || profile.tdee) ? (
            <>
              <div className="profile-wellness-grid">
                <div className="profile-wellness-chip">
                  <span className="chip-label">Daily Calorie Target</span>
                  <span className="chip-val">
                    {profile.calorie_target ? `${Number(profile.calorie_target).toLocaleString()} kcal` : 'Standard 2,000 kcal'}
                  </span>
                  <span className="chip-sub">Active daily calorie goal</span>
                </div>

                <div className="profile-wellness-chip">
                  <span className="chip-label">Target Protein</span>
                  <span className="chip-val">
                    {profile.protein_target_g ? `${profile.protein_target_g}g` : '50g'}
                  </span>
                  <span className="chip-sub">
                    {profile.macro_plan ? `Plan: ${profile.macro_plan}` : 'Standard baseline'}
                  </span>
                </div>

                <div className="profile-wellness-chip">
                  <span className="chip-label">Target Carbs</span>
                  <span className="chip-val">
                    {profile.carbs_target_g ? `${profile.carbs_target_g}g` : '275g'}
                  </span>
                  <span className="chip-sub">Clean plant-based fuel</span>
                </div>

                <div className="profile-wellness-chip">
                  <span className="chip-label">Target Fat</span>
                  <span className="chip-val">
                    {profile.fat_target_g ? `${profile.fat_target_g}g` : '78g'}
                  </span>
                  <span className="chip-sub">Nuts, seeds, avocado baseline</span>
                </div>

                <div className="profile-wellness-chip">
                  <span className="chip-label">Body Mass Index (BMI)</span>
                  <span className="chip-val">{profile.bmi || 'Not set'}</span>
                  <span className="chip-sub">
                    {profile.height_ft ? `${profile.height_ft}'${profile.height_in || 0}" | ${profile.weight_lbs || 0} lbs` : 'Body composition'}
                  </span>
                </div>

                <div className="profile-wellness-chip">
                  <span className="chip-label">Maintenance TDEE</span>
                  <span className="chip-val">
                    {profile.tdee ? `${Number(profile.tdee).toLocaleString()} kcal` : 'Not set'}
                  </span>
                  <span className="chip-sub">
                    {profile.bmr ? `BMR: ${Number(profile.bmr).toLocaleString()} kcal` : 'Daily expenditure'}
                  </span>
                </div>
              </div>

              <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '12px', padding: '1rem 1.25rem', color: '#166534', fontSize: '0.9rem' }}>
                ✨ <strong>Emma Synced:</strong> When chatting or using Live Audio on the Meal Planner, Emma directly references these exact caloric and macronutrient targets when recommending recipes or populating your week.
              </div>
            </>
          ) : (
            <div className="profile-wellness-empty">
              <p>
                You haven&apos;t saved your wellness calculations yet. Use our precision BMI, TDEE, and Macronutrient calculators to set personal targets for yourself and Emma!
              </p>
              <Link to="/wellness" className="profile-wellness-btn primary">
                🚀 Calculate &amp; Save My Targets Now
              </Link>
            </div>
          )}
        </div>
      )}

      {showDeleteAccountModal && (
        <div
          className="delete-account-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingAccount) {
              setShowDeleteAccountModal(false);
            }
          }}
        >
          <div className="delete-account-modal">
            <div className="delete-account-header">
              <div className="delete-account-header-content">
                <span className="delete-account-kicker">Permanent Action</span>
                <h3 id="delete-account-modal-title">Delete Your Account?</h3>
              </div>
              <button
                type="button"
                className="delete-account-close-btn"
                onClick={() => setShowDeleteAccountModal(false)}
                disabled={deletingAccount}
                aria-label="Close delete account warning"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleConfirmDeleteAccount} className="delete-account-body">
              <div className="delete-account-warning-box">
                <strong>Before you go — this cannot be undone.</strong>
                <p>Deleting your account permanently removes:</p>
                <ul>
                  <li>All of your recipes, variants, and published stories</li>
                  <li>Your meal plans, favorites, comments, and saved Emma chats</li>
                  <li>Any remaining Vault tokens and achievement progress</li>
                </ul>
                <p className="delete-account-sub-note">
                  If you have an active Premium subscription, please cancel it first via Manage Membership so you aren&apos;t billed again.
                </p>
              </div>

              <label className="delete-account-field">
                <span>Confirm your password</span>
                <input
                  type="password"
                  className="delete-account-input"
                  value={deletePassword}
                  onChange={(e) => {
                    setDeletePassword(e.target.value);
                    if (deleteError) setDeleteError('');
                  }}
                  placeholder="Enter your current password"
                  disabled={deletingAccount}
                  autoFocus
                  required
                />
              </label>

              <label className="delete-account-checkbox-row">
                <input
                  type="checkbox"
                  checked={deleteConfirmed}
                  onChange={(e) => {
                    setDeleteConfirmed(e.target.checked);
                    if (deleteError) setDeleteError('');
                  }}
                  disabled={deletingAccount}
                />
                <span>I understand that deleting my account is permanent and cannot be undone.</span>
              </label>

              {deleteError && (
                <div className="delete-account-error" role="alert">
                  {deleteError}
                </div>
              )}

              <div className="delete-account-footer">
                <button
                  type="button"
                  className="delete-account-cancel-btn"
                  onClick={() => setShowDeleteAccountModal(false)}
                  disabled={deletingAccount}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="delete-account-confirm-btn"
                  disabled={deletingAccount || !deleteConfirmed || !deletePassword}
                >
                  {deletingAccount ? 'Deleting...' : 'Permanently Delete'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
