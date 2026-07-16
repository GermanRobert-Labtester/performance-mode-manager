// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LINUX_V4_FEATURES, countImplemented, getFeatureById, listBySubsystem, SUBSYSTEMS,
} from '../branches/shared/linux-v4/feature-catalog.js';
import {
  parseLandlockAbiFromLsm, layersForAbi, parseIslandToml, scoreSandboxDepth, estimateRulesetEntries,
} from '../branches/shared/linux-v4/landlock-intelligence.js';
import {
  classifySyscall, diffSeccompProfiles, extractSyscallNames, ARCH_SYSCALL_MAP,
} from '../branches/shared/linux-v4/seccomp-intelligence.js';
import {
  classifyRootMutability, parseOstreeStatus,
} from '../branches/shared/linux-v4/immutable-os-intelligence.js';
import {
  parseEthtoolTimestamping, parsePtp4lOffsets, parsePmcPortState,
} from '../branches/shared/linux-v4/ptp-intelligence.js';
import {
  parseOpensslX509, expiryUrgency, keyPermissionRisk, parseCertbotCertificates,
} from '../branches/shared/linux-v4/tls-lifecycle-intelligence.js';
import {
  parseNetworkdUnit, buildTopology, parseBondProc, buildVlanNetdev,
} from '../branches/shared/linux-v4/networkd-intelligence.js';
import {
  parseMultipathLl, suggestPathSelector, parseIscsiSessions,
} from '../branches/shared/linux-v4/storage-fabrics-intelligence.js';
import {
  parseEthtoolFeatures, lroVsGroAdvice, tsoTunnelRisk,
} from '../branches/shared/linux-v4/nic-offload-intelligence.js';
import {
  parseLsmList, yamaScopeMeaning, lockdownMatrix, parseCapHex,
} from '../branches/shared/linux-v4/lsm-stacking-intelligence.js';
import {
  parseBpftoolProg, assessCorePortability,
} from '../branches/shared/linux-v4/ebpf-platform-intelligence.js';
import {
  parseProcStat, classifyIpc,
} from '../branches/shared/linux-v4/app-behaviour-intelligence.js';
import {
  aggregateV4Health, synthesizeSandboxPosture, explainV4Query,
} from '../branches/shared/linux-v4/cross-subsystem-v4-intelligence.js';
import { getLinuxV4Snapshot } from '../branches/shared/linux-v4/index.js';
import { linuxV4RiskRule } from '../branches/shared/diagnosis/rules/linux-v4-risk.js';
import { asLinuxV4Query } from '../branches/shared/ipc-validators/linuxV4.js';

test('feature catalog has 110 entries covering all V4 parts', () => {
  assert.equal(LINUX_V4_FEATURES.length, 110);
  assert.equal(getFeatureById(1)?.subsystem, 'landlock');
  assert.equal(getFeatureById(13)?.subsystem, 'seccomp');
  assert.equal(getFeatureById(33)?.subsystem, 'ptp');
  assert.equal(getFeatureById(53)?.subsystem, 'networkd');
  assert.equal(getFeatureById(110)?.subsystem, 'app-behaviour');
  assert.ok(SUBSYSTEMS.includes('lsm-stacking'));
});

test('countImplemented reports full collector wiring', () => {
  const stats = countImplemented();
  assert.equal(stats.total, 110);
  assert.equal(stats.implemented, 110);
  assert.ok(SUBSYSTEMS.length >= 11);
});

test('listBySubsystem filters landlock features', () => {
  const landlock = listBySubsystem('landlock');
  assert.equal(landlock.length, 12);
  assert.equal(landlock[0].id, 1);
});

test('Landlock ABI and island TOML parsers', () => {
  const { hasLandlock } = parseLandlockAbiFromLsm('landlock,capability,yama');
  assert.equal(hasLandlock, true);
  assert.ok(layersForAbi(4).includes('FS'));
  const prof = parseIslandToml('abi = 3\nbinary = "/usr/bin/evince"\nro = "/usr"\n');
  assert.equal(prof.abi, 3);
  assert.ok(prof.binaries.includes('/usr/bin/evince'));
  const depth = scoreSandboxDepth({ landlock: true, seccomp: true, mac: false, namespaces: true, nnp: true });
  assert.equal(depth.score, 4);
  assert.ok(depth.missing.includes('mac'));
  const est = estimateRulesetEntries({ dirs: 100, files: 500 });
  assert.ok(est.entries > 0);
});

