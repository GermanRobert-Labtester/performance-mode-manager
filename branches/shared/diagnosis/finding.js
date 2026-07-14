// The shape every diagnosis rule returns.
//
// @typedef {Object} Finding
// @property {string} id - stable within one getFindings() call; used to look
//   the finding back up when applyFix(id) is called from the UI.
// @property {'critical'|'warning'|'info'} severity
// @property {string} title - one line, shown in the findings list.
// @property {string} detail - one or two sentences of explanation.
// @property {{ label: string, action: () => Promise<{success:boolean,error?:string}> }} [suggestedFix]
//   - optional; omitted when there's no safe automatic fix (e.g. thermal warnings).

export const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 };
