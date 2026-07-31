import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { AppOptimizationService, normaliseRule } from '../branches/shared/app-optimization/app-optimization-service.js';

async function temporaryRulesFile() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-app-optimisation-'));
  return { dir, file: path.join(dir, 'rules.json') };
}

test('application optimisation rules reject unsafe process and tmpfs input', () => {
  assert.equal(normaliseRule({ executable: '../evil', allocator: 'none' }), null);
  assert.equal(normaliseRule({ executable: 'steam', affinity: '0;rm -rf /' }), null);
  assert.equal(normaliseRule({ executable: 'steam', tmpfs: { path: '/etc/pmm', sizeMb: 64 } }), null);
  assert.equal(normaliseRule({ executable: 'steam', oomScoreAdj: 1001 }), null);
});

test('application optimisation rules persist a constrained declarative profile', async () => {
  const { dir, file } = await temporaryRulesFile();
  try {
    const service = new AppOptimizationService({ rulesFile: file });
    const saved = await service.saveRule({
      executable: 'steam', allocator: 'none', affinity: '2-7', oomScoreAdj: -250,
      tmpfs: { path: '/tmp/pmm-shaders', sizeMb: 2048, noSwap: true },
    });
    assert.equal(saved.success, true);
    assert.equal(saved.rule.executable, 'steam');
    const snapshot = await service.getSnapshot();
    assert.equal(snapshot.rules.length, 1);
    assert.equal(snapshot.rules[0].tmpfs?.sizeMb, 2048);
    assert.equal(await service.removeRule(saved.rule.id).then(r => r.success), true);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('systemd drop-in contains only derived service settings', async () => {
  const { dir, file } = await temporaryRulesFile();
  try {
    const service = new AppOptimizationService({ rulesFile: file });
    const saved = await service.saveRule({ executable: 'pipewire', allocator: 'none', affinity: '2-3', oomScoreAdj: -500 });
    assert.ok(saved.success);
    const calls: Array<{ command: string; args: readonly string[] }> = [];
    const auth = {
      runPrivileged: async (command: string, args: readonly string[]) => {
        calls.push({ command, args });
        return { success: true };
      },
    };
    const result = await service.installSystemdDropIn(saved.rule.id, 'pipewire.service', auth);
    assert.equal(result.success, true);
    assert.match(result.content, /^\[Service\]/m);
    assert.match(result.content, /CPUAffinity=2-3/);
    assert.match(result.content, /OOMScoreAdjust=-500/);
    assert.deepEqual(calls.map(call => call.command), ['mkdir', 'cp', 'systemctl']);
    assert.equal(calls[1].args.at(-1), '/etc/systemd/system/pipewire.service.d/30-pmm-app-optimizer.conf');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
