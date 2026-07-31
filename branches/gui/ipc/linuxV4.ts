import { createLinuxVersionRegistrar } from './linux-version-ipc.js';

const register = createLinuxVersionRegistrar({
  channel: 'LinuxV4',
  versionLabel: 'V4',
  hitLimit: 10,
  getService: (deps) => deps.linuxV4,
  asQuery: (deps) => deps.asLinuxV4Query,
});

export default register;
