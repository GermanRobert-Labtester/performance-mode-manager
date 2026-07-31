// TUI screen mixin: diagnostics
import tuning from '../../shared/tuning/tuning-service.js';
import diagnosis from '../../shared/diagnosis/diagnosis-service.js';
import { applyDiagnosisFix } from '../../shared/apply-fix.js';

type ThemeColors = {
  bold: string;
  dim: string;
  reset: string;
  success: string;
  warning: string;
  danger: string;
  primary: string;
};

type Finding = {
  id: string;
  severity: string;
  title: string;
  detail: string;
  suggestedFix?: { label?: string };
};

type DiagnosticsHost = {
  running: boolean;
  theme: ThemeColors;
  selectedProfile: string;
  clear(): void;
  printHeader(): void;
  showLoading(message: string): void;
  clearLoading(): void;
  showError(message: string): void;
  showWarning(message: string): void;
  ask(prompt: string): Promise<string>;
  delay(ms: number): Promise<unknown>;
  pause(): Promise<void>;
  reportResult(result: unknown, message: string): void;
};

async function loadFindings(host: DiagnosticsHost): Promise<Finding[]> {
  host.showLoading('Checking system');
  try {
    const findings = await diagnosis.getFindings();
    host.clearLoading();
    return findings;
  } catch (error: unknown) {
    host.clearLoading();
    const message = error instanceof Error ? error.message : String(error);
    host.showError(`Failed to run diagnostics: ${message}`);
    return [];
  }
}

function printFindings(findings: Finding[], theme: ThemeColors): void {
  const { bold, dim, reset, success, warning, danger, primary } = theme;
  if (findings.length === 0) {
    console.log(`${dim}No issues detected.${reset}`);
    console.log(`\n${dim}Commands: r refresh · Enter back${reset}`);
    return;
  }
  const severityColor: Record<string, string> = { critical: danger, warning, info: primary };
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

async function applyFindingFix(host: DiagnosticsHost, finding: Finding): Promise<void> {
  console.log(`\n${host.theme.primary}Applying: ${finding.suggestedFix!.label}...${host.theme.reset}`);
  const result = await applyDiagnosisFix(finding.id);
  host.selectedProfile = tuning.getCurrentProfileKey() || 'none';
  host.reportResult(result, `${finding.suggestedFix!.label} applied`);
  await host.pause();
}

export const showDiagnosticsMixin = {
  async showDiagnostics(this: DiagnosticsHost) {
    while (this.running) {
      this.clear();
      this.printHeader();
      const { bold, reset } = this.theme;

      console.log(`${bold}🩺 Diagnostics${reset}`);
      const findings = await loadFindings(this);
      printFindings(findings, this.theme);

      const answer = (await this.ask(`${this.theme.primary}> ${this.theme.reset}`)).toLowerCase();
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
      await applyFindingFix(this, finding);
    }
  },
};
