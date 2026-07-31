// Public service surface — implementation lives in amd-ops.
import { AmdOps } from './amd-ops.js';

export class AmdService extends AmdOps {}

const service = new AmdService();
export default service;
