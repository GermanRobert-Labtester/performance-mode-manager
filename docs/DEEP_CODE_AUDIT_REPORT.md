# Deep Code Audit Report — Seven-Sweep Audit (2026-07-19)

Auditor: Claude (Fable 5), Claude Code session 2026-07-19.
Scope: entire `branched-performance-mode-manager/` working tree, including the uncommitted
JS→TS migration left by previous agents (Codex, Grok, Antigravity, mistral-vibe).

Status: IN PROGRESS — sections are filled in as sweeps complete.

## 2. Baseline Results (Preflight, 2026-07-19)

Environment: Linux 7.1.3-201.fc44.x86_64, Node per repo engines (>=18), TypeScript 6.0.2, npm
(package-lock.json). Working tree: 557 deleted JS files, 168 modified, 592 untracked new files
(the in-flight JS→TS migration — treated as intentional work, preserved).

| Check | Command | Result | Notes |
|---|---|---|---|
| JS regression gate | `npm run check:no-js` | PASS | "No first-party JavaScript-family source files found." |
| Typecheck (GUI+shared, strict) | `tsc --noEmit --incremental false -p tsconfig.build.json` | PASS | |
| Typecheck (tests, strict) | `tsc --noEmit -p tsconfig.test.json` | **FAIL — 444 errors** | New untracked strict config; unfinished "strict errors → 0" push. Codes: TS7006×88, TS18047×86, TS7005×59, TS18048×49, TS2345×48, TS7034×33, TS2532×27, others. Affects ~42 test files + `branches/tui/{monitor-render,monitor-input,responsive}.ts` (pulled in via imports). |
| Typecheck (TUI, non-strict) | `tsc --noEmit -p tsconfig.tui.json` | PASS | Root/TUI `strict` still false (known follow-on). |
| Lint | `npm run lint` | PASS | 0 errors, 0 warnings (previous protected `timeline.ts` warning no longer present). |
| Format | `npm run format:check` | FAIL | Broad pre-existing baseline (~649 unformatted files listed); AGENTS.md records this as a known baseline failure — no mass formatting applied previously. |
| Unit/integration tests | `npm test` | **PASS 2356/2356** | 65.9s, 0 skipped, 0 todo. |
| `@ts-nocheck` inventory | grep | 19 files | Down from 50 at last Grok stamp. |

Known tracked blockers from AGENTS.md (not new discoveries):
- RPM packaging blocked on missing homepage/maintainer metadata (must not be fabricated).
- `PerformanceModeTUI.ask()` ERR_USE_AFTER_CLOSE under piped stdin — deliberate non-fix.
- `npm audit` advisories in `node-tar` via electron-builder (build-time only).

## 3. Unfinished Work Recovered

(To be completed during Sweep 1.)

- **UW-1** (RESOLVED): `tsconfig.test.json` was created strict (extends `tsconfig.build.json`) at 01:32
  2026-07-19 without fixing the resulting 444 errors; `npm run validate` was left failing.
  Detected via baseline run + git status (untracked tsconfigs, modified package.json).
  Recovery: fixed all 444 errors without weakening compiler settings — no `@ts-ignore`,
  no `@ts-nocheck`, no `as`-casts to silence errors, no config changes. ~60 test files
  plus 7 source files repaired. Fix classes:
  - TS7006/7034/7005 (implicit any params/arrays): explicit parameter types and typed
    array declarations (`const calls: string[] = []`).
  - TS18047/18048/2531/2532 (possibly null/undefined): `assert.ok(value)` narrowing from
    `node:assert/strict` (which also strengthens the tests), `?.` optional chaining in
    assertions, `?? ''`/`?? 0` coalescing in comparisons.
  - TS2345 (nullable args): coalescing or a preceding `assert.ok`.
  - Source-level root causes fixed rather than papered over in tests:
    - `branches/tui/monitor-render.ts` — full typing incl. exported `TuiTheme`,
      `RenderContextOptions` interfaces (28 errors).
    - `branches/tui/monitor-input.ts` — typed input parser; exported `KeyEvent` (type
      alias, not interface, so it stays assignable to `raw-session.ts`'s index-signature
      `TerminalKey`), `MouseClick`, `HitTarget` (8 errors).
    - `branches/tui/responsive.ts` — finite-number guards for terminal dimensions.
    - `branches/tui/screens/themesettings.ts` — annotated gallery groups
      (`keys: string[]`), fixing `never[]` inference leaking into consumers.
    - `branches/shared/linux-v4/app-behaviour-intelligence.ts` —
      `parseSsProcessConnections(text, pid)` pid param was inferred `null`-only from its
      default; typed `number | string | null` (the shapes it actually handles).
    - `branches/shared/ui/risk-levels.ts` — `riskLevelFor` widened to
      `string | null | undefined`, matching its documented fail-closed contract (tests
      exercise `riskLevelFor(undefined)` → `'high'`).
  Validation: `tsc -p tsconfig.test.json` 0 errors; `npm run validate` exit 0;
  `npm test` 2356/2356 pass.

