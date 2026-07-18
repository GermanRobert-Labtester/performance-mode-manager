// Watchdog rollback — UI disconnect, temperature spike, or responsiveness collapse.

import fs from 'fs/promises';
import auditJournal from './audit-journal.js';
import rollbackService from './rollback-service.js';
import crypto from 'crypto';

const DEFAULT_THRESHOLDS = Object.freeze({
  maxTempC: 95,
  maxLoadPerCpu: 8,
  heartbeatTimeoutMs: 45_000,
  pollMs: 5000,
});

export class WatchdogRollbackService {
  constructor({
    rollback = rollbackService,
    journal = auditJournal,
    thresholds = DEFAULT_THRESHOLDS,
    now = () => Date.now(),
  } = {}) {
    this.rollback = rollback;
    this.journal = journal;
    this.thresholds = { ...DEFAULT_THRESHOLDS, ...thresholds };
    this.now = now;
    this._lastHeartbeat = this.now();
    this._timer = null;
    this._running = false;
    this._snapshotId = null;
  }

  heartbeat() {
    this._lastHeartbeat = this.now();
  }

  setRollbackSnapshotId(id) {
    this._snapshotId = id;
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._lastHeartbeat = this.now();
    this._timer = setInterval(() => this._poll().catch(() => {}), this.thresholds.pollMs);
    this._timer.unref?.();
  }

  stop() {
    this._running = false;
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  async _poll() {
    const reasons = [];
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
    await this.journal.append({
      kind: 'watchdog.rollback',
      reasons,
      success: result?.success !== false,
      resultHash: crypto.createHash('sha256').update(JSON.stringify(result ?? {})).digest('hex'),
    });
    this.stop();
    return { reasons, rollback: result };
  }

  async _readMaxTempC() {
    try {
      const base = '/sys/class/thermal';
      const zones = await fs.readdir(base);
      let max = null;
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

  async _readLoadAverage() {
    try {
      const raw = await fs.readFile('/proc/loadavg', 'utf8');
      const load1 = Number(raw.split(/\s+/)[0]);
      return Number.isFinite(load1) ? load1 : null;
    } catch {
      return null;
    }
  }

  async _cpuCount() {
    try {
      const raw = await fs.readFile('/proc/cpuinfo', 'utf8');
      return raw.split('\n').filter(l => /^processor\s*:/.test(l)).length || 1;
    } catch {
      return 1;
    }
  }
}

export default new WatchdogRollbackService();