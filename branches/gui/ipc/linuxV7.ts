import { createLinuxVersionRegistrar } from './linux-version-ipc.js';

const register = createLinuxVersionRegistrar({
  channel: 'LinuxV7',
  versionLabel: 'V7',
  hitLimit: 12,
  getService: (deps) => deps.linuxV7,
  asQuery: (deps) => deps.asLinuxV7Query,
});

export default register;
