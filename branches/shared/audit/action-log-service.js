// Persistent action log — ground truth for verification, undo, and audit.

import crypto from 'crypto';
import CODEX_DB from '../storage/json-db.js';

const TABLE = 'action_log';
const MAX_ENTRIES = 2000;

export function makeActionLogId() {
  return `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

export class ActionLogService {
  constructor({ db = CODEX_DB } = {}) {
    this.db = db;
  }

  async init() {
    await this.db.init();
  }

  async append(entry) {
    await this.init();
    const row = {
      id: entry.id ?? makeActionLogId(),
      timestamp: entry.timestamp ?? Date.now(),
      actionType: entry.actionType,
      target: entry.target ?? null,
      oldValue: entry.oldValue ?? null,
      newValue: entry.newValue ?? null,
      userConfirmed: entry.userConfirmed !== false,
      autoApplied: Boolean(entry.autoApplied),
      outcome: entry.outcome ?? 'unknown',
      preSnapshot: entry.preSnapshot ?? null,
      postSnapshot: entry.postSnapshot ?? null,
      verification: entry.verification ?? null,
      verificationBadge: entry.verificationBadge ?? 'unverified',
      rollbackApplied: Boolean(entry.rollbackApplied),
      metadata: entry.metadata ?? {},
    };
    const rows = await this.db.readTable(TABLE);
    rows.push(row);
    await this.db.writeTable(TABLE, rows.slice(-MAX_ENTRIES));
    return row;
  }

  async list({ limit = 100, since } = {}) {
    await this.init();
    const rows = await this.db.query(
      TABLE,
      r => (since == null || r.timestamp >= since),
      { sort: (a, b) => b.timestamp - a.timestamp, limit }
    );
    return rows;
  }

  async get(id) {
    const rows = await this.list({ limit: MAX_ENTRIES });
    return rows.find(r => r.id === id) ?? null;
  }

  async update(id, patch) {
    await this.init();
    await this.db.update(TABLE, r => r.id === id, patch);
    return this.get(id);
  }

  /** Walk undo stack from newest reversible entry. */
  async undoableEntries({ limit = 50 } = {}) {
    const rows = await this.list({ limit });
    return rows.filter(r =>
      r.outcome === 'success' && !r.rollbackApplied && r.preSnapshot != null
    );
  }
}

export default new ActionLogService();