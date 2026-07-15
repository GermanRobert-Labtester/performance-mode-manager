// Optional sudo-mode cross-check: powertop's own per-process power
// estimates, parsed defensively since this environment could not run a real
// `sudo powertop` to verify the exact CSV column layout (no root password
// available in this session). Column lookup is header-driven, never
// fixed-position, so a differently-worded but structurally similar report
// still parses; if nothing recognizable is found, the whole refresh reports
// unavailable rather than showing a wrong number.
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { warn as logWarn } from '../log.js';

const execFileAsync = promisify(execFile);
const REFRESH_INTERVAL_MS = 60_000;
const SAMPLE_SECONDS = 5;
const POWER_VALUE_PATTERN = /([\d.]+)\s*(m?W)\b/i;

export function isRunningAsRoot() {
  return typeof process.getuid === 'function' && process.getuid() === 0;
}

function splitCsvLine(line, delimiter) {
  return line.split(delimiter).map(cell => cell.trim());
}

function detectDelimiter(lines) {
  const semicolonHits = lines.filter(line => line.includes(';')).length;
  const commaHits = lines.filter(line => line.includes(',')).length;
  return semicolonHits >= commaHits ? ';' : ',';
}

function isPowerColumn(header) {
  return /power|watt|\bpw\b/i.test(header);
}

function isNameColumn(header) {
  return /description|process|name/i.test(header);
}

function parsePowerValue(text) {
  const match = POWER_VALUE_PATTERN.exec(text ?? '');
  if (!match) return null;
  const value = parseFloat(match[1]);
  if (!Number.isFinite(value)) return null;
  return /mW/i.test(match[2]) ? value / 1000 : value;
}

export function parsePowertopCsv(csvText) {
  const lines = String(csvText ?? '').split('\n').map(line => line.trim()).filter(Boolean);
  if (lines.length === 0) return { available: false, byName: {} };
  const delimiter = detectDelimiter(lines);

  for (let i = 0; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i], delimiter);
    const powerIndex = cells.findIndex(isPowerColumn);
    const nameIndex = cells.findIndex(isNameColumn);
    if (powerIndex === -1 || nameIndex === -1) continue;

    const byName = {};
    for (let j = i + 1; j < lines.length; j++) {
      const row = splitCsvLine(lines[j], delimiter);
      if (row.length <= Math.max(powerIndex, nameIndex)) continue;
      const watts = parsePowerValue(row[powerIndex]);
      const name = row[nameIndex]?.toLowerCase();
      if (watts != null && name) byName[name] = watts;
    }
    if (Object.keys(byName).length > 0) return { available: true, byName };
  }
  return { available: false, byName: {} };
}

export class PowertopService {
  constructor() {
    this.lastReport = { available: false, byName: {} };
    this.lastRefreshedAt = 0;
    this.refreshInFlight = null;
  }

  getProcessEstimates() {
    return this.lastReport;
  }

  async refresh() {
    if (!isRunningAsRoot()) return this.lastReport;
    if (Date.now() - this.lastRefreshedAt < REFRESH_INTERVAL_MS) return this.lastReport;
    if (this.refreshInFlight) return this.refreshInFlight;

    this.refreshInFlight = this.runPowertop()
      .then(report => {
        this.lastReport = report;
        this.lastRefreshedAt = Date.now();
        return report;
      })
      .catch(error => {
        logWarn('Powertop refresh failed:', error?.message || error);
        this.lastReport = { available: false, byName: {} };
        this.lastRefreshedAt = Date.now();
        return this.lastReport;
      })
      .finally(() => {
        this.refreshInFlight = null;
      });
    return this.refreshInFlight;
  }

  async runPowertop() {
    const tmpFile = path.join(os.tmpdir(), `pmm-powertop-${process.pid}-${Date.now()}.csv`);
    try {
      await execFileAsync('powertop', [
        `--csv=${tmpFile}`, `--time=${SAMPLE_SECONDS}`
      ], { timeout: (SAMPLE_SECONDS + 10) * 1000 });
      const csvText = await fs.readFile(tmpFile, 'utf8');
      return parsePowertopCsv(csvText);
    } finally {
      await fs.unlink(tmpFile).catch(() => {});
    }
  }
}

export const powertop = new PowertopService();
