import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import './ThemedDateInput.css';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const parseYmd = (ymd) => {
  if (!ymd || typeof ymd !== 'string') return new Date();
  const [y, m, d] = ymd.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d);
};

const toYmd = (dt) => {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatDisplayDate = (ymd) => {
  if (!ymd) return 'Select date';
  const dt = parseYmd(ymd);
  return dt.toLocaleDateString(undefined, { month: '2-digit', day: '2-digit', year: 'numeric' });
};

export default function ThemedDateInput({
  value,
  onChange,
  className = '',
  disabled = false,
  'aria-label': ariaLabel,
}) {
  const [open, setOpen] = useState(false);
  const initialDate = useMemo(() => parseYmd(value), [value]);
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());

  useEffect(() => {
    if (open) {
      const dt = parseYmd(value);
      setViewYear(dt.getFullYear());
      setViewMonth(dt.getMonth());
    }
  }, [open, value]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const calendarDays = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const startDow = first.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < startDow; i += 1) {
      cells.push(null);
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push(toYmd(new Date(viewYear, viewMonth, day)));
    }
    return cells;
  }, [viewYear, viewMonth]);

  const todayYmd = toYmd(new Date());

  const shiftMonth = (delta) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const pickDate = (ymd) => {
    setOpen(false);
    if (onChange) {
      onChange({ target: { value: ymd } });
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel || 'Select date'}
        className={`vv-themed-date-trigger ${className}`}
        onClick={() => !disabled && setOpen(true)}
      >
        <span>{formatDisplayDate(value)}</span>
        <span aria-hidden="true">📅</span>
      </button>

      {open &&
        createPortal(
          <div
            className="vv-themed-picker-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpen(false);
            }}
          >
            <div
              className="vv-themed-date-dialog"
              role="dialog"
              aria-modal="true"
              aria-label={ariaLabel || 'Choose date'}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="vv-themed-date-header">
                <button
                  type="button"
                  className="vv-themed-date-nav"
                  onClick={() => shiftMonth(-1)}
                  aria-label="Previous month"
                >
                  ‹
                </button>
                <strong>
                  {MONTHS[viewMonth]} {viewYear}
                </strong>
                <button
                  type="button"
                  className="vv-themed-date-nav"
                  onClick={() => shiftMonth(1)}
                  aria-label="Next month"
                >
                  ›
                </button>
              </div>

              <div className="vv-themed-date-weekdays">
                {WEEKDAYS.map((w) => (
                  <span key={w}>{w}</span>
                ))}
              </div>

              <div className="vv-themed-date-grid">
                {calendarDays.map((ymd, idx) => {
                  if (!ymd) return <span key={`empty-${idx}`} />;
                  const dayNum = parseInt(ymd.slice(-2), 10);
                  const isSelected = ymd === value;
                  const isToday = ymd === todayYmd;
                  return (
                    <button
                      key={ymd}
                      type="button"
                      className={`vv-themed-date-cell ${isSelected ? 'selected' : ''} ${isToday ? 'today' : ''}`}
                      onClick={() => pickDate(ymd)}
                    >
                      {dayNum}
                    </button>
                  );
                })}
              </div>

              <div className="vv-themed-date-footer">
                <button
                  type="button"
                  className="vv-themed-date-today-btn"
                  onClick={() => pickDate(todayYmd)}
                >
                  Today
                </button>
                <button
                  type="button"
                  className="vv-themed-date-close-btn"
                  onClick={() => setOpen(false)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
