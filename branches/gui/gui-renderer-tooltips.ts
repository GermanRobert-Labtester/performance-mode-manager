// Smart tooltip wiring extracted from gui-renderer.
import { storageGet } from './storage.js';
import { positionTooltipSmart as positionTooltipSmartFn } from './controllers/gui-tooltip.js';

export interface TooltipHost {
  tooltipAbort: AbortController | null;
  tooltips: Record<string, HTMLElement>;
  positionTooltipSmart(item: HTMLElement, tooltip: HTMLElement, overlayMode: boolean): void;
}

export function setupSmartTooltips(host: TooltipHost): void {
  host.tooltipAbort?.abort();
  host.tooltipAbort = new AbortController();
  const { signal } = host.tooltipAbort;

  const smartPositioning = storageGet('tooltipSmartPositioning', 'true') !== 'false';
  const overlayMode = storageGet('tooltipOverlayMode', 'false') === 'true';

  host.tooltips = {};
  document.querySelectorAll<HTMLElement>('.service-tooltip').forEach(tooltip => {
    const serviceName = tooltip.dataset.tooltipFor;
    if (serviceName) host.tooltips[serviceName] = tooltip;
  });

  document.querySelectorAll<HTMLElement>('.service-item').forEach(item => {
    const serviceName = item.dataset.serviceName;
    if (!serviceName) return;
    const tooltip = host.tooltips[serviceName];
    if (!tooltip) return;

    let tooltipTimeout: ReturnType<typeof setTimeout> | null = null;
    const clearTooltipTimeout = (): void => {
      if (tooltipTimeout !== null) {
        clearTimeout(tooltipTimeout);
        tooltipTimeout = null;
      }
    };

    item.addEventListener('mouseenter', () => {
      clearTooltipTimeout();
      tooltipTimeout = setTimeout(() => {
        tooltipTimeout = null;
        if (smartPositioning) {
          host.positionTooltipSmart(item, tooltip, overlayMode);
        } else {
          tooltip.classList.add('bottom', 'visible');
          tooltip.classList.remove('top', 'smart-overlay');
        }
      }, 300);
    }, { signal });

    item.addEventListener('mouseleave', () => {
      clearTooltipTimeout();
      tooltip.classList.remove('visible', 'bottom', 'top', 'smart-overlay');
    }, { signal });
  });
}

export function positionTooltipSmart(
  item: HTMLElement,
  tooltip: HTMLElement,
  overlayMode: boolean,
): void {
  positionTooltipSmartFn(item, tooltip, overlayMode);
}
