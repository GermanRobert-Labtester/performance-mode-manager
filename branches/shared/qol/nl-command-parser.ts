// Typed TF-IDF natural-language matching over tagged actions — no LLM.

import { ACTIONS } from '../ui/action-registry.js';

interface IntentDoc { readonly actionId: string; readonly tokens: string[]; readonly tags: readonly string[] }

const INTENT_TAGS = Object.freeze([
  { actionId: 'nav.diagnostics', tags: ['thermal', 'hot', 'cpu', 'temperature', 'throttle', 'heat'] },
  { actionId: 'nav.codex', tags: ['diagnostic', 'deep', 'codex', 'sensor', 'crash'] },
  { actionId: 'nav.linuxDeep', tags: ['linux', 'deep', 'scheduling', 'pam', 'ssh', 'quota', 'qos', 'numa', 'hardening', 'bpftrace', 'coredump', 'slow', 'explain'] },
  { actionId: 'nav.linuxV3', tags: ['linux', 'v3', 'container', 'podman', 'quadlet', 'dns', 'dot', 'doh', 'luks', 'tpm', 'kernel', 'module', 'architecture', 'developer', 'encryption'] },
  { actionId: 'nav.linuxV4', tags: ['linux', 'v4', 'landlock', 'seccomp', 'ptp', 'tls', 'certificate', 'networkd', 'multipath', 'nvme', 'iscsi', 'lsm', 'yama', 'ebpf', 'immutable', 'composefs'] },
  { actionId: 'nav.linuxV5', tags: ['linux', 'v5', 'lvm', 'nfs', 'cifs', 'dbus', 'polkit', 'keyring', 'fido', 'fido2', 'bluetooth', 'usb', 'hid', 'camera', 'vulkan', 'proton', 'pcie', 'cxl', 'edac', 'waydroid', 'adb'] },
  { actionId: 'nav.linuxV6', tags: ['linux', 'v6', 'usb', 'thunderbolt', 'usb4', 'dock', 'bluetooth', 'libinput', 'touchpad', 'tablet', 'wacom', 'webcam', 'camera', 'sensor', 'iio', 'udev', 'automount', 'logind', 'seat', 'portal', 'clipboard', 'mime', 'notification', 'a11y', 'orca', 'fido', 'keyring', 'gamepad', 'baloo', 'tracker', 'kiosk', 'classroom'] },
  { actionId: 'nav.linuxV7', tags: ['linux', 'v7', 'developer', 'devtools', 'strace', 'ltrace', 'perf', 'ebpf', 'bpftrace', 'ftrace', 'tracefs', 'gdb', 'valgrind', 'cgroup', 'namespace', 'seccomp', 'landlock', 'firejail', 'podman', 'buildah', 'journalctl', 'coredump'] },
  { actionId: 'nav.intelligence', tags: ['boot', 'slow', 'startup', 'blame', 'systemd-analyze'] },
  { actionId: 'nav.governance', tags: ['process', 'cgroup', 'limit', 'govern'] },
  { actionId: 'nav.psi', tags: ['pressure', 'stall', 'psi', 'memory', 'io'] },
  { actionId: 'nav.amd', tags: ['ryzen', 'amd', 'epp', 'gpu', 'powersave'] },
  { actionId: 'palette.open', tags: ['search', 'command', 'find', 'palette'] },
  { actionId: 'help.open', tags: ['help', 'keys', 'shortcut'] },
  { actionId: 'history.open', tags: ['history', 'undo', 'log', 'actions'] },
  { actionId: 'diff.open', tags: ['diff', 'snapshot', 'compare', 'changed', 'update'] },
  { actionId: 'wizard.open', tags: ['wizard', 'first', 'setup', 'onboard'] },
  { actionId: 'export.session', tags: ['export', 'report', 'markdown', 'session'] },
  { actionId: 'profile.quickSwitch', tags: ['profile', 'gaming', 'battery', 'audio', 'presentation'] },
]);

const SUGGESTIONS = Object.freeze({
  thermal: [
    { actionId: 'nav.diagnostics', reason: 'View thermal history' },
    { actionId: 'nav.codex', reason: 'Check throttling events' },
    { actionId: 'nav.amd', reason: 'Reduce EPP to powersave' },
  ],
  boot: [
    { actionId: 'nav.intelligence', reason: 'Run systemd-analyze blame' },
    { actionId: 'nav.intelligence', reason: 'View boot regression timeline' },
    { actionId: 'diff.open', reason: 'Compare snapshots before/after update' },
  ],
});

export function tokenize(text: unknown): string[] {
  return String(text ?? '').toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length > 1);
}

function buildCorpus(): { readonly docs: IntentDoc[]; readonly idf: (token: string) => number } {
  const docs = INTENT_TAGS.map(row => {
    const action = ACTIONS.find(a => a.id === row.actionId);
    const text = [
      row.actionId,
      action?.title,
      action?.description,
      ...(row.tags ?? []),
    ].filter(Boolean).join(' ');
    return { actionId: row.actionId, tokens: tokenize(text), tags: row.tags };
  });
  const df = new Map<string, number>();
  for (const doc of docs) {
    for (const t of new Set(doc.tokens)) df.set(t, (df.get(t) ?? 0) + 1);
  }
  const n = docs.length;
  return { docs, idf: (token: string) => Math.log((n + 1) / ((df.get(token) ?? 0) + 1)) + 1 };
}

const CORPUS = buildCorpus();

function tfidfScore(queryTokens: readonly string[], doc: IntentDoc): number {
  const tf = new Map<string, number>();
  for (const t of doc.tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
  let score = 0;
  for (const qt of queryTokens) {
    if (!doc.tokens.includes(qt)) continue;
    const termFreq = (tf.get(qt) ?? 0) / doc.tokens.length;
    score += termFreq * CORPUS.idf(qt);
    if (doc.tags?.includes(qt)) score += 0.5;
  }
  return score;
}

export function parseNaturalLanguage(query: string, { limit = 8 }: { readonly limit?: number } = {}) {
  const tokens = tokenize(query);
  if (!tokens.length) {
    return { query, suggestions: [], matches: ACTIONS.slice(0, limit).map(a => ({ actionId: a.id, score: 0, action: a })) };
  }

  const matches = CORPUS.docs
    .map(doc => ({
      actionId: doc.actionId,
      score: tfidfScore(tokens, doc),
      action: ACTIONS.find(a => a.id === doc.actionId),
    }))
    .filter(m => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  const suggestions: Array<{ readonly actionId: string; readonly reason: string }> = [];
  if (/hot|thermal|cpu.*hot|temperature/.test(query.toLowerCase())) suggestions.push(...SUGGESTIONS.thermal);
  if (/boot|slow|startup/.test(query.toLowerCase())) suggestions.push(...SUGGESTIONS.boot);

  return { query, tokens, matches, suggestions };
}

export default { parseNaturalLanguage, tokenize };
