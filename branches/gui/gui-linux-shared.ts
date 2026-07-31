// Shared pure helpers for Linux Deep / V3 catalogue panels (and catalog-view).
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { asRecord, textValue, finiteNumberOrNull } from './renderer-contracts.js';

export type UnknownRecord = Record<string, unknown>;
export type NoticeLevel = 'error' | 'info' | 'warning';

export interface LinuxFeatureRowBase {
  readonly id: number;
  readonly status: string;
  readonly narrative: string;
  readonly data: unknown;
  readonly recommendations: readonly string[];
}

export function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

export function statusClass(status: unknown): string {
  if (status === 'error' || status === 'critical') return 'severity-critical';
  if (status === 'warning') return 'severity-warning';
  if (status === 'ok' || status === 'healthy') return 'severity-healthy';
  return '';
}

export function stringRecommendations(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

export function buildMetaById(featureMeta: unknown): Map<number, UnknownRecord> {
  const metaById = new Map<number, UnknownRecord>();
  if (!Array.isArray(featureMeta)) return metaById;
  for (const candidate of featureMeta) {
    const meta = asRecord(candidate);
    const id = finiteNumberOrNull(meta?.id);
    if (id !== null && Number.isInteger(id)) metaById.set(id, meta ?? {});
  }
  return metaById;
}

export function groupFeatureRows<T extends LinuxFeatureRowBase>(
  features: UnknownRecord,
  metaById: Map<number, UnknownRecord>,
  mapRow: (numericId: number, row: UnknownRecord, subsystem: string) => T,
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const [id, feat] of Object.entries(features)) {
    const numericId = Number(id);
    const row = asRecord(feat);
    if (!row || !Number.isInteger(numericId) || numericId <= 0) continue;
    const subsystem = textValue(metaById.get(numericId)?.subsystem)
      ?? textValue(row.subsystem)
      ?? 'other';
    const list = groups.get(subsystem) ?? [];
    list.push(mapRow(numericId, row, subsystem));
    groups.set(subsystem, list);
  }
  for (const [, rows] of groups) {
    rows.sort((a, b) => a.id - b.id);
  }
  return groups;
}

export function renderLinuxFeatureRow(
  row: LinuxFeatureRowBase,
  filter: string,
): string {
  if (filter) {
    const blob = `${row.narrative} ${safeJson(row.data)}`.toLowerCase();
    if (!blob.includes(filter)) return '';
  }
  const recs = (row.recommendations ?? []).slice(0, 2)
    .map(r => `<li>${escapeHtml(r)}</li>`).join('');
  return `
      <div class="service-item" data-feature-id="${row.id}">
        <div class="service-item-header">
          <span class="item-name">#${row.id} <span class="${statusClass(row.status)}">${escapeHtml(row.status ?? 'unknown')}</span></span>
          <p class="item-description">${escapeHtml(row.narrative ?? '')}</p>
          ${recs ? `<ul class="monitor-hint">${recs}</ul>` : ''}
        </div>
      </div>`;
}

export function renderSubsystemBlocks<T extends LinuxFeatureRowBase>(
  order: readonly string[],
  groups: Map<string, T[]>,
  filter: string,
  labelFor?: (subsystem: string) => string,
): string {
  return order.map(sub => {
    const rows = groups.get(sub) ?? [];
    if (!rows.length) return '';
    const visible = rows.map(r => renderLinuxFeatureRow(r, filter)).filter(Boolean).join('');
    if (!visible) return '';
    const title = labelFor ? labelFor(sub) : sub.replace(/-/g, ' ');
    return section(title, `<div class="services-list">${visible}</div>`);
  }).filter(Boolean).join('');
}

export interface LinuxCatalogShellCopy {
  readonly refreshLabel: string;
  readonly filterLabel: string;
  readonly filterHint: string;
  readonly catalogLine: string;
  readonly askLabel: string;
  readonly askHint: string;
  readonly explainLabel: string;
  readonly noMatches: string;
  readonly bannerHtml: string;
  readonly highlightHtml: string;
  readonly subsystemBlocks: string;
  readonly filterValue: string;
  readonly refreshAttr: string;
  readonly filterAttr: string;
  readonly queryAttr: string;
  readonly explainAttr: string;
}

export function renderLinuxCatalogShell(copy: LinuxCatalogShellCopy): string {
  return `
      <div class="monitor-controls">
        <button type="button" class="action-btn" ${copy.refreshAttr}>${escapeHtml(copy.refreshLabel)}</button>
        <label class="monitor-control">
          <span>${escapeHtml(copy.filterLabel)}</span>
          <input type="search" ${copy.filterAttr} value="${escapeHtml(copy.filterValue)}" placeholder="${escapeHtml(copy.filterHint)}">
        </label>
      </div>
      <p class="monitor-hint">${escapeHtml(copy.catalogLine)}</p>
      ${copy.bannerHtml}
      ${copy.highlightHtml}
      <div class="monitor-controls">
        <label class="monitor-control">
          <span>${escapeHtml(copy.askLabel)}</span>
          <input type="text" ${copy.queryAttr} placeholder="${escapeHtml(copy.askHint)}">
        </label>
        <button type="button" class="action-btn" ${copy.explainAttr}>${escapeHtml(copy.explainLabel)}</button>
      </div>
      ${copy.subsystemBlocks || `<p>${escapeHtml(copy.noMatches)}</p>`}
    `;
}

