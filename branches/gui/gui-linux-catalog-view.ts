// Shared, renderer-only view for the structurally identical Linux V4–V7
// catalogues. Privileged collectors remain behind injected IPC functions.
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { asRecord, textValue, finiteNumberOrNull } from './renderer-contracts.js';

type UnknownRecord = Record<string, unknown>;
type NoticeLevel = 'error' | 'info' | 'warning';

export interface LinuxCatalogDependencies {
  readonly getSnapshot: (query: null) => Promise<unknown>;
  readonly explain: (query: string) => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
}

export interface LinuxCatalogConfig {
  readonly name: string;
  readonly contentId: string;
  readonly selectorPrefix: string;
  readonly translationPrefix: 'linuxV4' | 'linuxV5' | 'linuxV6' | 'linuxV7';
  readonly subsystemOrder: readonly string[];
  readonly subsystemLabels: Readonly<Record<string, string>>;
  readonly synthesisLabels: Readonly<Record<string, string>>;
  readonly totalFeatures: number;
  readonly visiblePerSubsystem: number;
}

interface CatalogFeature {
  readonly id: number;
  readonly title: string;
  readonly subsystem: string;
  readonly status: string;
  readonly narrative: string;
  readonly recommendations: readonly string[];
}

interface CatalogSnapshot {
  readonly features: readonly CatalogFeature[];
  readonly catalog: UnknownRecord;
  readonly crossSubsystem: UnknownRecord;
}




function parseSnapshot(value: unknown): CatalogSnapshot {
  const snapshot = asRecord(value);
  if (!snapshot) throw new Error('Invalid Linux catalogue snapshot');
  if (snapshot.success === false) {
    throw new Error(textValue(snapshot.error) ?? 'Linux catalogue unavailable');
  }

  const metadata = new Map<number, { subsystem: string; title: string }>();
  if (Array.isArray(snapshot.featureMeta)) {
    for (const candidate of snapshot.featureMeta) {
      const row = asRecord(candidate);
      const id = finiteNumberOrNull(row?.id);
      if (id === null || !Number.isInteger(id)) continue;
      metadata.set(id, {
        subsystem: textValue(row?.subsystem) ?? 'other',
        title: textValue(row?.title) ?? '',
      });
    }
  }

  const features: CatalogFeature[] = [];
  const featureMap = asRecord(snapshot.features) ?? {};
  for (const [rawId, candidate] of Object.entries(featureMap)) {
    const id = Number(rawId);
    const row = asRecord(candidate);
    if (!row || !Number.isInteger(id) || id <= 0) continue;
    const meta = metadata.get(id);
    features.push({
      id,
      title: meta?.title ?? textValue(row.title) ?? '',
      subsystem: meta?.subsystem ?? textValue(row.subsystem) ?? 'other',
      status: textValue(row.status) ?? 'unknown',
      narrative: textValue(row.narrative) ?? '',
      recommendations: Array.isArray(row.recommendations)
        ? row.recommendations.filter((item): item is string => typeof item === 'string')
        : [],
    });
  }
  features.sort((left, right) => left.id - right.id);

  return {
    features,
    catalog: asRecord(snapshot.catalog) ?? {},
    crossSubsystem: asRecord(snapshot.crossSubsystem) ?? {},
  };
}

function statusClass(status: unknown): string {
  if (status === 'error' || status === 'critical') return 'severity-critical';
  if (status === 'warning') return 'severity-warning';
  if (status === 'ok' || status === 'healthy') return 'severity-healthy';
  return '';
}


export class LinuxCatalogView {
  readonly config: LinuxCatalogConfig;
  readonly getSnapshot: LinuxCatalogDependencies['getSnapshot'];
  readonly explain: LinuxCatalogDependencies['explain'];
  readonly notify?: LinuxCatalogDependencies['notify'];
  root: HTMLElement | null = null;
  data: CatalogSnapshot | null = null;
  filter = '';
  listeners: AbortController | null = null;
  busy = false;
  explainSummary = '';

