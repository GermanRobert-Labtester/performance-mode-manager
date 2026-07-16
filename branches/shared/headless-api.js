import { HeadlessApiService } from './headless-api-service.js';
const service = new HeadlessApiService({ socketPath: process.env.PMM_SOCKET_PATH });
service.start().then(({ socketPath }) => {
  process.stdout.write(`Performance Mode Manager headless API listening on ${socketPath}\n`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => service.stop().then(() => process.exit(0)));
}).catch(error => { process.stderr.write(`${error.message}\n`); process.exit(1); });
