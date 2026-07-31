// Linux surface / wide subsystem HTML builders for Codex diagnostics.
import { escapeHtml, section } from './gui-dom.js';
import { t } from './i18n.js';
import {
  badge,
  count,
  safeInteger,
  safePercent,
  type ValueReader,
} from './gui-codex-parse.js';

export function renderLinuxSurface(surface: ValueReader, parts: string[]): void {
  if (!surface.exists() || surface.field('error').text()) return;
  const mac = surface.field('mac');
  const selinux = surface.field('selinux');
  const fixes = selinux.list('fixes', 3).map((row) => `<li>${escapeHtml(row.field('title').text())} (${Math.round(safePercent((row.field('confidence').number(0) ?? 0) * 100))}%)</li>`).join('');
  parts.push(section(t('codexMacSecurity'), `<p>MAC: ${escapeHtml(mac.field('framework').field('label').text('—'))} · SELinux: ${escapeHtml(selinux.field('enforcing').text('—'))} · AppArmor profiles: ${safeInteger(surface.field('apparmor').field('status').field('total').number())}</p>
      <p>Firewall: ${escapeHtml(surface.field('firewall').field('posture').field('backend').text('—'))} · WG peers: ${count(surface.field('wireguard'), 'interfaces')}</p>${fixes ? `<ul>${fixes}</ul>` : ''}`));

  const virtualization = surface.field('virtualization');
  if (virtualization.field('available').boolean()) {
    const rows = virtualization.list('analyses', 3).map((row) => `<li>${escapeHtml(row.field('name').text())} — workstation ${safeInteger(row.field('grades').field('workstation').field('score').number())}% · ${count(row, 'latencyRisks')} risk(s)</li>`).join('');
    parts.push(section(t('codexVirtualization'), `<p>VMs: ${count(virtualization, 'vms')} · Hugepages free: ${virtualization.field('hugepages').field('availableMb').number() ?? '—'} MB</p><ul>${rows || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>`));
  }

  const audio = surface.field('audio');
  if (audio.field('available').boolean()) {
    parts.push(section(t('codexAudio'), `<p>Quantum: ${audio.field('config').field('quantum').number() ?? '—'} · Xruns: ${audio.field('xruns').field('total').number(0)} · Governor: ${escapeHtml(audio.field('governor').text('—'))}</p><p>Profile: ${escapeHtml(audio.field('profile').field('id').text('—'))} (quantum ${audio.field('profile').field('quantum').number() ?? '—'})</p>`));
  }

  const storage = surface.field('storageHealth');
  if (storage.list('devices').length) {
    const rows = storage.list('devices', 4).map((row) => `<li>${escapeHtml(row.field('device').text())} — risk ${row.field('risk').field('score').number() ?? '—'} ${badge(row.field('risk').field('level').text('unknown'))}</li>`).join('');
    parts.push(section(t('codexStorageHealth'), `<p>Aggregate: ${badge(storage.field('risk').field('level').text('unknown'))} score ${storage.field('risk').field('score').number() ?? '—'}</p><ul>${rows}</ul>${storage.field('mdadm').field('degraded').boolean() ? '<p class="severity-critical">RAID degraded</p>' : ''}`));
  }

  const sleep = surface.field('sleep');
  if (sleep.field('validation').exists()) {
    const validation = sleep.field('validation');
    const issues = validation.list('issues', 20).map((row) => `<li class="severity-warning">${escapeHtml(row.text())}</li>`).join('');
    parts.push(section(t('codexSleep'), `<p>${badge(validation.field('level').text('unknown'))} · RAM ${Math.round(sleep.field('ramMb').number(0) ?? 0)} MB · Swap ${Math.round(sleep.field('swapMb').number(0) ?? 0)} MB</p><ul>${issues || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>`));
  }

  const firmware = surface.field('firmwareReadiness').field('readiness');
  if (firmware.exists()) {
    const notes = [...firmware.list('blockers', 20), ...firmware.list('warnings', 20)].slice(0, 4).map((row) => `<li>${escapeHtml(row.text())}</li>`).join('');
    parts.push(section(t('codexFirmwareReadiness'), `<p>${badge(firmware.field('level').text('unknown'))} ${firmware.field('ready').boolean() ? 'Ready' : 'Not ready'}</p><ul>${notes || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>`));
  }

  renderSurfaceExtras(surface, parts);
}

