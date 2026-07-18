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

test('headless API survives a socket error from a client that vanished mid-request', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-headless-reset-'));
  const socketPath = path.join(dir, 'pmm.sock');
  const optimizer = { getSnapshot: async () => ({ rules: [] }), startWatcher: async () => ({ success: true }), stopWatcher: () => ({ success: true }), applyLiveRule: async () => ({ success: true }) };
  const api = new HeadlessApiService({
    socketPath,
    stats: async () => ({ cpu: 1 }),
    psi: async () => ({ level: 'ok' }),
    optimizer,
  });
  try {
    try {
      await api.start();
    } catch (error) {
      if (error?.code === 'EPERM') return; // sandbox without AF_UNIX listeners
      throw error;
    }

    // Grab the daemon's side of the connection so the kernel-reported failure
    // (ECONNRESET/EPIPE when a script is Ctrl-C'd mid-request) can be raised
    // deterministically instead of racing real close timing.
    const serverSocket = new Promise(resolve => api.server.once('connection', resolve));
    const abrupt = net.createConnection(socketPath);
    abrupt.once('error', () => {});
    await new Promise((resolve, reject) => {
      abrupt.once('connect', resolve);
      abrupt.once('error', reject);
      setTimeout(() => reject(new Error('connect timeout')), 2000).unref();
    });
    const daemonSide = await serverSocket;
    abrupt.destroy();

    // Without an 'error' listener this emit throws ERR_UNHANDLED_ERROR — the
    // event that, raised by libuv in production, would crash the daemon.
    const reset = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
    daemonSide.emit('error', reset);

    // The daemon must still be alive and serving.
    const reply = await new Promise((resolve, reject) => {
      const client = net.createConnection(socketPath);
      client.setEncoding('utf8'); client.once('error', reject);
      client.once('data', text => { client.end(); resolve(JSON.parse(text)); });
      client.once('connect', () => client.write('{"id":"two","method":"GET","path":"/status"}\n'));
    });
    assert.deepEqual(reply, { id: 'two', ok: true, result: { cpu: 1 } });
  } finally { await api.stop(); await fs.rm(dir, { recursive: true, force: true }); }
});
