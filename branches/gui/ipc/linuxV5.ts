import { createLinuxVersionRegistrar } from './linux-version-ipc.js';

const register = createLinuxVersionRegistrar({
  channel: 'LinuxV5',
  versionLabel: 'V5',
  hitLimit: 12,
  getService: (deps) => deps.linuxV5,
  asQuery: (deps) => deps.asLinuxV5Query,
});

export default register;
