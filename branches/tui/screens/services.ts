// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: services
import { SAFE_SERVICES } from '../../shared/tuning/core-profiles.js';
import {
  formatHeader, formatSubtle, formatWarning, formatSuccess, formatInfo, formatServiceName, formatImpact
} from '../themes.js';

export const showServicesMixin = {
  async showServices() {
    this.clear();
    this.printHeader();

    console.log(formatHeader('📋 Manageable Services'));
    console.log(formatSubtle(`${this.services.length} services tracked\n`));

    if (this.services.length === 0) {
      console.log(formatSubtle('No manageable services detected.'));
      await this.pause();
      return;
    }

    // Enhanced display with better formatting
    this.services.forEach((service, idx) => {
      const meta = SAFE_SERVICES[service.name] || {};
      const impactLevel = meta.impact || 'Unknown';
      const powerUsage = meta.power || '?';
      const isSafe = service.safe !== false;

      // Pad the plain name before colorizing — escape codes would otherwise
      // count toward padEnd's width and skew every column after the name.
      const serviceName = formatServiceName(service.name.substring(0, 24).padEnd(24), this.theme);

      const status = service.active
        ? formatSuccess('● Active')
        : formatSubtle('○ Inactive');
      const caution = isSafe ? '' : formatWarning(' ⚠');
      const impact = formatImpact(impactLevel, this.theme);

      const mainLine = `${String(idx + 1).padStart(2)}. ${serviceName} ${status}${caution} (${impact}, ~${powerUsage})`;
      console.log(mainLine);
      
      // Detailed description for non-compact mode
      if (meta.what && this.density !== 'compact') {
        const description = `    ${formatSubtle(meta.what)}`;
        console.log(description);
      }
      
      // Fedora-specific info for relevant services
      if (this.density !== 'compact') {
        const fedoraServices = ['bluetooth', 'cups', 'avahi-daemon', 'ModemManager', 
                              'irqbalance', 'thermald', 'switcheroo-control'];
        if (fedoraServices.includes(service.name)) {
          const fedoraInfo = this.getTuiFedoraInfo(service.name);
          if (fedoraInfo) {
            console.log(`    ${formatInfo('🐧')} ${formatSubtle(fedoraInfo)}`);
          }
        }
      }
    });

    console.log(`\n${formatSubtle(formatWarning('⚠') + ' = may conflict with other power tools or reduce security')}`);
    
    // Add legend
    console.log(`\n${formatSubtle('Impact Legend:')}`);
    console.log(`  ${formatImpact('Low', this.theme)} - Minimal system impact`);
    console.log(`  ${formatImpact('Medium', this.theme)} - Moderate system impact`);
    console.log(`  ${formatImpact('High', this.theme)} - Significant system impact`);
    
    await this.pause();
  }
};