export async function loadLinuxSnapshot(
  root: HTMLElement,
  fetchSnapshot: () => Promise<unknown>,
  loadingMessage: string,
): Promise<UnknownRecord | null> {
  root.setAttribute('aria-busy', 'true');
  root.innerHTML = loadingState(loadingMessage, { skeleton: true });
  try {
    const snapshot = asRecord(await fetchSnapshot());
    if (!snapshot || snapshot.success === false) {
      throw new Error(textValue(snapshot?.error) ?? 'Invalid Linux snapshot');
    }
    return snapshot;
  } catch (error) {
    root.innerHTML = `<p class="severity-critical">${escapeHtml(sanitizeErrorMessage(error))}</p>`;
    return null;
  } finally {
    root.setAttribute('aria-busy', 'false');
  }
}

export async function runLinuxExplain(
  explain: (query: string) => Promise<unknown>,
  query: string,
  copy: {
    readonly required: string;
    readonly done: string;
    readonly failed: string;
  },
  notify?: (message: string, level: NoticeLevel) => void,
): Promise<void> {
  if (!query) {
    notify?.(copy.required, 'warning');
    return;
  }
  const res = asRecord(await explain(query));
  if (res?.success === true) {
    notify?.(textValue(res.summary)?.slice(0, 240) ?? copy.done, 'info');
    return;
  }
  notify?.(textValue(res?.error) ?? copy.failed, 'error');
}

export interface LinuxPanelSelectors {
  readonly contentId: string;
  readonly filterAttr: string; // e.g. data-ld-filter
  readonly refreshAttr: string;
  readonly explainAttr: string;
  readonly queryAttr: string;
}

/** Shared mount wiring for Deep/V3 filter+click catalogue panels. */
export function mountLinuxPanel(
  contentId: string,
  onClick: (e: Event) => void,
  onFilter: (value: string) => void,
  filterSelector: string,
): { root: HTMLElement; listeners: AbortController } | null {
  const root = document.getElementById(contentId);
  if (!root) return null;
  const listeners = new AbortController();
  const { signal } = listeners;
  root.addEventListener('click', onClick, { signal });
  root.addEventListener('input', (e) => {
    const target = e.target;
    if (target instanceof HTMLInputElement && target.matches(filterSelector)) {
      onFilter(target.value.trim().toLowerCase());
    }
  }, { signal });
  return { root, listeners };
}

export async function handleLinuxExplainClick(options: {
  readonly target: EventTarget | null;
  readonly explainAttr: string;
  readonly queryAttr: string;
  readonly root: HTMLElement | null;
  readonly explain: (query: string) => Promise<unknown>;
  readonly explainCopy: { readonly required: string; readonly done: string; readonly failed: string };
  readonly notify?: (message: string, level: NoticeLevel) => void;
  readonly setBusy: (busy: boolean) => void;
}): Promise<boolean> {
  const target = options.target;
  if (!(target instanceof Element)) return false;
  if (!target.closest(`[${options.explainAttr}]`)) return false;
  const query = options.root?.querySelector<HTMLInputElement>(`[${options.queryAttr}]`)?.value.trim() ?? '';
  options.setBusy(true);
  try {
    await runLinuxExplain(options.explain, query, options.explainCopy, options.notify);
  } finally {
    options.setBusy(false);
  }
  return true;
}

export function featureNarrativeAt(
  data: UnknownRecord | null,
  featureId: number,
): string | null {
  const crossFeatures = asRecord(asRecord(data?.crossSubsystem)?.features);
  return textValue(asRecord(crossFeatures?.[featureId])?.narrative)
    ?? textValue(asRecord(asRecord(data?.features)?.[featureId])?.narrative);
}


export interface LinuxShellBuildInput {
  readonly data: UnknownRecord | null;
  readonly filter: string;
  readonly subsystemOrder: readonly string[];
  readonly defaultTotal: number;
  readonly highlightFeatureId: number;
  readonly bannerHtml: string;
  readonly refreshAttr: string;
  readonly filterAttr: string;
  readonly queryAttr: string;
  readonly explainAttr: string;
  readonly copy: {
    readonly refreshLabel: string;
    readonly filterLabel: string;
    readonly filterHint: string;
    readonly catalogLine: string;
    readonly askLabel: string;
    readonly askHint: string;
    readonly explainLabel: string;
    readonly noMatches: string;
  };
}

