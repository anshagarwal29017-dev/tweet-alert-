// Translation engine used by every page. Text lives in locales.js.
import { STRINGS } from './locales.js';

export const LANGUAGES = {
  en: { name: 'English', locale: 'en-IN' }, es: { name: 'Español', locale: 'es-ES' },
  hi: { name: 'हिन्दी', locale: 'hi-IN' }, pt: { name: 'Português', locale: 'pt-BR' },
  zh: { name: '中文', locale: 'zh-CN' }, fr: { name: 'Français', locale: 'fr-FR' },
};
const ORDER = Object.keys(LANGUAGES);

// The account's saved language wins; the local copy covers logged-out pages.
let current = 'en';
try { if (localStorage.getItem('ta_lang') in LANGUAGES) current = localStorage.getItem('ta_lang'); } catch { /* ignore */ }

export const currentLanguage = () => current;
export const locale = () => LANGUAGES[current].locale;

export function setLanguage(code) {
  if (!(code in LANGUAGES)) return;
  current = code;
  try { localStorage.setItem('ta_lang', code); } catch { /* ignore */ }
}

export function t(key, params = {}) {
  const text = STRINGS[key]?.[ORDER.indexOf(current)] ?? key;
  return text.replace(/\{(\w+)\}/g, (all, name) => params?.[name] ?? all);
}

export function applyTranslations(root = document) {
  document.documentElement.lang = current;
  const each = (attr, fn) => root.querySelectorAll(`[${attr}]`).forEach((n) => fn(n, n.getAttribute(attr)));
  each('data-i18n', (n, k) => { n.textContent = n.tagName === 'TITLE' ? `${t(k)} · TweetAlert` : t(k); });
  each('data-i18n-ph', (n, k) => { n.placeholder = t(k); });
}
