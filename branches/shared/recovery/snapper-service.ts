// Typed Snapper integration for btrfs/LVM snapshot pairs.

import { execFile } from '../exec.js';

export type SnapperSnapshotType = 'pre' | 'post';
export interface SnapperExecResult { readonly stdout: string; readonly stderr?: string }
export type SnapperExec = (
  command: string,
  args?: readonly string[],
  options?: { readonly timeout?: number },
) => Promise<SnapperExecResult>;

export class SnapperService {
  readonly config: string;
  readonly exec: SnapperExec;

  constructor({ config = 'root', exec = execFile }: { readonly config?: string; readonly exec?: SnapperExec } = {}) {
    this.config = config;
    this.exec = exec;
  }

  async isAvailable(): Promise<boolean> {
    try {
      await this.exec('snapper', ['list-configs'], { timeout: 5000 });
      return true;
    } catch {
      return false;
    }
  }

  async createPre(description = 'Codex: pre-optimisation batch') {
    return this.#create('pre', description);
  }

  async createPost(description = 'Codex: post-optimisation batch') {
    return this.#create('post', description);
  }

  async #create(type: SnapperSnapshotType, description: string) {
    const { stdout } = await this.exec('snapper', [
      'create', '--config', this.config, '--type', type, '--description', description,
    ], { timeout: 30000 });
    const id = Number(stdout.trim().split('\n').pop());
    return { id, type, description };
  }

  async undoChange(preId: number, postId: number) {
    await this.exec('snapper', [
      'undochange', '--config', this.config, `${preId}..${postId}`,
    ], { timeout: 120000 });
    return { preId, postId, undone: true };
  }

  async wrapBatch<T extends object>(
    fn: (context: { readonly snapper: { readonly preId: number } | null }) => T | Promise<T>,
    { description = 'Codex batch' }: { readonly description?: string } = {},
  ) {
    const available = await this.isAvailable();
    if (!available) {
      const result = await fn({ snapper: null });
      return { ...result, snapper: null };
    }
    const pre = await this.createPre(`${description} (pre)`);
    try {
      const result = await fn({ snapper: { preId: pre.id } });
      const post = await this.createPost(`${description} (post)`);
      return { ...result, snapper: { preId: pre.id, postId: post.id } };
    } catch (error: unknown) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        snapper: { preId: pre.id, offerUndo: true },
      };
    }
  }
}

export default new SnapperService();
