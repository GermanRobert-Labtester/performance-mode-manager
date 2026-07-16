# Improvement Backlog — Code Review Findings (0.10.7)

> Generated from a sweep of `branches/` on 2026-07-15. This is a **worklist only** —
> no code has been changed. Each item lists severity, evidence (`file:line`), the
> problem, a concrete fix, and a rough effort estimate. Work top-down within each
> section; the Architecture section proposes the pipeline split you asked for.
>
> Baseline health at time of review: **260/260 tests pass, eslint clean.** The
> codebase is well-written and defensively coded — most items below are
> *robustness, maintainability, and structure* rather than active crashes.

Severity legend: **P0** data-loss/security · **P1** real bug/behavioral gap ·
**P2** reliability/perf · **P3** maintainability/style.

> ✅ **Execution log (2026-07-15, this session).** The following were implemented and
> verified (**279/279 tests pass, eslint clean**):
> - **§7.2** `zramCompactHint` no longer reports false success when unauthed — returns
>   `{ success: false, needsAuth: true }`.
> - **§7.4** cgroup limits are no longer apply-only: added `removeProcessLimits(pid)`,
>   `reclaimDeadLimits()` (+ pure `selectStaleLimits`/`isPidAlive`), startup reclaim in
>   `main.js`, and a full "Clear limit" vertical slice (IPC → preload → renderer →
>   governance UI + `govClearLimit`/`govLimitCleared` in en+ar). New `tests/cgroup-limits.test.js`.
> - **§3.1 / §2.1 / §2.2** new `branches/shared/exec.js` (default 8 s timeout + 8 MB
>   maxBuffer); migrated the 6 pure-read services (monitor, amd, platform, systemd-admin,
>   boot-optimization, powertop). Privileged/interactive paths intentionally left on their
>   own exec (an 8 s timeout would kill a `pkexec` prompt). New `tests/exec.test.js`.
> - **§7.1** removed shell-string interpolation from 4 privileged sysfs writes
>   (desktop-stability ×2, system-health, advanced-tuning) — values/paths now pass as
>   quoted argv positional params, never into the root shell string.
> - **§3.4 / §5.1 (partial)** new `tests/ipc-wiring.test.js` enforces preload↔main channel
>   parity (no hung invokes, no dead handlers, allowlist in sync).
>
> **Deferred (unchanged):** §3.2 `gui-renderer.js` large-file split — multi-session refactor. §7.5 (recovery dedup) and §7.6 (renderer listener audit)
> left as-is pending profiling / lifecycle tracing.
> **Fixed this session:** §3.3 full IPC registrar split, §3.5 validator split, and §3.2 `tui-app.js` split (into 18 screen mixins) are complete.
>
> ✅ **Audit remediation (2026-07-15, this session).** Added 19 regression cases in
> `tests/audit-regressions.test.js` and fixed privileged-writer path validation,
> shell-free fallback writes, partial-PID acceptance, cgroup PID canonicalization,
> logrotate/locale/resolved.conf parsing, and MOTD shell interpolation. See
> `CHANGELOG.md` for the concise release-note record.

> ⚠ **Concurrent edits in progress (observed 2026-07-15, later same day).** While
> the round-2 sweep ran, the working tree was being actively modified by another
> session/process. Several items below are **already being implemented** — see the
> status table in §7.3. Findings here were re-verified against the live tree at
> review time, but treat the tree as moving: re-check `git diff HEAD` before acting.

---

## 1. Correctness & behavioral bugs

### 1.1 — PSI auto-remediation silently no-ops privileged actions `P1`
- **Evidence:** `branches/gui/main.js:702` calls
  `psiTuning.applyRemediation(trigger.action)` with **no `authSession`**, whereas the
  user-initiated IPC path `applyPsiRemediation` (`main.js:605-610`) passes
  `sensitiveAuth` for `drop_caches`/`zram_compact`.
- **Why it's a bug:** In `branches/shared/tuning/psi-tuning-service.js:68-75`,
  `dropCaches`/`zramCompactHint`/`proactiveOomKill` fall back to a privileged path
  only when an `authSession` is present; with `authSession = null` and the app not
  running as root, the action fails and is swallowed by the `.catch()` at
  `main.js:702`. A user who configures a `drop_caches` or `oomd_kill` **auto**-trigger
  gets a trigger that fires, logs, and does nothing.
- **Fix options:** (a) pass a non-interactive auth handle into the auto path, or
  (b) in the trigger UI/validator, mark privileged actions as "manual-only" and
  surface a notification prompting the user to apply, or (c) document that auto
  actions require the app to run privileged. Decide the intended product behavior
  first — this is a design decision, not a one-liner.
