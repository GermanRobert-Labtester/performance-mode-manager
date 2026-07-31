// Landlock & unprivileged sandboxing — features 1–12.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  cmd, readSys, makeFeature, guidanceFeature, emptyCollector, listProcPids, readProcPid,
} from './helpers.js';
import {
  parseLandlockAbiFromLsm,
  layersForAbi,
  parseIslandToml,
  estimateRulesetEntries,
  scoreSandboxDepth,
  buildXdgIslandProfile,
  buildSystemdLandlockDropin,
  compareLandlockAppArmor,
} from './landlock-pure.js';
export * from './landlock-pure.js';
import {
  detectLandlockAbi,
  browseIslandProfiles,
  sandboxDepthSample,
  rulesetSizeEstimate,
} from './landlock-collectors.js';
export {
  detectLandlockAbi,
  browseIslandProfiles,
  sandboxDepthSample,
  rulesetSizeEstimate,
} from './landlock-collectors.js';

export async function collectLandlockIntelligence() {
  try {
    const [abi, island, depth, ruleset] = await Promise.all([
      detectLandlockAbi(),
      browseIslandProfiles(),
      sandboxDepthSample(),
      rulesetSizeEstimate(),
    ]);

    const cmp = compareLandlockAppArmor();
    const xdg = buildXdgIslandProfile('evince');
    const dropin = buildSystemdLandlockDropin('nginx.service', '/etc/island/nginx.toml');

    const features = {
      ...abi.features,
      ...island.features,
      3: guidanceFeature(
        'info',
        {
          method: 'strace -e openat,connect,bind / fanotify',
          output: 'island TOML path-beneath allowlist',
          note: 'High-complexity live recorder — run under explicit user target only',
        },
        'Landlock policy recorder: trace target binary FS/net accesses then emit minimal island TOML (guidance)',
        ['Run strace -f -e openat,connect,bind -- <binary>', 'Convert unique path prefixes to path_beneath rules'],
      ),
      4: guidanceFeature(
        'info',
        {
          probes: ['landlock_restrict_self', 'security_file_open'],
          tool: 'bpftrace',
        },
        'Landlock violation detector: bpftrace hooks for denied opens (requires CAP_BPF / debugfs)',
        ['Install bpftrace; attach kprobe:security_file_open with landlock context filters'],
      ),
      5: makeFeature(
        (abi.abi ?? 0) >= 2 ? 'ok' : 'unavailable',
        {
          requiresAbi: 2,
          currentAbi: abi.abi,
          testPlan: ['fork child with NET_BIND/CONNECT rules', 'bind disallowed port', 'expect EACCES'],
        },
        (abi.abi ?? 0) >= 2
          ? 'Network restriction validator ready (Landlock TCP ABI ≥2 / kernel 6.7+ estimated)'
          : 'Landlock TCP net restrictions unavailable on this ABI',
        [],
      ),
      6: guidanceFeature(
        'info',
        dropin,
        `Systemd Landlock drop-in template for ${dropin.service}`,
        ['Review ExecStartPre wrapper; write via systemctl edit after validation'],
      ),
      7: makeFeature('ok', cmp, cmp.recommendation, []),
      ...depth.features,
      ...ruleset.features,
      10: guidanceFeature(
        'info',
        {
          outer: ['/usr', '/etc'],
          inner: ['/usr/bin'],
          compose: 'inner ∩ outer; stacked landlock_restrict_self cannot widen',
        },
        'Nested sandbox builder: stack outer /usr+/etc then inner /usr/bin and verify composition',
        ['Use two sequential landlock_restrict_self calls in a test harness'],
      ),
      11: makeFeature(
        'ok',
        xdg,
        `XDG island profile draft for ${xdg.appName} (writable under XDG data/cache)`,
        ['Export TOML to ~/.config/island/ and wrap desktop Exec= with island apply'],
      ),
      12: guidanceFeature(
        'info',
        {
          contexts: [
            { path: '~/code', profile: 'compiler-sandbox' },
            { path: '~/documents', profile: 'read-only' },
          ],
          mechanism: 'cwd watcher → island profile switch',
        },
        'Context-aware policy engine: activate different island profiles by project cwd (guidance)',
        ['Implement path→profile map in a user session daemon; never weaken an already applied ruleset'],
      ),
    };

    return {
      available: abi.available || island.available || depth.available,
      features,
    };
  } catch {
    return emptyCollector();
  }
}

