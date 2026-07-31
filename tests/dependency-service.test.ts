import assert from 'node:assert/strict';
import test from 'node:test';
import { DependencyService, KNOWN_DEPENDENCIES } from '../branches/shared/tuning/dependency-service.js';
import { DEPENDENCY_CATALOG, type PackageManager } from '../branches/shared/tuning/dependency-catalog.js';

// A service with the environment stubbed out, so tests never touch the real
// package manager or spawn pkexec.
function stubService({ manager = 'dnf', installed = false }: {
  manager?: PackageManager | null;
  installed?: boolean;
} = {}) {
  const service = new DependencyService();
  service.detectPackageManager = async () => manager;
  service.binaryExists = async () => installed;
  service.execPkexec = async () => ({ stdout: '', stderr: '' });
  return service;
}

test('KNOWN_DEPENDENCIES is the catalogue, and still includes ksshaskpass', () => {
  // KNOWN_DEPENDENCIES was the whole dependency list before the catalogue
  // existed. It stays exported so existing callers keep working.
  assert.ok(KNOWN_DEPENDENCIES.some(d => d.id === 'ksshaskpass'));
  assert.equal(KNOWN_DEPENDENCIES.length, DEPENDENCY_CATALOG.length);
});

test('checkDependency reports installed:false, supported:false for an unknown id', async () => {
  const service = stubService();
  const result = await service.checkDependency('not-a-real-dependency');
  assert.deepEqual(result, { installed: false, supported: false });
});

test('checkDependency reflects real presence of ksshaskpass on this machine without throwing', async () => {
  const service = new DependencyService();
  const result = await service.checkDependency('ksshaskpass');
  assert.equal(typeof result.installed, 'boolean');
  assert.equal(typeof result.supported, 'boolean');
});

test('checkDependency reports a base tool as unsupported for install', async () => {
  // systemd is present by definition and must never be offered for install.
  const service = stubService({ installed: true });
  const result = await service.checkDependency('systemd');
  assert.equal(result.installed, true);
  assert.equal(result.supported, false, 'base tools are not installable');
});

test('checkDependency reports a third-party tool as unsupported for install', async () => {
  const service = stubService({ installed: false });
  const result = await service.checkDependency('ryzenadj');
  assert.equal(result.supported, false, 'a one-click install of ryzenadj would just fail');
});

test('checkDependency reports a tool unsupported when this distro has no package for it', async () => {
  // AppArmor is Debian-only; on a dnf system there is nothing to install.
  const service = stubService({ manager: 'dnf' });
  const result = await service.checkDependency('apparmor');
  assert.equal(result.supported, false);
});

test('installDependency rejects an unknown dependency id without invoking pkexec', async () => {
  const service = stubService();
  let called = false;
  service.execPkexec = async () => { called = true; return { stdout: '', stderr: '' }; };
  const result = await service.installDependency('not-a-real-dependency');
  assert.equal(result.success, false);
  assert.equal(called, false);
});

test('installDependency runs pkexec dnf install -y <package> on a dnf system', async () => {
  const service = stubService({ manager: 'dnf' });
  let calledArgs = null;
  service.execPkexec = async (args) => { calledArgs = args; return { stdout: 'installed', stderr: '' }; };
  const result = await service.installDependency('ksshaskpass');
  assert.equal(result.success, true);
  assert.deepEqual(calledArgs, ['dnf', 'install', '-y', 'ksshaskpass']);
});

test('installDependency runs pkexec apt-get install -y <package> on an apt system', async () => {
  const service = stubService({ manager: 'apt' });
  let calledArgs = null;
  service.execPkexec = async (args) => { calledArgs = args; return { stdout: 'installed', stderr: '' }; };
  const result = await service.installDependency('ksshaskpass');
  assert.equal(result.success, true);
  assert.deepEqual(calledArgs, ['apt-get', 'install', '-y', 'ksshaskpass']);
});