  constructor(config: LinuxCatalogConfig, dependencies: LinuxCatalogDependencies) {
    this.config = config;
    this.getSnapshot = dependencies.getSnapshot;
    this.explain = dependencies.explain;
    this.notify = dependencies.notify;
  }

  private selector(name: string): string {
    return `[data-${this.config.selectorPrefix}-${name}]`;
  }

  private key(suffix: string): string {
    return `${this.config.translationPrefix}${suffix}`;
  }

  mount(): void {
    this.root = document.getElementById(this.config.contentId);
    if (!this.root) return;
    this.root.setAttribute('aria-live', 'polite');
    this.listeners = new AbortController();
    const options = { signal: this.listeners.signal };
    this.root.addEventListener('click', event => void this.onClick(event), options);
    this.root.addEventListener('input', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement) || !target.matches(this.selector('filter'))) return;
      this.filter = target.value.trim().toLowerCase();
      this.updateFeatureListOnly();
    }, options);
    this.root.addEventListener('submit', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLFormElement) || !target.matches(this.selector('explain-form'))) return;
      event.preventDefault();
      void this.runExplain().catch(error => logWarn(`${this.config.name} explain failed:`, error));
    }, options);
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
  }

  async onClick(event: Event): Promise<void> {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest(this.selector('refresh'))) {
      await this.refresh().catch(error => logWarn(`${this.config.name} refresh failed:`, error));
      return;
    }
    if (target.closest(this.selector('explain'))) {
      await this.runExplain().catch(error => logWarn(`${this.config.name} explain failed:`, error));
    }
  }

  async runExplain(): Promise<void> {
    if (this.busy) return;
    const query = this.root?.querySelector<HTMLInputElement>(this.selector('query'))?.value.trim();
    if (!query) {
      this.notify?.(t(this.key('QueryRequired')), 'warning');
      return;
    }
    const button = this.root?.querySelector<HTMLButtonElement>(this.selector('explain'));
    this.busy = true;
    button?.setAttribute('aria-busy', 'true');
    button?.setAttribute('disabled', 'true');
    try {
      const response = asRecord(await this.explain(query));
      if (response?.success === true) {
        this.explainSummary = textValue(response.summary) ?? t(this.key('ExplainDone'));
        this.notify?.(this.explainSummary.slice(0, 240), 'info');
      } else {
        this.explainSummary = textValue(response?.error) ?? t(this.key('ExplainFailed'));
        this.notify?.(this.explainSummary, 'error');
      }
      this.renderExplainStatus();
    } finally {
      this.busy = false;
      button?.removeAttribute('aria-busy');
      button?.removeAttribute('disabled');
    }
  }

  renderExplainStatus(): void {
    const element = this.root?.querySelector<HTMLElement>(this.selector('explain-status'));
    if (element) element.textContent = this.explainSummary;
  }

  async refresh(): Promise<void> {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t(this.key('Loading')), { skeleton: true });
    try {
      this.data = parseSnapshot(await this.getSnapshot(null));
      this.render();
    } catch (error) {
      this.root.innerHTML = loadingState(sanitizeErrorMessage(error), { error: true });
    } finally {
      this.root?.setAttribute('aria-busy', 'false');
    }
  }

  groupFeatures(): Map<string, CatalogFeature[]> {
    const groups = new Map<string, CatalogFeature[]>();
    for (const feature of this.data?.features ?? []) {
      const rows = groups.get(feature.subsystem) ?? [];
      rows.push(feature);
      groups.set(feature.subsystem, rows);
    }
    return groups;
  }

  matchesFilter(row: CatalogFeature): boolean {
    if (!this.filter) return true;
    return `${row.id} ${row.title} ${row.narrative} ${row.status}`.toLowerCase().includes(this.filter);
  }

  renderFeature(row: CatalogFeature): string {
    const recommendations = row.recommendations.slice(0, 2)
      .map(item => `<li>${escapeHtml(item)}</li>`).join('');
    return `<article class="service-item ${statusClass(row.status)}">
      <header><h4>#${row.id} ${escapeHtml(row.title)}
        <span class="severity-label">${escapeHtml(row.status)}</span>
      </h4></header>
      <p>${escapeHtml(row.narrative)}</p>
      ${recommendations ? `<ul>${recommendations}</ul>` : ''}
    </article>`;
  }

  buildSubsystemHtml(groups: ReadonlyMap<string, CatalogFeature[]>): string {
    const configured = new Set(this.config.subsystemOrder);
    const order = [
      ...this.config.subsystemOrder,
      ...[...groups.keys()].filter(key => !configured.has(key)),
    ];
    return order.map((subsystem) => {
      const all = (groups.get(subsystem) ?? []).filter(row => this.matchesFilter(row));
      if (!all.length) return '';
      const notable = all.filter(row => row.status === 'warning' || row.status === 'error');
      const preferred = notable.length ? notable : all;
      const shown = preferred.slice(0, this.config.visiblePerSubsystem);
      const more = preferred.length > shown.length
        ? `<p class="monitor-hint">Showing ${shown.length} of ${preferred.length}</p>`
        : '';
      const label = this.config.subsystemLabels[subsystem] ?? subsystem.replace(/-/g, ' ');
      return section(label, shown.map(row => this.renderFeature(row)).join('') + more);
    }).filter(Boolean).join('');
  }

  updateFeatureListOnly(): void {
    const host = this.root?.querySelector<HTMLElement>(this.selector('feature-list'));
    if (!host || !this.data) return;
    host.innerHTML = this.buildSubsystemHtml(this.groupFeatures())
      || `<p>${escapeHtml(t(this.key('NoMatches')))}</p>`;
  }

  render(): void {
    if (!this.root || !this.data) return;
    const groups = this.groupFeatures();
    const implemented = finiteNumberOrNull(this.data.catalog.implemented) ?? this.data.features.length;
    const total = finiteNumberOrNull(this.data.catalog.total) ?? this.config.totalFeatures;
    const health = asRecord(this.data.crossSubsystem.health);
    const score = finiteNumberOrNull(health?.score) ?? '—';
    const synthesis = Object.entries(this.config.synthesisLabels).map(([key, label]) => {
      const block = asRecord(this.data?.crossSubsystem[key]);
      const narrative = textValue(block?.narrative);
      if (!narrative) return '';
      return `<div class="service-item ${statusClass(block?.status)}"><strong>${escapeHtml(label)}</strong>
        <p>${escapeHtml(narrative)}</p></div>`;
    }).join('');

    this.root.innerHTML = `
      <div class="monitor-controls">
        <button type="button" class="action-btn" data-${this.config.selectorPrefix}-refresh>${escapeHtml(t(this.key('Refresh')))}</button>
        <label class="monitor-control">
          <span>${escapeHtml(t(this.key('Filter')))}</span>
          <input type="search" data-${this.config.selectorPrefix}-filter value="${escapeHtml(this.filter)}" placeholder="${escapeHtml(t(this.key('FilterHint')))}">
        </label>
      </div>
      <p class="monitor-hint">${escapeHtml(t(this.key('Catalog'), { implemented: String(implemented), total: String(total) }))}</p>
      <p class="monitor-hint">${escapeHtml(t(this.key('HealthScore'), { score: String(score) }))}</p>
      ${synthesis ? section(t(this.key('Synthesis')), synthesis) : ''}
      <form class="monitor-controls" data-${this.config.selectorPrefix}-explain-form>
        <label class="monitor-control">
          <span>${escapeHtml(t(this.key('Ask')))}</span>
          <input type="text" data-${this.config.selectorPrefix}-query placeholder="${escapeHtml(t(this.key('AskHint')))}">
        </label>
        <button type="submit" class="action-btn" data-${this.config.selectorPrefix}-explain>${escapeHtml(t(this.key('Explain')))}</button>
      </form>
      <div role="status" data-${this.config.selectorPrefix}-explain-status class="monitor-hint">${escapeHtml(this.explainSummary)}</div>
      <div data-${this.config.selectorPrefix}-feature-list>
        ${this.buildSubsystemHtml(groups) || `<p>${escapeHtml(t(this.key('NoMatches')))}</p>`}
      </div>`;
  }
}
