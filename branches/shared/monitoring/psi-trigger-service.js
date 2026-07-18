// PSI threshold monitor — samples avg10 and fires triggers with cooldown.
import { warn as logWarn } from '../log.js';
import { evaluateTrigger } from './psi-intelligence.js';
import psiService from './psi-service.js';

const SAMPLE_INTERVAL_MS = 1000;

export class PsiTriggerService {
  constructor() {
    this.timer = null;
    this.running = false;
    this.lastFired = new Map();
    this.listeners = new Set();
    this.tickInFlight = false;
  }

  on(event, handler) {
    if (event === 'trigger') this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  emitTrigger(payload) {
    for (const handler of this.listeners) {
      try {
        handler(payload);
      } catch (error) {
        logWarn('PSI trigger listener failed:', error?.message || error);
      }
    }
  }

  async tick() {
    // Ticks run every second; under the very stall conditions PSI monitors, a
    // tick can outlast the interval. Skip instead of piling up concurrent runs.
    if (this.tickInFlight) return;
    this.tickInFlight = true;
    try {
      const system = await psiService.readSystemPressure();
      const triggers = psiService.loadTriggers();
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
      logWarn('PSI trigger tick failed:', error?.message || error);
    } finally {
      this.tickInFlight = false;
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.timer = setInterval(() => { this.tick(); }, SAMPLE_INTERVAL_MS);
    this.timer.unref?.();
    this.tick();
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    // History is buffered in memory between periodic flushes — persist what
    // we have on shutdown (best-effort; the app may be quitting).
    psiService.flushHistory().catch(error => {
      logWarn('PSI history flush on stop failed:', error?.message || error);
    });
  }
}

export default new PsiTriggerService();