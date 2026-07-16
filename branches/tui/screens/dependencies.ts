// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: dependencies
//
// The old version listed KNOWN_DEPENDENCIES but hardcoded 'ksshaskpass' as the
// install target, which was fine when that was the only entry. With the full
// catalogue it has to let the user pick, and it has to be honest about which
// entries it can actually install.
//
// The default view shows what is MISSING, because that is the actionable set —
// a wall of 50 green ticks buries the three things the user could fix.
import { dependencyService } from '../../shared/tuning/dependency-service.js';

const ACTION_METHODS = {
  i: { method: 'installDependency', label: 'install' },
  r: { method: 'reinstallDependency', label: 'reinstall' },
  x: { method: 'removeDependency', label: 'remove' }
};

function statusMarker(entry, theme) {
  const { success, dim, warning, reset } = theme;
  if (entry.installed) return `${success}[ok]${reset}`;
  if (entry.supported) return `${warning}[missing]${reset}`;
  return `${dim}[absent]${reset}`;
}

export const showDependenciesMixin = {
  async showDependencies() {
    let showAll = false;
    let statuses = null;

    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, primary, success, warning, accent } = this.theme;

      console.log(`${bold}🧩 Dependencies${reset}`);
      console.log(`${dim}External tools this app uses. Missing ones degrade features rather than break the app.${reset}\n`);

      if (!statuses) {
        this.showLoading('Checking installed tools');
        statuses = await dependencyService.checkAll();
        this.clearLoading();
      }

      const manager = await dependencyService.detectPackageManager();
      // Hide the other distro's tools: a Fedora user is not "missing" apt-get.
      const relevant = statuses.filter(entry => entry.relevant);
      const missing = relevant.filter(entry => !entry.installed);
      const installed = relevant.length - missing.length;

      console.log(
        `${success}${installed} installed${reset} ${dim}·${reset} `
        + `${missing.length > 0 ? warning : dim}${missing.length} missing${reset} ${dim}·${reset} `
        + `${dim}package manager: ${manager ?? 'none detected'}${reset}\n`
      );

      const shown = showAll ? relevant : missing;
      if (shown.length === 0) {
        console.log(`${success}Everything this app can use is installed.${reset}`);
      }

      // Numbering is over `shown`, so the number the user types always matches
      // the row they are looking at, in either view.
      let index = 0;
      let lastCategory = null;
      for (const entry of shown) {
        if (entry.category !== lastCategory) {
          console.log(`\n${primary}${bold}${entry.category}${reset}`);
          lastCategory = entry.category;
        }
        index += 1;
        console.log(`  ${accent}${String(index).padStart(2)}${reset}. ${statusMarker(entry, this.theme)} ${bold}${entry.label}${reset}`);
        console.log(`      ${dim}${entry.impact}${reset}`);
        if (!entry.installed && entry.setupHint) {
          console.log(`      ${warning}↳ ${entry.setupHint}${reset}`);
        }
      }

      console.log(
        `\n${dim}Commands: <number> details/act · a ${showAll ? 'show only missing' : 'show all'} `
        + `· f refresh · Enter back${reset}`
      );
      const answer = this.sanitizeInput(await this.ask(`${primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;

      if (answer === 'a') { showAll = !showAll; continue; }
      if (answer === 'f') { statuses = null; continue; }

      if (!/^\d+$/.test(answer)) {
        this.showWarning(`Unknown option: ${answer}`);
        await this.delay(800);
        continue;
      }

      const entry = shown[parseInt(answer, 10) - 1];
      if (!entry) {
        this.showWarning('No such entry.');
        await this.delay(800);
        continue;
      }

      const acted = await this.dependencyDetail(entry, manager);
      // Only re-probe when something actually changed; a detail view the user
      // just backed out of has not altered the system.
      if (acted) statuses = null;
    }
  },

  // Detail + actions for one dependency. Returns true if the system may have
  // changed, so the caller knows to re-probe.
  async dependencyDetail(entry, manager) {
    const { bold, dim, reset, primary, success, warning, danger } = this.theme;

    this.clear();
    this.printHeader();
    console.log(`${bold}${entry.label}${reset} ${dim}(${entry.binary})${reset}\n`);
    console.log(`${dim}Category:${reset} ${entry.category}`);
    console.log(`${dim}Status:${reset}   ${entry.installed ? `${success}installed${reset}` : `${warning}not installed${reset}`}`);
    console.log(`\n${bold}What it does:${reset}\n  ${entry.impact}\n`);

    if (entry.availability === 'base') {
      console.log(`${dim}This is part of the base system and is not managed here.${reset}`);
      await this.pause();
      return false;
    }

    if (entry.availability === 'thirdparty') {
      console.log(`${warning}Not in the distribution repositories, so it cannot be installed from here.${reset}`);
      if (entry.setupHint) console.log(`\n${bold}How to get it:${reset}\n  ${entry.setupHint}`);
      await this.pause();
      return false;
    }

    if (!entry.supported) {
      console.log(`${warning}No ${manager ?? 'package manager'} package for this tool on this system.${reset}`);
      await this.pause();
      return false;
    }

    console.log(`${dim}Package:${reset}  ${entry.packageName} ${dim}(via ${manager})${reset}`);
    console.log(`\n${dim}Commands: i install · r reinstall · x remove · Enter back${reset}`);
    const answer = this.sanitizeInput(await this.ask(`${primary}> ${reset}`)).toLowerCase();
    if (!this.running || answer === '') return false;

    const action = ACTION_METHODS[answer];
    if (!action) {
      this.showWarning(`Unknown option: ${answer}`);
      await this.delay(800);
      return false;
    }

    // Show the exact command before asking: this pops a polkit prompt and
    // changes installed software, so the user should see what they are agreeing
    // to rather than trusting a one-letter key.
    const preview = manager === 'apt' && answer === 'r'
      ? `pkexec apt-get install --reinstall -y ${entry.packageName}`
      : `pkexec ${manager === 'apt' ? 'apt-get' : 'dnf'} ${action.label} -y ${entry.packageName}`;
    console.log(`\n${dim}This will run: ${preview}${reset}`);
    if (answer === 'x') {
      console.log(`${danger}Removing this will disable: ${entry.impact}${reset}`);
    }
    const confirmAnswer = this.sanitizeInput(await this.ask('Proceed? (y/N) ')).toLowerCase();
    if (confirmAnswer !== 'y') return false;

    this.showLoading(`Running ${action.label}`);
    const result = await dependencyService[action.method](entry.id);
    this.clearLoading();
    this.reportResult(result, `${entry.label} ${action.label} succeeded`);
    await this.pause();
    return true;
  }
};
