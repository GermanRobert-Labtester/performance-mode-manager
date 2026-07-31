import assert from 'node:assert/strict';
import test from 'node:test';
import { writePrivilegedFile } from '../branches/shared/tuning/privileged-file-write.js';
import {
  CgroupLimitsService,
  limitCgroupPath,
  normalizeCgroupPid,
} from '../branches/shared/tuning/cgroup-limits-service.js';
import { DesktopStabilityTuningService } from '../branches/shared/tuning/desktop-stability-tuning-service.js';
import { AdvancedTuningService } from '../branches/shared/monitoring/advanced-tuning-service.js';
import { PlatformService } from '../branches/shared/monitoring/platform-service.js';
import {
  buildMotdHealthScript,
  parseEnvironmentLine,
  parseJournalDiskUsage,
  parseLocalectlStatus,
  parseLogrotateFile,
  parseResolvedConf,
} from '../branches/shared/monitoring/system-health-intelligence.js';

function resultError(result: object): string {
  const error = Reflect.get(result, 'error');
  assert.equal(typeof error, 'string');
  return error;
}

test('privileged file writer rejects traversal hidden behind an allowed prefix', async () => {
  let called = false;
  const result = await writePrivilegedFile({
    async runPrivileged() {
      called = true;
      return { success: true };
    },
  }, '/etc/../root/.ssh/authorized_keys', 'key');
  assert.equal(result.success, false);
  assert.equal(called, false);
});

test('privileged file writer rejects paths that require normalization', async () => {
  const auth = { async runPrivileged() { return { success: true }; } };
  const result = await writePrivilegedFile(auth, '/etc//systemd/system/pmm.service', '[Service]');
  assert.equal(result.success, false);
});

test('privileged file writer rejects non-system destinations', async () => {
  const auth = { async runPrivileged() { return { success: true }; } };
  const result = await writePrivilegedFile(auth, '/tmp/pmm.conf', 'unsafe');
  assert.equal(result.success, false);
});

test('privileged file writer accepts canonical system paths', async () => {
  const calls: { command: string; args: readonly string[] }[] = [];
  const result = await writePrivilegedFile({
    async runPrivileged(command: string, args: readonly string[]) {
      calls.push({ command, args });
      return { success: true };
    },
  }, '/etc/systemd/system/pmm.service', '[Service]\n');
  assert.equal(result.success, true);
  assert.equal(calls[0].command, 'cp');
  assert.equal(calls[0].args.at(-1), '/etc/systemd/system/pmm.service');
});

test('cgroup PID normalization rejects partial and non-canonical values', () => {
  assert.equal(normalizeCgroupPid('42oops'), null);
  assert.equal(normalizeCgroupPid(' 42'), null);
  assert.equal(normalizeCgroupPid(42.5), null);
  assert.equal(normalizeCgroupPid(1), null);
});

test('cgroup paths are derived only from validated numeric PIDs', () => {
  assert.match(limitCgroupPath('42') ?? '', /pmm-limit-42$/);
  assert.equal(limitCgroupPath('42oops'), null);
});

test('cgroup validation still permits bounded resource limits', () => {
  const service = new CgroupLimitsService();
  assert.deepEqual(service.validateLimits({ cpuCores: '1.5', memoryMb: 512 }), {
    ok: true,
    cpuCores: 1.5,
    memoryMb: 512,
  });
});

test('nice adjustment rejects a PID with a numeric prefix plus junk', async () => {
  const result = await new DesktopStabilityTuningService().applyProcessNice('42oops', 5);
  assert.equal(result.success, false);
  assert.match(resultError(result), /invalid pid/i);
  const malformedValue = await new DesktopStabilityTuningService().applyProcessNice(42, '5oops');
  assert.equal(malformedValue.success, false);
  assert.match(resultError(malformedValue), /invalid nice/i);
});

