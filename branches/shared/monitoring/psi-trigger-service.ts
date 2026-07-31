// PSI threshold monitor — samples avg10 and fires triggers with cooldown.
import { warn as logWarn } from '../log.js';
import {
  evaluateTrigger,
  normalizePsiTrigger,
  type PsiTrigger,
  type SystemPsiSummary,
} from './psi-intelligence.js';
import psiService from './psi-service.js';
import { sanitizeErrorMessage } from '../safe-error.js';

const SAMPLE_INTERVAL_MS = 1000;

interface TriggerPayload {
  readonly trigger: PsiTrigger;
  readonly system: SystemPsiSummary;
  readonly snapshot: unknown;
  readonly at: number;
}

type TriggerListener = (payload: TriggerPayload) => void;

export class PsiTriggerService {
  private timer: ReturnType<typeof setInterval> | null;
  private running: boolean;
  private readonly lastFired: Map<string, number>;
  private readonly listeners: Set<TriggerListener>;
  private tickInFlight: boolean;

  constructor() {
    this.timer = null;
    this.running = false;
    this.lastFired = new Map();
    this.listeners = new Set();
    this.tickInFlight = false;
  }

  on(event: string, handler: TriggerListener): () => boolean {
    if (event === 'trigger') this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  emitTrigger(payload: TriggerPayload): void {
    for (const handler of this.listeners) {
      try {
        handler(payload);
      } catch (error) {
        logWarn('PSI trigger listener failed:', sanitizeErrorMessage(error));
      }
    }
  }

  async tick() {
    // Ticks run every second; under the very stall conditions PSI monitors, a
    // tick can outlast the interval. Skip instead of piling up concurrent runs.
    if (this.tickInFlight) return;
    this.tickInFlight = true;
    try {
      const system: SystemPsiSummary = await psiService.readSystemPressure();
      const loadedTriggers: unknown = psiService.loadTriggers();
      const triggers = Array.isArray(loadedTriggers)
        ? loadedTriggers.map(normalizePsiTrigger).filter((trigger): trigger is PsiTrigger => trigger !== null && trigger.enabled)
        : [];
      const now = Date.now();
      for (const trigger of triggers) {
        if (!evaluateTrigger(trigger, system)) continue;
        const key = trigger.id ?? `${trigger.resource}-${trigger.metric}`;
        const last = this.lastFired.get(key) ?? 0;
        const cooldownMs = (trigger.cooldownSec ?? 60) * 1000;
        if (now - last < cooldownMs) continue;
        this.lastFired.set(key, now);
        const snapshot = trigger.action === 'snapshot' || trigger.action === 'oomd_kill'
          ? await psiService.captureProcessSnapshot()
          : null;
        if (snapshot) await psiService.storeSnapshot(snapshot, key);
        this.emitTrigger({ trigger, system, snapshot, at: now });
      }
      await psiService.appendHistorySample(system);
    } catch (error) {
      logWarn('PSI trigger tick failed:', sanitizeErrorMessage(error));
    } finally {
      this.tickInFlight = false;
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    // ERR-01: never leave a floating rejection if tick() throws before its
    // own try/catch (or if a future refactor drops that guard).
    this.timer = setInterval(() => {
      void this.tick().catch((error: unknown) => {
        logWarn('PSI trigger tick rejected:', sanitizeErrorMessage(error));
      });
    }, SAMPLE_INTERVAL_MS);
    this.timer.unref?.();
    void this.tick().catch((error: unknown) => {
      logWarn('PSI trigger initial tick rejected:', sanitizeErrorMessage(error));
    });
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    // History is buffered in memory between periodic flushes — persist what
    // we have on shutdown (best-effort; the app may be quitting).
    psiService.flushHistory().catch(error => {
      logWarn('PSI history flush on stop failed:', sanitizeErrorMessage(error));
    });
  }
}

export default new PsiTriggerService();
