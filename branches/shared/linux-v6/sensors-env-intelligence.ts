// sensors-env intelligence — features 61–70.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectSensorsEnvIntelligence() {
  try {
  const iio = await cmd('find', ['/sys/bus/iio/devices', '-maxdepth', '2', '-type', 'f', '-name', 'name'], 5_000);
  const whichIio = await cmd('which', ['iio_info'], 2_000);
  const iioInfo = whichIio ? await cmd('iio_info', [], 6_000) : null;
  const sensorProxy = await cmd('busctl', ['status', 'net.hadess.SensorProxy'], 3_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  const names = (iio ?? '').split('\n').filter(Boolean).slice(0, 30);
  features[61] = makeFeature(names.some(n => /als|light|illum/i.test(n)) || iioInfo ? 'ok' : 'info',
    { iioNames: names }, 'Ambient-light sensor monitor inventory', []);
  features[62] = makeFeature(names.some(n => /accel|orient/i.test(n)) ? 'ok' : 'info',
    {}, 'Orientation sensor tester inventory', []);
  features[63] = guidanceFeature('info', {}, 'Hinge-angle inspector — convertible posture (guidance)', []);
  features[64] = makeFeature(names.some(n => /prox/i.test(n)) ? 'ok' : 'info',
    {}, 'Proximity sensor viewer inventory', []);
  features[65] = guidanceFeature('info', {}, 'Sensor calibration assistant — offset correction (guidance)', []);
  features[66] = guidanceFeature('info', {}, 'Sensor event timeline — correlate with system actions (guidance)', []);
  features[67] = guidanceFeature('info', { sensorProxy: Boolean(sensorProxy) },
    'Automatic rotation debugger — why rotation did/did not occur', []);
  features[68] = makeFeature(names.length || iioInfo ? 'ok' : 'info',
    { devices: names, sample: (iioInfo ?? '').slice(0, 800) },
    names.length ? `IIO device explorer: ${names.length} name node(s)` : 'No IIO devices found', []);
  features[69] = guidanceFeature('info', {}, 'Sensor sampling profiler — rates/frequency (guidance)', []);
  features[70] = guidanceFeature('info', {}, 'Sensor privacy toggle — disable selected sensors temporarily (guidance)', []);
  return { available: names.length > 0 || Boolean(iioInfo || sensorProxy), features };
  } catch {
    return emptyCollector();
  }
}
