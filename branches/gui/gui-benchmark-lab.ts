// Benchmark lab UI — suite runs, verdicts, and profile A/B results.

import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { asRecord, textValue, finiteNumberOrNull } from './renderer-contracts.js';

type NoticeLevel = 'error' | 'info' | 'success' | 'warning';
type Notify = (message: string, level: NoticeLevel) => void;

interface BenchmarkApi {
  benchmarkRunSuite(options: { mode: string; label: string }): Promise<unknown>;
  benchmarkRunThermalSoak(options: { soakDurationMs: number }): Promise<unknown>;
  benchmarkRunProfileAb(options: {
    profiles: readonly string[];
    runsPerProfile: number;
  }): Promise<unknown>;
}

interface BenchmarkLabOptions {
  api: BenchmarkApi;
  notify: Notify;
}

type UnknownRecord = Record<string, unknown>;




function formatScore(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'n/a';
  if (value >= 1000) return `${Math.round(value)}`;
  return value.toFixed(2);
}

export class BenchmarkLabUI {
  readonly api: BenchmarkApi;
  readonly notify: Notify;
  lastRun: UnknownRecord | null;

  constructor({ api, notify }: BenchmarkLabOptions) {
    this.api = api;
    this.notify = notify;
    this.lastRun = null;
  }

  async runSuite(mode = 'quick'): Promise<unknown | null> {
    try {
      const result = await this.api.benchmarkRunSuite({ mode, label: `gui-${mode}` });
      this.lastRun = asRecord(result);
      this.notify(this._summaryMessage(result), 'info');
      return result;
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
      return null;
    }
  }

  private _summaryMessage(result: unknown): string {
    const run = asRecord(result);
    const comparison = asRecord(run?.comparison);
    const score = finiteNumberOrNull(run?.compositeScore) ?? finiteNumberOrNull(run?.score);
    const verdict = textValue(comparison?.verdict);
    const parts = [t('benchmarkRunComplete')];
    if (Number.isFinite(score)) parts.push(`${t('benchmarkScore')}: ${formatScore(score)}`);
    if (verdict) parts.push(`${t('benchmarkVerdict')}: ${verdict}`);
    return parts.join(' — ');
  }

  async runThermalSoak(): Promise<unknown | null> {
    try {
      const result = await this.api.benchmarkRunThermalSoak({ soakDurationMs: 10_000 });
      const throttled = asRecord(result)?.throttled === true;
      const msg = throttled
        ? t('benchmarkThermalThrottled')
        : t('benchmarkThermalStable');
      this.notify(msg, throttled ? 'warning' : 'success');
      return result;
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
      return null;
    }
  }

  async runProfileAb(): Promise<unknown | null> {
    try {
      const result = await this.api.benchmarkRunProfileAb({
        profiles: ['balanced', 'performance'],
        runsPerProfile: 2,
      });
      const report = asRecord(result);
      const winner = textValue(report?.winner);
      const verdict = textValue(asRecord(report?.verdict)?.verdict) ?? 'inconclusive';
      this.notify(
        winner
          ? `${t('benchmarkAbWinner')}: ${winner} (${verdict})`
          : t('benchmarkAbIncomplete'),
        winner ? 'success' : 'warning',
      );
      return result;
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
      return null;
    }
  }

  renderLastRunHtml(): string {
    const run = this.lastRun;
    if (!run) return `<p>${escapeHtml(t('benchmarkNoRunYet'))}</p>`;
    const suite = asRecord(run.suite);
    const cpu = asRecord(suite?.cpu);
    const memory = asRecord(suite?.memory);
    const throughput = asRecord(memory?.throughput);
    const storage = asRecord(suite?.storage);
    const network = asRecord(suite?.network);
    const compilation = asRecord(suite?.compilation);
    const thermalSoak = asRecord(suite?.thermalSoak);
    const latency = finiteNumberOrNull(network?.meanLatencyMs);
    const elapsed = finiteNumberOrNull(compilation?.elapsedMs);
    const thermalDelta = finiteNumberOrNull(thermalSoak?.deltaPct);
    const rows: ReadonlyArray<readonly [string, number | string | null]> = [
      ['CPU', finiteNumberOrNull(cpu?.compositeOpsPerSec)],
      ['Memory MiB/s', finiteNumberOrNull(throughput?.mibPerSec)],
      ['Storage read', finiteNumberOrNull(storage?.readBwMib)],
      ['Network', latency === null ? null : `${latency.toFixed(1)} ms`],
      ['Compile', elapsed === null ? null : `${elapsed.toFixed(0)} ms`],
      ['Thermal soak', thermalDelta === null ? null : `${thermalDelta.toFixed(1)}%`],
    ];
    const list = rows.map(([label, val]) => {
      const display = typeof val === 'number' ? formatScore(val) : (val ?? 'n/a');
      return `<li><strong>${escapeHtml(label)}</strong>: ${escapeHtml(String(display))}</li>`;
    }).join('');
    const comparison = asRecord(run.comparison);
    const verdict = textValue(comparison?.verdict) ?? textValue(comparison?.message) ?? '';
    const score = finiteNumberOrNull(run.compositeScore) ?? finiteNumberOrNull(run.score);
    return `
      <p>${escapeHtml(t('benchmarkCompositeScore'))}: <strong>${escapeHtml(formatScore(score))}</strong></p>
      ${verdict ? `<p>${escapeHtml(t('benchmarkVerdict'))}: ${escapeHtml(String(verdict))}</p>` : ''}
      <ul class="bench-lab-list">${list}</ul>`;
  }
}
