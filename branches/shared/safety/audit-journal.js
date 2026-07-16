// Immutable append-only audit journal with hash chaining.

import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';

const JOURNAL_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager', 'audit-journal');
const JOURNAL_FILE = path.join(JOURNAL_DIR, 'journal.jsonl');

function hashEntry(prevHash, entry) {
  const payload = JSON.stringify({ prevHash, entry });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export class AuditJournal {
  constructor({ file = JOURNAL_FILE } = {}) {
    this.file = file;
    this._lastHash = null;
    this._initialized = false;
  }

  async init() {
    if (this._initialized) return;
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    try {
      const raw = await fs.readFile(this.file, 'utf8');
      const lines = raw.split('\n').filter(Boolean);
      if (lines.length) {
        const last = JSON.parse(lines[lines.length - 1]);
        this._lastHash = last.hash ?? null;
      }
    } catch {
      this._lastHash = null;
    }
    this._initialized = true;
  }

  async append(event) {
    await this.init();
    const entry = {
      id: `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: Date.now(),
      ...event,
    };
    const prevHash = this._lastHash ?? 'genesis';
    const hash = hashEntry(prevHash, entry);
    const row = { prevHash, hash, entry };
    await fs.appendFile(this.file, `${JSON.stringify(row)}\n`, { flag: 'a' });
    this._lastHash = hash;
    return { ...entry, hash, prevHash };
  }

  async list({ limit = 100, since } = {}) {
    await this.init();
    try {
      const raw = await fs.readFile(this.file, 'utf8');
      let rows = raw.split('\n').filter(Boolean).map(line => JSON.parse(line));
      if (since != null) rows = rows.filter(r => r.entry?.timestamp >= since);
      return rows.slice(-limit).reverse();
    } catch {
      return [];
    }
  }

  async verifyChain({ limit = 500 } = {}) {
    await this.init();
    try {
      const raw = await fs.readFile(this.file, 'utf8');
      const rows = raw.split('\n').filter(Boolean).map(line => JSON.parse(line)).slice(-limit);
      let prev = 'genesis';
      for (const row of rows) {
        if (row.prevHash !== prev) {
          return { valid: false, brokenAt: row.entry?.id ?? null, reason: 'prevHash mismatch' };
        }
        const expected = hashEntry(row.prevHash, row.entry);
        if (expected !== row.hash) {
          return { valid: false, brokenAt: row.entry?.id ?? null, reason: 'hash mismatch' };
        }
        prev = row.hash;
      }
      return { valid: true, entries: rows.length };
    } catch (error) {
      return { valid: false, reason: error?.message ?? String(error) };
    }
  }
}

export default new AuditJournal();