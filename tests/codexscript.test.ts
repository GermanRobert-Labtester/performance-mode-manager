// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import test from 'node:test';
import assert from 'node:assert/strict';
import { CodexScriptService, parseCodexScript } from '../branches/shared/codex/codexscript-service.js';

test('codexscript rejects arbitrary commands and executes allowlisted rules', async () => {
  assert.equal(parseCodexScript('{"name":"x","steps":[{"action":"shell"}]}').ok, false);
  const optimizer = { startWatcher: async () => ({ success: true }), stopWatcher: () => ({ success: true }), applyLiveRule: async (id, pid) => ({ success: id === 'app-safe' && pid === 42 }) };
  const service = new CodexScriptService({ optimizer });
  const output = await service.execute(JSON.stringify({ name: 'Audio', steps: [{ action: 'start_launch_watcher' }, { action: 'set_process_affinity', ruleId: 'app-safe', pid: 42 }] }));
  assert.equal(output.success, true); assert.equal(output.completed.length, 2);
});