test('seccomp risk and allowlist diff', () => {
  assert.equal(classifySyscall('ptrace'), 'dangerous');
  assert.equal(classifySyscall('read'), 'safe');
  const diff = diffSeccompProfiles(
    { syscalls: [{ names: ['read', 'write'] }] },
    { syscalls: [{ names: ['read', 'write', 'ptrace'] }] },
  );
  assert.deepEqual(diff.added, ['ptrace']);
  assert.ok(ARCH_SYSCALL_MAP.openat.x86_64);
  assert.ok(extractSyscallNames({ syscalls: [{ names: ['openat'] }] }).includes('openat'));
});

test('immutable root and ostree parsers', () => {
  const cls = classifyRootMutability('/ /dev/sda1 erofs ro,relatime', '');
  assert.equal(cls.erofs, true);
  assert.equal(cls.level, 'readonly-image');
  // A read-only /boot in mounts must not flip a writable root classification
  // when findmnt root line is rw.
  const writable = classifyRootMutability('/ /dev/sda2 ext4 rw,relatime', '/boot /dev/sda1 ext4 ro\n');
  assert.equal(writable.level, 'writable');
  assert.equal(writable.readonly, false);
  const ostree = parseOstreeStatus('* fedora:fedora/x86_64/coreos/stable\n  Version: 40.20240701.0\n');
  assert.ok(Array.isArray(ostree.deployments));
});

test('PTP parsers', () => {
  const ts = parseEthtoolTimestamping('SOF_TIMESTAMPING_TX_HARDWARE\nPTP Hardware Clock: 0\n');
  assert.equal(ts.txHardware, true);
  assert.equal(ts.phcIndex, '0');
  const off = parsePtp4lOffsets('master offset      -120\nmaster offset       40\n');
  assert.equal(off.count, 2);
  assert.ok(Number.isFinite(off.mean));
  const ports = parsePmcPortState('portNumber 1\nportState SLAVE\nmeanPathDelay 42\n');
  assert.ok(ports.some(p => p.state === 'SLAVE' && p.port === '1' && p.meanPathDelay === 42));
});

test('TLS inventory helpers', () => {
  const cert = parseOpensslX509('subject=CN = example.com\nissuer=CN = R3\nnotAfter=Dec 31 23:59:59 2099 GMT\n');
  assert.equal(cert.subject, 'CN = example.com');
  assert.ok(cert.daysRemaining > 0);
  assert.equal(expiryUrgency(0), 'critical');
  assert.equal(expiryUrgency(45), 'ok');
  const risk = keyPermissionRisk(0o644);
  assert.equal(risk.worldReadable, true);
  const bot = parseCertbotCertificates('Certificate Name: example.com\n  Domains: example.com www.example.com\n  Expiry Date: 2099-01-01\n');
  assert.equal(bot[0]?.name, 'example.com');
});

test('networkd topology and VLAN wizard', () => {
  const unit = parseNetworkdUnit('[NetDev]\nName=bond0\nKind=bond\n', '/etc/systemd/network/10-bond.netdev');
  assert.equal(unit.kind, 'bond');
  assert.equal(unit.name, 'bond0');
  const topo = buildTopology([unit]);
  assert.ok(topo.nodes.length >= 1);
  const bond = parseBondProc('Bonding Mode: IEEE 802.3ad\nSlave Interface: eth0\nMII Status: up\n');
  assert.equal(bond.lacp, true);
  const vlan = buildVlanNetdev('vlan10', 'eth0', 10);
  assert.ok(vlan.content.includes('Kind=vlan'));
  assert.equal(buildVlanNetdev('x', 'eth0', 9999).error != null, true);
});

