#!/bin/bash

set -e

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

echo ""
echo "✅ Installation complete!"
echo ""
echo "📝 To start the app, run:"
echo "   npm start"
echo ""
echo "📚 For more info, see README.md"
echo ""
