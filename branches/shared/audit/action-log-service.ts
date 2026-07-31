// Persistent action log — typed ground truth for verification, undo, and audit.

import crypto from 'crypto';
import CODEX_DB from '../storage/json-db.js';
import type { JsonDb } from '../storage/json-db.js';
import { cloneJsonRecord, type JsonRecord, type JsonValue } from '../safe-json.js';

const TABLE = 'action_log';
const MAX_ENTRIES = 2000;

export interface ActionLogEntry {
  readonly id: string;
  readonly timestamp: number;
  readonly actionType: string;
  readonly target: JsonValue;
  readonly oldValue: JsonValue;
  readonly newValue: JsonValue;
  readonly userConfirmed: boolean;
  readonly autoApplied: boolean;
  readonly outcome: string;
  readonly preSnapshot: JsonValue;
  readonly postSnapshot: JsonValue;
  readonly verification: JsonValue;
  readonly verificationBadge: string;
  readonly rollbackApplied: boolean;
  readonly revertedAt: number | null;
  readonly metadata: JsonRecord;
}

export interface ActionLogInput {
  readonly id?: string;
  readonly timestamp?: number;
  readonly actionType: string;
  readonly target?: unknown;
  readonly oldValue?: unknown;
  readonly newValue?: unknown;
  readonly userConfirmed?: boolean;
  readonly autoApplied?: boolean;
  readonly outcome?: string;
  readonly preSnapshot?: unknown;
  readonly postSnapshot?: unknown;
  readonly verification?: unknown;
  readonly verificationBadge?: string;
  readonly rollbackApplied?: boolean;
  readonly revertedAt?: number | null;
  readonly metadata?: unknown;
}

function jsonValue(value: unknown): JsonValue {
  if (value === undefined) return null;
  return cloneJsonRecord({ value })?.value ?? null;
}

function normalizeEntry(value: unknown): ActionLogEntry | null {
  const row = cloneJsonRecord(value);
  if (!row || typeof row.id !== 'string' || typeof row.timestamp !== 'number' || typeof row.actionType !== 'string') {
    return null;
  }
  return {
    id: row.id,
    timestamp: row.timestamp,
    actionType: row.actionType,
    target: jsonValue(row.target),
    oldValue: jsonValue(row.oldValue),
    newValue: jsonValue(row.newValue),
    userConfirmed: row.userConfirmed !== false,
    autoApplied: row.autoApplied === true,
    outcome: typeof row.outcome === 'string' ? row.outcome : 'unknown',
    preSnapshot: jsonValue(row.preSnapshot),
    postSnapshot: jsonValue(row.postSnapshot),
    verification: jsonValue(row.verification),
    verificationBadge: typeof row.verificationBadge === 'string' ? row.verificationBadge : 'unverified',
    rollbackApplied: row.rollbackApplied === true,
    revertedAt: typeof row.revertedAt === 'number' && Number.isFinite(row.revertedAt) ? row.revertedAt : null,
    metadata: cloneJsonRecord(row.metadata) ?? {},
  };
}

function persistedEntry(entry: ActionLogEntry): JsonRecord {
  return cloneJsonRecord(entry) ?? {};
}

export function makeActionLogId() {
  return `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

export class ActionLogService {
  readonly db: JsonDb;

  constructor({ db = CODEX_DB }: { readonly db?: JsonDb } = {}) {
    this.db = db;
  }

  async init(): Promise<void> {
    await this.db.init();
  }

  async append(entry: ActionLogInput): Promise<ActionLogEntry> {
    await this.init();
    const row: ActionLogEntry = {
      id: entry.id ?? makeActionLogId(),
      timestamp: entry.timestamp ?? Date.now(),
      actionType: entry.actionType,
      target: jsonValue(entry.target),
      oldValue: jsonValue(entry.oldValue),
      newValue: jsonValue(entry.newValue),
      userConfirmed: entry.userConfirmed !== false,
      autoApplied: Boolean(entry.autoApplied),
      outcome: entry.outcome ?? 'unknown',
      preSnapshot: jsonValue(entry.preSnapshot),
      postSnapshot: jsonValue(entry.postSnapshot),
      verification: jsonValue(entry.verification),
      verificationBadge: entry.verificationBadge ?? 'unverified',
      rollbackApplied: Boolean(entry.rollbackApplied),
      revertedAt: entry.revertedAt ?? null,
      metadata: cloneJsonRecord(entry.metadata) ?? {},
    };
    const rows = await this.db.readTable(TABLE);
    rows.push(persistedEntry(row));
    await this.db.writeTable(TABLE, rows.slice(-MAX_ENTRIES));
    return row;
  }

  async list({ limit = 100, since }: { readonly limit?: number; readonly since?: number } = {}): Promise<ActionLogEntry[]> {
    await this.init();
    const rows = await this.db.query(
      TABLE,
      r => (since == null || (typeof r.timestamp === 'number' && r.timestamp >= since)),
      { sort: (a, b) => Number(b.timestamp ?? 0) - Number(a.timestamp ?? 0), limit },
    );
    return rows.map(normalizeEntry).filter((row): row is ActionLogEntry => row !== null);
  }

  async get(id: string): Promise<ActionLogEntry | null> {
    const rows = await this.list({ limit: MAX_ENTRIES });
    return rows.find(r => r.id === id) ?? null;
  }

  async update(id: string, patch: Readonly<Partial<ActionLogInput>>): Promise<ActionLogEntry | null> {
    await this.init();
    const normalizedPatch = cloneJsonRecord(patch);
    if (normalizedPatch) await this.db.update(TABLE, r => r.id === id, normalizedPatch);
    return this.get(id);
  }

  /** Walk undo stack from newest reversible entry. */
  async undoableEntries({ limit = 50 }: { readonly limit?: number } = {}): Promise<ActionLogEntry[]> {
    const rows = await this.list({ limit });
    return rows.filter(r =>
      r.outcome === 'success' && !r.rollbackApplied && r.preSnapshot != null
    );
  }
}

export default new ActionLogService();
