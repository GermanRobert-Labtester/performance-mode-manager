// Typed agent session boundary tracker — code + config + system state diffs.

import crypto from 'crypto';
import { execFile } from '../exec.js';
import CODEX_DB from '../storage/json-db.js';
import systemSnapshots from '../snapshots/system-snapshot-service.js';
import type { JsonDb } from '../storage/json-db.js';
import { cloneJsonRecord } from '../safe-json.js';

const TABLE = 'agent_sessions';

export class SessionBoundaryTracker {
  readonly db: JsonDb;

  constructor({ db = CODEX_DB }: { readonly db?: JsonDb } = {}) {
    this.db = db;
  }

  async startSession({ agent = 'unknown', note = '' }: { readonly agent?: string; readonly note?: string } = {}) {
    await this.db.init();
    let gitHash = 'unknown';
    try {
      const { stdout } = await execFile('git', ['rev-parse', 'HEAD'], { timeout: 3000 });
      gitHash = stdout.trim();
    } catch { /* not a git repo */ }
    const snapshot = await systemSnapshots.capture({ label: `agent-session-start-${Date.now()}` });
    const row = {
      id: crypto.randomBytes(8).toString('hex'),
      startedAt: Date.now(),
      endedAt: null,
      agent,
      note,
      gitHashStart: gitHash,
      snapshotStartId: snapshot.id,
      snapshotEndId: null,
      gitHashEnd: null,
      diff: null,
    };
    await this.db.insert(TABLE, cloneJsonRecord(row) ?? {});
    return row;
  }

  async endSession(sessionId: string) {
    let gitHash = 'unknown';
    try {
      const { stdout } = await execFile('git', ['rev-parse', 'HEAD'], { timeout: 3000 });
      gitHash = stdout.trim();
    } catch { /* ignore */ }
    const snapshot = await systemSnapshots.capture({ label: `agent-session-end-${Date.now()}` });
    const sessions = await this.db.readTable(TABLE);
    const start = sessions.find(s => s.id === sessionId);
    const diff = start ? {
      gitChanged: start.gitHashStart !== gitHash,
      snapshotStartId: start.snapshotStartId,
      snapshotEndId: snapshot.id,
    } : null;
    await this.db.update(TABLE, r => r.id === sessionId, {
      endedAt: Date.now(),
      gitHashEnd: gitHash,
      snapshotEndId: snapshot.id,
      diff,
    });
    return { sessionId, diff, snapshotEndId: snapshot.id };
  }
}

export default new SessionBoundaryTracker();
