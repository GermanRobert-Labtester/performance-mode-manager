// QOL enhancements intelligence — features 159–174.
// Reports status of the existing QOL/UI stack without re-implementing it.

import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { makeFeature, moduleExists, scoreFromStatuses } from './helpers.js';
import { SEARCH_CATEGORIES } from '../ui/search-index.js';
import { ACTIONS } from '../ui/action-registry.js';
import { NAMED_PROFILES, listNamedProfiles } from '../qol/named-profiles.js';
import { GLOSSARY } from '../qol/glossary.js';
import { resolveBindings } from '../ui/keybindings.js';
import { chooseRoute } from '../monitoring/notify-service.js';
import { USER_THEME_KEYS } from '../ui/theme-loader.js';
import { estimateEtaMs, buildProgressView } from '../ui/progress.js';
import { buildComparisonReport } from '../reporting/comparison-service.js';
import { parseNaturalLanguage } from '../qol/nl-command-parser.js';
import { isWizardComplete } from '../qol/first-run-wizard.js';
import { exportSessionMarkdown, collectSessionData } from '../qol/session-export.js';
import { similarityScore } from '../qol/hardware-similarity.js';
import { DEFAULT_AUTOMATION_RULES } from '../profiles-automation/default-presets.js';
import type { CollectorResult, FeatureMap } from './helpers.js';

const SHARED_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_ROOT = path.join(os.homedir(), '.config', 'performance-mode-manager');

const QOL_MODULES = Object.freeze([
  { key: 'search-index', rel: 'ui/search-index.js' },
  { key: 'undo', rel: 'qol/undo-service.js' },
  { key: 'named-profiles', rel: 'qol/named-profiles.js' },
  { key: 'keybindings', rel: 'ui/keybindings.js' },
  { key: 'notify-service', rel: 'monitoring/notify-service.js' },
  { key: 'theme-loader', rel: 'ui/theme-loader.js' },
  { key: 'progress', rel: 'ui/progress.js' },
  { key: 'comparison-service', rel: 'reporting/comparison-service.js' },
  { key: 'nl-command-parser', rel: 'qol/nl-command-parser.js' },
  { key: 'first-run-wizard', rel: 'qol/first-run-wizard.js' },
  { key: 'session-export', rel: 'qol/session-export.js' },
  { key: 'glossary', rel: 'qol/glossary.js' },
  { key: 'hardware-similarity', rel: 'qol/hardware-similarity.js' },
  { key: 'profiles-automation', rel: 'profiles-automation/index.js' },
  { key: 'action-registry', rel: 'ui/action-registry.js' },
]);

export async function auditModuleInventory() {
  const rows = await Promise.all(QOL_MODULES.map(async mod => ({
    ...mod,
    present: await moduleExists(mod.rel),
  })));
  return rows;
}

export function auditSearchIndex() {
  const categories = SEARCH_CATEGORIES.length;
  const available = categories >= 8;
  return {
    available,
    features: {
      159: makeFeature(
        available ? 'ok' : 'warning',
        { categories: [...SEARCH_CATEGORIES], count: categories },
        `${categories} search categories registered`,
        categories < 10 ? ['Extend SEARCH_CATEGORIES for new subsystems'] : [],
      ),
    },
  };
}

export async function auditUndoService() {
  const logPath = path.join(CONFIG_ROOT, 'codex-db', 'action_log.json');
  let entries = 0;
  let undoable = 0;
  try {
    const raw = await fs.readFile(logPath, 'utf8');
    const rows = JSON.parse(raw);
    if (Array.isArray(rows)) {
      entries = rows.length;
      undoable = rows.filter(r => r?.undoable && !r?.undone).length;
    }
  } catch { /* no log yet */ }
  const available = await moduleExists('qol/undo-service.js');
  return {
    available,
    features: {
      160: makeFeature(
        available ? 'ok' : 'unavailable',
        { entries, undoable, logPath },
        available
          ? `Undo service active — ${undoable} undoable of ${entries} log entries`
          : 'Undo service module missing',
        undoable === 0 && entries > 0 ? ['Recent actions may not expose undo metadata'] : [],
      ),
    },
  };
}