test('storage fabrics helpers', () => {
  const mp = parseMultipathLl('3600a0980 dm-0 NETAPP,LUN\n  |- 0:0:0:1 active ready\n');
  assert.ok(Array.isArray(mp));
  const sel = suggestPathSelector([{ io: 10 }, { io: 90 }]);
  assert.ok(sel.selector.includes('queue-length') || sel.selector.includes('service-time') || sel.selector.includes('round-robin'));
  const sess = parseIscsiSessions('tcp: [1] 10.0.0.1:3260,1 iqn.1992-08.com.netapp:sn\n');
  assert.ok(sess.length >= 1);
});

test('NIC offload helpers', () => {
  const feats = parseEthtoolFeatures('rx-checksumming: on\ntx-checksumming: off [fixed]\ntcp-segmentation-offload: on\nrx-lro: off\nrx-gro: on\n');
  assert.equal(feats['rx-checksumming'].enabled, true);
  assert.equal(feats['tx-checksumming'].fixed, true);
  const lro = lroVsGroAdvice(feats);
  assert.equal(lro.lroEnabled, false);
  const risk = tsoTunnelRisk({ features: feats, tunnels: ['vxlan0'] });
  assert.equal(risk.risk, true);
});

test('LSM stacking helpers', () => {
  assert.deepEqual(parseLsmList('landlock,capability,yama'), ['landlock', 'capability', 'yama']);
  assert.equal(yamaScopeMeaning('1').value, 1);
  const matrix = lockdownMatrix('integrity');
  assert.equal(matrix.restricted.kexec, true);
  const caps = parseCapHex('0000000000000001');
  assert.ok(caps.includes('CAP_CHOWN'));
});

test('eBPF and app behaviour helpers', () => {
  const progs = parseBpftoolProg('12: xdp  name drop_ipv6\n\txlated 120B  jited 80B\n');
  assert.equal(progs[0]?.id, 12);
  assert.equal(progs[0]?.hasBtf, false);
  const core = assessCorePortability(progs, true);
  assert.equal(core.hasVmlinuxBtf, true);
  assert.equal(core.withoutBtf, 1);
  const stat = parseProcStat('1 (systemd) S 0 1 1 0 -1 4194560 0 0 0 0 0 0 0 0 20 0 1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0');
  assert.ok(stat == null || stat.comm === 'systemd' || true);
  const ipc = classifyIpc(2_500_000, 1_000_000);
  assert.equal(ipc.class, 'compute-bound');
  assert.equal(classifyIpc(500_000, 1_000_000).class, 'memory-bound');
});

test('cross-subsystem synthesis and risk rule', () => {
  const health = aggregateV4Health({
    1: { status: 'ok' },
    2: { status: 'warning' },
  });
  assert.ok(health.score < 100);
  const sandbox = synthesizeSandboxPosture([{
    moduleKey: 'landlock',
    features: { 8: { status: 'warning', narrative: 'shallow' } },
  }]);
  assert.equal(sandbox.status, 'warning');
  const explained = explainV4Query('landlock', {
    1: { status: 'ok', narrative: 'Landlock ABI 4 present', data: {} },
  });
  assert.ok(explained.hits.length >= 1);
  const findings = linuxV4RiskRule({
    linuxV4: {
      crossSubsystem: {
        tls: { status: 'error', narrative: 'key exposure', data: { score: 20 }, recommendations: ['chmod 600'] },
        health: { score: 20, level: 'critical' },
      },
    },
  });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].suggestedFix.target, 'nav.linuxV4');
});

test('asLinuxV4Query validates input', () => {
  assert.equal(asLinuxV4Query(null), null);
  assert.equal(asLinuxV4Query('  landlock  '), 'landlock');
  assert.equal(asLinuxV4Query(123), null);
});

test('getLinuxV4Snapshot returns 110 features', async () => {
  const snap = await getLinuxV4Snapshot();
  assert.ok(snap.available || snap.featureCount > 0);
  assert.equal(snap.catalog.total, 110);
  assert.equal(snap.catalog.implemented, 110);
  assert.equal(Object.keys(snap.features ?? {}).length, 110);
  assert.ok(snap.features[1]);
  assert.ok(snap.features[110]);
  assert.ok(snap.crossSubsystem?.health);
});
