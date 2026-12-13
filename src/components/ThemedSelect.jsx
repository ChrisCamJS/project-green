import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import './ThemedSelect.css';

function extractOptions(children) {
  const list = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === 'option') {
      const val = child.props.value !== undefined ? String(child.props.value) : String(child.props.children ?? '');
      const label =
        typeof child.props.children === 'string' || typeof child.props.children === 'number'
          ? String(child.props.children)
          : React.Children.toArray(child.props.children)
              .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : ''))
              .join('');
      list.push({
        value: val,
        label: label || val,
        disabled: Boolean(child.props.disabled),
      });
    } else if (child.type === 'optgroup') {
      const groupLabel = child.props.label;
      if (groupLabel) {
        list.push({ isGroup: true, label: String(groupLabel) });
      }
      list.push(...extractOptions(child.props.children));
    } else if (child.props?.children) {
      list.push(...extractOptions(child.props.children));
    }
  });
  return list;
}

export default function ThemedSelect({
  value,
  onChange,
  children,
  className = '',
  disabled = false,
  id,
  'aria-label': ariaLabel,
  title,
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);

  const options = useMemo(() => extractOptions(children), [children]);
  const selectedOption = useMemo(
    () => options.find((o) => !o.isGroup && String(o.value) === String(value ?? '')) || options.find((o) => !o.isGroup),
    [options, value]
  );

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const handleSelect = (opt) => {
    if (opt.disabled) return;
    setOpen(false);
    if (onChange) {
      onChange({ target: { value: opt.value } });
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={title}
        className={`vv-themed-select-trigger ${className}`}
        onClick={() => !disabled && setOpen(true)}
      >
        <span className="vv-themed-select-label">{selectedOption ? selectedOption.label : ''}</span>
        <span className="vv-themed-select-chevron" aria-hidden="true">▾</span>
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
              className="vv-themed-select-dialog"
              role="listbox"
              aria-label={ariaLabel || 'Select option'}
              onClick={(e) => e.stopPropagation()}
            >
              {ariaLabel && (
                <div className="vv-themed-picker-head">
                  <span>{ariaLabel}</span>
                  <button
                    type="button"
                    className="vv-themed-picker-close"
                    onClick={() => setOpen(false)}
                    aria-label="Close"
                  >
                    ✕
                  </button>
                </div>
              )}
              <div className="vv-themed-select-options">
                {options.map((opt, idx) => {
                  if (opt.isGroup) {
                    return (
                      <div key={`grp-${idx}-${opt.label}`} className="vv-themed-select-group">
                        {opt.label}
                      </div>
                    );
                  }
                  const isSelected = String(opt.value) === String(value ?? '');
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      className={`vv-themed-select-option ${isSelected ? 'selected' : ''}`}
                      onClick={() => handleSelect(opt)}
                    >
                      <span>{opt.label}</span>
                      {isSelected && <span className="vv-themed-select-check" aria-hidden="true">✓</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