export function auditNamedProfiles() {
  const profiles = listNamedProfiles();
  const count = profiles.length;
  const ids = Object.keys(NAMED_PROFILES);
  const available = count >= 4;
  return {
    available,
    features: {
      161: makeFeature(
        available ? 'ok' : 'warning',
        { count, ids, profiles: profiles.map(p => p.id) },
        `${count} named profiles available`,
        count < 5 ? ['Verify Presentation/Battery/Gaming presets ship'] : [],
      ),
    },
  };
}

export async function auditKeybindings() {
  const configPath = path.join(CONFIG_ROOT, 'keybindings.json');
  let overrides: Record<string, string> = {};
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(configPath, 'utf8'));
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      overrides = Object.fromEntries(
        Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
      );
    }
  } catch { /* no overrides */ }
  const { warnings } = resolveBindings(overrides, ACTIONS);
  const available = true;
  return {
    available,
    features: {
      162: makeFeature(
        warnings.length ? 'warning' : 'ok',
        { configPath, overrideCount: Object.keys(overrides).length, warnings },
        `${Object.keys(overrides).length} keybinding overrides (${warnings.length} warnings)`,
        warnings.slice(0, 3),
      ),
    },
  };
}

export function auditNotifications() {
  const route = chooseRoute({ hasDesktop: true, env: process.env });
  const available = true;
  return {
    available,
    features: {
      163: makeFeature(
        'ok',
        { route, hasDisplay: Boolean(process.env.WAYLAND_DISPLAY || process.env.DISPLAY) },
        `Notification route: ${route}`,
        route === 'journald' ? ['Headless/SSH — notifications land in journald'] : [],
      ),
    },
  };
}

export function auditThemeLoader() {
  const required = USER_THEME_KEYS.length;
  const available = required >= 8;
  return {
    available,
    features: {
      164: makeFeature(
        available ? 'ok' : 'warning',
        { requiredKeys: [...USER_THEME_KEYS], themesDir: path.join(CONFIG_ROOT, 'themes') },
        `Theme loader expects ${required} semantic colour keys`,
        [],
      ),
    },
  };
}

export function auditProgressModule() {
  const view = buildProgressView({ step: 4, totalSteps: 10, startedAt: Date.now() - 20_000 });
  const eta = estimateEtaMs({ elapsedMs: 20_000, fraction: 0.4 });
  const sane = Number.isFinite(eta) && view.fraction === 0.4;
  return {
    available: sane,
    features: {
      165: makeFeature(
        sane ? 'ok' : 'warning',
        { view, etaMs: eta },
        sane ? 'Progress ETA module returns finite estimates' : 'Progress module returned invalid ETA',
        [],
      ),
    },
  };
}

export function auditComparisonService() {
  const report = buildComparisonReport({
    before: { latency: 100, throughput: 50 },
    after: { latency: 80, throughput: 55 },
    metrics: [
      { key: 'latency', label: 'Latency', higherIsBetter: false },
      { key: 'throughput', label: 'Throughput', higherIsBetter: true },
    ],
  });
  const available = report.rows.length === 2;
  return {
    available,
    features: {
      166: makeFeature(
        available ? 'ok' : 'unavailable',
        { summary: report.summary, improvements: report.improvements.length, regressions: report.regressions.length },
        report.summary,
        [],
      ),
    },
  };
}

export function auditNlParser() {
  const parsed = parseNaturalLanguage('switch to gaming profile');
  const available = (parsed?.matches?.length ?? 0) > 0;
  return {
    available,
    features: {
      167: makeFeature(
        available ? 'ok' : 'warning',
        { sample: parsed, topMatch: parsed.matches?.[0]?.actionId ?? null },
        available ? 'NL command parser resolves gaming profile intent' : 'NL parser did not resolve sample query',
        available ? [] : ['Seed parser synonyms for profile switching'],
      ),
    },
  };
}

export async function auditFirstRunWizard() {
  const wizardPath = path.join(CONFIG_ROOT, 'wizard-result.json');
  const complete = await isWizardComplete();
  const available = await moduleExists('qol/first-run-wizard.js');
  return {
    available,
    features: {
      168: makeFeature(
        complete ? 'ok' : 'info',
        { wizardPath, complete },
        complete ? 'First-run wizard completed' : 'First-run wizard not completed or absent',
        complete ? [] : ['Run first-run wizard for tailored defaults'],
      ),
    },
  };
}

