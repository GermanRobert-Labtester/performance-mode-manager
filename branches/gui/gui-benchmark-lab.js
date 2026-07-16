// Benchmark lab UI — suite runs, verdicts, and profile A/B results.

import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';

function formatScore(value) {
  if (!Number.isFinite(value)) return 'n/a';
  if (value >= 1000) return `${Math.round(value)}`;
  return value.toFixed(2);
}

export class BenchmarkLabUI {
  constructor({ api, notify }) {
    this.api = api;
    this.notify = notify;
    this.lastRun = null;
  }

  async runSuite(mode = 'quick') {
    try {
      const result = await this.api.benchmarkRunSuite({ mode, label: `gui-${mode}` });
      this.lastRun = result;
      this.notify(this._summaryMessage(result), 'info');
      return result;
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
      return null;
    }
  }

  _summaryMessage(result) {
    const score = result?.compositeScore ?? result?.score;
    const verdict = result?.comparison?.verdict;
    const parts = [t('benchmarkRunComplete')];
    if (Number.isFinite(score)) parts.push(`${t('benchmarkScore')}: ${formatScore(score)}`);
    if (verdict) parts.push(`${t('benchmarkVerdict')}: ${verdict}`);
    return parts.join(' — ');
  }

  async runThermalSoak() {
    try {
      const result = await this.api.benchmarkRunThermalSoak({ soakDurationMs: 10_000 });
      const msg = result?.throttled
        ? t('benchmarkThermalThrottled')
        : t('benchmarkThermalStable');
      this.notify(msg, result?.throttled ? 'warning' : 'success');
      return result;
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
      return null;
    }
  }

  async runProfileAb() {
    try {
      const result = await this.api.benchmarkRunProfileAb({
        profiles: ['balanced', 'performance'],
        runsPerProfile: 2,
      });
      const winner = result?.winner;
      const verdict = result?.verdict?.verdict ?? 'inconclusive';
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

  renderLastRunHtml() {
    const run = this.lastRun;
    if (!run) return `<p>${escapeHtml(t('benchmarkNoRunYet'))}</p>`;
    const suite = run.suite ?? {};
    const rows = [
      ['CPU', suite.cpu?.compositeOpsPerSec],
      ['Memory MiB/s', suite.memory?.throughput?.mibPerSec],
      ['Storage read', suite.storage?.readBwMib],
      ['Network', suite.network?.meanLatencyMs != null ? `${suite.network.meanLatencyMs.toFixed(1)} ms` : null],
      ['Compile', suite.compilation?.elapsedMs != null ? `${suite.compilation.elapsedMs.toFixed(0)} ms` : null],
      ['Thermal soak', suite.thermalSoak?.deltaPct != null ? `${suite.thermalSoak.deltaPct.toFixed(1)}%` : null],
    ];
    const list = rows.map(([label, val]) => {
      const display = typeof val === 'number' ? formatScore(val) : (val ?? 'n/a');
      return `<li><strong>${escapeHtml(label)}</strong>: ${escapeHtml(String(display))}</li>`;
    }).join('');
    const verdict = run.comparison?.verdict ?? run.comparison?.message ?? '';
    return `
      <p>${escapeHtml(t('benchmarkCompositeScore'))}: <strong>${escapeHtml(formatScore(run.compositeScore ?? run.score))}</strong></p>
      ${verdict ? `<p>${escapeHtml(t('benchmarkVerdict'))}: ${escapeHtml(String(verdict))}</p>` : ''}
      <ul class="bench-lab-list">${list}</ul>`;
  }
}