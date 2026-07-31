// Public service surface — implementation lives in monitor-ops.
import { MonitorOps } from './monitor-ops.js';

export {
  REALTIME_NICE,
  type BatterySnapshot,
  type CpuDetails,
  type CpuSample,
  type MonitorDisk,
  type MonitorProcess,
  type MonitorServiceRow,
} from './monitor-service-types.js';

export class MonitorService extends MonitorOps {}

const service = new MonitorService();
export default service;
