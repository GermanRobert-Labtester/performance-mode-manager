import assert from 'node:assert/strict';
import test from 'node:test';
import {
  KNOWN_KERNEL_PARAMS, findKnownParam, buildGrubbyArgs, parseCmdlineValue, readCurrentCmdline,
  detectBootBackend, resolveParamSource, buildDebianGrubScript,
} from '../branches/shared/tuning/kernel-cmdline-service.js';

test('KNOWN_KERNEL_PARAMS includes the parameters called out by name in the design', () => {
  const keys = KNOWN_KERNEL_PARAMS.map(p => p.key);
  assert.ok(keys.includes('i2c_designware.disable_runtime_pm'));
  assert.ok(keys.includes('amdgpu.dcdebugmask'));
  assert.ok(keys.includes('amdgpu.abmlevel'));
  assert.ok(keys.includes('amd_pstate'));
  assert.ok(keys.includes('iomem'));
});

test('findKnownParam returns null for an unrecognized key', () => {
  assert.equal(findKnownParam('rm -rf /'), null);
});

test('buildGrubbyArgs rejects a parameter key that is not in the known list', () => {
  assert.equal(buildGrubbyArgs('evil.param', '1'), null);
});

test('buildGrubbyArgs rejects a value with shell metacharacters', () => {
  assert.equal(buildGrubbyArgs('amdgpu.dcdebugmask', '0x10; rm -rf /'), null);
  assert.equal(buildGrubbyArgs('amdgpu.dcdebugmask', '$(whoami)'), null);
});

test('buildGrubbyArgs accepts a known key and a safe value', () => {
  assert.deepEqual(
    buildGrubbyArgs('amdgpu.dcdebugmask', '0x10'),
    ['--update-kernel=ALL', '--args=amdgpu.dcdebugmask=0x10']
  );
});

test('buildGrubbyArgs builds a remove-args call when value is null', () => {
  assert.deepEqual(
    buildGrubbyArgs('amdgpu.abmlevel', null),
    ['--update-kernel=ALL', '--remove-args=amdgpu.abmlevel']
  );
});

test('parseCmdlineValue extracts a value from a raw cmdline string', () => {
  const cmdline = 'root=UUID=abc ro amdgpu.dcdebugmask=0x10 reboot=acpi,pci';
  assert.equal(parseCmdlineValue(cmdline, 'amdgpu.dcdebugmask'), '0x10');
  assert.equal(parseCmdlineValue(cmdline, 'amdgpu.abmlevel'), null);
});

test('readCurrentCmdline reads real /proc/cmdline without throwing', async () => {
  const result = await readCurrentCmdline();
  assert.equal(typeof result.booted, 'string');
  assert.ok(result.booted.length > 0);
  assert.equal(typeof result.pending, 'string');
  assert.ok(result.backend);
});

test('detectBootBackend maps Fedora to grubby', () => {
  const backend = detectBootBackend('ID=fedora\nVERSION_ID=44');
  assert.equal(backend.backend, 'grubby');
});

test('detectBootBackend maps Debian to update-grub', () => {
  const backend = detectBootBackend('ID=debian\nVERSION_ID=12');
  assert.equal(backend.backend, 'update-grub');
});

test('resolveParamSource identifies grubby source on Fedora', () => {
  const src = resolveParamSource('amdgpu.dcdebugmask', {
    booted: 'amdgpu.dcdebugmask=0x10',
    pending: 'amdgpu.dcdebugmask=0x10',
    backend: {
      backend: 'grubby',
      cmdlinePath: '/etc/kernel/cmdline',
      distroFamily: 'fedora',
    },
  });
  assert.equal(src.source, 'grubby/kernel-cmdline');
});

test('KNOWN_KERNEL_PARAMS entries include categories', () => {
  const i2c = KNOWN_KERNEL_PARAMS.find(p => p.key === 'i2c_designware.disable_runtime_pm');
  assert.ok(i2c);
  assert.equal(i2c.category, 'io');
});

test('buildDebianGrubScript rejects unrecognized keys and unsafe values', () => {
  assert.equal(buildDebianGrubScript('invalid.key', '1'), null);
  assert.equal(buildDebianGrubScript('amdgpu.abmlevel', '4; rm -rf /'), null);
});

test('buildDebianGrubScript generates correct commands for removal and update', () => {
  const removeCmd = buildDebianGrubScript('amdgpu.abmlevel', null);
  assert.equal(
    removeCmd,
    'sed -i -E \'s/(GRUB_CMDLINE_LINUX="[^"]*)\\s*amdgpu\\.abmlevel(=[^\\s"]*)?\\s*/\\1 /\' /etc/default/grub && update-grub'
  );

  const updateCmd = buildDebianGrubScript('amdgpu.abmlevel', '4');
  assert.equal(
    updateCmd,
    'sed -i -E \'s/(GRUB_CMDLINE_LINUX="[^"]*)\\s*amdgpu\\.abmlevel(=[^\\s"]*)?\\s*/\\1 /\' /etc/default/grub && sed -i -E \'s/^GRUB_CMDLINE_LINUX="(.*)"/GRUB_CMDLINE_LINUX="\\1 amdgpu.abmlevel=4"/\' /etc/default/grub && update-grub'
  );
});