test('installDependency uses the distro-specific package name, not the tool name', async () => {
  // This is the entire reason apt support cannot reuse the Fedora strings:
  // "dnf install lm_sensors" and "apt-get install lm-sensors" differ by a dash.
  const dnf = stubService({ manager: 'dnf' });
  let dnfArgs = null;
  dnf.execPkexec = async (args) => { dnfArgs = args; return { stdout: '', stderr: '' }; };
  await dnf.installDependency('lm-sensors');
  assert.deepEqual(dnfArgs, ['dnf', 'install', '-y', 'lm_sensors']);

  const apt = stubService({ manager: 'apt' });
  let aptArgs = null;
  apt.execPkexec = async (args) => { aptArgs = args; return { stdout: '', stderr: '' }; };
  await apt.installDependency('lm-sensors');
  assert.deepEqual(aptArgs, ['apt-get', 'install', '-y', 'lm-sensors']);
});

test('reinstallDependency and removeDependency use the matching dnf subcommand', async () => {
  const service = stubService({ manager: 'dnf' });
  const calls: (readonly string[])[] = [];
  service.execPkexec = async (args) => { calls.push(args); return { stdout: '', stderr: '' }; };
  await service.reinstallDependency('ksshaskpass');
  await service.removeDependency('ksshaskpass');
  assert.deepEqual(calls[0], ['dnf', 'reinstall', '-y', 'ksshaskpass']);
  assert.deepEqual(calls[1], ['dnf', 'remove', '-y', 'ksshaskpass']);
});

test('reinstall on apt uses --reinstall, because apt-get has no reinstall subcommand', async () => {
  const service = stubService({ manager: 'apt' });
  const calls: (readonly string[])[] = [];
  service.execPkexec = async (args) => { calls.push(args); return { stdout: '', stderr: '' }; };
  await service.reinstallDependency('ksshaskpass');
  await service.removeDependency('ksshaskpass');
  assert.deepEqual(calls[0], ['apt-get', 'install', '--reinstall', '-y', 'ksshaskpass']);
  assert.deepEqual(calls[1], ['apt-get', 'remove', '-y', 'ksshaskpass']);
});

test('install reports unsupported when no package manager is available, without invoking pkexec', async () => {
  const service = stubService({ manager: null });
  let called = false;
  service.execPkexec = async () => { called = true; return { stdout: '', stderr: '' }; };
  const result = await service.installDependency('ksshaskpass');
  assert.equal(result.success, false);
  assert.match(result.stderr, /package manager/i);
  assert.equal(called, false);
});

test('install refuses a base tool without invoking pkexec', async () => {
  const service = stubService();
  let called = false;
  service.execPkexec = async () => { called = true; return { stdout: '', stderr: '' }; };
  const result = await service.installDependency('systemd');
  assert.equal(result.success, false);
  assert.equal(called, false);
});

test('install refuses a third-party tool and points at the setup hint instead', async () => {
  const service = stubService();
  let called = false;
  service.execPkexec = async () => { called = true; return { stdout: '', stderr: '' }; };
  const result = await service.installDependency('ryzenadj');
  assert.equal(result.success, false);
  assert.equal(called, false);
  assert.match(result.stderr, /COPR|github/i, 'must tell the user where to actually get it');
});

test('install refuses when the tool has no package for the detected manager', async () => {
  const service = stubService({ manager: 'dnf' });
  let called = false;
  service.execPkexec = async () => { called = true; return { stdout: '', stderr: '' }; };
  const result = await service.installDependency('apparmor');
  assert.equal(result.success, false);
  assert.equal(called, false);
});

test('a failed install reports stderr rather than throwing', async () => {
  const service = stubService({ manager: 'dnf' });
  service.execPkexec = async () => {
    throw Object.assign(new Error('boom'), { stderr: 'No match for argument' });
  };
  const result = await service.installDependency('ksshaskpass');
  assert.equal(result.success, false);
  assert.match(result.stderr, /No match for argument/);
});

