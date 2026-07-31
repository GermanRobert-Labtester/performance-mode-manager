// bluetooth-desktop intelligence — features 21–30.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectBluetoothDesktopIntelligence() {
  try {
  const bt = await cmd('bluetoothctl', ['show'], 5_000);
  const devices = await cmd('bluetoothctl', ['devices'], 5_000);
  const paired = await cmd('bluetoothctl', ['devices', 'Paired'], 5_000);
  const journal = await cmd('journalctl', ['-b', '--no-pager', '-u', 'bluetooth', '-n', '50'], 8_000);
  const whichBt = await cmd('which', ['bluetoothctl'], 2_000);
  const lines = (journal ?? '').split('\n').filter(Boolean);
  const fails = lines.filter(l => /fail|error|timeout|refused/i.test(l));
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[21] = makeFeature(lines.length || paired ? (fails.length > 5 ? 'warning' : 'ok') : 'info',
    { recent: lines.slice(-15), paired: (paired ?? '').slice(0, 600) },
    lines.length ? `Bluetooth connection history: ${lines.length} journal lines (${fails.length} failure-ish)` : 'No bluetooth journal sample', []);
  features[22] = guidanceFeature('info', { note: 'A2DP/SBC/AAC/LC3 via PipeWire/BlueZ media endpoint' },
    'Bluetooth codec inspector — negotiated codec/bitrate (PipeWire/BlueZ)', []);
  features[23] = guidanceFeature('info', {}, 'Bluetooth profile switcher — A2DP/HFP/HID guidance (mutator)',
    ['Use bluetoothctl connect + WirePlumber profile switch']);
  features[24] = guidanceFeature('info', { wifi: '2.4GHz coexistence' },
    'Bluetooth interference advisor — Wi-Fi/BT contention on 2.4 GHz',
    ['Prefer 5 GHz Wi-Fi; reduce USB3 near BT antenna']);
  features[25] = makeFeature(paired || devices ? 'ok' : 'info',
    { paired: (paired ?? devices ?? '').slice(0, 800) },
    'Stale pairing cleaner inventory (remove unused with bluetoothctl remove)',
    ['Review paired devices not seen recently']);
  features[26] = makeFeature(whichBt ? 'ok' : 'info',
    { devices: (devices ?? '').slice(0, 600) },
    'Bluetooth battery dashboard — BlueZ Battery1 when exposed', []);
  features[27] = guidanceFeature('info', { path: '/sys/class/bluetooth' },
    'Bluetooth wake controller — WakeAllowed / rfkill guidance', []);
  features[28] = guidanceFeature('info', {}, 'Bluetooth latency tester — input/audio RTT estimate (guidance)', []);
  features[29] = makeFeature(bt ? 'ok' : 'info',
    { adapter: (bt ?? '').slice(0, 1000) },
    bt ? 'Bluetooth adapter comparison base from bluetoothctl show' : 'No adapter info', []);
  features[30] = guidanceFeature('info', {}, 'Bluetooth service browser — SDP/GATT services for selected device', []);
  return { available: Boolean(whichBt || lines.length), features };
  } catch {
    return emptyCollector();
  }
}
