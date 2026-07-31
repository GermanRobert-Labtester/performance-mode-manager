// Cross-subsystem pure helpers (part 2) — orchestration merge.
import type { FeatureMap } from './helpers.js';
import type { DeepCrossDependencies } from './cross-subsystem-pure.js';
import {
  systemRiskDashboard,
  performanceRegressionInvestigator,
  workloadClassifier,
  naturalLanguageExplainer,
  changeImpactPredictor,
  hardwareLifecycleAdvisor,
  containerBreakoutScanner,
} from './cross-subsystem-pure.js';

export async function collectCrossSubsystemIntelligence(deps: DeepCrossDependencies = {}) {
  const snapshots = deps.snapshots ?? [];
  const merged: FeatureMap = {};
  const parts = await Promise.all([
    systemRiskDashboard(deps),
    performanceRegressionInvestigator(deps.window ?? {}),
    workloadClassifier(deps),
    naturalLanguageExplainer(deps.query ?? '', { features: Object.assign({}, ...snapshots.map(s => s.features)) }),
    changeImpactPredictor(deps.change ?? {}, deps),
    hardwareLifecycleAdvisor(deps),
    containerBreakoutScanner(deps),
  ]);
  let available = false;
  for (const p of parts) {
    if (p.available) available = true;
    Object.assign(merged, p.features);
  }
  return { available, features: merged, moduleKey: 'cross-subsystem' };
}
