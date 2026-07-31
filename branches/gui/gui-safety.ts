// Safety & Trust UI — rollback, transactions, simulation, audit journal.

import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';
import { asRecord, textValue, recordArray } from './renderer-contracts.js';

type UnknownRecord = Record<string, unknown>;
type NoticeLevel = 'error' | 'info' | 'success';

interface SafetyApi {
  safetyListRollbackTargets(): Promise<unknown>;
  safetyJournalList(options: { limit: number }): Promise<unknown>;
  safetyListTransactions(options: { limit: number }): Promise<unknown>;
  safetyTimedProfileStatus(): Promise<unknown>;
  safetyJournalVerify(): Promise<unknown>;
  safetyRollbackOneClick(options: UnknownRecord): Promise<unknown>;
  safetyCaptureSnapshot(label: string): Promise<unknown>;
  safetySimulateProfile(profileKey: string): Promise<unknown>;
  safetyApplyTimedProfile(options: { profileKey: string; minutes: number }): Promise<unknown>;
  safetyCancelTimedProfile(): Promise<unknown>;
}

interface SafetyViewOptions {
  readonly api: SafetyApi;
  readonly notify: (message: string, level: NoticeLevel) => void;
}

interface SafetyRenderPayload {
  readonly targets: unknown;
  readonly journal: unknown;
  readonly transactions: unknown;
  readonly timed: unknown;
  readonly verify: unknown;
}




export class SafetyView {
  readonly api: SafetyApi;
  readonly notify: (message: string, level: NoticeLevel) => void;
  panel: HTMLElement | null;
  timedStatus: unknown;
  listeners: AbortController | null;
  private _bound: boolean;

  constructor({ api, notify }: SafetyViewOptions) {
    this.api = api;
    this.notify = notify;
    this.panel = document.getElementById('safety-panel');
    this.timedStatus = null;
    this.listeners = null;
    this._bound = false;
  }

  destroy(): void {
    this.listeners?.abort();
    this.listeners = null;
    this._bound = false;
    this.panel = null;
  }

  private async handleSafetyAction(btn: HTMLElement): Promise<void> {
    const action = btn.dataset.safetyAction;
    const handlers: Record<string, () => Promise<void>> = {
      rollback: () => this.rollbackOneClick(),
      capture: () => this.captureSnapshot(),
      'verify-journal': () => this.verifyJournal(),
      refresh: () => this.refresh(),
      'cancel-timed': () => this.cancelTimed(),
      simulate: async () => {
        const profile = btn.dataset.profile;
        if (profile) await this.simulateProfile(profile);
      },
      timed: async () => {
        const profile = btn.dataset.profile;
        const minutes = Number(btn.dataset.minutes);
        if (profile && minutes) await this.applyTimed(profile, minutes);
      },
    };
    await handlers[action ?? '']?.();
  }

