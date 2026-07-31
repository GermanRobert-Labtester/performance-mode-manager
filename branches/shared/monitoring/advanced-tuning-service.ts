// Public service surface — implementation lives in advanced-tuning-ops.
import { AdvancedTuningOps } from './advanced-tuning-ops.js';

export class AdvancedTuningService extends AdvancedTuningOps {}

const service = new AdvancedTuningService();
export default service;
