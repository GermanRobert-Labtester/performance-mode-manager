// OOM score dashboard, timeline, swappiness and min_free_kbytes tuning.
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { RISK_LEVELS, type RiskLevel } from '../shared/ui/risk-levels.js';
import { asRecord, textValue, finiteNumberOrNull, recordArray } from './renderer-contracts.js';

type UnknownRecord = Record<string, unknown>;
type NoticeLevel = 'error' | 'success' | 'warning';

interface MemoryViewOptions {
  readonly getMemoryManagementSnapshot: () => Promise<unknown>;
  readonly applyProcessOomAdj: (pid: number, adjustment: number) => Promise<unknown>;
  readonly applyOomProtection: (service: string, level: string) => Promise<unknown>;
  readonly applyRecommendedSwappiness: (value: number) => Promise<unknown>;
  readonly applyMinFreeKbytes: (value: number) => Promise<unknown>;
  readonly authenticateFresh: () => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
}






function bandClass(band: unknown): string {
  if (band === 'critical' || band === 'elevated') return 'severity-critical';
  if (band === 'protected' || band === 'immune') return 'severity-healthy';
  return '';
}

export class MemoryView {
  readonly getMemoryManagementSnapshot: () => Promise<unknown>;
  readonly applyProcessOomAdj: (pid: number, adjustment: number) => Promise<unknown>;
  readonly applyOomProtection: (service: string, level: string) => Promise<unknown>;
  readonly applyRecommendedSwappiness: (value: number) => Promise<unknown>;
  readonly applyMinFreeKbytes: (value: number) => Promise<unknown>;
  readonly authenticateFresh: () => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
  root: HTMLElement | null;
  data: UnknownRecord | null;
  busy: boolean;
  listeners: AbortController | null;

  constructor({
    getMemoryManagementSnapshot,
    applyProcessOomAdj,
    applyOomProtection,
    applyRecommendedSwappiness,
    applyMinFreeKbytes,
    authenticateFresh,
    notify,
  }: MemoryViewOptions) {
    this.getMemoryManagementSnapshot = getMemoryManagementSnapshot;
    this.applyProcessOomAdj = applyProcessOomAdj;
    this.applyOomProtection = applyOomProtection;
    this.applyRecommendedSwappiness = applyRecommendedSwappiness;
    this.applyMinFreeKbytes = applyMinFreeKbytes;
    this.authenticateFresh = authenticateFresh;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.busy = false;
    this.listeners = null;
  }

