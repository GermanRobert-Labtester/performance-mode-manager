import { escapeHtml, section } from './gui-dom.js';
import { t } from './i18n.js';
import {
  JOURNAL_CRIT_BYTES,
  badge,
  button,
  formatBytes,
} from './gui-health-parse.js';
import type { HealthSnapshot } from './gui-health-parse.js';
import { asPackageCacheCategory } from '../shared/ipc-validate.js';


export function renderAlerts(data: HealthSnapshot): string {
    const alerts = data?.alerts ?? [];
    if (!alerts.length) return section(t('hlAlertsTitle'), `<p>${badge('healthy')} ${escapeHtml(t('hlNoAlerts'))}</p>`);
    return section(t('hlAlertsTitle'), `<ul class="adv-list">${alerts.map(alert => `<li>${badge('warning')} ${escapeHtml(alert)}</li>`).join('')}</ul>`);
  }

export function renderDns(data: HealthSnapshot): string {
    const dns = data?.dns;
    if (!dns?.available) return section(t('hlDnsTitle'), `<p class="monitor-hint">${escapeHtml(t('hlDnsUnavailable'))}</p>`);
    const percent = dns.hitRatePct !== null ? `${dns.hitRatePct.toFixed(1)}%` : '—';
    return section(t('hlDnsTitle'), `<p>${badge(dns.slow ? 'warning' : 'healthy')} ${escapeHtml(t('hlDnsHitRate'))}: <strong>${percent}</strong>
      · cache ${dns.cacheSize ?? '—'} · hits ${dns.hits ?? '—'} / misses ${dns.misses ?? '—'}</p>
      ${dns.suggestion ? `<p class="monitor-hint">${escapeHtml(dns.suggestion)}</p>` : ''}`);
  }

export function renderJournal(data: HealthSnapshot): string {
    const journal = data?.journal;
    if (!journal) return '';
    const percent = journal.bytes ? Math.min(100, Math.max(0, (journal.bytes / JOURNAL_CRIT_BYTES) * 100)) : 0;
    return section(t('hlJournalTitle'), `<p>${badge(journal.level)} ${escapeHtml(t('hlJournalUsage'))}: <strong>${escapeHtml(journal.human)}</strong></p>
      <div class="hl-progress" role="progressbar" aria-valuenow="${percent.toFixed(0)}" aria-valuemin="0" aria-valuemax="100"><div class="hl-progress-bar ${journal.level}" style="width:${percent.toFixed(0)}%"></div></div>
      <p class="monitor-hint">SystemMaxUse=${escapeHtml(journal.conf.systemMaxUse)} · Storage=${escapeHtml(journal.conf.storage)}</p>
      ${button(t('hlVacuumJournal'), 'vacuum-journal', 'data-size="500M"')}${button(t('hlJournalLimit'), 'journal-max', 'data-value="500M"')}`);
  }

export function renderUsb(data: HealthSnapshot): string {
    const devices = data?.usbDevices ?? [];
    if (!devices.length) return section(t('hlUsbTitle'), `<p class="monitor-hint">${escapeHtml(t('hlUsbNone'))}</p>`);
    const html = devices.slice(0, 12).map((device) => {
      const toggle = device.path
        ? button(device.enabled ? t('hlUsbDisableAs') : t('hlUsbEnableAs'), 'usb-toggle', `data-path="${escapeHtml(device.path)}" data-enable="${device.enabled ? '0' : '1'}"`)
        : '';
      return `<li>${badge(device.enabled ? 'info' : 'healthy')} <code>${escapeHtml(device.sysfsName)}</code>
        ${escapeHtml(device.product || device.manufacturer)} · ${escapeHtml(device.label)} ${toggle}</li>`;
    }).join('');
    return section(t('hlUsbTitle'), `<ul class="adv-list">${html}</ul>`);
  }