test('ionice adjustment rejects a PID with a numeric prefix plus junk', async () => {
  const result = await new DesktopStabilityTuningService().applyProcessIonice('42oops', 2, 4);
  assert.equal(result.success, false);
  assert.match(resultError(result), /invalid pid/i);
  const malformedValue = await new DesktopStabilityTuningService().applyProcessIonice(42, '2oops', 4);
  assert.equal(malformedValue.success, false);
  assert.match(resultError(malformedValue), /I\/O class/i);
});

test('cpulimit adjustment rejects a PID with a numeric prefix plus junk', async () => {
  const result = await new DesktopStabilityTuningService().applyCpulimit('42oops', 25);
  assert.equal(result.success, false);
  assert.match(resultError(result), /invalid pid/i);
  const malformedValue = await new DesktopStabilityTuningService().applyCpulimit(42, '25oops');
  assert.equal(malformedValue.success, false);
  assert.match(resultError(malformedValue), /limit must be/i);
});

test('realtime scheduling rejects a PID with a numeric prefix plus junk', async () => {
  const result = await new AdvancedTuningService().applyRealtimeSched('42oops', 80);
  assert.equal(result.success, false);
  assert.match(resultError(result), /invalid pid/i);
  const malformedPriority = await new AdvancedTuningService().applyRealtimeSched(42, '80oops');
  assert.equal(malformedPriority.success, false);
  assert.match(resultError(malformedPriority), /invalid priority/i);
});

test('battery threshold rejects partial numeric strings before probing hardware', async () => {
  const result = await new PlatformService().setBatteryChargeThreshold('80oops');
  assert.equal(result.success, false);
  assert.match(result.error ?? '', /threshold/i);
});

test('journal usage reports byte-only values without an undefined unit', () => {
  assert.deepEqual(parseJournalDiskUsage('Archived journals take up 512 B in the file system.'), {
    bytes: 512,
    human: '512B',
    level: 'healthy',
  });
});

test('logrotate nocompress overrides a prior compress directive', () => {
  const parsed = parseLogrotateFile('pmm', 'daily\ncompress\nnocompress\nrotate 5\n# retain enough text to flag it\n');
  assert.equal(parsed.compress, false);
  assert.ok(parsed.issues.some(issue => /compression disabled/i.test(issue)));
});

test('logrotate later compress directive re-enables compression', () => {
  const parsed = parseLogrotateFile('pmm', 'nocompress\ncompress\nrotate 5\n');
  assert.equal(parsed.compress, true);
});

test('environment parser preserves unmatched quotes instead of corrupting values', () => {
  const parsed = parseEnvironmentLine("PMM_MESSAGE='unfinished", '/etc/profile.d/pmm.sh');
  assert.ok(parsed);
  assert.equal(parsed.value, "'unfinished");
});

test('locale parser does not misreport a keyboard map as LANG', () => {
  const parsed = parseLocalectlStatus('VC Keymap: us\nX11 Layout: us\n');
  assert.equal(parsed.lang, null);
  assert.equal(parsed.keymap, 'us');
});

test('resolved parser recognizes indented configuration directives', () => {
  const parsed = parseResolvedConf('  DNS=1.1.1.1 1.0.0.1\n  DNSOverTLS=yes\n');
  assert.deepEqual(parsed.dns, ['1.1.1.1', '1.0.0.1']);
  assert.equal(parsed.dnsOverTls, 'yes');
});

test('MOTD script prints dynamic health text literally instead of executing it', () => {
  const script = buildMotdHealthScript({
    psiLine: 'PSI $(printf injected)',
    alerts: ["quote ' and $(printf alert)"],
  });
  assert.match(script, /printf '%s\\n' 'PSI \$\(printf injected\)'/);
  assert.match(script, /printf '%s\\n' '⚠ quote '"'"' and \$\(printf alert\)'/);
  assert.doesNotMatch(script, /echo ".*\$\(/);
});
