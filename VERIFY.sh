#!/usr/bin/env bash

set -uo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

errors=0
required=(
  package.json
  tsconfig.json
  branches/gui/main.ts
  branches/gui/preload.cts
  branches/gui/enhanced-index.html
  branches/gui/gui-renderer.ts
  branches/gui/i18n.ts
  branches/gui/notifications.ts
  branches/gui/app-state.ts
  branches/gui/locales/en.json
  branches/gui/locales/ar.json
  branches/shared/monitoring/monitor-service.ts
  branches/shared/error-recovery.ts
  branches/shared/tuning/tuning-service.ts
  branches/tui/tui-app.ts
)

echo "Performance Mode Manager verification"
echo
echo "Required files"
for file in "${required[@]}"; do
  if [[ -f "$file" ]]; then
    echo "  OK  $file"
  else
    echo "  MISSING  $file"
    errors=$((errors + 1))
  fi
done

echo
echo "JavaScript regression gate"
if npm run check:no-js; then
  echo "  OK  no undocumented first-party JavaScript"
else
  errors=$((errors + 1))
fi

echo
echo "TypeScript (production + TUI + tests)"
if npm run typecheck; then
  echo "  OK  typecheck"
else
  errors=$((errors + 1))
fi

echo
echo "Shell and desktop files"
for file in VERIFY.sh INSTALL.sh bin/performance-mode-manager; do
  if bash -n "$file"; then
    echo "  OK  $file"
  else
    errors=$((errors + 1))
  fi
done
if command -v desktop-file-validate &> /dev/null; then
  if desktop-file-validate performance-mode-manager.desktop; then
    echo "  OK  performance-mode-manager.desktop"
  else
    errors=$((errors + 1))
  fi
fi

echo
echo "Lint"
if npm run lint; then
  echo "  OK  lint"
else
  errors=$((errors + 1))
fi

echo
echo "Tests"
if npm test; then
  echo "  OK  tests"
else
  errors=$((errors + 1))
fi

echo
if (( errors == 0 )); then
  echo "All verification checks passed."
  exit 0
fi

echo "$errors verification check(s) failed."
exit 1
