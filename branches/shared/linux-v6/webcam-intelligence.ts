// webcam intelligence — features 51–60.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectWebcamIntelligence() {
  try {
  const v4l = await cmd('v4l2-ctl', ['--list-devices'], 5_000);
  const whichV = await cmd('which', ['v4l2-ctl'], 2_000);
  const formats = whichV ? await cmd('v4l2-ctl', ['--list-formats-ext'], 6_000) : null;
  const journal = await cmd('journalctl', ['-b', '--no-pager', '-g', 'uvcvideo|video0|pipewire', '-n', '40'], 8_000);
  const lines = (journal ?? '').split('\n').filter(Boolean);
  const fuser = await cmd('fuser', ['/dev/video0'], 3_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[51] = makeFeature(v4l || formats ? 'ok' : 'info',
    { devices: (v4l ?? '').slice(0, 800), formats: (formats ?? '').slice(0, 1000) },
    v4l ? 'Camera capability explorer via v4l2-ctl' : 'v4l2-ctl unavailable', []);
  features[52] = guidanceFeature('info', {}, 'Webcam preview lab — exposure/focus/WB/gain (guidance; use Cheese/qcam)', []);
  features[53] = makeFeature(lines.length ? 'ok' : 'info',
    { events: lines.slice(-15) },
    lines.length ? 'Camera privacy activity log sample from journal' : 'No camera journal activity', []);
  features[54] = makeFeature(fuser ? 'warning' : 'ok',
    { holders: (fuser ?? '').trim() },
    fuser ? 'Camera device reservation: process holds /dev/video0' : 'No fuser holders on /dev/video0 (or node missing)',
    fuser ? ['Close apps holding the camera'] : []);
  features[55] = guidanceFeature('info', {}, 'Webcam frame-drop monitor — capture stability (guidance)', []);
  features[56] = guidanceFeature('info', { module: 'v4l2loopback' }, 'Virtual camera manager — loopback devices (guidance)', []);
  features[57] = makeFeature(formats ? 'ok' : 'info',
    { hint: 'Prefer MJPEG/H264 for USB bandwidth; raw YUYV for quality' },
    'Camera format optimizer recommendations', []);
  features[58] = guidanceFeature('info', {}, 'Multi-camera naming tool — stable udev names (guidance)', []);
  features[59] = guidanceFeature('info', { portal: 'org.freedesktop.portal.Camera' },
    'Camera permission tester — sandbox/portal access (guidance)', []);
  features[60] = makeFeature(v4l || lines.length ? 'ok' : 'info',
    { devices: (v4l ?? '').slice(0, 400), journal: lines.slice(-10) },
    'Webcam diagnostic bundle scaffold', []);
  return { available: Boolean(v4l || lines.length), features };
  } catch {
    return emptyCollector();
  }
}
