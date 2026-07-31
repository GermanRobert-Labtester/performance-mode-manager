import { createLinuxVersionRegistrar } from './linux-version-ipc.js';

const register = createLinuxVersionRegistrar({
  channel: 'LinuxV6',
  versionLabel: 'V6',
  hitLimit: 12,
  getService: (deps) => deps.linuxV6,
  asQuery: (deps) => deps.asLinuxV6Query,
});

export default register;
