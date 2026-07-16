// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen: Codex deep diagnostics hub
import codexDiagnostics from '../../shared/codex/codex-diagnostics-service.js';

export const showCodexMixin = {
  async showCodex() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, warning, danger, success } = this.theme;
      console.log(`${bold}🔬 Codex Deep Diagnostics${reset}`);
      console.log(`${dim}Sensors, limits, drift, crashes, PMU, timers, network, plugins.${reset}\n`);
      this.showLoading('Sampling diagnostics');

      let snap = null;
      try {
        snap = await codexDiagnostics.getCodexSnapshot();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Codex diagnostics unavailable: ${error.message}`);
      }

      if (snap?.sensors) {
        console.log(`${bold}Sensors${reset}`);
        console.log(`  IIO devices: ${snap.sensors.iio?.length ?? 0}`);
        const lux = snap.sensors.iio?.find(d => d.hasAmbientLight);
        if (lux) console.log(`  Ambient light: ${lux.illuminanceLux?.toFixed?.(1) ?? '—'} lux`);
        console.log(`  hwmon chips: ${snap.sensors.hwmon?.length ?? 0}`);
        if (snap.sensors.libsensorsAvailable) {
          console.log(`  libsensors chips: ${snap.sensors.libsensors?.length ?? 0}`);
        }
        for (const chip of (snap.sensors.hwmon ?? []).slice(0, 2)) {
          for (const s of (chip.sensors ?? []).slice(0, 2)) {
            const color = s.status === 'critical' ? danger : s.status === 'warning' ? warning : reset;
            console.log(`  ${color}${s.displayName}: ${s.value}${reset}`);
          }
        }
      }

      if (snap?.clock?.available) {
        const c = snap.clock;
        const level = c.classification?.level ?? 'unknown';
        const color = level === 'critical' ? danger : level === 'warning' ? warning : success;
        console.log(`\n${bold}Clock / NTP${reset}`);
        console.log(`  offset ${color}${c.tracking?.offsetMs?.toFixed?.(1) ?? '—'} ms${reset} · stratum ${c.tracking?.stratum ?? '—'}`);
        console.log(`  sources online: ${c.activity?.online ?? 0}/${c.activity?.total ?? 0}`);
        if (c.sparkline) console.log(`  ${dim}${c.sparkline}${reset}`);
        for (const rec of (c.recommendations ?? []).slice(0, 2)) {
          console.log(`  ${dim}${rec}${reset}`);
        }
      }

      if (snap?.resourceLimits) {
        console.log(`\n${bold}Resource limits${reset}`);
        console.log(`  FD alerts: ${snap.resourceLimits.fdAlerts?.length ?? 0} · leaks: ${snap.resourceLimits.leakCandidates?.length ?? 0}`);
        if (snap.resourceLimits.psi?.io?.avg10 != null) {
          console.log(`  PSI I/O avg10: ${snap.resourceLimits.psi.io.avg10.toFixed(1)}%`);
        }
        for (const row of (snap.resourceLimits.fdAlerts ?? []).slice(0, 3)) {
          console.log(`  ${warning}PID ${row.pid} ${row.comm}: ${(row.ratio * 100).toFixed(0)}% FD usage${reset}`);
        }
        for (const leak of (snap.resourceLimits.leakCandidates ?? []).slice(0, 2)) {
          console.log(`  ${danger}Leak ${leak.comm} PID ${leak.pid} (+${Math.round((leak.growth ?? 0) * 100)}%)${reset}`);
        }
      }

      if (snap?.auditRules?.executables?.length) {
        console.log(`\n${bold}auditd${reset}`);
        console.log(`  rules: ${snap.auditRules.ruleCount ?? 0} · top executable: ${snap.auditRules.executables[0]?.executable ?? '—'}`);
      }

      if (snap?.configDrift?.sysctl) {
        const d = snap.configDrift.sysctl.drift;
        console.log(`\n${bold}Config drift${reset}`);
        console.log(`  sysctl changes: ${snap.configDrift.sysctl.changed?.length ?? 0} (${d?.unexpectedCount ?? 0} unexpected)`);
        if (snap.configDrift.etckeeper?.available) {
          console.log(`  etckeeper commits: ${snap.configDrift.etckeeper.timeline?.length ?? 0}`);
        }
        const uncommitted = snap.configDrift.etckeeper?.uncommitted;
        if (uncommitted?.hasUncommitted) {
          console.log(`  ${warning}etckeeper uncommitted: ${uncommitted.total} file(s)${reset}`);
        }
      }

      if (snap?.perf) {
        console.log(`\n${bold}Performance counters${reset}`);
        if (snap.perf.pmu?.metrics?.ipc != null) {
          console.log(`  IPC: ${snap.perf.pmu.metrics.ipc.toFixed(2)}`);
        }
        for (const hint of (snap.perf.thp?.hints ?? []).slice(0, 2)) {
          console.log(`  ${dim}${hint}${reset}`);
        }
      }

      if (snap?.timers?.conflicts?.length) {
        console.log(`\n${bold}Timer conflicts${reset}`);
        for (const c of snap.timers.conflicts.slice(0, 3)) {
          console.log(`  ${warning}${c.units.join(', ')} — ${c.reason}${reset}`);
        }
      }

      if (snap?.network) {
        console.log(`\n${bold}Network${reset}`);
        console.log(`  bonds: ${snap.network.bonds?.length ?? 0} · bond journal events: ${snap.network.bondEvents?.length ?? 0}`);
        const cw = snap.network.sockets?.pressure?.closeWait ?? 0;
        if (cw > 0) console.log(`  ${warning}CLOSE_WAIT sockets: ${cw}${reset}`);
        const listener = snap.network.listeners?.[0];
        if (listener) console.log(`  listener example: :${listener.port} ${listener.comm ?? 'unknown'}`);
        const dnsRec = snap.network.dns?.recommendations?.[0];
        if (dnsRec) console.log(`  ${dim}DNS: ${dnsRec}${reset}`);
      }

      if (snap?.serviceGraph) {
        console.log(`\n${bold}Service graph${reset}`);
        console.log(`  units: ${snap.serviceGraph.unitCount ?? 0} · issues: ${snap.serviceGraph.issues?.length ?? 0}`);
        for (const line of (snap.serviceGraph.treeAscii ?? []).slice(0, 4)) {
          console.log(`  ${dim}${line}${reset}`);
        }
      }

      if (snap?.thermal) {
        console.log(`\n${bold}Thermal${reset}`);
        console.log(`  stuck cores: ${snap.thermal.stuckCores?.length ?? 0} · throttle: ${snap.thermal.throttle?.throttled ? 'yes' : 'no'}`);
        const corr = snap.thermal.lastCorrelation;
        if (corr?.narrative) console.log(`  ${dim}${corr.narrative}${reset}`);
        if (corr?.journalHits?.length) {
          console.log(`  journal hits in window: ${corr.journalHits.length}`);
        }
      }

      const ls = snap?.linuxSurface;
      if (ls && !ls.error) {
        console.log(`\n${bold}Linux surface${reset}`);
        console.log(`  MAC: ${ls.mac?.framework?.label ?? '—'} · SELinux: ${ls.selinux?.enforcing ?? '—'}`);
        if (ls.selinux?.fixes?.length) {
          const f = ls.selinux.fixes[0];
          console.log(`  ${dim}SELinux fix: ${f.title} (${Math.round((f.confidence ?? 0) * 100)}%)${reset}`);
        }
        if (ls.audio?.available) {
          console.log(`  PipeWire xruns: ${ls.audio.xruns?.total ?? 0} · quantum: ${ls.audio.config?.quantum ?? '—'}`);
        }
        if (ls.storageHealth?.risk) {
          const color = ls.storageHealth.risk.level === 'critical' ? danger : ls.storageHealth.risk.level === 'warning' ? warning : success;
          console.log(`  Storage risk: ${color}${ls.storageHealth.risk.score}${reset}`);
        }
        if (ls.sleep?.validation && ls.sleep.validation.level !== 'ok') {
          console.log(`  ${warning}Sleep issues: ${(ls.sleep.validation.issues ?? []).join('; ')}${reset}`);
        }
        if (ls.firmwareReadiness?.readiness && !ls.firmwareReadiness.readiness.ready) {
          console.log(`  ${warning}Firmware not ready: ${(ls.firmwareReadiness.readiness.blockers ?? []).join('; ')}${reset}`);
        }
        if (ls.fanThermal?.anomalies?.length) {
          console.log(`  ${warning}Thermal: ${ls.fanThermal.anomalies[0].message}${reset}`);
        }
        if (ls.virtualization?.available) {
          console.log(`  VMs: ${ls.virtualization.vms?.length ?? 0} · hugepages: ${ls.virtualization.hugepages?.availableMb ?? '—'} MB`);
        }
      }

      const lw = snap?.linuxWide;
      if (lw && !lw.error) {
        console.log(`\n${bold}Linux-wide subsystems${reset} (${lw.featureCount ?? 0} features)`);
        const mem = lw.subsystems?.memory;
        if (mem) {
          console.log(`  OOM candidates: ${mem.oomDashboard?.topKillCandidates?.length ?? 0} · kills: ${mem.oomTimeline?.total ?? 0}`);
          console.log(`  Swappiness ${mem.swappiness?.current ?? '—'} → ${mem.swappiness?.recommended ?? '—'} (${mem.swappiness?.workload ?? ''})`);
        }
        if (lw.subsystems?.gpu?.overview?.count) {
          console.log(`  GPUs: ${lw.subsystems.gpu.overview.count}`);
        }
        if (lw.subsystems?.timeSync?.report) {
          console.log(`  Clock: ${lw.subsystems.timeSync.report.level} · offset ${lw.subsystems.timeSync.report.offsetMs?.toFixed?.(1) ?? '—'} ms`);
        }
      }

      if (snap?.selfImprovement?.samplePrediction?.available) {
        const pred = snap.selfImprovement.samplePrediction;
        console.log(`\n${bold}Impact prediction${reset}`);
        console.log(`  ${dim}${pred.note ?? 'samples available'}${reset}`);
      }

      if (snap?.crashes) {
        console.log(`\n${bold}Crashes${reset}`);
        console.log(`  signatures: ${snap.crashes.entries?.length ?? snap.crashes.timeline?.length ?? 0}`);
        if (snap.crashes.oopsMatch?.matched) {
          const desc = snap.crashes.oopsMatch.pattern?.description ?? snap.crashes.oopsMatch.recommendation;
          console.log(`  ${danger}Kernel oops: ${desc}${reset}`);
        }
        for (const entry of (snap.crashes.entries ?? []).slice(0, 2)) {
          const action = entry.actions?.[0]?.label;
          console.log(`  ${dim}${entry.summary ?? entry.signature} ×${entry.count ?? 1}${action ? ` → ${action}` : ''}${reset}`);
        }
      }

      if (snap?.plugins) {
        console.log(`\n${bold}Plugins${reset}`);
        console.log(`  loaded: ${snap.plugins.loaded?.length ?? 0} · installed: ${snap.plugins.installed?.length ?? 0}`);
      }

      if (snap?.bpftraceLibrary) {
        console.log(`\n${bold}bpftrace library${reset}: ${snap.bpftraceLibrary.length} scripts`);
      }

      if (snap?.selfImprovement?.shellScript) {
        console.log(`\n${bold}Export${reset}`);
        console.log(`  shell script lines: ${snap.selfImprovement.shellScript.split('\n').length}`);
      }

      console.log(`\n${dim}[r] refresh  [b] baseline  [p] plugins  [t] bpftrace  [q] back${reset}`);
      const choice = String(await this.ask('> ') ?? '').toLowerCase();
      if (choice === 'q' || choice === '') return;
      if (choice === 'p') {
        const installed = snap?.plugins?.installed ?? [];
        const catalog = snap?.plugins?.catalog ?? [];
        console.log(`\n${bold}Plugins${reset} — installed: ${installed.map(p => p.id).join(', ') || 'none'}`);
        console.log(`  catalog: ${catalog.slice(0, 5).map(p => p.id).join(', ') || 'offline'}`);
        await this.pause();
        continue;
      }
      if (choice === 't') {
        const scripts = snap?.bpftraceLibrary ?? [];
        console.log(`\n${bold}bpftrace${reset} — ${scripts.length} scripts`);
        for (const s of scripts.slice(0, 8)) console.log(`  ${s.id}: ${s.title}`);
        await this.pause();
        continue;
      }
      if (choice === 'b') {
        try {
          const res = await codexDiagnostics.saveSysctlBaseline();
          this.showSuccess(`Saved ${res.saved} sysctl values as baseline`);
        } catch (error) {
          this.showError(error.message);
        }
        await this.pause();
      }
    }
  },
};