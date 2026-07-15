// System health: DNS cache, journal, USB, coredumps, SMART, packages, env, locale, timers, dmesg.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';
import { SEMANTIC_SEVERITY } from '../shared/monitoring/advanced-tuning-intelligence.js';

const JOURNAL_CRIT_BYTES = 2 * 1024 ** 3;

function section(title, body) {
  return `<section class="intel-section"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

function badge(level) {
  const meta = SEMANTIC_SEVERITY[level] ?? SEMANTIC_SEVERITY.info;
  return `<span class="${meta.guiClass}">${escapeHtml(meta.prefix)}</span>`;
}

function btn(label, action, attrs = '') {
  return `<button type="button" class="action-btn" data-hl-action="${escapeHtml(action)}" ${attrs}>${escapeHtml(label)}</button>`;
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = bytes;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u += 1; }
  return `${v.toFixed(1)} ${units[u]}`;
}

export class HealthView {
  constructor({
    getSystemHealthSnapshot,
    vacuumJournal,
    setJournaldMaxUse,
    setUsbAutosuspend,
    purgeCoredumps,
    updateCoredumpConf,
    installMotdScript,
    cleanPackageCache,
    applyDnsOverTls,
    authenticateFresh,
    notify,
  }) {
    this.getSystemHealthSnapshot = getSystemHealthSnapshot;
    this.vacuumJournal = vacuumJournal;
    this.setJournaldMaxUse = setJournaldMaxUse;
    this.setUsbAutosuspend = setUsbAutosuspend;
    this.purgeCoredumps = purgeCoredumps;
    this.updateCoredumpConf = updateCoredumpConf;
    this.installMotdScript = installMotdScript;
    this.cleanPackageCache = cleanPackageCache;
    this.applyDnsOverTls = applyDnsOverTls;
    this.authenticateFresh = authenticateFresh;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.listeners = null;
    this.busy = false;
  }

  mount() {
    this.root = document.getElementById('health-content');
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
    if (e.target.closest('[data-hl-refresh]')) {
      await this.refresh().catch(err => logWarn('Health refresh failed:', err));
      return;
    }
    if (this.busy) return;
    const el = e.target.closest('[data-hl-action]');
    if (!el) return;
    this.busy = true;
    el.setAttribute('aria-busy', 'true');
    try {
      const action = el.dataset.hlAction;
      let result;
      if (action === 'vacuum-journal') {
        const auth = await this.authenticateFresh();
        if (!auth?.ok) { this.notify?.(t('hlAuthFailed'), 'warning'); return; }
        result = await this.vacuumJournal(el.dataset.size || '500M');
      } else if (action === 'journal-max') {
        const auth = await this.authenticateFresh();
        if (!auth?.ok) { this.notify?.(t('hlAuthFailed'), 'warning'); return; }
        result = await this.setJournaldMaxUse(el.dataset.value || '500M');
      } else if (action === 'usb-toggle') {
        result = await this.setUsbAutosuspend(el.dataset.path, el.dataset.enable === '1');
      } else if (action === 'purge-coredump') {
        const auth = await this.authenticateFresh();
        if (!auth?.ok) { this.notify?.(t('hlAuthFailed'), 'warning'); return; }
        result = await this.purgeCoredumps();
      } else if (action === 'coredump-conf') {
        const auth = await this.authenticateFresh();
        if (!auth?.ok) { this.notify?.(t('hlAuthFailed'), 'warning'); return; }
        result = await this.updateCoredumpConf({ MaxUse: '1G', KeepFree: '2G' });
      } else if (action === 'install-motd') {
        result = await this.installMotdScript(this.data?.motdPreview ?? '');
      } else if (action === 'clean-cache') {
        const auth = await this.authenticateFresh();
        if (!auth?.ok) { this.notify?.(t('hlAuthFailed'), 'warning'); return; }
        result = await this.cleanPackageCache(el.dataset.category);
      } else if (action === 'apply-dot') {
        const auth = await this.authenticateFresh();
        if (!auth?.ok) { this.notify?.(t('hlAuthFailed'), 'warning'); return; }
        result = await this.applyDnsOverTls(el.dataset.provider || 'cloudflare');
      }
      if (result?.success) {
        this.notify?.(t('hlActionSuccess'), 'success');
        await this.refresh();
      } else if (result) {
        this.notify?.(result.error || t('hlActionFailed'), 'error');
      }
    } catch (error) {
      logWarn('Health action failed:', error);
      this.notify?.(t('hlActionFailed'), 'error');
    } finally {
      this.busy = false;
      el.removeAttribute('aria-busy');
    }
  }

  async refresh() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = loadingState(t('hlSampling'));
    try {
      this.data = await this.getSystemHealthSnapshot();
      this.render();
    } catch (error) {
      this.root.innerHTML = `<p>${escapeHtml(t('hlFailed'))}</p>${btn(t('retry'), 'refresh', 'data-hl-refresh')}`;
    } finally {
      this.root.removeAttribute('aria-busy');
    }
  }

  renderAlerts() {
    const alerts = this.data?.alerts ?? [];
    if (!alerts.length) {
      return section(t('hlAlertsTitle'), `<p>${badge('healthy')} ${escapeHtml(t('hlNoAlerts'))}</p>`);
    }
    const list = alerts.map(a => `<li>${badge('warning')} ${escapeHtml(a)}</li>`).join('');
    return section(t('hlAlertsTitle'), `<ul class="adv-list">${list}</ul>`);
  }

  renderDns() {
    const dns = this.data?.dns;
    if (!dns?.available) return section(t('hlDnsTitle'), `<p class="monitor-hint">${escapeHtml(t('hlDnsUnavailable'))}</p>`);
    const level = dns.slow ? 'warning' : 'healthy';
    const pct = dns.hitRatePct != null ? `${dns.hitRatePct.toFixed(1)}%` : '—';
    return section(t('hlDnsTitle'), `
      <p>${badge(level)} ${escapeHtml(t('hlDnsHitRate'))}: <strong>${pct}</strong>
        · cache ${dns.cacheSize ?? '—'} · hits ${dns.hits ?? '—'} / misses ${dns.misses ?? '—'}</p>
      ${dns.suggestion ? `<p class="monitor-hint">${escapeHtml(dns.suggestion)}</p>` : ''}
    `);
  }

  renderJournal() {
    const j = this.data?.journal;
    if (!j) return '';
    const level = j.level ?? 'info';
    const pct = j.bytes ? Math.min(100, (j.bytes / JOURNAL_CRIT_BYTES) * 100) : 0;
    return section(t('hlJournalTitle'), `
      <p>${badge(level)} ${escapeHtml(t('hlJournalUsage'))}: <strong>${escapeHtml(j.human ?? '—')}</strong></p>
      <div class="hl-progress" role="progressbar" aria-valuenow="${pct.toFixed(0)}" aria-valuemin="0" aria-valuemax="100">
        <div class="hl-progress-bar ${level}" style="width:${pct.toFixed(0)}%"></div>
      </div>
      <p class="monitor-hint">SystemMaxUse=${escapeHtml(j.conf?.systemMaxUse ?? 'default')} · Storage=${escapeHtml(j.conf?.storage ?? 'auto')}</p>
      ${btn(t('hlVacuumJournal'), 'vacuum-journal', 'data-size="500M"')}
      ${btn(t('hlJournalLimit'), 'journal-max', 'data-value="500M"')}
    `);
  }

  renderUsb() {
    const usb = this.data?.usb;
    const devices = usb?.devices ?? [];
    if (!devices.length) return section(t('hlUsbTitle'), `<p class="monitor-hint">${escapeHtml(t('hlUsbNone'))}</p>`);
    const rows = devices.slice(0, 12).map(d => {
      const level = d.enabled ? 'info' : 'healthy';
      const toggle = d.path
        ? btn(d.enabled ? t('hlUsbDisableAs') : t('hlUsbEnableAs'), 'usb-toggle',
          `data-path="${escapeHtml(d.path)}" data-enable="${d.enabled ? '0' : '1'}"`)
        : '';
      return `<li>${badge(level)} <code>${escapeHtml(d.sysfsName)}</code>
        ${escapeHtml(d.product ?? d.manufacturer ?? '')} · ${escapeHtml(d.label)} ${toggle}</li>`;
    }).join('');
    return section(t('hlUsbTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

  renderCoredump() {
    const c = this.data?.coredump;
    if (!c) return '';
    return section(t('hlCoredumpTitle'), `
      <p>${badge(c.bytes > 500 * 1024 ** 2 ? 'warning' : 'healthy')}
        ${c.count} dumps · ${formatBytes(c.bytes)}</p>
      <p class="monitor-hint">MaxUse=${escapeHtml(c.conf?.maxUse ?? 'default')}</p>
      ${btn(t('hlPurgeCoredumps'), 'purge-coredump')}
      ${btn(t('hlCoredumpLimits'), 'coredump-conf')}
    `);
  }

  renderSmart() {
    const smart = this.data?.smart;
    if (!smart?.devices?.length) {
      return section(t('hlSmartTitle'), `<p class="monitor-hint">${escapeHtml(t('hlSmartUnavailable'))}</p>`);
    }
    const rows = smart.devices.map(d => `<li>${badge(d.level)}
      <code>${escapeHtml(d.device)}</code>
      ${d.type === 'nvme' ? `wear ${d.percentageUsed ?? '—'}%` : `health ${escapeHtml(d.health ?? '—')}`}
      ${d.temperatureC != null ? ` · ${d.temperatureC}°C` : ''}</li>`).join('');
    return section(t('hlSmartTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

  renderPackages() {
    const pk = this.data?.packages;
    if (!pk?.rows?.length) return '';
    const rows = pk.rows.map(r => `<li>${escapeHtml(r.category)}: ${r.bytes != null ? formatBytes(r.bytes) : `${r.count ?? 0} items`}
      ${['dnf', 'dnf-autoremove', 'flatpak-unused'].includes(r.category)
        ? btn(t('hlClean'), 'clean-cache', `data-category="${escapeHtml(r.category === 'dnf' ? 'dnf' : r.category)}"`)
        : ''}</li>`).join('');
    return section(t('hlPackagesTitle'), `<ul class="adv-list">${rows}</ul><p>${escapeHtml(t('hlPackagesTotal'))}: ${formatBytes(pk.totalBytes)}</p>`);
  }

  renderLogrotate() {
    const flagged = this.data?.logrotate?.flagged ?? [];
    if (!flagged.length) return section(t('hlLogrotateTitle'), `<p>${badge('healthy')} ${escapeHtml(t('hlLogrotateOk'))}</p>`);
    const rows = flagged.slice(0, 8).map(c => `<li>${badge('warning')} ${escapeHtml(c.name)}: ${escapeHtml(c.issues.join('; '))}</li>`).join('');
    return section(t('hlLogrotateTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

  renderCron() {
    const cron = this.data?.cron;
    return section(t('hlCronTitle'), `<p>${cron?.count ?? 0} ${escapeHtml(t('hlCronEntries'))}</p>`);
  }

  renderEnv() {
    const env = this.data?.environment;
    const hints = (env?.waylandHints ?? []).map(h => `<li>${badge('suggestion')} ${escapeHtml(h)}</li>`).join('');
    const vars = (env?.vars ?? []).slice(0, 15).map(v =>
      `<li><code>${escapeHtml(v.name)}</code>=${escapeHtml(v.value.slice(0, 60))} <span class="monitor-hint">${escapeHtml(v.source)}</span></li>`
    ).join('');
    return section(t('hlEnvTitle'), `<ul class="adv-list">${hints}${vars}</ul>`);
  }

  renderLocale() {
    const loc = this.data?.locale;
    const issues = (loc?.issues ?? []).map(i => `<li>${badge('warning')} ${escapeHtml(i)}</li>`).join('');
    return section(t('hlLocaleTitle'), `
      <p>LANG=${escapeHtml(loc?.locale?.lang ?? '—')} · TZ=${escapeHtml(loc?.time?.timezone ?? '—')}
        · NTP=${escapeHtml(loc?.time?.ntp ?? '—')}</p>
      <ul class="adv-list">${issues}</ul>
    `);
  }

  renderDot() {
    const dot = this.data?.dot;
    return section(t('hlDotTitle'), `
      <p>DNSOverTLS=${escapeHtml(dot?.dnsOverTls ?? 'no')} · DNS=${escapeHtml((dot?.dns ?? []).join(', ') || '—')}</p>
      ${btn('Cloudflare DoT', 'apply-dot', 'data-provider="cloudflare"')}
      ${btn('Quad9 DoT', 'apply-dot', 'data-provider="quad9"')}
    `);
  }

  renderTempCache() {
    const tc = this.data?.tempCache;
    const rows = (tc?.dirs ?? []).map(d => `<li>${badge(d.reclaimable ? 'suggestion' : 'healthy')}
      ${escapeHtml(d.name)}: ${formatBytes(d.bytes)}</li>`).join('');
    const tmpfs = tc?.tmpOnTmpfs ? badge('healthy') : badge('warning');
    return section(t('hlCacheTitle'), `<p>/tmp tmpfs: ${tmpfs}</p><ul class="adv-list">${rows}</ul>`);
  }

  renderTimers() {
    const tg = this.data?.timerGantt;
    const collisions = (tg?.collisions ?? []).slice(0, 5).map(c =>
      `<li>${badge('warning')} ${escapeHtml(c.window ?? c.note ?? JSON.stringify(c))}</li>`
    ).join('');
    return section(t('hlTimersTitle'), `
      <p>${tg?.rawCount ?? 0} timers · ${(tg?.collisions ?? []).length} collision clusters</p>
      <ul class="adv-list">${collisions}</ul>
    `);
  }

  renderRestart() {
    const flagged = (this.data?.restartAudit?.flagged ?? []).slice(0, 6);
    if (!flagged.length) return section(t('hlRestartTitle'), `<p>${badge('healthy')} ${escapeHtml(t('hlRestartOk'))}</p>`);
    const rows = flagged.map(s => `<li>${badge('warning')} ${escapeHtml(s.unit)}: ${escapeHtml(s.issues[0])}</li>`).join('');
    return section(t('hlRestartTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

  renderKernel() {
    const msgs = (this.data?.kernelRing?.messages ?? []).filter(m => m.match || m.priority === 'warning').slice(0, 8);
    if (!msgs.length) return section(t('hlKernelTitle'), `<p>${badge('healthy')} ${escapeHtml(t('hlKernelOk'))}</p>`);
    const rows = msgs.map(m => `<li>${badge('warning')} ${escapeHtml(m.match?.fix ?? m.line)}</li>`).join('');
    return section(t('hlKernelTitle'), `<ul class="adv-list">${rows}</ul>`);
  }

  renderDeep() {
    const d = this.data?.deepMetrics;
    const sandbox = this.data?.sandbox;
    return section(t('hlDeepTitle'), `
      <p>bpftrace=${d?.bpftrace ? 'yes' : 'no'} · bcc=${d?.bcc ? 'yes' : 'no'} · perf=${d?.perf ? 'yes' : 'no'} · kpatch=${d?.kpatch ? 'yes' : 'no'}</p>
      <p class="monitor-hint">${escapeHtml(d?.note ?? '')}</p>
      <p>${escapeHtml(sandbox?.note ?? '')}</p>
      ${btn(t('hlInstallMotd'), 'install-motd')}
    `);
  }

  render() {
    if (!this.root || !this.data) return;
    this.root.innerHTML = `
      <div class="adv-toolbar"><button type="button" class="action-btn" data-hl-refresh>${escapeHtml(t('hlRefresh'))}</button></div>
      ${this.renderAlerts()}
      ${this.renderDns()}
      ${this.renderJournal()}
      ${this.renderUsb()}
      ${this.renderCoredump()}
      ${this.renderSmart()}
      ${this.renderPackages()}
      ${this.renderLogrotate()}
      ${this.renderCron()}
      ${this.renderEnv()}
      ${this.renderLocale()}
      ${this.renderDot()}
      ${this.renderTempCache()}
      ${this.renderTimers()}
      ${this.renderRestart()}
      ${this.renderKernel()}
      ${this.renderDeep()}
    `;
  }
}