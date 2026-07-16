export { default as actionLog, ActionLogService, makeActionLogId } from './action-log-service.js';
export { default as agentSessionTracker, AgentSessionTracker } from './agent-session-tracker.js';
export { default as StaticAnalysisGate } from './static-analysis-gate.js';
export {
  checkProperty,
  createRng,
  genInt,
  shrinkInt,
  SYSTEM_ACTION_INVARIANTS,
  checkSwappinessInvariant,
} from './property-test-harness.js';
export { default as InvariantMonitor, DEFAULT_INVARIANTS } from './invariant-monitor.js';
export { default as privilegeAudit, PrivilegeAuditTrail } from './privilege-audit.js';
export {
  generateBugReport,
  classifyFixCategory,
  renderBugReportMarkdown,
  FIX_CATEGORIES,
} from './bug-report-generator.js';
export { assertGolden, stableStringify, stripVolatile } from './golden-snapshots.js';
