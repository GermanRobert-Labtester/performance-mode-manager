// Parse KWin compositor health signals from journal and environment.

const KWIN_LAG_PATTERN = /event processing lagging behind/i;
const KWIN_DROP_PATTERN = /dropped frame|frame.*dropped|missed vblank/i;
const KWIN_SLOW_PATTERN = /compositor.*slow|render loop.*behind/i;

export type KwinWarningKind = 'lag' | 'dropped' | 'slow';

export interface KwinWarning {
  message: string;
  kind: KwinWarningKind;
  severity: 'warning' | 'error';
}

export function parseKwinJournalLine(line: unknown): KwinWarning | null {
  const text = String(line ?? '').trim();
  if (!/kwin|KWin|compositor/i.test(text)) return null;
  let kind: KwinWarningKind;
  if (KWIN_LAG_PATTERN.test(text)) kind = 'lag';
  else if (KWIN_DROP_PATTERN.test(text)) kind = 'dropped';
  else if (KWIN_SLOW_PATTERN.test(text)) kind = 'slow';
  else return null;
  return { message: text, kind, severity: kind === 'lag' ? 'warning' : 'error' };
}

export function analyzeCompositorHealth({
  events = [],
  wayland = false,
}: {
  events?: readonly unknown[];
  wayland?: boolean;
} = {}) {
  const warnings = events.flatMap((event) => {
    const message = typeof event === 'object' && event !== null
      ? Reflect.get(event, 'message')
      : event;
    const warning = parseKwinJournalLine(message);
    return warning ? [warning] : [];
  });
  const lagCount = warnings.filter((warning) => warning.kind === 'lag').length;
  const dropCount = warnings.filter((warning) => warning.kind === 'dropped').length;

  return {
    wayland,
    lagCount,
    dropCount,
    totalWarnings: warnings.length,
    recentWarnings: warnings.slice(-10),
    health: lagCount === 0 && dropCount === 0 ? 'good' : lagCount >= 3 ? 'degraded' : 'watch',
    note: !wayland
      ? 'X11 session — KWin Wayland frame metrics unavailable.'
      : lagCount > 0
        ? '"Event processing lagging behind" — correlate with I2C/GPU kernel errors on the Timeline.'
        : 'No recent KWin lag warnings in journal sample.',
  };
}
