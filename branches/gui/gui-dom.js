// Small DOM helpers shared by the renderer, the monitor, and the process list.

export function escapeHtml(value) {
  const div = document.createElement('div');
  div.textContent = value ?? '';
  return div.innerHTML;
}

export function clamp(percent) {
  return Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
}

// Bars carry a load class rather than a hard-coded color so the accent can come
// from the active monitor style, while a machine under real pressure still goes
// amber and then red no matter which style is selected.
export function loadLevel(percent) {
  if (percent > 70) return 'high';
  if (percent > 50) return 'mid';
  return 'low';
}

export function bar(percent) {
  const value = clamp(percent);
  return `<div class="bar-container">
    <div class="bar" data-load="${loadLevel(value)}" style="width:${value}%"></div>
  </div>`;
}

export function truncate(text, max) {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

// Names are full command lines, so the program is the basename of the first
// token — not the last, which is just whatever argument came at the end.
export function programName(commandLine) {
  const executable = String(commandLine ?? '?').trim().split(/\s+/)[0] || '?';
  return executable.split('/').pop() || executable;
}
