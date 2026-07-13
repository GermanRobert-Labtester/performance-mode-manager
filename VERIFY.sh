#!/bin/bash

echo "🔍 Performance Mode Manager - Verification Script"
echo "================================================="
echo ""

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

ERRORS=0
WARNINGS=0

# Check files
echo "📁 Checking project files..."
FILES=(
  "src/main.js"
  "src/preload.js"
  "src/renderer.js"
  "src/ipc-handler.js"
  "src/index.html"
  "src/styles.css"
  "package.json"
  "README.md"
  "QUICKSTART.md"
  "USAGE_GUIDE.md"
  "ARCHITECTURE.md"
  "PROJECT_SUMMARY.md"
  "INSTALL.sh"
  ".gitignore"
)

for file in "${FILES[@]}"; do
  if [ -f "$file" ]; then
    echo -e "${GREEN}✓${NC} $file"
  else
    echo -e "${RED}✗${NC} $file (missing)"
    ERRORS=$((ERRORS+1))
  fi
done

echo ""
echo "📦 Checking system dependencies..."

# Check Node.js
if command -v node &> /dev/null; then
  NODE_VERSION=$(node --version)
  echo -e "${GREEN}✓${NC} Node.js $NODE_VERSION"
else
  echo -e "${YELLOW}⚠${NC} Node.js not installed (required for npm install)"
  WARNINGS=$((WARNINGS+1))
fi

# Check npm
if command -v npm &> /dev/null; then
  NPM_VERSION=$(npm --version)
  echo -e "${GREEN}✓${NC} npm $NPM_VERSION"
else
  echo -e "${YELLOW}⚠${NC} npm not installed (required for installation)"
  WARNINGS=$((WARNINGS+1))
fi

# Check systemctl
if command -v systemctl &> /dev/null; then
  echo -e "${GREEN}✓${NC} systemctl (available)"
else
  echo -e "${RED}✗${NC} systemctl not found (required for service management)"
  ERRORS=$((ERRORS+1))
fi

# Check ps
if command -v ps &> /dev/null; then
  echo -e "${GREEN}✓${NC} ps (available)"
else
  echo -e "${RED}✗${NC} ps not found (required for process listing)"
  ERRORS=$((ERRORS+1))
fi

# Check pkexec
if command -v pkexec &> /dev/null; then
  echo -e "${GREEN}✓${NC} pkexec (available)"
else
  echo -e "${YELLOW}⚠${NC} pkexec not found (needed for privilege escalation)"
  WARNINGS=$((WARNINGS+1))
fi

echo ""
echo "📝 Checking code quality..."

# Check for syntax errors in JavaScript
echo "Checking JavaScript syntax..."
for js_file in src/*.js; do
  if node -c "$js_file" 2>/dev/null; then
    echo -e "${GREEN}✓${NC} $js_file"
  else
    echo -e "${RED}✗${NC} $js_file (syntax error)"
    ERRORS=$((ERRORS+1))
  fi
done

echo ""
echo "📊 Code statistics..."
echo "- Total JavaScript: $(find src -name '*.js' -type f | wc -l) files"
echo "- Total HTML: $(find src -name '*.html' -type f | wc -l) files"
echo "- Total CSS: $(find src -name '*.css' -type f | wc -l) files"
echo "- JS Lines: $(find src -name '*.js' -type f -exec wc -l {} + | tail -1 | awk '{print $1}') lines"
echo "- Documentation: $(find . -maxdepth 1 -name '*.md' -type f | wc -l) files"

echo ""
echo "🚀 Installation prerequisites..."

if [ -d "node_modules" ]; then
  echo -e "${GREEN}✓${NC} node_modules exists"
  echo "  - Packages installed: $(ls node_modules | wc -l)"
else
  echo -e "${YELLOW}⚠${NC} node_modules not found"
  echo "  - Run: npm install"
  WARNINGS=$((WARNINGS+1))
fi

echo ""
echo "📋 Summary"
echo "========="

if [ $ERRORS -eq 0 ] && [ $WARNINGS -eq 0 ]; then
  echo -e "${GREEN}✅ All checks passed!${NC}"
  echo ""
  echo "Next steps:"
  echo "1. Install dependencies: npm install"
  echo "2. Start the app: npm start"
  echo ""
  exit 0
elif [ $ERRORS -eq 0 ]; then
  echo -e "${YELLOW}⚠️  ${WARNINGS} warnings (non-critical)${NC}"
  echo ""
  echo "The app may still work, but consider installing:"
  echo "- Node.js and npm (for development)"
  echo "- pkexec (for service management)"
  echo "- Additional system tools"
  echo ""
  exit 0
else
  echo -e "${RED}❌ ${ERRORS} critical errors found${NC}"
  echo ""
  echo "Cannot proceed. Please fix the errors above and try again."
  echo ""
  exit 1
fi
