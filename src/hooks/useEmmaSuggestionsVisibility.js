import { useState, useEffect, useCallback } from 'react';

const STORAGE_KEY = 'vv_show_emma_suggestions';
const SYNC_EVENT = 'vv-emma-suggestions-changed';

const readStoredVisibility = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
};

export function useEmmaSuggestionsVisibility() {
  const [showSuggestions, setShowSuggestions] = useState(readStoredVisibility);

  useEffect(() => {
    const handleSync = (e) => {
      if (typeof e?.detail === 'boolean') {
        setShowSuggestions(e.detail);
      } else {
        setShowSuggestions(readStoredVisibility());
      }
    };
    window.addEventListener(SYNC_EVENT, handleSync);
    return () => window.removeEventListener(SYNC_EVENT, handleSync);
  }, []);

  const toggleSuggestions = useCallback(() => {
    setShowSuggestions((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage failures
      }
      window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: next }));
      return next;
    });
  }, []);

  return [showSuggestions, toggleSuggestions];
}
