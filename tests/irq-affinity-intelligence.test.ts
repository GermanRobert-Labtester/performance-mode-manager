// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInterrupts, validAffinityList } from '../branches/shared/monitoring/irq-affinity-intelligence.js';
test('IRQ parser groups device classes and validates affinity lists', () => {
  assert.equal(parseInterrupts(' CPU0 CPU1\n 42: 1 2 PCI-MSI nvme0q0\n').irqs[0].kind, 'nvme');
  assert.equal(validAffinityList('2-7'), true); assert.equal(validAffinityList(''), false);
});
