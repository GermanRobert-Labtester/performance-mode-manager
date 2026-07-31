// Local-only newline-delimited JSON API for SSH, status bars and scripts.
// GET routes are unauthenticated (same-uid socket, mode 0600). POST mutators
// require a shared secret written to a sibling 0600 token file at start.
import net from 'net';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import monitor from './monitoring/monitor-service.js';
import psiService from './monitoring/psi-service.js';
import { appOptimization } from './app-optimization/app-optimization-service.js';
import type { AppOptimizationService } from './app-optimization/app-optimization-service.js';
import { unlinkBestEffort } from './fs-best-effort.js';
import { dispatchHeadlessRequest, type HeadlessRequest } from './headless-routes.js';
import { attachHeadlessClient, type HeadlessReply } from './headless-client-attach.js';

export type { HeadlessRequest } from './headless-routes.js';
export type { HeadlessReply } from './headless-client-attach.js';

export const DEFAULT_SOCKET = path.join(os.homedir(), '.config', 'performance-mode-manager', 'pmm.sock');

function tokensEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface HeadlessApiServiceOptions {
  readonly socketPath?: string;
  readonly stats?: () => unknown | Promise<unknown>;
  readonly psi?: () => unknown | Promise<unknown>;
  readonly optimizer?: Pick<AppOptimizationService, 'getSnapshot' | 'startWatcher' | 'stopWatcher' | 'applyLiveRule'>;
  /**
   * Shared secret required on POST mutators. When omitted, a random token is
   * generated at start() and written to `<socketPath>.token` (mode 0600).
   * Tests may pass an explicit value. Env `PMM_HEADLESS_TOKEN` is also accepted.
   */
  readonly mutationToken?: string | null;
}

export class HeadlessApiService {
  socketPath: string;
  tokenPath: string;
  stats: () => unknown | Promise<unknown>;
  psi: () => unknown | Promise<unknown>;
  optimizer: Pick<AppOptimizationService, 'getSnapshot' | 'startWatcher' | 'stopWatcher' | 'applyLiveRule'>;
  server: net.Server | null;
  /** Required for POST /actions/apply. Null until start() materializes it. */
  mutationToken: string | null;

  constructor({
    socketPath = DEFAULT_SOCKET,
    stats = () => monitor.getSystemStats(),
    psi = () => psiService.getPsiSnapshot({ recordHistory: false }),
    optimizer = appOptimization,
    mutationToken = null,
  }: HeadlessApiServiceOptions = {}) {
    this.socketPath = socketPath;
    this.tokenPath = `${socketPath}.token`;
    this.stats = stats;
    this.psi = psi;
    this.optimizer = optimizer;
    this.server = null;
    const fromEnv = typeof process.env.PMM_HEADLESS_TOKEN === 'string' && process.env.PMM_HEADLESS_TOKEN.trim()
      ? process.env.PMM_HEADLESS_TOKEN.trim()
      : null;
    this.mutationToken = typeof mutationToken === 'string' && mutationToken.trim()
      ? mutationToken.trim()
      : fromEnv;
  }

  private extractMutationToken(request: HeadlessRequest | null | undefined): string | null {
    if (typeof request?.token === 'string' && request.token.trim()) return request.token.trim();
    if (typeof request?.body?.token === 'string' && request.body.token.trim()) return request.body.token.trim();
    return null;
  }

  /** Fail closed: mutators require a non-empty shared secret that matches. */
  assertMutationAuthorized(request: HeadlessRequest | null | undefined): void {
    const expected = this.mutationToken;
    if (!expected) {
      throw new Error('Headless mutators are disabled (no mutation token configured)');
    }
    const provided = this.extractMutationToken(request);
    if (!provided || !tokensEqual(provided, expected)) {
      throw new Error('Headless mutator token required');
    }
  }

  async handle(request: HeadlessRequest | null | undefined): Promise<unknown> {
    return dispatchHeadlessRequest(request, {
      stats: this.stats,
      psi: this.psi,
      optimizer: this.optimizer,
      assertMutationAuthorized: (req) => this.assertMutationAuthorized(req),
    });
  }

  async ensureMutationToken(): Promise<string> {
    if (this.mutationToken) return this.mutationToken;
    this.mutationToken = crypto.randomBytes(32).toString('hex');
    return this.mutationToken;
  }

  async writeTokenFile(token: string): Promise<void> {
    await fs.mkdir(path.dirname(this.tokenPath), { recursive: true, mode: 0o700 });
    await fs.writeFile(this.tokenPath, `${token}\n`, { mode: 0o600 });
    await fs.chmod(this.tokenPath, 0o600);
  }

  async start(): Promise<Record<string, unknown>> {
    if (this.server) {
      return {
        success: true,
        socketPath: this.socketPath,
        tokenPath: this.tokenPath,
        alreadyRunning: true,
      };
    }
    await fs.mkdir(path.dirname(this.socketPath), { recursive: true, mode: 0o700 });
    await unlinkBestEffort(this.socketPath);
    const token = await this.ensureMutationToken();
    await this.writeTokenFile(token);
    this.server = net.createServer(socket => {
      attachHeadlessClient(socket, req => this.handle(req));
    });
    const server = this.server;
    // chmod before accepting connections when possible: create socket with
    // restrictive umask, then listen. Fallback chmod after listen for portability.
    const prevUmask = process.umask(0o177);
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(this.socketPath, () => resolve());
      });
    } finally {
      process.umask(prevUmask);
    }
    await fs.chmod(this.socketPath, 0o600);
    return { success: true, socketPath: this.socketPath, tokenPath: this.tokenPath };
  }

  async stop(): Promise<{ success: true }> {
    const server = this.server;
    if (!server) return { success: true };
    await new Promise<void>(resolve => { server.close(() => resolve()); });
    this.server = null;
    await unlinkBestEffort(this.socketPath);
    await unlinkBestEffort(this.tokenPath);
    return { success: true };
  }
}