- **Effort:** M (needs a product decision + wiring).

### 1.2 — `readProcessSample` parses `priority` with a double `parseInt` `P3`
- **Evidence:** `branches/shared/monitoring/monitor-service.js:232`
  `priority: Number.isFinite(parseInt(parts[2], 10)) ? parseInt(parts[2], 10) : 0`
- **Why:** Runs in the per-process hot loop (every poll, up to `MAX_PROCESS_LINES`
  rows). Parses the same field twice. Correctness is fine; it's wasted work on a hot
  path and reads awkwardly.
- **Fix:** `const priority = parseInt(parts[2], 10); ... priority: Number.isFinite(priority) ? priority : 0`.
- **Effort:** XS.

> Note: broad grep sweeps for the usual footguns came back clean — `parseInt` is
> radix-10 everywhere, no `.sort()`-on-numbers bugs (`boot-optimization-intelligence.js:59`
> sorts strings), no `forEach(async)` fire-and-forget, no `.reduce` without a seed,
> no stray `console.log` in non-TUI production code, no TODO/FIXME debt markers.

---

## 2. Reliability & robustness (subprocess layer)

### 2.1 — Subprocess calls have no default timeout `P2`
- **Evidence:** ~140 `execFileAsync(...)` call sites across `branches/shared/**`;
  the large majority omit a `timeout` option (only a handful — e.g.
  `reporting/benchmark-service.js`, `monitoring/firmware-validation-service.js` —
  set one).
- **Why it matters:** A hung child process (a `pkexec` prompt that is never
  answered, `journalctl` on a pathological journal, a stuck `lsblk`/`fwupdmgr`)
  leaves the `await` pending forever. The originating IPC handler never resolves and
  the renderer's `invoke()` hangs. There is no global backstop.
- **Fix:** Centralize exec (see 3.1) with a default `timeout` (e.g. 8s for reads,
  longer/explicit for privileged mutations) and consistent `SIGTERM`-on-timeout.
- **Effort:** M (mostly the shared-helper refactor in 3.1).

### 2.2 — Inconsistent / missing `maxBuffer` `P2`
- **Evidence:** only 18 `maxBuffer` usages across ~140 exec sites.
  `monitor-service.js:189` correctly sets `4MB` for `ps`, but many list-producing
  commands (`journalctl`, `systemctl list-*`, `dmesg`, `lsblk`, `fwupdmgr get-*`)
  rely on Node's **1 MB default**.
- **Why:** Exceeding 1 MB rejects with `ERR_CHILD_PROCESS_STDIO_MAXBUFFER`; several
  of these paths swallow the error and return an empty/partial result, so the user
  silently sees "no data" on large systems.
- **Fix:** Set a sane default `maxBuffer` in the shared exec helper (e.g. 8 MB) and
  override per-call where a hard cap is desired.
- **Effort:** S once 3.1 lands.

---

## 3. Architecture & DRY

### 3.1 — `promisify(execFile)` duplicated in ~25 modules `P2`
- **Evidence:** `const execFileAsync = promisify(execFile);` appears verbatim in
  `monitor-service.js`, `tuning-service.js`, `amd-service.js`, `firmware-service.js`,
  `psi-service.js`, `platform-service.js`, `dependency-service.js`, … (~25 files).
- **Fix:** Add `branches/shared/exec.js` exporting a single wrapper that applies
  default `timeout` + `maxBuffer` + error normalization (reuse `sanitizeErrorMessage`).
  Every service imports it. This is the single change that resolves **2.1 and 2.2**
  globally and gives one place to add tracing/allow-list auditing later.
- **Effort:** M (mechanical; ~25 import swaps + tests).

