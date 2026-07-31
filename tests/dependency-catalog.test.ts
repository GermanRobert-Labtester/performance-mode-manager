import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  DEPENDENCY_CATALOG,
  CATEGORIES,
  AVAILABILITY,
  PACKAGE_MANAGERS,
  dependencyById,
  dependencyForBinary,
  installableDependencies,
  packageFor,
  isRelevantFor,
  dependenciesByCategory
} from '../branches/shared/tuning/dependency-catalog.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('every catalogue entry carries the fields both frontends render', () => {
  for (const dep of DEPENDENCY_CATALOG) {
    assert.equal(typeof dep.id, 'string', `id missing on ${JSON.stringify(dep)}`);
    assert.ok(dep.binary?.length > 0, `binary missing on ${dep.id}`);
    assert.ok(dep.label?.length > 0, `label missing on ${dep.id}`);
    assert.ok(CATEGORIES.includes(dep.category), `bad category on ${dep.id}: ${dep.category}`);
    assert.ok(AVAILABILITY.includes(dep.availability), `bad availability on ${dep.id}: ${dep.availability}`);
    // "What breaks without it" is the whole point of the screen — an entry that
    // cannot say why it matters should not be asking the user to install it.
    assert.ok(dep.impact?.length > 10, `impact missing or too vague on ${dep.id}`);
  }
});

test('catalogue ids and binaries are unique', () => {
  const ids = DEPENDENCY_CATALOG.map(d => d.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate dependency id');
  const binaries = DEPENDENCY_CATALOG.map(d => d.binary);
  assert.equal(new Set(binaries).size, binaries.length, 'duplicate binary');
});

test('the catalogue is frozen so no consumer can mutate shared state', () => {
  assert.ok(Object.isFrozen(DEPENDENCY_CATALOG));
  for (const dep of DEPENDENCY_CATALOG) assert.ok(Object.isFrozen(dep), `${dep.id} not frozen`);
});

test('every binary the code actually probes for has a catalogue entry', () => {
  // The catalogue exists so the Dependencies screen can explain what the app
  // degrades without. A probed binary with no entry is a silent degradation the
  // user is never told about — which is the exact bug this catalogue fixes.
  const probed = new Set<string>();
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, name.name);
      if (name.isDirectory()) walk(full);
      else if (name.name.endsWith('.js') || name.name.endsWith('.ts')) {
        const source = readFileSync(full, 'utf8');
        // `[,)]` — not just `)`. Probes that pass an injected exec function
        // (`commandAvailable('fio', execFn)`) are still probes; matching only
        // the one-argument form let the benchmarking binaries slip past this
        // guarantee entirely, which is how `make`/`gcc`/`fio` ended up probed
        // at runtime with nothing in the catalogue to explain their absence.
        for (const match of source.matchAll(/commandAvailable\('([a-zA-Z0-9_.-]+)'[,)]/g)) {
          probed.add(match[1]);
        }
      }
    }
  };
  walk(path.join(root, 'branches'));

  assert.ok(probed.size > 30, `expected to find the probe sites, found ${probed.size}`);
  const known = new Set<string>(DEPENDENCY_CATALOG.map(d => d.binary));
  const missing = [...probed].filter(binary => !known.has(binary)).sort();
  assert.deepEqual(missing, [], `binaries probed but absent from the catalogue: ${missing.join(', ')}`);
});

test('base-system tools are marked as such and never offered for install', () => {
  // Offering to install systemd is nonsense: if systemctl is missing the app is
  // not running anyway. These are listed for diagnostics only.
  for (const binary of ['systemctl', 'journalctl', 'ps']) {
    const dep = dependencyForBinary(binary);
    assert.ok(dep, `${binary} should be catalogued`);
    assert.equal(dep.availability, 'base', `${binary} should be availability:base`);
  }
  assert.ok(!installableDependencies().some(d => d.availability === 'base'));
});

test('third-party tools are listed but not offered for one-click install', () => {
  // ryzenadj is not in Fedora or Debian proper. Offering an install that is
  // guaranteed to fail teaches users the button is broken.
  const ryzenadj = dependencyForBinary('ryzenadj');
  assert.ok(ryzenadj);
  assert.equal(ryzenadj.availability, 'thirdparty');
  assert.ok((ryzenadj.setupHint?.length ?? 0) > 0, 'a third-party tool must say where to get it');
  assert.ok(!installableDependencies().some(d => d.id === 'ryzenadj'));
});

test('every installable dependency names a package for at least one manager', () => {
  for (const dep of installableDependencies()) {
    const named = PACKAGE_MANAGERS.some(pm => dep.packages?.[pm]);
    assert.ok(named, `${dep.id} is installable but names no package for any manager`);
  }
});

test('every third-party entry explains where to get it', () => {
  for (const dep of DEPENDENCY_CATALOG.filter(d => d.availability === 'thirdparty')) {
    assert.ok((dep.setupHint?.length ?? 0) > 0, `${dep.id} is third-party but has no setupHint`);
  }
});

