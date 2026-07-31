import assert from 'node:assert/strict';
import test from 'node:test';

import {
  OptimizationLoopUI,
  parseAutomationResult,
  parseBisectPlan,
  parseOptimizationFix,
  parseOptimizationPreview,
} from '../branches/gui/gui-optimization-loop.js';

test('optimization renderer validates fixes and dry-run plan display data', () => {
  assert.deepEqual(parseOptimizationFix({
    type: 'applyProfile',
    params: { profileKey: 'balanced' },
  }), { type: 'applyProfile', params: { profileKey: 'balanced' } });
  assert.equal(parseOptimizationFix({ type: '../bad', params: {} }), null);
  assert.equal(parseOptimizationFix({ type: 'applyProfile', params: new Date() }), null);

  const preview = parseOptimizationPreview({
    ok: true,
    plan: {
      summary: '1 command',
      commands: [{ kind: 'profile', command: 'applyProfile(balanced)' }, { command: null }],
      affectedServices: ['power-profiles-daemon'],
      rollbackPlan: [{ action: 'restore', target: 'profile' }],
      explanation: { summary: 'Safe preview', warnings: ['Requires confirmation', 17] },
    },
  });
  assert.equal(preview.ok, true);
  assert.equal(preview.plan?.commands.length, 1);
  assert.deepEqual(preview.plan?.warnings, ['Requires confirmation']);
});

test('optimization renderer validates automation and preserves bounded bisect state', () => {
  const automation = parseAutomationResult({
    automation: {
      fired: [{}, {}],
      primary: {
        action: { type: 'applyProfile', params: { profileKey: 'power-saver' } },
        rule: { id: 'battery-saver' },
        reason: 'On battery',
      },
    },
  });
  assert.equal(automation.firedCount, 2);
  assert.equal(automation.primary?.ruleId, 'battery-saver');

  const plan = parseBisectPlan({
    ok: true,
    candidates: [{ id: 'a', timestamp: 1, undo: { type: 'restore' } }],
    midpoint: 0,
    next: { id: 'a', timestamp: 1 },
    remaining: 1,
  });
  assert.ok(plan);
  assert.equal(plan.nextLabel, 'a');
  assert.ok(Array.isArray(plan.raw.candidates));
});

type FakeListener = (event: { target?: unknown; key?: string; preventDefault?: () => void }) => void;

class FakeButton {
  readonly listeners = new Map<string, FakeListener[]>();
  focusCount = 0;

  addEventListener(type: string, listener: FakeListener): void {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  focus(): void {
    this.focusCount += 1;
  }
}

class FakeDialog {
  readonly listeners = new Map<string, FakeListener[]>();
  readonly primary: FakeButton;
  readonly first: FakeButton;

  constructor(primary: FakeButton, first: FakeButton) {
    this.primary = primary;
    this.first = first;
  }

  addEventListener(type: string, listener: FakeListener): void {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: string, listener: FakeListener): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter(item => item !== listener));
  }

  querySelector(selector: string): FakeButton | null {
    if (selector === '[data-opt-primary]') return this.primary;
    if (selector === 'button') return this.first;
    return null;
  }
}

class FakeOverlay {
  className = '';
  innerHTML = '';
  removed = false;
  readonly cancel = new FakeButton();
  readonly apply = new FakeButton();
  readonly primary = new FakeButton();
  readonly dialog = new FakeDialog(this.primary, this.cancel);
  readonly listeners = new Map<string, FakeListener[]>();

  addEventListener(type: string, listener: FakeListener): void {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  querySelector(selector: string): FakeDialog | FakeButton | null {
    if (selector === '.confirm-dialog') return this.dialog;
    if (selector === '[data-opt-cancel]') return this.cancel;
    if (selector === '[data-opt-apply]') return this.apply;
    if (selector === '[data-opt-primary]') return this.primary;
    return null;
  }

  emitBackdropClick(): void {
    for (const listener of this.listeners.get('click') ?? []) listener({ target: this });
  }

  remove(): void {
    this.removed = true;
  }
}

class FakeDocument {
  activeElement = null;
  lastOverlay: FakeOverlay | null = null;
  readonly body = { appendChild: (_node: unknown): void => {} };

  createElement(): FakeOverlay {
    const overlay = new FakeOverlay();
    this.lastOverlay = overlay;
    return overlay;
  }
}

function createUi(): OptimizationLoopUI {
  return new OptimizationLoopUI({
    api: {
      optimizationLoopPreview: async () => ({ ok: false }),
      optimizationLoopApply: async () => ({ success: true }),
      optimizationLoopBisectAdvance: async () => ({ ok: false }),
    },
    notify: () => {},
  });
}

test('optimization dry-run backdrop dismissal resolves the awaiting promise', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const fakeDocument = new FakeDocument();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument });
  try {
    const pending = createUi().showDryRunModal({
      ok: true,
      plan: { summary: 'safe', commands: [], affectedServices: [], rollbackPlan: [], explanation: {} },
    }, { type: 'applyProfile', params: { profileKey: 'balanced' } });
    fakeDocument.lastOverlay?.emitBackdropClick();
    assert.deepEqual(await pending, { applied: false });
    assert.equal(fakeDocument.lastOverlay?.removed, true);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('optimization automation modal keeps focus on its primary action', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const fakeDocument = new FakeDocument();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument });
  try {
    const pending = createUi().showAutomationModal({
      action: { type: 'applyProfile', params: { profileKey: 'balanced' } },
      ruleId: 'battery-saver',
      reason: 'On battery',
    });
    assert.equal(fakeDocument.lastOverlay?.primary.focusCount, 1);
    assert.equal(fakeDocument.lastOverlay?.cancel.focusCount, 0);
    fakeDocument.lastOverlay?.emitBackdropClick();
    assert.deepEqual(await pending, { applied: false });
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
