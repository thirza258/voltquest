import { describe, expect, it } from 'vitest'
import { LOCALES, LOCALE_PREFIX, alternateLinks, localizePath, localizeTitle, splitLocale } from './localeRoutes.js'

describe('language-specific URLs', () => {
  it('keeps English unprefixed and gives every other locale its own prefix', () => {
    expect(LOCALES).toEqual(['en', 'id', 'es', 'ja', 'ru', 'zh-CN'])
    expect(localizePath('/courses', 'en')).toBe('/courses')
    expect(localizePath('/courses', 'ja')).toBe('/ja/courses')
    expect(localizePath('/', 'zh-CN')).toBe('/zh-cn')
    expect(localizePath('/tutorials/uno-blink?board=uno#step-2', 'es')).toBe('/es/tutorials/uno-blink?board=uno#step-2')
    expect(localizePath('/?q=1', 'id')).toBe('/id?q=1')
  })

  it('reads the locale back from any localized path', () => {
    for (const locale of LOCALES) {
      for (const path of ['/', '/courses', '/paths/network-engineer']) {
        expect(splitLocale(localizePath(path, locale))).toEqual({ locale, path })
      }
    }
    expect(splitLocale('/ja/')).toEqual({ locale: 'ja', path: '/' })
    // Only whole prefixes count: /idle and /esp32 are English pages.
    expect(splitLocale('/idle')).toEqual({ locale: 'en', path: '/idle' })
    expect(splitLocale('/esp32/x')).toEqual({ locale: 'en', path: '/esp32/x' })
    expect(Object.values(LOCALE_PREFIX).filter(Boolean)).toEqual(['/id', '/es', '/ja', '/ru', '/zh-cn'])
  })

  it('lists every language and x-default as alternates', () => {
    expect(alternateLinks('/courses', 'https://example.test')).toEqual([
      { hreflang: 'en', href: 'https://example.test/courses' },
      { hreflang: 'id', href: 'https://example.test/id/courses' },
      { hreflang: 'es', href: 'https://example.test/es/courses' },
      { hreflang: 'ja', href: 'https://example.test/ja/courses' },
      { hreflang: 'ru', href: 'https://example.test/ru/courses' },
      { hreflang: 'zh-CN', href: 'https://example.test/zh-cn/courses' },
      { hreflang: 'x-default', href: 'https://example.test/courses' },
    ])
  })

  it('translates titles segment by segment and keeps the brand', () => {
    const dictionary = { 'Learning Paths': 'Rutas de aprendizaje', 'Level {id}': 'Nivel {id}' }
    const translate = (text, values = {}) => (dictionary[text] ?? text).replace(/\{(\w+)\}/g, (m, k) => values[k] ?? m)
    expect(localizeTitle('Learning Paths — VoltQuest', translate)).toBe('Rutas de aprendizaje — VoltQuest')
    expect(localizeTitle('Level w1-l1 — VoltQuest', translate)).toBe('Nivel w1-l1 — VoltQuest')
    expect(localizeTitle('Untranslated — VoltQuest', translate)).toBe('Untranslated — VoltQuest')
  })
})
