// TUI screen mixin: dependencies
import { dependencyService, KNOWN_DEPENDENCIES } from '../../shared/tuning/dependency-service.js';

export const showDependenciesMixin = {
  async showDependencies() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, success, danger } = this.theme;
      console.log(`${bold}🧩 Dependencies${reset}`);
      console.log(`${dim}Optional helpers this app can use for safer privileged actions.${reset}\n`);

      for (const dep of KNOWN_DEPENDENCIES) {
        const status = await dependencyService.checkDependency(dep.id);
        const marker = status.installed ? `${success}[installed]${reset}` : `${dim}[not installed]${reset}`;
        console.log(`${marker} ${dep.label} ${dim}— ${dep.description}${reset}`);
      }

      const dnfAvailable = await dependencyService.isDnfAvailable();
      if (!dnfAvailable) {
        console.log(`\n${danger}dnf is not available on this system — install/remove is unsupported here.${reset}`);
      }

      console.log(`\n${dim}Commands: i install · r reinstall · x remove · Enter back${reset}`);
      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (!['i', 'r', 'x'].includes(answer)) {
        this.showWarning(`Unknown option: ${answer}`);
        await this.delay(800);
        continue;
      }
      if (!dnfAvailable) {
        this.showWarning('dnf is not available on this system.');
        await this.delay(800);
        continue;
      }

      const actionLabel = { i: 'install', r: 'reinstall', x: 'remove' }[answer];
      console.log(`\n${dim}This will run: pkexec dnf ${actionLabel} -y ksshaskpass${reset}`);
      const confirmAnswer = (await this.ask('Proceed? (y/N) ')).toLowerCase();
      if (confirmAnswer !== 'y') continue;

      const method = { i: 'installDependency', r: 'reinstallDependency', x: 'removeDependency' }[answer];
      const result = await dependencyService[method]('ksshaskpass');
      this.reportResult(result, `ksshaskpass ${actionLabel} ${result.success ? 'succeeded' : 'failed'}`);
      await this.pause();
    }
  }
};
