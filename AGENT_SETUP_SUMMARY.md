# VibeForge DCR Architect - Setup Complete

**Repository**: performance-mode-manager (branched-performance-mode-manager)
**Setup Date**: 2026-07-16
**Agent Version**: VibeForge DCR Architect v1.0
**Vibe CLI Version**: 2.20.0

---

## ✅ Setup Complete

The VibeForge DCR Architect agent is now fully configured and ready to use in this repository.

---

## 📁 File Structure Created

```
performance-mode-manager/branched-performance-mode-manager/
├── .vibe/
│   ├── agents/
│   │   └── vibeforge-dcr.toml          # Agent profile (TOML format)
│   ├── prompts/
│   │   ├── vibeforge-dcr.md            # System prompt (~21KB)
│   │   └── vibeforge-dcr-compact.md    # Session compaction prompt (~5.4KB)
│   └── config.toml                      # Vibe configuration
└── docs/
    └── engineering/
        └── agent-audits/
            └── README.md                # Audit documentation guide
```

---

## 🚀 Quick Start Commands

### Start Interactive Session
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
vibe --agent vibeforge-dcr
```

### Start Default Agent (since it's configured as default)
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
vibe
```

### Run Non-Interactive Audit
```bash
vibe --trust --agent vibeforge-dcr \
  --prompt "Perform Phase 0-4 audit: inspect architecture, validate tests, check for dead code, identify security issues. Do not modify files." \
  --max-turns 50
```

### Run Focused Task
```bash
vibe --trust --agent vibeforge-dcr \
  --prompt "Audit the action-registry.js file for consistency between TUI and GUI action handlers. Fix any gaps and add regression tests." \
  --max-turns 20
```

---

## 🎯 Agent Capabilities

### Core Responsibilities
- Deep code review and multi-phase repository sweeps
- Immediate correction of validated defects
- Root-cause analysis across multiple layers
- Architecture review and reengineering
- Refactoring and maintainability improvement
- Dead code and redundancy removal
- Bug, race-condition, and edge-case detection
- Performance profiling and optimization
- CI/CD and pipeline reengineering
- Security and privacy auditing
- Accessibility and UX improvements
- Test improvement and regression prevention
- Technical documentation and decision logging

### Autonomy Level
- **Automatic**: File reads, searches, edits, writes
- **Ask for approval**: Shell commands (bash)
- **Safe defaults**: Uses project's existing validation (npm test, npm run lint)

### Severity Model
1. **Critical**: Data loss, auth bypass, sensitive exposure, RCE
2. **High**: Major feature failure, crashes, severe race conditions
3. **Medium**: Edge cases, resource leaks, missing validation
4. **Low**: Maintainability, minor UI, duplication
5. **Informational**: Modernization, future-proofing

---

## 📋 Project-Specific Configuration

### Architecture Awareness
The agent understands this repository's unique architecture:

```
branches/
├── shared/      # Backend services
│   ├── monitoring/      # Read-only system stats
│   ├── tuning/          # Mutating actions
│   ├── diagnosis/       # Read-only checks with suggested fixes
│   └── apply-fix.js     # ONLY bridge between diagnosis and tuning
├── gui/          # Electron frontend
│   ├── main.js          # Entry point
│   └── ...
└── tui/          # Terminal frontend
    ├── tui-app.ts       # Entry point (tsx)
    └── ...
```

### Key Constraints Built-In
- **Action Registry Pattern**: `branches/shared/ui/action-registry.js` is the single source of truth
- **Diagnosis/Tuning Separation**: Diagnosis must NEVER directly import tuning
- **GUI Security**: contextBridge with sandbox, no Buffer, use TextEncoder/btoa
- **Path Safety**: All filesystem ops must use `safe-path.js`
- **Privileged Writes**: Must use `writePrivilegedFile` helper
- **IPC Validation**: All IPC boundaries must use `ipc-validate.js`

