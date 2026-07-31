// Compact / detailed stats lines for the TUI header chrome.
import { padTo } from '../monitor-render.js';
import { formatTemp } from '../themes.js';

type Theme = {
  bold: string;
  dim: string;
  reset: string;
  accent: string;
  primary: string;
  warning: string;
  success: string;
  name?: string;
};

type Stats = {
  cpu: number;
  ram: number;
  gpu: number;
  power: number;
  temp: number;
};

type StatsHost = {
  theme: Theme;
  density: string;
  stats: Stats;
  lastStatsError?: unknown;
  selectedProfile: string;
  progressBar: { render(value: number, max: number, label: string): string };
  customServices: { size: number };
  customProcesses: { size: number };
};

function metricStatus(value: number, high: number, mid: number, theme: Theme): string {
  if (value > high) return theme.warning;
  if (value > mid) return theme.accent;
  return theme.success;
}

function powerTempLabels(power: number, temp: number, theme: Theme): { powerText: string; tempText: string } {
  const { accent, dim, reset } = theme;
  const powerText = power > 0 ? `${accent}${power.toFixed(2)}W${reset}` : `${dim}n/a${reset}`;
  const tempText = temp > 0
    ? `${formatTemp(temp)} ${accent}${temp.toFixed(1)}°C${reset}`
    : `${formatTemp(temp)} ${dim}n/a${reset}`;
  return { powerText, tempText };
}

export function printCompactStats(host: StatsHost): void {
  const { bold, dim, reset } = host.theme;
  const { cpu, ram, gpu, power, temp } = host.stats;
  console.log(`${bold}📊 CPU${reset} ${host.progressBar.render(cpu, 100, '')} ${dim}${cpu.toFixed(1)}%${reset}`);
  console.log(`${bold}🖥️ RAM${reset} ${host.progressBar.render(ram, 100, '')} ${dim}${ram.toFixed(1)}%${reset}`);
  console.log(`${bold}🎮 GPU${reset} ${host.progressBar.render(gpu, 100, '')} ${dim}${gpu.toFixed(1)}%${reset}`);
  const { powerText, tempText } = powerTempLabels(power, temp, host.theme);
  console.log(`${bold}⚡ PWR${reset}: ${powerText}  ${bold}🌡️ TMP${reset}: ${tempText}`);
}

export function printDetailedStats(host: StatsHost): void {
  const { bold, dim, reset, accent, primary, warning, success } = host.theme;
  const { cpu, ram, gpu, power, temp } = host.stats;
  void dim;
  void accent;
  void success;

  console.log(`${primary}╭─────────────────────────────────────────────────────────────────${reset}`);
  console.log(`│ ${bold}📊 SYSTEM STATISTICS${reset}`);
  console.log(`├─────────────────────────────────────────────────────────────────${reset}`);

  const cpuStatus = metricStatus(cpu, 80, 60, host.theme);
  console.log(`│ ${bold}CPU:${reset}  ${host.progressBar.render(cpu, 100, '')} ${cpuStatus}${cpu.toFixed(1)}%${reset}`);
  const ramStatus = metricStatus(ram, 85, 70, host.theme);
  console.log(`│ ${bold}RAM:${reset}  ${host.progressBar.render(ram, 100, '')} ${ramStatus}${ram.toFixed(1)}%${reset}`);
  const gpuStatus = metricStatus(gpu, 80, 60, host.theme);
  console.log(`│ ${bold}GPU:${reset}  ${host.progressBar.render(gpu, 100, '')} ${gpuStatus}${gpu.toFixed(1)}%${reset}`);

  console.log(`│`);
  const { powerText, tempText } = powerTempLabels(power, temp, host.theme);
  console.log(`│ ${bold}Power:${reset} ${padTo(powerText, 20)} ${bold}Temp:${reset} ${tempText}`);

  console.log(`│`);
  console.log(`│ ${bold}Active Profile:${reset} ${primary}${host.selectedProfile.toUpperCase()}${reset}`);
  console.log(`│ ${bold}Theme:${reset}          ${primary}${host.theme.name ?? ''}${reset}`);

  const customCount = host.customServices.size + host.customProcesses.size;
  if (customCount > 0) {
    console.log(`│ ${bold}Custom:${reset}        ${warning}${host.customServices.size} services, ${host.customProcesses.size} processes${reset}`);
  }

  console.log(`╰─────────────────────────────────────────────────────────────────${reset}`);
}

export function printStatsFor(host: StatsHost): void {
  const { warning, reset } = host.theme;
  if (host.lastStatsError) {
    console.log(`${warning}⚠ Live stats temporarily unavailable; showing the last good sample.${reset}`);
  }
  if (host.density === 'compact') {
    printCompactStats(host);
    return;
  }
  printDetailedStats(host);
}
