import React, { useEffect, useRef, useState } from 'react';
import { subscribeAlertModal } from '../utils/alertModal';
import './AlertModal.css';

export default function AlertModal() {
  const [queue, setQueue] = useState([]);
  const okBtnRef = useRef(null);

  useEffect(() => {
    return subscribeAlertModal((item) => {
      setQueue((prev) => [...prev, item]);
    });
  }, []);

  const current = queue[0] || null;

  const handleConfirm = () => {
    if (!current) return;
    current.resolve?.(current.isConfirm ? true : undefined);
    setQueue((prev) => prev.slice(1));
  };

  const handleClose = () => {
    if (!current) return;
    current.resolve?.(current.isConfirm ? false : undefined);
    setQueue((prev) => prev.slice(1));
  };

  useEffect(() => {
    if (!current) return undefined;
    okBtnRef.current?.focus();

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  if (!current) return null;

  const icon =
    current.variant === 'premium'
      ? '👑'
      : current.variant === 'success'
        ? '✅'
        : current.variant === 'error'
          ? '⚠️'
          : 'ℹ️';

  return (
    <div
      className="vault-alert-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vault-alert-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className={`vault-alert-card ${current.variant}`}>
        <div className="vault-alert-header">
          <h3 id="vault-alert-modal-title" className="vault-alert-title">
            <span aria-hidden="true">{icon}</span>
            <span>{current.title}</span>
          </h3>
          <button
            type="button"
            className="vault-alert-close"
            onClick={handleClose}
            aria-label="Close notice"
          >
            ✕
          </button>
        </div>
        <p className="vault-alert-message">{current.message}</p>
        <div className="vault-alert-actions">
          {current.isConfirm && (
            <button
              type="button"
              className="vault-alert-cancel-btn"
              onClick={handleClose}
            >
              {current.cancelLabel || 'Cancel'}
            </button>
          )}
          <button
            ref={okBtnRef}
            type="button"
            className="vault-alert-ok-btn"
            onClick={handleConfirm}
          >
            {current.okLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
