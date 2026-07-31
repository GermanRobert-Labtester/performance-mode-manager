// Theme gallery key session + numbered list fallback.
import { THEMES, type TuiTheme } from '../themes.js';
import {
  swatchFor,
  themeGalleryGroups,
} from './themesettings-gallery.js';
import { runThemeGallery } from './themesettings-gallery-run.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Host = any;

export { runThemeGallery };

function printThemeList(host: Host): string[] {
  const { bold, dim, reset, success } = host.theme;
  console.log(`${bold}🎨 Theme Selection${reset}`);
  console.log(`${dim}Color mode: ${host.theme.mode}${reset}\n`);

  let optionNumber = 0;
  const numbered: string[] = [];
  for (const group of themeGalleryGroups()) {
    console.log(`${dim}${group.label}${reset}`);
    for (const key of group.keys) {
      const theme: TuiTheme = THEMES[key];
      optionNumber += 1;
      numbered.push(key);
      const marker = key === host.themeKey ? `${success}✓${reset}` : ' ';
      console.log(
        `${marker} ${String(optionNumber).padStart(2)}. ${swatchFor(theme)}  ` +
        `${theme.primary}${theme.name}${reset}`,
      );
    }
  }
  return numbered;
}

export async function runThemeList(host: Host): Promise<void> {
  while (host.running) {
    host.clear();
    host.printHeader();
    const numbered = printThemeList(host);
    const { dim, reset } = host.theme;

    console.log(`\n${dim}Enter a number to apply, or press Enter to go back.${reset}`);
    const answer = await host.ask(`${host.theme.primary}Theme: ${reset}`);
    if (!host.running || answer === '') return;

    const index = /^\d+$/.test(answer) ? parseInt(answer, 10) - 1 : -1;
    const chosen = index >= 0 ? numbered[index] : undefined;
    if (chosen !== undefined) {
      host.setTheme(chosen);
      await host.saveConfig();
      console.log(`${host.theme.success}✓ Theme set to ${host.theme.name} (saved)${host.theme.reset}`);
      await host.delay(700);
    } else {
      console.log(`${host.theme.error}Invalid theme number.${host.theme.reset}`);
      await host.delay(800);
    }
  }
}
