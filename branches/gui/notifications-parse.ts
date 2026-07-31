import { t } from './i18n.js';
import { trapFocus } from './a11y.js';
import { storageParse, storageSetJson } from './storage.js';
import { warn as logWarn } from './log.js';

export const STORAGE_KEY = 'notificationPreferences';
export const HISTORY_KEY = 'notificationHistory';
export const MAX_HISTORY = 100;
const DEFAULTS = { doNotDisturb: false, maxVisible: 3, duration: 5500 } as const;
export const ICONS = { success: '✓', error: '!', warning: '⚠', info: 'i' } as const;
export const TYPE_KEYS = { success: 'notificationSuccess', error: 'notificationError', warning: 'notificationWarning', info: 'notificationInfo' } as const;

export type NotificationType = keyof typeof ICONS;

export interface NotificationPreferences {
  doNotDisturb: boolean;
  maxVisible: 1 | 2 | 3 | 4 | 5;
  duration: 3000 | 5500 | 8000 | 10000;
}

interface NotificationAction {
  label: string;
  onClick?: () => void;
}

export interface NotificationItem {
  id: number;
  message: string;
  type: NotificationType;
  timestamp: number;
  groupKey: string;
  actions: NotificationAction[];
  persistent: boolean;
  count: number;
  element?: HTMLElement | null;
  timer?: ReturnType<typeof setTimeout> | null;
}

export interface NotificationOptions {
  groupKey?: string;
  actions?: readonly NotificationAction[];
  persistent?: boolean;
}

interface DndApi {
  setDoNotDisturb(value: boolean): Promise<unknown>;
}

const MAX_VISIBLE_VALUES = new Set<number>([1, 2, 3, 4, 5]);
const DURATION_VALUES = new Set<number>([3000, 5500, 8000, 10000]);
const NOTIFICATION_TYPES = new Set<string>(['success', 'error', 'warning', 'info']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isMaxVisible(value: unknown): value is 1 | 2 | 3 | 4 | 5 {
  return typeof value === 'number' && MAX_VISIBLE_VALUES.has(value);
}

function isDuration(value: unknown): value is NotificationPreferences['duration'] {
  return typeof value === 'number' && DURATION_VALUES.has(value);
}

export function isDndApi(value: unknown): value is DndApi {
  return isRecord(value) && typeof value.setDoNotDisturb === 'function';
}

export function isNotificationType(value: unknown): value is NotificationType {
  return typeof value === 'string' && NOTIFICATION_TYPES.has(value);
}

export function parseActions(value: unknown): NotificationAction[] {
  if (!Array.isArray(value)) return [];
  const actions: NotificationAction[] = [];
  for (const action of value) {
    if (!isRecord(action) || typeof action.label !== 'string') continue;
    const onClick = action.onClick;
    actions.push({
      label: action.label,
      ...(typeof onClick === 'function'
        ? { onClick: () => { Reflect.apply(onClick, action, []); } }
        : {}),
    });
  }
  return actions;
}

export function load(key: string, fallback: unknown): unknown {
  return storageParse(key, fallback);
}

export function loadPreferences(): NotificationPreferences {
  const saved = load(STORAGE_KEY, {});
  const record = isRecord(saved) ? saved : {};
  return {
    doNotDisturb: typeof record.doNotDisturb === 'boolean' ? record.doNotDisturb : DEFAULTS.doNotDisturb,
    maxVisible: isMaxVisible(record.maxVisible) ? record.maxVisible : DEFAULTS.maxVisible,
    duration: isDuration(record.duration) ? record.duration : DEFAULTS.duration,
  };
}

function positiveSafeInt(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : fallback;
}

function finiteTimestamp(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function parseHistoryItem(raw: unknown, index: number): NotificationItem | null {
  if (!isRecord(raw) || typeof raw.message !== 'string') return null;
  const type = isNotificationType(raw.type) ? raw.type : 'info';
  return {
    id: positiveSafeInt(raw.id, index + 1),
    message: raw.message,
    type,
    timestamp: finiteTimestamp(raw.timestamp),
    groupKey: typeof raw.groupKey === 'string' ? raw.groupKey : `${type}:${raw.message}`,
    actions: parseActions(raw.actions),
    persistent: raw.persistent === true,
    count: positiveSafeInt(raw.count, 1),
  };
}

export function parseHistory(value: unknown): NotificationItem[] {
  if (!Array.isArray(value)) return [];
  const history: NotificationItem[] = [];
  for (const raw of value) {
    const item = parseHistoryItem(raw, history.length);
    if (!item) continue;
    history.push(item);
    if (history.length >= MAX_HISTORY) break;
  }
  return history;
}
