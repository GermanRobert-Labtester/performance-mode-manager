#!/bin/bash

set -e

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

echo "🔧 Performance Mode Manager - Installation Script"
echo "=================================================="

# Check if running on Fedora
if ! grep -q "Fedora" /etc/os-release; then
    echo "⚠️  Warning: This app is optimized for Fedora. Compatibility may vary on other distros."
fi

# Check for required tools
echo "📦 Checking dependencies..."

if ! command -v node &> /dev/null; then
    echo "❌ Node.js not found. Installing..."
    sudo dnf install -y nodejs npm
else
    echo "✓ Node.js found: $(node --version)"
fi

if ! command -v npm &> /dev/null; then
    echo "❌ npm not found. Installing..."
    sudo dnf install -y npm
else
    echo "✓ npm found: $(npm --version)"
fi

# Install system utilities for process monitoring
echo "📦 Installing system monitoring tools..."
sudo dnf install -y psmisc procps-ng util-linux

# Install polkit for privilege escalation UI
echo "📦 Installing polkit-kde for password prompts..."
sudo dnf install -y polkit-kde-agent-1

# Install optional GPU monitoring
read -p "Do you have an NVIDIA GPU? (y/n) " -n 1 -r
echo
if [[ $REPLY =~ ^[Yy]$ ]]; then
    echo "📦 Installing NVIDIA utils..."
    sudo dnf install -y nvidia-utils || echo "⚠️  NVIDIA utils installation failed, continuing anyway"
fi

# Install project dependencies
echo "📦 Installing project dependencies..."
npm install

# Install a stable per-user command and desktop entry. The command is a symlink
# so it continues to resolve this checkout if the project lives outside $HOME.
ICON_DIR="$HOME/.local/share/icons/hicolor/256x256/apps"
mkdir -p "$HOME/.local/bin" "$HOME/.local/share/applications" "$ICON_DIR"
ln -sfn "$PROJECT_DIR/bin/performance-mode-manager" "$HOME/.local/bin/performance-mode-manager"
install -m 0644 "$PROJECT_DIR/performance-mode-manager.desktop" \
    "$HOME/.local/share/applications/performance-mode-manager.desktop"
# The desktop entry names its icon rather than pointing at a path, so the file
# has to land in the theme. Same 256x256 asset electron-builder puts in the RPM.
install -m 0644 "$PROJECT_DIR/assets/icon.png" \
    "$ICON_DIR/performance-mode-manager.png"
if command -v gtk-update-icon-cache &> /dev/null; then
    gtk-update-icon-cache -q -t -f "$HOME/.local/share/icons/hicolor" || true
fi
if command -v update-desktop-database &> /dev/null; then
    update-desktop-database "$HOME/.local/share/applications" || true
fi

echo ""
echo "✅ Installation complete!"
echo ""
echo "📝 To start the app, run:"
echo "   performance-mode-manager"
echo ""
echo "📚 For more info, see README.md"
echo ""
