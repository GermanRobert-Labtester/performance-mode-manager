import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseSystemdSecurityAudit,
  parseCronLine,
  buildCronMigrationUnits,
  analyzeTimerCollisions,
  buildHardeningOverride,
  detectMacFromFiles,
} from '../branches/shared/monitoring/systemd-intelligence.js';

test('parseSystemdSecurityAudit sorts by exposure', () => {
  const text = `
  sshd.service                    9.6 Unconfined
  systemd-journald.service        2.1 closed
  `;
  const rows = parseSystemdSecurityAudit(text);
  assert.equal(rows[0].unit, 'sshd.service');
  assert.equal(rows[0].exposure, 9.6);
});

test('parseCronLine parses five-field cron', () => {
  const entry = parseCronLine('0 2 * * * root /usr/bin/fstrim -av', '/etc/crontab:1');
  assert.ok(entry);
  assert.equal(entry.user, 'root');
  assert.match(entry.command, /fstrim/);
});

test('buildCronMigrationUnits emits service and timer units', () => {
  const entry = parseCronLine('*/15 * * * * root /usr/local/bin/backup.sh', 'test');
  const units = buildCronMigrationUnits(entry, 0);
  assert.match(units.service, /\[Service\]/);
  assert.match(units.timer, /RandomizedDelaySec=90/);
});

test('analyzeTimerCollisions finds simultaneous timers', () => {
  const result = analyzeTimerCollisions([
    { next: 'Mon 2026-07-15 00:00:00', unit: 'a.timer' },
    { next: 'Mon 2026-07-15 00:00:00', unit: 'b.timer' },
  ]);
  assert.equal(result.collisions.length, 1);
});

test('buildHardeningOverride includes profile comment', () => {
  const content = buildHardeningOverride('nginx.service', 8.5);
  assert.match(content, /ProtectSystem=strict/);
  assert.match(content, /Exposure score: 8.5/);
});

test('detectMacFromFiles prefers SELinux when enforcing', () => {
  const mac = detectMacFromFiles({ selinuxEnforce: 'enforcing', apparmorProfiles: [] });
  assert.equal(mac.mac, 'selinux');
});