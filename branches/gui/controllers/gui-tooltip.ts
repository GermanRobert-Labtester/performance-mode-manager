// Smart tooltip positioning extracted from gui-renderer.

function clearTooltipGeometry(tooltip: HTMLElement): void {
  for (const property of ['width', 'left', 'top', 'bottom', 'max-height', 'overflow-y']) {
    tooltip.style.removeProperty(property);
  }
}

function chooseTooltipPosition(
  spaceAbove: number,
  spaceBelow: number,
  tooltipHeight: number,
  overlayMode: boolean,
): { position: 'top' | 'bottom'; useOverlay: boolean; shrinkWidth: boolean } {
  if (spaceBelow >= tooltipHeight) {
    return { position: 'bottom', useOverlay: false, shrinkWidth: false };
  }
  if (spaceAbove >= tooltipHeight) {
    return { position: 'top', useOverlay: false, shrinkWidth: false };
  }
  const position = spaceAbove > spaceBelow ? 'top' : 'bottom';
  if (overlayMode) return { position, useOverlay: true, shrinkWidth: false };
  return { position, useOverlay: false, shrinkWidth: true };
}

function applyOverlayPosition(
  tooltip: HTMLElement,
  itemRect: DOMRect,
  tooltipRect: DOMRect,
  position: 'top' | 'bottom',
): void {
  const viewportHeight = window.innerHeight;
  const viewportWidth = window.innerWidth;
  const centerX = itemRect.left + itemRect.width / 2;
  const width = Math.min(tooltipRect.width || 400, viewportWidth - 16);
  const left = Math.min(viewportWidth - width - 8, Math.max(8, centerX - width / 2));
  const height = Math.min(tooltipRect.height, viewportHeight - 16);
  const top = position === 'top'
    ? Math.max(8, itemRect.top - height - 10)
    : Math.min(viewportHeight - height - 8, itemRect.bottom + 10);
  tooltip.classList.add('smart-overlay');
  tooltip.style.width = `${width}px`;
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${Math.max(8, top)}px`;
  tooltip.style.maxHeight = `${height}px`;
  tooltip.style.overflowY = 'auto';
}

export function positionTooltipSmart(item: HTMLElement, tooltip: HTMLElement, overlayMode: boolean): void {
  const itemRect = item.getBoundingClientRect();
  clearTooltipGeometry(tooltip);
  const tooltipRect = tooltip.getBoundingClientRect();
  const viewportHeight = window.innerHeight;
  const viewportWidth = window.innerWidth;
  const spaceAbove = itemRect.top;
  const spaceBelow = viewportHeight - itemRect.bottom;
  const choice = chooseTooltipPosition(spaceAbove, spaceBelow, tooltipRect.height, overlayMode);

  if (choice.shrinkWidth) {
    tooltip.style.maxWidth = `${itemRect.width}px`;
  }
  if (tooltipRect.width > viewportWidth * 0.8) {
    tooltip.style.maxWidth = `${Math.min(itemRect.width, viewportWidth * 0.8)}px`;
  }

  tooltip.classList.remove('bottom', 'top', 'smart-overlay');
  if (choice.useOverlay) {
    applyOverlayPosition(tooltip, itemRect, tooltipRect, choice.position);
  } else {
    tooltip.classList.add(choice.position);
  }
  tooltip.classList.add('visible');
}
