import fs from 'fs/promises';
import { execFileAsync } from '../exec.js';
import { kernelEvents } from './kernel-events-service.js';
import { analyzeI2cHealth, parseI2cAdapters } from './i2c-health-intelligence.js';

export class I2cHealthService {
  async getSnapshot({ windowMs = 30 * 60 * 1000 }: { windowMs?: number } = {}) {
    const timestamp = Date.now();
    let adapters: Array<{
      bus: string | number;
      name: string;
      type?: string;
      device?: string;
    }> = [];
    try {
      const names = await fs.readdir('/sys/bus/i2c/devices').catch(() => []);
      adapters = names.filter(n => n.startsWith('i2c-')).map(name => ({ bus: name, name }));
    } catch {
      // sysfs unreadable
    }

    try {
      await kernelEvents.refresh();
    } catch {
      // degrade gracefully
    }
    const events = kernelEvents.getRecentEvents({ windowMs });
    const i2cEvents = events.filter(e => e.subsystem === 'i2c' || /i2c/i.test(e.message));
    const analysis = analyzeI2cHealth({ events: i2cEvents });

    let designwarePresent = false;
    try {
      const dmesg = await execFileAsync('dmesg', ['-T'], { timeout: 10_000 })
        .catch(() => ({ stdout: '', stderr: '' }));
      designwarePresent = /i2c_designware|AMDI0010/i.test(dmesg.stdout);
      if (!adapters.length) {
        adapters = parseI2cAdapters(dmesg.stdout);
      }
    } catch {
      designwarePresent = i2cEvents.some(e => /designware|AMDI/i.test(e.message));
    }

    return {
      timestamp,
      adapters,
      designwarePresent,
      recentEvents: i2cEvents.slice(-20),
      analysis,
      kernelParamHint: 'i2c_designware.disable_runtime_pm=Y',
    };
  }
}

export default new I2cHealthService();
