// Automation condition signals and operators.

export const SIGNALS = Object.freeze([
  'time',
  'power_source',
  'battery_percent',
  'temperature',
  'app_running',
  'idle',
  'screen',
  'network',
]);

export const POWER_SOURCES = Object.freeze(['ac', 'battery', 'low_battery']);

export const SCREEN_STATES = Object.freeze(['on', 'off', 'locked', 'presentation']);

export const NETWORK_STATES = Object.freeze(['wifi', 'ethernet', 'metered', 'offline']);

export const LOGICAL_OPS = Object.freeze(['and', 'or']);

export const KNOWN_APP_TRIGGERS = Object.freeze([
  { id: 'steam', executables: ['steam', 'steamwebhelper'], profileKey: 'extreme-performance' },
  { id: 'blender', executables: ['blender'], profileKey: 'performance' },
  { id: 'obs', executables: ['obs', 'obs-studio'], profileKey: 'performance' },
  { id: 'ide', executables: ['code', 'cursor', 'idea', 'pycharm', 'webstorm', 'goland', 'fleet'], profileKey: 'performance' },
]);

export function describeClause(clause) {
  if (!clause || typeof clause !== 'object') return 'invalid';
  switch (clause.signal) {
    case 'time':
      return `time ${clause.startHour ?? 0}-${clause.endHour ?? 24}`;
    case 'power_source':
      return `power ${clause.source ?? '?'}`;
    case 'battery_percent':
      return `battery < ${clause.below ?? '?'}%`;
    case 'temperature':
      return `temp > ${clause.aboveC ?? '?'}°C`;
    case 'app_running':
      return `app ${clause.executable ?? clause.app ?? '?'}`;
    case 'idle':
      return `idle ≥ ${clause.seconds ?? '?'}s`;
    case 'screen':
      return `screen ${clause.state ?? '?'}`;
    case 'network':
      return `network ${clause.state ?? '?'}`;
    default:
      return clause.signal ?? 'unknown';
  }
}