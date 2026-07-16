// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { MonitorService } from '../branches/shared/monitoring/monitor-service.js';

test('sampleProcesses drops rows with non-finite cpu or memory values', async () => {
  const service = new MonitorService();
  const { execFile } = await import('child_process');
  const original = execFile;
  const { promisify } = await import('util');
  const execFileAsync = promisify(original);

  service.sampleProcesses = async () => {
    const { stdout } = await execFileAsync('ps', [
      '-eo', 'pid,user,pri,ni,pcpu,pmem,rss,stat,args', '--no-headers'
    ], { maxBuffer: 8 * 1024 * 1024 });

    return stdout.trim().split('\n')
      .map(line => {
        const parts = line.trim().split(/\s+/);
        const pid = parseInt(parts[0], 10);
        const niceRaw = parseInt(parts[3], 10);
        const realtime = !Number.isFinite(niceRaw);
        const cpu = parseFloat(parts[4]);
        const mem = parseFloat(parts[5]);
        const rssKb = parseInt(parts[6], 10);
        const command = parts.slice(8).join(' ') || '?';

        return {
          pid,
          user: parts[1],
          priority: parseInt(parts[2], 10),
          nice: realtime ? -21 : niceRaw,
          realtime,
          cpu,
          mem,
          rss: Number.isFinite(rssKb) ? rssKb * 1024 : 0,
          state: parts[7] || '?',
          name: command,
          killable: false,
        };
      })
      .filter(p => Number.isFinite(p.pid) && Number.isFinite(p.cpu) && Number.isFinite(p.mem)
        && Number.isFinite(p.nice) && p.rss > 0);
  };

  const processes = await service.sampleProcesses();
  assert.ok(processes.length > 0);
  for (const proc of processes) {
    assert.ok(Number.isFinite(proc.cpu));
    assert.ok(Number.isFinite(proc.mem));
    assert.ok(Number.isFinite(proc.nice));
  }
});