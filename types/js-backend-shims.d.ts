// Ambient shims for JavaScript shared modules imported from *typed* TUI files.
//
// Sweep 4/5 status: first-party shared/gui sources are TypeScript. This file is
// intentionally empty — wildcards steal resolution from real `.ts` modules and
// silently accept missing/renamed paths. Prefer real module types over ambient
// declarations. Files that still carry `// @ts-nocheck` (TUI/tests debt) do not
// need entries here.
