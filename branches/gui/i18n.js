import { recovery } from '../shared/error-recovery.js';
import { storageGet, storageSet } from './storage.js';

const LANGUAGE_KEY = 'language';

function interpolate(template, values) {
  return String(template).replace(/\{(\w+)\}/g, (_, key) => values[key] ?? `{${key}}`);
}

export class I18n {
  constructor() {
    this.requestedLocale = storageGet(LANGUAGE_KEY, null)
      || navigator.languages?.[0]
      || navigator.language
      || 'en';
    this.locale = 'en';
    this.catalogues = { en: {} };
  }

  resolve(locale) {
    const language = String(locale).toLowerCase().split('-')[0];
    return this.catalogues[language] ? language : 'en';
  }

  t(key, values = {}) {
    return interpolate(this.catalogues[this.locale]?.[key] ?? this.catalogues.en[key] ?? key, values);
  }

  setLocale(locale) {
    const next = this.resolve(locale);
    if (next === this.locale) return;
    this.locale = next;
    storageSet(LANGUAGE_KEY, next);
    this.applyDocument();
    document.dispatchEvent(new CustomEvent('languagechange', { detail: { locale: next, dir: this.dir } }));
  }

  get dir() { return this.locale === 'ar' ? 'rtl' : 'ltr'; }

  applyDocument() {
    document.documentElement.lang = this.locale;
    document.documentElement.dir = this.dir;
    document.title = this.t('appName');
    document.querySelectorAll('[data-i18n]').forEach(el => {
      el.textContent = this.t(el.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-attr]').forEach(el => {
      for (const pair of el.dataset.i18nAttr.split(',').map(value => value.trim())) {
        const [attr, key] = pair.split(':').map(value => value.trim());
        if (attr && key) el.setAttribute(attr, this.t(key));
      }
    });
    const select = document.getElementById('language-select');
    if (select) select.value = this.locale;
  }

  async init() {
    const catalogues = await recovery.run('translations', () => window.api.getTranslations(), {
      retries: 2,
      shouldRetry: () => true
    });
    if (!catalogues?.en || typeof catalogues.en !== 'object') {
      throw new Error('English translation catalogue is unavailable');
    }
    this.catalogues = catalogues;
    this.locale = this.resolve(this.requestedLocale);
    this.applyDocument();
    document.getElementById('language-select')?.addEventListener('change', event => this.setLocale(event.target.value));
  }
}

export const i18n = new I18n();
export const t = (key, values) => i18n.t(key, values);
