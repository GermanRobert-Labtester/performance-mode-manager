// Agent session boundary tracker — records git + system state at session edges.

import { execFile } from '../exec.js';
import systemSnapshots from '../snapshots/system-snapshot-service.js';
import { diffSnapshots } from '../snapshots/snapshot-diff-service.js';
import CODEX_DB from '../storage/json-db.js';

const TABLE = 'agent_sessions';

async function gitHead() {
  try {
    const { stdout } = await execFile('git', ['rev-parse', 'HEAD'], { timeout: 3000 });
    return stdout.trim();
  } catch {
    return null;
  }
}

async function gitDiffStat(fromHash) {
  if (!fromHash) return null;
  try {
    const { stdout } = await execFile('git', ['diff', '--stat', fromHash], { timeout: 8000 });
    return stdout.trim();
  } catch {
    return null;
  }
}

export class AgentSessionTracker {
  constructor({ db = CODEX_DB, snapshots = systemSnapshots } = {}) {
    this.db = db;
    this.snapshots = snapshots;
  }

  async init() {
    await this.db.init();
  }

  async startSession({ agent = 'unknown', label = 'dev-session' } = {}) {
    await this.init();
    const commitHash = await gitHead();
    const systemSnapshot = await this.snapshots.capture({ label: `agent-start-${label}` });
    const row = {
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
    await this.db.insert(TABLE, row);
    return row;
  }

  async endSession(sessionId) {
    await this.init();
    const sessions = await this.db.query(TABLE, r => r.id === sessionId);
    const session = sessions[0];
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

  async listSessions({ limit = 20 } = {}) {
    await this.init();
    return this.db.query(TABLE, () => true, {
      sort: (a, b) => b.startedAt - a.startedAt,
      limit,
    });
  }

  async activeSessions() {
    await this.init();
    return this.db.query(TABLE, r => r.status === 'active');
  }
}

export default new AgentSessionTracker();
