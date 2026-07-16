// Snapper integration for btrfs/LVM snapshot pairs.

import { execFile } from '../exec.js';

export class SnapperService {
  constructor({ config = 'root', exec = execFile } = {}) {
    this.config = config;
    this.exec = exec;
  }

  async isAvailable() {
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

  async #create(type, description) {
    const { stdout } = await this.exec('snapper', [
      'create', '--config', this.config, '--type', type, '--description', description,
    ], { timeout: 30000 });
    const id = Number(stdout.trim().split('\n').pop());
    return { id, type, description };
  }

  async undoChange(preId, postId) {
    await this.exec('snapper', [
      'undochange', '--config', this.config, `${preId}..${postId}`,
    ], { timeout: 120000 });
    return { preId, postId, undone: true };
  }

  async wrapBatch(fn, { description = 'Codex batch' } = {}) {
    const available = await this.isAvailable();
    if (!available) {
      const result = await fn({ snapper: null });
      return { ...result, snapper: null };
    }
    const pre = await this.createPre(`${description} (pre)`);
    let result;
    try {
      result = await fn({ snapper: { preId: pre.id } });
      const post = await this.createPost(`${description} (post)`);
      return { ...result, snapper: { preId: pre.id, postId: post.id } };
    } catch (error) {
      return { success: false, error: error?.message, snapper: { preId: pre.id, offerUndo: true } };
    }
  }
}

export default new SnapperService();