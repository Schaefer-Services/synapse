/**
 * i18n index — aggregates all 20 language translations for the
 * privacy, support, and privacy_appletv web pages.
 *
 * Each language file at `src/routes/i18n/<lang>.ts` exports three
 * objects: `privacy`, `support`, `privacyAppletv`.
 *
 * The route files (`privacy.ts`, `support.ts`, `privacy_appletv.ts`)
 * import from here and use `getTranslation(page, lang)` to look up
 * the right object, falling back to English if the requested language
 * is not available.
 */

import * as ar from './ar.js';
import * as de from './de.js';
import * as en from './en.js';
import * as es from './es.js';
import * as fr from './fr.js';
import * as hi from './hi.js';
import * as id from './id.js';
import * as it from './it.js';
import * as ja from './ja.js';
import * as ko from './ko.js';
import * as nl from './nl.js';
import * as pl from './pl.js';
import * as pt from './pt.js';
import * as ru from './ru.js';
import * as sv from './sv.js';
import * as th from './th.js';
import * as tr from './tr.js';
import * as uk from './uk.js';
import * as vi from './vi.js';
import * as zh from './zh.js';

export type PageName = 'privacy' | 'support' | 'privacyAppletv';

interface Translation {
  _name: string;
  _native: string;
  [key: string]: string;
}

const ALL_TRANSLATIONS: Record<string, { privacy: Translation; support: Translation; privacyAppletv: Translation }> = {
  ar, de, en, es, fr, hi, id, it, ja, ko,
  nl, pl, pt, ru, sv, th, tr, uk, vi, zh,
};

/**
 * Languages sorted by global speaker reach (top 10), then alphabetical
 * by native name. Mirrors the order used by `/human`.
 */
export const LANG_ORDER = ['en', 'zh', 'hi', 'es', 'fr', 'ar', 'pt', 'ru', 'ja', 'de'];

/**
 * All supported language codes.
 */
export const ALL_LANGS = Object.keys(ALL_TRANSLATIONS);

/**
 * Returns true if the language code is supported.
 */
export function isSupportedLang(lang: string): boolean {
  return lang in ALL_TRANSLATIONS;
}

/**
 * Returns the translation object for the given page and language.
 * Falls back to English if the language is not available.
 */
export function getTranslation(page: PageName, lang: string): Translation {
  const langPack = ALL_TRANSLATIONS[lang] || ALL_TRANSLATIONS.en;
  return langPack[page] || ALL_TRANSLATIONS.en[page];
}

/**
 * Returns the list of all language options for a `<select>` dropdown,
 * with the top languages first, then the rest alphabetically by native
 * name. Each option is `{ code, name, native, selected }`.
 */
export function getLanguageOptions(currentLang: string): Array<{ code: string; name: string; native: string; selected: boolean }> {
  const top = LANG_ORDER.map(code => ({
    code,
    name: ALL_TRANSLATIONS[code].privacy._name,
    native: ALL_TRANSLATIONS[code].privacy._native,
    selected: code === currentLang,
  }));

  const otherCodes = ALL_LANGS
    .filter(code => !LANG_ORDER.includes(code))
    .sort((a, b) => ALL_TRANSLATIONS[a].privacy._native.localeCompare(ALL_TRANSLATIONS[b].privacy._native));

  const others = otherCodes.map(code => ({
    code,
    name: ALL_TRANSLATIONS[code].privacy._name,
    native: ALL_TRANSLATIONS[code].privacy._native,
    selected: code === currentLang,
  }));

  return [...top, ...others];
}

/**
 * Returns true if the language is right-to-left (Arabic only).
 */
export function isRTL(lang: string): boolean {
  return lang === 'ar';
}
