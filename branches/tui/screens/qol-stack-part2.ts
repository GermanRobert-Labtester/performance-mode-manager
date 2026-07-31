// TUI QOL stack screens (part 2) — export, profiles, glossary, recovery.
import { exportSession } from '../../shared/qol/session-export.js';
import { listNamedProfiles, resolveNamedProfile } from '../../shared/qol/named-profiles.js';
import { formatTooltip, searchGlossary } from '../../shared/qol/glossary.js';
import { suggestCommunityOptimisations } from '../../shared/qol/hardware-similarity.js';
import { matchPlaybooks } from '../../shared/recovery/playbook-library.js';
import type { QolStackHost, QolStackMixin } from './qol-stack.js';

const EXPORT_FORMATS = ['markdown', 'json', 'html'] as const;

export const showQolStackMixinPart2: Pick<
  QolStackMixin,
  'exportSessionReport' | 'profileQuickSwitch' | 'showGlossary' | 'showHardwareSimilarity' | 'showRecoveryPlaybooks'
> & ThisType<QolStackHost> = {
  async exportSessionReport() {
    const formatInput = (await this.ask('Format (markdown/json/html) [markdown]: ') || 'markdown').toLowerCase();
    // exportSession already falls back to markdown for anything unrecognised;
    // narrowing here keeps that behaviour visible at the call site.
    const requested = EXPORT_FORMATS.find(f => f === formatInput) ?? 'markdown';
    const { content, format } = await exportSession(requested);
    const fs = await import('fs/promises');
    const os = await import('os');
    const path = await import('path');
    const out = path.join(os.homedir(), 'Downloads', `pmm-session-${Date.now()}.${format === 'html' ? 'html' : format === 'json' ? 'json' : 'md'}`);
    await fs.writeFile(out, content);
    this.showSuccess(`Exported to ${out}`);
    await this.pause();
  },

  async profileQuickSwitch() {
    const profiles = listNamedProfiles();
    profiles.forEach((p, i) => console.log(`  ${i + 1}. ${p.icon} ${p.label}`));
    const pick = parseInt(await this.ask('Profile number: '), 10) - 1;
    const named = profiles[pick];
    if (!named) {
      this.showError('Invalid profile');
      await this.pause();
      return;
    }
    const resolved = resolveNamedProfile(named.id);
    if (!resolved) {
      this.showError('Profile resolution failed');
      await this.pause();
      return;
    }
    await this.applyProfile(resolved.profileKey);
    this.showSuccess(`Applied ${named.label} (${resolved.profileKey})`);
    await this.pause();
  },

  async showGlossary() {
    const q = await this.ask('Glossary search (or key like vm.swappiness): ');
    const hits = q.includes('.') ? [formatTooltip(q)] : searchGlossary(q).map(e => formatTooltip(e.key));
    hits.forEach(h => {
      if (!h.available || !('text' in h)) console.log(`No entry for ${q}`);
      else console.log('\n' + h.text);
    });
    await this.pause();
  },

  async showHardwareSimilarity() {
    const { similar, suggestions, fingerprint } = suggestCommunityOptimisations();
    console.log('\n' + similar.summary);
    console.log(`Fingerprint: ${fingerprint.fingerprint}`);
    suggestions.forEach(s => console.log(`  • ${s.message}`));
    await this.pause();
  },

  async showRecoveryPlaybooks() {
    const signals = (await this.ask('Signals (comma-separated): ') || '').split(',').map(s => s.trim()).filter(Boolean);
    const books = matchPlaybooks(signals);
    if (!books.length) {
      console.log('No playbooks matched.');
    } else {
      books.forEach(pb => {
        console.log(`\n📘 ${pb.title} (${pb.id})`);
        pb.steps.forEach((s, i) => console.log(`  ${i + 1}. ${s.action}${s.text ? `: ${s.text}` : ''}`));
      });
    }
    await this.pause();
  },
};