  bind(): void {
    if (this._bound || !this.panel) return;
    this._bound = true;
    this.listeners = new AbortController();
    this.panel.addEventListener('click', async (e) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      const btn = target.closest<HTMLElement>('[data-safety-action]');
      if (btn) await this.handleSafetyAction(btn);
    }, { signal: this.listeners.signal });
  }

  async refresh(): Promise<void> {
    if (!this.panel) return;
    try {
      const [targets, journal, transactions, timed, verify] = await Promise.all([
        this.api.safetyListRollbackTargets(),
        this.api.safetyJournalList({ limit: 12 }),
        this.api.safetyListTransactions({ limit: 8 }),
        this.api.safetyTimedProfileStatus(),
        this.api.safetyJournalVerify(),
      ]);
      this.timedStatus = timed;
      this.panel.innerHTML = this.render({ targets, journal, transactions, timed, verify });
    } catch (error) {
      this.panel.innerHTML = `<p class="error-text">${escapeHtml(sanitizeErrorMessage(error))}</p>`;
    }
  }

  async rollbackOneClick(): Promise<void> {
    try {
      const result = asRecord(await this.api.safetyRollbackOneClick({}));
      this.notify(
        result?.success === true ? t('safetyRollbackOk') : (textValue(result?.error) ?? t('safetyRollbackFailed')),
        result?.success === true ? 'success' : 'error',
      );
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async captureSnapshot(): Promise<void> {
    try {
      const snap = asRecord(await this.api.safetyCaptureSnapshot('gui-manual'));
      this.notify(t('safetySnapshotCaptured', { id: textValue(snap?.id) ?? '?' }), 'success');
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async verifyJournal(): Promise<void> {
    try {
      const verify = asRecord(await this.api.safetyJournalVerify());
      this.notify(
        verify?.valid === true ? t('safetyJournalValid') : t('safetyJournalInvalid'),
        verify?.valid === true ? 'success' : 'error',
      );
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async simulateProfile(profileKey: string): Promise<void> {
    try {
      const sim = asRecord(await this.api.safetySimulateProfile(profileKey));
      const msg = textValue(sim?.summary) ?? t('safetySimulateDone');
      this.notify(`${profileKey}: ${msg} — ${textValue(sim?.risk) ?? ''}`, 'info');
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async applyTimed(profileKey: string, minutes: number): Promise<void> {
    try {
      const result = asRecord(await this.api.safetyApplyTimedProfile({ profileKey, minutes }));
      if (result?.success !== true) {
        this.notify(textValue(result?.error) ?? t('safetyTimedFailed'), 'error');
        return;
      }
      this.notify(t('safetyTimedApplied', { profile: profileKey, minutes }), 'success');
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async cancelTimed(): Promise<void> {
    try {
      await this.api.safetyCancelTimedProfile();
      this.notify(t('safetyTimedCancelled'), 'info');
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  render({ targets, journal, transactions, timed, verify }: SafetyRenderPayload): string {
    const snaps = recordArray(asRecord(targets)?.configSnapshots);
    const journalRows = recordArray(journal).map(row => {
      const entry = asRecord(row.entry);
      return `<li><code>${escapeHtml(textValue(entry?.kind) ?? '?')}</code> — ${escapeHtml(String(entry?.timestamp ?? ''))} <span class="hint">${escapeHtml((textValue(row.hash) ?? '').slice(0, 12))}…</span></li>`;
    }).join('') || `<li>${escapeHtml(t('safetyJournalEmpty'))}</li>`;

    const txnRows = recordArray(transactions).map(txn => `
      <li>${escapeHtml(textValue(txn.label) ?? textValue(txn.id) ?? '?')} — <code>${escapeHtml(textValue(txn.status) ?? 'unknown')}</code></li>`).join('') || `<li>${escapeHtml(t('safetyNoTransactions'))}</li>`;

    const timedRecord = asRecord(timed);
    const timedProfile = textValue(timedRecord?.profileKey);
    const timedMinutes = typeof timedRecord?.minutes === 'number' && Number.isFinite(timedRecord.minutes)
      ? timedRecord.minutes
      : null;
    const timedHtml = timedProfile && timedMinutes !== null
      ? `<p>${escapeHtml(t('safetyTimedActive', { profile: timedProfile, minutes: timedMinutes }))}</p>
         <button type="button" class="action-btn" data-safety-action="cancel-timed">${escapeHtml(t('safetyTimedCancel'))}</button>`
      : `<p class="hint">${escapeHtml(t('safetyTimedHint'))}</p>`;

    return `
      <div class="safety-grid">
        <section class="safety-card">
          <h3>${escapeHtml(t('safetyRollbackTitle'))}</h3>
          <p class="hint">${escapeHtml(t('safetyRollbackHint'))}</p>
          <button type="button" class="action-btn confirm-btn-danger" data-safety-action="rollback">${escapeHtml(t('safetyRollbackOneClick'))}</button>
          <button type="button" class="action-btn" data-safety-action="capture">${escapeHtml(t('safetyCaptureSnapshot'))}</button>
          <p class="hint">${escapeHtml(t('safetySnapshotsAvailable', { count: snaps.length }))}</p>
        </section>
        <section class="safety-card">
          <h3>${escapeHtml(t('safetyTimedTitle'))}</h3>
          ${timedHtml}
          <div class="safety-timed-btns">
            ${['performance', 'extreme-performance'].map(profile => [15, 30, 60].map(min => `
              <button type="button" class="action-btn" data-safety-action="timed" data-profile="${escapeHtml(profile)}" data-minutes="${min}">
                ${escapeHtml(profile)} ${min}m
              </button>`).join('')).join('')}
          </div>
        </section>
        <section class="safety-card">
          <h3>${escapeHtml(t('safetySimulationTitle'))}</h3>
          <p class="hint">${escapeHtml(t('safetySimulationHint'))}</p>
          <div class="safety-sim-btns">
            ${['balanced', 'performance', 'extreme-performance'].map(p => `
              <button type="button" class="action-btn" data-safety-action="simulate" data-profile="${escapeHtml(p)}">${escapeHtml(p)}</button>`).join('')}
          </div>
        </section>
        <section class="safety-card">
          <h3>${escapeHtml(t('safetyJournalTitle'))}</h3>
          <p>${asRecord(verify)?.valid === true ? '✓' : '⚠'} ${escapeHtml(t('safetyJournalChain'))}: ${asRecord(verify)?.valid === true ? t('safetyJournalValid') : t('safetyJournalInvalid')}</p>
          <button type="button" class="action-btn" data-safety-action="verify-journal">${escapeHtml(t('safetyVerifyJournal'))}</button>
          <ul class="safety-list">${journalRows}</ul>
        </section>
        <section class="safety-card">
          <h3>${escapeHtml(t('safetyTransactionsTitle'))}</h3>
          <ul class="safety-list">${txnRows}</ul>
        </section>
      </div>
      <button type="button" class="action-btn" data-safety-action="refresh">${escapeHtml(t('refresh'))}</button>`;
  }
}

export default SafetyView;
