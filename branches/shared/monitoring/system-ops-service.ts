// Unified system administration snapshot: packages, systemd, config, desktop.
import systemdAdmin from './systemd-admin-service.js';
import packageUpgrade from './package-upgrade-service.js';
import desktopSession from './desktop-session-service.js';
import etcConfig from '../tuning/etc-config-service.js';
import cronMigration from '../tuning/cron-migration-service.js';
import { readCurrentCmdline, getEnrichedKernelParams, detectBootBackend } from '../tuning/kernel-cmdline-service.js';
import bootOptimization from './boot-optimization-service.js';
import kernelTuning from './kernel-tuning-service.js';
import fs from 'fs/promises';

export interface SystemOpsSnapshot {
  readonly timestamp: number;
  readonly bootBackend: unknown;
  readonly systemd: unknown;
  readonly packages: unknown;
  readonly desktop: unknown;
  readonly config: unknown;
  readonly cron: unknown;
  readonly kernelParams: unknown;
  readonly cmdline: unknown;
  readonly bootOptimization: unknown;
  readonly kernelTuning: unknown;
}

export class SystemOpsService {
  async getSystemOpsSnapshot(): Promise<SystemOpsSnapshot> {
    const [systemd, packages, desktop, config, cron, cmdline, osRelease, bootOpt, kernelTune] = await Promise.all([
      systemdAdmin.getSystemAdminSnapshot(),
      packageUpgrade.predictBootImpact(),
      desktopSession.getDesktopSnapshot(),
      etcConfig.getConfigManagementSnapshot(),
      cronMigration.scanCronEntries(),
      readCurrentCmdline(),
      fs.readFile('/etc/os-release', 'utf8').catch(() => ''),
      bootOptimization.getBootOptimizationSnapshot(),
      kernelTuning.getKernelTuningSnapshot(),
    ]);
    const bootBackend = detectBootBackend(osRelease);
    const kernelParams = await getEnrichedKernelParams(cmdline, bootBackend);
    return {
      timestamp: Date.now(),
      bootBackend,
      systemd,
      packages,
      desktop,
      config,
      cron,
      kernelParams,
      cmdline,
      bootOptimization: bootOpt,
      kernelTuning: kernelTune,
    };
  }
}

export default new SystemOpsService();
