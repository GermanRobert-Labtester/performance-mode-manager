// udev-rules intelligence — features 71–80.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectUdevRulesIntelligence() {
  try {
  const rules = await cmd('find', ['/etc/udev/rules.d', '/usr/lib/udev/rules.d', '/lib/udev/rules.d', '-name', '*.rules'], 6_000);
  const udevadm = await cmd('udevadm', ['info', '--version'], 3_000);
  const journal = await cmd('journalctl', ['-b', '--no-pager', '-u', 'systemd-udevd', '-n', '40'], 8_000);
  const lines = (journal ?? '').split('\n').filter(Boolean);
  const ruleFiles = (rules ?? '').split('\n').filter(Boolean);
  const custom = ruleFiles.filter(p => p.includes('/etc/udev/'));
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[71] = guidanceFeature('info', { customRules: custom.length },
    'Udev rule builder — guided conditions/actions (guidance; never auto-write)', []);
  features[72] = guidanceFeature('info', { cmd: 'udevadm test /sys/...' },
    'Udev rule simulator — udevadm test without replug', []);
  features[73] = guidanceFeature('info', {}, 'Udev property diff viewer — compare connection properties', []);
  features[74] = makeFeature(custom.length > 20 ? 'warning' : 'ok',
    { custom: custom.slice(0, 30), total: ruleFiles.length },
    custom.length ? `Udev rules inventory: ${custom.length} local + ${ruleFiles.length} total` : 'No local udev rules in /etc', []);
  features[75] = guidanceFeature('info', {}, 'Persistent device naming wizard — NAME/SYMLINK templates (guidance)', []);
  features[76] = makeFeature(lines.length > 30 ? 'warning' : (lines.length ? 'ok' : 'info'),
    { events: lines.slice(-15) },
    lines.length ? `Udev event activity sample: ${lines.length} journal lines` : 'No udevd journal sample', []);
  features[77] = guidanceFeature('info', {}, 'Device permission rule auditor — MODE/OWNER breadth check (guidance)', []);
  features[78] = guidanceFeature('info', {}, 'Udev execution profiler — slow RUN+= helpers (guidance)', []);
  features[79] = guidanceFeature('info', { cmd: 'udevadm info --attribute-walk' },
    'Rule provenance viewer — which rule assigned each property', []);
  features[80] = guidanceFeature('info', { reload: 'udevadm control --reload && udevadm trigger' },
    'Safe udev reload workflow — validate + reload with rollback notes',
    ['Backup /etc/udev/rules.d before changes']);
  return { available: Boolean(udevadm || ruleFiles.length), features };
  } catch {
    return emptyCollector();
  }
}
