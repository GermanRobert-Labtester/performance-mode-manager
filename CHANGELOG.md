# Changelog

## Unreleased — 2026-07-15

### Fixed

- Hardened `writePrivilegedFile` to reject traversal, non-canonical, and non-system
  destinations before it creates a temporary payload or requests elevation.
- Replaced remaining shell-backed fallback writes for desktop sysctls, USB
  autosuspend, and transparent-hugepage policy with the argv-only privileged-file
  writer.
- Rejected partial numeric strings (for example `42oops`) in cgroup, process-priority,
  CPU-limit, realtime-scheduler, and battery-threshold mutations; cgroup persistence now
  uses the canonical numeric PID.
- Corrected journal byte labels, logrotate `nocompress` precedence, unmatched
  environment-quote handling, locale detection, and indented resolved.conf parsing.
- Generated MOTD scripts now quote dynamic health data with POSIX-safe single quotes,
  preventing command substitutions in health text from executing at login.

### Tests

- Added 19 regression cases in `tests/audit-regressions.test.js` covering the fixes
  above, including malicious path/PID payloads and shell metacharacters in MOTD data.
