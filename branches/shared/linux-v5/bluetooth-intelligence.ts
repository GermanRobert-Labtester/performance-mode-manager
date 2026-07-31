// Bluetooth & BLE intelligence — features 51–60.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';


export async function collectBluetoothIntelligence() {
  try {
    
    const btctl = await cmd('bluetoothctl', ['show'], 5_000);
    const btmgmt = await cmd('btmgmt', ['info'], 4_000);
    const devices = await cmd('bluetoothctl', ['devices'], 4_000);
    const features: ReturnType<typeof emptyCollector>['features'] = {};
    features[51] = makeFeature(btctl || btmgmt ? 'ok' : 'info', {
      show: btctl?.slice(0, 500) ?? null,
      mgmt: btmgmt?.slice(0, 400) ?? null,
    }, btctl || btmgmt ? 'Bluetooth adapter capability sample' : 'No bluetoothctl/btmgmt', []);
    features[52] = guidanceFeature('info', { log: 'journalctl -u bluetooth' }, 'Pairing failure timeline (guidance)', []);
    features[53] = guidanceFeature('info', {}, 'BLE advertisement explorer (guidance)', []);
    features[54] = guidanceFeature('info', {}, 'Bluetooth privacy address monitor (guidance)', []);
    features[55] = guidanceFeature('info', {}, 'GATT service browser (guidance)', []);
    features[56] = guidanceFeature('info', {}, 'BLE notification throughput profiler (guidance)', []);
    features[57] = guidanceFeature('info', {}, 'Bluetooth HID reconnection healer (guidance)', []);
    features[58] = guidanceFeature('info', {}, 'Multi-adapter routing policy (guidance)', []);
    features[59] = guidanceFeature('info', {}, 'Bluetooth battery telemetry normalizer (guidance)', []);
    features[60] = makeFeature(devices != null ? 'ok' : 'info', {
      devices: (devices ?? '').split('\n').filter(Boolean).slice(0, 20),
    }, devices ? 'BlueZ device list for trust/alias audit' : 'No devices list', []);
    return { available: Boolean(btctl || btmgmt || devices), features };

  } catch {
    return emptyCollector();
  }
}
