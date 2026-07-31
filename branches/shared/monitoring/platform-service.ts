// Public service surface — implementation lives in platform-ops.
import { PlatformOps } from './platform-ops.js';

export class PlatformService extends PlatformOps {}

const service = new PlatformService();
export default service;