function renderSurfaceExtras(surface: ValueReader, parts: string[]): void {
  const usb = surface.field('usb');
  if (usb.list('devices').length) {
    parts.push(section(t('codexUsbPower'), `<ul>${usb.list('devices', 5).map((row) => `<li>${escapeHtml(row.field('name').text())} — ${escapeHtml(row.field('control').text())} → ${escapeHtml(row.field('recommended').field('profileId').text())}</li>`).join('')}</ul>`));
  }

  const systemd = surface.field('systemdResilience');
  if (systemd.exists()) {
    parts.push(section(t('codexSystemdResilience'), `<p>Timers: ${count(systemd, 'timers')} · Missed: ${count(systemd, 'missed')} · Watchdog coverage: ${safePercent(systemd.field('watchdog').field('coveragePercent').number(0))}%</p>`));
  }

  const bluetooth = surface.field('bluetooth');
  if (bluetooth.field('available').boolean()) {
    parts.push(section(t('codexBluetooth'), `<p>Powered: ${bluetooth.field('powered').boolean() ? 'yes' : 'no'} · Devices: ${count(bluetooth, 'devices')}</p>`));
  }

  const printing = surface.field('printing');
  if (printing.list('printers').length) {
    const conflicts = printing.list('conflicts', 3).map((row) => `<li class="severity-warning">${escapeHtml(row.field('issue').text())}</li>`).join('');
    parts.push(section(t('codexPrinting'), `<p>Printers: ${count(printing, 'printers')} · CUPS: ${printing.field('cupsActive').boolean() ? 'active' : 'inactive'}</p><ul>${conflicts || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>`));
  }

  const battery = surface.field('battery');
  if (battery.field('surface').field('available').boolean()) {
    parts.push(section(t('codexBattery'), `<p>Threshold: ${battery.field('currentThreshold').number() ?? '—'}% · AC: ${battery.field('onAc').boolean() ? 'yes' : 'no'} · Recommended: ${escapeHtml(battery.field('recommended').field('label').text())}</p>`));
  }

  const fan = surface.field('fanThermal');
  if (fan.exists()) {
    const anomalies = fan.list('anomalies', 20).map((row) => `<li class="severity-${row.field('level').text() === 'critical' ? 'critical' : 'warning'}">${escapeHtml(row.field('message').text())}</li>`).join('');
    parts.push(section(t('codexFanThermal'), `<p>Temp: ${fan.field('tempC').number()?.toFixed(1) ?? '—'} °C · Fan: ${fan.field('fanRpm').number() ?? '—'} RPM</p><ul>${anomalies || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>`));
  }
}

export function renderLinuxWide(wide: ValueReader, parts: string[]): void {
  if (!wide.exists() || wide.field('error').text()) return;
  const subsystems = wide.field('subsystems');
  const memory = subsystems.field('memory');
  if (memory.exists()) {
    const oom = memory.field('oomDashboard').list('topKillCandidates', 5).map((row) => `<li>${escapeHtml(row.field('comm').text())} (PID ${safeInteger(row.field('pid').number())}) — score ${safeInteger(row.field('oomScore').number())} ${badge(row.field('band').text('unknown'))}</li>`).join('');
    parts.push(section(t('codexMemoryMgmt'), `<p>OOM kills: ${safeInteger(memory.field('oomTimeline').field('total').number())} · Swappiness: ${memory.field('swappiness').field('current').number() ?? '—'} → ${memory.field('swappiness').field('recommended').number() ?? '—'} · THP: ${escapeHtml(memory.field('thp').field('hint').text())}</p>
        <p>min_free_kbytes: ${badge(memory.field('minFree').field('level').text('unknown'))} · KSM shared: ${memory.field('ksm').field('sharedMb').number() ?? '—'} MB</p><ul>${oom || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>`));
  }
  const gpu = subsystems.field('gpu');
  if (gpu.field('available').boolean()) {
    const cards = gpu.field('overview').list('cards', 20).map((row) => `<li>${escapeHtml(row.field('name').text())} — ${row.field('vramUsedMb').number() ?? '?'}/${row.field('vramTotalMb').number() ?? '?'} MB · ${row.field('tempC').number() ?? '—'} °C</li>`).join('');
    parts.push(section(t('codexGpuStack'), `<ul>${cards || `<li>${escapeHtml(t('codexNone'))}</li>`}</ul>`));
  }
  const dev = subsystems.field('devTooling');
  if (dev.field('ccache').field('stats').exists()) {
    const rate = dev.field('ccache').field('stats').field('hitRate').number();
    parts.push(section(t('codexDevTooling'), `<p>ccache hit rate: ${rate !== null ? `${Math.round(safePercent(rate * 100))}%` : '—'} · Build -j: ${dev.field('buildParallel').field('recommended').number() ?? '—'} · Coredumps: ${count(dev, 'coredumps')}</p>`));
  }
  const time = subsystems.field('timeSync').field('report');
  if (time.exists()) {
    parts.push(section(t('codexTimeSync'), `<p>${badge(time.field('level').text('unknown'))} offset ${time.field('offsetMs').number()?.toFixed(1) ?? '—'} ms · sources ${safeInteger(time.field('sourceCount').number())}</p>`));
  }
}
