// Optional sudo-mode cross-check: powertop's own per-process power
// estimates, parsed defensively since this environment could not run a real
// `sudo powertop` to verify the exact CSV column layout (no root password
// available in this session). Column lookup is header-driven, never
// fixed-position, so a differently-worded but structurally similar report
// still parses; if nothing recognizable is found, the whole refresh reports
// unavailable rather than showing a wrong number.
import { execFileAsync } from '../exec.js';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { warn as logWarn } from '../log.js';
import { sanitizeErrorMessage } from '../safe-error.js';
import { unlinkBestEffort } from '../fs-best-effort.js';

const REFRESH_INTERVAL_MS = 60_000;
const SAMPLE_SECONDS = 5;
const POWER_VALUE_PATTERN = /([\d.]+)\s*(m?W)\b/i;

export interface PowertopReport {
  readonly available: boolean;
  readonly byName: Readonly<Record<string, number>>;
}

export function isRunningAsRoot(): boolean {
  return typeof process.getuid === 'function' && process.getuid() === 0;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  return line.split(delimiter).map(cell => cell.trim());
}

function detectDelimiter(lines: readonly string[]): ';' | ',' {
  const semicolonHits = lines.filter(line => line.includes(';')).length;
  const commaHits = lines.filter(line => line.includes(',')).length;
  return semicolonHits >= commaHits ? ';' : ',';
}

function isPowerColumn(header: string): boolean {
  return /power|watt|\bpw\b/i.test(header);
}

function isNameColumn(header: string): boolean {
  return /description|process|name/i.test(header);
}

function parsePowerValue(text: string | undefined): number | null {
  const match = POWER_VALUE_PATTERN.exec(text ?? '');
  if (!match) return null;
  const value = parseFloat(match[1]);
  if (!Number.isFinite(value)) return null;
  return /mW/i.test(match[2]) ? value / 1000 : value;
}

function parseRowsByHeader(
  lines: readonly string[],
  startIndex: number,
  delimiter: string,
  powerIndex: number,
  nameIndex: number,
): Record<string, number> {
  const byName: Record<string, number> = {};
  const minLen = Math.max(powerIndex, nameIndex);
  for (let j = startIndex; j < lines.length; j++) {
    const row = splitCsvLine(lines[j], delimiter);
    if (row.length <= minLen) continue;
    const watts = parsePowerValue(row[powerIndex]);
    const name = row[nameIndex]?.toLowerCase();
    if (watts != null && name) byName[name] = watts;
  }
  return byName;
}

export function parsePowertopCsv(csvText: unknown): PowertopReport {
  const lines = String(csvText ?? '').split('\n').map(line => line.trim()).filter(Boolean);
  if (lines.length === 0) return { available: false, byName: {} };
  const delimiter = detectDelimiter(lines);

  for (let i = 0; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i], delimiter);
    const powerIndex = cells.findIndex(isPowerColumn);
    const nameIndex = cells.findIndex(isNameColumn);
    if (powerIndex === -1 || nameIndex === -1) continue;

    const byName = parseRowsByHeader(lines, i + 1, delimiter, powerIndex, nameIndex);
    if (Object.keys(byName).length > 0) return { available: true, byName };
  }
  return { available: false, byName: {} };
}

export class PowertopService {
  private lastReport: PowertopReport;
  private lastRefreshedAt: number;
  private refreshInFlight: Promise<PowertopReport> | null;

  constructor() {
    this.lastReport = { available: false, byName: {} };
    this.lastRefreshedAt = 0;
    this.refreshInFlight = null;
  }

  getProcessEstimates(): PowertopReport {
    return this.lastReport;
  }

  private shouldSkipRefresh(): boolean {
    return !isRunningAsRoot() || Date.now() - this.lastRefreshedAt < REFRESH_INTERVAL_MS;
  }

  private beginRefresh(): Promise<PowertopReport> {
    this.refreshInFlight = this.runPowertop()
      .then(report => {
        this.lastReport = report;
        this.lastRefreshedAt = Date.now();
        return report;
      })
      .catch(error => {
        logWarn('Powertop refresh failed:', sanitizeErrorMessage(error));
        this.lastReport = { available: false, byName: {} };
        this.lastRefreshedAt = Date.now();
        return this.lastReport;
      })
      .finally(() => {
        this.refreshInFlight = null;
      });
    return this.refreshInFlight;
  }

  async refresh(): Promise<PowertopReport> {
    if (this.shouldSkipRefresh()) return this.lastReport;
    if (this.refreshInFlight) return this.refreshInFlight;
    return this.beginRefresh();
  }

  async runPowertop(): Promise<PowertopReport> {
    const tmpFile = path.join(os.tmpdir(), `pmm-powertop-${process.pid}-${Date.now()}.csv`);
    try {
      await execFileAsync('powertop', [
        `--csv=${tmpFile}`, `--time=${SAMPLE_SECONDS}`
      ], { timeout: (SAMPLE_SECONDS + 10) * 1000 });
      const csvText = await fs.readFile(tmpFile, 'utf8');
      return parsePowertopCsv(csvText);
    } finally {
      await unlinkBestEffort(tmpFile);
    }
  }
}

export const powertop = new PowertopService();
