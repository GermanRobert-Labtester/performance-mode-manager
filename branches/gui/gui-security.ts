// MAC framework wizard: SELinux / AppArmor denials and safe fixes.
import { escapeHtml, loadingState, section } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { asRecord, textValue, finiteNumber, recordArray } from './renderer-contracts.js';

type NoticeLevel = 'error' | 'success' | 'warning';
type UnknownRecord = Record<string, unknown>;

interface SecurityViewOptions {
  getSecuritySnapshot: () => Promise<unknown>;
  applyRestorecon: (path: string) => Promise<unknown>;
  applySetsebool: (name: string, value: boolean) => Promise<unknown>;
  authenticateFresh: () => Promise<unknown>;
  notify?: (message: string, level: NoticeLevel) => void;
}

interface SecuritySnapshot extends UnknownRecord {
  readonly mac?: unknown;
  readonly selinux?: unknown;
  readonly apparmor?: unknown;
}

interface SecurityOffender {
  readonly name: string;
  readonly count: number;
}

interface SecurityFix {
  readonly type: string;
  readonly title: string;
  readonly command: string;
  readonly confidence: number;
}

interface ContextMismatch {
  readonly path: string | null;
  readonly comm: string | null;
}





function parseSnapshot(value: unknown): SecuritySnapshot {
  const snapshot = asRecord(value);
  if (!snapshot) throw new Error('Invalid security snapshot');
  if (snapshot.success === false) {
    throw new Error(textValue(snapshot.error) ?? 'Security snapshot unavailable');
  }
  return snapshot;
}

function parseOffenders(value: unknown): SecurityOffender[] {
  return recordArray(value).flatMap((row) => {
    const name = textValue(row.comm) ?? textValue(row.profile);
    if (!name) return [];
    return [{ name, count: Math.max(0, finiteNumber(row.count)) }];
  });
}

function parseFixes(value: unknown): SecurityFix[] {
  return recordArray(value).flatMap((row) => {
    const title = textValue(row.title);
    if (!title) return [];
    return [{
      type: textValue(row.type) ?? 'info',
      title,
      command: textValue(row.command) ?? '',
      confidence: Math.min(1, Math.max(0, finiteNumber(row.confidence))),
    }];
  });
}

function parseMismatches(value: unknown): ContextMismatch[] {
  return recordArray(value).flatMap((row) => {
    const path = textValue(row.path);
    const comm = textValue(row.comm);
    return path || comm ? [{ path, comm }] : [];
  });
}


function badge(level: unknown): string {
  const label = textValue(level) ?? 'unknown';
  const cls = label === 'critical' ? 'severity-critical' : label === 'warning' ? 'severity-warning' : 'severity-healthy';
  return `<span class="${cls}">${escapeHtml(label)}</span>`;
}

export class SecurityView {
  readonly getSecuritySnapshot: () => Promise<unknown>;
  readonly applyRestorecon: (path: string) => Promise<unknown>;
  readonly applySetsebool: (name: string, value: boolean) => Promise<unknown>;
  readonly authenticateFresh: () => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
  root: HTMLElement | null;
  data: SecuritySnapshot | null;
  busy: boolean;
  listeners: AbortController | null;

  constructor({
    getSecuritySnapshot,
    applyRestorecon,
    applySetsebool,
    authenticateFresh,
    notify,
  }: SecurityViewOptions) {
    this.getSecuritySnapshot = getSecuritySnapshot;
    this.applyRestorecon = applyRestorecon;
    this.applySetsebool = applySetsebool;
    this.authenticateFresh = authenticateFresh;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.busy = false;
    this.listeners = null;
  }

  mount(): void {
    this.root = document.getElementById('security-content');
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

  async runRestorecon(el: HTMLElement, path: string): Promise<void> {
    this.busy = true;
    el.setAttribute('aria-busy', 'true');
    try {
      const auth = asRecord(await this.authenticateFresh());
      if (auth?.ok !== true) {
        this.notify?.(t('secAuthFailed'), 'warning');
        return;
      }
      const result = asRecord(await this.applyRestorecon(path));
      if (result?.success === true) {
        this.notify?.(t('secActionSuccess'), 'success');
        await this.refresh();
        return;
      }
      this.notify?.(textValue(result?.error) ?? t('secActionFailed'), 'error');
    } finally {
      this.busy = false;
      el.removeAttribute('aria-busy');
    }
  }

  async onClick(e: Event): Promise<void> {
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[data-sec-refresh]')) {
      await this.refresh().catch(err => logWarn('Security refresh failed:', err));
      return;
    }
    if (this.busy) return;
    const el = target.closest<HTMLElement>('[data-sec-action]');
    if (!el) return;
    const action = el.dataset.secAction;
    const path = el.dataset.path;
    if (action === 'restorecon' && path) {
      await this.runRestorecon(el, path);
      return;
    }
    this.notify?.(t('secActionFailed'), 'error');
  }

