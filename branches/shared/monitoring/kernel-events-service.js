import { execFileAsync } from '../exec.js';
import { parseJournalLine, parseDmesgLine } from './kernel-log-parser.js';

const MAX_BUFFERED_EVENTS = 2000;
const INITIAL_BACKFILL_MS = 60_000;

function classifyExecError(error) {
  if (error?.code === 'ENOENT') return 'no-systemd';
  if (error?.code === 'EACCES' || /permission denied|not permitted|access denied/i.test(error?.message ?? '')) {
    return 'permission-denied';
  }
  return 'unknown';
}

export class KernelEventsService {
  constructor() {
    this.events = [];
    this.lastSeenTimestamp = 0;
    this.availability = { available: true, source: null, reason: null };
    this.hasProbedJournalctl = true;
  }

  getAvailability() {
    return { ...this.availability };
  }

  getRecentEvents({ windowMs } = {}) {
    if (!Number.isFinite(windowMs)) return [...this.events];
    const cutoff = Date.now() - windowMs;
    return this.events.filter(event => event.timestamp >= cutoff);
  }

  pushEvents(newEvents) {
    if (!Array.isArray(newEvents) || newEvents.length === 0) return;
    this.events = [...this.events, ...newEvents].sort((a, b) => a.timestamp - b.timestamp);
    if (this.events.length > MAX_BUFFERED_EVENTS) {
      this.events = this.events.slice(this.events.length - MAX_BUFFERED_EVENTS);
    }
    this.lastSeenTimestamp = this.events[this.events.length - 1].timestamp;
  }

  async refresh() {
    if (this.hasProbedJournalctl) {
      const journalResult = await this.fetchFromJournalctl();
      if (journalResult.ok) {
        this.availability = { available: true, source: 'journalctl', reason: null };
        this.pushEvents(journalResult.events);
        return;
      }
      this.hasProbedJournalctl = false;
    }

    const dmesgResult = await this.fetchFromDmesg();
    if (dmesgResult.ok) {
      this.availability = { available: true, source: 'dmesg', reason: null };
      this.pushEvents(dmesgResult.events);
      return;
    }

    this.availability = { available: false, source: null, reason: dmesgResult.reason ?? 'unknown' };
  }

  async fetchFromJournalctl() {
    try {
      const sinceMs = this.lastSeenTimestamp || (Date.now() - INITIAL_BACKFILL_MS);
      const since = new Date(sinceMs).toISOString();
      const { stdout } = await execFileAsync('journalctl', [
        '-k', '-o', 'json', '--since', since, '--no-pager',
      ], { timeout: 15_000 });
      const events = stdout.split('\n')
        .map(line => parseJournalLine(line))
        .filter(event => event && event.timestamp > this.lastSeenTimestamp);
      return { ok: true, events };
    } catch (error) {
      return { ok: false, reason: classifyExecError(error) };
    }
  }

  async fetchFromDmesg() {
    try {
      const { stdout } = await execFileAsync('dmesg', ['-T', '-x', '--nopager'], { timeout: 15_000 });
      const events = stdout.split('\n')
        .map(line => parseDmesgLine(line))
        .filter(event => event && event.timestamp > this.lastSeenTimestamp);
      return { ok: true, events };
    } catch (error) {
      return { ok: false, reason: classifyExecError(error) };
    }
  }
}

export const kernelEvents = new KernelEventsService();