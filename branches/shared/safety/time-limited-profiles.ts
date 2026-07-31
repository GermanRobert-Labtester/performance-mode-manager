// Time-limited profiles — auto-revert after 15, 30, or 60 minutes.
// M-01: state is journaled to disk so restarts resume or expire-revert.

import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { PROFILES } from '../tuning/core-profiles.js';
import configSnapshots from '../tuning/config-snapshot-service.js';
import defaultTuning from '../tuning/tuning-service.js';
import auditJournal from './audit-journal.js';
import { warn as logWarn } from '../log.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import { isJsonObject, safeJsonParseObject } from '../safe-json.js';
import { unlinkBestEffort } from '../fs-best-effort.js';
import type { PerformanceProfile } from '../tuning/core-profiles.js';
import type { ConfigSnapshot } from '../tuning/config-snapshot-service.js';
import type { ProfileApplyResult } from '../tuning/tuning-service.js';
import type { AuditJournal } from './audit-journal.js';

export const TIME_LIMIT_MINUTES = Object.freeze([15, 30, 60] as const);
export type TimeLimitMinutes = (typeof TIME_LIMIT_MINUTES)[number];

const STATE_DIR = path.join(os.homedir(), '.config', 'performance-mode-manager');
const STATE_FILE = path.join(STATE_DIR, 'timed-profile.json');

interface TimedProfileTuning {
  applyProfile(profile: PerformanceProfile, profileKey: string): Promise<ProfileApplyResult>;
}

interface TimedProfileSnapshots {
  captureState(label: string): Promise<ConfigSnapshot>;
  rollbackSnapshot(id: string): Promise<{ readonly success?: boolean; readonly [key: string]: unknown }>;
}

export interface ActiveTimedProfile {
  readonly profileKey: string;
  readonly minutes: TimeLimitMinutes;
  readonly expiresAt: number;
  readonly snapshotId: string;
}

function isActiveTimedProfile(value: unknown): value is ActiveTimedProfile {
  if (!isJsonObject(value)) return false;
  const hasIds = typeof value.profileKey === 'string' && value.profileKey.length > 0
    && typeof value.snapshotId === 'string' && value.snapshotId.length > 0;
  const hasExpiry = typeof value.expiresAt === 'number' && Number.isFinite(value.expiresAt);
  const minutes = value.minutes;
  const validMinutes = minutes === 15 || minutes === 30 || minutes === 60;
  return hasIds && hasExpiry && validMinutes;
}

export class TimeLimitedProfileService {
  readonly tuning: TimedProfileTuning;
  readonly snapshots: TimedProfileSnapshots;
  readonly journal: AuditJournal;
  readonly now: () => number;
  readonly stateFile: string;
  readonly _timers: Map<string, ReturnType<typeof setTimeout>>;
  _active: ActiveTimedProfile | null;

  constructor({
    tuning = defaultTuning,
    snapshots = configSnapshots,
    journal = auditJournal,
    now = () => Date.now(),
    stateFile = STATE_FILE,
  }: {
    readonly tuning?: TimedProfileTuning;
    readonly snapshots?: TimedProfileSnapshots;
    readonly journal?: AuditJournal;
    readonly now?: () => number;
    readonly stateFile?: string;
  } = {}) {
    this.tuning = tuning;
    this.snapshots = snapshots;
    this.journal = journal;
    this.now = now;
    this.stateFile = stateFile;
    this._timers = new Map();
    this._active = null;
  }

  async applyWithTimeLimit(
    profileKey: string,
    minutes: number,
    { tuning = this.tuning }: { readonly tuning?: TimedProfileTuning } = {},
  ) {
    if (!TIME_LIMIT_MINUTES.some(value => value === minutes)) {
      return { success: false as const, error: `Invalid duration. Use: ${TIME_LIMIT_MINUTES.join(', ')}` };
    }
    const profile = PROFILES[profileKey];
    if (!profile) return { success: false as const, error: `Unknown profile: ${profileKey}` };

    // Supersede any prior timed profile (timer + disk).
    this.cancelActive({ clearPersist: true });
    const preSnap = await this.snapshots.captureState(`pre-timed-${profileKey}`);
    const applyResult = await tuning.applyProfile(profile, profileKey);
    // Fail closed: only schedule timed revert when apply explicitly succeeded.
    if (applyResult?.success !== true) {
      return {
        success: false as const,
        error: applyResult?.error ?? 'Profile application failed',
        warnings: applyResult?.warnings,
      };
    }

    const safeMinutes: TimeLimitMinutes = minutes === 15 || minutes === 30 ? minutes : 60;
    const expiresAt = this.now() + safeMinutes * 60_000;
    const active: ActiveTimedProfile = {
      profileKey,
      minutes: safeMinutes,
      expiresAt,
      snapshotId: preSnap.id,
    };
    this._schedule(active);
    await this._persist(active);

    await this.journal.append({
      kind: 'profile.timed_apply',
      profileKey,
      minutes: safeMinutes,
      expiresAt,
      snapshotId: preSnap.id,
    });

    return {
      success: true as const,
      profileKey,
      minutes: safeMinutes,
      expiresAt,
      snapshotId: preSnap.id,
      applyResult,
    };
  }

