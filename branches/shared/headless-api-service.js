// Local-only newline-delimited JSON API for SSH, status bars and scripts.
import net from 'net';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import monitor from './monitoring/monitor-service.js';
import psiService from './monitoring/psi-service.js';
import { appOptimization } from './app-optimization/app-optimization-service.js';
import { getLinuxV3Snapshot } from './linux-v3/index.js';
import { getLinuxV4Snapshot } from './linux-v4/index.js';
import { getLinuxV5Snapshot } from './linux-v5/index.js';
import { getLinuxV6Snapshot } from './linux-v6/index.js';
import { getLinuxV7Snapshot } from './linux-v7/index.js';

export const DEFAULT_SOCKET = path.join(os.homedir(), '.config', 'performance-mode-manager', 'pmm.sock');
const reply = (id, result, error = null) => ({ id: id ?? null, ok: !error, ...(error ? { error } : { result }) });

export class HeadlessApiService {
  constructor({ socketPath = DEFAULT_SOCKET, stats = () => monitor.getSystemStats(), psi = () => psiService.getPsiSnapshot({ recordHistory: false }), optimizer = appOptimization } = {}) {
    Object.assign(this, { socketPath, stats, psi, optimizer, server: null });
  }
  async handle(request) {
    const method = request?.method ?? 'GET'; const route = request?.path;
    if (method === 'GET' && route === '/status') return this.stats();
    if (method === 'GET' && route === '/metrics/psi') return this.psi();
    if (method === 'GET' && route === '/app-optimizations') return this.optimizer.getSnapshot();
    if (method === 'GET' && route === '/linux-v3') return getLinuxV3Snapshot();
    if (method === 'GET' && route?.startsWith('/linux-v3/feature/')) {
      const id = Number.parseInt(route.split('/').pop(), 10);
      const snap = await getLinuxV3Snapshot();
      return snap.features?.[id] ?? null;
    }
    if (method === 'GET' && route === '/linux-v4') return getLinuxV4Snapshot();
    if (method === 'GET' && route?.startsWith('/linux-v4/feature/')) {
      const id = Number.parseInt(route.split('/').pop(), 10);
      const snap = await getLinuxV4Snapshot();
      return snap.features?.[id] ?? null;
    }
    if (method === 'GET' && route === '/linux-v5') return getLinuxV5Snapshot();
    if (method === 'GET' && route?.startsWith('/linux-v5/feature/')) {
      const id = Number.parseInt(route.split('/').pop(), 10);
      const snap = await getLinuxV5Snapshot();
      return snap.features?.[id] ?? null;
    }
    if (method === 'GET' && route === '/linux-v6') return getLinuxV6Snapshot();
    if (method === 'GET' && route?.startsWith('/linux-v6/feature/')) {
      const id = Number.parseInt(route.split('/').pop(), 10);
      const snap = await getLinuxV6Snapshot();
      return snap?.features?.[id] ?? { error: 'feature-not-found', id };
    }
    if (method === 'GET' && route === '/linux-v7') return getLinuxV7Snapshot();
    if (method === 'GET' && route?.startsWith('/linux-v7/feature/')) {
      const id = Number.parseInt(route.split('/').pop(), 10);
      const snap = await getLinuxV7Snapshot();
      return snap?.features?.[id] ?? { error: 'feature-not-found', id };
    }
    if (method === 'POST' && route === '/actions/apply') {
      if (request.body?.action === 'app-optimizer-watcher') return request.body.enabled ? this.optimizer.startWatcher() : this.optimizer.stopWatcher();
      if (request.body?.action === 'app-optimizer-apply') return this.optimizer.applyLiveRule(request.body.ruleId, Number(request.body.pid));
      throw new Error('Action is not allowlisted');
    }
    throw new Error('Unknown route');
  }
  async start() {
    if (this.server) return { success: true, socketPath: this.socketPath, alreadyRunning: true };
    await fs.mkdir(path.dirname(this.socketPath), { recursive: true, mode: 0o700 }); await fs.unlink(this.socketPath).catch(() => {});
    const MAX_PENDING = 64 * 1024;
    this.server = net.createServer(socket => {
      socket.setEncoding('utf8');
      // A client that vanishes mid-request (Ctrl-C'd script, crashed status bar)
      // surfaces as ECONNRESET; without a listener that one event would take the
      // whole daemon down.
      socket.on('error', () => socket.destroy());
      let pending = '';
      socket.on('data', data => {
        pending += data;
        if (pending.length > MAX_PENDING) {
          socket.write(`${JSON.stringify(reply(null, null, 'Request too large'))}\n`);
          pending = '';
          socket.destroy();
          return;
        }
        const lines = pending.split('\n');
        pending = lines.pop();
        for (const line of lines.slice(0, 32)) {
          let request;
          try {
            request = JSON.parse(line);
          } catch {
            socket.write(`${JSON.stringify(reply(null, null, 'Invalid JSON'))}\n`);
            continue;
          }
          this.handle(request)
            .then(result => { if (!socket.destroyed) socket.write(`${JSON.stringify(reply(request.id, result))}\n`); })
            .catch(error => { if (!socket.destroyed) socket.write(`${JSON.stringify(reply(request.id, null, error.message))}\n`); });
        }
      });
    });
    // chmod before accepting connections when possible: create socket with
    // restrictive umask, then listen. Fallback chmod after listen for portability.
    const prevUmask = process.umask(0o177);
    try {
      await new Promise((resolve, reject) => {
        this.server.once('error', reject);
        this.server.listen(this.socketPath, resolve);
      });
    } finally {
      process.umask(prevUmask);
    }
    await fs.chmod(this.socketPath, 0o600);
    return { success: true, socketPath: this.socketPath };
  }
  async stop() { if (!this.server) return { success: true }; await new Promise(resolve => this.server.close(resolve)); this.server = null; await fs.unlink(this.socketPath).catch(() => {}); return { success: true }; }
}