  async refresh(): Promise<void> {
    const root = this.root;
    if (!root) return;
    // The shell ships this panel aria-busy="true"; clearing it is what tells a
    // screen reader the live region may be announced again.
    root.setAttribute('aria-busy', 'true');
    root.innerHTML = loadingState(t('secLoading'));
    try {
      this.data = parseSnapshot(await this.getSecuritySnapshot());
      this.render();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      root.innerHTML = `<p class="severity-critical">${escapeHtml(message)}</p>`;
    } finally {
      root.setAttribute('aria-busy', 'false');
    }
  }

  render(): void {
    if (!this.root) return;
    const macPayload = asRecord(this.data?.mac);
    const mac = asRecord(macPayload?.framework) ?? macPayload;
    const sel = asRecord(this.data?.selinux);
    const aa = asRecord(this.data?.apparmor);
    if (sel?.available !== true && aa?.available !== true) {
      this.root.innerHTML = `<p>${escapeHtml(t('secUnavailable'))}</p>`;
      return;
    }
    const framework = textValue(mac?.label) ?? textValue(mac?.primary) ?? 'unknown';
    const selTimeline = asRecord(sel?.timeline);
    const aaTimeline = asRecord(aa?.timeline);
    const offenders = parseOffenders(selTimeline?.topOffenders ?? aaTimeline?.topProfiles);
    const mismatches = parseMismatches(sel?.mismatches);
    const fixes = parseFixes(sel?.fixes ?? aa?.fixes);
    const denialRows = offenders.slice(0, 8).map(o =>
      `<li>${escapeHtml(o.name)} — ${o.count} denial(s)</li>`
    ).join('');
    const fixRows = fixes.slice(0, 6).map(f => {
      const subject = f.title.split(' ').at(-1) ?? '';
      const path = mismatches.find(m => m.comm === subject || m.path === subject)?.path;
      const btn = f.type === 'restorecon' && path
        ? `<button type="button" class="action-btn" data-sec-action="restorecon" data-path="${escapeHtml(path)}">${escapeHtml(t('secApplyFix'))}</button>`
        : `<code>${escapeHtml(f.command ?? '')}</code>`;
      return `<li><strong>${escapeHtml(f.title)}</strong> (${Math.round((f.confidence ?? 0) * 100)}%) — ${btn}</li>`;
    }).join('');
    const mismatchRows = mismatches.slice(0, 5).map(m =>
      `<li>${escapeHtml(m.path ?? m.comm ?? '')} ${m.path ? `<button type="button" class="action-btn" data-sec-action="restorecon" data-path="${escapeHtml(m.path)}">${escapeHtml(t('secRelabel'))}</button>` : ''}</li>`
    ).join('');
    this.root.innerHTML = [
      section(t('secFramework'), `
        <p>MAC: ${escapeHtml(framework)} · SELinux: ${escapeHtml(textValue(sel?.enforcing) ?? '—')} · AppArmor profiles: ${Math.max(0, finiteNumber(asRecord(aa?.status)?.total))}</p>
        <p>${badge(asRecord(sel?.health)?.level ?? 'ok')} ${Math.max(0, finiteNumber(selTimeline?.total ?? aaTimeline?.total))} denials · ${mismatches.length} context mismatches</p>
      `),
      section(t('secDenialTimeline'), `<ul>${denialRows || `<li>${escapeHtml(t('secNone'))}</li>`}</ul>`),
      section(t('secSafeFixes'), `<ol>${fixRows || `<li>${escapeHtml(t('secNone'))}</li>`}</ol>`),
      mismatchRows ? section(t('secContextMismatch'), `<ul>${mismatchRows}</ul>`) : '',
      `<button type="button" class="action-btn" data-sec-refresh>${escapeHtml(t('refresh'))}</button>`,
    ].join('');
  }
}
