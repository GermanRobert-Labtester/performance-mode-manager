import type { ActionLogInput } from '../audit/action-log-service.js';

export interface UndoKernel {
  readSysctl(key: string): Promise<string>;
  writeSysctl(key: string, value: unknown): unknown | Promise<unknown>;
}

export interface UndoLogEntry {
  readonly id: string;
  readonly actionType: string;
  readonly target?: unknown;
  readonly newValue?: unknown;
  readonly outcome: string;
  readonly rollbackApplied: boolean;
  readonly preSnapshot: unknown;
  readonly postSnapshot: unknown;
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly verification?: unknown;
  readonly verificationBadge?: string;
}

export interface UndoLog {
  list(options?: { readonly limit?: number }): Promise<UndoLogEntry[]>;
  get(id: string): Promise<UndoLogEntry | null>;
  update(id: string, patch: Readonly<Partial<ActionLogInput>>): Promise<UndoLogEntry | null>;
  undoableEntries(options?: { readonly limit?: number }): Promise<UndoLogEntry[]>;
}
