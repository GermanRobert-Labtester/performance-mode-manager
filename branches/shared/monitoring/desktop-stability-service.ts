// Public service surface — implementation lives in desktop-stability-ops.
import { DesktopStabilityOps } from './desktop-stability-ops.js';

export class DesktopStabilityService extends DesktopStabilityOps {}

const service = new DesktopStabilityService();
export default service;