export function renderCoredump(data: HealthSnapshot): string {
    const coredump = data?.coredump;
    if (!coredump) return '';
    return section(t('hlCoredumpTitle'), `<p>${badge(coredump.bytes > 500 * 1024 ** 2 ? 'warning' : 'healthy')} ${coredump.count} dumps · ${formatBytes(coredump.bytes)}</p>
      <p class="monitor-hint">MaxUse=${escapeHtml(coredump.maxUse)}</p>${button(t('hlPurgeCoredumps'), 'purge-coredump')}${button(t('hlCoredumpLimits'), 'coredump-conf')}`);
  }

export function renderSmart(data: HealthSnapshot): string {
    const devices = data?.smartDevices ?? [];
    if (!devices.length) return section(t('hlSmartTitle'), `<p class="monitor-hint">${escapeHtml(t('hlSmartUnavailable'))}</p>`);
    const html = devices.map(device => `<li>${badge(device.level)} <code>${escapeHtml(device.device)}</code>
      ${device.type === 'nvme' ? `wear ${device.percentageUsed ?? '—'}%` : `health ${escapeHtml(device.health)}`}${device.temperatureC !== null ? ` · ${device.temperatureC}°C` : ''}</li>`).join('');
    return section(t('hlSmartTitle'), `<ul class="adv-list">${html}</ul>`);
  }

export function renderPackages(data: HealthSnapshot): string {
    if (!data?.packageRows.length) return '';
    const html = data.packageRows.map((row) => {
      const category = asPackageCacheCategory(row.category);
      const clean = category ? button(t('hlClean'), 'clean-cache', `data-category="${category}"`) : '';
      return `<li>${escapeHtml(row.category)}: ${row.bytes !== null ? formatBytes(row.bytes) : `${row.count ?? 0} items`} ${clean}</li>`;
    }).join('');
    return section(t('hlPackagesTitle'), `<ul class="adv-list">${html}</ul><p>${escapeHtml(t('hlPackagesTotal'))}: ${formatBytes(data.packageTotalBytes)}</p>`);
  }

export function renderLogrotate(data: HealthSnapshot): string {
    const flagged = data?.logrotateFlagged ?? [];
    if (!flagged.length) return section(t('hlLogrotateTitle'), `<p>${badge('healthy')} ${escapeHtml(t('hlLogrotateOk'))}</p>`);
    return section(t('hlLogrotateTitle'), `<ul class="adv-list">${flagged.slice(0, 8).map(row => `<li>${badge('warning')} ${escapeHtml(row.name)}: ${escapeHtml(row.issues.join('; '))}</li>`).join('')}</ul>`);
  }

export function renderCron(data: HealthSnapshot): string {
    return section(t('hlCronTitle'), `<p>${data?.cronCount ?? 0} ${escapeHtml(t('hlCronEntries'))}</p>`);
  }

export function renderEnv(data: HealthSnapshot): string {
    const environment = data?.environment;
    const hints = (environment?.waylandHints ?? []).map(hint => `<li>${badge('suggestion')} ${escapeHtml(hint)}</li>`).join('');
    const variables = (environment?.vars ?? []).slice(0, 15).map(variable =>
      `<li><code>${escapeHtml(variable.name)}</code>=${escapeHtml(variable.value.slice(0, 60))} <span class="monitor-hint">${escapeHtml(variable.source)}</span></li>`).join('');
    return section(t('hlEnvTitle'), `<ul class="adv-list">${hints}${variables}</ul>`);
  }

export function renderLocale(data: HealthSnapshot): string {
    const locale = data?.locale;
    const issues = (locale?.issues ?? []).map(issue => `<li>${badge('warning')} ${escapeHtml(issue)}</li>`).join('');
    return section(t('hlLocaleTitle'), `<p>LANG=${escapeHtml(locale?.lang ?? '—')} · TZ=${escapeHtml(locale?.timezone ?? '—')} · NTP=${escapeHtml(locale?.ntp ?? '—')}</p><ul class="adv-list">${issues}</ul>`);
  }

