// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: kernelparams
import { sensitiveAuth } from '../../shared/tuning/sensitive-auth.js';
import {
  KNOWN_KERNEL_PARAMS, readCurrentCmdline, parseCmdlineValue, applyKernelParam
} from '../../shared/tuning/kernel-cmdline-service.js';
import { runSensitiveActionFlow } from '../sensitive-action-flow.js';

export const showKernelParamsMixin = {
  async showKernelParams() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset } = this.theme;
      console.log(`${bold}⚙ Kernel Parameter Manager${reset}`);
      console.log(`${dim}Manage known kernel command-line parameters via grubby. Changes take effect after reboot.${reset}\n`);

      const cmdline = await readCurrentCmdline();
      KNOWN_KERNEL_PARAMS.forEach((param, idx) => {
        const value = parseCmdlineValue(cmdline.booted, param.key);
        console.log(`${String(idx + 1).padStart(2)}. ${param.label.padEnd(45)} ${dim}=${reset} ${value ?? dim + 'unset' + reset}`);
      });

      console.log(`\n${dim}Commands: <number> change · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;

      const index = parseInt(answer, 10) - 1;
      const param = KNOWN_KERNEL_PARAMS[index];
      if (!param) {
        this.showWarning(`Unknown option: ${answer}`);
        await this.delay(800);
        continue;
      }

      const cmdlineNow = await readCurrentCmdline();
      const currentValue = parseCmdlineValue(cmdlineNow.booted, param.key);
      const newValueInput = (await this.ask(
        `${param.label} (${param.valueHint})\nCurrent: ${currentValue ?? 'unset'}\nNew value (blank to remove): `
      )).trim();
      const nextValue = newValueInput.length === 0 ? null : newValueInput;

      const result = await runSensitiveActionFlow(
        this,
        sensitiveAuth,
        {
          title: `Change ${param.label}`,
          dryRunLines: [
            `${dim}${param.effect}${this.theme.reset}`,
            `Current: ${currentValue ?? 'unset'}`,
            `Proposed: ${nextValue ?? 'unset'}`,
            `${this.theme.warning}Changes take effect after your next reboot.${this.theme.reset}`
          ],
          dangerLines: [param.sideEffects, `${dim}This modifies your kernel boot configuration via grubby.${this.theme.reset}`],
          actionLabel: 'Applying change'
        },
        () => applyKernelParam(param.key, nextValue, sensitiveAuth)
      );

      if (result.cancelledByUser) continue;
      if (result.success) {
        this.reportResult(result, 'Kernel parameter updated (effective after reboot)');
      } else {
        this.showError(`Failed to update kernel parameter: ${result.error || result.stderr}`);
      }
      await this.pause();
    }
  }
};
