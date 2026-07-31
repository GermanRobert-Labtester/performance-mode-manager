// Re-export TuningService helper ops.
export {
  assertPrivilegedInvocation,
  execPrivileged,
  killProcessDenial,
  type PrivilegedResult,
  type ProcessIdentity,
  type TuningPrivHost,
} from './tuning-service-priv.js';
export {
  readProfile,
  validateProfileShape,
  validateProfileSettings,
  transitionServices,
  applyProfileImpl,
  type ProfileValidationResult,
  type ProfileApplyResult,
  type ValidatedProfile,
  type TuningProfileHost,
} from './tuning-service-profile.js';
