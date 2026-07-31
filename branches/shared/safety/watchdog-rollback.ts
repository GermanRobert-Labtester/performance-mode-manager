// Watchdog rollback — UI disconnect, temperature spike, or responsiveness collapse.

import fs from 'fs/promises';
import auditJournal from './audit-journal.js';
import rollbackService from './rollback-service.js';
import crypto from 'crypto';
import { warn as logWarn } from '../log.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import type { RollbackService } from './rollback-service.js';
import type { AuditJournal } from './audit-journal.js';

export interface WatchdogThresholds {
  readonly maxTempC: number;
  readonly maxLoadPerCpu: number;
  readonly heartbeatTimeoutMs: number;
  readonly pollMs: number;
  /** Suppress further rollback attempts after one fires (M-03). */
  readonly cooldownMs: number;
}

const DEFAULT_THRESHOLDS: WatchdogThresholds = Object.freeze({
  maxTempC: 95,
  maxLoadPerCpu: 8,
  heartbeatTimeoutMs: 45_000,
  pollMs: 5000,
  cooldownMs: 5 * 60_000,
});

export type WatchdogReason =
  | { readonly kind: 'ui_disconnect'; readonly elapsedMs: number }
  | { readonly kind: 'temperature_spike'; readonly tempC: number }
  | { readonly kind: 'responsiveness_collapse'; readonly load: number; readonly cpus: number };

export interface WatchdogRollbackDeps {
  readonly rollback?: Pick<RollbackService, 'rollbackOneClick'>;
  readonly journal?: AuditJournal;
  readonly thresholds?: Partial<WatchdogThresholds>;
  readonly now?: () => number;
}

export class WatchdogRollbackService {
  rollback: Pick<RollbackService, 'rollbackOneClick'>;
  journal: AuditJournal;
  thresholds: WatchdogThresholds;
  now: () => number;
  _lastHeartbeat: number;
  _timer: ReturnType<typeof setInterval> | null;
  _running: boolean;
  _snapshotId: string | null;
  /** M-03: prevent stacked polls while a privileged rollback is in flight. */
  _pollInFlight: boolean;
  /** M-03: after a rollback attempt, do not re-fire until this timestamp. */
  _cooldownUntil: number;

  constructor({
    rollback = rollbackService,
    journal = auditJournal,
    thresholds = DEFAULT_THRESHOLDS,
    now = () => Date.now(),
  }: WatchdogRollbackDeps = {}) {
    this.rollback = rollback;
    this.journal = journal;
    this.thresholds = { ...DEFAULT_THRESHOLDS, ...thresholds };
    this.now = now;
    this._lastHeartbeat = this.now();
    this._timer = null;
    this._running = false;
    this._snapshotId = null;
    this._pollInFlight = false;
    this._cooldownUntil = 0;
  }

  heartbeat(): void {
    this._lastHeartbeat = this.now();
  }

  setRollbackSnapshotId(id: string | null | undefined): void {
    this._snapshotId = id ?? null;
  }

  start(): void {
    if (this._running) return;
    this._running = true;
    this._lastHeartbeat = this.now();
    this._timer = setInterval(() => {
      this._poll().catch((error: unknown) => {
        logWarn('Safety watchdog poll failed:', sanitizeErrorMessage(error));
      });
    }, this.thresholds.pollMs);
    this._timer.unref?.();
  }

  stop(): void {
    this._running = false;
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  async _poll(): Promise<{ reasons: WatchdogReason[]; rollback: unknown } | null> {
    // M-03: never stack concurrent polls (rollback can block on askpass).
    if (!this._running || this._pollInFlight) return null;
    if (this.now() < this._cooldownUntil) return null;

    this._pollInFlight = true;
    try {
      const reasons: WatchdogReason[] = [];
      const elapsed = this.now() - this._lastHeartbeat;
      if (elapsed > this.thresholds.heartbeatTimeoutMs) {
        reasons.push({ kind: 'ui_disconnect', elapsedMs: elapsed });
      }

      const temp = await this._readMaxTempC();
      if (temp != null && temp >= this.thresholds.maxTempC) {
        reasons.push({ kind: 'temperature_spike', tempC: temp });
      }

      const load = await this._readLoadAverage();
      const cpus = await this._cpuCount();
      if (load != null && cpus > 0 && load / cpus >= this.thresholds.maxLoadPerCpu) {
        reasons.push({ kind: 'responsiveness_collapse', load, cpus });
      }

      if (reasons.length === 0) return null;

      const result = await this.rollback.rollbackOneClick({ snapshotId: this._snapshotId ?? null });
      // Cooldown after any attempt so a sustained breach cannot spam pkexec.
      this._cooldownUntil = this.now() + this.thresholds.cooldownMs;
      await this.journal.append({
        kind: 'watchdog.rollback',
        reasons,
        success: result?.success === true,
        resultHash: crypto.createHash('sha256').update(JSON.stringify(result ?? {})).digest('hex'),
      });
      // Success: stop. Failure: stay armed but cooled down so a cancelled
      // askpass does not permanently disable the watchdog.
      if (result?.success === true) this.stop();
      return { reasons, rollback: result };
    } finally {
      this._pollInFlight = false;
    }
  }

  async _readMaxTempC(): Promise<number | null> {
    try {
      const base = '/sys/class/thermal';
      const zones = await fs.readdir(base);
      let max: number | null = null;
      for (const zone of zones.filter(z => /^thermal_zone\d+$/.test(z))) {
        try {
          const raw = await fs.readFile(`${base}/${zone}/temp`, 'utf8');
          const milli = Number(raw.trim());
          if (Number.isFinite(milli)) {
            const c = milli / 1000;
            max = max == null ? c : Math.max(max, c);
          }
        } catch {
          // zone unreadable
        }
      }
      return max;
    } catch {
      return null;
    }
  }

  async _readLoadAverage(): Promise<number | null> {
    try {
      const raw = await fs.readFile('/proc/loadavg', 'utf8');
      const load1 = Number(raw.split(/\s+/)[0]);
      return Number.isFinite(load1) ? load1 : null;
    } catch {
      return null;
    }
  }

  async _cpuCount(): Promise<number> {
    try {
      const raw = await fs.readFile('/proc/cpuinfo', 'utf8');
      return raw.split('\n').filter(l => /^processor\s*:/.test(l)).length || 1;
    } catch {
      return 1;
    }
  }
}

export default new WatchdogRollbackService();
