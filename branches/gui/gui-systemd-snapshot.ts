import { escapeHtml } from './gui-dom.js';
import { isJsonObject } from '../shared/safe-json.js';
import { textValue } from './renderer-contracts.js';
import {
  kernelCategory,
  rows,
} from './gui-systemd-parse.js';
import type {
  SystemOpsSnapshot,
  SystemdCommand,
} from './gui-systemd-parse.js';
import {
  parseBootSection,
  parseConfigSection,
  parseCronEntries,
  parseDesktopSection,
  parseKernelTuningSection,
  parsePackagesSection,
  parseSystemdSection,
} from './gui-systemd-snapshot-parts.js';

export function parseSystemOpsSnapshot(value: unknown): SystemOpsSnapshot | null {
  if (!isJsonObject(value)) return null;
  const bootBackend = isJsonObject(value.bootBackend) ? value.bootBackend : {};
  const packages = isJsonObject(value.packages) ? value.packages : {};
  const systemd = isJsonObject(value.systemd) ? value.systemd : {};
  const cron = isJsonObject(value.cron) ? value.cron : {};
  const desktop = isJsonObject(value.desktop) ? value.desktop : {};
  const config = isJsonObject(value.config) ? value.config : {};
  const boot = isJsonObject(value.bootOptimization) ? value.bootOptimization : {};
  const kernelTuning = isJsonObject(value.kernelTuning) ? value.kernelTuning : {};

  return {
    bootBackend: {
      backend: textValue(bootBackend.backend, 120) ?? '—',
      distroFamily: textValue(bootBackend.distroFamily, 120) ?? '',
    },
    kernelParams: rows(value.kernelParams, 200, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const key = textValue(candidate.key, 300);
      const category = kernelCategory(candidate.category);
      if (!key || !category || category === 'all') return null;
      return {
        key,
        category,
        source: textValue(candidate.source, 500) ?? '',
        booted: textValue(candidate.booted, 1_000) ?? '—',
        pending: textValue(candidate.pending, 1_000) ?? '—',
      };
    }),
    packages: parsePackagesSection(packages),
    systemd: parseSystemdSection(systemd),
    cron: parseCronEntries(cron),
    desktop: parseDesktopSection(desktop),
    config: parseConfigSection(config),
    boot: parseBootSection(boot),
    kernelTuning: parseKernelTuningSection(kernelTuning),
    unitDetail: null,
  };
}

export function actionButton(label: string, action: SystemdCommand['action'], attrs = ''): string {
  return `<button type="button" class="action-btn" data-sys-action="${escapeHtml(action)}" ${attrs}>
    ${escapeHtml(label)}
  </button>`;
}
