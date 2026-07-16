// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseAuditdActive,
  parseAuditdProcessStats,
  countSelinuxDenials,
  classifyAuditOverhead,
  classifySelinuxOverhead,
  parseSelinuxEnforce,
} from '../branches/shared/monitoring/security-performance-intelligence.js';

const AUDIT_STATUS = `● auditd.service - Security Auditing Service
   Active: active (running)
   Loaded: loaded; enabled`;

test('parseAuditdActive detects running enabled auditd', () => {
  const parsed = parseAuditdActive(AUDIT_STATUS);
  assert.equal(parsed.active, true);
  assert.equal(parsed.enabled, true);
});

test('parseAuditdProcessStats reads ps output', () => {
  const stats = parseAuditdProcessStats('%CPU=3.5 %MEM=0.2');
  assert.equal(stats.cpuPercent, 3.5);
  assert.equal(stats.memPercent, 0.2);
});

test('countSelinuxDenials counts AVC lines and normalizes per hour', () => {
  const journal = [
    'type=AVC msg=audit(1): avc: denied { read }',
    'type=AVC msg=audit(2): avc: denied { write }',
    'unrelated line',
  ].join('\n');
  const counts = countSelinuxDenials(journal, 60);
  assert.equal(counts.denials, 2);
  assert.equal(counts.perHour, 2);
});

test('classifyAuditOverhead escalates with CPU usage', () => {
  assert.equal(classifyAuditOverhead({ active: false }).level, 'ok');
  assert.equal(classifyAuditOverhead({ active: true, cpuPercent: 6 }).level, 'warning');
  assert.equal(classifyAuditOverhead({ active: true, cpuPercent: 2.5 }).level, 'info');
});

test('classifySelinuxOverhead suggests policy tuning not disable', () => {
  const high = classifySelinuxOverhead({ denialsPerHour: 200, enforcing: true });
  assert.equal(high.level, 'warning');
  assert.ok(high.suggestions.some(s => /audit2allow|policy/i.test(s)));
  const permissive = classifySelinuxOverhead({ denialsPerHour: 0, enforcing: false });
  assert.equal(permissive.level, 'info');
});

test('parseSelinuxEnforce maps enforce file values', () => {
  assert.equal(parseSelinuxEnforce('1\n'), 'enforcing');
  assert.equal(parseSelinuxEnforce('0'), 'permissive');
  assert.equal(parseSelinuxEnforce(''), 'unknown');
});