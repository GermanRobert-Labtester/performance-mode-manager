// PAM / SSH collectors (part 2).
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  cmd, readSys, makeFeature,
} from './helpers.js';
import {
  scoreSshdConfig,
  parseSshAuditEvents,
  mapProxyJumpConfig,
  SSHD_CFG,
} from './pam-ssh-pure.js';

export async function checkSssdHealth() {
  const active = await cmd('systemctl', ['is-active', 'sssd']);
  const sssctl = await cmd('sssctl', ['domain-list']);
  const available = active != null || sssctl != null;
  const healthy = active?.trim() === 'active';
  return {
    available,
    features: {
      27: makeFeature(
        available ? (healthy ? 'ok' : 'warning') : 'unavailable',
        { active: active?.trim(), domains: (sssctl ?? '').trim().split('\n').filter(Boolean) },
        healthy ? 'SSSD active' : 'SSSD not active or not installed',
        !healthy && available ? ['Verify sssd.conf and join state for enterprise auth'] : [],
      ),
    },
  };
}
export async function scoreSshConfig() {
  const text = await readSys(SSHD_CFG);
  const lines = (text ?? '').split('\n');
  const scored = scoreSshdConfig(lines);
  const effective = await cmd('sshd', ['-T']);
  const ciphers = /^\s*ciphers\s+(.+)/im.exec(effective ?? '')?.[1] ?? null;
  const available = text != null || effective != null;
  return {
    available,
    features: {
      28: makeFeature(
        available ? (scored.score < 70 ? 'warning' : 'ok') : 'unavailable',
        scored,
        `sshd_config score: ${scored.score}/100 (${scored.findings.length} findings)`,
        scored.findings.map(f => f.msg),
      ),
      33: makeFeature(
        available ? 'info' : 'unavailable',
        { hostKeyAlgorithms: /hostkeyalgorithms\s+(.+)/i.exec(effective ?? '')?.[1] ?? null },
        'SSH host key algorithm posture from sshd -T',
        [],
      ),
      35: makeFeature(
        ciphers ? 'ok' : 'unavailable',
        { ciphers, macs: /^\s*macs\s+(.+)/im.exec(effective ?? '')?.[1] ?? null },
        ciphers ? 'Effective cipher/MAC list captured' : 'Could not read sshd -T',
        [],
      ),
    },
  };
}
export async function inventorySshKeys() {
  const home = os.homedir();
  const sshDir = path.join(home, '.ssh');
  const keys = [];
  try {
    const files = await fs.readdir(sshDir);
    for (const f of files) {
      if (!f.endsWith('.pub') && f !== 'authorized_keys' && f !== 'known_hosts') continue;
      const st = await fs.stat(path.join(sshDir, f));
      keys.push({ name: f, size: st.size, mode: (st.mode & 0o777).toString(8) });
    }
  } catch {
    /* no .ssh */
  }
  const available = true;
  return {
    available,
    features: {
      29: makeFeature(
        'ok',
        { keys, sshDir },
        `${keys.length} SSH key/artifact files inventoried`,
        keys.some(k => k.name === 'authorized_keys' && k.mode !== '600')
          ? ['chmod 600 authorized_keys']
          : [],
      ),
    },
  };
}
export async function tuneFail2ban() {
  const status = await cmd('fail2ban-client', ['status']);
  const sshJail = await cmd('fail2ban-client', ['status', 'sshd']);
  const available = status != null;
  return {
    available,
    features: {
      30: makeFeature(
        available ? 'ok' : 'unavailable',
        { status: status?.trim().slice(0, 500), sshd: sshJail?.trim().slice(0, 500) },
        available ? 'Fail2ban status captured' : 'fail2ban not installed',
        !available ? ['Consider fail2ban for SSH brute-force protection'] : [],
      ),
    },
  };
}
export async function parseSshAuditLog() {
  const journal = await cmd('journalctl', ['-u', 'ssh', '-u', 'sshd', '--no-pager', '-n', '400', '--output=cat'], 12_000)
    ?? await cmd('journalctl', ['--no-pager', '-n', '400', '--output=cat', '-g', 'sshd'], 12_000);
  const parsed = parseSshAuditEvents((journal ?? '').split('\n'));
  const available = journal != null;
  return {
    available,
    features: {
      31: makeFeature(
        parsed.failed > 20 ? 'warning' : 'ok',
        parsed,
        `${parsed.total} SSH events; ${parsed.failed} failed attempts in sample`,
        parsed.failed > 20 ? ['Review auth logs and consider fail2ban or key-only auth'] : [],
      ),
    },
  };
}
export async function mapProxyJumpTopology() {
  const userCfg = await readSys(path.join(os.homedir(), '.ssh', 'config'));
  const systemCfg = await readSys('/etc/ssh/ssh_config');
  const hosts = [
    ...mapProxyJumpConfig(userCfg ?? ''),
    ...mapProxyJumpConfig(systemCfg ?? ''),
  ];
  const available = userCfg != null || systemCfg != null;
  return {
    available,
    features: {
      32: makeFeature(
        available ? 'ok' : 'unavailable',
        { hosts },
        `${hosts.length} ProxyJump/ProxyCommand host stanzas`,
        hosts.length ? ['Validate bastion hop credentials and host key pinning'] : [],
      ),
    },
  };
}