export function buildLinuxCatalogueShell(input: LinuxShellBuildInput): string {
  const features = asRecord(input.data?.features) ?? {};
  const catalog = asRecord(input.data?.catalog) ?? {};
  const metaById = buildMetaById(input.data?.featureMeta);
  const groups = groupFeatureRows(features, metaById, (numericId, row, subsystem) => ({
    id: numericId,
    subsystem,
    status: textValue(row.status) ?? 'unknown',
    narrative: textValue(row.narrative) ?? '',
    data: row.data,
    recommendations: stringRecommendations(row.recommendations),
  }));
  const highlight = featureNarrativeAt(input.data, input.highlightFeatureId);
  return renderLinuxCatalogShell({
    ...input.copy,
    bannerHtml: input.bannerHtml,
    highlightHtml: highlight ? `<p class="monitor-hint">${escapeHtml(highlight)}</p>` : '',
    subsystemBlocks: renderSubsystemBlocks(input.subsystemOrder, groups, input.filter),
    filterValue: input.filter,
    refreshAttr: input.refreshAttr,
    filterAttr: input.filterAttr,
    queryAttr: input.queryAttr,
    explainAttr: input.explainAttr,
  });
}

export function catalogImplTotal(data: UnknownRecord | null, fallbackTotal: number): {
  readonly impl: string | number;
  readonly total: string | number;
} {
  const catalog = asRecord(data?.catalog) ?? {};
  return {
    impl: finiteNumberOrNull(catalog.implemented) ?? '—',
    total: finiteNumberOrNull(catalog.total) ?? fallbackTotal,
  };
}

export abstract class LinuxCatalogueView {
  root: HTMLElement | null = null;
  data: UnknownRecord | null = null;
  filter = '';
  listeners: AbortController | null = null;
  busy = false;
  abstract readonly contentId: string;
  abstract readonly filterSelector: string;
  abstract readonly refreshAttr: string;
  abstract readonly explainAttr: string;
  abstract readonly queryAttr: string;
  abstract fetchSnapshot(): Promise<unknown>;
  abstract explainQuery(query: string): Promise<unknown>;
  abstract loadingMessage(): string;
  abstract refreshFailLabel(): string;
  abstract explainCopy(): { readonly required: string; readonly done: string; readonly failed: string };
  abstract notify?: (message: string, level: NoticeLevel) => void;
  abstract subsystemOrder(): readonly string[];
  abstract defaultCatalogTotal(): number;
  abstract highlightFeatureId(): number;
  abstract bannerHtml(): string;
  abstract shellCopy(impl: string | number, total: string | number): {
    readonly refreshLabel: string;
    readonly filterLabel: string;
    readonly filterHint: string;
    readonly catalogLine: string;
    readonly askLabel: string;
    readonly askHint: string;
    readonly explainLabel: string;
    readonly noMatches: string;
  };

  buildShell(): string {
    const { impl, total } = catalogImplTotal(this.data, this.defaultCatalogTotal());
    return buildLinuxCatalogueShell({
      data: this.data,
      filter: this.filter,
      subsystemOrder: this.subsystemOrder(),
      defaultTotal: this.defaultCatalogTotal(),
      highlightFeatureId: this.highlightFeatureId(),
      bannerHtml: this.bannerHtml(),
      refreshAttr: this.refreshAttr,
      filterAttr: this.filterSelector.replace(/^\[|\]$/g, ''),
      queryAttr: this.queryAttr,
      explainAttr: this.explainAttr,
      copy: this.shellCopy(impl, total),
    });
  }


  mount(): void {
    const mounted = mountLinuxPanel(
      this.contentId,
      (e) => { void this.onClick(e); },
      (value) => { this.filter = value; this.render(); },
      this.filterSelector,
    );
    if (!mounted) return;
    this.root = mounted.root;
    this.listeners = mounted.listeners;
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
  }

  async onClick(e: Event): Promise<void> {
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (target.closest(`[${this.refreshAttr}]`)) {
      await this.refresh().catch(() => {});
      return;
    }
    await handleLinuxExplainClick({
      target,
      explainAttr: this.explainAttr,
      queryAttr: this.queryAttr,
      root: this.root,
      explain: (q) => this.explainQuery(q),
      explainCopy: this.explainCopy(),
      notify: this.notify,
      setBusy: (busy) => { this.busy = busy; },
    });
  }

  async refresh(): Promise<void> {
    if (!this.root) return;
    const snapshot = await loadLinuxSnapshot(this.root, () => this.fetchSnapshot(), this.loadingMessage());
    if (!snapshot) return;
    this.data = snapshot;
    this.render();
  }

  render(): void {
    if (!this.root || !this.data) return;
    this.root.innerHTML = this.buildShell();
  }
}
