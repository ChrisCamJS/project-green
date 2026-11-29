import React, { useEffect } from 'react';
import SocialStudio from './SocialStudio';
import './SocialStudio.css';

export default function SocialStudioModal({ isOpen, onClose, recipe, onNotify = null }) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !recipe) return null;

  return (
    <div
      className="social-studio-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="social-studio-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="social-studio-modal-dialog">
        <div className="social-studio-modal-header">
          <div>
            <h3 id="social-studio-modal-title" className="social-studio-modal-title">
              📣 Social Studio
            </h3>
            <p className="social-studio-modal-subtitle">
              Tap any card, hashtag, or caption to copy, or download the dish photo.
            </p>
          </div>
          <button
            type="button"
            className="social-studio-modal-close"
            onClick={onClose}
            aria-label="Close Social Studio"
          >
            ✕
          </button>
        </div>

        <div className="social-studio-modal-body">
          <SocialStudio recipe={recipe} onNotify={onNotify} />
        </div>
      </div>
    </div>
  );
}
