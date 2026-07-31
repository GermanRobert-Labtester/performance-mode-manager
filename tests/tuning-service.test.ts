import test from 'node:test';
import assert from 'node:assert/strict';
import { TuningService } from '../branches/shared/tuning/tuning-service.js';
import { PROFILES } from '../branches/shared/tuning/core-profiles.js';

function service() {
  return new TuningService({ persistState: false });
}

test('all bundled profiles pass backend validation', () => {
  const tuning = service();
  for (const [key, profile] of Object.entries(PROFILES)) {
    assert.deepEqual(tuning.validateProfile(profile, key), { valid: true }, key);
  }
});

test('profile validation rejects untrusted mutation targets and values', () => {
  const tuning = service();
  const base = { services: [], processes: [], settings: {} };

  assert.equal(tuning.validateProfile({ ...base, services: ['sshd'] }, 'custom').valid, false);
  assert.equal(tuning.validateProfile({ ...base, processes: ['bash'] }, 'custom').valid, false);
  assert.equal(tuning.validateProfile({ ...base, settings: { cpuGovernor: 'x;reboot' } }, 'custom').valid, false);
  assert.equal(tuning.validateProfile({ ...base, settings: { vmDirtyRatio: 5, vmDirtyBackgroundRatio: 9 } }, 'custom').valid, false);
  assert.equal(tuning.validateProfile({ ...base, settings: { vmDirtyBackgroundRatio: 2 } }, 'custom').valid, false);
  assert.equal(tuning.validateProfile(base, '../performance').valid, false);
});

test('direct PID termination rejects applications outside the allowlist', async () => {
  const tuning = service();
  tuning.ownerUid = 1000;
  tuning.readProcessIdentity = async () => ({ uid: 1000, command: '/usr/bin/python worker.py' });

  const result = await tuning.killProcess(4242);
  assert.equal(result.success, false);
  assert.ok(typeof result.error === 'string');
  assert.match(result.error, /allowed desktop-application list/);
});

test('profile service transitions restore services that were originally active', async () => {
  const tuning = service();
  const active = new Map([['bluetooth', true], ['cups', false]]);
  const stopped: string[] = [];
  const started: string[] = [];
  tuning.isServiceActive = async name => typeof name === 'string' ? active.get(name) ?? false : false;
  tuning.stopService = async name => {
    if (typeof name !== 'string') return { success: false, error: 'Invalid service name' };
    stopped.push(name);
    return { success: true };
  };
  tuning.startService = async name => {
    if (typeof name !== 'string') return { success: false, error: 'Invalid service name' };
    started.push(name);
    return { success: true };
  };

  assert.deepEqual(await tuning.transitionProfileServices(['bluetooth', 'cups']), []);
  assert.deepEqual(stopped, ['bluetooth']);
  assert.deepEqual([...tuning.profileManagedServices.entries()], [
    ['bluetooth', true],
    ['cups', false],
  ]);

  assert.deepEqual(await tuning.transitionProfileServices(['cups']), []);
  assert.deepEqual(started, ['bluetooth']);
  assert.deepEqual([...tuning.profileManagedServices.entries()], [['cups', false]]);
});

test('only a completely successful profile becomes active', async () => {
  const tuning = service();
  const profile = { services: [], processes: [], settings: {} };

  tuning.transitionProfileServices = async () => [];
  assert.equal((await tuning.applyProfile(profile, 'custom')).success, true);
  assert.equal(tuning.getCurrentProfileKey(), 'custom');

  tuning.transitionProfileServices = async () => ['service state unavailable'];
  const partial = await tuning.applyProfile(profile, 'custom');
  assert.equal(partial.success, false);
  assert.equal(tuning.getCurrentProfileKey(), null);
});

test('applyProfile rejects a missing profile object', async () => {
  const tuning = service();
  const result = await tuning.applyProfile(null, 'custom');
  assert.equal(result.success, false);
  assert.match(result.error ?? '', /required/i);
});

test('applyProfile rejects unknown profile keys before mutation', async () => {
  const tuning = service();
  const profile = { services: [], processes: [], settings: {} };
  const result = await tuning.applyProfile(profile, 'not-a-real-profile');
  assert.equal(result.success, false);
  assert.match(result.error ?? '', /Unknown profile key/);
});

test('a profile is not reported active when its state cannot be saved', async () => {
  const tuning = service();
  tuning.persistState = true;
  tuning.transitionProfileServices = async () => [];
  tuning.saveProfileState = async () => {
    throw new Error('read-only filesystem');
  };

  const result = await tuning.applyProfile({ services: [], processes: [], settings: {} }, 'custom');
  assert.equal(result.success, false);
  assert.equal(tuning.getCurrentProfileKey(), null);
  assert.match(result.warnings[0], /read-only filesystem/);
});
