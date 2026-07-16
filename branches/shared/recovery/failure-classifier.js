// Decision tree for action failure categorisation.

export const FAILURE_CATEGORIES = Object.freeze([
  'permission_denied',
  'value_out_of_range',
  'dependency_not_met',
  'conflict_detected',
  'kernel_too_old',
  'hardware_not_supported',
  'transient_failure',
  'unknown',
]);

export function classifyFailure(error, result = {}) {
  const text = [
    error?.message,
    error?.stderr,
    result?.error,
    result?.stderr,
    typeof error === 'string' ? error : '',
  ].filter(Boolean).join(' ').toLowerCase();

  const code = error?.code ?? result?.code;

  if (code === 'EPERM' || /permission denied|operation not permitted|eacces/.test(text)) {
    return build('permission_denied', 'Permission denied — try pkexec or run with appropriate capability', [
      'Offer pkexec escalation',
      'Explain missing Linux capability',
    ]);
  }
  if (/einval|invalid argument|out of range|value out of range/.test(text)) {
    return build('value_out_of_range', 'Kernel rejected the value (EINVAL)', [
      'Show documented safe range from glossary',
      'Suggest nearest valid value',
    ]);
  }
  if (/unit.*not found|failed to start|dependency|could not find/.test(text)) {
    return build('dependency_not_met', 'Required dependency is missing or inactive', [
      'Install or enable dependency with confirmation',
    ]);
  }
  if (/tlp|auto-cpufreq|power-profiles-daemon|conflict|already managed/.test(text)) {
    return build('conflict_detected', 'Another tool is managing this setting', [
      'Show conflicting tool',
      'Guide deconfliction steps',
    ]);
  }
  if (/not supported|kernel too old|requires kernel/.test(text)) {
    return build('kernel_too_old', 'Feature requires a newer kernel', [
      'Show minimum kernel version',
      'Suggest dnf update',
    ]);
  }
  if (/enoent|no such file|sysfs|not available on this hardware/.test(text)) {
    return build('hardware_not_supported', 'Hardware or sysfs path not available', [
      'Gray out feature for this machine',
      'Explain hardware limitation',
    ]);
  }
  if (/timeout|eagain|temporarily unavailable|retry/.test(text)) {
    return build('transient_failure', 'Transient failure — may succeed on retry', [
      'Retry up to 3 times with exponential backoff',
    ]);
  }
  return build('unknown', text || 'Unknown failure', ['Review action log and verification results']);
}

function build(category, reason, strategies) {
  return { category, reason, strategies, recoveryStrategy: strategies[0] };
}

export default classifyFailure;