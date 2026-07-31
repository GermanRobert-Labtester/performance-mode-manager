// Public service surface — implementation lives in system-intelligence-ops.
import { SystemIntelligenceOps } from './system-intelligence-ops.js';

export class SystemIntelligenceService extends SystemIntelligenceOps {}

const service = new SystemIntelligenceService();
export default service;
