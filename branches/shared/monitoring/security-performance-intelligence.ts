// Pure auditd/SELinux overhead parsing and recommendations.

export type SecurityOverheadLevel = 'ok' | 'info' | 'warning';

export function parseAuditdActive(text: unknown) {
  const active = /Active:\s+active\s+\(running\)/i.test(String(text ?? ''));
  const enabled = /enabled/i.test(String(text ?? ''));
  return { active, enabled };
}

export function parseAuditdProcessStats(text: unknown) {
  const cpuMatch = /%CPU[=\s]+([\d.]+)/i.exec(String(text ?? ''));
  const memMatch = /%MEM[=\s]+([\d.]+)/i.exec(String(text ?? ''));
  return {
    cpuPercent: cpuMatch ? Number.parseFloat(cpuMatch[1]) : null,
    memPercent: memMatch ? Number.parseFloat(memMatch[1]) : null,
  };
}

export function countSelinuxDenials(journalText: unknown, windowMinutes = 60) {
  const lines = String(journalText ?? '').split('\n');
  let denials = 0;
  let avc = 0;
  for (const line of lines) {
    if (/type=AVC\b/.test(line) || /\bavc:\s+denied\b/i.test(line)) {
      denials += 1;
      avc += 1;
    } else if (/type=SELINUX_ERR\b/.test(line)) {
      denials += 1;
    }
  }
  const perHour = windowMinutes > 0 ? (denials / windowMinutes) * 60 : denials;
  return { denials, avc, perHour };
}

export function classifyAuditOverhead({
  active,
  cpuPercent = null,
  rulesHint = null,
}: { active: boolean; cpuPercent?: number | null; rulesHint?: string | null }) {
  if (!active) return { level: 'ok', suggestions: [] };
  const suggestions = [];
  let level: SecurityOverheadLevel = 'ok';
  if (typeof cpuPercent === 'number' && Number.isFinite(cpuPercent) && cpuPercent >= 5) {
    level = 'warning';
    suggestions.push('auditd CPU usage is elevated — review /etc/audit/rules.d for noisy watches.');
  } else if (typeof cpuPercent === 'number' && Number.isFinite(cpuPercent) && cpuPercent >= 2) {
    level = 'info';
    suggestions.push('auditd is consuming measurable CPU — consider trimming duplicate rules.');
  }
  if (rulesHint) suggestions.push(rulesHint);
  return { level, cpuPercent, suggestions };
}

export function classifySelinuxOverhead({
  denialsPerHour,
  enforcing = true,
}: { denialsPerHour: number; enforcing?: boolean }) {
  const suggestions = [];
  let level: SecurityOverheadLevel = 'ok';
  if (!enforcing) {
    return { level: 'info', denialsPerHour, suggestions: ['SELinux is permissive/disabled — overhead is low but enforcement is off.'] };
  }
  if (denialsPerHour >= 120) {
    level = 'warning';
    suggestions.push('High SELinux denial rate — inspect audit2allow hints instead of disabling SELinux.');
    suggestions.push('Use sepolicy booleans or custom local policy modules for recurring denials.');
  } else if (denialsPerHour >= 30) {
    level = 'info';
    suggestions.push('Moderate SELinux denials detected — worth auditing journalctl -t setroubleshoot if installed.');
  }
  return { level, denialsPerHour, suggestions };
}

export function parseSelinuxEnforce(text: unknown): 'enforcing' | 'permissive' | 'unknown' {
  const raw = String(text ?? '').trim();
  if (raw === '1') return 'enforcing';
  if (raw === '0') return 'permissive';
  return 'unknown';
}