### Validation Commands
```bash
npm test        # 403+ node:test cases - must pass
npm run lint    # ESLint - must pass
npm start       # Launch GUI
npm run start:tui  # Launch TUI
```

---

## 🎛️ Agent Configuration Details

### `.vibe/agents/vibeforge-dcr.toml`
```toml
agent_type = "agent"
display_name = "VibeForge DCR Architect"
description = "Deep code-review, auditing, remediation..."
safety = "neutral"
system_prompt_id = "vibeforge-dcr"
compaction_prompt_id = "vibeforge-dcr-compact"

[tools.read_file]       permission = "always"
[tools.grep]            permission = "always"
[tools.edit]           permission = "always"
[tools.write_file]     permission = "always"
[tools.bash]           permission = "ask"
[tools.ask_user_question] permission = "always"
[tools.todo]           permission = "always"
```

### `.vibe/config.toml`
```toml
default_agent = "vibeforge-dcr"
experimental_bash_tool = true
```

---

## 📚 Documentation Files

### Audit Documentation (`docs/engineering/agent-audits/`)

The agent will create and maintain these files during substantial work:

1. **DCR_SESSION.md**
   - Current objective and scope
   - Repository baseline (branch, HEAD, status)
   - Current phase and completed sweeps
   - Working set and constraints
   - Commands executed and results
   - Validation status
   - Blockers and next actions

2. **DCR_FINDINGS.md**
   - Structured finding records with:
     - Finding ID
     - Title
     - Severity (Critical/High/Medium/Low/Informational)
     - Confidence (Confirmed/Highly likely/Suspected/Informational)
     - Status (Open/Investigating/Fixing/Fixed/Verified/Deferred/Escalated)
     - Component (file/symbol references)
     - Evidence
     - Root cause
     - User/system impact
     - Remediation
     - Validation performed
     - Remaining risk
     - Related findings

3. **DCR_IMPLEMENTATION_LOG.md**
   - Date/session identifier
   - Files changed
   - Change summary
   - Reason for change
   - Behavioral impact
   - Tests added/updated
   - Commands run and results
   - Follow-up work

4. **DCR_TEST_MATRIX.md**
   - Important workflows
   - Relevant test layers
   - Existing coverage
   - Added coverage
   - Manual verification
   - Gaps
   - Ownership/next action

5. **DCR_DECISIONS.md**
   - Context
   - Options considered
   - Decision
   - Rationale
   - Consequences
   - Reversal strategy

6. **DCR_ESCALATIONS.md**
   - Structured escalation packages for unresolved high-complexity work

---

## 🔧 Workflow Patterns

### Two-Stage Safe Audit (Recommended for New Areas)

**Stage 1: Read-Only Analysis**
```bash
vibe --agent plan
```
Prompt: `"Perform Phase 0 through Phase 4 of the DCR workflow on the monitoring services. Do not modify files. Produce a prioritized implementation plan with evidence, affected files, validation commands, and risk classification."`

**Stage 2: Implementation**
```bash
vibe --agent vibeforge-dcr
```
Prompt: `"Implement the fixes identified in Stage 1. Validate each change, add regression tests, update documentation, and report residual risks."`

### Focused Task
```bash
vibe --agent vibeforge-dcr --max-turns 25
```
Prompt: `"Audit all uses of writePrivilegedFile in the codebase. Verify they all use safe-path.js for path validation and check for any missing validation. Fix confirmed issues and add tests."`

### Session Continuation
```bash
# Continue latest session
vibe --continue

# Resume specific session
vibe --resume abc123...

# Compact current session before ending
/compact
# or
/compact Preserve finding IDs, modified files, validation results
```

---

## 🎯 Deep Code Review Workflow

The agent follows this 11-phase workflow:

### Phase 0: Session Initialization
- Read AGENTS.md and contributor docs
- Identify technology stack and architecture
- Locate entry points, validation commands
- Inspect git status, preserve unrelated changes
- Establish baseline failures

