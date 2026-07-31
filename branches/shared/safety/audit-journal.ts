// Immutable append-only audit journal with hash chaining.

import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';

const JOURNAL_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager', 'audit-journal');
const JOURNAL_FILE = path.join(JOURNAL_DIR, 'journal.jsonl');

function hashEntry(prevHash: string, entry: unknown): string {
  const payload = JSON.stringify({ prevHash, entry });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

interface JournalEntry {
  id: string;
  timestamp: number;
  [key: string]: unknown;
}

interface JournalRow {
  prevHash: string;
  hash: string;
  entry: JournalEntry;
}

interface ListOptions {
  limit?: number;
  since?: number;
}

interface VerifyOptions {
  limit?: number;
}

interface VerifyResult {
  valid: boolean;
  brokenAt?: string | null;
  reason?: string;
  entries?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseJournalRow(value: unknown): JournalRow | null {
  if (!isRecord(value)) return null;
  if (typeof value.prevHash !== 'string' || typeof value.hash !== 'string') return null;
  if (!isRecord(value.entry)) return null;
  if (typeof value.entry.id !== 'string' || typeof value.entry.timestamp !== 'number') return null;
  return {
    prevHash: value.prevHash,
    hash: value.hash,
    entry: {
      ...value.entry,
      id: value.entry.id,
      timestamp: value.entry.timestamp,
    },
  };
}

function parseLine(line: string): JournalRow | null {
  try { return parseJournalRow(JSON.parse(line)); } catch { return null; }
}

export class AuditJournal {
  file: string;
  _lastHash: string | null;
  _initialized: boolean;

  constructor({ file = JOURNAL_FILE } = {}) {
    this.file = file;
    this._lastHash = null;
    this._initialized = false;
  }

  async init(): Promise<void> {
    if (this._initialized) return;
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    try {
      const raw = await fs.readFile(this.file, 'utf8');
      const lines = raw.split('\n').filter(Boolean);
      if (lines.length) {
        const last = parseLine(lines.at(-1) ?? '');
        this._lastHash = last?.hash ?? null;
      }
    } catch {
      this._lastHash = null;
    }
    this._initialized = true;
  }

  async append(event: Record<string, unknown>): Promise<JournalEntry & { hash: string; prevHash: string }> {
    await this.init();
    const entry: JournalEntry = {
      id: `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: Date.now(),
      ...event,
    };
    const prevHash = this._lastHash ?? 'genesis';
    const hash = hashEntry(prevHash, entry);
    const row: JournalRow = { prevHash, hash, entry };
    await fs.appendFile(this.file, `${JSON.stringify(row)}\n`, { flag: 'a' });
    this._lastHash = hash;
    return { ...entry, hash, prevHash };
  }

  async list({ limit = 100, since }: ListOptions = {}): Promise<JournalRow[]> {
    await this.init();
    try {
      const raw = await fs.readFile(this.file, 'utf8');
      let rows = raw.split('\n').filter(Boolean)
        .flatMap((line) => {
          const row = parseLine(line);
          return row ? [row] : [];
        });
      if (since != null) rows = rows.filter((r) => r.entry?.timestamp >= since);
      return rows.slice(-limit).reverse();
    } catch {
      return [];
    }
  }

  async verifyChain({ limit = 500 }: VerifyOptions = {}): Promise<VerifyResult> {
    await this.init();
    try {
      const raw = await fs.readFile(this.file, 'utf8');
      const rows = raw
        .split('\n')
        .filter(Boolean)
        .flatMap((line) => {
          const row = parseLine(line);
          return row ? [row] : [];
        })
        .slice(-limit);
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
    } catch (error: unknown) {
      return { valid: false, reason: error instanceof Error ? error.message : String(error) };
    }
  }
}

export default new AuditJournal();
