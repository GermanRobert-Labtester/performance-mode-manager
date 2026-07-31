// Typed contracts shared by the read-only diagnosis rules and orchestrator.

import type { ProfileSettings } from '../tuning/core-profiles.js';

export type FindingSeverity = 'critical' | 'warning' | 'info';

export interface SuggestedFix {
  label?: string;
  type: string;
  params?: Record<string, unknown>;
  target?: string;
}

export interface Finding {
  id: string;
  severity: FindingSeverity;
  category?: string;
  title: string;
  detail: string;
  suggestedFix?: SuggestedFix | null;
  confidence?: number | string;
  sideEffects?: unknown[];
  metadata?: unknown;
}

interface Assessment {
  level?: string;
  suggestions?: string[];
}

interface FeatureStatus {
  status?: string;
  narrative?: string;
  data?: { score?: number; riskScore?: number };
  recommendations?: string[];
}

interface CrossHealth {
  level?: string;
  score?: number;
}

interface CrossSignal {
  narrative?: string;
}

interface LinuxFeatureSnapshot {
  features?: Partial<Record<number, FeatureStatus>>;
  crossSubsystem?: {
    features?: Partial<Record<number, FeatureStatus>>;
    health?: CrossHealth;
    tls?: FeatureStatus;
    sandbox?: FeatureStatus;
    storage?: FeatureStatus;
    peripherals?: FeatureStatus;
    tracing?: FeatureStatus;
    signals?: CrossSignal[];
  };
}

export interface DiagnosisContext {
  stats: { temp?: number };
  extendedStats: {
    battery?: { status?: string; capacity?: number | null };
    memDetails?: { swapTotal?: number; swapUsed?: number };
  };
  services: Array<{ name?: string; active?: boolean }>;
  profileKey: string | null;
  profile: { name?: string; settings?: ProfileSettings } | null;
  tunableCurrentValues: Record<string, unknown>;
  tunableReadErrors: string[];
  intelligence: {
    boot?: {
      diff?: {
        totalDeltaSec?: number;
        regressions?: Array<{ unit: string; deltaSec: number }>;
      };
      optimizations?: Array<{ action?: string; unit: string; estimatedSavingSec: number }>;
    };
    network?: {
      dns?: {
        classification?: { slow?: boolean; level?: string };
        fastest?: { latencyMs?: number; label?: string; hostname?: string };
      };
      sysctlRecommendations?: Array<{ key: string; current?: unknown; value: unknown }>;
    };
    cpuThermal?: {
      governor?: { matches?: boolean; current?: string; recommended?: string; reason?: string };
      throttle?: { throttling?: boolean; detail?: string };
    };
    storage?: {
      fstrim?: { healthy?: boolean; hint?: string };
      suboptimalSchedulers?: Array<{
        name: string;
        deviceClass: string;
        scheduler: string;
        recommendation: { suggested: string; reason: string };
      }>;
    };
    memory?: {
      pressure?: {
        level?: string;
        some10?: number;
        full10?: number;
        suggestions?: string[];
      };
      zramDevices?: unknown[];
      swapEntries?: Array<{ isZram?: boolean }>;
      vm?: {
        zramTuning?: {
          issues?: Array<{ key: string; current: unknown; recommended: unknown }>;
        };
      };
      zswap?: { conflict?: boolean; detail?: string };
    };
    i2c?: { recentEvents?: unknown[] };
  };
  governance: {
    security?: {
      audit?: { assessment?: Assessment };
      selinux?: { assessment?: Assessment };
    };
    processes?: {
      hiddenTax?: Array<{
        name: string;
        pid: number;
        impactScore?: number;
        cpu?: number;
      }>;
    };
  };
  platformHealth: {
    i2c?: { recentEvents?: unknown[] };
    logPatterns?: Array<{
      id: string;
      severity?: string;
      category?: string;
      title: string;
      rootCause: string;
      recommendedFix?: string;
      confidence?: number | string;
      sideEffects?: unknown[];
      fixType?: string;
      fixParams?: Record<string, unknown>;
    }>;
  };
  linuxSurface: {
    firmwareReadiness?: {
      readiness?: { ready?: boolean; blockers?: string[]; warnings?: string[] };
    };
    sleep?: {
      validation?: { level?: string; issues?: string[]; warnings?: string[] };
    };
    storageHealth?: {
      risk?: { level?: string; factors?: string[]; score?: number };
      mdadm?: { degraded?: boolean; state?: string; failedDevices?: number | string };
    };
    selinux?: {
      available?: boolean;
      health?: { level?: string };
      timeline?: { total?: number };
      fixes?: Array<{
        type?: string;
        title: string;
        confidence?: number;
        sideEffects?: string[];
      }>;
      mismatches?: Array<{ path?: string }>;
    };
    audio?: {
      available?: boolean;
      xruns?: { total?: number };
      profile?: { quantum?: number; systemHints?: string[] };
      recordingStack?: unknown;
      governor?: string;
    };
    systemdResilience?: {
      missed?: Array<{ unit: string; last?: string; next?: string }>;
      watchdog?: { uncovered?: number; uncoveredUnits?: unknown[] };
    };
  };
  linuxWide: {
    subsystems?: {
      memory?: {
        minFree?: { level?: string; message: string; recommended?: number };
        zswapZram?: { advice?: string[] };
        swappiness?: { shouldChange?: boolean; reason: string; recommended: number };
        oomTimeline?: { total?: number };
        pressure?: { level?: string; suggestions?: string[] };
      };
    };
  };
  linuxDeep: LinuxFeatureSnapshot;
  linuxV3: LinuxFeatureSnapshot;
  linuxV4: LinuxFeatureSnapshot;
  linuxV5: LinuxFeatureSnapshot;
  linuxV6: LinuxFeatureSnapshot;
  linuxV7: LinuxFeatureSnapshot;
}

export type DiagnosisRule = (context: DiagnosisContext) => Finding[];

export const SEVERITY_ORDER: Readonly<Record<FindingSeverity, number>> = {
  critical: 0,
  warning: 1,
  info: 2,
};
