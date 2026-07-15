import assert from 'node:assert/strict';
import test from 'node:test';
import { DependencyService, KNOWN_DEPENDENCIES } from '../branches/shared/tuning/dependency-service.js';

test('KNOWN_DEPENDENCIES includes ksshaskpass', () => {
  assert.ok(KNOWN_DEPENDENCIES.some(d => d.id === 'ksshaskpass'));
});

test('checkDependency reports installed:false, supported:false for an unknown id', async () => {
  const service = new DependencyService();
  const result = await service.checkDependency('not-a-real-dependency');
  assert.deepEqual(result, { installed: false, supported: false });
});

test('checkDependency reflects real presence of ksshaskpass on this machine without throwing', async () => {
  const service = new DependencyService();
  const result = await service.checkDependency('ksshaskpass');
  assert.equal(typeof result.installed, 'boolean');
  assert.equal(typeof result.supported, 'boolean');
});

test('installDependency rejects an unknown dependency id without invoking pkexec', async () => {
  const service = new DependencyService();
  let called = false;
  service.execPkexec = async () => { called = true; return { stdout: '', stderr: '' }; };
  const result = await service.installDependency('not-a-real-dependency');
  assert.equal(result.success, false);
  assert.equal(called, false);
});

test('installDependency runs pkexec dnf install -y <package> for a known dependency', async () => {
  const service = new DependencyService();
  service.isDnfAvailable = async () => true;
  let calledArgs = null;
  service.execPkexec = async (args) => { calledArgs = args; return { stdout: 'installed', stderr: '' }; };
  const result = await service.installDependency('ksshaskpass');
  assert.equal(result.success, true);
  assert.deepEqual(calledArgs, ['dnf', 'install', '-y', 'ksshaskpass']);
});

test('reinstallDependency and removeDependency use the matching dnf subcommand', async () => {
  const service = new DependencyService();
  service.isDnfAvailable = async () => true;
  const calls = [];
  service.execPkexec = async (args) => { calls.push(args); return { stdout: '', stderr: '' }; };
  await service.reinstallDependency('ksshaskpass');
  await service.removeDependency('ksshaskpass');
  assert.deepEqual(calls[0], ['dnf', 'reinstall', '-y', 'ksshaskpass']);
  assert.deepEqual(calls[1], ['dnf', 'remove', '-y', 'ksshaskpass']);
});

test('runDnf reports unsupported when dnf is not available, without invoking pkexec', async () => {
  const service = new DependencyService();
  service.isDnfAvailable = async () => false;
  let called = false;
  service.execPkexec = async () => { called = true; return { stdout: '', stderr: '' }; };
  const result = await service.installDependency('ksshaskpass');
  assert.equal(result.success, false);
  assert.match(result.stderr, /dnf is not available/);
  assert.equal(called, false);
});

test('runDnf reports failure with stderr rather than throwing', async () => {
  const service = new DependencyService();
  service.isDnfAvailable = async () => true;
  service.execPkexec = async () => { const e = new Error('boom'); e.stderr = 'No match for argument'; throw e; };
  const result = await service.installDependency('ksshaskpass');
  assert.equal(result.success, false);
  assert.match(result.stderr, /No match for argument/);
});
