import { recovery } from '../shared/error-recovery.js';
import { storageGet, storageSet } from './storage.js';

const LANGUAGE_KEY = 'language';

type Catalogue = Record<string, string>;
type Catalogues = Record<string, Catalogue>;

interface TranslationApi {
  getTranslations(): Promise<unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isTranslationApi(value: unknown): value is TranslationApi {
  return isRecord(value) && typeof value.getTranslations === 'function';
}

function parseCatalogues(value: unknown): Catalogues | null {
  if (!isRecord(value)) return null;
  const catalogues: Catalogues = {};
  for (const [locale, rawCatalogue] of Object.entries(value)) {
    if (!isRecord(rawCatalogue)) continue;
    const catalogue: Catalogue = {};
    for (const [key, translation] of Object.entries(rawCatalogue)) {
      if (typeof translation === 'string') catalogue[key] = translation;
    }
    catalogues[locale] = catalogue;
  }
  return catalogues.en ? catalogues : null;
}

function interpolate(template: unknown, values: Readonly<Record<string, unknown>>): string {
  return String(template).replace(/\{(\w+)\}/g, (_, key: string) =>
    values[key] == null ? `{${key}}` : String(values[key]));
}

export class I18n {
  private readonly requestedLocale: string;
  locale = 'en';
  catalogues: Catalogues = { en: {} };

  constructor() {
    this.requestedLocale = storageGet(LANGUAGE_KEY, null)
      || navigator.languages?.[0]
      || navigator.language
      || 'en';
  }

  resolve(locale: unknown): string {
    const language = String(locale).toLowerCase().split('-')[0];
    return this.catalogues[language] ? language : 'en';
  }

  t(key: string, values: Readonly<Record<string, unknown>> = {}): string {
    return interpolate(this.catalogues[this.locale]?.[key] ?? this.catalogues.en[key] ?? key, values);
  }

  setLocale(locale: unknown): void {
    const next = this.resolve(locale);
    if (next === this.locale) return;
    this.locale = next;
    storageSet(LANGUAGE_KEY, next);
    this.applyDocument();
    document.dispatchEvent(new CustomEvent('languagechange', { detail: { locale: next, dir: this.dir } }));
  }

  get dir(): 'rtl' | 'ltr' { return this.locale === 'ar' ? 'rtl' : 'ltr'; }

  applyDocument(): void {
    document.documentElement.lang = this.locale;
    document.documentElement.dir = this.dir;
    document.title = this.t('appName');
    document.querySelectorAll<HTMLElement>('[data-i18n]').forEach(el => {
      const key = el.dataset.i18n;
      if (key) el.textContent = this.t(key);
    });
    document.querySelectorAll<HTMLElement>('[data-i18n-attr]').forEach(el => {
      const attributes = el.dataset.i18nAttr;
      if (!attributes) return;
      for (const pair of attributes.split(',').map(value => value.trim())) {
        const [attr, key] = pair.split(':').map(value => value.trim());
        if (attr && key) el.setAttribute(attr, this.t(key));
      }
    });
    const select = document.getElementById('language-select');
    if (select instanceof HTMLSelectElement) select.value = this.locale;
  }

  async init(): Promise<void> {
    const apiValue: unknown = Reflect.get(window, 'api');
    if (!isTranslationApi(apiValue)) throw new Error('Translation API is unavailable');
    const response: unknown = await recovery.run('translations', () => apiValue.getTranslations(), {
      retries: 2,
      shouldRetry: () => true
    });
    const catalogues = parseCatalogues(response);
    if (!catalogues) {
      throw new Error('English translation catalogue is unavailable');
    }
    this.catalogues = catalogues;
    this.locale = this.resolve(this.requestedLocale);
    this.applyDocument();
    document.getElementById('language-select')?.addEventListener('change', event => {
      if (event.currentTarget instanceof HTMLSelectElement) this.setLocale(event.currentTarget.value);
    });
  }
}

export const i18n = new I18n();
export const t = (key: string, values: Readonly<Record<string, unknown>> = {}): string =>
  i18n.t(key, values);
