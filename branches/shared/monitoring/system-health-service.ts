// Public service surface — implementation lives in system-health-ops.
import { SystemHealthOps } from './system-health-ops.js';

export class SystemHealthService extends SystemHealthOps {}

const service = new SystemHealthService();
export default service;
