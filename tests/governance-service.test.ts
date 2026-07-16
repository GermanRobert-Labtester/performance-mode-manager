// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import { GovernanceService } from '../branches/shared/monitoring/governance-service.js';

test('getGovernanceSnapshot returns structured process, flatpak, and security data', async () => {
  const service = new GovernanceService();
  const snapshot = await service.getGovernanceSnapshot();
  assert.ok(snapshot.timestamp > 0);
  assert.ok(Array.isArray(snapshot.processes?.ranked));
  assert.ok(Array.isArray(snapshot.flatpak?.installed));
  assert.ok(Array.isArray(snapshot.flatpak?.running));
  assert.ok(snapshot.security?.audit);
  assert.ok(snapshot.security?.selinux);
});

test('getProcessImpactRanking marks hidden-tax candidates when score is high', async () => {
  const service = new GovernanceService();
  const ranking = await service.getProcessImpactRanking({ limit: 5 });
  for (const proc of ranking.ranked) {
    assert.ok(Number.isFinite(proc.impactScore));
    if (proc.hiddenTax) {
      assert.ok(proc.cpu <= 5);
      assert.ok(proc.impactScore >= 25);
    }
  }
});