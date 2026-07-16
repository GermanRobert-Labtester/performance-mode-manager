// Time-limited profiles — auto-revert after 15, 30, or 60 minutes.

import { PROFILES } from '../tuning/core-profiles.js';
import configSnapshots from '../tuning/config-snapshot-service.js';
import defaultTuning from '../tuning/tuning-service.js';
import auditJournal from './audit-journal.js';

export const TIME_LIMIT_MINUTES = Object.freeze([15, 30, 60]);

export class TimeLimitedProfileService {
  constructor({
    tuning = defaultTuning,
    snapshots = configSnapshots,
    journal = auditJournal,
    now = () => Date.now(),
  } = {}) {
    this.tuning = tuning;
    this.snapshots = snapshots;
    this.journal = journal;
    this.now = now;
    this._timers = new Map();
    this._active = null;
  }

  async applyWithTimeLimit(profileKey, minutes, { tuning = this.tuning } = {}) {
    if (!TIME_LIMIT_MINUTES.includes(minutes)) {
      return { success: false, error: `Invalid duration. Use: ${TIME_LIMIT_MINUTES.join(', ')}` };
    }
    const profile = PROFILES[profileKey];
    if (!profile) return { success: false, error: `Unknown profile: ${profileKey}` };

    this.cancelActive();
    const preSnap = await this.snapshots.captureState(`pre-timed-${profileKey}`);
    const applyResult = await tuning.applyProfile(profile, profileKey);
    if (!applyResult?.success && applyResult?.warnings?.length) {
      // partial success still schedules revert
    } else if (applyResult?.success === false && !applyResult?.warnings?.length) {
      return applyResult;
    }

    const expiresAt = this.now() + minutes * 60_000;
    const timer = setTimeout(() => {
      this._revertTimed(preSnap, profileKey).catch(() => {});
    }, minutes * 60_000);

    this._timers.set(profileKey, timer);
    this._active = { profileKey, minutes, expiresAt, snapshotId: preSnap.id };

    await this.journal.append({
      kind: 'profile.timed_apply',
      profileKey,
      minutes,
      expiresAt,
      snapshotId: preSnap.id,
    });

    return {
      success: true,
      profileKey,
      minutes,
      expiresAt,
      snapshotId: preSnap.id,
      applyResult,
    };
  }

  async _revertTimed(preSnap, profileKey) {
    const result = await this.snapshots.rollbackSnapshot(preSnap.id);
    this._active = null;
    this._timers.delete(profileKey);
    await this.journal.append({
      kind: 'profile.timed_revert',
      profileKey,
      snapshotId: preSnap.id,
      success: result?.success !== false,
    });
    return result;
  }

  cancelActive() {
    for (const [key, timer] of this._timers) {
      clearTimeout(timer);
      this._timers.delete(key);
    }
    this._active = null;
  }

  getActive() {
    return this._active;
  }
}

export default new TimeLimitedProfileService();