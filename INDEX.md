# File Index

Current layout for Performance Mode Manager v2.0 (`branches/` architecture). Legacy `src/` was removed 2026-07-15.

## Entry points

| Path | Role |
|------|------|
| `package.json` | Scripts: `start:gui`, `start:tui`, `test`, `lint` |
| `branches/gui/main.js` | Electron main process + IPC |
| `branches/gui/preload.cjs` | Sandboxed IPC bridge |
| `branches/gui/gui-renderer.js` | GUI orchestration |
| `branches/tui/tui-app.ts` | Terminal UI (TypeScript; `npm run start:tui`) |

## Shared backend (`branches/shared/`)

| Path | Role |
|------|------|
| `monitoring/monitor-service.js` | Read-only stats (CPU/RAM/GPU/power/processes/…) |
| `monitoring/process-power-estimate.js` | Per-process wattage estimates |
| `monitoring/powertop-service.js` | Optional powertop CSV cross-check |
| `tuning/tuning-service.js` | Profiles, services, kill, sysctl |
| `tuning/core-profiles.js` | Profile + service metadata |
| `tuning/process-policy.js` | Protected/killable process lists |
| `tuning/kernel-cmdline-service.js` | grubby-based kernel params |
| `tuning/sensitive-auth.js` | Privileged auth helpers |
| `diagnosis/diagnosis-service.js` | Read-only findings |
| `apply-fix.js` | Diagnosis → tuning bridge |
| `safe-path.js`, `ipc-validate.js` | Input safety |
| `log.js` | Debug-gated logging (`PMM_DEBUG=1`) |

## GUI (`branches/gui/`)

| Path | Role |
|------|------|
| `enhanced-index.html` | Shell markup |
| `gui-monitor.js`, `gui-processes.js`, `gui-diagnostics.js` | Tab views |
| `gui-power.js`, `gui-kernel-params.js`, `gui-dependencies.js` | Newer tabs |
| `security-policy.js` | CSP, Permissions-Policy, Web API hardening |
| `appearance.js`, `gui-themes.css` | 25 themes |
| `i18n.js`, `locales/{en,ar}.json` | i18n + RTL |
| `notifications.js`, `app-state.js`, `storage.js` | UX state |

## Tests & tooling

| Path | Role |
|------|------|
| `tests/*.test.js` | `npm test` suite |
| `.eslintrc.cjs` | `npm run lint` |
| `AGENTS.md` | Maintainer checklist (read first) |
| `ARCHITECTURE.md` | Architecture deep dive |

## Deprecated historical docs

`README.md` (this tree's root), `USAGE_GUIDE.md`, `PROJECT_SUMMARY.md`, and `GETTING_STARTED.md` in older snapshots described v1 `src/` — superseded by the table above and [AGENTS.md](AGENTS.md) §5.