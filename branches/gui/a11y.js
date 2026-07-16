// Shared modal behavior: Escape closes, Tab remains within the dialog, and the
// invoking control receives focus when the dialog is dismissed.
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Text alternative for sparkline/bar charts (screen readers).
 */
export function chartAccessibleSummary({
  label,
  value,
  unit = '',
  trend = 'stable',
  threshold = null,
} = {}) {
  const valueText = value == null ? 'unknown' : `${value}${unit}`;
  const thresholdText = threshold == null ? '' : `, threshold: ${threshold}${unit}`;
  return `${label}: ${valueText}, trend: ${trend}${thresholdText}`;
}

export function trapFocus(dialog, onClose, opener = document.activeElement) {
  const onKeydown = event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...dialog.querySelectorAll(FOCUSABLE)].filter(el => !el.hidden);
    if (!focusable.length) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };
  dialog.addEventListener('keydown', onKeydown);
  return () => {
    dialog.removeEventListener('keydown', onKeydown);
    if (opener?.isConnected) opener.focus();
  };
}