- **UW-2** (RESOLVED): 17 non-protected TUI files still carried `@ts-nocheck` from the
  migration (the protected `tui-app.ts` used targeted `@ts-expect-error` markers instead;
  the protected `screens/timeline.ts` keeps its directive by instruction). Removed all 17
  directives and fixed every surfaced error — 186 strict errors (4 test-imported files)
  plus 47 loose-mode errors (14 files) — with zero suppressions and zero compiler-setting
  changes. Fix classes:
  - Full strict typing of `themes.ts` (`ThemePalette`/`TuiTheme`/`ColorMode` canonical
    home), `screens/themesettings.ts` and `screens/qol-stack.ts` (mixin
    `Mixin & ThisType<Host>` pattern with exported host interfaces), and
    `command-palette.ts` (`PaletteItem`/`PaletteRow`/`PaletteHost`/`PaletteState`).
  - New `branches/tui/screens/result-text.ts` (`failureText`, `resultField`): service
    tuning results are unions whose failure members carry `error` *or* `stderr`, and the
    TUI project compiles without `strictNullChecks`, where `if (result.success)` cannot
    narrow the failure branch. Replaced ~20 `result.error || 'fallback'` sites across
    advanced/amd/governance/health/memory/psi/security/settings/stability/systemops —
    also surfacing `stderr` detail that was previously dropped.
  - Host-interface widening to match the protected `tui-app.ts` implementation
    (`PaletteHost.ask` → `Promise<unknown>`, `KeySessionHost.delay` → `Promise<unknown>`);
    protected files untouched.
  - `monitor-fields.ts` typed process rows as `MonitorProcess`; optional
    `{ processView }` builder options; `monitor-layouts.ts` typed `renderLayout` opts.
  - `services.ts` metadata fallback typed `Partial<SafeServiceMetadata>`; `psi.ts`
    resources as `PSI_RESOURCES … as const` (matching `PsiResource`).
  **Latent runtime bugs found and fixed during removal** (P1, previously masked by
  `@ts-nocheck`):
  1. `screens/memory.ts` passed the `authenticate()` *result* instead of the auth
     *session* to `setMinFreeKbytes` and `applyOomScoreAdjust`; `screens/security.ts`
     did the same for `applyRestorecon`. The services call `authSession.runPrivileged(…)`,
     which is undefined on the result object → TypeError at apply time (the `m`, `w`,
     and restorecon commands could never succeed). Now pass `sensitiveAuth`.
  2. `screens/qol-stack.ts` `showHardwareSimilarity` called
     `suggestCommunityOptimisations()` with no fingerprint although the parameter was
     required — guaranteed TypeError. Root cause fixed in
     `shared/qol/hardware-similarity.ts`: fingerprint now defaults to
     `buildHardwareFingerprint()` (the function's own return expression already assumed
     an optional fingerprint).
  3. `screens/systemops.ts` printed `result.timerPath`/`result.path` and
     `screens/qol-stack.ts` read `verificationBadge`/`verification` off `UndoLogEntry`,
     which omitted fields the action log actually returns — `UndoLogEntry` extended with
     the optional fields; display sites probe safely.
  Validation: all three typechecks 0 errors; `npm run validate` exit 0; `npm test`
  2356/2356 pass. `@ts-nocheck` census after: 1 (protected `screens/timeline.ts` only).

## 4. Sweep-by-Sweep Results

### Sweep 2 — Functional Correctness and Bug Repair

Method. Blind pattern greps (global-regex `lastIndex` misuse, comparator-less
`sort`, radix-less `parseInt`, division by zero, empty catches) returned almost
nothing: the codebase guards these consistently. The productive technique for a
half-finished migration was a **semantic diff of every deleted `.js` against its
`.ts` successor** — all 555 deleted JS files have a sibling `.ts` (no module was
lost). Two AST passes over `HEAD:<file>.js` vs `<file>.ts` compared:

1. a *spine* of literal values, call targets and operators (type annotations
   contribute nothing, so a faithful translation yields an identical spine);
2. every regex literal, checked for continued existence anywhere in the TS tree.

463/555 files showed spine deltas; the overwhelming majority were **additions**
(`?? `, `String(...)`, `typeof x === 'number'`) — the migration's runtime
hardening. Deltas that *removed* something were reviewed individually. All 15
regex literals absent from the TS tree were reviewed and accounted for.

**FC-1 (P1) — Two barrel exports silently commented out.**
`branches/shared/audit/index.ts` and `branches/shared/qol/index.ts` each begin
with a header comment containing a **literal `\n` escape** rather than a newline,
folding the first `export … from` statement into the comment. Lost:
`actionLog`, `ActionLogService`, `makeActionLogId` (audit) and
`parseNaturalLanguage` (qol). No current module imports either barrel, so there
is no live failure — the public API surface was simply gone, and any consumer
would have received `undefined` with no compiler complaint. Repaired by
restoring the newline. A tree-wide grep confirms these were the only two
occurrences of this artifact.

**FC-2 (P2) — Renderer bundle load failure crashed the main process opaquely.**
`branches/gui/main.ts` discarded the promise from `mainWindow.loadFile(indexPath)`.
Electron rejects it for a missing or unreadable bundle, and the main process
installs no `unhandledRejection` handler, so the failure mode was process death
with a bare stack and no indication of which file was at fault. Repaired with a
`.catch` that logs the path via `error` from `shared/log.js`.

**FC-3 (P2) — Error handler dropped by an `await` rewrite.**
`branches/gui/gui-advanced.ts` previously ran the workload switch as
`this.setWorkload(wl).then(…).catch(err => logWarn('Workload change failed:', err))`.
The migration converted it to `await` statements inside `onClick`, which is
dispatched as `void this.onClick(event)` — so a rejecting `setWorkload` IPC call
became an unhandled rejection and a button that silently did nothing. Repaired
with a try/catch that logs and notifies. Every other `void`-dispatched handler
(`gui-psi`, `gui-governance`, `gui-stability`, `gui-health`, `gui-amd`,
`gui-automation`, `gui-linux-catalog-view`, `gui-optimization-loop`) was checked
by AST for awaits outside a `try`; in all of them the awaited methods
self-handle. This was the only gap.

**FC-4 (P2, security hardening) — 10 privilege and validation gates rewritten
from fail-closed to fail-open.** The migration replaced `if (!x.ok)` with
`if (x.ok === false)` at ten gates. Under the declared discriminated unions
(`AuthResult = {ok:true,…} | {ok:false,…}`) the two are equivalent, so **there is
no live bypass**; the reason for the rewrite is the Sweep-1 narrowing limitation
(a bare `!x.ok` does not narrow in the projects compiled without
`strictNullChecks`). But the forms differ for any result that is neither literal
`true` nor `false` — contract drift, a partial test double, a hand-built object —
where `!x.ok` denies and `x.ok === false` **admits**. On privilege gates that is
the wrong default. Restored fail-closed semantics using `x.ok !== true`, which
narrows in every project *and* denies anything that is not an explicit pass:

| File | Gate |
|---|---|
| `gui/ipc/developerSettings.ts` ×4 | developer-mode unlock, app-wide sudo cache, sudo-cache duration raise (two-password checks) |
| `shared/tuning/sensitive-auth.ts` ×2 | privileged-invocation validation and pre-auth inside `runPrivileged` |
| `shared/tuning/firmware-policy-service.ts` | firmware policy validation |
| `shared/tuning/cgroup-limits-service.ts` | cgroup limit validation |
| `shared/codex/codexscript-service.ts` | CodexScript parse gate |
| `shared/codex/plugin-host.ts`, `plugin-service.ts` | third-party plugin manifest validation |