export function renderDot(data: HealthSnapshot): string {
    const dot = data?.dot;
    return section(t('hlDotTitle'), `<p>DNSOverTLS=${escapeHtml(dot?.dnsOverTls ?? 'no')} · DNS=${escapeHtml(dot?.dns.join(', ') || '—')}</p>
      ${button('Cloudflare DoT', 'apply-dot', 'data-provider="cloudflare"')}${button('Quad9 DoT', 'apply-dot', 'data-provider="quad9"')}`);
  }

export function renderTempCache(data: HealthSnapshot): string {
    const temp = data?.tempCache;
    const rows = (temp?.dirs ?? []).map(directory => `<li>${badge(directory.reclaimable ? 'suggestion' : 'healthy')} ${escapeHtml(directory.name)}: ${formatBytes(directory.bytes)}</li>`).join('');
    return section(t('hlCacheTitle'), `<p>/tmp tmpfs: ${badge(temp?.tmpOnTmpfs ? 'healthy' : 'warning')}</p><ul class="adv-list">${rows}</ul>`);
  }

export function renderTimers(data: HealthSnapshot): string {
    const timers = data?.timers;
    const collisions = (timers?.collisions ?? []).slice(0, 5).map(row => `<li>${badge('warning')} ${escapeHtml(row)}</li>`).join('');
    return section(t('hlTimersTitle'), `<p>${timers?.rawCount ?? 0} timers · ${timers?.collisionCount ?? 0} collision clusters</p><ul class="adv-list">${collisions}</ul>`);
  }

export function renderRestart(data: HealthSnapshot): string {
    const flagged = (data?.restartFlagged ?? []).slice(0, 6);
    if (!flagged.length) return section(t('hlRestartTitle'), `<p>${badge('healthy')} ${escapeHtml(t('hlRestartOk'))}</p>`);
    return section(t('hlRestartTitle'), `<ul class="adv-list">${flagged.map(row => `<li>${badge('warning')} ${escapeHtml(row.unit)}: ${escapeHtml(row.issues[0] ?? '')}</li>`).join('')}</ul>`);
  }

export function renderKernel(data: HealthSnapshot): string {
    const messages = (data?.kernelMessages ?? []).filter(message => message.matched || message.priority === 'warning').slice(0, 8);
    if (!messages.length) return section(t('hlKernelTitle'), `<p>${badge('healthy')} ${escapeHtml(t('hlKernelOk'))}</p>`);
    return section(t('hlKernelTitle'), `<ul class="adv-list">${messages.map(message => `<li>${badge('warning')} ${escapeHtml(message.fix || message.line)}</li>`).join('')}</ul>`);
  }

export function renderDeep(data: HealthSnapshot): string {
    const metrics = data?.deepMetrics;
    const motd = data?.motdPreview ? button(t('hlInstallMotd'), 'install-motd') : '';
    return section(t('hlDeepTitle'), `<p>bpftrace=${metrics?.bpftrace ? 'yes' : 'no'} · bcc=${metrics?.bcc ? 'yes' : 'no'} · perf=${metrics?.perf ? 'yes' : 'no'} · kpatch=${metrics?.kpatch ? 'yes' : 'no'}</p>
      <p class="monitor-hint">${escapeHtml(metrics?.note ?? '')}</p><p>${escapeHtml(data?.sandboxNote ?? '')}</p>${motd}`);
  }

export function renderHealthHtml(data: HealthSnapshot): string {

    return `<div class="adv-toolbar"><button type="button" class="action-btn" data-hl-refresh>${escapeHtml(t('hlRefresh'))}</button></div>
      ${renderAlerts(data)}${renderDns(data)}${renderJournal(data)}${renderUsb(data)}${renderCoredump(data)}${renderSmart(data)}
      ${renderPackages(data)}${renderLogrotate(data)}${renderCron(data)}${renderEnv(data)}${renderLocale(data)}${renderDot(data)}
      ${renderTempCache(data)}${renderTimers(data)}${renderRestart(data)}${renderKernel(data)}${renderDeep(data)}`;
  
}
