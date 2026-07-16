/** Shared feature-result shape used by linux-v* collectors (documented for TS consumers). */
export type FeatureStatus = 'ok' | 'info' | 'warning' | 'error' | 'unavailable' | 'critical';

export interface FeatureResult {
  status: FeatureStatus;
  data?: Record<string, unknown>;
  narrative?: string;
  recommendations?: string[];
}

export interface CollectorResult {
  available: boolean;
  features: Record<number | string, FeatureResult>;
  error?: string;
}