test('detectPackageManager prefers dnf, falls back to apt, else null', async () => {
  const service = new DependencyService();

  service.binaryExists = async binary => binary === 'dnf';
  assert.equal(await service.detectPackageManager(), 'dnf');

  service.binaryExists = async binary => binary === 'apt-get';
  assert.equal(await service.detectPackageManager(), 'apt');

  // A system with both (rare, but possible) must pick one deterministically.
  service.binaryExists = async () => true;
  assert.equal(await service.detectPackageManager(), 'dnf');

  service.binaryExists = async () => false;
  assert.equal(await service.detectPackageManager(), null);
});

test('checkAll returns a status for every catalogue entry', async () => {
  const service = stubService({ installed: true });
  const all = await service.checkAll();
  assert.equal(all.length, DEPENDENCY_CATALOG.length);
  for (const entry of all) {
    assert.ok(entry.id, 'each status carries its id');
    assert.equal(typeof entry.installed, 'boolean');
    assert.equal(typeof entry.supported, 'boolean');
    assert.ok(entry.category, 'each status carries its category for grouping');
    assert.ok(entry.impact, 'each status carries what breaks without it');
    assert.equal(typeof entry.relevant, 'boolean');
  }
});

test('checkAll marks the other distro\'s tools as not relevant', async () => {
  // A Fedora user is not missing apt-get. Reporting it trains them to ignore
  // the screen, which defeats the point of having one.
  const dnf = stubService({ manager: 'dnf', installed: false });
  const onDnf = await dnf.checkAll();
  assert.equal(onDnf.find(e => e.id === 'apt')?.relevant, false);
  assert.equal(onDnf.find(e => e.id === 'dnf')?.relevant, true);
  assert.equal(onDnf.find(e => e.id === 'apparmor')?.relevant, false);
  assert.equal(onDnf.find(e => e.id === 'lm-sensors')?.relevant, true);

  const apt = stubService({ manager: 'apt', installed: false });
  const onApt = await apt.checkAll();
  assert.equal(onApt.find(e => e.id === 'apt')?.relevant, true);
  assert.equal(onApt.find(e => e.id === 'rpm')?.relevant, false);
  assert.equal(onApt.find(e => e.id === 'apparmor')?.relevant, true);
});

test('checkAll reports missing tools so the UI can explain the degradation', async () => {
  const service = stubService({ installed: false, manager: 'dnf' });
  const all = await service.checkAll();
  assert.ok(all.every(entry => entry.installed === false));
  const sensors = all.find(entry => entry.id === 'lm-sensors');
  assert.ok(sensors);
  assert.equal(sensors.supported, true, 'lm_sensors is installable on dnf');
  assert.match(sensors.impact, /sensors/i);
});

test('checkAll survives a probe that throws', async () => {
  const service = stubService();
  service.binaryExists = async () => { throw new Error('which exploded'); };
  const all = await service.checkAll();
  assert.equal(all.length, DEPENDENCY_CATALOG.length);
  assert.ok(all.every(entry => entry.installed === false), 'a failed probe means "not found", not a crash');
});

test('binaryExists finds a tool that is on PATH', async () => {
  const service = new DependencyService();
  assert.equal(await service.binaryExists('sh'), true);
  assert.equal(await service.binaryExists('definitely-not-a-real-binary-xyz'), false);
});

test('binaryExists rejects a non-name rather than shelling out with it', async () => {
  // The binary name reaches execFile; anything shell-ish or path-ish is a bug in
  // the caller and must be refused rather than probed.
  const service = new DependencyService();
  for (const bad of ['../../etc/passwd', 'foo; rm -rf /', 'foo bar', '', null, 42]) {
    assert.equal(await service.binaryExists(bad), false, `should refuse ${JSON.stringify(bad)}`);
  }
});
