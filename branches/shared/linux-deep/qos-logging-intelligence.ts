// QoS / logging intelligence — features 52–71.
import fs from 'fs/promises';
import { cmd, readSys, makeFeature, parseKeyValueFile, type FeatureMap, collectMerged } from './helpers.js';
import {
  parseTcQdiscs,
  scoreBufferbloat,
  mapLogPipeline,
  planLogRetention,
  detectHighFrequencyLogs,
  parseAuditRules,
  buildLoginTimeline,
  buildSeverityHeatmap,
} from './qos-logging-pure.js';
export * from './qos-logging-pure.js';
import {
  bufferbloatScore,
  listQdiscs,
  logPipelineMap,
  logRetentionPlanner,
  highFrequencyLogDetector,
  auditRuleCoverage,
  loginSessionTimeline,
  logIntegrityVerify,
  syslogSeverityHeatmap,
} from './qos-logging-collectors.js';
export {
  bufferbloatScore,
  listQdiscs,
  logPipelineMap,
  logRetentionPlanner,
  highFrequencyLogDetector,
  auditRuleCoverage,
  loginSessionTimeline,
  logIntegrityVerify,
  syslogSeverityHeatmap,
} from './qos-logging-collectors.js';

export async function collectQosLoggingIntelligence() {
  return collectMerged(
    bufferbloatScore,
    listQdiscs,
    logPipelineMap,
    logRetentionPlanner,
    highFrequencyLogDetector,
    auditRuleCoverage,
    loginSessionTimeline,
    logIntegrityVerify,
    syslogSeverityHeatmap,
  );
}

