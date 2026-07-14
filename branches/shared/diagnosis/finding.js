// The shape every diagnosis rule returns.
//
// Diagnosis is read-only: rules never import ../tuning/tuning-service.js and
// never execute anything. suggestedFix is data describing what a fix would
// do (a type + params), not a live closure — that's what lets it be handed
// straight to Electron's IPC (structured clone can't carry functions) and
// keeps rule files from needing to know how to call Tuning at all.
// ../apply-fix.js is the one place that resolves a descriptor into an
// actual Tuning call, after the UI has the user confirm it.
//
// @typedef {Object} Finding
// @property {string} id - stable within one getFindings() call; used to look
//   the finding back up when applyDiagnosisFix(id) is called from the UI.
// @property {'critical'|'warning'|'info'} severity
// @property {string} category - short domain tag (e.g. 'thermal', 'services',
//   'battery', 'memory', 'profile') for grouping/filtering in the UI.
// @property {string} title - one line, shown in the findings list.
// @property {string} detail - one or two sentences of explanation.
// @property {{ label: string, type: string, params: Object }} [suggestedFix]
//   - optional; omitted when there's no safe automatic fix (e.g. thermal
//   warnings). `type` is one of 'stopService' | 'startService' |
//   'applySetting' | 'applyProfile' — see ../apply-fix.js for the params
//   shape each type expects.

export const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 };