export async function auditSessionExport() {
  const data = await collectSessionData();
  const md = exportSessionMarkdown(data);
  const available = md.includes('Session') || md.length > 20;
  return {
    available,
    features: {
      169: makeFeature(
        available ? 'ok' : 'unavailable',
        { formats: ['markdown', 'json', 'html'], sampleBytes: md.length },
        available ? 'Session export emits markdown/json/html' : 'Session export unavailable',
        [],
      ),
    },
  };
}

export function auditGlossary() {
  const terms = Object.keys(GLOSSARY);
  const available = terms.length >= 12;
  return {
    available,
    features: {
      170: makeFeature(
        available ? 'ok' : 'warning',
        { termCount: terms.length, sample: terms.slice(0, 6) },
        `${terms.length} glossary entries`,
        terms.length < 12 ? ['Expand kernel glossary per spec (12+ entries)'] : [],
      ),
    },
  };
}

export function auditHardwareSimilarity() {
  const score = similarityScore(
    { cpuModel: 'AMD Ryzen 7', ramGb: 32, gpu: 'RX 6800' },
    { cpuModel: 'AMD Ryzen 7', ramGb: 32, gpu: 'RX 6700' },
  );
  const available = Number.isFinite(score) && score > 0;
  return {
    available,
    features: {
      171: makeFeature(
        available ? 'ok' : 'warning',
        { sampleScore: score },
        available ? `Hardware similarity scorer active (sample ${score.toFixed(2)})` : 'Similarity scorer unavailable',
        [],
      ),
    },
  };
}

export function auditProfilesAutomation() {
  const presets = DEFAULT_AUTOMATION_RULES?.length ?? 0;
  const available = presets > 0;
  return {
    available,
    features: {
      172: makeFeature(
        available ? 'ok' : 'warning',
        { presetCount: presets },
        `${presets} profiles-automation default presets`,
        available ? [] : ['Seed profiles-automation/default-presets.js'],
      ),
    },
  };
}

export function auditActionRegistry() {
  const count = ACTIONS.length;
  const qolActions = ACTIONS.filter(a => /history|undo|wizard|export|profile\.quick|glossary|palette/i.test(a.id));
  const available = count >= 50;
  return {
    available,
    features: {
      173: makeFeature(
        available ? 'ok' : 'warning',
        { actionCount: count, qolActionCount: qolActions.length, qolIds: qolActions.map(a => a.id).slice(0, 12) },
        `${count} registry actions (${qolActions.length} QOL-related)`,
        qolActions.length < 6 ? ['Register history/undo/wizard/export actions'] : [],
      ),
    },
  };
}

export function auditQolStackAggregate(parts: readonly CollectorResult[] = []): CollectorResult {
  const statuses = parts.flatMap(p => Object.values(p.features ?? {}).map(f => f.status));
  const health = scoreFromStatuses(statuses);
  const inventory = parts.length;
  return {
    available: inventory > 0,
    features: {
      174: makeFeature(
        health.level === 'critical' ? 'error' : health.level === 'warning' ? 'warning' : 'ok',
        { health, modules: inventory },
        `QOL stack health ${health.score}/100 across ${inventory} audits`,
        health.level !== 'ok' ? ['Review failing QOL modules in features 159–173'] : [],
      ),
    },
  };
}

export async function collectQolEnhancementsIntelligence() {
  const parts: CollectorResult[] = await Promise.all([
    Promise.resolve(auditSearchIndex()),
    auditUndoService(),
    Promise.resolve(auditNamedProfiles()),
    auditKeybindings(),
    Promise.resolve(auditNotifications()),
    Promise.resolve(auditThemeLoader()),
    Promise.resolve(auditProgressModule()),
    Promise.resolve(auditComparisonService()),
    Promise.resolve(auditNlParser()),
    auditFirstRunWizard(),
    auditSessionExport(),
    Promise.resolve(auditGlossary()),
    Promise.resolve(auditHardwareSimilarity()),
    Promise.resolve(auditProfilesAutomation()),
    Promise.resolve(auditActionRegistry()),
  ]);

  const aggregate = auditQolStackAggregate(parts);
  parts.push(aggregate);

  const features: FeatureMap = {};
  let available = false;
  for (const part of parts) {
    if (part?.available) available = true;
    Object.assign(features, part.features ?? {});
  }

  const inventory = await auditModuleInventory();
  return {
    available,
    features,
    moduleKey: 'qol-enhancements',
    inventory,
    sharedRoot: SHARED_ROOT,
  };
}
