// Shared modal behavior: Escape closes, Tab remains within the dialog, and the
// invoking control receives focus when the dialog is dismissed.
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Re-exported from shared so backend intelligence modules can use the same
// text-alternative helper without importing renderer code (dependency
// direction: gui → shared, never shared → gui).
export { chartAccessibleSummary } from '../shared/ui/a11y-text.js';

export function trapFocus(
  dialog: HTMLElement,
  onClose: () => void,
  opener: Element | null = document.activeElement,
): () => void {
  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => !el.hidden);
    if (!focusable.length) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };
  dialog.addEventListener('keydown', onKeydown);
  return () => {
    dialog.removeEventListener('keydown', onKeydown);
    if (opener?.isConnected && opener instanceof HTMLElement) opener.focus();
  };
}
