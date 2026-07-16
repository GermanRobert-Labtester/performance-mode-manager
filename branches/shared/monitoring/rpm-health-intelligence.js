// RPM dependency and package integrity analysis.

export function parseRpmVaLine(line) {
  const text = String(line ?? '').trim();
  if (!text || text.startsWith('S.5')) return null;
  const missing = text.startsWith('missing');
  const parts = text.split(/\s+/);
  const flags = parts[0] ?? '';
  const path = parts[parts.length - 1];
  return {
    path,
    flags,
    modified: flags.includes('5') || flags.includes('S'),
    missing,
    severity: missing ? 'critical' : flags.includes('5') ? 'warning' : 'info',
  };
}

export function parseRpmCheckDeps(text) {
  const broken = [];
  for (const line of String(text ?? '').split('\n')) {
    if (/has.*requires|broken|Error:/i.test(line)) broken.push(line.trim());
  }
  return broken;
}

export function analyzeRpmHealth({ vaLines = [], brokenDeps = [], orphanCount = 0 } = {}) {
  const modifications = vaLines.filter(l => l && !l.missing && l.modified);
  const missing = vaLines.filter(l => l?.missing);
  const issues = modifications.length + missing.length + brokenDeps.length + orphanCount;

  return {
    modifiedFiles: modifications.length,
    missingFiles: missing.length,
    brokenDependencies: brokenDeps.length,
    orphanPackages: orphanCount,
    healthy: issues === 0,
    severity: missing.length > 0 ? 'critical' : brokenDeps.length > 0 ? 'warning' : modifications.length > 5 ? 'warning' : 'info',
    recommendation: issues === 0
      ? 'RPM integrity check passed — no modified or missing files detected.'
      : 'Run dnf reinstall on affected packages or restore from backup before they cause runtime failures.',
    confidence: missing.length > 0 ? 0.92 : brokenDeps.length > 0 ? 0.85 : 0.6,
  };
}