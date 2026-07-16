# Performance Mode Manager — 0.20.6 Alpha build RE_DESIGN-1005.1

**Product id:** `Product:Performance.manager.app:0.20.6-Alpha_build_RE_DESIGN-1005.1`  
**Date:** 2026-07-16  
**Channel:** Alpha / redesign build  

## Summary

Alpha redesign freeze after the **0.20.1** full-JS product cut. This build introduces a **partial TypeScript migration** (TUI + tests) while keeping the GUI and shared backend on JavaScript, plus multilanguage hardening from the deep audit.

## Stack

| Surface | Language | Runtime |
|---------|----------|---------|
| GUI (main / preload / renderer) | JavaScript | Electron |
| Shared backend (`branches/shared`) | JavaScript | Node |
| TUI | **TypeScript** | **`tsx`** (`npm run start:tui`) |
| Tests | **TypeScript** | `tsx --test` |

## Changes since 0.20.1

### TypeScript partial migration
- All of `branches/tui/**` → `.ts` (49 modules)
- All of `tests/**` → `.ts` (132 modules)
- Tooling: `tsconfig.json`, ESLint `@typescript-eslint`, Prettier, `VERIFY.sh` typecheck path
- Ambient boundary: `types/js-backend-shims.d.ts`, `types/feature-result.d.ts`

### Multilanguage hardening (audit remediations)
- `tsx` as **runtime dependency** (not only dev)
- TUI shebang: `#!/usr/bin/env -S tsx`
- `engines.node`: `>=18`
- electron-builder `files` includes `branches/**` + `types/**`
- Process policy protects `tsx`
- Docs/ops: never run plain `node` on TUI; always `npm run start:tui`

### Fully typed TUI modules (nocheck removed)
`responsive.ts`, `detect-background.ts`, `monitor-timeline.ts`, `monitor-mouse.ts`, `raw-session.ts`, `tui-constants.ts`; ProgressBar fields typed in `themes.ts`.

### Retained from 0.20.1 product line
Linux Deep → V7 diagnostics, platform health, QOL/verification/recovery, Codex, headless API, global search, tray/timeline/theming, security hardening.

## Run

```bash
npm install
npm test                 # 2215 tests (tsx)
npm run typecheck
npm run lint
npm run start:gui        # Electron (JS)
npm run start:tui        # Terminal UI (TS via tsx)
npm run start:headless
```

## Notes

- Alpha quality: remaining TUI screens may still use `// @ts-nocheck` for incremental typing.
- Shared collectors and GUI remain JS by design in this redesign phase.