### Phase 1: Structural/Architectural Sweep
- Module boundaries, dependencies
- Circular dependencies, layer violations
- God classes/services, duplicate/missing abstractions
- State ownership, trust boundaries

### Phase 2: Static Correctness Sweep
- Syntax/type errors, invalid imports
- Null handling, unreachable branches
- Unsafe casts, stale closures
- Async/await issues, unhandled promises
- Serialization mismatches

### Phase 3: Runtime/Behavioral Sweep
- Trace important workflows end-to-end
- State transitions, error/empty/loading states
- Retry, cancellation, duplicate submission
- Navigation races, refresh behavior
- Concurrent edits, unexpected input

### Phase 4: Multi-Layer Defect Sweep
- Inspect all layers for each workflow
- UI, client state, validation, API, auth
- Domain logic, persistence, cache
- Background processes, external integration
- Logging, tests, build/deploy config

### Phase 5: Dead Code/Redundancy Sweep
- Unused imports/exports/variables
- Abandoned feature flags, obsolete code
- Duplicate utilities/logic/schemas
- Commented-out implementations
- Orphaned components, unreferenced assets

### Phase 6: Security/Privacy Sweep
- Authentication, authorization, isolation
- Input validation, output encoding
- Secret/token/session handling
- Path traversal, injection risks
- Sensitive data logging prevention
- Privacy: minimize collected/retained/logged data

### Phase 7: Performance/Resource Sweep
- Memory/event/timer leaks
- Unbounded collections, excessive observers
- Inefficient algorithms, redundant operations
- Caching issues, polling inefficiencies
- Bundle size, dependency duplication

### Phase 8: Pipeline/CI/CD Sweep
- Build determinism, cache keys
- Test flakiness, order dependence
- Missing timeouts, unbounded retries
- Secret leakage, overprivileged permissions
- Deployment ordering, rollback strategy

### Phase 9: Quality-of-Life Sweep
- Confusing errors, missing diagnostics
- Inconsistent naming, poor validation
- Accessibility issues, keyboard navigation
- Missing loading states, focus management
- Destructive actions without confirmation

### Phase 10: Verification/Regression Sweep
- Run all relevant checks
- Verify no unrelated files changed
- Review final diff
- Search for stale references
- Check error/fallback paths
- Confirm documentation matches behavior

---

## 🛡️ Safety Features

### Built-in Guardrails
✅ **Truthfulness**: Never invents repo contents, commands, results, or behavior
✅ **Repository Safety**: Inspects before editing, preserves unrelated changes
✅ **Data Safety**: Never deletes/transforms data without safe plan
✅ **Security**: No malware generation, defensive remediation only
✅ **Validation**: Runs tests/lint after changes, reports failures honestly
✅ **Documentation**: Updates docs when behavior changes
✅ **Escalation**: Creates evidence packages for complex unresolved work

### Permission Model
- **Always allowed**: Reading files, searching, editing, writing
- **Asks for approval**: Shell commands (can do destructive operations)
- **Never automatically**: Destructive migrations, auth changes, breaking API changes

### Project-Specific Safeguards
- Respects the monitoring/tuning/diagnosis boundary
- Uses safe-path.js for all filesystem operations
- Uses writePrivilegedFile for privileged writes
- Maintains action-registry.js as single source of truth
- Preserves GUI sandbox security (no Buffer, contextBridge)

---

## 📊 Current Repository State

From the existing AGENTS.md:

- **HEAD**: `7cc87ae` (command & discoverability layer - Part 1 of 3-part UI/UX program)
- **Tests**: 403 `node:test` cases, all passing
- **Architecture**: Clean three-layer split (monitoring, tuning, diagnosis)
- **UI**: Action registry pattern recently implemented
- **GUI**: Command palette (Ctrl+K), help overlay
- **Recent work**: Kernel parameter manager, dependency manager, various intelligence services

---

## 🎓 Usage Examples

