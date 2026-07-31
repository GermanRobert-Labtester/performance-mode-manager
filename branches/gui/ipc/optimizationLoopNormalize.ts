import { isJsonObject, type JsonObject } from '../../shared/safe-json.js';

export interface LoopProcess {
  pid?: number;
  name?: string;
}

export interface LoopFinding {
  id?: string;
  title?: string;
  severity?: string;
  confidence?: number;
  suggestedFix?: JsonObject;
}

export interface LoopStats {
  cpu?: { idlePct?: number; tempC?: number };
  battery?: { percent?: number };
  power?: { dischargeW?: number; drawW?: number; onBattery?: boolean };
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function normalizeLoopProcesses(value: unknown): LoopProcess[] {
  if (!Array.isArray(value)) return [];
  const processes: LoopProcess[] = [];
  for (const entry of value.slice(0, 400)) {
    if (!isJsonObject(entry)) continue;
    const pidValue = Reflect.get(entry, 'pid');
    const nameValue = Reflect.get(entry, 'name') ?? Reflect.get(entry, 'comm');
    const pid = Number.isSafeInteger(pidValue) && Number(pidValue) > 1
      ? Number(pidValue)
      : undefined;
    const name = typeof nameValue === 'string' && nameValue.trim()
      ? nameValue.trim().slice(0, 1_024)
      : undefined;
    if (pid === undefined && name === undefined) continue;
    processes.push({
      ...(pid === undefined ? {} : { pid }),
      ...(name === undefined ? {} : { name }),
    });
  }
  return processes;
}

function asLoopConfidence(value: unknown): number | undefined {
  const candidate = typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim() !== ''
      ? Number(value)
      : Number.NaN;
  return Number.isFinite(candidate) ? Math.max(0, Math.min(1, candidate)) : undefined;
}

function normalizeOneFinding(entry: JsonObject): LoopFinding {
  const id = typeof entry.id === 'string' ? entry.id.slice(0, 256) : undefined;
  const title = typeof entry.title === 'string' ? entry.title.slice(0, 1_024) : undefined;
  const severity = typeof entry.severity === 'string' ? entry.severity.slice(0, 64) : undefined;
  const confidence = asLoopConfidence(entry.confidence);
  const suggestedFix = isJsonObject(entry.suggestedFix) ? entry.suggestedFix : undefined;
  return {
    ...(id === undefined ? {} : { id }),
    ...(title === undefined ? {} : { title }),
    ...(severity === undefined ? {} : { severity }),
    ...(confidence === undefined ? {} : { confidence }),
    ...(suggestedFix === undefined ? {} : { suggestedFix }),
  };
}

export function normalizeLoopFindings(value: unknown): LoopFinding[] {
  if (!Array.isArray(value)) return [];
  const findings: LoopFinding[] = [];
  for (const entry of value.slice(0, 500)) {
    if (!isJsonObject(entry)) continue;
    findings.push(normalizeOneFinding(entry));
  }
  return findings;
}

function normalizeCpu(system: JsonObject): LoopStats['cpu'] {
  const cpuValue = Reflect.get(system, 'cpu');
  const cpuObject = isJsonObject(cpuValue) ? cpuValue : {};
  const cpuUsage = finiteNumber(cpuValue);
  const idlePct = finiteNumber(Reflect.get(cpuObject, 'idlePct'))
    ?? (cpuUsage === undefined ? undefined : Math.max(0, Math.min(100, 100 - cpuUsage)));
  const tempC = finiteNumber(Reflect.get(cpuObject, 'tempC'))
    ?? finiteNumber(Reflect.get(system, 'temp'));
  return {
    ...(idlePct === undefined ? {} : { idlePct }),
    ...(tempC === undefined ? {} : { tempC }),
  };
}

function normalizeBatteryAndPower(system: JsonObject, extended: JsonObject): Pick<LoopStats, 'battery' | 'power'> {
  const batteryValue = Reflect.get(extended, 'battery');
  const battery = isJsonObject(batteryValue) ? batteryValue : {};
  const percent = finiteNumber(Reflect.get(battery, 'capacity'))
    ?? finiteNumber(Reflect.get(battery, 'percent'));
  const status = Reflect.get(battery, 'status');
  const onBattery = typeof status === 'string' && status.toLowerCase() === 'discharging';
  const batteryPower = finiteNumber(Reflect.get(battery, 'powerNowW'));

  const powerValue = Reflect.get(system, 'power');
  const powerObject = isJsonObject(powerValue) ? powerValue : {};
  const drawW = finiteNumber(Reflect.get(powerObject, 'drawW')) ?? finiteNumber(powerValue);
  const dischargeW = finiteNumber(Reflect.get(powerObject, 'dischargeW'))
    ?? (onBattery ? batteryPower : undefined);

  return {
    battery: { ...(percent === undefined ? {} : { percent }) },
    power: {
      ...(dischargeW === undefined ? {} : { dischargeW }),
      ...(drawW === undefined ? {} : { drawW }),
      onBattery,
    },
  };
}

export function normalizeLoopStats(systemValue: unknown, extendedValue: unknown): LoopStats {
  const system = isJsonObject(systemValue) ? systemValue : {};
  const extended = isJsonObject(extendedValue) ? extendedValue : {};
  return {
    cpu: normalizeCpu(system),
    ...normalizeBatteryAndPower(system, extended),
  };
}
