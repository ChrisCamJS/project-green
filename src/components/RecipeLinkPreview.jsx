import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { resolveRecipeImageUrl } from '../utils/mealPlanUtils';
import './RecipeLinkPreview.css';

const recipePreviewCache = new Map();
const inFlightRequests = new Map();

const fetchRecipePreview = (recipeId) => {
  const key = String(recipeId);
  if (recipePreviewCache.has(key)) {
    return Promise.resolve(recipePreviewCache.get(key));
  }
  if (inFlightRequests.has(key)) {
    return inFlightRequests.get(key);
  }
  const req = api
    .getRecipesById(key)
    .then((data) => {
      if (data && !data.error) {
        recipePreviewCache.set(key, data);
        return data;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      inFlightRequests.delete(key);
    });
  inFlightRequests.set(key, req);
  return req;
};

const computePopoverPosition = (clientX, clientY) => {
  const cardWidth = 290;
  const cardHeight = 96;
  const margin = 12;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;

  let left = clientX - cardWidth / 2;
  left = Math.max(margin, Math.min(left, vw - cardWidth - margin));

  let top = clientY + 14;
  if (top + cardHeight + margin > vh) {
    top = Math.max(margin, clientY - cardHeight - 12);
  }

  return { left, top };
};

export default function RecipeLinkWithPreview({ to, recipeId, children, style, ...props }) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ left: 0, top: 0 });
  const [recipe, setRecipe] = useState(() => recipePreviewCache.get(String(recipeId)) || null);
  const [loading, setLoading] = useState(false);
  const closeTimerRef = useRef(null);

  const clearCloseTimer = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearCloseTimer();
  }, []);

  const handleOpen = (clientX, clientY) => {
    clearCloseTimer();
    setCoords(computePopoverPosition(clientX, clientY));
    setOpen(true);

    const cached = recipePreviewCache.get(String(recipeId));
    if (cached) {
      setRecipe(cached);
      return;
    }

    setLoading(true);
    fetchRecipePreview(recipeId).then((data) => {
      if (data) setRecipe(data);
      setLoading(false);
    });
  };

  const scheduleClose = () => {
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      setOpen(false);
    }, 180);
  };

  const totalMins =
    recipe ? (Number(recipe.prep_time_mins || 0) + Number(recipe.cook_time_mins || 0)) : 0;
  const kcal = recipe?.macros?.calories ?? recipe?.calories ?? null;
  const authorName = recipe?.author_display_name || recipe?.author_name || recipe?.authorName || '';

  return (
    <>
      <Link
        to={to}
        style={style}
        onMouseEnter={(e) => handleOpen(e.clientX, e.clientY)}
        onMouseLeave={scheduleClose}
        onClick={() => {
          clearCloseTimer();
          setOpen(false);
        }}
        {...props}
      >
        {children}
      </Link>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <Link
            to={to}
            className="recipe-link-preview-card"
            style={{ left: `${coords.left}px`, top: `${coords.top}px` }}
            onMouseEnter={clearCloseTimer}
            onMouseLeave={scheduleClose}
            onClick={() => setOpen(false)}
          >
            {loading && !recipe ? (
              <span className="recipe-link-preview-loading">Loading recipe preview...</span>
            ) : recipe ? (
              <>
                <img
                  src={resolveRecipeImageUrl(recipe)}
                  alt={recipe.title || 'Recipe preview'}
                  className="recipe-link-preview-thumb"
                  onError={(e) => {
                    e.currentTarget.src = '/og-vault-preview.jpg';
                  }}
                />
                <div className="recipe-link-preview-body">
                  <span className="recipe-link-preview-title">{recipe.title}</span>
                  <span className="recipe-link-preview-meta">
                    {[
                      authorName ? `By ${authorName}` : null,
                      totalMins > 0 ? `⏱ ${totalMins}m` : null,
                      kcal ? `🔥 ${Math.round(Number(kcal))} kcal` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'The Veggie Vault Recipe'}
                  </span>
                  <span className="recipe-link-preview-cta">View Recipe →</span>
                </div>
              </>
            ) : (
              <span className="recipe-link-preview-loading">View Recipe →</span>
            )}
          </Link>,
          document.body
        )}
    </>
  );
}