**FC-5 (P3) — Security rationale comments restored** on
`shared/ipc-contracts/system-health.ts` `asMotdScript` ("Only accept MOTD scripts
generated by PMM…", and the per-line printf rule). The validator logic survived
the move intact, but the comments explaining *why* it is so restrictive did not —
and those are what stop a future change from loosening it.

#### Verified clean (reviewed, no repair needed)

- **All 15 regexes absent from the TS tree are improvements or safe rewrites.**
  Notably the migration *fixed* real bugs: `parseUnitWatchdogProps` had an
  unanchored `/WatchdogSec=(\S+)/` that matched `RuntimeWatchdogSec=` first and
  a `parseInt` that read `"1min"` as `1`, now anchored per-line with proper
  `U?Sec` and duration parsing; NVMe `critical_warning` parsed `0x(\d+)`
  (decimal-only, truncating hex) and is now `0x([\da-f]+)` base-16; LUKS keyslot
  counting handled one output format and now handles three, deduped.
- `gui-diagnostics` dropped its `\\`/`"` attribute-selector escaping in favour of
  `querySelectorAll` + `.find` comparison — not injectable at all. Improvement.
- `gui-systemd` consolidated five duplicated fresh-auth checks into one
  `command.freshAuth` flag; all five original gates retain `freshAuth: true` and
  `sched-default` **gained** one. `authenticate()` still wraps
  `authenticateFresh` (`{ force: true }`) — no weakening of re-authentication.
- USB udev rule writing replaced an inline `/^[0-9a-f]{4}$/i` pair with the
  canonical `asUsbDeviceId`, which validates the whole `vvvv:pppp` key and now
  also requires `enable` to be a boolean.
- The 98 empty/comment-only `catch` blocks are documented best-effort probes of
  optional Linux sysfs/hardware paths — the correct idiom here, not swallowing.
- Floating promises: every site either carries `.catch`, is `void`-marked with a
  self-handling callee, or was repaired above.
- `developerSettings` `caution` key ordering changed (explicit preset note used
  to be overwritten by a following spread — dead code; it is now effective).
  Reviewed as an intentional-looking fix and left in place.

Validation after Sweep 2: `tsc` build/tui/test projects and root `tsc --noEmit`
all exit 0; `npm run validate` exit 0; `npm test` exit 0, 2356/2356 pass.

### Sweep 3 — Security, Privacy, and Data Integrity

**Method.** Three passes. First, the Electron trust boundary end to end: window
construction, session handlers, CSP, the preload bridge, and what the renderer
can reach through it. Second, every path from renderer input to a privileged
effect — the pkexec argv validator, the sysfs/proc path guards, and the shell
escape hatches. Third, targeted scans: hardcoded secrets, `shell: true`,
interpolated command strings, prototype pollution, and non-atomic persistence.

The productive question throughout was not "is there a check?" but "does the
check actually constrain anything?" Two of the three findings below are gates
that existed, were reviewed, and did not hold.

**SEC-1 (P1) — Shell-shape allowlist could be bypassed by substring.**
`validatePrivilegedInvocation` constrains `pkexec bash -c <script>` to a small
set of shapes. Generic chains are held to strict rules (no `;`, no `$`, no pipes,
no substitution, first-word allowlist), but two "fixed shape" escape hatches are
checked *before* those rules and skip them entirely. The zram hatch tested for
two substrings anywhere in the script:

```js
const isZram = /\/sys\/block\/zram\*\/compact/.test(script)
  && /echo 1 > "\$d"/.test(script);
```

Any script *containing* that marker text was therefore accepted and run as root,
carrying whatever else it liked. Confirmed against the real predicate:

```
echo 1 > "$d" ; cp /etc/shadow /tmp/pwned ; echo /sys/block/zram*/compact   → accepted
```

This is the last gate before `pkexec`, so its failure mode is arbitrary root
command execution for anything that can reach `runPrivileged`. Repaired by
extracting the one real script to an exported `ZRAM_COMPACT_SCRIPT` constant and
comparing for equality; `psi-tuning-service` now sends that same constant, so
caller and gate cannot drift, and any future drift fails closed rather than
widening what is accepted. A red-first test covers four bypass shapes, and the
pre-existing test asserting the genuine script still passes is unchanged.

**SEC-2 (P2) — No navigation or window-open restriction.**
Electron imposes none by default, and there were zero occurrences of
`will-navigate`, `setWindowOpenHandler`, or `web-contents-created` in the tree.
The renderer holds a privileged IPC bridge, and it renders at least one live
external link (`gui-firmware.ts:605`, the OEM support URL — traced to a
hardcoded `OEM_CHANNELS` table, so not attacker-controlled, but a real
navigation source). Without a guard, a link either replaces the app with remote
content that inherits the bridge, or spawns a second Electron window.

Added `classifyNavigation` / `isSafeExternalUrl` / `installNavigationGuards` to
`security-policy.ts`: in-app navigation is confined to the renderer bundle
directory, `http(s)` is handed to the user's real browser, everything else is
refused, and `target="_blank"` never opens a second window. Registered at module
load in `main.ts`, before any window exists. Six tests; mutation-tested (see
below).

**SEC-3 (P2) — `execFileAsync` accepted a `shell` option.**
Every command in the codebase is built as an argv array precisely so that
arguments — device names, mount points, process command lines — can never be
re-parsed as shell syntax. But `ReadOnlyExecFileOptions` was
`Omit<…, 'encoding'>`, which still admits `shell`, and the option was spread
straight through to Node. No caller passes it today, so this was latent rather
than live; it is nonetheless a way to switch off the codebase's central
injection guarantee one call site at a time. `shell` is now omitted from the
option type, and `shell: false` is set after the spread so the guarantee also
holds for any call arriving without type checking.

**Verified sound (examined, no change needed).**
- `webPreferences`: `contextIsolation` on, `sandbox` on, `nodeIntegration` off,
  with a fail-closed assertion; CSP applied via `onHeadersReceived`; permission
  handlers default-deny with the deny list still load-bearing over the allow
  list; privileged Blink features disabled via `appendSwitch`.
- `preload.cts`: default-deny channel allowlist, IPC arity cap, and push events
  forward only explicitly whitelisted payload fields — never the raw
  `IpcRendererEvent` (a common contextBridge leak). `__PMM_DEBUG__` exposes a
  boolean read from the environment, nothing more.
- `safe-path.ts`: rejects null bytes, backslashes, relative paths, `..` before
  *and* after normalization, per-segment control characters and percent-encoding,
  and `/proc` re-root escapes (`root`, `cwd`, `fd`, `map_files`, `exe`, `mem`),
  then confines to separate read and write root allowlists. Guards are lexical,
  not symlink-resolving — correct here, since the trees are kernel-owned and an
  attacker able to plant symlinks in `/sys` is already root.
- `validatePrivilegedInvocation` otherwise: command basename allowlist, argv
  count and length bounds, null-byte rejection; shell chains reject `;`,
  newlines, `$`, backticks, pipes, and non-allowlisted first words. Both
  remaining variable-script call sites (`buildDebianGrubScript`, the `/etc`
  snapshot mirror) produce pure literals that satisfy the chain rules.
- `sanitizeErrorMessage` redacts `/home/<user>` and long hex tokens and strips
  control characters before anything reaches the UI.
- `cloneJsonRecord` rejects cycles, accessors, non-finite numbers, custom
  prototypes, and `__proto__`/`constructor`/`prototype` keys under depth, node,
  and string-length bounds, without invoking user code.
- Persistence is atomic (temp file + `rename`) in `tuning-service`, `json-db`,
  `rule-store`, and `kernel-tuning-service`.
- Secrets scan across `branches/`, `scripts/`, and JSON config: no hardcoded
  credentials. `shell: true`: zero occurrences. Interpolated command strings:
  one hit, `execFile('systemctl', ['is-active', \`${tool}.service\`])`, which is
  an array argument and not shell-interpreted.

**Mutation testing.** New tests were verified to have teeth by reintroducing
each defect and confirming failure: substring zram gate → 1 failure; dropped
`shell: false` → 1 failure; removed scheme check → 2; removed bundle-directory
confinement → 2; unregistered `setWindowOpenHandler` → 2. One mutation
*survived* — removing the `..` parent-segment check in `classifyNavigation` — 
which showed the check is unreachable, because WHATWG `URL` already collapses
traversal including the percent-encoded `%2e%2e` form during parsing. The
`startsWith` confinement is what actually does the work. The check was kept as a
backstop but its comment, which had claimed encoded traversal survived parsing,
was corrected to say what is true.

### Validation Gate A (after Sweep 3)

| Check | Command | Result |
|---|---|---|
| No stray JS | `npm run check:no-js` | exit 0 |
| Typecheck ×3 | `npm run typecheck` (build, test, tui) | exit 0 |
| Lint | `npm run lint` | exit 0 |
| Full validate | `npm run validate` | exit 0 |
| Root project | `npx tsc --noEmit` | exit 0 |
| Tests | `npm test` | exit 0 — **2364/2364 pass** (2356 at baseline, +8 added) |

No suppressions, no `@ts-ignore`/`@ts-nocheck`, no unsafe casts, and no compiler
settings weakened at any point in this sweep.

### Sweep 4 — Architecture and Maintainability

**Method.** Three passes. First, a module-graph walk from both entry points to
check the renderer/Node boundary. Second, a file-size and cohesion census.
Third, AST-based duplicate detection: every function body normalized (names and
literals stripped) and hashed, then clusters ranked by how far apart the copies
had drifted. The third pass is what produced everything below — and the payoff
was not "less code" but a user-facing gap the duplication was hiding.

**Boundary and size, verified sound.** The 86-module renderer graph contains
zero Node or Electron value imports, so the preload bridge remains the only
path across. 8 of 614 files exceed 800 lines; none were incoherent enough to
justify splitting during an audit sweep, and splitting them would have churned
files other agents are actively converting. Left alone deliberately.

#### AR-1 (P3) — `readSys` duplicated four times

`branches/shared/linux-deep/helpers.ts` exported a canonical `readSys`, and four
services carried byte-identical private copies: `advanced-tuning-service.ts`,
`linux-wide-service.ts`, `linux-surface-service.ts`, `codex-diagnostics-service.ts`.

Worth stating plainly: all four copies **did** call `assertSafeSystemPath`, so
this was not a security divergence. It was four places that would each have to
be found and fixed if the path rule ever changed.

The canonical version could not simply be imported. `linux-deep/helpers.ts` owns
the `RuntimeFeature`/`makeFeature` collector vocabulary, so importing it from
`monitoring/` and `codex/` would have pulled a feature layer into unrelated
services to obtain a two-line file read. Instead the primitive moved to a new
`branches/shared/sys-read.ts`, beside `exec.ts` and `safe-path.ts` where the
other shared primitives live, and `linux-deep/helpers.ts` re-exports it so the
`linux-v3`…`v7` helper barrels (`export * from '../linux-deep/helpers.js'`)
resolve `readSys` exactly as before.

`system-intelligence-service.ts:142` defines a same-named function that returns
`Promise<string>` and **throws** rather than returning `null`. That is a
different contract, relied on by its callers' error handling, so it was left
alone rather than folded in.

#### AR-2 (P2) — `commandAvailable` defined 19 times, one with reversed arguments

Fifteen byte-identical free functions, three benchmarking variants taking an
injectable exec, and one — `boot-optimization-service.ts:22` — declared as
`commandAvailable(execFn, binary)`. **Same name, same arity, opposite argument
order.** Moving a call between those two files would compile in the loose
projects and probe for whatever the exec function stringifies to, reporting
every optional tool as missing.

The duplication had also surfaced in the public API: `benchmarking/index.ts`
re-exported one copy as `compilationCommandAvailable` purely because `export *`
could not carry two identical functions of the same name.

All of it now routes through a single `commandAvailable(binary, execFn = execFileAsync)`
in `branches/shared/exec.ts`, argument order fixed binary-first, with the three
`boot-optimization-service.ts` call sites swapped. `BenchmarkExec` became an
alias of the new `CommandProbeExec` rather than a second identical declaration.
`package-upgrade-service.ts`'s private method, being exactly
`commandAvailable(binary, this.execFn)`, was folded in as well.

**Deliberately excluded:** `tuning-service.ts:618` is a *public* method whose
probe carries no explicit timeout (it inherits the wrapper's 8 s rather than the
3 s every other probe uses). Folding it in would change the behaviour of a
public API, which the duplication finding does not require. Left as-is and
recorded here rather than changed quietly.

#### AR-3 (P2) — the dependency-catalogue guard could not see 7 of its probe sites

`tests/dependency-catalog.test.ts` scans the tree for probes and asserts every
probed binary has a catalogue entry — the catalogue being what tells the user
which feature degrades when a tool is absent. Its regex was
`commandAvailable\('([^']+)'\)`: **one-argument calls only.** Every probe passing
an injected exec was invisible to it.

The consequence was not hypothetical. `make`, `gcc`, and `fio` are probed at
runtime, and all three were **missing from the catalogue** — precisely the
"silent degradation the user is never told about" that the test's own comment
says the catalogue exists to prevent. The guard was not failing; it was not
looking.

Repaired by widening the pattern to `commandAvailable\('([^']+)'[,)]` — which
AR-2's binary-first unification made sufficient — and adding the three entries
with impact text taken from what the code actually does on the missing path
(`storage-fio.ts` and `compilation-bench.ts` both return `available: false` and
skip the benchmark), not invented.

**Evidence, in order.** The widened regex was applied first and failed with
`binaries probed but absent from the catalogue: fio, gcc, make` — the gap
demonstrated before anything was fixed. Two mutations then separated the two
possible readings of that result:

| Mutation | Expected | Observed |
|---|---|---|
| Widened regex, `fio` entry deleted | fail | fail — `absent: fio` |
| **Original narrow regex, all three entries absent** | **pass** | **pass, 19/19** |

The second row is the finding: under the old guard the bug was invisible, which
is why it survived review. Three further mutations confirmed the new
`commandAvailable` tests hold — reversing the probe arguments failed 2 tests,
and making the `catch` return `true` failed 2.

#### Note on concurrent activity

The test total moved from 2364 (Gate A) to 2367 before any test was added in
this sweep. `tests/config-portability.test.ts` and `tests/headless-api.test.ts`
carry modification times after Gate A that do not correspond to any edit made
here, consistent with the other agents converting this repository in parallel.
Those +3 are not attributable to this sweep; this sweep's own additions are the
+3 that follow (2367 → 2370). Recorded rather than absorbed, since it means the
baseline in this document is not a fixed reference point.

### Validation (after Sweep 4)

| Check | Command | Result |
|---|---|---|
| No stray JS | `npm run check:no-js` | exit 0 |
| Typecheck ×3 | `npm run typecheck` (build, test, tui) | exit 0 |
| Lint | `npm run lint` | exit 0 |
| Full validate | `npm run validate` | exit 0 |
| Root project | `npx tsc --noEmit` | exit 0 |
| Tests | `npm test` | exit 0 — **2370/2370 pass** |

19 `commandAvailable` definitions reduced to 1; 4 `readSys` copies to 0; no
suppressions, no unsafe casts, no compiler settings weakened.

### Sweep 5 — Performance

**Method.** Measure first, then optimize, then measure again. An AST scan
classified every `await` inside a loop and every run of consecutive independent
`await`s, but the scan only produced *candidates* — 158 sequential-I/O loops, of
which most turned out not to matter. Ranking came from timing the real code
against this machine's `/proc`, `/sys`, and systemd. That ordering mattered: the
first hypothesis was wrong, and two of the three real findings were not
performance bugs at all but correctness bugs wearing performance clothing.

**The first hypothesis was wrong.** The obvious target was per-item sequential
I/O — 120 PIDs read one after another, and so on. Measured, those cost 6–27 ms
total: `/sys` and `/proc` are page-cache reads, and parallelizing them buys
almost nothing. Cost was concentrated instead in *subprocess spawns*, and above
all in a small number of individually expensive commands.

#### PERF-1 (P1, also a correctness bug) — a 3.9 s scan whose result was always discarded

`proc-syscall-intelligence.ts` ran `lsof -n -P`: an unfiltered enumeration of
every open file on the system. On this machine that is **61 MB of output over
~4 s**. `cmd()` caps stdout at 4 MB, so the child was killed with ENOBUFS,
`cmd` returned `null`, and the collector reported `lines: 1` computed from the
empty string.

So the app paid its single largest latency cost, every time, for a result it
threw away — and then showed the user a fabricated-looking inventory of one
line. Measured directly: `cmd('lsof -n -P') -> NULL after 3863 ms`.

The values actually rendered were a line count and a 400-character sample.
`/proc/sys/fs/file-nr` is the kernel's own counter for exactly that quantity, so
the scan was replaced with one cheap read. The seven `which` probes alongside it
were independent and now run concurrently through Sweep 4's shared
`commandAvailable`.

**`proc-syscall`: 3605 ms → 91 ms**, and the reported figure went from wrong to
correct.

#### PERF-2 (P2) — independent commands awaited one at a time

Two collectors awaited a run of mutually independent commands in sequence:
`codex-diagnostics-service.getServiceGraphSnapshot` (five systemd queries, plus
one `systemctl show` per unit for up to 80 units) and
`linux-v7/systemd-dev-intelligence` (six queries). `cmd()` resolves to `null` on
failure, so overlapping them cannot convert one command's error into a lost
snapshot.

The per-unit `systemctl show` calls went through a new
`branches/shared/async-pool.ts`. Bounded, not `Promise.all`: 80 simultaneous
`systemctl show` processes would trade a slow snapshot for a load spike on the
machine this app exists to keep responsive.

**An honest limit.** Concurrency recovered far less here than the call count
suggests, because `systemd-analyze` serializes against systemd itself. Measured
directly rather than assumed:

| | sequential | parallel |
|---|---|---|
| `systemd-analyze blame` + `critical-chain` | 1680 ms | 1427 ms |

That 1.4 s is a floor no amount of concurrency removes. It is why
`getServiceGraphSnapshot` improved to ~1.7 s rather than the ~0.9 s a naive
call-count estimate would predict.

#### PERF-3 (P1, correctness) — the SUID audit reported a false all-clear

Chasing an 11 s `find` in `hardening-shell-intelligence.ts` surfaced something
worse than its cost. `find /usr /bin /sbin -perm /6000 -type f -ls` exits **1**
whenever any directory is unreadable, and on a normal system one always is
(`/usr` holds root-only subtrees). `cmd()` discards stdout on non-zero exit — so
53 perfectly valid results were thrown away every run.

The consequence was a security panel stating **"0 setuid/setgid binaries under
/usr,/bin,/sbin"** with an `ok` status, on a machine with 53. `worldWritableScan`
failed the same way. A hardening audit that silently reports all-clear is worse
than one that reports nothing, because the user has no signal that it did not run.

Two root causes, fixed separately:

1. Added `cmdAllowingPartial`, which keeps stdout when the exit code is not the
   signal being read. Used only at the two `find` sites; `cmd`'s
   discard-on-failure contract is correct everywhere else and is now pinned by a
   test that asserts it.
2. `parseFindSuid` truncated to 40 rows, and both callers used the returned
   length as *the count* — understating every finding above 40 and holding
   feature 127's `> 80` escalation permanently out of reach. The audit could
   never warn, whatever it found. Both callers already slice their own display
   sample, so the cap was removed at the source.

Reported count across the two fixes: **0 → 40 → 53**, the last matching an
independent `find … | wc -l`.

#### Results

| Path | Before | After |
|---|---|---|
| `linux-v7` full snapshot | 3862 ms | **2098 ms** |
| ├ `proc-syscall` collector | 3605 ms | **91 ms** |
| └ `systemd-dev` collector | 2424 ms | 1894 ms |
| `getServiceGraphSnapshot` | 2459 ms | **1732 ms** |
| SUID audit finding count | 0 (false all-clear) | **53 (correct)** |

**Not done, deliberately.** `systemd-analyze` (~1.4 s) and `vmstat 1 2` (1 s by
design) are the remaining floors. Both could be cached, and caching is the only
thing that would move them — but `systemd-analyze blame` does update as units
restart, so a cache trades correctness of a diagnostics view for speed. That is
a product decision, not an audit repair; recorded in Remaining Risks instead.
The `find` walks remain inherently expensive (2–11 s depending on page cache);
only their correctness was in scope here.

### Validation (after Sweep 5)

| Check | Command | Result |
|---|---|---|
| No stray JS | `npm run check:no-js` | exit 0 |
| Typecheck ×3 | `npm run typecheck` | exit 0 |
| Lint | `npm run lint` | exit 0 |
| Full validate | `npm run validate` | exit 0 |
| Root project | `npx tsc --noEmit` | exit 0 |
| Tests | `npm test` | exit 0 — **2382/2382 pass** |

Mutations confirming the new tests hold: reverting `cmdAllowingPartial` to
discard stdout → 2 failures; replacing the bounded pool with `Promise.all` → 2;
restoring the 40-row truncation → 2.

### Sweep 6 — UI/UX Polish and Accessibility

The renderer starts from a strong position, and that shaped the sweep. Live
regions, `sr-only` bar text, `role="alert"` on error states, `escapeHtml`
discipline, a focus trap with opener restoration, and an APG-complete tab strip
(arrow/Home/End, RTL-aware direction) are all already present. A scan of all 61
`<button>` elements found **zero** without an accessible name; a scan of form
controls returned two hits, both false positives (inputs wrapped in `<label>`,
which is valid implicit association).

So the defects here are not missing infrastructure. They are places where
existing infrastructure is wired up incompletely, and — in three of the four
cases — where a test that should have caught it could not fail.

**UX-1 (P1) — three panels announce themselves as permanently loading.**
The shell ships 24 panels with `aria-busy="true"` so assistive technology knows
they have not populated yet. `#codex-content`, `#memory-content` and
`#security-content` never clear it on the panel root. That is not cosmetic:
`aria-busy` instructs a screen reader to *withhold* live-region updates, so the
three panels suppress the announcements they exist to make — and the shell's own
rule at `enhanced-index.html:792`

```css
[aria-busy="true"] { cursor: progress !important; }
```

leaves a loading cursor over the entire tab for every user, indefinitely.

What hid this is worth recording. All three modules *do* manage `aria-busy` —
on the individual action button they run. A reviewer, or a test, checking
whether the module "handles aria-busy" sees that it does. The new guard
therefore requires the clear to land on the bound root (`this.root`, a captured
`root`, or `getElementById('<id>')`), not on any element; the first draft of
that test matched too loosely and passed all three panels, which is how the
defect reproduced itself inside its own fix.

**UX-2 (P2) — the "everything is fine" state had no styling.**
The stylesheet defines `severity-healthy|warning|critical|info|suggestion`. Four
modules emitted **`severity-ok`**, which no stylesheet defines, across 5 sites.
Warning and critical rendered coloured; every *healthy* result rendered as plain
body text. The single state whose meaning is "nothing is wrong" was the only one
with no visual signal. `gui-linux-catalog-view.ts` already used
`severity-healthy`, which settles the intended name — so the repair is a rename
to the defined vocabulary, not a new CSS rule.

`severity-label` — the text companion that keeps status legible without relying
on hue — was emitted but had no rule at all, so it was added using existing
tokens, with `margin-inline-start` rather than `margin-left` because
`i18n.ts:74` flips `documentElement.dir` to `rtl` for Arabic.

**UX-3 (P2) — a guard that could not fail.** The test named *"interactive
controls in the shell expose accessible names"* asserted only that the controls
**exist**. It made no claim about names at all. This fixed no user-facing
defect — the markup is clean — and is recorded as a guard repair. Its blindness
is demonstrated rather than asserted: running the *original* assertions against
markup with a progressbar's `aria-label` stripped and a button's text emptied
gives **exit 0**. The replacement fails on both.

**UX-4 (P2) — unfinished work in the settings sub-navigation.** The main tab
strip wires all 31 tabs with `aria-controls` and all 31 panels back with
`aria-labelledby`. The settings sub-nav, added later, has neither: six tabs and
six panels with no association. A screen reader announces "Developer, tab" with
no indication of what it opens, into a panel that is an unnamed region.
Keyboard reachability is *not* affected — unlike the main strip these subtabs
carry no roving `tabindex`, so Tab still reaches all six.

#### Checked and found sound

Recorded so the absence of a finding is not mistaken for absence of a check:

- **Focus management.** All six `aria-modal` dialogs trap focus and restore the
  opener. `gui-command-palette.ts` does not use the shared `trapFocus` but
  implements an equivalent single-control trap with `Escape`, saved/restored
  `lastFocus`, and a documented reason — left alone.
- **Main tab strip.** Roving `tabindex` with full arrow/Home/End handling and
  `dir === 'rtl'` direction inversion. Correct as written.
- **Colour contrast.** Already enforced at WCAG AA across 23+ GUI themes and 15+
  TUI palettes by existing tests.

#### Validation (after Sweep 6)

| Check | Command | Result |
|---|---|---|
| No stray JS | `npm run check:no-js` | exit 0 |
| Typecheck ×3 | `npm run typecheck` | exit 0 |
| Lint | `npm run lint` | exit 0 |
| Full validate | `npm run validate` | exit 0 |
| Root project | `npx tsc --noEmit` | exit 0 |
| Tests | `npm test` | exit 0 — **2385/2385 pass** |

Ten mutations, all caught: dropping each of the three root `aria-busy` clears
(M1–M3); reintroducing `severity-ok` (M4); deleting the `.severity-label` rule
(M5); stripping a progressbar's `aria-label` (M6) and `aria-valuenow` (M8);
emptying a button's accessible name (M7); removing an `aria-controls` (M9); and
pointing an `aria-labelledby` at a non-existent id (M10).

The test total moved 2382 → 2385, matching exactly the three tests added here —
unlike Sweep 4, no concurrent-agent drift appeared during this sweep.

### Sweep 7 — Integration, Edge Cases, Testing and Release Readiness

Scope: the seams between the three surfaces (Electron GUI, TUI, headless API),
behaviour at those boundaries under bad or extreme input, the quality of the
guards that claim to cover them, and whether this tree can actually be shipped.

**INT-1 (P1, guard blindness) — a fourth IPC list nothing checked.**
Renderer→main traffic is mediated by four hand-maintained lists.
`tests/ipc-wiring.test.ts` is a genuinely thorough guard over three of them —
the preload `ALLOWED_CHANNELS` allowlist, the preload `invoke()` bridge, and the
`ipcMain.handle` registrations, including the dynamically registered
`MONITOR_METHODS` loop and the separate push-channel namespace. The fourth,
`INVOKE_METHOD_NAMES` in `branches/gui/renderer-api.ts`, had **no test
reference anywhere in the suite**.

That list is not advisory. `requireRendererApi()` binds each entry through
`requiredFunction()`, which throws on the first name the preload does not
expose, and it runs during renderer start-up — so a single stale entry does not
degrade one panel, it yields a **blank window**. The failure mode is
fail-closed by design, which makes drift maximally expensive rather than
maximally cheap. Nothing compared the list to anything.

The lists currently agree (154 renderer names ⊆ 191 exposed bridge methods;
187 allowlist entries; 183 handlers), so this fixed no live defect and is
recorded as a guard repair, not a bug fix.

**REL-1 (P1, blocker, deliberately not repaired) — the RPM cannot be built.**
`npm run build:gui` throws before packaging starts. electron-builder's
`FpmTarget.computeFpmMetaInfoOptions` requires a project `homepage` and an
`author` carrying an `email`; `package.json` has neither, and both errors are
raised together. The compile half is healthy — `build:gui:prepare` exits 0 and
the emitted tree resolves every runtime path, including `main.ts:381`'s
`../../assets/icon.png` → `build/assets/icon.png`. Only the RPM step is dead.

The repair is three fields of real-world identity, and the audit instruction
forbids fabricating RPM homepage/author/contact metadata. Left unrepaired and
carried to Remaining Risks; a plausible-looking invented URL would produce a
package that builds and ships a false maintainer contact.

**REL-2 (P2, unfinished work) — the shipped icon was used by nothing.**
`assets/icon.png` exists and the RPM target references it, but the desktop entry
asked for the stock `Icon=system-run` and `INSTALL.sh` never placed the bundled
icon in the theme. Repaired as one change, since naming an icon the installer
does not provide gives a *blank* tile — worse than the generic one.

**INT-2 (P2) — a failed launch was completely silent.**
The desktop entry runs `bin/performance-mode-manager` with `Terminal=false`, and
that script `exec`d `npm start`, which **compiles before launching**. Any
TypeScript error therefore made a double-click do nothing at all: no window, no
message, output visible only in the session journal. `exec` also meant no
failure handling was possible after that line. The launcher now observes the
exit status and reports through `kdialog`/`zenity`/`notify-send`.

**REL-3 (P2) / INT-3 (P3) — payload bloat, and a limit applied too late.**
`build.files` swept 568 source maps (6.7 MB) into the package against 3.2 MB of
actual JS. Separately, `importConfig`'s 1 MB `MAX_IMPORT_BYTES` limit was
enforced inside `parseImport` — against a string `readFile` had already fully
materialised. The limit that exists to bound the allocation ran after the
allocation. Now `stat`-checked first, reusing the same constant.

#### Checked and found sound

Recorded so that absence of a finding is not mistaken for absence of a check:

- **IPC channel wiring.** 183 handlers, 187 allowlist entries, no orphan in
  either direction; the 4 apparent unhandled channels are registered by the
  `MONITOR_METHODS` loop.
- **Preload argument cap.** `invoke()` rejects more than 4 arguments; the
  widest real call site passes 3 (`applyProcessIonice`).
- **Headless API socket.** Directory `0o700`, token file `0o600`, and the socket
  created under `umask 0o177` then `chmod 0o600` after `listen` — hardened
  before accepting connections, not after.
- **CSP and offline behaviour.** The policy is `default-src 'none'` with a
  documented, narrow exception for the Google Fonts stylesheet, and
  `--font-main`/`--font-mono` both carry full system fallbacks, so an offline
  launch degrades to system fonts rather than breaking.
- **Build output completeness.** Every asset the HTML references is copied by
  `scripts/gui-build-files.ts`; no stylesheet or locale is missing from the
  emitted tree.
- **Version strings.** "v2.0" is a product name used consistently across docs,
  locales and markup — not a drifted package version.

#### Validation

| Check | Command | Result |
|---|---|---|
| No stray JS | `npm run check:no-js` | exit 0 |
| Typecheck ×3 | `npm run typecheck` | exit 0 |
| Lint | `npm run lint` | exit 0 |
| Full validate | `npm run validate` | exit 0 |
| Root project | `npx tsc --noEmit` | exit 0 |
| GUI compile | `npm run build:gui:prepare` | exit 0 |
| Desktop entry | `desktop-file-validate` | exit 0 |
| Shell syntax | `bash -n` (launcher, INSTALL.sh) | exit 0 |
| Tests | `npm test` | exit 0 — **2395/2395 pass** |

Eleven mutations (M1–M11) were applied and all were caught. M2 initially
appeared to survive; the cause was that the `sed` never matched (the bridge
parameter is named `candidate`, not `callback`), so **no mutation had been
applied** — re-run with an explicit applied-mutation assertion, it was caught.
Every mutation run since asserts the edit landed before trusting the result.

The test total moved 2385 → 2395, matching exactly the ten tests added here.

## 12. Remaining Risks and Blockers

### Blocker — the RPM cannot be built

`npm run build:gui` throws before packaging begins. electron-builder's
`FpmTarget.computeFpmMetaInfoOptions` requires both a project `homepage` and an
`author` carrying an `email`; `package.json` declares neither, and both errors
are raised together.

**This is the single thing standing between this tree and a shippable package.**
It is not repaired here because the fix is three fields of real-world identity —
`homepage`, `author.name`, `author.email` — and the audit instruction forbids
fabricating RPM homepage/author/contact metadata. Only the maintainer can supply
them. Everything upstream of that step is healthy: `build:gui:prepare` exits 0
and the emitted tree resolves every runtime path.

A consequence worth stating plainly: because the RPM target cannot run, the
`"!build/**/*.map"` exclusion added in Sweep 7 follows electron-builder's
documented negation syntax but **has not been verified end-to-end**. It should
be confirmed on the first successful package build.

### Type-safety gap confined to the two protected files

Suppressions across the 777 first-party TypeScript modules:

| Suppression | Count | Location |
|---|---|---|
| `@ts-ignore` | 0 | — |
| `@ts-nocheck` | 1 | `branches/tui/screens/timeline.ts` |
| `@ts-expect-error` | 61 | `branches/tui/tui-app.ts` |

Every one sits inside a file this audit was instructed not to modify. No
suppression was introduced by any sweep. But the honest reading is that the TUI's
largest module is carrying 61 individually-suppressed type errors and its
timeline screen is not type-checked at all — so `npm run typecheck` exiting 0
overstates the tree's actual type safety. `tsconfig.tui.json` also runs with
`strict: false`, unlike the GUI and test projects. Lifting these is real work
that needs the host types the `timeline.ts` header refers to.

The remaining suppressions are 13 narrow `eslint-disable-next-line` comments,
almost all `no-control-regex` with a stated reason — legitimate, since stripping
ANSI/OSC sequences genuinely requires control characters in the pattern.

### Deferred by cost, not by difficulty

- **Command floors that only caching would move.** `systemd-analyze` (~1.4 s) and
  `vmstat 1 2` (1 s, self-timed) cannot be made faster at the call site; the
  `find` walks in the hardening scans are inherently 2–11 s. Adding a cache layer
  changes freshness semantics for a tool whose value is showing current state —
  a product decision, not an audit repair.
- **`tuning-service.ts:618`'s public `commandAvailable`** was deliberately left
  in place; it is part of the module's published surface.

### Environmental caveats

- **Concurrent agents.** Other agents (codex, mistral-vibe) have been converting
  JS→TS in this tree throughout. Test totals are therefore a moving reference:
  Sweep 4 saw drift, Sweeps 5–7 did not. Each sweep's count is recorded against
  the delta it introduced (Sweep 7: 2385 → 2395, exactly the ten tests added).
- **Uncommitted state.** Every repair is left in the working tree. Nothing was
  committed or pushed, per `AGENTS.md`. The `.ts` files from the migration remain
  untracked, so `git diff` does not show them — verification reads files directly.
- **What "verified" means here.** GUI and accessibility guards are
  source-analysis tests (the project has no DOM harness), so they verify the
  markup and module source, not a rendered browser. This matches the existing
  house pattern but is weaker than behavioural testing, and is the main reason
  the guard-blindness findings (AR-3, UX-3, INT-1) were possible in the first
  place.

## 13. Final Verification

### Module inventory

| Area | Modules |
|---|---|
| `branches/gui` (`.ts`) | 86 |
| `branches/gui` (`.cts`, preload) | 1 |
| — of which `branches/gui/ipc` | 36 |
| `branches/shared` | 481 |
| `branches/tui` | 50 |
| `scripts` | 2 |
| `tests` (`*.test.ts`) | 156 |
| **Total first-party TS** | **777** |

### Zero-JavaScript verification

A `find` across `branches/`, `scripts/` and `tests/` for `*.js`, `*.jsx`,
`*.mjs` and `*.cjs` returns **0 files**, independently confirming
`npm run check:no-js`. The only first-party JavaScript in the repository is the
compiled output under `build/`, which is generated and git-ignored.

### Hygiene

- `TODO` / `FIXME` / `XXX` in `branches/` and `scripts/`: **0**
- `console.log`: 690 occurrences, **all in `branches/tui/`**, where stdout is the
  user interface, plus 1 in a CLI script. **Zero in the GUI or shared layers.**

### Final command matrix

| Command | Purpose | Result |
|---|---|---|
| `npm run check:no-js` | No first-party JavaScript | exit 0 |
| `npm run typecheck` | 3 TS projects (build, test, tui) | exit 0 |
| `npm run lint` | ESLint across all five globs | exit 0 |
| `npm run validate` | check:no-js + typecheck + lint | exit 0 |
| `npx tsc --noEmit` | Root project | exit 0 |
| `npm test` | Full suite | exit 0 — **2395/2395 pass** |
| `npm run build:gui:prepare` | Clean + compile + copy assets | exit 0 |
| `npm run build:gui` | **RPM package** | **blocked — see REL-1** |
| `bash -n` (launcher, INSTALL.sh, VERIFY.sh) | Shell syntax | exit 0 |
| `desktop-file-validate` | Desktop entry | exit 0 |
