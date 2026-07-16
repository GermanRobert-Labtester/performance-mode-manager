// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
// TUI screen mixin: diagnostics
import tuning from '../../shared/tuning/tuning-service.js';
import diagnosis from '../../shared/diagnosis/diagnosis-service.js';
import { applyDiagnosisFix } from '../../shared/apply-fix.js';

export const showDiagnosticsMixin = {
  async showDiagnostics() {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, dim, reset, success, warning, danger, primary } = this.theme;

      console.log(`${bold}🩺 Diagnostics${reset}`);
      this.showLoading('Checking system');
      let findings = [];
      try {
        findings = await diagnosis.getFindings();
        this.clearLoading();
      } catch (error) {
        this.clearLoading();
        this.showError(`Failed to run diagnostics: ${error.message}`);
      }

      if (findings.length === 0) {
        console.log(`${dim}No issues detected.${reset}`);
        console.log(`\n${dim}Commands: r refresh · Enter back${reset}`);
      } else {
        const severityColor = { critical: danger, warning, info: primary };
        findings.forEach((finding, idx) => {
          const color = severityColor[finding.severity] || dim;
          console.log(`${String(idx + 1).padStart(2)}. ${color}[${finding.severity.toUpperCase()}]${reset} ${bold}${finding.title}${reset}`);
          console.log(`    ${dim}${finding.detail}${reset}`);
          if (finding.suggestedFix) {
            console.log(`    ${success}Fix available:${reset} ${finding.suggestedFix.label} ${dim}(type ${idx + 1} to apply)${reset}`);
          }
        });
        console.log(`\n${dim}Commands: <number> apply fix · r refresh · Enter back${reset}`);
      }

      const answer = (await this.ask(`${this.theme.primary}> ${reset}`)).toLowerCase();
      if (!this.running || answer === '') return;
      if (answer === 'r') continue;

      const index = parseInt(answer, 10) - 1;
      const finding = findings[index];
      if (!finding) {
        this.showError(`Unknown option: ${answer}`);
        await this.delay(800);
        continue;
      }
      if (!finding.suggestedFix) {
        this.showWarning('No automatic fix available for this finding.');
        await this.delay(1000);
        continue;
      }

      console.log(`\n${this.theme.primary}Applying: ${finding.suggestedFix.label}...${this.theme.reset}`);
      const result = await applyDiagnosisFix(finding.id);
      this.selectedProfile = tuning.getCurrentProfileKey() || 'none';
      this.reportResult(result, `${finding.suggestedFix.label} applied`);
      await this.pause();
    }
  }
};
