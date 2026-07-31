// Emerging / forward-looking kernel & platform intelligence — features 175–194.
// Pure + shared decls (async collectors live in emerging-forward-collectors.ts).

export const ETC_SAMPLE_FILES = Object.freeze([
  '/etc/sysctl.d/99-performance.conf',
  '/etc/systemd/system.conf',
  '/etc/security/limits.conf',
  '/etc/fstab',
  '/etc/ssh/sshd_config',
]);

export function parseVulnerabilityLines(text: unknown = '') {
  return String(text ?? '').split('\n').map(l => l.trim()).filter(Boolean).map(line => {
    const [name, state] = line.split(':').map(s => s.trim());
    return { name, state: state ?? 'unknown' };
  });
}

export function parseThpPolicy(enabled: unknown = '') {
  const val = String(enabled ?? '').trim().toLowerCase();
  if (['always', '[always]', 'madvise', '[madvise]', 'never', '[never]'].includes(val)) {
    return val.replace(/[[\]]/g, '');
  }
  return val || 'unknown';
}

export interface EtcHit { readonly file: string; readonly score: number; readonly excerpt: string | null }

export function rankEtcHits(hits: readonly EtcHit[] = []): EtcHit[] {
  return [...hits].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

export function semanticMatchScore(query: unknown, text: unknown): number {
  const q = String(query ?? '').toLowerCase().split(/\s+/).filter(w => w.length > 2);
  const blob = String(text ?? '').toLowerCase();
  if (!q.length) return 0;
  let hits = 0;
  for (const word of q) {
    if (blob.includes(word)) hits += 1;
  }
  return hits / q.length;
}
