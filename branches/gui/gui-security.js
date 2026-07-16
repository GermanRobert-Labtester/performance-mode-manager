// MAC framework wizard: SELinux / AppArmor denials and safe fixes.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

function section(title, body) {
  return `<section class="intel-section"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

function badge(level) {
  const cls = level === 'critical' ? 'severity-critical' : level === 'warning' ? 'severity-warning' : 'severity-ok';
  return `<span class="${cls}">${escapeHtml(level ?? 'unknown')}</span>`;
}

export class SecurityView {
  constructor({
    getSecuritySnapshot,
    applyRestorecon,
    applySetsebool,
    authenticateFresh,
    notify,
  }) {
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

  mount() {
    this.root = document.getElementById('security-content');
    if (!this.root) return;
    this.listeners = new AbortController();
    this.root.addEventListener('click', (e) => this.onClick(e), { signal: this.listeners.signal });
  }

  destroy() {
    this.listeners?.abort();
    this.listeners = null;
    this.root = null;
    this.data = null;
  }

  async onClick(e) {
    if (e.target.closest('[data-sec-refresh]')) {
      await this.refresh().catch(err => logWarn('Security refresh failed:', err));
      return;
    }
    if (this.busy) return;
    const el = e.target.closest('[data-sec-action]');
    if (!el) return;
    this.busy = true;
    el.setAttribute('aria-busy', 'true');
    try {
      const auth = await this.authenticateFresh();
      if (!auth?.ok) { this.notify?.(t('secAuthFailed'), 'warning'); return; }
      let result;
      if (el.dataset.secAction === 'restorecon') {
        result = await this.applyRestorecon(el.dataset.path);
      }
      if (result?.success) {
        this.notify?.(t('secActionSuccess'), 'success');
        await this.refresh();
      } else {
        this.notify?.(result?.error ?? t('secActionFailed'), 'error');
      }
    } finally {
      this.busy = false;
      el.removeAttribute('aria-busy');
    }
  }

  async refresh() {
    if (!this.root) return;
    this.root.innerHTML = loadingState(t('secLoading'));
    try {
      this.data = await this.getSecuritySnapshot();
      this.render();
    } catch (error) {
      this.root.innerHTML = `<p class="severity-critical">${escapeHtml(error?.message ?? String(error))}</p>`;
    }
  }

  render() {
    const mac = this.data?.mac?.framework ?? this.data?.mac;
    const sel = this.data?.selinux;
    const aa = this.data?.apparmor;
    if (!sel?.available && !aa?.available) {
      this.root.innerHTML = `<p>${escapeHtml(t('secUnavailable'))}</p>`;
      return;
    }
    const framework = mac?.label ?? mac?.primary ?? 'unknown';
    const denialRows = (sel?.timeline?.topOffenders ?? aa?.timeline?.topOffenders ?? []).slice(0, 8).map(o =>
      `<li>${escapeHtml(o.comm)} — ${o.count} denial(s)</li>`
    ).join('');
    const fixRows = (sel?.fixes ?? aa?.fixes ?? []).slice(0, 6).map(f => {
      const path = sel?.mismatches?.find(m => m.comm === f.title?.split(' ').pop())?.path;
      const btn = f.type === 'restorecon' && path
        ? `<button type="button" class="action-btn" data-sec-action="restorecon" data-path="${escapeHtml(path)}">${escapeHtml(t('secApplyFix'))}</button>`
        : `<code>${escapeHtml(f.command ?? '')}</code>`;
      return `<li><strong>${escapeHtml(f.title)}</strong> (${Math.round((f.confidence ?? 0) * 100)}%) — ${btn}</li>`;
    }).join('');
    const mismatchRows = (sel?.mismatches ?? []).slice(0, 5).map(m =>
      `<li>${escapeHtml(m.path ?? m.comm ?? '')} ${m.path ? `<button type="button" class="action-btn" data-sec-action="restorecon" data-path="${escapeHtml(m.path)}">${escapeHtml(t('secRelabel'))}</button>` : ''}</li>`
    ).join('');
    this.root.innerHTML = [
      section(t('secFramework'), `
        <p>MAC: ${escapeHtml(framework)} · SELinux: ${escapeHtml(sel?.enforcing ?? '—')} · AppArmor profiles: ${aa?.status?.total ?? 0}</p>
        <p>${badge(sel?.health?.level ?? 'ok')} ${sel?.timeline?.total ?? 0} denials · ${sel?.mismatches?.length ?? 0} context mismatches</p>
      `),
      section(t('secDenialTimeline'), `<ul>${denialRows || `<li>${escapeHtml(t('secNone'))}</li>`}</ul>`),
      section(t('secSafeFixes'), `<ol>${fixRows || `<li>${escapeHtml(t('secNone'))}</li>`}</ol>`),
      mismatchRows ? section(t('secContextMismatch'), `<ul>${mismatchRows}</ul>`) : '',
      `<button type="button" class="action-btn" data-sec-refresh>${escapeHtml(t('refresh'))}</button>`,
    ].join('');
  }
}