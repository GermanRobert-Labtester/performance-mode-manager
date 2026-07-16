// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import os from 'os';
import path from 'path';
import fs from 'fs/promises';

import { parseNaturalLanguage } from '../branches/shared/qol/nl-command-parser.js';
import {
  NAMED_PROFILES,
  resolveNamedProfile,
  compareToBaseline,
  listNamedProfiles,
} from '../branches/shared/qol/named-profiles.js';
import { GLOSSARY, lookupGlossary, formatTooltip, searchGlossary } from '../branches/shared/qol/glossary.js';
import { similarityScore, findSimilarUsers, suggestCommunityOptimisations } from '../branches/shared/qol/hardware-similarity.js';
import {
  exportSessionMarkdown,
  exportSessionJson,
  exportSessionHtml,
} from '../branches/shared/qol/session-export.js';
import { recommendProfile, detectHardware } from '../branches/shared/qol/first-run-wizard.js';
import { UndoService } from '../branches/shared/qol/undo-service.js';
import { ActionLogService } from '../branches/shared/audit/action-log-service.js';
import { JsonDb } from '../branches/shared/storage/json-db.js';
import { MockKernelInterface } from '../branches/shared/testing/kernel-interface.js';
import { actionById } from '../branches/shared/ui/action-registry.js';

test('NL parser suggests thermal actions for "my cpu is hot"', () => {
  const result = parseNaturalLanguage('my cpu is hot');
  assert.ok(result.tokens.includes('cpu') || result.tokens.includes('hot'));
  assert.ok(result.suggestions.length >= 1);
  assert.ok(
    result.matches.some(m => m.actionId === 'nav.diagnostics' || m.actionId === 'nav.amd' || m.actionId === 'nav.codex')
    || result.suggestions.some(s => /thermal|EPP|throttl/i.test(s.reason))
  );
});

test('NL parser suggests boot actions for "boot is slow"', () => {
  const result = parseNaturalLanguage('boot is slow');
  assert.ok(result.suggestions.some(s => /systemd-analyze|boot|snapshot/i.test(s.reason)));
});

test('NL parser empty query returns neutral matches', () => {
  const result = parseNaturalLanguage('');
  assert.equal(result.suggestions.length, 0);
  assert.ok(Array.isArray(result.matches));
});

test('named profiles include Battery Save, Gaming, Audio, Compile, Presentation', () => {
  const ids = listNamedProfiles().map(p => p.id);
  for (const need of ['battery-save', 'gaming', 'audio-production', 'compile-farm', 'presentation-mode']) {
    assert.ok(ids.includes(need), `missing ${need}`);
  }
  const gaming = resolveNamedProfile('gaming');
  assert.equal(gaming.label, 'Gaming');
  assert.ok(gaming.profile.settings.swappiness === 30 || gaming.settings.swappiness === 30);
  assert.equal(resolveNamedProfile('nope'), null);
});

test('compareToBaseline detects improvement', () => {
  const named = { ...NAMED_PROFILES.gaming, baseline: { bootTimeMs: 10000, psiCpu: 2 } };
  const cmp = compareToBaseline(named, { bootTimeMs: 8000, psiCpu: 1 });
  assert.ok(cmp.deltas.bootTimePct < 0);
  assert.equal(cmp.improved, true);
});

test('glossary lookup and tooltip for vm.swappiness', () => {
  const entry = lookupGlossary('vm.swappiness');
  assert.ok(entry);
  assert.match(entry.safeRange, /100/);
  const tip = formatTooltip('vm.swappiness', {
    currentValue: '60',
    recommended: '10',
    reason: 'Reduce swap thrashing on 32GB RAM',
  });
  assert.equal(tip.available, true);
  assert.match(tip.text, /Swappiness/);
  assert.match(tip.text, /Current: 60/);
  assert.ok(searchGlossary('swappiness').length >= 1);
  assert.ok(Object.keys(GLOSSARY).length >= 8);
  assert.equal(lookupGlossary('not.real'), null);
});

test('hardware similarity scores and community suggestions', () => {
  const local = { cpuFamily: 'AMD Ryzen', cores: 16, ramGb: 32, storage: 'nvme' };
  const remote = { cpuFamily: 'AMD Ryzen', cores: 16, ramGb: 32, storage: 'nvme' };
  assert.equal(similarityScore(local, remote), 100);
  assert.ok(similarityScore(local, { cpuFamily: 'Intel Core', cores: 4, ramGb: 8, storage: 'hdd' }) < 50);

  const found = findSimilarUsers(local, undefined, { threshold: 50 });
  assert.ok(found.matchCount > 0);
  assert.match(found.summary, /match/i);

  const suggestions = suggestCommunityOptimisations(local);
  assert.ok(suggestions.suggestions.length >= 0);
  assert.ok(suggestions.similar);
});

test('session export formats markdown json html', async () => {
  const data = {
    exportedAt: '2026-07-16T00:00:00.000Z',
    actions: [{
      timestamp: Date.now(),
      actionType: 'action.set_swappiness',
      target: 'vm.swappiness',
      verificationBadge: 'verified',
      outcome: 'success',
    }],
    issueCount: 0,
    benchmarks: [{ name: 'boot', value: '4.2s', series: [1, 2, 3, 2, 4] }],
    panelsViewed: ['monitor'],
  };
  const md = exportSessionMarkdown(data);
  assert.match(md, /Session Report/);
  assert.match(md, /set_swappiness/);
  const json = JSON.parse(exportSessionJson(data));
  assert.equal(json.actions.length, 1);
  const html = exportSessionHtml(data);
  assert.match(html, /<!DOCTYPE html>/);
  assert.match(html, /set_swappiness/);
  assert.ok(!html.includes('<script>')); // no external deps / XSS via script tags from us
});

test('recommendProfile maps workloads', () => {
  assert.equal(recommendProfile({ workload: 'laptop', risk: 'conservative' })?.id, 'battery-save');
  assert.equal(recommendProfile({ workload: 'audio', risk: 'balanced' })?.id, 'audio-production');
  assert.equal(recommendProfile({ workload: 'desktop', risk: 'aggressive' })?.id, 'gaming');
});

test('detectHardware returns cpu/ram shape', async () => {
  const hw = await detectHardware();
  assert.ok(hw.cores >= 1);
  assert.ok(hw.ramGb >= 0);
  assert.ok(hw.cpuModel);
});

test('undo service reverts using pre-snapshot', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pmm-undo-'));
  const db = new JsonDb({
    dir,
    tables: { action_log: [], system_snapshots: [], pending_verifications: [], privilege_audit: [], agent_sessions: [], session_events: [] },
  });
  const log = new ActionLogService({ db });
  const kernel = new MockKernelInterface({ sysctl: { 'vm.swappiness': '10' } });
  await log.append({
    actionType: 'action.set_swappiness',
    target: 'vm.swappiness',
    outcome: 'success',
    preSnapshot: { values: { 'vm.swappiness': '60' } },
    verificationBadge: 'verified',
  });
  const undo = new UndoService({ log, kernel, snapshots: { captureState: async () => ({}) } });
  const result = await undo.undoLast();
  assert.equal(result.success, true);
  assert.equal(kernel.sysctl['vm.swappiness'], '60');
});

test('registry includes QOL actions used by NL parser', () => {
  for (const id of [
    'history.open', 'diff.open', 'wizard.open', 'export.session',
    'profile.quickSwitch', 'undo.last', 'glossary.open',
  ]) {
    assert.ok(actionById(id), `missing registry action ${id}`);
  }
});
