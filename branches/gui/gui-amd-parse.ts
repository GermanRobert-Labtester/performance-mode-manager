// AMD CPU/APU/GPU dashboard — RyzenAdj, amdgpu telemetry, ROCm, AGESA.
type NoticeLevel = 'success' | 'warning' | 'error' | 'info';
type RyzenadjProfileId = 'gaming' | 'battery' | 'compile';
type AmdPstateMode = 'active' | 'passive' | 'guided';
type AmdDpmLevel = 'auto' | 'low' | 'high';
export type AmdAction =
  | 'apply-profile'
  | 'apply-scenario'
  | 'install-service'
  | 'apply-pstate'
  | 'preview-power-revert'
  | 'preview-power-apply'
  | 'apply-dpm'
  | 'stress-test';

export type AmdCommand =
  | { readonly action: 'apply-profile'; readonly profileId: RyzenadjProfileId }
  | { readonly action: 'apply-scenario'; readonly profileId: RyzenadjProfileId }
  | { readonly action: 'install-service'; readonly profileId: RyzenadjProfileId }
  | { readonly action: 'apply-pstate'; readonly mode: AmdPstateMode }
  | { readonly action: 'preview-power-revert'; readonly card: string }
  | { readonly action: 'preview-power-apply'; readonly card: string }
  | { readonly action: 'apply-dpm'; readonly card: string; readonly level: AmdDpmLevel }
  | { readonly action: 'stress-test' };

interface RyzenadjProfile {
  readonly id: RyzenadjProfileId;
  readonly label: string;
  readonly description: string;
}

export interface AmdGpuDevice {
  readonly card: string;
  readonly vbios: string;
  readonly busyPercent: number | null;
  readonly powerW: number | null;
  readonly edgeTempC: number | null;
  readonly vramUsedBytes: number | null;
  readonly dpmLevel: string;
  readonly powerLimitPercent: number | null;
}

export interface AmdSnapshot {
  readonly hardware: { readonly modelName: string; readonly family: string; readonly apu: boolean };
  readonly ryzenadj: {
    readonly available: boolean;
    readonly error: string | null;
    readonly info: {
      readonly rawAvailable: boolean;
      readonly stapmValueMw: number | null;
      readonly stapmLimitMw: number | null;
      readonly fastValueMw: number | null;
      readonly fastLimitMw: number | null;
      readonly tctlValueC: number | null;
      readonly tctlLimitC: number | null;
    } | null;
    readonly profiles: readonly RyzenadjProfile[];
  };
  readonly scenario: { readonly profileId: RyzenadjProfileId; readonly reason: string; readonly profileLabel: string } | null;
  readonly pstate: {
    readonly status: string;
    readonly bootParam: string;
    readonly modes: readonly { readonly id: AmdPstateMode; readonly label: string; readonly tradeoff: string }[];
  };
  readonly gpu: { readonly devices: readonly AmdGpuDevice[] };
  readonly firmware: { readonly rebootRecommended: boolean; readonly loaded: readonly string[] };
  readonly rocm: {
    readonly available: boolean;
    readonly note: string;
    readonly parsed: { readonly gpuUsePct: number | null; readonly powerW: number | null; readonly vramPct: number | null } | null;
  };
  readonly agesa: { readonly version: string; readonly source: string; readonly issues: readonly { readonly note: string }[] };
  readonly infinityFabric: {
    readonly infinityFabricMhz: number | null;
    readonly memoryClockMhz: number | null;
    readonly ccds: number | null;
    readonly notes: readonly string[];
  };
  readonly tools: { readonly amdctl: boolean; readonly ryzenSmu: boolean };
  readonly curveOptimizer: { readonly available: boolean; readonly note: string };
  readonly amdctl: { readonly note: string };
}

export interface AmdViewOptions {
  readonly getAmdSnapshot: () => Promise<unknown>;
  readonly applyRyzenadjProfile: (id: RyzenadjProfileId) => Promise<unknown>;
  readonly installRyzenadjService: (id: RyzenadjProfileId) => Promise<unknown>;
  readonly applyAmdGpuDpmLevel: (payload: { readonly card: string; readonly level: AmdDpmLevel }) => Promise<unknown>;
  readonly applyKernelParam: (key: 'amd_pstate', mode: AmdPstateMode) => Promise<unknown>;
  readonly authenticateFresh: () => Promise<unknown>;
  readonly runBenchmark: () => Promise<unknown>;
  readonly notify?: (message: string, level: NoticeLevel) => void;
}

