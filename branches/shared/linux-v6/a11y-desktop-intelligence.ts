// a11y-desktop intelligence — features 141–150.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectA11yDesktopIntelligence() {
  try {
  const orca = await cmd('which', ['orca'], 2_000);
  const atspi = await cmd('busctl', ['status', 'org.a11y.Bus'], 4_000);
  const bus = await cmd('busctl', ['status', 'org.a11y.atspi.Registry'], 4_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[141] = makeFeature(orca || atspi || bus ? 'ok' : 'info',
    { orca: Boolean(orca), atspi: Boolean(atspi || bus) },
    orca || atspi || bus ? 'Accessibility readiness: AT stack components detected' : 'No AT-SPI/orca detected', []);
  features[142] = guidanceFeature('info', {}, 'Screen-reader event tester (guidance)', []);
  features[143] = guidanceFeature('info', {}, 'Keyboard-only navigation auditor (guidance)', []);
  features[144] = guidanceFeature('info', {}, 'High-contrast compatibility checker (guidance)', []);
  features[145] = guidanceFeature('info', {}, 'Text scaling consistency scanner (guidance)', []);
  features[146] = guidanceFeature('info', {}, 'Focus visibility tester (guidance)', []);
  features[147] = guidanceFeature('info', {}, 'Sticky and Slow Keys profile manager (guidance)', []);
  features[148] = guidanceFeature('info', { env: 'prefers-reduced-motion' },
    'Reduced-motion policy controller (guidance)', []);
  features[149] = makeFeature(atspi || bus ? 'ok' : 'info',
    { bus: Boolean(bus), a11y: Boolean(atspi) },
    atspi || bus ? 'Accessibility bus health: AT-SPI present' : 'AT-SPI bus not detected', []);
  features[150] = guidanceFeature('info', {}, 'Accessible login verification — greeter AT (guidance)', []);
  return { available: Boolean(orca || atspi || bus), features };
  } catch {
    return emptyCollector();
  }
}