  mount(): void {
    this.root = document.getElementById('memory-content');
    if (!this.root) return;
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => this.onClick(e), { signal: this.listeners.signal });
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
  }

  private async protectPidAction(el: HTMLElement): Promise<UnknownRecord | null> {
    const pid = Number(el.dataset.pid);
    const adjustment = Number(el.dataset.adj);
    const badPid = !Number.isInteger(pid) || pid <= 0;
    const badAdj = !Number.isInteger(adjustment) || adjustment < -1000 || adjustment > 1000;
    if (badPid || badAdj) return null;
    return asRecord(await this.applyProcessOomAdj(pid, adjustment));
  }

  private async oomServiceAction(el: HTMLElement): Promise<UnknownRecord | null> {
    const service = el.dataset.service;
    const level = el.dataset.level;
    if (!service || !level) return null;
    return asRecord(await this.applyOomProtection(service, level));
  }

  private async swappinessAction(el: HTMLElement): Promise<UnknownRecord | null> {
    const value = Number(el.dataset.value);
    if (!Number.isInteger(value) || value < 0 || value > 200) return null;
    return asRecord(await this.applyRecommendedSwappiness(value));
  }

  private async minfreeAction(el: HTMLElement): Promise<UnknownRecord | null> {
    const value = Number(el.dataset.value);
    if (!Number.isInteger(value) || value <= 0) return null;
    return asRecord(await this.applyMinFreeKbytes(value));
  }

  private async runMemoryAction(el: HTMLElement): Promise<UnknownRecord | null> {
    const action = el.dataset.memAction;
    if (!action) return null;
    const needsAuth = action === 'swappiness' || action === 'minfree' || action === 'oom-service';
    if (needsAuth) {
      const auth = asRecord(await this.authenticateFresh());
      if (auth?.ok !== true) {
        this.notify?.(t('memAuthFailed'), 'warning');
        return null;
      }
    }
    const handlers: Record<string, (el: HTMLElement) => Promise<UnknownRecord | null>> = {
      'protect-pid': (node) => this.protectPidAction(node),
      'oom-service': (node) => this.oomServiceAction(node),
      swappiness: (node) => this.swappinessAction(node),
      minfree: (node) => this.minfreeAction(node),
    };
    return handlers[action]?.(el) ?? null;
  }

  private async handleMemoryResult(result: UnknownRecord | null): Promise<void> {
    if (!result) return;
    if (result.success === true) {
      this.notify?.(t('memActionSuccess'), 'success');
      await this.refresh();
      return;
    }
    this.notify?.(textValue(result.error) ?? t('memActionFailed'), 'error');
  }

  async onClick(e: Event): Promise<void> {
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[data-mem-refresh]')) {
      await this.refresh().catch(err => logWarn('Memory refresh failed:', err));
      return;
    }
    if (this.busy) return;
    const el = target.closest<HTMLElement>('[data-mem-action]');
    if (!el) return;
    this.busy = true;
    el.setAttribute('aria-busy', 'true');
    try {
      await this.handleMemoryResult(await this.runMemoryAction(el));
    } finally {
      this.busy = false;
      el.removeAttribute('aria-busy');
    }
  }

  async refresh(): Promise<void> {
    const root = this.root;
    if (!root) return;
    // The shell ships this panel aria-busy="true"; clearing it is what tells a
    // screen reader the live region may be announced again.
    root.setAttribute('aria-busy', 'true');
    root.innerHTML = loadingState(t('memLoading'));
    try {
      const snapshot = asRecord(await this.getMemoryManagementSnapshot());
      if (!snapshot || snapshot.success === false) {
        throw new Error(textValue(snapshot?.error) ?? 'Invalid memory snapshot');
      }
      this.data = snapshot;
      this.render();
    } catch (error) {
      root.innerHTML = `<p class="severity-critical">${escapeHtml(error instanceof Error ? error.message : String(error))}</p>`;
    } finally {
      root.setAttribute('aria-busy', 'false');
    }
  }

  render(): void {
    if (!this.root) return;
    const mem = asRecord(this.data?.memory);
    if (!mem) {
      this.root.innerHTML = `<p>${escapeHtml(t('memUnavailable'))}</p>`;
      return;
    }
    const candidates = recordArray(asRecord(mem.oomDashboard)?.topKillCandidates);
    const rows = candidates.slice(0, 20).map(r => {
      const riskId: RiskLevel = r.band === 'critical' || r.band === 'elevated' ? 'high' : r.band === 'protected' ? 'low' : 'medium';
      const risk = RISK_LEVELS[riskId].label;
      const pid = finiteNumberOrNull(r.pid);
      if (pid === null || !Number.isInteger(pid) || pid <= 0) return '';
      const oomScore = finiteNumberOrNull(r.oomScore);
      const rssMb = finiteNumberOrNull(r.rssMb);
      return `<tr class="${bandClass(r.band)}">
        <td>${oomScore ?? '—'}</td>
        <td>${escapeHtml(textValue(r.comm) ?? '')}</td>
        <td>${pid}</td>
        <td>${rssMb ?? '—'} MB</td>
        <td>${escapeHtml(textValue(r.bandLabel) ?? textValue(r.band) ?? '')} ${escapeHtml(risk)}</td>
        <td><button type="button" class="action-btn" data-mem-action="protect-pid" data-pid="${pid}" data-adj="-500">${escapeHtml(t('memProtect'))}</button></td>
      </tr>`;
    }).join('');
    const oomTimeline = asRecord(mem.oomTimeline);
    const oomEvents = recordArray(oomTimeline?.victims).slice(0, 5).map(v => {
      const anonRssKb = finiteNumberOrNull(v.anonRssKb);
      return `<li>${escapeHtml(textValue(v.comm) ?? '?')} PID ${finiteNumberOrNull(v.pid) ?? '—'} ${anonRssKb ? `${Math.round(anonRssKb / 1024)} MB` : ''}</li>`;
    }
    ).join('');
    const swappiness = asRecord(mem.swappiness);
    const minFree = asRecord(mem.minFree);
    const thp = asRecord(mem.thp);
    const recommendedSwappiness = finiteNumberOrNull(swappiness?.recommended);
    const recommendedMinFree = finiteNumberOrNull(minFree?.recommended);
    const parts = [
      section(t('memOomDashboard'), `
        <table class="data-table"><thead><tr><th>Score</th><th>Process</th><th>PID</th><th>RSS</th><th>Risk</th><th></th></tr></thead>
        <tbody>${rows || `<tr><td colspan="6">${escapeHtml(t('memNone'))}</td></tr>`}</tbody></table>
      `),
      section(t('memOomTimeline'), `<ul>${oomEvents || `<li>${escapeHtml(t('memNone'))}</li>`}</ul>`),
      section(t('memTuning'), `
        <p>swappiness: ${finiteNumberOrNull(swappiness?.current) ?? '—'} → ${recommendedSwappiness ?? '—'} (${escapeHtml(textValue(swappiness?.workload) ?? '')})</p>
        <p>min_free_kbytes: ${finiteNumberOrNull(minFree?.current) ?? '—'} (rec ${recommendedMinFree ?? '—'}) — ${escapeHtml(textValue(minFree?.message) ?? '')}</p>
        <p>THP: ${escapeHtml(textValue(thp?.hint) ?? '')}</p>
        <div class="action-row">
          ${swappiness?.shouldChange === true && recommendedSwappiness !== null ? `<button type="button" class="action-btn" data-mem-action="swappiness" data-value="${recommendedSwappiness}">${escapeHtml(t('memApplySwappiness'))}</button>` : ''}
          ${recommendedMinFree !== null && minFree?.safe !== true ? `<button type="button" class="action-btn" data-mem-action="minfree" data-value="${recommendedMinFree}">${escapeHtml(t('memApplyMinFree'))}</button>` : ''}
          <button type="button" class="action-btn" data-mem-action="oom-service" data-service="pipewire" data-level="hard">${escapeHtml(t('memProtectPipewire'))}</button>
        </div>
      `),
      `<button type="button" class="action-btn" data-mem-refresh>${escapeHtml(t('refresh'))}</button>`,
    ];
    this.root.innerHTML = parts.join('');
  }
}