test('packageFor resolves the right package name per manager', () => {
  // The same tool ships under different names — this mapping is the entire
  // reason Debian support cannot just reuse the Fedora package strings.
  assert.equal(packageFor(dependencyForBinary('sensors'), 'dnf'), 'lm_sensors');
  assert.equal(packageFor(dependencyForBinary('sensors'), 'apt'), 'lm-sensors');
  assert.equal(packageFor(dependencyForBinary('perf'), 'dnf'), 'perf');
  assert.equal(packageFor(dependencyForBinary('perf'), 'apt'), 'linux-perf');
  assert.equal(packageFor(dependencyForBinary('bcc-tools'), 'dnf'), 'bcc-tools');
  assert.equal(packageFor(dependencyForBinary('bcc-tools'), 'apt'), 'bpfcc-tools');
  assert.equal(packageFor(dependencyForBinary('ping'), 'dnf'), 'iputils');
  assert.equal(packageFor(dependencyForBinary('ping'), 'apt'), 'iputils-ping');
});

test('a base tool names no package, because it is never installed by the app', () => {
  // ps/procps is essential on both distros; if it were missing the process list
  // would be the least of the user's problems.
  assert.equal(packageFor(dependencyForBinary('ps'), 'dnf'), null);
  assert.equal(packageFor(dependencyForBinary('ps'), 'apt'), null);
});

test('packageFor returns null when a tool is unavailable for a manager', () => {
  const dnfOnly = DEPENDENCY_CATALOG.find(d => d.packages?.dnf && !d.packages?.apt);
  if (dnfOnly) assert.equal(packageFor(dnfOnly, 'apt'), null);
  assert.equal(packageFor(null, 'dnf'), null);
  assert.equal(packageFor(dependencyForBinary('sensors'), 'nonsense'), null);
});

test('ksshaskpass survives the rewrite with its package name intact', () => {
  // It was the only entry before this catalogue existed; the Sensitive Action
  // flow depends on it, so losing it would be a real regression.
  const dep = dependencyById('ksshaskpass');
  assert.ok(dep);
  assert.equal(packageFor(dep, 'dnf'), 'ksshaskpass');
  assert.equal(packageFor(dep, 'apt'), 'ksshaskpass');
});

test('distro-specific tools are only relevant on their own distro', () => {
  // A Fedora user is not "missing" apt-get, and telling them so is noise that
  // trains them to ignore the screen. Same for AppArmor, which Fedora replaces
  // with SELinux.
  assert.equal(isRelevantFor(dependencyForBinary('apt-get'), 'dnf'), false);
  assert.equal(isRelevantFor(dependencyForBinary('apt-get'), 'apt'), true);
  assert.equal(isRelevantFor(dependencyForBinary('dnf'), 'apt'), false);
  assert.equal(isRelevantFor(dependencyForBinary('dnf'), 'dnf'), true);
  assert.equal(isRelevantFor(dependencyForBinary('rpm'), 'apt'), false);
  assert.equal(isRelevantFor(dependencyForBinary('aa-status'), 'dnf'), false);
  assert.equal(isRelevantFor(dependencyForBinary('aa-status'), 'apt'), true);
});

test('tools without a distro restriction are relevant everywhere', () => {
  assert.equal(isRelevantFor(dependencyForBinary('sensors'), 'dnf'), true);
  assert.equal(isRelevantFor(dependencyForBinary('sensors'), 'apt'), true);
  // Unknown manager: assume relevant rather than hiding a real dependency.
  assert.equal(isRelevantFor(dependencyForBinary('sensors'), null), true);
  assert.equal(isRelevantFor(dependencyForBinary('apt-get'), null), true);
});

test('isRelevantFor handles unknown input', () => {
  assert.equal(isRelevantFor(null, 'dnf'), false);
  assert.equal(isRelevantFor(undefined, 'dnf'), false);
});

test('dependencyById and dependencyForBinary handle unknown input', () => {
  assert.equal(dependencyById('nope'), undefined);
  assert.equal(dependencyForBinary('nope'), undefined);
  assert.equal(dependencyById(null), undefined);
  assert.equal(dependencyForBinary(undefined), undefined);
});

test('dependenciesByCategory groups every entry exactly once', () => {
  const groups = dependenciesByCategory();
  const total = Object.values(groups).reduce((sum, list) => sum + list.length, 0);
  assert.equal(total, DEPENDENCY_CATALOG.length);
  const knownCategories = new Set<string>(CATEGORIES);
  for (const category of Object.keys(groups)) {
    assert.ok(knownCategories.has(category), `unexpected category ${category}`);
  }
});

test('the catalogue covers the tools that matter most for smooth running', () => {
  // A spot-check of the headline tools: these drive thermal readings, SMART
  // prediction, zram, firmware updates and AMD tuning respectively.
  for (const binary of ['sensors', 'smartctl', 'zramctl', 'fwupdmgr', 'ryzenadj', 'powertop']) {
    assert.ok(dependencyForBinary(binary), `${binary} must be catalogued`);
  }
});

test('no catalogue entry claims to be both base and installable', () => {
  for (const dep of DEPENDENCY_CATALOG) {
    if (dep.availability !== 'base') continue;
    assert.equal(dep.packages, undefined, `${dep.id} is base but names packages`);
  }
});
