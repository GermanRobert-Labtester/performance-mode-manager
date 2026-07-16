// Monitors unexpected side effects after an action.

export class SideEffectWatchdog {
  constructor({ kernel, windowSec = 30, pollMs = 2000 } = {}) {
    this.kernel = kernel;
    this.windowSec = windowSec;
    this.pollMs = pollMs;
    this._timers = new Map();
  }

  async baseline() {
    return {
      dmesgLen: (await this.#readDmesg()).length,
      journalLen: (await this.#readJournal()).length,
      psi: await this.#readPsi(),
      timestamp: Date.now(),
    };
  }

  watch(actionId, { windowSec, onSideEffect, baseline } = {}) {
    const sec = windowSec ?? this.windowSec;
    const start = baseline ?? null;
    const startedAt = Date.now();

    const run = async () => {
      const base = start ?? await this.baseline();
      const deadline = startedAt + sec * 1000;
      const events = [];

      while (Date.now() < deadline) {
        const current = {
          dmesg: await this.#readDmesg(),
          journal: await this.#readJournal(),
          psi: await this.#readPsi(),
        };
        const dmesgNew = current.dmesg.slice(base.dmesgLen ?? 0);
        const journalNew = current.journal.slice(base.journalLen ?? 0);

        for (const line of dmesgNew) {
          if (/error|fail|oops|panic|oom|out of memory|segfault|bug:/i.test(line)) {
            events.push({ source: 'dmesg', line, actionId, at: Date.now() });
          }
        }
        for (const line of journalNew) {
          if (/error|failed|segfault/i.test(line)) {
            events.push({ source: 'journal', line, actionId, at: Date.now() });
          }
        }
        if (base.psi && current.psi) {
          for (const res of ['cpu', 'memory', 'io']) {
            const before = base.psi[res];
            const after = current.psi[res];
            if (before != null && after != null && after - before > 15) {
              events.push({ source: 'psi', resource: res, before, after, actionId, at: Date.now() });
            }
          }
        }

        if (events.length && onSideEffect) {
          onSideEffect({
            actionId,
            message: 'Possible side effect detected',
            events: [...events],
            timeline: events.map(e => ({ at: e.at, detail: e.line ?? `${e.resource} ${e.before}→${e.after}` })),
          });
          return events;
        }
        await new Promise(r => setTimeout(r, this.pollMs));
      }
      return [];
    };

    const promise = run();
    this._timers.set(actionId, promise);
    return promise;
  }

  cancel(actionId) {
    this._timers.delete(actionId);
  }

  async #readDmesg() {
    if (Array.isArray(this.kernel.dmesg)) return [...this.kernel.dmesg];
    try {
      const { stdout } = await this.kernel.runCommand('dmesg', ['--ctime', '--level=err,warn']);
      return stdout.split('\n').filter(Boolean);
    } catch {
      return [];
    }
  }

  async #readJournal() {
    if (Array.isArray(this.kernel.journal)) return [...this.kernel.journal];
    try {
      const { stdout } = await this.kernel.runCommand('journalctl', ['-p', 'err', '-n', '50', '--no-pager']);
      return stdout.split('\n').filter(Boolean);
    } catch {
      return [];
    }
  }

  async #readPsi() {
    const out = {};
    for (const res of ['cpu', 'memory', 'io']) {
      try {
        const raw = await this.kernel.readFile(`/proc/pressure/${res}`);
        const m = /some avg10=([\d.]+)/.exec(raw);
        out[res] = m ? Number(m[1]) : null;
      } catch {
        out[res] = null;
      }
    }
    return out;
  }
}

export default SideEffectWatchdog;