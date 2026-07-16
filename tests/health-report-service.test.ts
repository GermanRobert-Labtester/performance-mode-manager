// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildHealthReportMarkdown } from '../branches/shared/reporting/health-report-service.js';

test('buildHealthReportMarkdown includes findings and governance highlights', () => {
  const markdown = buildHealthReportMarkdown({
    generatedAt: Date.parse('2026-07-15T12:00:00Z'),
    stats: { cpu: 42.5, ram: 61, temp: 55, power: 12.3 },
    extendedStats: { cpuDetails: { modelName: 'Test CPU' } },
    findings: [{
      severity: 'warning',
      title: 'Swap pressure',
      detail: 'PSI full avg10 elevated',
      suggestedFix: { label: 'Apply zram VM tuning' },
    }],
    intelligence: {
      memory: { pressure: { level: 'warning' } },
      cpuThermal: { throttle: { throttling: true } },
    },
    governance: {
      processes: {
        hiddenTax: [{ name: 'irq/42-i2c', pid: 999, impactScore: 30, cpu: 0.5 }],
      },
      flatpak: {
        running: [{ appId: 'org.test.App', memoryBytes: 512 * 1024 * 1024 }],
      },
      security: {
        audit: { active: true, cpuPercent: 2.1 },
        selinux: { mode: 'enforcing', denialsPerHour: 45 },
      },
    },
    snapshots: [{ id: '1', capturedAt: Date.parse('2026-07-15T11:00:00Z'), label: 'pre-profile' }],
    profileKey: 'balanced',
  });

  assert.match(markdown, /System Health Report/);
  assert.match(markdown, /Test CPU/);
  assert.match(markdown, /\[WARNING\] \*\*Swap pressure\*\*/);
  assert.match(markdown, /irq\/42-i2c/);
  assert.match(markdown, /org\.test\.App/);
  assert.match(markdown, /auditd: active/);
  assert.match(markdown, /SELinux: enforcing/);
  assert.match(markdown, /Apply zram VM tuning/);
});