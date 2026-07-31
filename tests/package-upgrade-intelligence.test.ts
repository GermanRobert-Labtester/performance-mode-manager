import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseDnfUpdates,
  classifyPackageImpact,
  predictUpgradeBootImpact,
} from '../branches/shared/monitoring/package-upgrade-intelligence.js';
import { PackageUpgradeService } from '../branches/shared/monitoring/package-upgrade-service.js';

test('parseDnfUpdates extracts pending packages', () => {
  const text = `
kernel.x86_64   6.14.0-123.fc44  6.14.0-124.fc44 updates
systemd.x86_64  257-2.fc44       257-3.fc44      updates
  `;
  const pkgs = parseDnfUpdates(text);
  assert.equal(pkgs.length, 2);
  assert.equal(pkgs[0]?.name, 'kernel.x86_64');
  assert.equal(pkgs[0]?.arch, 'x86_64');
  assert.equal(pkgs[0]?.current, '6.14.0-123.fc44');
  assert.equal(pkgs[0]?.pending, '6.14.0-124.fc44');
});

test('parseDnfUpdates accepts standard check-update rows without a current version', () => {
  const [pkg] = parseDnfUpdates('kernel.x86_64 6.14.0-124.fc44 updates');
  assert.equal(pkg?.current, null);
  assert.equal(pkg?.pending, '6.14.0-124.fc44');
});

test('classifyPackageImpact flags kernel updates', () => {
  const impact = classifyPackageImpact({ name: 'kernel' });
  assert.equal(impact.category, 'kernel');
  assert.equal(impact.initrdRegen, true);
});

test('predictUpgradeBootImpact warns on kernel and systemd', () => {
  const prediction = predictUpgradeBootImpact([
    { name: 'kernel.x86_64', pending: '6.14.0-124' },
    { name: 'systemd.x86_64', pending: '257-3' },
  ], { currentBootSec: 20 });
  assert.ok(prediction.kernelUpdates.length === 1);
  assert.ok(prediction.systemdUpdates.length === 1);
  assert.ok(prediction.warnings.length >= 2);
});

test('PackageUpgradeService preserves dnf exit 100 update output', async () => {
  const service = new PackageUpgradeService(async (command) => {
    if (command === 'which') return { stdout: '/usr/bin/dnf\n', stderr: '' };
    const error = Object.assign(new Error('updates available'), {
      code: 100,
      stdout: 'kernel.x86_64 6.14.0-124.fc44 updates\n',
      stderr: '',
    });
    throw error;
  });

  const result = await service.listPendingUpdates();
  assert.equal(result.available, true);
  assert.equal(result.manager, 'dnf');
  assert.equal(result.packages[0]?.pending, '6.14.0-124.fc44');
});

test('PackageUpgradeService rejects unsafe privileged package names', async () => {
  let invoked = false;
  const service = new PackageUpgradeService();
  const result = await service.diffSystemdPackageFiles({
    async runPrivileged() {
      invoked = true;
      return { success: true };
    },
  }, '../../systemd');

  assert.deepEqual(result, { success: false, error: 'Invalid package name' });
  assert.equal(invoked, false);
});
