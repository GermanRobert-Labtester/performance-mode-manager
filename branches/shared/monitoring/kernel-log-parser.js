import { classifyEvent } from './kernel-event-classifier.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DMESG_DATE_PATTERN = /^\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})\s+(\d{4})$/;
const DMESG_LINE_PATTERN = /^\w+\s*:(\w+)\s*:\s*\[([^\]]+)\]\s*(.*)$/;
const DMESG_LEVEL_TO_PRIORITY = {
  emerg: 0, alert: 1, crit: 2, err: 3, warn: 4, notice: 5, info: 6, debug: 7,
};

export function parseJournalLine(line) {
  const trimmed = String(line ?? '').trim();
  if (!trimmed) return null;
  let raw;
  try {
    raw = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;

  const microseconds = Number(raw.__REALTIME_TIMESTAMP);
  const timestamp = Number.isFinite(microseconds) ? Math.round(microseconds / 1000) : NaN;
  const message = typeof raw.MESSAGE === 'string' ? raw.MESSAGE : '';
  if (!Number.isFinite(timestamp) || !message) return null;

  const priority = Number(raw.PRIORITY);
  const { subsystem, subsystemLabel, severity } = classifyEvent({ message, priority });
  return { timestamp, message, subsystem, subsystemLabel, severity, source: 'journalctl' };
}

function parseDmesgTimestamp(dateText) {
  const match = DMESG_DATE_PATTERN.exec(String(dateText ?? '').trim());
  if (!match) return NaN;
  const [, monthName, day, hour, minute, second, year] = match;
  const month = MONTHS.indexOf(monthName);
  if (month === -1) return NaN;
  return new Date(Number(year), month, Number(day), Number(hour), Number(minute), Number(second)).getTime();
}

export function parseDmesgLine(line) {
  const trimmed = String(line ?? '').trim();
  if (!trimmed) return null;
  const match = DMESG_LINE_PATTERN.exec(trimmed);
  if (!match) return null;

  const [, levelName, dateText, message] = match;
  const timestamp = parseDmesgTimestamp(dateText);
  if (!Number.isFinite(timestamp) || !message) return null;

  const priority = DMESG_LEVEL_TO_PRIORITY[levelName.toLowerCase()] ?? 6;
  const { subsystem, subsystemLabel, severity } = classifyEvent({ message, priority });
  return { timestamp, message, subsystem, subsystemLabel, severity, source: 'dmesg' };
}