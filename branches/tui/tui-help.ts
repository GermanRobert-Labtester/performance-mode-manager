// Help overlay content for the TUI main menu.
import { renderHelpOverlay } from './command-palette.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Host = any;

export function showHelp(host: Host, scope = 'menu'): void {
  host.clear();
  host.printHeader();
  renderHelpOverlay(scope, host.theme, host.bindings).forEach((line: string) => console.log(line));

  const { bold, reset, dim, primary, success, accent, warning } = host.theme;
  console.log(`\n${bold}VISUAL INDICATORS:${reset}`);
  console.log(`  ${success}●${reset} ${dim}—${reset} Currently active selection`);
  console.log(`  ${dim}○${reset} ${dim}—${reset} Available option`);
  console.log(`  ${primary}← Active${reset}   ${dim}—${reset} Currently applied setting`);
  console.log(`\n${bold}STATUS COLORS:${reset}`);
  console.log(`  ${success}Green${reset}          ${dim}—${reset} Normal operation`);
  console.log(`  ${accent}Yellow${reset}         ${dim}—${reset} Moderate usage`);
  console.log(`  ${warning}Orange/Red${reset}    ${dim}—${reset} High usage/warning`);
}
