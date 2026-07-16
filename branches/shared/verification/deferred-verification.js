// Post-reboot deferred verification queue.

import CODEX_DB from '../storage/json-db.js';
import { runVerification } from './verification-runner.js';

const TABLE = 'pending_verifications';

export class DeferredVerificationService {
  constructor({ db = CODEX_DB, kernel, stabiliseSec = 60 } = {}) {
    this.db = db;
    this.kernel = kernel;
    this.stabiliseSec = stabiliseSec;
  }

  async init() {
    await this.db.init();
  }

  async enqueue({ actionId, actionType, spec, preSnapshot, params }) {
    await this.init();
    return this.db.insert(TABLE, {
      id: `${Date.now()}-${actionId}`,
      actionId,
      actionType,
      spec,
      preSnapshot,
      params,
      createdAt: Date.now(),
      status: 'pending',
    });
  }

  async listPending() {
    await this.init();
    return this.db.query(TABLE, r => r.status === 'pending', { sort: (a, b) => a.createdAt - b.createdAt });
  }

  async processPending({ notify } = {}) {
    await this.init();
    if (this.stabiliseSec > 0) await new Promise(r => setTimeout(r, this.stabiliseSec * 1000));
    const pending = await this.listPending();
    const results = [];
    for (const row of pending) {
      const verification = await runVerification(row.spec, {
        kernel: this.kernel,
        params: row.params,
        preSnapshot: row.preSnapshot,
      });
      const status = verification.passed ? 'passed' : 'failed';
      await this.db.update(TABLE, r => r.id === row.id, { status, verification, completedAt: Date.now() });
      const payload = { actionId: row.actionId, status, verification, regression: !verification.passed };
      results.push(payload);
      if (notify) notify(payload);
    }
    return results;
  }
}

export default DeferredVerificationService;