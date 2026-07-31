// systemd security audit, timers, critical chain, MAC awareness orchestration.
import { commandAvailable, execFileAsync } from '../exec.js';
import { warn as logWarn } from '../log.js';
import {
  parseSystemdSecurityAudit,
  parseSystemdSecurityDetail,
  parseSystemdTimers,
  analyzeTimerCollisions,
  parseJournalTimerRuns,
  parseCriticalChain,
  detectMacFromFiles,
  parseAppArmorStatus,
  buildHardeningOverride,
  buildServiceIsolationView,
} from './systemd-intelligence.js';
import { parseSelinuxEnforce, countSelinuxDenials } from './security-performance-intelligence.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import type { AppArmorStatusRow } from './systemd-intelligence.js';


async function runCmd(binary: string, args: readonly string[], timeout = 20_000): Promise<string> {
  const { stdout, stderr } = await execFileAsync(binary, args, {
    timeout,
    maxBuffer: 8 * 1024 * 1024,
    encoding: 'utf8',
  });
  return `${stdout}\n${stderr}`;
}

export class SystemdAdminService {
  async getSecurityAudit(limit = 40) {
    const timestamp = Date.now();
    if (!await commandAvailable('systemd-analyze')) {
      return { timestamp, available: false, services: [] };
    }
    try {
      const text = await runCmd('systemd-analyze', ['security'], 45_000);
      const boundedLimit = Number.isFinite(limit) ? Math.min(200, Math.max(1, Math.floor(limit))) : 40;
      const services = parseSystemdSecurityAudit(text).slice(0, boundedLimit);
      return { timestamp, available: true, services, unsafeCount: services.filter(s => s.exposure >= 7).length };
    } catch (error) {
      const message = sanitizeErrorMessage(error);
      logWarn('systemd-analyze security failed:', message);
      return { timestamp, available: true, services: [], error: message };
    }
  }

  async getServiceSecurityDetail(unit: string) {
    if (!unit || !/^[a-zA-Z0-9@._-]+\.(service|socket)$/.test(unit)) {
      return { available: false, error: 'Invalid unit name' };
    }
    try {
      const [detailText, showText] = await Promise.all([
        runCmd('systemd-analyze', ['security', unit], 15_000),
        runCmd('systemctl', ['show', unit, '--property=FragmentPath,DropInPaths,ProtectSystem,ProtectHome,PrivateTmp,NoNewPrivileges,RestrictNamespaces,CapabilityBoundingSet,ReadWritePaths,IPAddressDeny,DevicePolicy,SystemCallFilter'], 10_000),
      ]);
      const parsed = parseSystemdSecurityDetail(detailText);
      const isolation = buildServiceIsolationView(showText);
      const exposureMatch = /Exposure level:\s*([\d.]+)/i.exec(detailText);
      return {
        available: true,
        unit,
        exposure: exposureMatch ? Number.parseFloat(exposureMatch[1]) : null,
        missing: parsed.missing,
        present: parsed.present,
        isolation,
        hardeningPreview: buildHardeningOverride(unit, exposureMatch ? Number.parseFloat(exposureMatch[1]) : null),
      };
    } catch (error) {
      return { available: false, error: sanitizeErrorMessage(error) };
    }
  }

  async getTimers() {
    const timestamp = Date.now();
    try {
      const text = await runCmd('systemctl', ['list-timers', '--all', '--no-pager'], 15_000);
      const timers = parseSystemdTimers(text);
      const optimization = analyzeTimerCollisions(timers);
      return { timestamp, timers, optimization };
    } catch (error) {
      return { timestamp, timers: [], error: sanitizeErrorMessage(error) };
    }
  }

  async getTimerHealth() {
    const timestamp = Date.now();
    try {
      const text = await runCmd('journalctl', ['-u', '*.timer', '--since', '7 days ago', '--no-pager', '-n', '200'], 20_000);
      const runs = parseJournalTimerRuns(text);
      const unhealthy = runs.filter(r => r.failures > 0 || (r.runs > 0 && r.lastStatus && /fail/i.test(r.lastStatus)));
      return { timestamp, runs, unhealthy };
    } catch (error) {
      return { timestamp, runs: [], error: sanitizeErrorMessage(error) };
    }
  }

  async getCriticalChain() {
    const timestamp = Date.now();
    try {
      const text = await runCmd('systemd-analyze', ['critical-chain'], 15_000);
      return { timestamp, chain: parseCriticalChain(text) };
    } catch (error) {
      return { timestamp, chain: [], error: sanitizeErrorMessage(error) };
    }
  }

  async getMacStatus() {
    const timestamp = Date.now();
    let selinuxEnforce: 'enforcing' | 'permissive' | 'unknown' | null = null;
    let selinuxDenials: ReturnType<typeof countSelinuxDenials> | null = null;
    let apparmorProfiles: AppArmorStatusRow[] = [];
    try {
      const { stdout } = await execFileAsync('cat', ['/sys/fs/selinux/enforce'], { timeout: 3000 });
      selinuxEnforce = parseSelinuxEnforce(stdout);
    } catch {
      selinuxEnforce = null;
    }
    if (selinuxEnforce) {
      try {
        const journal = await runCmd('journalctl', ['-t', 'kernel', '--since', '1 hour ago', '-g', 'avc: denied', '--no-pager', '-n', '100'], 12_000);
        selinuxDenials = countSelinuxDenials(journal, 60);
      } catch {
        selinuxDenials = null;
      }
    }
    if (await commandAvailable('aa-status')) {
      try {
        const text = await runCmd('aa-status', ['--parsed'], 8000);
        apparmorProfiles = parseAppArmorStatus(text);
      } catch {
        apparmorProfiles = [];
      }
    }
    const mac = detectMacFromFiles({ selinuxEnforce, apparmorProfiles });
    return {
      timestamp,
      mac,
      selinux: { enforce: selinuxEnforce, denials: selinuxDenials },
      apparmor: { profiles: apparmorProfiles.slice(0, 30), complain: apparmorProfiles.filter(p => p.mode === 'complain').length },
      hardeningNote: mac.mac === 'selinux'
        ? 'After adding ProtectSystem=strict, watch journalctl for AVC denials and adjust policy modules.'
        : mac.mac === 'apparmor'
          ? 'Verify AppArmor profiles allow new ReadWritePaths before enforcing hardened drop-ins.'
          : 'No MAC detected — filesystem sandbox directives still help but lack mandatory access enforcement.',
    };
  }

  async getSystemAdminSnapshot() {
    const [security, timers, timerHealth, criticalChain, mac] = await Promise.all([
      this.getSecurityAudit(),
      this.getTimers(),
      this.getTimerHealth(),
      this.getCriticalChain(),
      this.getMacStatus(),
    ]);
    return {
      timestamp: Date.now(),
      security,
      timers,
      timerHealth,
      criticalChain,
      mac,
    };
  }
}

export default new SystemdAdminService();
