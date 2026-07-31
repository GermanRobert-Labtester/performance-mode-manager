// Built-in automation presets: schedules, power, apps, idle, screen, network.

import {
  KNOWN_APP_TRIGGERS,
  type AutomationRule,
  type KnownAppTrigger,
} from './condition-types.js';

function appRule({
  id,
  executables,
  profileKey,
  priority = 70,
}: KnownAppTrigger & { readonly priority?: number }): AutomationRule {
  return {
    id: `app-${id}`,
    name: `${id} launch`,
    enabled: id === 'steam',
    priority,
    restoreOnExit: true,
    conditions: {
      op: 'and',
      clauses: [{ signal: 'app_running', executables }],
    },
    action: { type: 'applyProfile', params: { profileKey } },
  };
}

export const DEFAULT_AUTOMATION_RULES: readonly AutomationRule[] = Object.freeze([
  {
    id: 'schedule-work-hours',
    name: 'Work hours',
    enabled: true,
    priority: 40,
    conditions: {
      op: 'and',
      clauses: [
        { signal: 'time', startHour: 9, endHour: 17, days: [1, 2, 3, 4, 5] },
        { signal: 'power_source', source: 'ac' },
      ],
    },
    action: { type: 'applyProfile', params: { profileKey: 'balanced' } },
  },
  {
    id: 'schedule-gaming-evenings',
    name: 'Gaming evenings',
    enabled: false,
    priority: 55,
    conditions: {
      op: 'and',
      clauses: [
        { signal: 'time', startHour: 18, endHour: 23 },
        { signal: 'app_running', executables: ['steam', 'gamescope', 'lutris'] },
      ],
    },
    action: { type: 'applyProfile', params: { profileKey: 'extreme-performance' } },
  },
  {
    id: 'schedule-overnight-battery',
    name: 'Overnight battery saver',
    enabled: true,
    priority: 35,
    conditions: {
      op: 'and',
      clauses: [
        { signal: 'time', startHour: 23, endHour: 7 },
        { signal: 'power_source', source: 'battery' },
      ],
    },
    action: { type: 'applyProfile', params: { profileKey: 'extreme-power' } },
  },
  {
    id: 'power-ac-charging',
    name: 'AC / charging policy',
    enabled: true,
    priority: 30,
    conditions: {
      op: 'and',
      clauses: [{ signal: 'power_source', source: 'ac' }],
    },
    action: { type: 'applyProfile', params: { profileKey: 'balanced' } },
  },
  {
    id: 'power-on-battery',
    name: 'On battery policy',
    enabled: true,
    priority: 45,
    conditions: {
      op: 'and',
      clauses: [{ signal: 'power_source', source: 'battery' }],
    },
    action: { type: 'applyProfile', params: { profileKey: 'power-saver' } },
  },
  {
    id: 'power-low-battery',
    name: 'Low battery policy',
    enabled: true,
    priority: 65,
    conditions: {
      op: 'and',
      clauses: [{ signal: 'power_source', source: 'low_battery', lowBelowPercent: 20 }],
    },
    action: { type: 'applyProfile', params: { profileKey: 'extreme-power' } },
  },
  {
    id: 'battery-below-50',
    name: 'Battery below 50%',
    enabled: false,
    priority: 42,
    conditions: {
      op: 'and',
      clauses: [
        { signal: 'battery_percent', below: 50 },
        { signal: 'power_source', source: 'battery' },
      ],
    },
    action: { type: 'applyProfile', params: { profileKey: 'balanced' } },
  },
  {
    id: 'battery-below-30',
    name: 'Battery below 30%',
    enabled: true,
    priority: 50,
    conditions: {
      op: 'and',
      clauses: [
        { signal: 'battery_percent', below: 30 },
        { signal: 'power_source', source: 'battery' },
      ],
    },
    action: { type: 'applyProfile', params: { profileKey: 'power-saver' } },
  },
  {
    id: 'battery-below-15',
    name: 'Battery below 15%',
    enabled: true,
    priority: 60,
    conditions: {
      op: 'and',
      clauses: [
        { signal: 'battery_percent', below: 15 },
        { signal: 'power_source', source: 'battery' },
      ],
    },
    action: { type: 'applyProfile', params: { profileKey: 'extreme-power' } },
  },
  {
    id: 'thermal-cooldown',
    name: 'Thermal cooldown',
    enabled: true,
    priority: 80,
    conditions: {
      op: 'and',
      clauses: [{ signal: 'temperature', aboveC: 80 }],
    },
    action: { type: 'applyProfile', params: { profileKey: 'balanced' } },
  },
  {
    id: 'thermal-severe',
    name: 'Severe thermal throttle guard',
    enabled: true,
    priority: 90,
    conditions: {
      op: 'and',
      clauses: [{ signal: 'temperature', aboveC: 90 }],
    },
    action: { type: 'applyProfile', params: { profileKey: 'power-saver' } },
  },
  ...KNOWN_APP_TRIGGERS.map(app => appRule(app)),
  {
    id: 'idle-efficient',
    name: 'Idle efficiency',
    enabled: true,
    priority: 25,
    conditions: {
      op: 'and',
      clauses: [
        { signal: 'idle', seconds: 600 },
        { signal: 'screen', state: 'on' },
      ],
    },
    action: { type: 'applyProfile', params: { profileKey: 'power-saver' } },
  },
  {
    id: 'screen-off-saver',
    name: 'Display off saver',
    enabled: true,
    priority: 48,
    conditions: {
      op: 'and',
      clauses: [{ signal: 'screen', state: 'off' }],
    },
    action: { type: 'applyProfile', params: { profileKey: 'extreme-power' } },
  },
  {
    id: 'screen-locked-saver',
    name: 'Locked screen saver',
    enabled: true,
    priority: 46,
    conditions: {
      op: 'and',
      clauses: [{ signal: 'screen', state: 'locked' }],
    },
    action: { type: 'applyProfile', params: { profileKey: 'power-saver' } },
  },
  {
    id: 'screen-presentation',
    name: 'Presentation mode',
    enabled: false,
    priority: 52,
    conditions: {
      op: 'and',
      clauses: [{ signal: 'screen', state: 'presentation' }],
    },
    action: { type: 'applyProfile', params: { profileKey: 'balanced' } },
  },
  {
    id: 'network-metered',
    name: 'Metered network',
    enabled: true,
    priority: 38,
    conditions: {
      op: 'and',
      clauses: [{ signal: 'network', state: 'metered' }],
    },
    action: { type: 'applyProfile', params: { profileKey: 'power-saver' } },
  },
  {
    id: 'network-wifi-balanced',
    name: 'Wi-Fi balanced',
    enabled: false,
    priority: 20,
    conditions: {
      op: 'and',
      clauses: [{ signal: 'network', state: 'wifi' }],
    },
    action: { type: 'applyProfile', params: { profileKey: 'balanced' } },
  },
  {
    id: 'network-ethernet-performance',
    name: 'Ethernet performance',
    enabled: false,
    priority: 22,
    conditions: {
      op: 'and',
      clauses: [{ signal: 'network', state: 'ethernet' }],
    },
    action: { type: 'applyProfile', params: { profileKey: 'performance' } },
  },
  {
    id: 'network-offline',
    name: 'Offline efficiency',
    enabled: false,
    priority: 28,
    conditions: {
      op: 'and',
      clauses: [{ signal: 'network', state: 'offline' }],
    },
    action: { type: 'applyProfile', params: { profileKey: 'power-saver' } },
  },
  {
    id: 'compound-battery-hot',
    name: 'Battery + hot CPU',
    enabled: true,
    priority: 85,
    conditions: {
      op: 'and',
      clauses: [
        { signal: 'power_source', source: 'battery' },
        { signal: 'temperature', aboveC: 80 },
      ],
    },
    action: { type: 'applyProfile', params: { profileKey: 'extreme-power' } },
  },
]);
