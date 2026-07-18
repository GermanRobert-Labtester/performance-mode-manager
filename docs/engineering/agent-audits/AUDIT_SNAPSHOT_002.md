# AUDIT_SNAPSHOT_002 — Five-Sweep Deep Audit

- **Date:** 2026-07-18
- **Agent:** Claude Fable 5 (autonomous five-sweep engineering directive)
- **Repository:** performance-mode-manager / branched-performance-mode-manager
- **Branch:** master
- **Base commit at audit start:** `af0da51` (fix(tui): remove @ts-nocheck from fully typed files)
- **Numbering note:** No numbered snapshot series existed anywhere in the tracked
  tree, so the directive's fallback name (`AUDIT_SNAPSHOT_002`, increment 2 above
  an empty series) is used, placed in the repository's existing audit-docs
  directory. The next snapshot in this series should be `AUDIT_SNAPSHOT_004`.

## Scope and method

Five full sweeps over the entire repository (GUI Electron frontend, TypeScript
TUI, shared JS backend, tests, docs, build config), each with fresh observation,
evidence collection, root-cause analysis, remediation, and verification:

1. **Sweep 1** — baseline, critical flows, correctness, architecture truth
2. **Sweep 2** — architecture boundaries, contracts, dead code
3. **Sweep 3** — reliability, security, privacy, performance
4. **Sweep 4** — UI/UX, theme, accessibility, developer QOL
5. **Sweep 5** — adversarial re-audit of all audit changes, regression hunt,
   final validation

Protected pre-existing user modifications (`AGENTS.md`,
`branches/tui/tui-app.ts`, `branches/tui/screens/timeline.ts`) were inspected
read-only and left untouched and unstaged.

## Findings and remediation

### Fixed

