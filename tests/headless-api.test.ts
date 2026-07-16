// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import net from 'net';
import os from 'os';
import path from 'path';
import { HeadlessApiService } from '../branches/shared/headless-api-service.js';

test('headless API is local, newline-delimited, and allowlists actions', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-headless-'));
  const socketPath = path.join(dir, 'pmm.sock');
  const optimizer = { getSnapshot: async () => ({ rules: [] }), startWatcher: async () => ({ success: true }), stopWatcher: () => ({ success: true }), applyLiveRule: async () => ({ success: true }) };
  const api = new HeadlessApiService({ socketPath, stats: async () => ({ cpu: 4 }), psi: async () => ({ level: 'ok' }), optimizer });
  try {
    assert.deepEqual(await api.handle({ method: 'GET', path: '/status' }), { cpu: 4 });
    await assert.rejects(api.handle({ method: 'POST', path: '/actions/apply', body: { action: 'shell' } }), /allowlisted/);
    try {
      await api.start();
    } catch (error) {
      // Some restricted CI sandboxes prohibit AF_UNIX listeners. Route and
      // allowlist behaviour remains covered below in all environments.
      if (error?.code === 'EPERM') return;
      throw error;
    }
    assert.equal((await fs.stat(socketPath)).mode & 0o777, 0o600);
    const reply = await new Promise((resolve, reject) => {
      const client = net.createConnection(socketPath);
      client.setEncoding('utf8'); client.once('error', reject);
      client.once('data', text => { client.end(); resolve(JSON.parse(text)); });
      client.once('connect', () => client.write('{"id":"one","method":"GET","path":"/status"}\n'));
    });
    assert.deepEqual(reply, { id: 'one', ok: true, result: { cpu: 4 } });
  } finally { await api.stop(); await fs.rm(dir, { recursive: true, force: true }); }
});
