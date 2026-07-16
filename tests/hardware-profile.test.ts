// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseCpuVendor,
  parseDistroId,
  pciVendorToName,
  collectHardwareProfile
} from '../branches/shared/tuning/hardware-profile.js';

test('parseCpuVendor reads AMD from a real model string', () => {
  assert.equal(parseCpuVendor('AMD Ryzen 5 7530U with Radeon Graphics'), 'amd');
  assert.equal(parseCpuVendor('AMD Ryzen 7 5800U with Radeon Graphics'), 'amd');
  assert.equal(parseCpuVendor('AuthenticAMD'), 'amd');
});

test('parseCpuVendor reads Intel from a real model string', () => {
  assert.equal(parseCpuVendor('Intel(R) Core(TM) i7-1165G7 @ 2.80GHz'), 'intel');
  assert.equal(parseCpuVendor('GenuineIntel'), 'intel');
  assert.equal(parseCpuVendor('12th Gen Intel(R) Core(TM) i5-1240P'), 'intel');
});

test('parseCpuVendor recognises ARM', () => {
  assert.equal(parseCpuVendor('ARM Cortex-A72'), 'arm');
  assert.equal(parseCpuVendor('Apple M2'), 'arm');
});

test('parseCpuVendor returns null rather than guessing on an unknown CPU', () => {
  // A wrong vendor would produce a confident, wrong compatibility warning.
  assert.equal(parseCpuVendor('Some Unknown Processor 9000'), null);
  assert.equal(parseCpuVendor(''), null);
  assert.equal(parseCpuVendor(null), null);
  assert.equal(parseCpuVendor(42), null);
});

test('parseDistroId reads ID from a real os-release', () => {
  const fedora = [
    'NAME="Fedora Linux"',
    'VERSION="44 (KDE Plasma Desktop Edition)"',
    'ID=fedora',
    'VERSION_ID=44',
    'PRETTY_NAME="Fedora Linux 44 (KDE Plasma Desktop Edition)"'
  ].join('\n');
  assert.equal(parseDistroId(fedora), 'fedora');
});

test('parseDistroId handles a quoted ID', () => {
  assert.equal(parseDistroId('ID="debian"\nVERSION_ID="12"'), 'debian');
  assert.equal(parseDistroId("ID='ubuntu'"), 'ubuntu');
});

test('parseDistroId does not mistake ID_LIKE or VERSION_ID for ID', () => {
  // A naive /ID=/ match reads "ID_LIKE=debian" and reports the wrong distro.
  const ubuntu = 'VERSION_ID="22.04"\nID=ubuntu\nID_LIKE=debian';
  assert.equal(parseDistroId(ubuntu), 'ubuntu');
  assert.equal(parseDistroId('ID_LIKE=debian'), null);
  assert.equal(parseDistroId('VERSION_ID=44'), null);
});

test('parseDistroId tolerates comments, blank lines and CRLF', () => {
  assert.equal(parseDistroId('# a comment\r\n\r\nID=fedora\r\n'), 'fedora');
});

test('parseDistroId returns null on junk', () => {
  assert.equal(parseDistroId(''), null);
  assert.equal(parseDistroId(null), null);
  assert.equal(parseDistroId('not an os-release at all'), null);
});

test('pciVendorToName maps the three GPU vendors that matter', () => {
  assert.equal(pciVendorToName('0x1002'), 'amd');
  assert.equal(pciVendorToName('0x10de'), 'nvidia');
  assert.equal(pciVendorToName('0x8086'), 'intel');
});

test('pciVendorToName is tolerant of formatting', () => {
  assert.equal(pciVendorToName('0x1002\n'), 'amd');
  assert.equal(pciVendorToName('0X10DE'), 'nvidia');
  assert.equal(pciVendorToName('1002'), 'amd');
});

test('pciVendorToName returns null for an unknown or malformed id', () => {
  assert.equal(pciVendorToName('0xffff'), null);
  assert.equal(pciVendorToName(''), null);
  assert.equal(pciVendorToName(null), null);
});

test('collectHardwareProfile returns a usable profile on this machine', async () => {
  const profile = await collectHardwareProfile();
  assert.ok(profile.cpuModel?.length > 0, 'CPU model should be readable via os.cpus()');
  assert.ok(profile.cpuCores > 0);
  assert.ok(profile.totalMemoryBytes > 0);
  assert.ok(profile.arch?.length > 0);
  // This runs on real hardware, so the vendor must actually resolve — a null
  // here would mean the compatibility warnings never fire.
  assert.ok(['amd', 'intel', 'arm'].includes(profile.cpuVendor),
    `expected a real CPU vendor, got ${profile.cpuVendor}`);
});

test('collectHardwareProfile never throws, even when every probe fails', async () => {
  const profile = await collectHardwareProfile({
    readFile: async () => { throw new Error('nope'); },
    readDir: async () => { throw new Error('nope'); }
  });
  assert.ok(profile, 'must return a profile rather than throwing');
  assert.equal(profile.distroId, null);
  assert.equal(profile.gpuVendor, null);
  // os.cpus() still works, so these stay populated.
  assert.ok(profile.cpuCores > 0);
});

test('collectHardwareProfile reads the distro id from the injected os-release', async () => {
  const profile = await collectHardwareProfile({
    readFile: async (file) => {
      if (file === '/etc/os-release') return 'ID=debian\nVERSION_ID="12"';
      throw new Error('not found');
    },
    readDir: async () => { throw new Error('none'); }
  });
  assert.equal(profile.distroId, 'debian');
});

test('collectHardwareProfile resolves the GPU vendor from drm sysfs', async () => {
  const profile = await collectHardwareProfile({
    readFile: async (file) => {
      if (file === '/sys/class/drm/card0/device/vendor') return '0x10de\n';
      throw new Error('not found');
    },
    readDir: async () => ['card0', 'card0-eDP-1', 'renderD128']
  });
  assert.equal(profile.gpuVendor, 'nvidia');
});

test('collectHardwareProfile ignores drm entries that are not cards', async () => {
  // card0-eDP-1 is a connector and renderD128 is a render node; neither has a
  // device/vendor to read, and treating them as cards would spam failed reads.
  const seen = [];
  await collectHardwareProfile({
    readFile: async (file) => {
      seen.push(file);
      if (file === '/sys/class/drm/card1/device/vendor') return '0x1002';
      throw new Error('not found');
    },
    readDir: async () => ['card0-eDP-1', 'renderD128', 'card1', 'version']
  });
  const drmReads = seen.filter(f => f.startsWith('/sys/class/drm/'));
  assert.deepEqual(drmReads, ['/sys/class/drm/card1/device/vendor']);
});
