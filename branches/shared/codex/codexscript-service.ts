// Small declarative optimisation-script format. It intentionally accepts JSON
// (a valid, portable .codexscript representation) rather than shell syntax.
const ACTIONS = new Set(['set_process_affinity', 'set_oom_adj', 'start_launch_watcher']);

interface WatcherStep {
  readonly action: 'start_launch_watcher';
  readonly enabled?: boolean;
}

interface LiveRuleStep {
  readonly action: 'set_process_affinity' | 'set_oom_adj';
  readonly ruleId: string;
  readonly pid: number;
}

type CodexScriptStep = WatcherStep | LiveRuleStep;

interface CodexScript {
  readonly name: string;
  readonly steps: CodexScriptStep[];
  readonly restoreOnExit: boolean;
}

type ParseResult = { readonly ok: true; readonly script: CodexScript }
  | { readonly ok: false; readonly error: string };

interface ActionResult {
  readonly success: boolean;
  readonly error?: string;
}

interface Optimizer {
  startWatcher(): Promise<ActionResult>;
  stopWatcher(): ActionResult | Promise<ActionResult>;
  applyLiveRule(ruleId: string, pid: number): Promise<ActionResult>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isLiveRuleAction(action: string): action is LiveRuleStep['action'] {
  return action === 'set_process_affinity' || action === 'set_oom_adj';
}

function isValidLiveRuleFields(value: Record<string, unknown>): boolean {
  const validRuleId = typeof value.ruleId === 'string' && /^[\w.-]{1,96}$/.test(value.ruleId);
  const validPid = typeof value.pid === 'number' && Number.isSafeInteger(value.pid) && value.pid > 1;
  return validRuleId && validPid;
}

function parseWatcherStep(value: Record<string, unknown>): WatcherStep | null {
  if (value.enabled === undefined) return { action: 'start_launch_watcher' };
  if (typeof value.enabled !== 'boolean') return null;
  return { action: 'start_launch_watcher', enabled: value.enabled };
}

function parseLiveRuleStep(value: Record<string, unknown>, action: LiveRuleStep['action']): LiveRuleStep | null {
  if (!isValidLiveRuleFields(value)) return null;
  return { action, ruleId: value.ruleId as string, pid: value.pid as number };
}

function parseStep(value: unknown): CodexScriptStep | null {
  if (!isRecord(value) || typeof value.action !== 'string' || !ACTIONS.has(value.action)) return null;
  if (value.action === 'start_launch_watcher') return parseWatcherStep(value);
  if (isLiveRuleAction(value.action)) return parseLiveRuleStep(value, value.action);
  return null;
}

function hasValidScriptStructure(script: Record<string, unknown>): boolean {
  const validName = typeof script.name === 'string' && script.name.length <= 96;
  const validSteps = Array.isArray(script.steps) && script.steps.length <= 32;
  return validName && validSteps;
}

export function parseCodexScript(text: unknown): ParseResult {
  let script: unknown;
  try { script = typeof text === 'string' ? JSON.parse(text) : text; } catch { return { ok: false, error: 'Invalid .codexscript JSON' }; }
  if (!isRecord(script) || !hasValidScriptStructure(script)) {
    return { ok: false, error: 'Invalid script structure' };
  }
  const steps: CodexScriptStep[] = [];
  for (const value of script.steps as unknown[]) {
    const step = parseStep(value);
    if (!step) return { ok: false, error: 'Script contains an invalid or non-allowlisted action' };
    steps.push(step);
  }
  return {
    ok: true,
    script: {
      name: script.name as string,
      steps,
      restoreOnExit: script.restoreOnExit === true,
    },
  };
}

export class CodexScriptService {
  readonly optimizer: Optimizer;

  constructor({ optimizer }: { readonly optimizer: Optimizer }) { this.optimizer = optimizer; }

  async execute(text: unknown) {
    const parsed = parseCodexScript(text);
    if (parsed.ok !== true) {
      return { success: false as const, error: parsed.error };
    }
    const { script } = parsed;
    const completed: Array<{ action: CodexScriptStep['action']; result: ActionResult }> = [];
    for (const step of script.steps) {
      let result: ActionResult | undefined;
      if (step.action === 'start_launch_watcher') {
        result = step.enabled === false
          ? await this.optimizer.stopWatcher()
          : await this.optimizer.startWatcher();
      } else if (step.action === 'set_process_affinity' || step.action === 'set_oom_adj') {
        result = await this.optimizer.applyLiveRule(step.ruleId, step.pid);
      }
      if (!result?.success) {
        return { success: false as const, error: result?.error ?? `Failed: ${step.action}`, completed };
      }
      completed.push({ action: step.action, result });
    }
    return { success: true as const, name: script.name, completed };
  }
}
