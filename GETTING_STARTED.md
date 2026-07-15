# Getting Started

Welcome to Performance Mode Manager v2.0. This guide replaces the old v1 `src/` instructions.

## 1. Install

```bash
git clone <repo-url> branched-performance-mode-manager
cd branched-performance-mode-manager
npm install
```

## 2. Choose your interface

**GUI (recommended first time):**

```bash
npm run start:gui
```

**TUI (SSH, minimal desktop, or preference):**

```bash
npm run start:tui
```

## 3. Try a profile

| Goal | Profile |
|------|---------|
| Everyday use | Balanced |
| Laptop on battery | Power Saver or Extreme Power |
| Gaming / render | Performance or Extreme Performance |
| Fine control | Custom |

Watch CPU/RAM/GPU in the sidebar (GUI) or header stats (TUI) after applying.

## 4. Explore tools

- **Monitor** — deeper system stats
- **Diagnostics** — automated checks + fixes
- **Power** — which processes draw the most estimated wattage
- **Kernel Params / Dependencies** — advanced; read confirmations carefully

## 5. Optional: debug logging

Normal runs stay quiet on stderr. For support diagnostics:

```bash
PMM_DEBUG=1 npm run start:gui
PMM_DEBUG=1 npm run start:tui
```

## Next steps

- [BRANCHED_QUICKSTART.md](BRANCHED_QUICKSTART.md) — scenario examples
- [START_HERE.md](START_HERE.md) — extended feature tour
- [ARCHITECTURE.md](ARCHITECTURE.md) — for contributors