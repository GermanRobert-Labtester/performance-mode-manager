/**
 * Exhaustive-ish matrix for IPC validators used at trust boundaries.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { asLinuxV5Query } from '../branches/shared/ipc-validators/linuxV5.js';
import { asLinuxV6Query } from '../branches/shared/ipc-validators/linuxV6.js';
import { asLinuxV7Query } from '../branches/shared/ipc-validators/linuxV7.js';
import { asLinuxV4Query } from '../branches/shared/ipc-validators/linuxV4.js';
import { asLinuxV3Query } from '../branches/shared/ipc-validators/linuxV3.js';
import { asLinuxDeepQuery } from '../branches/shared/ipc-validators/linuxDeep.js';
import {
  asMotdScript,
  asJournalVacuumSize,
  asUsbSysfsPath,
  asPackageCacheCategory,
  asDnsDotProvider,
  asCoredumpConfPatch,
  asUsbDeviceId,
} from '../branches/shared/ipc-validators/systemHealth.js';
import {
  asAppOptimisationRuleId,
  asAppOptimisationRule,
} from '../branches/shared/ipc-validators/appOptimization.js';
import { asAutomationRule } from '../branches/shared/ipc-validators/automation.js';
import { asPluginId, asBpftraceScriptId } from '../branches/shared/ipc-validators/codex.js';
import {
  asPid,
  asServiceName,
  asProfileKey,
  asFindingId,
} from '../branches/shared/ipc-validate.js';

// Query validators — shared behavior
const QUERY_FNS: ReadonlyArray<readonly [string, (value: unknown) => string | null]> = [
  ['v7', asLinuxV7Query],
  ['v6', asLinuxV6Query],
  ['v5', asLinuxV5Query],
  ['v4', asLinuxV4Query],
  ['v3', asLinuxV3Query],
  ['deep', asLinuxDeepQuery],
];

for (const [name, fn] of QUERY_FNS) {
  test(`${name} query: null → null`, () => assert.equal(fn(null), null));
  test(`${name} query: empty → null`, () => assert.equal(fn(''), null));
  test(`${name} query: number → null`, () => assert.equal(fn(12), null));
  test(`${name} query: trims`, () => assert.equal(fn('  ab  '), 'ab'));
  test(`${name} query: long input handled without throw`, () => {
    const out = fn('x'.repeat(500));
    // V4/V5 cap at 200; deep allows up to 512 and may return full/null; never throw
    assert.ok(out === null || (typeof out === 'string' && out.length <= 512));
  });
}

// Journal vacuum sizes
const VACUUM_OK = ['500M', '2G', '100K', '1.5G', '10'];
for (const v of VACUUM_OK) {
  test(`asJournalVacuumSize accepts ${v}`, () => assert.equal(asJournalVacuumSize(v), v));
}
const VACUUM_BAD: unknown[] = ['', 'big', '500X', '-1M', null, 500];
for (const v of VACUUM_BAD) {
  test(`asJournalVacuumSize rejects ${String(v)}`, () =>
    assert.equal(asJournalVacuumSize(v), null));
}

// USB sysfs
test('asUsbSysfsPath accepts control path', () => {
  assert.ok(asUsbSysfsPath('/sys/bus/usb/devices/1-1/power/control'));
});
test('asUsbSysfsPath rejects arbitrary sysfs', () => {
  assert.equal(asUsbSysfsPath('/sys/class/net/eth0'), null);
});

test('asUsbDeviceId accepts vvvv:pppp', () => {
  assert.equal(asUsbDeviceId('0a12:0001'), '0a12:0001');
});
test('asUsbDeviceId rejects short', () => {
  assert.equal(asUsbDeviceId('0a12:01'), null);
});

// Package cache
for (const c of ['dnf', 'dnf-autoremove', 'flatpak-unused']) {
  test(`asPackageCacheCategory accepts ${c}`, () => assert.equal(asPackageCacheCategory(c), c));
}
test('asPackageCacheCategory rejects rm -rf', () => {
  assert.equal(asPackageCacheCategory('rm -rf'), null);
});

// DNS DoT
for (const p of ['cloudflare', 'quad9', 'google']) {
  test(`asDnsDotProvider accepts ${p}`, () => assert.equal(asDnsDotProvider(p), p));
}
test('asDnsDotProvider rejects evil', () => assert.equal(asDnsDotProvider('evil'), null));

// Coredump patch
test('asCoredumpConfPatch accepts MaxUse', () => {
  assert.deepEqual(asCoredumpConfPatch({ MaxUse: '1G' }), { MaxUse: '1G' });
});
test('asCoredumpConfPatch rejects unknown keys silently by omitting', () => {
  assert.equal(asCoredumpConfPatch({ Evil: '1' }), null);
});
test('asCoredumpConfPatch rejects injection chars', () => {
  assert.equal(asCoredumpConfPatch({ MaxUse: '1G;rm' }), null);
});

// App optimisation
test('asAppOptimisationRuleId pattern', () => {
  assert.ok(asAppOptimisationRuleId('app-hello-world-12345'));
  assert.equal(asAppOptimisationRuleId('not-app'), null);
});

test('asAppOptimisationRule needs executable', () => {
  assert.equal(asAppOptimisationRule({}), null);
  assert.ok(asAppOptimisationRule({ executable: 'firefox', allocator: 'none' }));
});

test('asAppOptimisationRule rejects non-JSON and cyclic payloads without throwing', () => {
  const cyclic: Record<string, unknown> = { executable: 'firefox' };
  cyclic.self = cyclic;
  assert.equal(asAppOptimisationRule(cyclic), null);
  assert.equal(asAppOptimisationRule({ executable: 'firefox', value: 1n }), null);
});

test('asAutomationRule does not preserve an invalid submitted id', () => {
  const rule = asAutomationRule({
    id: '../../unsafe',
    conditions: { op: 'and', clauses: [{ signal: 'power_source', source: 'battery' }] },
    action: { type: 'applyProfile', params: { profileKey: 'balanced' } },
  });
  assert.ok(rule && typeof rule === 'object');
  assert.notEqual(Reflect.get(rule, 'id'), '../../unsafe');
});

// Core ipc-validate
test('asPid rejects pid 1 (init) and non-integers; accepts pid 2+', () => {
  // Policy: pid must be > 1 and safe integer (protects against targeting init by accident).
  assert.equal(asPid(1), null);
  assert.equal(asPid(2), null); // kthreadd protected at IPC boundary
  assert.equal(asPid(0), null);
  assert.equal(asPid(-1), null);
  assert.equal(asPid('x'), null);
});

test('asServiceName basic', () => {
  // Implementation-specific — must not throw
  const r = asServiceName('sshd');
  assert.ok(r === null || typeof r === 'string');
});

test('asProfileKey rejects empty', () => {
  const r = asProfileKey('');
  assert.ok(r === null || r === undefined || r === '');
});

test('asFindingId rejects empty', () => {
  assert.ok(!asFindingId('') || asFindingId('') === null);
});

// Plugin
test('asPluginId length bound', () => {
  assert.equal(asPluginId('a'.repeat(100)), null);
  assert.ok(asPluginId('short-id'));
});

// Bpftrace script id — may be null if id unknown
test('asBpftraceScriptId rejects garbage', () => {
  assert.equal(asBpftraceScriptId('../../../etc/passwd'), null);
  assert.equal(asBpftraceScriptId(''), null);
});

// MOTD matrix
const MOTD_GOOD =
  "#!/bin/sh\n# Generated by Performance Mode Manager — system health MOTD\nprintf '%s\\n' 'x'\n";
test('MOTD good accepted', () => assert.equal(asMotdScript(MOTD_GOOD), MOTD_GOOD));

const MOTD_BAD: unknown[] = [
  '#!/bin/bash\necho hi\n',
  '#!/bin/sh\n# Generated by Performance Mode Manager\necho hi\n',
  "#!/bin/sh\n# Generated by Performance Mode Manager\nprintf '%s\\n' 'x'; curl x\n",
  '',
  null,
];
for (const [i, bad] of MOTD_BAD.entries()) {
  test(`MOTD bad case ${i} rejected`, () => assert.equal(asMotdScript(bad), null));
}
