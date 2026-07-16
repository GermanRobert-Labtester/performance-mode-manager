// Safety & Trust UI — rollback, transactions, simulation, audit journal.

import { escapeHtml } from './gui-dom.js';
import { t } from './i18n.js';
import { sanitizeErrorMessage } from '../shared/safe-error.js';

export class SafetyView {
  constructor({ api, notify }) {
    this.api = api;
    this.notify = notify;
    this.panel = document.getElementById('safety-panel');
    this.timedStatus = null;
    this._bound = false;
  }

  destroy() {
    this._bound = false;
    this.panel = null;
  }

  bind() {
    if (this._bound || !this.panel) return;
    this._bound = true;
    this.panel.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-safety-action]');
      if (!btn) return;
      const action = btn.dataset.safetyAction;
      if (action === 'rollback') await this.rollbackOneClick();
      if (action === 'capture') await this.captureSnapshot();
      if (action === 'verify-journal') await this.verifyJournal();
      if (action === 'refresh') await this.refresh();
      if (action === 'cancel-timed') await this.cancelTimed();
      if (action === 'simulate') {
        const profile = btn.dataset.profile;
        if (profile) await this.simulateProfile(profile);
      }
      if (action === 'timed') {
        const profile = btn.dataset.profile;
        const minutes = Number(btn.dataset.minutes);
        if (profile && minutes) await this.applyTimed(profile, minutes);
      }
    });
  }

  async refresh() {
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

  async rollbackOneClick() {
    try {
      const result = await this.api.safetyRollbackOneClick({});
      this.notify(
        result?.success ? t('safetyRollbackOk') : (result?.error ?? t('safetyRollbackFailed')),
        result?.success ? 'success' : 'error',
      );
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async captureSnapshot() {
    try {
      const snap = await this.api.safetyCaptureSnapshot('gui-manual');
      this.notify(t('safetySnapshotCaptured', { id: snap?.id ?? '?' }), 'success');
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async verifyJournal() {
    try {
      const verify = await this.api.safetyJournalVerify();
      this.notify(
        verify?.valid ? t('safetyJournalValid') : t('safetyJournalInvalid'),
        verify?.valid ? 'success' : 'error',
      );
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async simulateProfile(profileKey) {
    try {
      const sim = await this.api.safetySimulateProfile(profileKey);
      const msg = sim?.summary ?? t('safetySimulateDone');
      this.notify(`${profileKey}: ${msg} — ${sim?.risk ?? ''}`, 'info');
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async applyTimed(profileKey, minutes) {
    try {
      const result = await this.api.safetyApplyTimedProfile({ profileKey, minutes });
      if (!result?.success) {
        this.notify(result?.error ?? t('safetyTimedFailed'), 'error');
        return;
      }
      this.notify(t('safetyTimedApplied', { profile: profileKey, minutes }), 'success');
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  async cancelTimed() {
    try {
      await this.api.safetyCancelTimedProfile();
      this.notify(t('safetyTimedCancelled'), 'info');
      await this.refresh();
    } catch (error) {
      this.notify(sanitizeErrorMessage(error), 'error');
    }
  }

  render({ targets, journal, transactions, timed, verify }) {
    const snaps = targets?.configSnapshots ?? [];
    const journalRows = (journal ?? []).map(row => {
      const e = row.entry ?? {};
      return `<li><code>${escapeHtml(e.kind ?? '?')}</code> — ${escapeHtml(String(e.timestamp ?? ''))} <span class="hint">${escapeHtml((row.hash ?? '').slice(0, 12))}…</span></li>`;
    }).join('') || `<li>${escapeHtml(t('safetyJournalEmpty'))}</li>`;

    const txnRows = (transactions ?? []).map(txn => `
      <li>${escapeHtml(txn.label ?? txn.id)} — <code>${escapeHtml(txn.status)}</code></li>`).join('') || `<li>${escapeHtml(t('safetyNoTransactions'))}</li>`;

    const timedHtml = timed
      ? `<p>${escapeHtml(t('safetyTimedActive', { profile: timed.profileKey, minutes: timed.minutes }))}</p>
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
          <p>${verify?.valid ? '✓' : '⚠'} ${escapeHtml(t('safetyJournalChain'))}: ${verify?.valid ? t('safetyJournalValid') : t('safetyJournalInvalid')}</p>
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