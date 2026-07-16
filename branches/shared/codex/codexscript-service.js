// Small declarative optimisation-script format. It intentionally accepts JSON
// (a valid, portable .codexscript representation) rather than shell syntax.
const ACTIONS = new Set(['set_process_affinity', 'set_oom_adj', 'start_launch_watcher']);

export function parseCodexScript(text) {
  let script;
  try { script = typeof text === 'string' ? JSON.parse(text) : text; } catch { return { ok: false, error: 'Invalid .codexscript JSON' }; }
  if (!script || typeof script !== 'object' || typeof script.name !== 'string' || script.name.length > 96 || !Array.isArray(script.steps) || script.steps.length > 32) return { ok: false, error: 'Invalid script structure' };
  for (const step of script.steps) {
    if (!step || typeof step !== 'object' || !ACTIONS.has(step.action)) return { ok: false, error: 'Script contains a non-allowlisted action' };
  }
  return { ok: true, script: { name: script.name, steps: script.steps, restoreOnExit: script.restoreOnExit === true } };
}

export class CodexScriptService {
  constructor({ optimizer } = {}) { this.optimizer = optimizer; }
  async execute(text) {
    const parsed = parseCodexScript(text); if (!parsed.ok) return { success: false, error: parsed.error };
    const completed = [];
    for (const step of parsed.script.steps) {
      let result;
      if (step.action === 'start_launch_watcher') result = step.enabled === false ? this.optimizer.stopWatcher() : await this.optimizer.startWatcher();
      else if (step.action === 'set_process_affinity' || step.action === 'set_oom_adj') {
        result = await this.optimizer.applyLiveRule(step.ruleId, Number(step.pid));
      }
      if (!result?.success) return { success: false, error: result?.error ?? `Failed: ${step.action}`, completed };
      completed.push({ action: step.action, result });
    }
    return { success: true, name: parsed.script.name, completed };
  }
}
