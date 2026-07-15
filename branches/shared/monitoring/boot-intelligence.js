// Pure boot timeline parsing, diffing, and optimization hints.

const BOOT_SERVICE_HINTS = Object.freeze({
  'NetworkManager-wait-online.service': {
    action: 'mask',
    estimatedSavingSec: 4,
    reason: 'Blocks login until the network is up — often unnecessary on laptops with Wi-Fi.',
    tradeoff: 'Boot proceeds before network; offline apps may start without connectivity.',
  },
  'dnf-makecache.service': {
    action: 'mask-timer',
    estimatedSavingSec: 8,
    reason: 'Refreshes package metadata at boot — defer to manual dnf when needed.',
    tradeoff: 'First dnf command after boot may take longer while metadata refreshes.',
  },
  'plocate-updatedb.service': {
    action: 'disable',
    estimatedSavingSec: 12,
    reason: 'Rebuilds the locate database at boot — schedule off-peak instead.',
    tradeoff: 'locate/plocate results stay stale until the timer runs.',
  },
  'systemd-binfmt.service': {
    action: 'review',
    estimatedSavingSec: 3,
    reason: 'Registers binary formats — only needed when using misc binaries (Wine/QEMU binfmt).',
    tradeoff: 'Disabling can break binfmt-assisted emulators.',
  },
});

export function parseSystemdAnalyzeTime(text) {
  const raw = String(text ?? '');
  const segments = {};
  for (const match of raw.matchAll(/([\d.]+)(ms|s)\s+\((\w+)\)/g)) {
    const value = Number.parseFloat(match[1]);
    const unit = match[2];
    const key = match[3];
    segments[key] = unit === 'ms' ? value / 1000 : value;
  }
  const totalMatch = /= ([\d.]+)s/.exec(raw);
  const graphicalMatch = /graphical\.target reached after ([\d.]+)s/.exec(raw);
  return {
    segments,
    totalSec: totalMatch ? Number.parseFloat(totalMatch[1]) : null,
    userspaceSec: graphicalMatch ? Number.parseFloat(graphicalMatch[1]) : segments.userspace ?? null,
  };
}

export function parseSystemdAnalyzeBlame(text) {
  return String(text ?? '')
    .trim()
    .split('\n')
    .map(line => {
      const match = /^([\d.]+)(ms|s)\s+(.+)$/.exec(line.trim());
      if (!match) return null;
      const durationSec = match[2] === 'ms'
        ? Number.parseFloat(match[1]) / 1000
        : Number.parseFloat(match[1]);
      const unit = match[3].trim();
      return {
        durationSec: Number.isFinite(durationSec) ? durationSec : 0,
        unit,
        service: unit.endsWith('.service') ? unit : null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.durationSec - a.durationSec);
}

export function buildBootSnapshot({ timeText, blameText, kernel, recordedAt = Date.now() }) {
  return {
    recordedAt,
    kernel: kernel ?? null,
    timing: parseSystemdAnalyzeTime(timeText),
    blame: parseSystemdAnalyzeBlame(blameText),
  };
}

export function diffBootSnapshots(previous, current) {
  if (!previous || !current) return { regressions: [], improvements: [], newUnits: [], removedUnits: [] };
  const prevMap = new Map((previous.blame ?? []).map(row => [row.unit, row.durationSec]));
  const currMap = new Map((current.blame ?? []).map(row => [row.unit, row.durationSec]));
  const regressions = [];
  const improvements = [];
  const newUnits = [];
  const removedUnits = [];

  for (const [unit, duration] of currMap.entries()) {
    if (!prevMap.has(unit)) {
      newUnits.push({ unit, durationSec: duration });
      continue;
    }
    const delta = duration - prevMap.get(unit);
    if (delta >= 0.5) regressions.push({ unit, deltaSec: delta, durationSec: duration });
    if (delta <= -0.5) improvements.push({ unit, deltaSec: delta, durationSec: duration });
  }
  for (const unit of prevMap.keys()) {
    if (!currMap.has(unit)) removedUnits.push({ unit, durationSec: prevMap.get(unit) });
  }

  const totalDelta = (current.timing?.totalSec ?? 0) - (previous.timing?.totalSec ?? 0);
  regressions.sort((a, b) => b.deltaSec - a.deltaSec);
  improvements.sort((a, b) => a.deltaSec - b.deltaSec);
  return { regressions, improvements, newUnits, removedUnits, totalDeltaSec: totalDelta };
}

export function suggestBootOptimizations(blameRows) {
  const suggestions = [];
  for (const row of blameRows ?? []) {
    const hint = BOOT_SERVICE_HINTS[row.unit];
    if (!hint || row.durationSec < 1) continue;
    suggestions.push({
      unit: row.unit,
      durationSec: row.durationSec,
      ...hint,
    });
  }
  return suggestions.sort((a, b) => b.durationSec - a.durationSec);
}

export function parseInitrdImageInfo({ imagePath, sizeBytes, moduleCount = null }) {
  return {
    imagePath: imagePath ?? null,
    sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : null,
    sizeMb: Number.isFinite(sizeBytes) ? sizeBytes / (1024 * 1024) : null,
    moduleCount: Number.isFinite(moduleCount) ? moduleCount : null,
    hint: Number.isFinite(sizeBytes) && sizeBytes > 80 * 1024 * 1024
      ? 'Initrd exceeds ~80MB — review unused drivers with lsinitrd and dracut modules.'
      : null,
  };
}