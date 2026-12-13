const listeners = new Set();

export function subscribeAlertModal(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Displays a styled, theme-aware clickable modal instead of browser alert().
 * Resolves when the user closes or acknowledges the modal.
 */
export function showAlert(message, options = {}) {
  const text = String(message ?? '').trim();
  if (!text) return Promise.resolve();

  const normalized =
    typeof options === 'string' ? { title: options } : options || {};

  let variant = normalized.variant;
  if (!variant) {
    if (/^(brilliant|smashing|welcome|saved|published|updated|success)/i.test(text)) {
      variant = 'success';
    } else if (/could not|failed|unable|pear-shaped|error|invalid|please log in|cheeky/i.test(text)) {
      variant = 'error';
    } else {
      variant = 'info';
    }
  }

  return new Promise((resolve) => {
    const payload = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      message: text,
      title:
        normalized.title ||
        (variant === 'success'
          ? 'The Veggie Vault'
          : variant === 'error'
            ? 'Heads Up'
            : 'Notice'),
      variant,
      okLabel: normalized.okLabel || 'OK',
      cancelLabel: normalized.cancelLabel || null,
      isConfirm: Boolean(normalized.isConfirm),
      resolve,
    };

    if (listeners.size === 0) {
      resolve(normalized.isConfirm ? false : undefined);
      return;
    }

    listeners.forEach((fn) => fn(payload));
  });
}

/**
 * Displays a styled, theme-aware confirmation modal instead of browser window.confirm().
 * Resolves true if user clicks the primary button, false otherwise.
 */
export function showConfirm(message, options = {}) {
  const normalized =
    typeof options === 'string' ? { title: options } : options || {};
  return showAlert(message, {
    ...normalized,
    isConfirm: true,
    okLabel: normalized.okLabel || 'Confirm',
    cancelLabel: normalized.cancelLabel || 'Cancel',
  });
}
