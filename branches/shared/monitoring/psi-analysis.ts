// PSI analysis facade — re-exports baseline, report, and correlation helpers.
export {
  computePsiBaseline,
  detectPsiAnomalies,
  recommendTriggerThresholds,
  buildPsiMotdLine,
} from './psi-baseline.js';

export {
  buildPsiReportSection,
  pickOomdKillCandidate,
  type OomKillCandidate,
} from './psi-report.js';

export {
  correlateKernelEvents,
  normalizePsiBaseline,
  type KernelPsiEvent,
} from './psi-analysis-more.js';
