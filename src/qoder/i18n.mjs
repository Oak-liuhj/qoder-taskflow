import locales from './locales.generated.mjs';

const RTL = new Set(['ar', 'he', 'fa', 'ur']);
const norm = value => (value || '').toLowerCase().replaceAll('_', '-');

function exact(want) {
  return Object.keys(locales).find(key => key.toLowerCase() === norm(want));
}

function base(want) {
  const wantBase = norm(want).split('-')[0];
  return Object.keys(locales).find(key => key.toLowerCase().split('-')[0] === wantBase);
}

function resolve() {
  const query = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('lang') : null;
  if (query) {
    const hit = exact(query) || base(query);
    if (hit) return hit;
  }
  const nav = typeof navigator !== 'undefined' ? navigator.language : null;
  return exact(nav) || base(nav) || exact('en') || Object.keys(locales)[0] || 'en';
}

export const currentLocale = resolve();
const table = locales[currentLocale] || {};
const fallback = locales[exact('en') || 'en'] || {};

export function t(key, vars) {
  let text = table[key] ?? fallback[key] ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) text = text.replaceAll('{' + name + '}', String(value));
  }
  return text;
}

if (typeof document !== 'undefined') {
  document.documentElement.lang = currentLocale;
  document.documentElement.dir = RTL.has(currentLocale.split('-')[0]) ? 'rtl' : 'ltr';
}