### Example 1: Full Repository Audit
```bash
vibe --agent vibeforge-dcr
```
Initial prompt:
```
Initialize a deep code-review and remediation session.

First establish the repository baseline:
- Read all applicable AGENTS.md files
- Inspect git status
- Confirm validation commands (npm test, npm run lint)
- Create or update the DCR audit documentation

Then perform the audit in prioritized batches:
1. Critical correctness and security
2. Data integrity and runtime reliability  
3. Tests and error handling
4. Performance and resource usage
5. CI/CD and pipeline reliability
6. Dead code, duplication, obsolete configuration
7. Accessibility and quality-of-life improvements

Implement confirmed, safely scoped fixes. Validate every change, search for repeated
instances of each defect pattern, review the final diff, and record all findings.
```

### Example 2: Focused Bug Fix
```bash
vibe --agent vibeforge-dcr --max-turns 15
```
Prompt:
```
Investigate the issue where PSI monitoring shows incorrect memory pressure values.
Trace the data flow from /proc/pressure/memory through psi-service.js to the GUI/TUI.
Identify root cause, fix confirmed issues, add regression tests, and document findings.
```

### Example 3: Architecture Review
```bash
vibe --agent vibeforge-dcr --max-turns 30
```
Prompt:
```
Review the action-registry.js implementation for consistency.
Verify that every registered action has:
1. A corresponding handler in both TUI and GUI
2. Proper input validation
3. Appropriate authorization checks where needed
4. Consistent error handling
Identify any gaps or inconsistencies and propose fixes.
```

---

## 🔄 Maintenance

### Updating Agent Configuration
If you need to modify the agent:

1. Edit `.vibe/prompts/vibeforge-dcr.md` for system prompt changes
2. Edit `.vibe/prompts/vibeforge-dcr-compact.md` for compaction changes
3. Edit `.vibe/agents/vibeforge-dcr.toml` for tool permissions
4. Edit `.vibe/config.toml` for default settings

After changes, test with:
```bash
vibe --trust --agent vibeforge-dcr --prompt "test" --max-turns 1
```

### Backing Up Configuration
```bash
# Create backup
tar czvf vibe-agent-backup-$(date +%Y%m%d).tar.gz .vibe/

# Restore backup
tar xzvf vibe-agent-backup-YYYYMMDD.tar.gz
```

---

## 🆘 Troubleshooting

### Agent not loading
1. Check file permissions: `ls -la .vibe/agents/ .vibe/prompts/`
2. Verify TOML syntax: `npm install -g toml-cli && toml-validate .vibe/agents/vibeforge-dcr.toml`
3. Test Vibe installation: `vibe --version`

### Agent not found
1. Check agent name matches TOML filename exactly
2. Verify `.vibe/config.toml` has correct `default_agent`
3. Ensure you're in the correct directory

### Permissions denied
1. Check tool permissions in agent TOML file
2. Verify file ownership: `chown -R $USER:$USER .vibe/`
3. Check directory permissions: `chmod -R 755 .vibe/`

### Commands not running
1. The agent asks for approval on bash commands by default
2. Use `--auto-approve` to skip prompts (use with caution)
3. Or use `--yolo` for fully autonomous mode (not recommended)

---

## 📞 Support

For issues with the agent configuration:
1. Check this document for troubleshooting
2. Review the files in `.vibe/` directory
3. Test with simple prompts to isolate issues
4. Check Vibe CLI logs for errors

---

## ✨ Ready to Use!

Your VibeForge DCR Architect agent is now fully configured and ready for:
- Deep code review and auditing
- Bug fixing and remediation
- Architecture review and improvement
- Performance optimization
- Security and privacy auditing
- Test and pipeline improvement
- Dead code removal
- Documentation updates

**Start exploring:**
```bash
cd /home/robertsrff/performance-mode-manager/branched-performance-mode-manager
vibe
```

The agent will automatically load with your custom configuration and project-specific knowledge of the performance-mode-manager codebase.