| ID | Sweep | Severity | Finding | Fix |
|----|-------|----------|---------|-----|
| F-001 | 1 | CRITICAL | `validatePrivilegedInvocation` shell fallback (`isInternalScript`) re-tested conditions already rejected above, so it accepted **any** `sh\|bash -c` script — the shape allowlist never constrained anything. | Real shape allowlist in `branches/shared/tuning/sensitive-auth.js`: fixed shapes (oom_score_adj echo, zram compact loop) plus generic `&&`/`\|\|` chains restricted to `mkdir/cp/sed/update-grub/true` first words. Sweep 5 tightened generic chains further: any `$` or backtick is rejected (bare variable expansion; `$(`/backticks were already blocked globally upstream). Covered by `tests/sensitive-auth.test.ts` (all three real internal scripts pass; injection shapes rejected). |
| F-002 | 1 | HIGH | Diagnosis snapshot `withTimeout` never cleared its timer: every successful collector still fired a false "timed out" warning up to `ms` later and held the event loop. | Extracted `snapshotWithTimeout` in `branches/shared/diagnosis/diagnosis-service.js` with `clearTimeout` on settle + `unref`. New `tests/diagnosis-snapshot-timeout.test.ts` (3 tests). |
| F-004 | 2 | HIGH | Dependency-direction violation: `branches/shared/linux-v3/architecture-intelligence.js` imported from `branches/gui/a11y.js` (shared → gui). | Helper moved to `branches/shared/ui/a11y-text.js`; GUI re-exports it; guard test in `tests/wiring-deadcode-guards.test.ts` now walks all of `branches/shared` and fails on any gui/tui import. |
| F-005 | 2 | MEDIUM | `ps-tree` shipped as a runtime dependency but had zero imports anywhere. | Removed via `npm uninstall ps-tree`; two comments citing it as "the one runtime dependency" corrected (`config-portability-service.js`, `keybindings.js`). Runtime deps are now `tsx` only. |
| F-006 | 2 | MEDIUM | `package-branched.json` was a stale v2.0.0 manifest (broken `start:tui` pointing at a deleted `.js`, invalid `^latest` semver) that `START_HERE.md`/`BRANCHED_QUICKSTART.md` told users to copy over `package.json`, which would break the app. | File deleted; both quick-start docs now point at the real directory and drop the copy step. |
| F-007 | 3 | HIGH | Headless API client sockets had no `'error'` listener: one ECONNRESET/EPIPE from a vanished client (Ctrl-C'd script, crashed status bar) crashed the whole daemon. Late replies were also written to destroyed sockets. | `socket.on('error', () => socket.destroy())` plus `socket.destroyed` guards on both reply writes in `branches/shared/headless-api-service.js`. Deterministic regression test added (`tests/headless-api.test.ts`); pre-fix code confirmed to crash under the same event, post-fix confirmed to keep serving. |
| F-008 | 3 | HIGH | Electron permission handler allowed **any permission not on the deny list** (newer Chromium permission names slipped through), while simultaneously denying `clipboard-sanitized-write` — the exact permission the app's own Copy buttons (`navigator.clipboard.writeText` in gui-codex, command palette, governance) need. | `branches/gui/security-policy.js` is now deny-by-default with a one-entry allow list (`clipboard-sanitized-write`); the deny list remains load-bearing (overlap can never re-grant). `clipboard-read` stays denied. Four new tests in `tests/security-policy.test.ts`, including allow/deny overlap and future-permission default-deny. |
| F-009 | 3 | MEDIUM | Three interval owners (`psi-trigger-service.js`, `profiles-automation-service.js`, `safety/watchdog-rollback.js`) never `unref()` their timers, unlike every sibling service — a missed `stop()` would hang process exit. | `timer.unref?.()` added at all three start sites, matching the repo idiom. Watchdog host context verified: the interval is never the process's sole live handle. |

### Verified clean (no change needed)

- Preload bridge: strict channel allowlist, arity cap, event-payload re-shaping,
  zoom clamps (`branches/gui/preload.cjs`).
- CSP/security headers, Blink feature kill-list, Permissions-Policy; permission
  guards install before the `BrowserWindow` is created.
- Headless socket transport: 0700 config dir, 0o177 umask + 0600 socket, 64 KiB
  request cap, action allowlist.
- Privileged execution: every `runPrivileged` call re-validates argv shape and
  re-authenticates through the per-tab cache policy; no path bypasses the gate.
  (The AGENTS.md residual note about "surfaces without fresh gate" is a policy
  choice — which surfaces should force `authenticateFresh` — not a missing gate.)
- No credential material in logs (exec/sensitive-auth reviewed).
- Monitoring hot path already layered behind TTL LRU caches.
- Locale parity: en/ar both 972 keys, none empty; RTL direction set from locale
  with direction-aware keyboard navigation.
- Accessibility: WCAG AA contrast tests for both frontends; 0 unlabeled
  icon-only buttons out of 61; reduced-motion handled globally via
  `[data-effects]` wildcard rules.
- KDE theme sync (`kde-theme-source.js`): directory-watch for rename-safe
  updates, debounce with unref, size cap, XDG spec handling.

### Deferred (documented, not actioned — need owner decisions)

- **F-003:** `branches/shared/audit/` vs `branches/shared/agent-audit/` contain
  five same-named modules that have diverged (94–192 diff lines each);
  consolidation changes behavior and needs a decision on which semantics win.
- Unused `readline` import in `branches/tui/screens/timeline.ts:2` (the one
  ESLint warning). The file carries protected uncommitted user changes, so the
  one-line fix cannot be staged separately; fix after those changes land.
- `typecheck` and `typecheck:tui` npm scripts are identical aliases (cosmetic).

## Validation evidence

- `npm test` (node --test via tsx): **2239 pass, 0 fail** after Sweeps 1–4
  (baseline was 2229; +10 net new tests). Final post-Sweep-5 run recorded in the
  audit report accompanying the commit.
- `npx tsc --noEmit`: clean at every sweep boundary.
- `npm run lint`: 0 errors; 1 pre-existing warning in a protected file (above).
- F-007 verified both directions outside the runner: pre-fix service crashes
  with uncaught ECONNRESET, fixed service keeps serving.

## Uncertainty notes

- F-008's renderer-side effect (Copy buttons failing under the old policy) is
  established statically from Electron 28 permission semantics and call-site
  reading; the GUI was not launched in this headless environment.
- `net.Socket#resetAndDestroy` cannot raise a real RST on AF_UNIX sockets
  (`ERR_INVALID_HANDLE_TYPE`), so the F-007 regression test simulates the
  kernel-reported error deterministically on the server-side socket instead of
  racing real close timing.
