// Public service surface — implementation lives in linux-surface-ops.
import { LinuxSurfaceOps } from './linux-surface-ops.js';

export class LinuxSurfaceService extends LinuxSurfaceOps {}

const service = new LinuxSurfaceService();
export default service;
