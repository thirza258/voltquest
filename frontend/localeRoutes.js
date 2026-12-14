/**
 * Language-specific URLs, shared by the app (`src/i18n`, `src/ui/SeoManager.jsx`) and the build
 * (`vite-prerender.js`, `vite-sitemap.js`) so the two always agree.
 *
 * English keeps the original unprefixed URLs (`/courses`) and is the `x-default`. Every other locale
 * lives under its own prefix (`/ja/courses`), so a crawler can fetch, index and link each language
 * without a stored preference. The app itself only ever sees unprefixed paths: `src/i18n/localeHistory.js`
 * adds and removes the prefix at the browser history boundary.
 */

export const DEFAULT_LOCALE = 'en'
export const LOCALES = ['en', 'id', 'es', 'ja', 'ru', 'zh-CN']

/** Native names, shown in the language menu. */
export const LOCALE_NAMES = { en: 'English', id: 'Indonesia', es: 'Español', ja: '日本語', ru: 'Русский', 'zh-CN': '简体中文' }

export const LOCALE_PREFIX = { en: '', id: '/id', es: '/es', ja: '/ja', ru: '/ru', 'zh-CN': '/zh-cn' }

/** `og:locale` values (language_TERRITORY). */
export const OG_LOCALE = { en: 'en_US', id: 'id_ID', es: 'es_ES', ja: 'ja_JP', ru: 'ru_RU', 'zh-CN': 'zh_CN' }

export function isLocale(value) {
  return LOCALES.includes(value)
}

/** `/ja/courses` → `{ locale: 'ja', path: '/courses' }`; unprefixed paths are English. */
export function splitLocale(pathname = '/') {
  for (const locale of LOCALES) {
    const prefix = LOCALE_PREFIX[locale]
    if (!prefix) continue
    if (pathname === prefix || pathname === `${prefix}/`) return { locale, path: '/' }
    if (pathname.startsWith(`${prefix}/`)) return { locale, path: pathname.slice(prefix.length) }
  }
  return { locale: DEFAULT_LOCALE, path: pathname }
}

/** `/courses` in Japanese → `/ja/courses`; the home page is `/ja`. Query strings and hashes are kept. */
export function localizePath(path, locale) {
  const prefix = LOCALE_PREFIX[locale] ?? ''
  if (!prefix) return path
  const [pathname, rest = ''] = splitSuffix(path)
  return `${prefix}${pathname === '/' ? '' : pathname}${rest}`
}

function splitSuffix(path) {
  const index = path.search(/[?#]/)
  return index === -1 ? [path || '/', ''] : [path.slice(0, index) || '/', path.slice(index)]
}

/** `hreflang` alternates for one page: every locale plus `x-default` (English). */
export function alternateLinks(path, origin) {
  return [
    ...LOCALES.map(locale => ({ hreflang: locale, href: `${origin}${localizePath(path, locale)}` })),
    { hreflang: 'x-default', href: `${origin}${path}` },
  ]
}

/**
 * Translates a page title one ` — ` segment at a time ("Learning Paths — VoltQuest"), so titles built
 * from content keep working; "Level w1-l1" uses the `Level {id}` template. `translate(text, values)`
 * returns the text itself when it has no translation.
 */
export function localizeTitle(title, translate) {
  return title.split(' — ').map(segment => {
    if (segment === 'VoltQuest') return segment
    const level = /^Level (\S+)$/.exec(segment)
    if (level) return translate('Level {id}', { id: level[1] })
    return translate(segment)
  }).join(' — ')
}
