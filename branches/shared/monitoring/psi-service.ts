// Public service surface — implementation lives in psi-ops.
import { PsiOps } from './psi-ops.js';

export type { PsiProcessSnapshot } from './psi-ops.js';
export class PsiService extends PsiOps {}

const service = new PsiService();
export default service;
