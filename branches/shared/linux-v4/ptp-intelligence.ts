// PTP & precision timing — features 33–42.
import fs from 'fs/promises';
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';
import {
  parseEthtoolTimestamping,
  parsePtp4lOffsets,
  parsePmcPortState,
  buildChronyPhcHybridConfig,
} from './ptp-pure.js';
export * from './ptp-pure.js';

async function listIfaces() {
  const out = await cmd('ls', ['/sys/class/net']);
  return (out ?? '').split('\n').map(s => s.trim()).filter(n => n && n !== 'lo');
}
async function hwTimestamping() {
  const ifaces = await listIfaces();
  const results: Array<{ readonly iface: string } & ReturnType<typeof parseEthtoolTimestamping>> = [];
  for (const iface of ifaces.slice(0, 8)) {
    const text = await cmd('ethtool', ['-T', iface], 4_000);
    if (!text) continue;
    results.push({ iface, ...parseEthtoolTimestamping(text) });
  }
  const capable = results.filter(r => r.hardwareCapable);
  return {
    interfaces: results,
    available: results.length > 0,
    features: {
      33: makeFeature(
        capable.length ? 'ok' : results.length ? 'info' : 'unavailable',
        { interfaces: results },
        capable.length
          ? `${capable.length}/${results.length} NIC(s) with hardware timestamping/PHC`
          : results.length
            ? 'No hardware timestamping; software SOF only'
            : 'ethtool -T unavailable',
        capable.length ? [] : ['Use NICs with PHC for sub-µs PTP'],
      ),
    },
  };
}
async function phcDevices() {
  let nodes: string[] = [];
  try {
    nodes = (await fs.readdir('/dev')).filter(n => /^ptp\d+$/.test(n));
  } catch {
    nodes = [];
  }
  const devices = [];
  for (const n of nodes) {
    const ctl = await cmd('phc_ctl', [`/dev/${n}`, 'get'], 4_000);
    devices.push({ device: `/dev/${n}`, phcCtl: ctl?.trim()?.slice(0, 200) ?? null });
  }
  return {
    available: nodes.length > 0,
    features: {
      39: makeFeature(
        nodes.length ? 'ok' : 'info',
        { devices },
        nodes.length ? `${nodes.length} PHC device(s) under /dev/ptp*` : 'No /dev/ptp* devices',
        [],
      ),
    },
  };
}
async function ptp4lJournal() {
  const text = await cmd('journalctl', ['-u', 'ptp4l', '-n', '80', '--no-pager'], 6_000);
  const stats = parsePtp4lOffsets(text ?? '');
  const pmc = await cmd('pmc', ['-u', '-b', '0', 'GET CURRENT_DATA_SET'], 4_000);
  const ports = parsePmcPortState(
    (await cmd('pmc', ['-u', '-b', '0', 'GET PORT_DATA_SET'], 4_000)) ?? '',
  );
  return {
    available: Boolean(text) || Boolean(pmc) || ports.length > 0,
    features: {
      34: makeFeature(
        stats.count ? 'ok' : 'info',
        stats,
        stats.count
          ? `ptp4l offsets: mean=${stats.mean}ns p99=${stats.p99} worst=${stats.worst} (n=${stats.count})`
          : 'No ptp4l master offset samples in journal',
        [],
      ),
      35: makeFeature(
        pmc ? 'ok' : 'info',
        { pmc: pmc?.slice(0, 500) ?? null, note: 'BMCA winner from CURRENT_DATA_SET' },
        pmc ? 'PTP grandmaster/BMCA data available via pmc' : 'pmc CURRENT_DATA_SET unavailable',
        [],
      ),
      38: makeFeature(
        ports.length ? 'ok' : 'info',
        { ports },
        ports.length
          ? `PTP ports: ${ports.map(p => p.state ?? '?').join(', ')}`
          : 'No pmc PORT_DATA_SET states',
        ports.some(p => /FAULTY|UNCALIBRATED/i.test(p.state ?? ''))
          ? ['Investigate port state transitions']
          : [],
      ),
    },
  };
}
async function ptpFirewall() {
  const nft = await cmd('nft', ['list', 'ruleset'], 8_000);
  const blob = nft ?? '';
  const has319 = /\b319\b/.test(blob);
  const has320 = /\b320\b/.test(blob);
  const hasMcast = /224\.0\.1\.129/.test(blob);
  const ok = has319 && has320;
  return {
    available: nft != null,
    features: {
      42: makeFeature(
        nft == null ? 'info' : ok ? 'ok' : 'warning',
        {
          udp319: has319,
          udp320: has320,
          ptpMulticast: hasMcast,
          suggested: 'udp dport { 319, 320 } accept; igmp for 224.0.1.129',
        },
        nft == null
          ? 'nft not available to validate PTP firewall rules'
          : ok
            ? 'nft ruleset mentions PTP UDP 319/320'
            : 'PTP UDP 319/320 not clearly allowed in nft ruleset',
        ok ? [] : ['Add nftables accept for UDP 319/320 on PTP interfaces'],
      ),
    },
  };
}
export async function collectPtpIntelligence() {
  try {
    const [hw, phc, ptp, fw] = await Promise.all([
      hwTimestamping(),
      phcDevices(),
      ptp4lJournal(),
      ptpFirewall(),
    ]);
    const phcValue = hw.interfaces.find(i => i.phcIndex != null)?.phcIndex;
    const phcIndex = Number.parseInt(phcValue ?? '0', 10);
    const iface = hw.interfaces[0]?.iface ?? 'eth0';
    const hybrid = buildChronyPhcHybridConfig(iface, phcIndex);

    const features = {
      ...hw.features,
      ...ptp.features,
      36: makeFeature(
        'info',
        {
          source: 'phc2sys journal / clock_gettime CLOCK_REALTIME vs PHC',
          flags: 'servo steps = large sudden corrections',
        },
        'phc2sys offset monitor: compare PHC vs CLOCK_REALTIME (enable phc2sys unit for live series)',
        ['journalctl -u phc2sys -f for offset samples'],
      ),
      37: guidanceFeature(
        'info',
        hybrid,
        'NTP/PTP hybrid configurator: chrony refclock PHC + ptp4l slaveOnly draft',
        ['Install linuxptp + chrony; validate holdover when grandmaster disappears'],
      ),
      ...phc.features,
      40: makeFeature(
        'ok',
        {
          modes: {
            OC: 'Ordinary Clock — single port, master or slave',
            BC: 'Boundary Clock — multi-port, re-generates PTP',
            TC: 'Transparent Clock — residence time correction',
          },
          advice: hw.interfaces.some(i => i.hardwareCapable)
            ? 'Hardware PHC present — candidate OC slave or BC if multi-NIC'
            : 'No PHC — software OC only; expect worse accuracy',
        },
        'Transparent/ordinary/boundary clock mode advisor',
        [],
      ),
      41: makeFeature(
        'info',
        {
          metrics: ['meanPathDelay', 'peer_delay_thresh', 'asymmetry'],
          note: 'Switch-induced asymmetry degrades accuracy — prefer PTP-aware switches',
        },
        'PTP path latency analyser: use pmc delay mechanism metrics (guidance)',
        ['Enable peer delay on multipoint; check peerMeanPathDelay variance'],
      ),
      ...fw.features,
    };

    return {
      available: hw.available || phc.available || ptp.available || fw.available,
      features,
    };
  } catch {
    return emptyCollector();
  }
}

