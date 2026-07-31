// Sensor snapshot collection for Codex diagnostics.

import fs from 'fs/promises';
import path from 'path';
import { readSys } from '../sys-read.js';
import {
  buildIioDevice, classifyIioChannel, computeIioValue, groupHwmonSensors,
  parseIioOffset, parseIioScale, parseHwmonLabel, parseSensorAliasesToml, parseSensorsJson,
  type HwmonChip, type HwmonSensor, type IioChannel,
} from './sensor-intelligence.js';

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

async function collectIioChannels(base: string): Promise<IioChannel[]> {
  const channels: IioChannel[] = [];
  for (const file of await listDir(base)) {
    if (!file.startsWith('in_') || !file.endsWith('_raw')) continue;
    const channel = file.replace(/^in_/, '').replace(/_raw$/, '');
    const raw = await readSys(path.join(base, file));
    const scale = parseIioScale(await readSys(path.join(base, `in_${channel}_scale`)));
    const offset = parseIioOffset(await readSys(path.join(base, `in_${channel}_offset`)));
    channels.push({
      name: channel,
      type: classifyIioChannel(channel),
      raw: Number.parseInt(raw ?? '', 10),
      value: computeIioValue(raw, scale, offset),
    });
  }
  return channels;
}

async function collectIioDevices(iioBase: string) {
  const iioDevices: ReturnType<typeof buildIioDevice>[] = [];
  for (const entry of await listDir(iioBase)) {
    const base = path.join(iioBase, entry);
    const name = await readSys(path.join(base, 'name'));
    const channels = await collectIioChannels(base);
    const freq = await readSys(path.join(base, 'sampling_frequency'));
    iioDevices.push(buildIioDevice({
      name: name ?? entry,
      channels,
      samplingFrequencyHz: parseNumberText(freq),
    }));
  }
  return iioDevices;
}

async function collectHwmonSensors(
  base: string,
  chipName: string | null,
  entry: string,
  aliases: Record<string, Record<string, string>>,
): Promise<HwmonSensor[]> {
  const sensors: HwmonSensor[] = [];
  for (const file of await listDir(base)) {
    const temp = /^temp(\d+)_input$/.exec(file);
    const fan = /^fan(\d+)_input$/.exec(file);
    const volt = /^in(\d+)_input$/.exec(file);
    const match = temp ?? fan ?? volt;
    if (!match) continue;
    const idx = match[1];
    const type = temp ? 'temp' : fan ? 'fan' : 'in';
    const value = Number.parseInt(await readSys(path.join(base, file)) ?? '', 10);
    const label = parseHwmonLabel(await readSys(path.join(base, `${type}${idx}_label`)));
    const crit = type === 'temp'
      ? parseNumberText(await readSys(path.join(base, `temp${idx}_crit`)))
      : null;
    const alias = aliases[chipName ?? entry]?.[`${type}${idx}`];
    sensors.push({
      type, index: Number.parseInt(idx, 10), value, label,
      ...(alias ? { alias } : {}),
      warn: typeof crit === 'number' && Number.isFinite(crit) ? crit * 0.75 : null,
      critical: crit,
    });
  }
  return sensors;
}

async function collectHwmonChips(aliases: Record<string, Record<string, string>>): Promise<HwmonChip[]> {
  const hwmonChips: HwmonChip[] = [];
  for (const entry of await listDir('/sys/class/hwmon')) {
    const base = path.join('/sys/class/hwmon', entry);
    const chipName = await readSys(path.join(base, 'name'));
    const sensors = await collectHwmonSensors(base, chipName, entry, aliases);
    if (sensors.length) hwmonChips.push({ chip: chipName ?? entry, sensors });
  }
  return hwmonChips;
}

export async function collectSensorSnapshot(opts: {
  readonly sensorAliasesFile: string;
  readonly cmd: (binary: string, args?: readonly string[], timeout?: number) => Promise<string | null>;
}) {
  const iioDevices = await collectIioDevices('/sys/bus/iio/devices');
  const aliases = parseSensorAliasesToml(
    await fs.readFile(opts.sensorAliasesFile, 'utf8').catch(() => ''),
  );
  const hwmonChips = await collectHwmonChips(aliases);
  const sensorsJson = await opts.cmd('sensors', ['-u', '-j']);
  const libsensors = parseSensorsJson(sensorsJson ?? '');

  return {
    iio: iioDevices,
    hwmon: groupHwmonSensors(hwmonChips),
    libsensors,
    libsensorsAvailable: Boolean(sensorsJson),
    aliasFile: opts.sensorAliasesFile,
  };
}
