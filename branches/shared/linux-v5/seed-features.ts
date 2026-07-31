// Shared feature-range seeding for low/medium/high guidance collectors.
import { makeFeature, guidanceFeature, type FeatureMap, type RuntimeFeature } from './helpers.js';

export interface FeatureMetaLike {
  readonly id: number;
  readonly complexity: string;
  readonly collector: string;
  readonly interfaces: readonly string[];
  readonly title: string;
}

export function seedGuidanceFeatures(
  range: readonly FeatureMetaLike[],
  subsystem: string,
): FeatureMap {
  const features: FeatureMap = {};
  for (const meta of range) {
    const isLow = meta.complexity === 'low';
    features[meta.id] = isLow
      ? makeFeature(
        'info',
        { subsystem, collector: meta.collector, interfaces: meta.interfaces },
        `${meta.title}: probe pending / environment-dependent`,
        [],
      )
      : guidanceFeature(
        'info',
        { subsystem, collector: meta.collector, interfaces: meta.interfaces, complexity: meta.complexity },
        `${meta.title} (${meta.complexity}) — structured guidance collector`,
        [`Interfaces: ${(meta.interfaces || []).join(', ')}`],
      );
  }
  return features;
}

export interface ProbeFeatureOptions {
  readonly features: FeatureMap;
  readonly id: number;
  readonly present: unknown;
  readonly data: unknown;
  readonly okNarrative: string;
  readonly missingNarrative: string;
}

export function setProbeFeature(options: ProbeFeatureOptions): void {
  const { features, id, present, data, okNarrative, missingNarrative } = options;
  if (!features[id]) return;
  features[id] = makeFeature(
    present ? 'ok' : 'info',
    data,
    present ? okNarrative : missingNarrative,
    [],
  ) as RuntimeFeature;
}
