// TUI screen mixin: services
import { SAFE_SERVICES, type SafeServiceMetadata } from '../../shared/tuning/core-profiles.js';
import {
  formatHeader, formatSubtle, formatWarning, formatSuccess, formatInfo, formatServiceName, formatImpact,
  type TuiTheme,
} from '../themes.js';

const FEDORA_SERVICES = [
  'bluetooth', 'cups', 'avahi-daemon', 'ModemManager',
  'irqbalance', 'thermald', 'switcheroo-control',
];

type ServiceRow = {
  name: string;
  active?: boolean;
  safe?: boolean;
};

type ServicesHost = {
  services: ServiceRow[];
  density: string;
  theme: TuiTheme;
  clear(): void;
  printHeader(): void;
  pause(): Promise<void>;
  getTuiFedoraInfo(name: string): string | null | undefined;
};

function printServiceRow(host: ServicesHost, service: ServiceRow, idx: number): void {
  const meta: Partial<SafeServiceMetadata> = SAFE_SERVICES[service.name] ?? {};
  const impactLevel = meta.impact || 'Unknown';
  const powerUsage = meta.power || '?';
  const isSafe = service.safe !== false;

  // Pad the plain name before colorizing — escape codes would otherwise
  // count toward padEnd's width and skew every column after the name.
  const serviceName = formatServiceName(service.name.substring(0, 24).padEnd(24), host.theme);

  const status = service.active
    ? formatSuccess('● Active')
    : formatSubtle('○ Inactive');
  const caution = isSafe ? '' : formatWarning(' ⚠');
  const impact = formatImpact(impactLevel, host.theme);

  console.log(`${String(idx + 1).padStart(2)}. ${serviceName} ${status}${caution} (${impact}, ~${powerUsage})`);

  if (host.density === 'compact') return;

  if (meta.what) {
    console.log(`    ${formatSubtle(meta.what)}`);
  }
  if (!FEDORA_SERVICES.includes(service.name)) return;
  const fedoraInfo = host.getTuiFedoraInfo(service.name);
  if (fedoraInfo) {
    console.log(`    ${formatInfo('🐧')} ${formatSubtle(fedoraInfo)}`);
  }
}

function printLegend(host: ServicesHost): void {
  console.log(`\n${formatSubtle(formatWarning('⚠') + ' = may conflict with other power tools or reduce security')}`);
  console.log(`\n${formatSubtle('Impact Legend:')}`);
  console.log(`  ${formatImpact('Low', host.theme)} - Minimal system impact`);
  console.log(`  ${formatImpact('Medium', host.theme)} - Moderate system impact`);
  console.log(`  ${formatImpact('High', host.theme)} - Significant system impact`);
}

export const showServicesMixin = {
  async showServices(this: ServicesHost) {
    this.clear();
    this.printHeader();

    console.log(formatHeader('📋 Manageable Services'));
    console.log(formatSubtle(`${this.services.length} services tracked\n`));

    if (this.services.length === 0) {
      console.log(formatSubtle('No manageable services detected.'));
      await this.pause();
      return;
    }

    this.services.forEach((service, idx) => printServiceRow(this, service, idx));
    printLegend(this);
    await this.pause();
  },
};
