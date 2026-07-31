// CPU / process field builders for the System Monitor.
import { formatBytes, isDefined } from '../shared/format.js';
import { selectProcesses } from '../shared/process-views.js';
import type { MonitorProcess } from '../shared/monitoring/monitor-service.js';
import { truncate } from './monitor-render.js';

function block(id: string, title: string, lines: string[], summary: string) {
  return { id, title, lines, summary };
}

// Names are full command lines, so the program is the basename of the first
// token — not the last, which is just whatever argument came at the end.
function programName(commandLine: string) {
  const executable = commandLine.trim().split(/\s+/)[0] ?? '?';
  return executable.split('/').pop() || executable;
}

function governorColor(governor: string, theme: { success: string; info: string }, accent: string): string {
  if (governor === 'performance') return theme.success;
  if (governor === 'powersave') return theme.info;
  return accent;
}

export function cpuDetails(stats, ctx) {
  const { label, dim, reset, theme } = ctx;
  const cd = stats.cpuDetails || {};
  const lines: string[] = [];

  if (cd.modelName) lines.push(`  ${label('Model:')}    ${ctx.value(truncate(cd.modelName, 55))}`);
  if (isDefined(cd.coreCount)) lines.push(`  ${label('Cores:')}    ${ctx.value(`${cd.coreCount} logical processors`)}`);
  if (cd.governor) {
    const color = governorColor(cd.governor, theme, ctx.accent);
    lines.push(`  ${label('Governor:')} ${color}${cd.governor}${reset}`);
  }
  if (isDefined(cd.curFreqMhz)) {
    const ghz = (mhz: number) => (mhz / 1000).toFixed(2);
    const range = `(min ${cd.minFreqMhz ? ghz(cd.minFreqMhz) : '?'} / max ${cd.maxFreqMhz ? ghz(cd.maxFreqMhz) : '?'} GHz)`;
    lines.push(`  ${label('Freq:')}     ${ctx.text.header}${ghz(cd.curFreqMhz)} GHz${reset} ${dim}${range}${reset}`);
  }
  if (isDefined(cd.turbo)) {
    lines.push(`  ${label('Turbo:')}    ${cd.turbo
      ? `${theme.success}ENABLED${reset}`
      : `${theme.warning}DISABLED${reset}`}`);
  }
  if (lines.length === 0) lines.push(`  ${dim}unavailable${reset}`);

  const summary = isDefined(cd.curFreqMhz)
    ? `${(cd.curFreqMhz / 1000).toFixed(1)}GHz ${cd.governor || ''}`.trim()
    : 'cpu n/a';
  return block('cpuDetails', 'CPU Details', lines, summary);
}

function processHeaderLines(ctx, section: { title: string }): string[] {
  const { dim, reset } = ctx;
  return [
    `  ${ctx.text.header}${ctx.accent}${section.title}${reset}`,
    `  ${dim}${'PID'.padStart(7)}  ${'USER'.padEnd(10)} ${'NI'.padStart(3)} ` +
    `${'CPU%'.padStart(5)} ${'MEM%'.padStart(5)} ${'RSS'.padStart(8)}  COMMAND${reset}`,
    `  ${dim}${'─'.repeat(64)}${reset}`,
  ];
}

function processRowLine(ctx, p: MonitorProcess, section: { metric: string }): string {
  const { dim, reset, theme } = ctx;
  const cpuColor = p.cpu > 50 ? theme.error : p.cpu > 20 ? theme.warning : '';
  // The ranked column earns the accent so it is obvious which number the
  // list is actually sorted by.
  const ramColor = section.metric === 'ram' ? ctx.accent : '';
  const niceColor = section.metric === 'priority' ? ctx.accent : dim;
  // Real-time processes have no nice value at all; printing their sort
  // sentinel would be a lie, so they say what they actually are.
  const nice = p.realtime ? 'RT' : String(p.nice);
  return (
    `  ${dim}${String(p.pid).padStart(7)}${reset}  ` +
    `${(p.user || '?').substring(0, 10).padEnd(10)} ` +
    `${niceColor}${nice.padStart(3)}${reset} ` +
    `${cpuColor}${p.cpu.toFixed(1).padStart(5)}${reset} ` +
    `${p.mem.toFixed(1).padStart(5)} ` +
    `${ramColor}${formatBytes(p.rss).padStart(8)}${reset}  ` +
    `${ctx.value(truncate(p.name, 30))}`
  );
}

export function topProcesses(stats, ctx, { processView }: { processView?: unknown } = {}) {
  const { dim, reset } = ctx;
  const procs: MonitorProcess[] = stats.topProcesses || [];
  if (procs.length === 0) {
    return block('topProcesses', 'Top Processes', [`  ${dim}No process data${reset}`], 'no procs');
  }

  const lines: string[] = [];
  const sections = selectProcesses(procs, processView);

  sections.forEach((section, index) => {
    if (index > 0) lines.push('');
    lines.push(...processHeaderLines(ctx, section));
    section.rows.forEach((p) => lines.push(processRowLine(ctx, p, section)));
  });

  const heaviest = sections[0]?.rows[0];
  return block('topProcesses', 'Top Processes', lines,
    heaviest ? `top: ${truncate(programName(heaviest.name), 14)}` : 'procs');
}
