#!/usr/bin/env bash

set -uo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

errors=0
required=(
  package.json
  tsconfig.json
  branches/gui/main.js
  branches/gui/preload.cjs
  branches/gui/enhanced-index.html
  branches/gui/gui-renderer.js
  branches/gui/i18n.js
  branches/gui/notifications.js
  branches/gui/app-state.js
  branches/gui/locales/en.json
  branches/gui/locales/ar.json
  branches/shared/monitoring/monitor-service.js
  branches/shared/error-recovery.js
  branches/shared/tuning/tuning-service.js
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
echo "JavaScript syntax (GUI + shared; TUI/tests are TypeScript)"
while IFS= read -r -d '' file; do
  if node --check "$file"; then
    echo "  OK  $file"
  else
    errors=$((errors + 1))
  fi
done < <(find branches/gui branches/shared -type f \( -name '*.js' -o -name '*.cjs' \) -print0)

echo
echo "TypeScript (TUI + tests)"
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