  /**
   * M-01: on process start, resume an unfinished timed profile or expire-revert it.
   * Never leave the machine in a timed profile forever because the app restarted.
   */
  async startupResume(): Promise<{
    readonly resumed: boolean;
    readonly reverted: boolean;
    readonly active: ActiveTimedProfile | null;
  }> {
    const persisted = await this._loadPersisted();
    if (!persisted) return { resumed: false, reverted: false, active: null };

    const remaining = persisted.expiresAt - this.now();
    if (remaining <= 0) {
      await this._revertTimed(persisted.snapshotId, persisted.profileKey, 'startup-expired');
      return { resumed: false, reverted: true, active: null };
    }

    this._schedule({ ...persisted });
    await this.journal.append({
      kind: 'profile.timed_resume',
      profileKey: persisted.profileKey,
      expiresAt: persisted.expiresAt,
      snapshotId: persisted.snapshotId,
      remainingMs: remaining,
    });
    return { resumed: true, reverted: false, active: this._active };
  }

  async _revertTimed(
    snapshotId: string,
    profileKey: string,
    reason: string = 'timer',
  ) {
    const result = await this.snapshots.rollbackSnapshot(snapshotId);
    this._active = null;
    this._timers.delete(profileKey);
    await this._clearPersisted();
    await this.journal.append({
      kind: 'profile.timed_revert',
      profileKey,
      snapshotId,
      success: result?.success === true,
      reason,
    });
    return result;
  }

  /**
   * Clear in-memory timers. By default leaves the disk journal so a clean
   * shutdown can resume on next startup. Pass `clearPersist: true` when
   * superseding with a new timed apply.
   */
  cancelActive({ clearPersist = false }: { readonly clearPersist?: boolean } = {}): void {
    for (const [key, timer] of this._timers) {
      clearTimeout(timer);
      this._timers.delete(key);
    }
    this._active = null;
    if (clearPersist) {
      void this._clearPersisted();
    }
  }

  getActive(): ActiveTimedProfile | null {
    return this._active;
  }

  _schedule(active: ActiveTimedProfile): void {
    for (const [key, timer] of this._timers) {
      clearTimeout(timer);
      this._timers.delete(key);
    }
    const delay = Math.max(0, active.expiresAt - this.now());
    const timer = setTimeout(() => {
      this._revertTimed(active.snapshotId, active.profileKey, 'timer').catch((error: unknown) => {
        logWarn(`Timed profile auto-revert failed (${active.profileKey}):`, sanitizeErrorMessage(error));
      });
    }, delay);
    this._timers.set(active.profileKey, timer);
    this._active = active;
  }

  async _persist(active: ActiveTimedProfile): Promise<void> {
    try {
      await fs.mkdir(path.dirname(this.stateFile), { recursive: true });
      const temp = `${this.stateFile}.${process.pid}.tmp`;
      await fs.writeFile(temp, `${JSON.stringify(active, null, 2)}\n`);
      await fs.rename(temp, this.stateFile);
    } catch (error: unknown) {
      logWarn('Could not persist timed profile state:', sanitizeErrorMessage(error));
    }
  }

  async _clearPersisted(): Promise<void> {
    await unlinkBestEffort(this.stateFile);
  }

  async _loadPersisted(): Promise<ActiveTimedProfile | null> {
    try {
      const raw = await fs.readFile(this.stateFile, 'utf8');
      const parsed = safeJsonParseObject(raw, null, { label: 'timed-profile' });
      return isActiveTimedProfile(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
}

export default new TimeLimitedProfileService();
