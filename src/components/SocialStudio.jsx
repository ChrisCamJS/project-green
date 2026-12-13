import React, { useMemo, useState } from 'react';
import { buildSocialKit, downloadRecipeImage } from '../utils/socialStudioUtils';
import ThemedSelect from './ThemedSelect';
import './SocialStudio.css';

const PLATFORMS = [
  { id: 'instagram', label: '📸 Instagram', hint: 'Engaging caption + full hashtag block' },
  { id: 'facebook', label: '📘 Facebook', hint: 'Conversational post + direct clickable recipe link' },
  { id: 'x', label: '𝕏 X / Twitter', hint: 'Concise post sized for 280 characters' },
  { id: 'pinterest', label: '📌 Pinterest', hint: 'Search-friendly pin description + link' },
  { id: 'tiktok', label: '🎵 TikTok / Reels', hint: 'Short hook + caption for video posts' },
];

export default function SocialStudio({
  recipe,
  recipes = null,
  selectedRecipeId = '',
  onSelectRecipe = null,
  isLoadingRecipe = false,
  onNotify = null,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activePlatform, setActivePlatform] = useState('instagram');
  const [copiedKey, setCopiedKey] = useState('');
  const [isDownloading, setIsDownloading] = useState(false);

  const filteredRecipes = useMemo(() => {
    if (!Array.isArray(recipes)) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return recipes;
    return recipes.filter(
      (r) =>
        String(r.title || '').toLowerCase().includes(q) ||
        String(r.id || '').includes(q)
    );
  }, [recipes, searchQuery]);

  const kit = useMemo(() => buildSocialKit(recipe), [recipe]);

  const copyText = async (key, text, label = 'Copied to clipboard') => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (onNotify) onNotify(`${label}!`, 'success');
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? '' : prev));
      }, 1800);
    } catch {
      if (onNotify) onNotify('Unable to copy automatically — please select and copy manually.', 'error');
    }
  };

  const handleDownloadImage = async () => {
    if (!kit?.imageUrl || isDownloading) return;
    setIsDownloading(true);
    try {
      const result = await downloadRecipeImage(kit.imageUrl, kit.title);
      if (onNotify) {
        onNotify(
          result.method === 'download'
            ? 'Recipe image download started!'
            : 'Opened high-res image in a new tab to save.',
          'success'
        );
      }
    } finally {
      setIsDownloading(false);
    }
  };

  const activePlatformMeta = PLATFORMS.find((p) => p.id === activePlatform) || PLATFORMS[0];
  const activeCaption = kit?.platforms?.[activePlatform] || '';

  return (
    <div className="social-studio">
      {Array.isArray(recipes) && onSelectRecipe && (
        <div className="social-studio-picker">
          <input
            type="search"
            className="social-studio-search-input"
            placeholder="Filter recipes by title or #ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Filter recipes"
          />
          <ThemedSelect
            className="social-studio-select"
            value={selectedRecipeId || ''}
            onChange={(e) => onSelectRecipe(e.target.value)}
            aria-label="Select recipe for Social Studio"
          >
            <option value="">-- Choose a recipe from the database --</option>
            {filteredRecipes.map((r) => (
              <option key={r.id} value={r.id}>
                #{r.id} — {r.title}
              </option>
            ))}
          </ThemedSelect>
          <span className="social-studio-count">
            {filteredRecipes.length} {filteredRecipes.length === 1 ? 'recipe' : 'recipes'}
          </span>
        </div>
      )}

      {isLoadingRecipe && (
        <div className="social-studio-loading">
          Spinning up social kit from recipe details...
        </div>
      )}

      {!isLoadingRecipe && !kit && (
        <div className="social-studio-loading">
          Select a recipe above to instantly generate its title, description, hashtags, captions, and downloadable photo.
        </div>
      )}

      {!isLoadingRecipe && kit && (
        <>
          <div className="social-studio-hero">
            <div className="social-studio-image-col">
              <div className="social-studio-image-wrap">
                <img
                  src={kit.imageUrl}
                  alt={kit.title}
                  className="social-studio-image"
                />
              </div>
              <button
                type="button"
                className="social-studio-download-btn"
                onClick={handleDownloadImage}
                disabled={isDownloading}
              >
                {isDownloading ? '⏳ Preparing...' : '⬇ Download Image'}
              </button>
            </div>

            <div className="social-studio-meta-col">
              <div className="social-studio-badges">
                {kit.dietaryLabels.map((label) => (
                  <span key={label} className="social-studio-badge">
                    🌿 {label}
                  </span>
                ))}
                {kit.totalMins > 0 && (
                  <span className="social-studio-badge neutral">⏱️ {kit.totalMins} mins</span>
                )}
                {kit.yieldsText && (
                  <span className="social-studio-badge neutral">🍽️ {kit.yieldsText}</span>
                )}
                {kit.calories > 0 && (
                  <span className="social-studio-badge neutral">🔥 ~{kit.calories} kcal</span>
                )}
              </div>

              <button
                type="button"
                className={`social-studio-copy-card ${copiedKey === 'title' ? 'copied' : ''}`}
                onClick={() => copyText('title', kit.title, 'Title copied')}
              >
                <div className="social-studio-card-head">
                  <span className="social-studio-card-label">Title (Tap to Copy)</span>
                  <span className="social-studio-copy-pill">
                    {copiedKey === 'title' ? '✓ Copied!' : '📋 Copy'}
                  </span>
                </div>
                <div className="social-studio-card-value title-value">{kit.title}</div>
              </button>

              <button
                type="button"
                className={`social-studio-copy-card ${copiedKey === 'description' ? 'copied' : ''}`}
                onClick={() => copyText('description', kit.description, 'Description copied')}
              >
                <div className="social-studio-card-head">
                  <span className="social-studio-card-label">Description (Tap to Copy)</span>
                  <span className="social-studio-copy-pill">
                    {copiedKey === 'description' ? '✓ Copied!' : '📋 Copy'}
                  </span>
                </div>
                <div className="social-studio-card-value">{kit.description}</div>
              </button>

              <button
                type="button"
                className={`social-studio-copy-card ${copiedKey === 'url' ? 'copied' : ''}`}
                onClick={() => copyText('url', kit.shareUrl, 'Recipe link copied')}
              >
                <div className="social-studio-card-head">
                  <span className="social-studio-card-label">Share URL (Tap to Copy)</span>
                  <span className="social-studio-copy-pill">
                    {copiedKey === 'url' ? '✓ Copied!' : '🔗 Copy Link'}
                  </span>
                </div>
                <div className="social-studio-card-value mono">{kit.shareUrl}</div>
              </button>
            </div>
          </div>

          <section className="social-studio-section">
            <div className="social-studio-section-head">
              <h4>#️⃣ Relevant Hashtags (Tap any tag or copy all)</h4>
              <button
                type="button"
                className={`social-studio-action-btn ${copiedKey === 'hashtags' ? 'copied' : ''}`}
                onClick={() => copyText('hashtags', kit.hashtagsText, 'All hashtags copied')}
              >
                {copiedKey === 'hashtags' ? '✓ All Hashtags Copied' : `📋 Copy All (${kit.hashtags.length})`}
              </button>
            </div>
            <div className="social-studio-hashtag-cloud">
              {kit.hashtags.map((tag) => {
                const chipKey = `tag-${tag}`;
                return (
                  <button
                    key={tag}
                    type="button"
                    className={`social-studio-hashtag-chip ${copiedKey === chipKey ? 'copied' : ''}`}
                    onClick={() => copyText(chipKey, tag, `${tag} copied`)}
                    title={`Tap to copy ${tag}`}
                  >
                    {copiedKey === chipKey ? `✓ ${tag}` : tag}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="social-studio-section">
            <div className="social-studio-section-head">
              <h4>📣 Ready-to-Post Platform Captions</h4>
              <button
                type="button"
                className={`social-studio-action-btn ${copiedKey === `caption-${activePlatform}` ? 'copied' : ''}`}
                onClick={() =>
                  copyText(
                    `caption-${activePlatform}`,
                    activeCaption,
                    `${activePlatformMeta.label} caption copied`
                  )
                }
              >
                {copiedKey === `caption-${activePlatform}` ? '✓ Caption Copied!' : '📋 Copy Caption'}
              </button>
            </div>

            <div className="social-studio-platform-tabs" role="tablist" aria-label="Social platforms">
              {PLATFORMS.map((platform) => (
                <button
                  key={platform.id}
                  type="button"
                  role="tab"
                  aria-selected={activePlatform === platform.id}
                  className={`social-studio-platform-tab ${activePlatform === platform.id ? 'active' : ''}`}
                  onClick={() => setActivePlatform(platform.id)}
                >
                  {platform.label}
                </button>
              ))}
            </div>

            <div
              role="button"
              tabIndex={0}
              className={`social-studio-caption-box ${copiedKey === `caption-${activePlatform}` ? 'copied' : ''}`}
              onClick={() =>
                copyText(
                  `caption-${activePlatform}`,
                  activeCaption,
                  `${activePlatformMeta.label} caption copied`
                )
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  copyText(
                    `caption-${activePlatform}`,
                    activeCaption,
                    `${activePlatformMeta.label} caption copied`
                  );
                }
              }}
              title="Click or tap anywhere on this caption to copy"
            >
              {activeCaption}
            </div>

            <div className="social-studio-caption-footer">
              <span>{activePlatformMeta.hint}</span>
              <span>
                {activeCaption.length} chars
                {activePlatform === 'x' ? ' (280 max)' : ''}
              </span>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
