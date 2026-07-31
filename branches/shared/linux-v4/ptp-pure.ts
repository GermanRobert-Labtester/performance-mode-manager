// PTP & precision timing — features 33–42.
// Pure + shared decls (async collectors live in ptp-intelligence.ts).

import fs from 'fs/promises';
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export function parseEthtoolTimestamping(text = '') {
  const soft = {
    txSoftware: /software-transmit|SOF_TIMESTAMPING_TX_SOFTWARE/i.test(text),
    rxSoftware: /software-receive|SOF_TIMESTAMPING_RX_SOFTWARE/i.test(text),
  };
  const hard = {
    txHardware: /hardware-transmit|SOF_TIMESTAMPING_TX_HARDWARE/i.test(text),
    rxHardware: /hardware-receive|SOF_TIMESTAMPING_RX_HARDWARE/i.test(text),
    rawHardware: /hardware-raw-clock|SOF_TIMESTAMPING_RAW_HARDWARE/i.test(text),
  };
  const phcIndex = /PTP Hardware Clock:\s*(\d+|none)/i.exec(text)?.[1] ?? null;
  return {
    ...soft,
    ...hard,
    phcIndex: phcIndex === 'none' ? null : phcIndex,
    hardwareCapable: hard.txHardware || hard.rxHardware,
  };
}

export function parsePtp4lOffsets(journalText = '') {
  const offsets = [];
  for (const line of String(journalText).split('\n')) {
    const m = /master offset\s+(-?\d+)/i.exec(line) ?? /offset\s+(-?\d+)\s/i.exec(line);
    if (m) offsets.push(Number.parseInt(m[1], 10));
  }
  if (!offsets.length) return { offsets: [], mean: null, p99: null, worst: null };
  const sorted = [...offsets].sort((a, b) => a - b);
  const mean = Math.round(offsets.reduce((s, n) => s + n, 0) / offsets.length);
  const p99 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
  const worst = sorted.reduce((w, n) => (Math.abs(n) > Math.abs(w) ? n : w), sorted[0]);
  return { offsets: offsets.slice(-60), mean, p99, worst, count: offsets.length };
}

export function parsePmcPortState(text = '') {
  interface PtpPort {
    port?: string;
    state?: string;
    meanPathDelay?: number;
  }
  const ports: PtpPort[] = [];
  let current: PtpPort = {};
  for (const line of String(text).split('\n')) {
    const port = /port(?:Identity|Number)\s+(\d+)/i.exec(line);
    if (port) {
      if (Object.keys(current).length) ports.push(current);
      current = { port: port[1] };
    }
    const state = /portState\s+(\w+)/i.exec(line)?.[1]
      ?? /\b(LISTENING|UNCALIBRATED|SLAVE|MASTER|PASSIVE|FAULTY|INITIALIZING)\b/.exec(line)?.[1];
    if (state) current.state = state;
    const delay = /(?:peerMeanPathDelay|meanPathDelay)\s+(-?\d+)/i.exec(line)?.[1];
    if (delay) current.meanPathDelay = Number.parseInt(delay, 10);
  }
  if (Object.keys(current).length) ports.push(current);
  return ports;
}

export function buildChronyPhcHybridConfig(iface = 'eth0', phcIndex = 0) {
  return {
    chrony: `# chrony PHC refclock for PTP holdover
refclock PHC /dev/ptp${phcIndex} poll 3 dpoll -2 offset 0
# Prefer PTP when available; NTP sources remain for fallback
`,
    ptp4l: `# ptp4l.conf excerpt
[global]
priority1 128
clockClass 248
slaveOnly 1
[ ${iface} ]
network_transport UDPv4
`,
  };
}

