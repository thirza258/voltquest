// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { resolveClientCanonical, resolveClientTitle, updateHeadSeo, SITE_ORIGIN } from './SeoManager.jsx'

describe('SeoManager', () => {
  it('strips query parameters from canonical URLs', () => {
    expect(resolveClientCanonical('/tutorials/drone-esc-basics?board=esp32')).toBe(`${SITE_ORIGIN}/tutorials/drone-esc-basics`)
    expect(resolveClientCanonical('/tutorials/uno-blink?board=uno')).toBe(`${SITE_ORIGIN}/tutorials/uno-blink`)
    expect(resolveClientCanonical('/sandbox?bench=matlab&lesson=matlab-start')).toBe(`${SITE_ORIGIN}/sandbox`)
    expect(resolveClientCanonical('/courses?track=embedded')).toBe(`${SITE_ORIGIN}/courses`)
  })

  it('generates proper title for hub and section pages', () => {
    expect(resolveClientTitle('/qt')).toBe('Build desktop apps with Qt and C++ — VoltQuest')
    expect(resolveClientTitle('/qt/qt-async')).toContain('Qt')
    expect(resolveClientTitle('/tutorials/uno-blink')).toContain('VoltQuest')
  })

  it('updates the DOM link canonical and document title', () => {
    document.head.innerHTML = '<title>Default Title</title>'
    updateHeadSeo('/tutorials/uno-blink?board=uno')

    expect(document.title).toContain('VoltQuest')
    const canonical = document.querySelector('link[rel="canonical"]')
    expect(canonical).not.toBeNull()
    expect(canonical?.getAttribute('href')).toBe(`${SITE_ORIGIN}/tutorials/uno-blink`)

    // Change route to /qt/qt-async
    updateHeadSeo('/qt/qt-async')
    expect(canonical?.getAttribute('href')).toBe(`${SITE_ORIGIN}/qt/qt-async`)
    expect(document.title).toContain('Qt')
  })

  it('points a translated page at itself and lists every language once', () => {
    document.head.innerHTML = '<title>Default Title</title>'
    const t = (text, values = {}) => ({ 'Learning Paths': '学習パス', 'Level {id}': 'レベル {id}' }[text] ?? text)
      .replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match)
    updateHeadSeo('/paths', 'ja', t)
    updateHeadSeo('/paths?x=1', 'ja', t) // a second update replaces the links instead of adding more

    expect(document.title).toBe('学習パス — VoltQuest')
    expect(document.querySelector('link[rel="canonical"]').getAttribute('href')).toBe(`${SITE_ORIGIN}/ja/paths`)
    expect(document.querySelector('meta[property="og:url"]').getAttribute('content')).toBe(`${SITE_ORIGIN}/ja/paths`)
    expect(document.querySelector('meta[property="og:locale"]').getAttribute('content')).toBe('ja_JP')
    const alternates = Object.fromEntries([...document.querySelectorAll('link[rel="alternate"][hreflang]')]
      .map(link => [link.getAttribute('hreflang'), link.getAttribute('href')]))
    expect(alternates).toEqual({
      en: `${SITE_ORIGIN}/paths`, id: `${SITE_ORIGIN}/id/paths`, es: `${SITE_ORIGIN}/es/paths`, ja: `${SITE_ORIGIN}/ja/paths`,
      ru: `${SITE_ORIGIN}/ru/paths`, 'zh-CN': `${SITE_ORIGIN}/zh-cn/paths`, 'x-default': `${SITE_ORIGIN}/paths`,
    })
    expect(document.querySelectorAll('link[rel="alternate"][hreflang]')).toHaveLength(7)

    updateHeadSeo('/play/w1-l1', 'ja', t)
    expect(document.title).toBe('レベル W1-L1 — VoltQuest')
  })
})
