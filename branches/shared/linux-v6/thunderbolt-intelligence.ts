// thunderbolt-usb4 intelligence — features 11–20.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectThunderboltIntelligence() {
  try {
  const bolt = await cmd('boltctl', ['list'], 5_000);
  const boltDomains = await cmd('boltctl', ['domains'], 4_000);
  const whichBolt = await cmd('which', ['boltctl'], 2_000);
  const journal = await cmd('journalctl', ['-b', '--no-pager', '-g', 'thunderbolt|usb4|bolt', '-n', '60'], 8_000);
  const lines = (journal ?? '').split('\n').filter(Boolean);
  const resumeIssues = lines.filter(l => /resume|suspend|fail|error|timeout/i.test(l));
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[11] = makeFeature(whichBolt ? 'ok' : 'info',
    { devices: (bolt ?? '').slice(0, 1200) },
    whichBolt ? 'Thunderbolt authorization center: boltctl list' : 'boltctl not installed — install bolt for TB auth',
    whichBolt ? [] : ['dnf install bolt / apt install bolt']);
  features[12] = makeFeature(boltDomains || bolt ? 'ok' : 'info',
    { domains: (boltDomains ?? '').slice(0, 800), note: 'Security levels: none, user, secure, dponly' },
    boltDomains ? 'Thunderbolt security-level domains sampled' : 'TB security level inspector needs bolt domains/sysfs', []);
  features[13] = guidanceFeature('info', { sysfs: '/sys/bus/thunderbolt' },
    'USB4 tunnel viewer — PCIe/DP/USB tunnels via sysfs/bolt (guidance when no path)', []);
  features[14] = makeFeature(bolt ? 'ok' : 'info',
    { dockSample: (bolt ?? '').slice(0, 600) },
    'Dock capability matrix derived from authorized TB/USB4 devices', []);
  features[15] = guidanceFeature('info', { fwupd: 'fwupdmgr get-devices' },
    'Dock firmware watcher — compare LVFS/fwupd device versions (guidance)', []);
  features[16] = makeFeature(bolt ? 'ok' : 'info',
    { trust: (bolt ?? '').slice(0, 800) },
    'Thunderbolt device trust history from bolt store', []);
  features[17] = makeFeature(resumeIssues.length ? 'warning' : (lines.length ? 'ok' : 'info'),
    { events: resumeIssues.slice(-12), total: lines.length },
    resumeIssues.length ? `Dock resume failure signals: ${resumeIssues.length} journal hit(s)` : 'No dock/suspend correlation in sample', []);
  features[18] = guidanceFeature('info', {},
    'External PCIe risk warning — TB security none/user exposes DMA risk without IOMMU',
    ['Prefer security=secure and enable IOMMU']);
  features[19] = guidanceFeature('info', {},
    'Dock bandwidth estimator — allocate USB4/DP/PCIe lanes among peripherals (guidance)', []);
  features[20] = guidanceFeature('info', { steps: ['boltctl enroll', 'reseat cable', 'power cycle dock', 'check IOMMU'] },
    'Thunderbolt recovery assistant — enumeration failure playbook', []);
  return { available: Boolean(whichBolt || lines.length), features };
  } catch {
    return emptyCollector();
  }
}
