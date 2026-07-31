// GUI: Linux V3 — 204-feature architecture, containers, DNS, kernel modules, cross-subsystem synthesis.
import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import { asRecord, textValue, finiteNumberOrNull } from './renderer-contracts.js';
import {
  type NoticeLevel,
  statusClass,
  LinuxCatalogueView,
} from './gui-linux-shared.js';

interface LinuxV3Options {
  readonly getLinuxV3Snapshot: (query: null) => Promise<unknown>;
  readonly explainLinuxV3: (query: string) => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
}

const SUBSYSTEM_ORDER: readonly string[] = [
  'architecture', 'container-oci', 'dns', 'kernel-modules', 'memory-compression',
  'cgroup-governance', 'power-deep', 'luks-tpm', 'homed-user', 'xdp-ebpf',
  'filesystem-deep', 'hardware-driver', 'backup-recovery', 'developer-toolchain',
  'qol-enhancements', 'emerging-forward', 'cross-subsystem-v3',
];

export class LinuxV3View extends LinuxCatalogueView {
  readonly getLinuxV3Snapshot: (query: null) => Promise<unknown>;
  readonly explainLinuxV3: (query: string) => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
  readonly contentId = 'linux-v3-content';
  readonly filterSelector = '[data-lv3-filter]';
  readonly refreshAttr = 'data-lv3-refresh';
  readonly explainAttr = 'data-lv3-explain';
  readonly queryAttr = 'data-lv3-query';

  constructor({ getLinuxV3Snapshot, explainLinuxV3, notify }: LinuxV3Options) {
    super();
    this.getLinuxV3Snapshot = getLinuxV3Snapshot;
    this.explainLinuxV3 = explainLinuxV3;
    this.notify = notify;
  }

  fetchSnapshot(): Promise<unknown> { return this.getLinuxV3Snapshot(null); }
  explainQuery(query: string): Promise<unknown> { return this.explainLinuxV3(query); }
  loadingMessage(): string { return t('linuxV3Loading'); }
  refreshFailLabel(): string { return 'Linux V3 refresh failed:'; }
  subsystemOrder(): readonly string[] { return SUBSYSTEM_ORDER; }
  defaultCatalogTotal(): number { return 204; }
  highlightFeatureId(): number { return 202; }
  explainCopy() {
    return {
      required: t('linuxV3QueryRequired'),
      done: t('linuxV3ExplainDone'),
      failed: t('linuxV3ExplainFailed'),
    };
  }
  shellCopy(impl: string | number, total: string | number) {
    return {
      refreshLabel: t('linuxV3Refresh'),
      filterLabel: t('linuxV3Filter'),
      filterHint: t('linuxV3FilterHint'),
      catalogLine: t('linuxV3Catalog', { implemented: String(impl), total: String(total) }),
      askLabel: t('linuxV3Ask'),
      askHint: t('linuxV3AskHint'),
      explainLabel: t('linuxV3Explain'),
      noMatches: t('linuxV3NoMatches'),
    };
  }
  bannerHtml(): string {
    const cross = asRecord(this.data?.crossSubsystem);
    const health = asRecord(cross?.health);
    const aggregate = asRecord(cross?.aggregate);
    const score = finiteNumberOrNull(health?.score) ?? finiteNumberOrNull(aggregate?.score);
    if (score != null) {
      const level = textValue(health?.level) ?? textValue(aggregate?.level) ?? 'ok';
      return `<div class="monitor-hint ${statusClass(level)}">
      ${escapeHtml(t('linuxV3HealthScore', { score: String(score) }))}
    </div>`;
    }
    const features = asRecord(this.data?.features);
    const crossFeatures = asRecord(cross?.features);
    const mem = asRecord(features?.[200] ?? crossFeatures?.[200]);
    const memScore = finiteNumberOrNull(asRecord(mem?.data)?.score);
    if (!mem || memScore === null) return '';
    return `<div class="monitor-hint ${statusClass(mem.status)}">
        ${escapeHtml(t('linuxV3HealthScore', { score: String(memScore) }))}
        ${escapeHtml(textValue(mem.narrative) ?? '')}
      </div>`;
  }
}
