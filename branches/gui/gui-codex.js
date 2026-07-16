// GUI: Codex deep diagnostics — immediate system forensics.
import { escapeHtml, loadingState } from './gui-dom.js';
import { warn as logWarn } from './log.js';
import { t } from './i18n.js';

function section(title, body) {
  return `<section class="intel-section"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

function badge(level) {
  const cls = level === 'critical' ? 'severity-critical' : level === 'warning' ? 'severity-warning' : 'severity-ok';
  return `<span class="${cls}">${escapeHtml(level)}</span>`;
}

export class CodexView {
  constructor({
    getCodexSnapshot,
    saveSysctlBaseline,
    runBpftraceScript,
    checkCodexUpdates,
    getPluginCatalog,
    installPlugin,
    removePlugin,
    exportCommunityImpact,
    notify,
  }) {
    this.getCodexSnapshot = getCodexSnapshot;
    this.saveSysctlBaseline = saveSysctlBaseline;
    this.runBpftraceScript = runBpftraceScript;
    this.checkCodexUpdates = checkCodexUpdates;
    this.getPluginCatalog = getPluginCatalog;
    this.installPlugin = installPlugin;
    this.removePlugin = removePlugin;
    this.exportCommunityImpact = exportCommunityImpact;
    this.notify = notify;
    this.root = null;
    this.data = null;
    this.listeners = null;
    this.busy = false;
  }

  mount() {
    this.root = document.getElementById('codex-content');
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
    const btn = e.target.closest('[data-codex-action]');
    if (!btn || this.busy) return;
    const action = btn.dataset.codexAction;
    try {
      this.busy = true;
      if (action === 'refresh') await this.refresh();
      if (action === 'baseline') {
        const res = await this.saveSysctlBaseline();
        this.notify(t('codexBaselineSaved', { count: res.saved }), 'success');
        await this.refresh();
      }
      if (action === 'updates') {
        const res = await this.checkCodexUpdates();
        const msg = res.updateAvailable
          ? t('codexUpdateAvailable', { version: res.version })
          : t('codexUpToDate');
        this.notify(msg, res.updateAvailable ? 'info' : 'success');
      }
      if (action === 'bpftrace') {
        const id = btn.dataset.scriptId;
        this.notify(t('codexBpftraceRunning', { id }), 'info');
        const res = await this.runBpftraceScript(id, 15);
        if (res.success) this.notify(t('codexBpftraceDone'), 'success');
        else this.notify(res.error ?? t('codexBpftraceFailed'), 'error');
      }
      if (action === 'install-plugin') {
        const { pluginId, pluginUrl, pluginSha } = btn.dataset;
        const res = await this.installPlugin({
          id: pluginId,
          url: pluginUrl,
          sha256: pluginSha || undefined,
          capabilities: ['read-only'],
        });
        if (res.success) {
          this.notify(t('codexPluginInstalled', { id: pluginId }), 'success');
          await this.refresh();
        } else {
          this.notify(res.error ?? t('codexPluginInstallFailed'), 'error');
        }
      }
      if (action === 'remove-plugin') {
        const res = await this.removePlugin(btn.dataset.pluginId);
        if (res.success) {
          this.notify(t('codexPluginRemoved', { id: btn.dataset.pluginId }), 'success');
          await this.refresh();
        } else {
          this.notify(res.error ?? t('codexPluginRemoveFailed'), 'error');
        }
      }
      if (action === 'export-ansible') {
        const yaml = this.data?.selfImprovement?.ansiblePlaybookYaml
          ?? JSON.stringify(this.data?.selfImprovement?.ansiblePlaybook ?? {}, null, 2);
        await navigator.clipboard.writeText(yaml);
        this.notify(t('codexAnsibleCopied'), 'success');
      }
      if (action === 'export-shell') {
        const script = this.data?.selfImprovement?.shellScript ?? '';
        await navigator.clipboard.writeText(script);
        this.notify(t('codexShellCopied'), 'success');
      }
      if (action === 'export-community') {
        const res = await this.exportCommunityImpact(true);
        if (!res.allowed) {
          this.notify(t('codexCommunityDenied'), 'warning');
          return;
        }
        await navigator.clipboard.writeText(JSON.stringify(res, null, 2));
        this.notify(t('codexCommunityCopied'), 'success');
      }
      if (action === 'refresh-catalog') {
        const res = await this.getPluginCatalog('');
        if (this.data?.plugins) {
          this.data.plugins.catalog = res.plugins?.slice(0, 20) ?? [];
          this.data.plugins.catalogOffline = Boolean(res.offline);
        }
        this.render();
        this.notify(res.offline ? t('codexCatalogOffline') : t('codexCatalogRefreshed'), res.offline ? 'warning' : 'success');
      }
    } catch (err) {
      logWarn('Codex action failed:', err);
      this.notify(err.message, 'error');
    } finally {
      this.busy = false;
    }
  }

  async refresh() {
    if (!this.root) return;
    this.root.innerHTML = loadingState(t('codexLoading'));
    try {
      this.data = await this.getCodexSnapshot();
      this.render();
    } catch (err) {
      this.root.innerHTML = `<p class="error-text">${escapeHtml(err.message)}</p>`;
    }
  }

  render() {
    const d = this.data;
    if (!d) return;
    const parts = [];

    const sensorRows = [
      ...(d.sensors?.hwmon ?? []).flatMap(chip => (chip.sensors ?? []).slice(0, 4).map(s =>
        `<li class="severity-${s.status ?? 'unknown'}">${escapeHtml(s.displayName)}: ${s.value}${s.type === 'temp' ? ' m°C' : s.type === 'fan' ? ' RPM' : ''}</li>`
      )),
      ...(d.sensors?.libsensors ?? []).flatMap(chip => (chip.sensors ?? []).slice(0, 3).map(s =>
        `<li class="severity-${s.status ?? 'ok'}">${escapeHtml(s.displayName)}: ${Number.isFinite(s.value) ? (s.type === 'temp' ? (s.value / 1000).toFixed(1) + ' °C' : s.value) : '—'}</li>`
      )),
    ].join('');
    parts.push(section(t('codexSensors'), `
      <p>IIO: ${d.sensors?.iio?.length ?? 0} · hwmon: ${d.sensors?.hwmon?.length ?? 0} · libsensors: ${d.sensors?.libsensorsAvailable ? (d.sensors?.libsensors?.length ?? 0) : '—'}</p>
      <ul>${sensorRows || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>
    `));

    if (d.clock?.available) {
      const recs = (d.clock.recommendations ?? []).map(r => `<li>${escapeHtml(r)}</li>`).join('');
      parts.push(section(t('codexClock'), `
        <p>Offset: ${d.clock.tracking?.offsetMs?.toFixed?.(1) ?? '—'} ms ${badge(d.clock.classification?.level ?? 'unknown')}</p>
        <p>Sources: ${d.clock.activity?.online ?? 0}/${d.clock.activity?.total ?? 0} online</p>
        <p class="sparkline" aria-label="clock offset trend">${escapeHtml(d.clock.sparkline ?? '')}</p>
        ${recs ? `<ul>${recs}</ul>` : ''}
      `));
    }

    if (d.perf) {
      const ipc = d.perf.pmu?.metrics?.ipc;
      const thpHints = (d.perf.thp?.hints ?? []).map(h => `<li>${escapeHtml(h)}</li>`).join('');
      parts.push(section(t('codexPerf'), `
        <p>IPC: ${Number.isFinite(ipc) ? ipc.toFixed(2) : '—'} ${badge(d.perf.pmu?.level ?? 'unknown')}</p>
        <p>THP: ${escapeHtml(d.perf.thp?.level ?? 'unknown')}</p>
        ${thpHints ? `<ul>${thpHints}</ul>` : ''}
      `));
    }

    const psi = d.resourceLimits?.psi ?? d.psi;
    parts.push(section(t('codexResourceLimits'), `
      <p>FD alerts: ${d.resourceLimits?.fdAlerts?.length ?? 0} · leaks: ${d.resourceLimits?.leakCandidates?.length ?? 0} · limit mismatches: ${d.resourceLimits?.limitMismatches?.length ?? 0}</p>
      <p>PSI I/O avg10: ${psi?.io?.avg10?.toFixed?.(1) ?? '—'}%</p>
      <ul>${(d.resourceLimits?.fdAlerts ?? []).slice(0, 5).map(r =>
        `<li>PID ${r.pid} ${escapeHtml(r.comm)} — ${Math.round((r.ratio ?? 0) * 100)}%</li>`
      ).join('') || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>
      <ul>${(d.resourceLimits?.leakCandidates ?? []).slice(0, 3).map(r =>
        `<li class="severity-warning">Leak ${escapeHtml(r.comm)} PID ${r.pid} (+${Math.round((r.growth ?? 0) * 100)}%)</li>`
      ).join('')}</ul>
    `));

    if (d.auditRules?.executables?.length) {
      parts.push(section(t('codexAudit'), `
        <p>${t('codexAuditRules', { count: d.auditRules.ruleCount ?? 0 })}</p>
        <ul>${d.auditRules.executables.slice(0, 5).map(r =>
          `<li>${escapeHtml(r.executable)} — ${r.count}</li>`
        ).join('')}</ul>
      `));
    }

    if (d.timers?.conflicts?.length) {
      parts.push(section(t('codexTimers'), `
        <ul>${d.timers.conflicts.slice(0, 4).map(c =>
          `<li class="severity-${c.severity ?? 'warning'}">${escapeHtml(c.units.join(', '))} — ${escapeHtml(c.reason)}</li>`
        ).join('')}</ul>
      `));
    }

    const uncommitted = d.configDrift?.etckeeper?.uncommitted;
    const sysctlSample = (d.configDrift?.sysctl?.changed ?? []).slice(0, 4).map(c =>
      `<li>${escapeHtml(c.key)} → ${escapeHtml(String(c.after ?? ''))}${c.source ? ` <span class="monitor-hint">(${escapeHtml(c.source)})</span>` : ''}</li>`
    ).join('');
    parts.push(section(t('codexConfigDrift'), `
      <p>sysctl drift: ${d.configDrift?.sysctl?.changed?.length ?? 0} changes · provenance keys: ${d.configDrift?.sysctl?.provenanceCount ?? 0}</p>
      <ul>${sysctlSample}</ul>
      ${uncommitted?.hasUncommitted
        ? `<p class="severity-warning">${t('codexEtcUncommitted', { count: uncommitted.total })}</p>`
        : ''}
      <button type="button" class="action-btn" data-codex-action="baseline">${escapeHtml(t('codexSaveBaseline'))}</button>
    `));

    const crashRows = (d.crashes?.entries ?? []).slice(0, 4).map(e => {
      const actions = (e.actions ?? []).slice(0, 2).map(a => escapeHtml(a.label)).join(' · ');
      return `<li>${escapeHtml(e.summary ?? e.signature ?? 'crash')} ×${e.count ?? 1}${actions ? ` — ${actions}` : ''}</li>`;
    }).join('');
    parts.push(section(t('codexCrashes'), `
      <p>Signatures: ${d.crashes?.entries?.length ?? d.crashes?.timeline?.length ?? 0}</p>
      ${d.crashes?.oopsMatch?.matched ? `<p class="severity-critical">${escapeHtml(d.crashes.oopsMatch.pattern?.description ?? d.crashes.oopsMatch.recommendation ?? '')}</p>` : ''}
      <ul>${crashRows || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>
    `));

    if (d.thermal?.lastCorrelation) {
      const corr = d.thermal.lastCorrelation;
      const journalHits = (corr.journalHits ?? []).slice(0, 3).map(j =>
        `<li>${escapeHtml(j.message ?? '')}</li>`
      ).join('');
      parts.push(section(t('codexThermal'), `
        <p>${escapeHtml(corr.narrative ?? '')}</p>
        ${journalHits ? `<ul>${journalHits}</ul>` : ''}
      `));
    }

    if (d.serviceGraph?.treeAscii?.length) {
      parts.push(section(t('codexServiceGraph'), `<pre class="codex-tree">${escapeHtml(d.serviceGraph.treeAscii.slice(0, 12).join('\n'))}</pre>`));
    }

    if (d.network?.listeners?.length) {
      parts.push(section(t('codexListeners'), `<ul>${d.network.listeners.slice(0, 6).map(l =>
        `<li>:${l.port ?? '?'} ${escapeHtml(l.comm ?? 'unknown')} (PID ${l.pid ?? '—'})</li>`
      ).join('')}</ul>`));
    }

    const ls = d.linuxSurface;
    if (ls && !ls.error) {
      const mac = ls.mac?.framework?.label ?? '—';
      const selFixes = (ls.selinux?.fixes ?? []).slice(0, 3).map(f =>
        `<li>${escapeHtml(f.title)} (${Math.round((f.confidence ?? 0) * 100)}%)</li>`
      ).join('');
      parts.push(section(t('codexMacSecurity'), `
        <p>MAC: ${escapeHtml(mac)} · SELinux: ${escapeHtml(ls.selinux?.enforcing ?? '—')} · AppArmor profiles: ${ls.apparmor?.status?.total ?? 0}</p>
        <p>Firewall: ${escapeHtml(ls.firewall?.posture?.backend ?? '—')} · WG peers: ${ls.wireguard?.interfaces?.length ?? 0}</p>
        ${selFixes ? `<ul>${selFixes}</ul>` : ''}
      `));

      if (ls.virtualization?.available) {
        const vmRows = (ls.virtualization.analyses ?? []).slice(0, 3).map(v =>
          `<li>${escapeHtml(v.name)} — workstation ${v.grades?.workstation?.score ?? '—'}% · ${(v.latencyRisks ?? []).length} risk(s)</li>`
        ).join('');
        parts.push(section(t('codexVirtualization'), `
          <p>VMs: ${ls.virtualization.vms?.length ?? 0} · Hugepages free: ${ls.virtualization.hugepages?.availableMb ?? '—'} MB</p>
          <ul>${vmRows || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>
        `));
      }

      if (ls.audio?.available) {
        parts.push(section(t('codexAudio'), `
          <p>Quantum: ${ls.audio.config?.quantum ?? '—'} · Xruns: ${ls.audio.xruns?.total ?? 0} · Governor: ${escapeHtml(ls.audio.governor ?? '—')}</p>
          <p>Profile: ${escapeHtml(ls.audio.profile?.id ?? '—')} (quantum ${ls.audio.profile?.quantum ?? '—'})</p>
        `));
      }

      if (ls.storageHealth?.devices?.length) {
        const devRows = ls.storageHealth.devices.slice(0, 4).map(dev =>
          `<li>${escapeHtml(dev.device)} — risk ${dev.risk?.score ?? '—'} ${badge(dev.risk?.level ?? 'unknown')}</li>`
        ).join('');
        parts.push(section(t('codexStorageHealth'), `
          <p>Aggregate: ${badge(ls.storageHealth.risk?.level ?? 'unknown')} score ${ls.storageHealth.risk?.score ?? '—'}</p>
          <ul>${devRows}</ul>
          ${ls.storageHealth.mdadm?.degraded ? '<p class="severity-critical">RAID degraded</p>' : ''}
        `));
      }

      if (ls.sleep?.validation) {
        const issues = (ls.sleep.validation.issues ?? []).map(i => `<li class="severity-warning">${escapeHtml(i)}</li>`).join('');
        parts.push(section(t('codexSleep'), `
          <p>${badge(ls.sleep.validation.level ?? 'unknown')} · RAM ${Math.round(ls.sleep.ramMb ?? 0)} MB · Swap ${Math.round(ls.sleep.swapMb ?? 0)} MB</p>
          <ul>${issues || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>
        `));
      }

      if (ls.firmwareReadiness?.readiness) {
        const fw = ls.firmwareReadiness.readiness;
        parts.push(section(t('codexFirmwareReadiness'), `
          <p>${badge(fw.level ?? 'unknown')} ${fw.ready ? 'Ready' : 'Not ready'}</p>
          <ul>${(fw.blockers ?? []).concat(fw.warnings ?? []).slice(0, 4).map(b => `<li>${escapeHtml(b)}</li>`).join('') || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>
        `));
      }

      if (ls.usb?.devices?.length) {
        const usbRows = ls.usb.devices.slice(0, 5).map(u =>
          `<li>${escapeHtml(u.name)} — ${escapeHtml(u.control)} → ${escapeHtml(u.recommended?.profileId ?? '')}</li>`
        ).join('');
        parts.push(section(t('codexUsbPower'), `<ul>${usbRows}</ul>`));
      }

      if (ls.systemdResilience) {
        parts.push(section(t('codexSystemdResilience'), `
          <p>Timers: ${ls.systemdResilience.timers?.length ?? 0} · Missed: ${ls.systemdResilience.missed?.length ?? 0} · Watchdog coverage: ${ls.systemdResilience.watchdog?.coveragePercent ?? 0}%</p>
        `));
      }

      if (ls.bluetooth?.available) {
        parts.push(section(t('codexBluetooth'), `
          <p>Powered: ${ls.bluetooth.powered ? 'yes' : 'no'} · Devices: ${ls.bluetooth.devices?.length ?? 0}</p>
        `));
      }

      if (ls.printing?.printers?.length) {
        const printRows = (ls.printing.conflicts ?? []).slice(0, 3).map(c =>
          `<li class="severity-warning">${escapeHtml(c.issue)}</li>`
        ).join('');
        parts.push(section(t('codexPrinting'), `
          <p>Printers: ${ls.printing.printers.length} · CUPS: ${ls.printing.cupsActive ? 'active' : 'inactive'}</p>
          <ul>${printRows || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>
        `));
      }

      if (ls.battery?.surface?.available) {
        parts.push(section(t('codexBattery'), `
          <p>Threshold: ${ls.battery.currentThreshold ?? '—'}% · AC: ${ls.battery.onAc ? 'yes' : 'no'} · Recommended: ${escapeHtml(ls.battery.recommended?.label ?? '')}</p>
        `));
      }

      if (ls.fanThermal) {
        const anomalyRows = (ls.fanThermal.anomalies ?? []).map(a =>
          `<li class="severity-${a.level === 'critical' ? 'critical' : 'warning'}">${escapeHtml(a.message)}</li>`
        ).join('');
        parts.push(section(t('codexFanThermal'), `
          <p>Temp: ${ls.fanThermal.tempC?.toFixed?.(1) ?? '—'} °C · Fan: ${ls.fanThermal.fanRpm ?? '—'} RPM</p>
          <ul>${anomalyRows || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>
        `));
      }
    }

    const lw = d.linuxWide;
    if (lw && !lw.error) {
      const mem = lw.subsystems?.memory;
      if (mem) {
        const oomRows = (mem.oomDashboard?.topKillCandidates ?? []).slice(0, 5).map(r =>
          `<li>${escapeHtml(r.comm)} (PID ${r.pid}) — score ${r.oomScore} ${badge(r.band)}</li>`
        ).join('');
        parts.push(section(t('codexMemoryMgmt'), `
          <p>OOM kills: ${mem.oomTimeline?.total ?? 0} · Swappiness: ${mem.swappiness?.current ?? '—'} → ${mem.swappiness?.recommended ?? '—'} · THP: ${escapeHtml(mem.thp?.hint ?? '')}</p>
          <p>min_free_kbytes: ${badge(mem.minFree?.level ?? 'unknown')} · KSM shared: ${mem.ksm?.sharedMb ?? '—'} MB</p>
          <ul>${oomRows || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>
        `));
      }
      const gpu = lw.subsystems?.gpu;
      if (gpu?.available) {
        const cards = (gpu.overview?.cards ?? []).map(c =>
          `<li>${escapeHtml(c.name)} — ${c.vramUsedMb ?? '?'}/${c.vramTotalMb ?? '?'} MB · ${c.tempC ?? '—'} °C</li>`
        ).join('');
        parts.push(section(t('codexGpuStack'), `<ul>${cards || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>`));
      }
      const dev = lw.subsystems?.devTooling;
      if (dev?.ccache?.stats) {
        const hit = dev.ccache.stats.hitRate != null ? `${Math.round(dev.ccache.stats.hitRate * 100)}%` : '—';
        parts.push(section(t('codexDevTooling'), `
          <p>ccache hit rate: ${hit} · Build -j: ${dev.buildParallel?.recommended ?? '—'} · Coredumps: ${dev.coredumps?.length ?? 0}</p>
        `));
      }
      const timeSync = lw.subsystems?.timeSync;
      if (timeSync?.report) {
        parts.push(section(t('codexTimeSync'), `
          <p>${badge(timeSync.report.level ?? 'unknown')} offset ${timeSync.report.offsetMs?.toFixed?.(1) ?? '—'} ms · sources ${timeSync.report.sourceCount ?? 0}</p>
        `));
      }
    }

    if (d.selfImprovement?.samplePrediction?.available) {
      const pred = d.selfImprovement.samplePrediction;
      parts.push(section(t('codexImpact'), `
        <p>${escapeHtml(pred.note ?? '')}</p>
        <p>boot Δ: ${pred.bootTimeDeltaPct?.toFixed?.(1) ?? '—'}% · PSI CPU Δ: ${pred.psiCpuDelta?.toFixed?.(2) ?? '—'}</p>
        <button type="button" class="action-btn" data-codex-action="export-ansible">${escapeHtml(t('codexExportAnsible'))}</button>
        <button type="button" class="action-btn" data-codex-action="export-shell">${escapeHtml(t('codexExportShell'))}</button>
        <button type="button" class="action-btn" data-codex-action="export-community">${escapeHtml(t('codexExportCommunity'))}</button>
      `));
    }

    const installedIds = new Set((d.plugins?.installed ?? []).map(p => p.id));
    const catalogRows = (d.plugins?.catalog ?? []).slice(0, 6).map(p => {
      const installed = installedIds.has(p.id);
      const action = installed
        ? `<button type="button" class="action-btn" data-codex-action="remove-plugin" data-plugin-id="${escapeHtml(p.id)}">${escapeHtml(t('codexPluginRemove'))}</button>`
        : `<button type="button" class="action-btn" data-codex-action="install-plugin" data-plugin-id="${escapeHtml(p.id)}" data-plugin-url="${escapeHtml(p.url)}" data-plugin-sha="${escapeHtml(p.sha256 ?? '')}">${escapeHtml(t('codexPluginInstall'))}</button>`;
      return `<li>${escapeHtml(p.name ?? p.id)} v${escapeHtml(p.version ?? '?')} ${action}</li>`;
    }).join('');
    parts.push(section(t('codexPlugins'), `
      <p>${d.plugins?.loaded?.length ?? 0} loaded · ${d.plugins?.installed?.length ?? 0} installed · catalog: ${d.plugins?.catalog?.length ?? 0}${d.plugins?.catalogOffline ? ` (${t('codexCatalogOffline')})` : ''}</p>
      <ul>${catalogRows || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>
      <button type="button" class="action-btn" data-codex-action="refresh-catalog">${escapeHtml(t('codexRefreshCatalog'))}</button>
    `));

    const scripts = (d.bpftraceLibrary ?? []).slice(0, 8).map(s =>
      `<button type="button" class="action-btn" data-codex-action="bpftrace" data-script-id="${escapeHtml(s.id)}" title="${escapeHtml(s.description ?? '')}">${escapeHtml(s.title)}</button>`
    ).join(' ');
    parts.push(section(t('codexBpftrace'), `<div class="action-row">${scripts}</div>`));

    parts.push(`<div class="action-row">
      <button type="button" class="action-btn" data-codex-action="refresh">${escapeHtml(t('refresh'))}</button>
      <button type="button" class="action-btn" data-codex-action="updates">${escapeHtml(t('codexCheckUpdates'))}</button>
    </div>`);

    this.root.innerHTML = parts.join('');
  }
}