// Agent session boundary tracker — records typed git + system state at session edges.

import { execFile } from '../exec.js';
import systemSnapshots from '../snapshots/system-snapshot-service.js';
import { diffSnapshots } from '../snapshots/snapshot-diff-service.js';
import CODEX_DB from '../storage/json-db.js';
import type { JsonDb } from '../storage/json-db.js';
import { cloneJsonRecord } from '../safe-json.js';

const TABLE = 'agent_sessions';

export interface AgentSession {
  readonly id: string;
  readonly agent: string;
  readonly label: string;
  readonly startedAt: number;
  readonly endedAt: number | null;
  readonly startCommit: string | null;
  readonly endCommit: string | null;
  readonly startSnapshotId: string;
  readonly endSnapshotId: string | null;
  readonly status: 'active' | 'closed';
}

function normalizeSession(value: unknown): AgentSession | null {
  const row = cloneJsonRecord(value);
  if (!row) return null;
  const missingIdentity =
    typeof row.id !== 'string' ||
    typeof row.agent !== 'string' ||
    typeof row.label !== 'string';
  const missingAnchors =
    typeof row.startedAt !== 'number' ||
    typeof row.startSnapshotId !== 'string';
  if (missingIdentity || missingAnchors) return null;
  // typeof guards above narrow JsonValue; cast after validation for AgentSession fields.
  return {
    id: row.id as string,
    agent: row.agent as string,
    label: row.label as string,
    startedAt: row.startedAt as number,
    endedAt: typeof row.endedAt === 'number' ? row.endedAt : null,
    startCommit: typeof row.startCommit === 'string' ? row.startCommit : null,
    endCommit: typeof row.endCommit === 'string' ? row.endCommit : null,
    startSnapshotId: row.startSnapshotId as string,
    endSnapshotId: typeof row.endSnapshotId === 'string' ? row.endSnapshotId : null,
    status: row.status === 'closed' ? 'closed' : 'active',
  };
}

async function gitHead() {
  try {
    const { stdout } = await execFile('git', ['rev-parse', 'HEAD'], { timeout: 3000 });
    return stdout.trim();
  } catch {
    return null;
  }
}

async function gitDiffStat(fromHash: string | null): Promise<string | null> {
  if (!fromHash) return null;
  try {
    const { stdout } = await execFile('git', ['diff', '--stat', fromHash], { timeout: 8000 });
    return stdout.trim();
  } catch {
    return null;
  }
}

export class AgentSessionTracker {
  readonly db: JsonDb;
  readonly snapshots: typeof systemSnapshots;

  constructor({ db = CODEX_DB, snapshots = systemSnapshots }: {
    readonly db?: JsonDb;
    readonly snapshots?: typeof systemSnapshots;
  } = {}) {
    this.db = db;
    this.snapshots = snapshots;
  }

  async init(): Promise<void> {
    await this.db.init();
  }

  async startSession({ agent = 'unknown', label = 'dev-session' }: {
    readonly agent?: string;
    readonly label?: string;
  } = {}): Promise<AgentSession> {
    await this.init();
    const commitHash = await gitHead();
    const systemSnapshot = await this.snapshots.capture({ label: `agent-start-${label}` });
    const row: AgentSession = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      agent,
      label,
      startedAt: Date.now(),
      endedAt: null,
      startCommit: commitHash,
      endCommit: null,
      startSnapshotId: systemSnapshot.id,
      endSnapshotId: null,
      status: 'active',
    };
    await this.db.insert(TABLE, cloneJsonRecord(row) ?? {});
    return row;
  }

  async endSession(sessionId: string) {
    await this.init();
    const sessions = await this.db.query(TABLE, r => r.id === sessionId);
    const session = normalizeSession(sessions[0]);
    if (!session) return { success: false, error: 'Session not found' };

    const endCommit = await gitHead();
    const endSnapshot = await this.snapshots.capture({ label: `agent-end-${session.label}` });
    const codeDiff = await gitDiffStat(session.startCommit);
    const startSnap = await this.snapshots.get(session.startSnapshotId);
    const systemDiff = startSnap ? diffSnapshots(startSnap, endSnapshot) : null;

    await this.db.update(TABLE, r => r.id === sessionId, {
      endedAt: Date.now(),
      endCommit,
      endSnapshotId: endSnapshot.id,
      status: 'closed',
      codeDiff,
      systemDiffSummary: systemDiff?.summary ?? null,
    });

    return {
      success: true,
      sessionId,
      startCommit: session.startCommit,
      endCommit,
      codeDiff,
      systemDiff,
      durationMs: Date.now() - session.startedAt,
    };
  }

  async listSessions({ limit = 20 }: { readonly limit?: number } = {}): Promise<AgentSession[]> {
    await this.init();
    const rows = await this.db.query(TABLE, () => true, {
      sort: (a, b) => Number(b.startedAt ?? 0) - Number(a.startedAt ?? 0),
      limit,
    });
    return rows.map(normalizeSession).filter((row): row is AgentSession => row !== null);
  }

  async activeSessions(): Promise<AgentSession[]> {
    await this.init();
    const rows = await this.db.query(TABLE, r => r.status === 'active');
    return rows.map(normalizeSession).filter((row): row is AgentSession => row !== null);
  }
}

export default new AgentSessionTracker();
