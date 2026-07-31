// Hardening / shell collectors (part 2).
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import {
  auditShellHistory,
  checkXdgCompliance,
} from './hardening-shell-pure.js';

export async function tmuxInventory() {
  const ls = await cmd('tmux', ['list-sessions', '-F', '#{session_name} #{session_windows}']);
  const sessions = (ls ?? '').split('\n').filter(Boolean).map(line => {
    const [name, windows] = line.split(' ');
    return { name, windows: Number.parseInt(windows ?? '0', 10) };
  });
  const available = ls != null;
  return {
    available,
    features: {
      132: makeFeature(
        available ? 'ok' : 'unavailable',
        { sessions },
        available ? `${sessions.length} tmux sessions` : 'tmux not running or not installed',
        [],
      ),
    },
  };
}
export async function xdgCompliance() {
  const compliance = checkXdgCompliance(process.env);
  const portal = await cmd('systemctl', ['--user', 'is-active', 'xdg-desktop-portal']);
  const available = true;
  return {
    available,
    features: {
      133: makeFeature(
        compliance.compliant ? 'ok' : 'info',
        compliance,
        compliance.compliant ? 'XDG base dirs exported' : `Missing XDG vars: ${compliance.missing.join(', ')}`,
        compliance.missing.map(m => `Export ${m} per XDG spec`),
      ),
      143: makeFeature(
        portal != null ? 'ok' : 'unavailable',
        { portalActive: portal?.trim() },
        `xdg-desktop-portal: ${portal?.trim() ?? 'n/a'}`,
        [],
      ),
    },
  };
}
export async function systemdUserSession() {
  const sessions = await cmd('loginctl', ['list-sessions', '--no-legend']);
  const lingering = await cmd('loginctl', ['show-user', os.userInfo().username, '-p', 'Linger']);
  const available = sessions != null;
  return {
    available,
    features: {
      134: makeFeature(
        'ok',
        { sessions: (sessions ?? '').split('\n').filter(Boolean).length },
        'systemd user session map via loginctl',
        [],
      ),
      144: makeFeature(
        lingering != null ? 'info' : 'unavailable',
        { linger: lingering?.trim() },
        lingering?.trim() ?? 'Linger state unknown',
        [],
      ),
    },
  };
}
export async function wifiRegDomain() {
  const reg = await cmd('iw', ['reg', 'get']);
  const available = reg != null;
  return {
    available,
    features: {
      135: makeFeature(
        available ? 'ok' : 'unavailable',
        { regdom: reg?.trim().slice(0, 400) },
        available ? 'WiFi regulatory domain captured' : 'iw not available',
        [],
      ),
    },
  };
}
export async function rfkillState() {
  const rfkill = await cmd('rfkill', ['list']);
  const bt = await cmd('bluetoothctl', ['show']);
  const discoverable = /Discoverable:\s*yes/i.test(bt ?? '');
  const available = rfkill != null;
  return {
    available,
    features: {
      136: makeFeature(
        available ? 'ok' : 'unavailable',
        { rfkill: rfkill?.trim().slice(0, 500) },
        'rfkill switch state inventory',
        [],
      ),
      145: makeFeature(
        bt != null ? (discoverable ? 'warning' : 'ok') : 'unavailable',
        { discoverable },
        discoverable ? 'Bluetooth adapter discoverable' : 'Bluetooth discoverability off or unknown',
        discoverable ? ['Disable discoverable mode when not pairing'] : [],
      ),
    },
  };
}

