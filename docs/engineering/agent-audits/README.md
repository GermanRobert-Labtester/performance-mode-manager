# Agent Audit Documentation

This directory contains the audit ledger, session records, and implementation logs for the VibeForge DCR Architect agent when working on the performance-mode-manager repository.

## File Structure

```
agent-audits/
├── DCR_SESSION.md          # Current session state and baseline
├── DCR_FINDINGS.md         # Structured finding records
├── DCR_IMPLEMENTATION_LOG.md # Changes made with rationale
├── DCR_TEST_MATRIX.md      # Test coverage mapping
├── DCR_DECISIONS.md        # Engineering decisions and rationale
└── DCR_ESCALATIONS.md      # Structured escalation packages
```

## Quick Start

To begin an audit session:

```bash
cd /path/to/performance-mode-manager/branched-performance-mode-manager
vibe --agent vibeforge-dcr
```

## Agent Files

- **Agent TOML**: `.vibe/agents/vibeforge-dcr.toml`
- **System Prompt**: `.vibe/prompts/vibeforge-dcr.md`
- **Compaction Prompt**: `.vibe/prompts/vibeforge-dcr-compact.md`
- **Config**: `.vibe/config.toml`

## Usage Commands

### Start a new session
```bash
vibe --agent vibeforge-dcr
```

### Run a bounded sweep (non-interactive)
```bash
vibe --trust --agent vibeforge-dcr \
  --prompt "Audit the authentication paths..." \
  --max-turns 30
```

### Resume a session
```bash
vibe --continue           # Latest session
vibe --resume SESSION_ID  # Specific session
```

### Read-only audit first (safer for new repos)
```bash
vibe --agent plan
```
Prompt: `"Perform Phase 0 through Phase 4 of the DCR workflow. Do not modify files."`

## Session Documentation

Each substantial audit session should update these files:

1. **DCR_SESSION.md** - Current objective, scope, baseline, phase status
2. **DCR_FINDINGS.md** - All findings with severity, confidence, status
3. **DCR_IMPLEMENTATION_LOG.md** - Changes and their rationale
4. **DCR_TEST_MATRIX.md** - Test coverage and gaps
5. **DCR_DECISIONS.md** - Engineering decisions with consequences
6. **DCR_ESCALATIONS.md** - Complex issues requiring higher-capability agents

## Current Repository State

- **HEAD**: `7cc87ae` (command & discoverability layer)
- **Tests**: 403+ node:test cases, all passing
- **Architecture**: Clean monitoring/tuning/diagnosis split
- **Entry Points**: GUI (`branches/gui/main.js`), TUI (`branches/tui/tui-app.ts` via `tsx`)
- **Key Boundary**: `apply-fix.js` is the ONLY bridge between diagnosis and tuning

## Validation Commands

```bash
npm test        # Run all tests
npm run lint    # Run ESLint
npm start       # Launch GUI
npm run start:tui  # Launch TUI
```

## Important Constraints

- GUI uses contextBridge with sandbox - never bypass security
- Use `safe-path.js` for all filesystem operations
- Use `writePrivilegedFile` for privileged writes
- All user actions must be registered in `action-registry.js`
- Tests enforce: every TUI action has a handler, every GUI tab resolves properly
- GUI has no Buffer - use TextEncoder/btoa in `clipboard.js`

## Getting Help

For agent configuration issues:
1. Check file permissions in `.vibe/` directory
2. Verify `vibe --version` shows 2.20.0+
3. Ensure `.vibe/config.toml` has `default_agent = "vibeforge-dcr"`
4. Test with: `vibe --trust --agent vibeforge-dcr --prompt "test" --max-turns 1`
