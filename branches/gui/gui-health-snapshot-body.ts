// Core parseHealthSnapshot body (extracted for complexity).
import { isJsonObject } from '../shared/safe-json.js';
import { asMotdScript } from '../shared/ipc-contracts/system-health.js';
import { textValue, finiteNumberOrNull } from './renderer-contracts.js';
import {
  nonNegativeInteger,
  rows,
  severity,
  stringList,
} from './gui-health-parse.js';
import type { HealthSnapshot } from './gui-health-parse.js';
import {
  parseEnvVars,
  parseKernelMessages,
  parseSmartDevices,
  parseTempCache,
  parseUsbDevices,
} from './gui-health-snapshot-parts.js';

function parseDns(dns: Record<string, unknown> | null): HealthSnapshot['dns'] {
  if (!dns) return null;
  return {
    available: dns.available === true,
    slow: dns.slow === true,
    hitRatePct: finiteNumberOrNull(dns.hitRatePct),
    cacheSize: finiteNumberOrNull(dns.cacheSize),
    hits: finiteNumberOrNull(dns.hits),
    misses: finiteNumberOrNull(dns.misses),
    suggestion: textValue(dns.suggestion) ?? '',
  };
}

function parseJournal(journal: Record<string, unknown> | null): HealthSnapshot['journal'] {
  if (!journal) return null;
  const journalConf = isJsonObject(journal.conf) ? journal.conf : {};
  return {
    bytes: finiteNumberOrNull(journal.bytes),
    human: textValue(journal.human, 120) ?? '—',
    level: severity(journal.level),
    conf: {
      systemMaxUse: textValue(journalConf.systemMaxUse, 120) ?? 'default',
      storage: textValue(journalConf.storage, 120) ?? 'auto',
    },
  };
}

function parseCoredump(coredump: Record<string, unknown> | null): HealthSnapshot['coredump'] {
  if (!coredump) return null;
  const conf = isJsonObject(coredump.conf) ? coredump.conf : {};
  return {
    count: nonNegativeInteger(coredump.count) ?? 0,
    bytes: finiteNumberOrNull(coredump.bytes) ?? 0,
    maxUse: textValue(conf.maxUse, 120) ?? 'default',
  };
}

function parsePackages(packages: Record<string, unknown>): Pick<HealthSnapshot, 'packageRows' | 'packageTotalBytes'> {
  return {
    packageRows: rows(packages.rows, 100, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const category = textValue(candidate.category, 120);
      return category ? { category, bytes: finiteNumberOrNull(candidate.bytes), count: nonNegativeInteger(candidate.count) } : null;
    }),
    packageTotalBytes: finiteNumberOrNull(packages.totalBytes),
  };
}

function parseLocale(locale: Record<string, unknown>): HealthSnapshot['locale'] {
  const localeValue = isJsonObject(locale.locale) ? locale.locale : {};
  const time = isJsonObject(locale.time) ? locale.time : {};
  return {
    lang: textValue(localeValue.lang, 200) ?? '—',
    timezone: textValue(time.timezone, 200) ?? '—',
    ntp: textValue(time.ntp, 200) ?? '—',
    issues: stringList(locale.issues, 40),
  };
}

function parseTimers(timerGantt: Record<string, unknown>): HealthSnapshot['timers'] {
  return {
    rawCount: nonNegativeInteger(timerGantt.rawCount) ?? 0,
    collisionCount: Array.isArray(timerGantt.collisions) ? Math.min(timerGantt.collisions.length, 1000) : 0,
    collisions: rows(timerGantt.collisions, 100, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      return textValue(candidate.window) ?? textValue(candidate.note);
    }),
  };
}

function parseDeepMetrics(deepMetrics: Record<string, unknown>): HealthSnapshot['deepMetrics'] {
  return {
    bpftrace: deepMetrics.bpftrace === true,
    bcc: deepMetrics.bcc === true,
    perf: deepMetrics.perf === true,
    kpatch: deepMetrics.kpatch === true,
    note: textValue(deepMetrics.note) ?? '',
  };
}

function asObject(value: unknown): Record<string, unknown> {
  return isJsonObject(value) ? value : {};
}

function asObjectOrNull(value: unknown): Record<string, unknown> | null {
  return isJsonObject(value) ? value : null;
}

export function parseHealthSnapshot(value: unknown): HealthSnapshot | null {
  if (!isJsonObject(value)) return null;
  const packages = parsePackages(asObject(value.packages));
  const logrotate = asObject(value.logrotate);
  const restartAudit = asObject(value.restartAudit);
  const cron = asObject(value.cron);
  const dot = asObject(value.dot);
  const sandbox = asObject(value.sandbox);
  return {
    alerts: stringList(value.alerts, 100),
    dns: parseDns(asObjectOrNull(value.dns)),
    journal: parseJournal(asObjectOrNull(value.journal)),
    usbDevices: parseUsbDevices(asObject(value.usb)),
    coredump: parseCoredump(asObjectOrNull(value.coredump)),
    smartDevices: parseSmartDevices(asObject(value.smart)),
    packageRows: packages.packageRows,
    packageTotalBytes: packages.packageTotalBytes,
    logrotateFlagged: rows(logrotate.flagged, 60, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const name = textValue(candidate.name, 300);
      return name ? { name, issues: stringList(candidate.issues, 20) } : null;
    }),
    cronCount: nonNegativeInteger(cron.count) ?? 0,
    environment: parseEnvVars(asObject(value.environment)),
    locale: parseLocale(asObject(value.locale)),
    dot: { dnsOverTls: textValue(dot.dnsOverTls, 120) ?? 'no', dns: stringList(dot.dns, 20) },
    tempCache: parseTempCache(asObject(value.tempCache)),
    timers: parseTimers(asObject(value.timerGantt)),
    restartFlagged: rows(restartAudit.flagged, 100, (candidate) => {
      if (!isJsonObject(candidate)) return null;
      const unit = textValue(candidate.unit, 300);
      return unit ? { unit, issues: stringList(candidate.issues, 20) } : null;
    }),
    kernelMessages: parseKernelMessages(asObject(value.kernelRing)),
    deepMetrics: parseDeepMetrics(asObject(value.deepMetrics)),
    sandboxNote: textValue(sandbox.note) ?? '',
    motdPreview: asMotdScript(value.motdPreview),
  };
}
