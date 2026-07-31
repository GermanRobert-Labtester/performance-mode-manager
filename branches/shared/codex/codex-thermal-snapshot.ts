// Thermal correlation snapshot for Codex diagnostics.

import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { readSys } from '../sys-read.js';
import {
  buildFreqHistogram, buildThermalTimeline, correlateFanWithTemp, correlateThermalEvent,
  detectStuckCoreCores, detectThrottleFromFreqDrop, parseJournalIsoTimestamps, sampleFreqSeries,
  type FanSample, type FrequencyBin, type FrequencySample, type PsiTimelinePoint,
  type TemperatureSample,
} from './thermal-correlation-intelligence.js';
import { parsePsiPressure } from './network-diagnostics-intelligence.js';

async function listDir(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

function parseNumberText(value: string | null, divisor = 1): number | null {
  if (value === null) return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed / divisor : null;
}

async function sampleFrequencySeries(cpuCount: number, sampleRounds: number): Promise<FrequencySample[]> {
  const freqSeries: FrequencySample[] = [];
  for (let round = 0; round < sampleRounds; round += 1) {
    const ts = Date.now();
    for (let i = 0; i < cpuCount; i += 1) {
      const mhz = parseNumberText(
        await readSys(`/sys/devices/system/cpu/cpu${i}/cpufreq/scaling_cur_freq`),
        1000,
      );
      if (mhz !== null) freqSeries.push({ core: i, mhz, timestamp: ts });
    }
    if (round < sampleRounds - 1) await new Promise(r => setTimeout(r, 100));
  }
  return freqSeries;
}

function buildHistogramsByCore(freqSeries: FrequencySample[], cpuCount: number): Record<string, FrequencyBin[]> {
  const histogramsByCore: Record<string, FrequencyBin[]> = {};
  for (let i = 0; i < cpuCount; i += 1) {
    const coreSamples = freqSeries.filter(s => s.core === i);
    if (coreSamples.length) histogramsByCore[i] = buildFreqHistogram(coreSamples);
  }
  return histogramsByCore;
}

async function collectTempAndFanSeries(): Promise<{
  tempSeries: TemperatureSample[];
  fanSeries: FanSample[];
}> {
  const tempSeries: TemperatureSample[] = [];
  const fanSeries: FanSample[] = [];
  for (const entry of await listDir('/sys/class/hwmon')) {
    const base = path.join('/sys/class/hwmon', entry);
    for (const file of await listDir(base)) {
      const temp = /^temp(\d+)_input$/.exec(file);
      if (temp) {
        const c = parseNumberText(await readSys(path.join(base, file)), 1000);
        if (c !== null) tempSeries.push({ zone: `${entry}:${temp[1]}`, c, timestamp: Date.now() });
      }
      const fan = /^fan(\d+)_input$/.exec(file);
      if (fan) {
        const rpm = parseNumberText(await readSys(path.join(base, file)));
        if (rpm !== null) fanSeries.push({ zone: `${entry}:${fan[1]}`, rpm, timestamp: Date.now() });
      }
    }
  }
  return { tempSeries, fanSeries };
}

async function readPsiSnapshot() {
  const [cpu, memory, io] = await Promise.all([
    readSys('/proc/pressure/cpu'),
    readSys('/proc/pressure/memory'),
    readSys('/proc/pressure/io'),
  ]);
  return {
    cpu: parsePsiPressure(cpu ?? '', 'cpu'),
    memory: parsePsiPressure(memory ?? '', 'memory'),
    io: parsePsiPressure(io ?? '', 'io'),
  };
}

export async function collectThermalCorrelationSnapshot(opts: {
  readonly cmd: (binary: string, args?: readonly string[], timeout?: number) => Promise<string | null>;
  readonly getProcesses: () => Promise<ReadonlyArray<{
    readonly pid: number;
    readonly name: string;
    readonly cpu: number;
  }>>;
}) {
  const cpuCount = Math.min(os.cpus().length, 16);
  const sampleRounds = 12;
  const freqSeries = await sampleFrequencySeries(cpuCount, sampleRounds);
  const histogramsByCore = buildHistogramsByCore(freqSeries, cpuCount);
  const stuck = detectStuckCoreCores(histogramsByCore);
  const { tempSeries, fanSeries } = await collectTempAndFanSeries();

  const journalText = await opts.cmd('journalctl', [
    '-k', '--no-pager', '-n', '80', '-g', 'thermal|throttle|CPU|temperature',
    '--output=short-iso',
  ]);
  const journal = parseJournalIsoTimestamps(journalText ?? '');
  const throttle = detectThrottleFromFreqDrop(sampleFreqSeries(freqSeries, 100));
  const fanCorr = correlateFanWithTemp(tempSeries, fanSeries);

  const processes = await opts.getProcesses().catch(() => []);
  const psi = await readPsiSnapshot();
  const psiPoints: PsiTimelinePoint[] = Object.values(psi)
    .flatMap((reading): PsiTimelinePoint[] => reading.avg10 === null
      ? []
      : [{ timestamp: Date.now(), resource: reading.resource, avg10: reading.avg10 }]);

  const correlation = correlateThermalEvent({
    throttleAt: throttle.throttled ? throttle.at : Date.now(),
    processes: processes.slice(0, 15).map((processRow) => ({
      pid: processRow.pid,
      comm: processRow.name,
      cpuPct: processRow.cpu,
      timestamp: Date.now(),
    })),
    journal,
    psiMemory: psi.memory.avg10,
    tempBefore: tempSeries[0]?.c ?? null,
    tempAfter: tempSeries.at(-1)?.c ?? null,
    fanRpmBefore: fanSeries[0]?.rpm ?? null,
    fanRpmAfter: fanSeries.at(-1)?.rpm ?? null,
  });

  const lastMhzByCore = new Map();
  for (const sample of freqSeries) lastMhzByCore.set(sample.core, sample);

  return {
    perCoreMhz: [...lastMhzByCore.values()].sort((a, b) => a.core - b.core),
    freqSeries: freqSeries.slice(-48),
    histogramsByCore,
    stuckCores: stuck,
    throttle,
    fanCorrelation: fanCorr,
    psi,
    timeline: buildThermalTimeline({ freqSeries, tempSeries, journal, psi: psiPoints }),
    lastCorrelation: correlation,
  };
}
