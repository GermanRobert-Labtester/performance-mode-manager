// GUI: Linux Deep — Second 150+ subsystem diagnostics (scheduling, PAM, SSH, quotas, …).
import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import { asRecord, textValue, finiteNumberOrNull } from './renderer-contracts.js';
import {
  type NoticeLevel,
  statusClass,
  LinuxCatalogueView,
} from './gui-linux-shared.js';

interface LinuxDeepOptions {
  readonly getLinuxDeepSnapshot: (query: null) => Promise<unknown>;
  readonly explainLinuxDeep: (query: string) => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
}

const SUBSYSTEM_ORDER: readonly string[] = [
  'scheduling', 'tracing', 'pam-ssh', 'quota-coredump', 'qos-logging',
  'numa-io', 'cgroup-memory', 'network-package', 'hardening-shell', 'cross-subsystem',
];

export class LinuxDeepView extends LinuxCatalogueView {
  readonly getLinuxDeepSnapshot: (query: null) => Promise<unknown>;
  readonly explainLinuxDeep: (query: string) => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
  readonly contentId = 'linux-deep-content';
  readonly filterSelector = '[data-ld-filter]';
  readonly refreshAttr = 'data-ld-refresh';
  readonly explainAttr = 'data-ld-explain';
  readonly queryAttr = 'data-ld-query';

  constructor({ getLinuxDeepSnapshot, explainLinuxDeep, notify }: LinuxDeepOptions) {
    super();
    this.getLinuxDeepSnapshot = getLinuxDeepSnapshot;
    this.explainLinuxDeep = explainLinuxDeep;
    this.notify = notify;
  }

  fetchSnapshot(): Promise<unknown> { return this.getLinuxDeepSnapshot(null); }
  explainQuery(query: string): Promise<unknown> { return this.explainLinuxDeep(query); }
  loadingMessage(): string { return t('linuxDeepLoading'); }
  refreshFailLabel(): string { return 'Linux Deep refresh failed:'; }
  subsystemOrder(): readonly string[] { return SUBSYSTEM_ORDER; }
  defaultCatalogTotal(): number { return 160; }
  highlightFeatureId(): number { return 155; }
  explainCopy() {
    return {
      required: t('linuxDeepQueryRequired'),
      done: t('linuxDeepExplainDone'),
      failed: t('linuxDeepExplainFailed'),
    };
  }
  shellCopy(impl: string | number, total: string | number) {
    return {
      refreshLabel: t('linuxDeepRefresh'),
      filterLabel: t('linuxDeepFilter'),
      filterHint: t('linuxDeepFilterHint'),
      catalogLine: t('linuxDeepCatalog', { implemented: String(impl), total: String(total) }),
      askLabel: t('linuxDeepAsk'),
      askHint: t('linuxDeepAskHint'),
      explainLabel: t('linuxDeepExplain'),
      noMatches: t('linuxDeepNoMatches'),
    };
  }
  bannerHtml(): string {
    const crossFeatures = asRecord(asRecord(this.data?.crossSubsystem)?.features);
    const features = asRecord(this.data?.features);
    const risk = asRecord(crossFeatures?.[151] ?? features?.[151]);
    const riskData = asRecord(risk?.data);
    const score = finiteNumberOrNull(riskData?.score) ?? finiteNumberOrNull(riskData?.riskScore);
    if (score == null) return '';
    const level = textValue(risk?.status) ?? 'ok';
    return `<div class="monitor-hint ${statusClass(level)}">
      ${escapeHtml(t('linuxDeepRiskScore', { score: String(score) }))}
      ${escapeHtml(textValue(risk?.narrative) ?? '')}
    </div>`;
  }
}