### 3.2 — Files exceeding the 800-line guideline `P2/P3`
| File | LOC | Suggested split |
|---|---|---|
| `branches/tui/tui-app.js` | **2984** | Extract per-screen views, input router, and the render loop into `tui/screens/*`, `tui/input.js`, `tui/render-loop.js` (mirror the GUI's `gui-*.js` decomposition). Highest-value refactor in the repo. |
| `branches/gui/gui-renderer.js` | **1631** | Extract per-tab controllers; renderer keeps only bootstrap + tab-router. |
| `branches/shared/monitoring/monitor-service.js` | **1133** | Split readers by domain into `monitoring/readers/{cpu,mem,disk,net,gpu,process}.js`; keep `monitor-service.js` as a thin orchestrator over `settleReaders`. |
| `branches/shared/tuning/tuning-service.js` | **938** | Extract `cpufreq`, `io`, `network`, `service`, `profile` mutators (several siblings already exist as `*-tuning-service.js` — continue that pattern). |
| `branches/gui/gui-monitor.js` | **860** | Split chart/render helpers from panel wiring. |
- **Effort:** L (do one file per PR; see roadmap §6).

### 3.3 — `main.js` is a 79-handler monolith `P2`  ← *primary pipeline-split target*
- **Evidence:** `branches/gui/main.js` — 725 LOC, **79 `ipcMain.handle` calls**,
  ~40 service imports, all inline.
- **Fix — registrar pattern:** give each domain a
  `branches/gui/ipc/<domain>.js` exporting `register(ipcMain, deps)`. Domains:
  `monitoring`, `profile`, `diagnosis`, `firmware`, `amd`, `psi`, `system-health`,
  `desktop-stability`, `kernel`, `dependencies`, `intelligence`, `governance`.
  `main.js` shrinks to a ~40-line bootstrap: build the `deps` object once, then
  `for (const reg of registrars) reg(ipcMain, deps)`. Each domain file is small,
  independently reviewable, and independently testable.
- **Payoff:** exactly the "smaller pieces for faster reviews / edits / new features"
  goal — a new feature touches one domain file plus its validator, not a 725-line hub.
- **Effort:** M–L.

### 3.4 — IPC channel list is triple-maintained (drift risk) `P2`
- **Evidence:** `preload.cjs` hardcodes **84** `invoke('channel')` bridges;
  `main.js` registers **79** handlers; the renderer calls them by string. Three
  hand-kept lists that must agree. (A parity check I ran previously found them
  aligned today, but nothing enforces it.)
- **Fix:** Define channels once in `branches/shared/ipc-channels.js` (name + arg
  arity). Generate `preload.cjs`'s bridge from it, and add a test asserting every
  channel has both a preload bridge and a `main` handler. Kills an entire class of
  "renderer calls a channel with no handler → hung promise" bugs.
- **Effort:** M.

### 3.5 — `ipc-validate.js` is a 473-line cross-domain god module `P3`
- **Evidence:** ~50 `as*` validators for every domain in one file.
- **Fix:** Split per domain (`validate/{firmware,psi,kernel,amd,...}.js`) and
  co-locate each with its `ipc/<domain>.js` from 3.3. Re-export a barrel for
  backward compat during migration.
- **Effort:** S–M (mechanical, moves with 3.3).

---

## 4. Performance

- **4.1 `P2`** — Default subprocess `timeout`/`maxBuffer` (items 2.1/2.2) are the
  main reliability-perf wins: bounded worst-case latency and no silent truncation.
- **4.2 `P3`** — `monitor-service.js:232` double-parse (item 1.2), hot loop.
- **4.3 (verify, likely fine)** — Intelligence snapshots (`system-intelligence`,
  `amd`, `firmware`, `system-health`) are exec-heavy. `monitor-service` and
  `powertop-service` already cache (TTL + in-flight dedup). **Action:** confirm each
  `get*Snapshot()` invoked on a GUI timer/tab-open is cached with a short TTL; add
  the same `getOrSet`/in-flight guard where a snapshot is recomputed on every tab
  switch. (Not a confirmed regression — a spot-audit item.)

*(No un-throttled expensive refresh was found: `powertop.refresh()` at
`powertop-service.js:85-105` is already interval-throttled with in-flight dedup.)*

---

## 5. Testing & process guards

- **5.1** — Add the IPC parity test from 3.4 (preload ↔ main ↔ channel manifest).
- **5.2** — Add a "no unbounded exec" lint/test once 3.1 lands: assert every exec
  goes through the shared helper (grep-based unit test or an eslint `no-restricted-imports`
  rule on `child_process` outside `shared/exec.js`).
- **5.3** — Locale en↔ar parity is now guarded
  (`tests/accessibility.test.js`, added in 0.10.7) — keep that pattern if more
  locales are added.

---

## 6. Suggested rollout roadmap (small, reviewable PRs)

1. **PR-1 (S):** `shared/exec.js` helper w/ default timeout + maxBuffer; migrate 2–3
   services as the proof. *(unblocks 2.1, 2.2, 4.1)*
2. **PR-2 (S):** finish migrating remaining services to `shared/exec.js`; add 5.2 guard.
3. **PR-3 (XS):** fix 1.2 double-parse; decide + implement 1.1 PSI-auth behavior.
4. **PR-4 (M):** `ipc-channels.js` manifest + generated preload + parity test (3.4/5.1).
5. **PR-5 (M–L):** split `main.js` into `gui/ipc/<domain>.js` registrars (3.3),
   moving validators alongside (3.5). One or two domains per PR.
6. **PR-6…(L):** decompose the oversized files (3.2), one file per PR, starting with
   `monitor-service.js` (clean reader boundaries) then `tui-app.js`.

Ordering rationale: shared exec first (widest safety win, smallest diff), then the
channel manifest (locks correctness), then the structural splits (which are safe to
do incrementally once the seams above exist).

---

## 7. Deeper inspection — round 2 (2026-07-15, later)

Second, deeper pass focused on the privileged-write surface, the process→consumer
data contract, and the PSI remediation paths.

### 7.1 — Privileged `bash -c` writes use string interpolation `P2` (defense-in-depth)
- **Evidence (verified in live tree):**
  - `branches/shared/tuning/desktop-stability-tuning-service.js:34`
    `runPrivileged('bash', ['-c', \`echo ${n} > ${row.path}\`])`
  - `branches/shared/tuning/system-health-tuning-service.js:66`
    `runPrivileged('bash', ['-c', \`echo ${control} > ${sysfsPath}\`])`
  - `branches/shared/monitoring/advanced-tuning-service.js:89`
    `runPrivileged('bash', ['-c', \`echo ${policy} > /sys/kernel/mm/transparent_hugepage/enabled\`])`
- **Assessment:** **Not exploitable today** — every interpolated value is upstream-
  validated (numeric sysctl values, allowlisted enum like `always|madvise|never`,
  regex-checked sysfs paths, static config-table paths). Severity is therefore
  *hardening*, not active RCE. But it is the **same anti-pattern** as the heredoc
  injection already being fixed (§7.3), and it is only safe as long as every caller's
  validator holds — a fragile invariant spread across many files.
- **Fix:** Route all privileged sysfs/proc writes through the new argv-based
  `writePrivilegedFile` (or a `tee`-based `runPrivileged('tee', [path])` with content
  on stdin). No user-influenced value should ever reach a root shell string. This
  retires the whole `echo ${x} > ${path}` family.
- **Nit:** `desktop-stability-tuning-service.js:34` interpolates the raw `row.path`
  in the fallback even though the direct-write branch already computed a validated
  `safe = assertSafeSystemPath(row.path)` (line 29). Use `safe` in both branches.
- **Effort:** M (moves naturally with the §7.3 heredoc migration).

### 7.2 — `zramCompactHint` reports success while doing nothing `P2`
- **Evidence:** `branches/shared/tuning/psi-tuning-service.js:79-88`. When called
  without an `authSession`, it verifies `zramctl` exists and returns
  `{ success: true, action: 'zram_compact', note: '…may require root' }` — but never
  performs any compaction.
- **Why it's a bug:** Callers treat `success: true` as "the action ran." The PSI
  auto-trigger and the manual GUI/TUI paths will show a success toast for a no-op.
  A false success is worse than an honest failure — the user believes memory was
  reclaimed when it wasn't.
- **Fix:** Return `{ success: false, needsAuth: true, note: … }` (or a distinct
  `applied: false` flag) when it cannot actually compact, and let the UI surface
  "requires elevated auth." Pairs with §1.1 (auto-trigger now passes auth for
  `zram_compact`, so with auth this path already does the real work).
- **Effort:** S.

### 7.3 — Status: items already being remediated in the live tree
Cross-reference so this backlog isn't double-worked. Verified via `git diff HEAD`
during round 2:

| Item | Where | In-flight status |
|---|---|---|
| **Heredoc → root injection** (untrusted file content could close `<<'PMM_EOF'` and run as root) | new `shared/tuning/privileged-file-write.js`; `cron-migration`, `dracut-tuning`, `systemd-hardening` | **Being fixed (P0).** New argv/`cp`-based writer; heredoc callers migrating. |
| §1.1 PSI auto-remediation auth | `gui/main.js:687-693` | **Fixed.** Auto path now validates action + passes `sensitiveAuth` for `drop_caches`/`zram_compact`. (UX note: interactive auth prompted from a background timer — confirm desired.) |
| oomd `memoryMb` field mismatch (candidate scored on `undefined` memory → picked by CPU only) | `psi-tuning-service.js:99` | **Fixed.** Now `memoryMb: rss / 1MiB` with a clarifying comment. |
| `reniceBackground` inverted guard (`< 5` skipped the wrong set) | `psi-tuning-service.js:45` | **Fixed.** Now `>= 5 continue` (skip already-niced). |
| Dependency IPC handlers passed **unvalidated** id strings to package-manager commands | `gui/main.js` `check/install/reinstall/removeDependency` | **Fixed.** Now gated by new `asDependencyId` + `safeIpc`. |
| systemd-intelligence / cron-migration / gui-{amd,firmware,stability} | various | **In flight** (not yet reviewed by me; re-diff before touching). |

> Recommendation: the structural items (§2–§3, §5, §6) are **not** touched by the
> in-flight point-fixes — they remain the highest-leverage remaining work and are
> safe to schedule once the current security/correctness sweep lands and is committed.

### 7.4 — cgroup limits are apply-only: no removal API, dead-PID leak `P2` (Fixed)
- **Evidence:** `branches/shared/tuning/cgroup-limits-service.js`. `applyProcessLimits`
  creates `pmm-limit-<pid>` cgroup dirs (line 19/65) but the service has **no**
  `rmdir`, no `removeProcessLimits`, and never prunes `savePersistedLimits`.
- **Why it's a bug:** (1) Every applied limit leaves a `pmm-limit-<pid>` cgroup that
  is never reclaimed — dead PIDs accumulate empty cgroups under the user slice.
  (2) `cgroup-limits.json` grows unbounded (dead PIDs are only removed if the *same*
  PID is limited again). (3) There is no user-facing way to *clear* a limit and
  return a process to unlimited — the GUI/TUI can apply but not undo.
- **Not affected:** PID reuse on restore is *not* a risk — `loadPersistedLimits` is
  only read by `config-snapshot-service.js:58` for snapshot capture, never re-applied.
- **Fix:** add `removeProcessLimits(pid)` (write `max`/`max`, move proc back to parent,
  `rmdir` the cgroup, drop from JSON) and a startup/periodic sweep that reclaims
  `pmm-limit-*` dirs whose PID is dead. Wire a "Clear limit" action in the UI.
- **Effort:** M.

### 7.5 — `RecoveryManager.enqueue` serializes same-key calls without sharing results `P3` (Fixed)
- **Evidence:** `branches/shared/error-recovery.js:91-101`. Same-key calls are chained
  so circuit state can't race — but the second caller **re-runs** `operation` after
  the first finishes rather than sharing its result. N concurrent callers ⇒ N
  sequential executions (a latency amplifier), unlike the in-flight-dedup caches in
  `monitor-service`/`powertop-service`.
- **Assessment:** only bites if expensive operations are wrapped with a *shared* key
  under concurrency; with per-call unique keys there is no impact. Design tradeoff,
  not a correctness bug.
- **Fix (if it shows up in profiling):** memoize the in-flight promise per key and
  hand the same result to concurrent awaiters, keeping the circuit update once.
- **Effort:** S.

### 7.6 — Renderer `addEventListener`/`removeEventListener` imbalance `P3` (verify)
- **Evidence:** `gui-renderer.js` 26 add / 3 remove; `notifications.js` 10/0;
  `gui-monitor.js` 10/0. `notifications.js:54` correctly uses the
  `{ signal }` AbortController pattern.
- **Action (verify, not yet confirmed):** trace whether any per-view/per-tab listener
  is attached inside a function that re-runs on tab switch or re-render. One-time
  init listeners are fine; re-attached ones leak across navigation. If any are
  per-render, adopt the `{ signal }` pattern uniformly (one `AbortController` per view,
  aborted on teardown).
- **Effort:** S to verify; S–M to fix if confirmed.

### 7.7 — Security paths reviewed and cleared (no action)
Recorded so future reviews don't re-tread them:
- `safe-path.js` — rejects `..`/null-bytes/backslashes/`/proc` escape-hatches/control
  chars, string-normalizes before an allowlist check. Solid. (Only theoretical gap:
  no symlink resolution — not actionable; sysfs symlinks are kernel-owned.)
- `kernel-cmdline-service.js` `buildDebianGrubScript` — `value` is gated by
  `SAFE_VALUE_PATTERN = /^[a-zA-Z0-9_.-]{1,64}$/`, which blocks every sed/shell
  metacharacter; `paramKey` is allowlisted and regex-escaped. No injection.
- `etc-config-service.js` `commitEtcSnapshot` — the `bash -c` script is built from
  static constants (`REPO_DIR`, `ETC_ALLOWLIST_PREFIXES`) only. No user input.
- `cgroup-limits-service.js` — paths double-confined to the caller's own
  `user@<uid>.service` delegation slice. No path escape.
