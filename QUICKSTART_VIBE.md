# 🚀 Quick Start: VibeForge DCR Architect

## Start Using the Agent

```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
vibe
```

That's it! The agent is now your default and will load automatically.

---

## Common Commands

| Command | Purpose |
|---------|---------|
| `vibe` | Start default agent (VibeForge DCR) |
| `vibe --agent vibeforge-dcr` | Start explicitly |
| `vibe --continue` | Resume latest session |
| `vibe --resume SESSION_ID` | Resume specific session |
| `vibe --trust --agent vibeforge-dcr --prompt "TASK" --max-turns N` | Non-interactive task |

---

## Quick Tasks

### Audit a specific file
```bash
vibe --max-turns 20 --prompt "Audit branches/shared/tuning/tuning-service.js for security issues and performance problems"
```

### Find and fix bugs
```bash
vibe --max-turns 30 --prompt "Find and fix all syntax errors, lint issues, and test failures"
```

### Add a new feature
```bash
vibe --prompt "Add a new monitoring metric for GPU temperature. Implement in shared/monitoring, add tests, update action-registry, and add GUI/TUI display."
```

### Run full audit
```bash
vibe --max-turns 100 --prompt "Perform complete DCR workflow: Phases 0-10. Audit everything, fix confirmed issues, add tests, document findings."
```

---

## Inside Vibe

| Command | Purpose |
|---------|---------|
| `/compact` | Save session state for later continuation |
| `/help` | Show available commands |
| `/exit` or `Ctrl+D` | Exit session |

---

## Configuration Files

- `/.vibe/agents/vibeforge-dcr.toml` - Agent permissions and settings
- `/.vibe/prompts/vibeforge-dcr.md` - Main system prompt (~21KB)
- `/.vibe/prompts/vibeforge-dcr-compact.md` - Session compaction prompt
- `/.vibe/config.toml` - Vibe CLI configuration
- `/docs/engineering/agent-audits/` - Audit documentation (created during use)

---

## Permission Model

- ✅ **Always allowed**: Reading, searching, editing, writing files
- ⚠️ **Asks for approval**: Shell commands (`bash`)
- ❌ **Requires explicit approval**: Destructive operations, auth changes, breaking changes

---

## Need Help?

- Full docs: `AGENT_SETUP_SUMMARY.md`
- Audit guide: `docs/engineering/agent-audits/README.md`
- Vibe version: `vibe --version`

---

## Repository Info

- **Architecture**: monitoring/tuning/diagnosis split with action registry
- **Tests**: 403+ node:test cases (`npm test`)
- **Lint**: ESLint (`npm run lint`)
- **Entry Points**: GUI (`npm start`), TUI (`npm run start:tui`)
- **Key Constraint**: Diagnosis NEVER imports tuning directly - use apply-fix.js bridge