const PROFILE_IDS: readonly RyzenadjProfileId[] = ['gaming', 'battery', 'compile'];
const PSTATE_MODES: readonly AmdPstateMode[] = ['active', 'passive', 'guided'];
export const DPM_LEVELS: readonly AmdDpmLevel[] = ['auto', 'low', 'high'];

type AmdData = Readonly<Record<string, string | undefined>>;
type AmdHandler = (data: AmdData, scenarioProfileId: RyzenadjProfileId | null) => AmdCommand | null;

function isProfileId(value: unknown): value is RyzenadjProfileId {
  return typeof value === 'string' && PROFILE_IDS.some(id => id === value);
}

function isPstateMode(value: unknown): value is AmdPstateMode {
  return typeof value === 'string' && PSTATE_MODES.some(mode => mode === value);
}

function isDpmLevel(value: unknown): value is AmdDpmLevel {
  return typeof value === 'string' && DPM_LEVELS.some(level => level === value);
}

function isCardId(value: unknown): value is string {
  return typeof value === 'string' && /^card\d+$/.test(value);
}

function handleApplyProfile(data: AmdData): AmdCommand | null {
  return isProfileId(data.profileId) ? { action: 'apply-profile', profileId: data.profileId } : null;
}

function handleApplyScenario(
  _data: AmdData,
  scenarioProfileId: RyzenadjProfileId | null,
): AmdCommand | null {
  return scenarioProfileId ? { action: 'apply-scenario', profileId: scenarioProfileId } : null;
}

function handleInstallService(data: AmdData): AmdCommand | null {
  return isProfileId(data.profileId) ? { action: 'install-service', profileId: data.profileId } : null;
}

function handleApplyPstate(data: AmdData): AmdCommand | null {
  return isPstateMode(data.mode) ? { action: 'apply-pstate', mode: data.mode } : null;
}

function handleApplyDpm(data: AmdData): AmdCommand | null {
  if (!isCardId(data.card) || !isDpmLevel(data.level)) return null;
  return { action: 'apply-dpm', card: data.card, level: data.level };
}

function handlePreviewPowerRevert(data: AmdData): AmdCommand | null {
  return isCardId(data.card) ? { action: 'preview-power-revert', card: data.card } : null;
}

function handlePreviewPowerApply(data: AmdData): AmdCommand | null {
  return isCardId(data.card) ? { action: 'preview-power-apply', card: data.card } : null;
}

function handleStressTest(): AmdCommand {
  return { action: 'stress-test' };
}

const AMD_COMMAND_HANDLERS: Readonly<Record<string, AmdHandler>> = {
  'apply-profile': (data) => handleApplyProfile(data),
  'apply-scenario': (data, scenario) => handleApplyScenario(data, scenario),
  'install-service': (data) => handleInstallService(data),
  'apply-pstate': (data) => handleApplyPstate(data),
  'apply-dpm': (data) => handleApplyDpm(data),
  'preview-power-revert': (data) => handlePreviewPowerRevert(data),
  'preview-power-apply': (data) => handlePreviewPowerApply(data),
  'stress-test': () => handleStressTest(),
};

export { isCard } from './gui-amd-parse-panels.js';

export function parseAmdCommand(
  action: unknown,
  data: AmdData,
  scenarioProfileId: RyzenadjProfileId | null = null,
): AmdCommand | null {
  if (typeof action !== 'string') return null;
  return AMD_COMMAND_HANDLERS[action]?.(data, scenarioProfileId) ?? null;
}

export {
  parseRyzenadj,
  parseScenario,
  parsePstate,
  parseGpu,
  parseFirmware,
  parseRocm,
  parseAgesa,
  parseInfinityFabric,
} from './gui-amd-parse-panels.js';

export {
  actionButton,
  actionResult,
  parseAmdBenchmark,
  parseAmdSnapshot,
} from './gui-amd-snapshot.js';
