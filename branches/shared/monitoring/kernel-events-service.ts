import { execFileAsync } from '../exec.js';
import { parseJournalLine, parseDmesgLine, type KernelEvent } from './kernel-log-parser.js';

const MAX_BUFFERED_EVENTS = 2000;
const INITIAL_BACKFILL_MS = 60_000;

export type KernelEventUnavailableReason = 'no-systemd' | 'permission-denied' | 'unknown';

function errorProperty(error: unknown, key: string): unknown {
  return typeof error === 'object' && error !== null ? Reflect.get(error, key) : undefined;
}

function classifyExecError(error: unknown): KernelEventUnavailableReason {
  const code = errorProperty(error, 'code');
  const message = errorProperty(error, 'message');
  if (code === 'ENOENT') return 'no-systemd';
  if (code === 'EACCES' || /permission denied|not permitted|access denied/i.test(String(message ?? ''))) {
    return 'permission-denied';
  }
  return 'unknown';
}

export class KernelEventsService {
  private events: KernelEvent[] = [];
  private lastSeenTimestamp = 0;
  private availability: {
    available: boolean;
    source: KernelEvent['source'] | null;
    reason: KernelEventUnavailableReason | null;
  } = { available: true, source: null, reason: null };
  private hasProbedJournalctl = true;

  getAvailability() {
    return { ...this.availability };
  }

  getRecentEvents({ windowMs }: { windowMs?: number } = {}) {
    if (typeof windowMs !== 'number' || !Number.isFinite(windowMs)) return [...this.events];
    const cutoff = Date.now() - windowMs;
    return this.events.filter(event => event.timestamp >= cutoff);
  }

  pushEvents(newEvents: readonly KernelEvent[]) {
    if (!Array.isArray(newEvents) || newEvents.length === 0) return;
    this.events = [...this.events, ...newEvents].sort((a, b) => a.timestamp - b.timestamp);
    if (this.events.length > MAX_BUFFERED_EVENTS) {
      this.events = this.events.slice(this.events.length - MAX_BUFFERED_EVENTS);
    }
    this.lastSeenTimestamp = this.events.at(-1)?.timestamp ?? this.lastSeenTimestamp;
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

    this.availability = {
      available: false,
      source: null,
      reason: 'reason' in dmesgResult ? dmesgResult.reason : 'unknown',
    };
  }

  async fetchFromJournalctl(): Promise<
    { ok: true; events: KernelEvent[] } | { ok: false; reason: KernelEventUnavailableReason }
  > {
    try {
      const sinceMs = this.lastSeenTimestamp || (Date.now() - INITIAL_BACKFILL_MS);
      const since = new Date(sinceMs).toISOString();
      const { stdout } = await execFileAsync('journalctl', [
        '-k', '-o', 'json', '--since', since, '--no-pager',
      ], { timeout: 15_000 });
      const events = stdout.split('\n')
        .map(line => parseJournalLine(line))
        .filter((event): event is KernelEvent => (
          event !== null && event.timestamp > this.lastSeenTimestamp
        ));
      return { ok: true, events };
    } catch (error) {
      return { ok: false, reason: classifyExecError(error) };
    }
  }

  async fetchFromDmesg(): Promise<
    { ok: true; events: KernelEvent[] } | { ok: false; reason: KernelEventUnavailableReason }
  > {
    try {
      const { stdout } = await execFileAsync('dmesg', ['-T', '-x', '--nopager'], { timeout: 15_000 });
      const events = stdout.split('\n')
        .map(line => parseDmesgLine(line))
        .filter((event): event is KernelEvent => (
          event !== null && event.timestamp > this.lastSeenTimestamp
        ));
      return { ok: true, events };
    } catch (error) {
      return { ok: false, reason: classifyExecError(error) };
    }
  }
}

export const kernelEvents = new KernelEventsService();
