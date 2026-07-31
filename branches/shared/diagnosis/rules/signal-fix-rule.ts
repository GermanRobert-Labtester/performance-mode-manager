import type { Finding } from '../finding.js';

export interface SignalFix {
  readonly label: string;
  readonly type: string;
  readonly params: Readonly<Record<string, unknown>>;
}

/** Shared shape for single-signal intelligence findings with a suggested fix. */
export function signalFixFinding(
  active: boolean,
  {
    id,
    severity = 'warning',
    category,
    title,
    detail,
    suggestedFix,
  }: {
    readonly id: string;
    readonly severity?: Finding['severity'];
    readonly category: string;
    readonly title: string;
    readonly detail: string;
    readonly suggestedFix: SignalFix;
  },
): Finding[] {
  if (!active) return [];
  return [
    {
      id,
      severity,
      category,
      title,
      detail,
      suggestedFix,
    },
  ];
}
