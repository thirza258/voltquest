// @vitest-environment jsdom
// @vitest-environment-options { "url": "http://localhost:5173" }
import { afterEach, beforeEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LocaleProvider, LanguageSelect, useI18n, translate, hasLocale, isLocaleComplete, loadLocale, loadLocaleCore } from './index.jsx'
import { installMemoryStorage } from '../test-utils/localStorage.js'
import dictionary from './locales/id.json'
import { codeDamage } from './codeGuard.js'
import { LOCALES } from '../../localeRoutes.js'
import { TUTORIALS, LEVELS, WORLDS } from '../content/index.js'
import { listDefs } from '../engine/components/registry.js'

beforeEach(() => installMemoryStorage())
afterEach(cleanup)
function Probe() {
  const { t } = useI18n()
  return <><LanguageSelect /><h1>{t('Your circuit')}</h1><textarea aria-label="Sketch" defaultValue="digitalWrite(9, HIGH);" /></>
}
it('defaults to English, persists Indonesian and keeps editor contents through changes', () => {
  const view = render(<LocaleProvider><Probe /></LocaleProvider>)
  expect(screen.getByRole('heading').textContent).toBe('Your circuit')
  fireEvent.change(screen.getByLabelText('Sketch'), { target: { value: '// unsaved code' } })
  fireEvent.change(screen.getByLabelText('Language / Bahasa'), { target: { value: 'id' } })
  expect(document.documentElement.lang).toBe('id')
  expect(screen.getByRole('heading').textContent).toBe('Rangkaian Anda')
  expect(screen.getByLabelText('Sketch').value).toBe('// unsaved code')
  view.unmount()
  render(<LocaleProvider><Probe /></LocaleProvider>)
  expect(screen.getByLabelText('Language / Bahasa').value).toBe('id')
})
it('preserves whitespace and interpolated identifiers with English fallback', () => {
  expect(translate('id', ' Run ')).toBe(' Jalankan ')
  expect(translate('id', 'Add {name}', { name: 'GPIO17' })).toBe('Tambah GPIO17')
  expect(translate('id', 'untranslated error')).toBe('untranslated error')
  expect(translate('id', 'constructor')).toBe('constructor')
})
it('covers every tutorial narrative and campaign objective without translating code', () => {
  const strings = []
  for (const tutorial of TUTORIALS) {
    strings.push(tutorial.title, tutorial.summary, tutorial.challenge)
    for (const item of [...tutorial.steps, ...tutorial.hardwareConcepts, ...tutorial.programConcepts]) strings.push(item.title, item.text)
    expect(translate('id', tutorial.code)).toBe(tutorial.code)
  }
  for (const level of Object.values(LEVELS)) strings.push(level.title, level.summary, level.learn.body, level.successText, ...level.objectives.flatMap(o => [o.text, o.hints.tier1]))
  for (const world of WORLDS) strings.push(world.title, world.intro)
  for (const def of listDefs()) strings.push(def.name, def.learn.summary, ...def.learn.tips, ...def.learn.pitfalls)
  expect([...new Set(strings)].filter(text => !dictionary[text])).toEqual([])
})

// Every non-English locale file: es, ja, ru and zh-CN are machine translations, so these checks are what
// keeps them usable. A new English string goes into all five files (English text is an allowed fallback).
const localeFiles = import.meta.glob('./locales/*.json', { eager: true, import: 'default' })
const placeholders = text => [...text.matchAll(/\{\w+\}/g)].map(match => match[0]).sort().join()
it('has one dictionary per locale, all with the same keys', () => {
  const files = Object.fromEntries(Object.entries(localeFiles).map(([file, data]) => [file.match(/([\w-]+)\.json$/)[1], data]))
  expect(Object.keys(files).sort()).toEqual(LOCALES.filter(code => code !== 'en').sort())
  const keys = Object.keys(files.id).sort()
  for (const [locale, data] of Object.entries(files)) expect(Object.keys(data).sort(), locale).toEqual(keys)
})
it('never translates code, placeholders or surrounding whitespace', () => {
  for (const [file, data] of Object.entries(localeFiles)) {
    const problems = []
    for (const [key, value] of Object.entries(data)) {
      if (typeof value !== 'string' || !value.trim()) problems.push(`${key}: empty`)
      else if (key !== key.trim()) problems.push(`${JSON.stringify(key)}: key has edge whitespace, translate() can never match it`)
      else if (value !== value.trim()) problems.push(`${key}: value has edge whitespace`)
      else if (placeholders(key) !== placeholders(value)) problems.push(`${key}: placeholders differ`)
      else for (const problem of codeDamage(key, value)) problems.push(`${key}: ${problem}`)
    }
    expect(problems, file).toEqual([])
  }
})
it('loads a language on first use and switches once it has arrived', async () => {
  expect(hasLocale('ru')).toBe(false)
  render(<LocaleProvider><Probe /></LocaleProvider>)
  fireEvent.change(screen.getByLabelText('Language / Bahasa'), { target: { value: 'ru' } })
  expect(screen.getByRole('heading').textContent).toBe('Your circuit') // still English while loading
  // Importing a full dictionary (25k entries) can take over a second on a busy machine.
  await screen.findByText(localeFiles['./locales/ru.json']['Your circuit'], {}, { timeout: 20000 })
  expect(hasLocale('ru')).toBe(true)
  expect(document.documentElement.lang).toBe('ru')
  await loadLocale('ru') // cached: resolves without another request
})
it('paints with the interface strings first and fills in the rest without a reload', async () => {
  const full = localeFiles['./locales/es.json']
  expect(hasLocale('es')).toBe(false)
  const core = await loadLocaleCore('es')
  expect(hasLocale('es')).toBe(true)
  expect(isLocaleComplete('es')).toBe(false)
  expect(Object.keys(core).length).toBeLessThan(Object.keys(full).length / 3)
  expect(core['Run example']).toBe(full['Run example']) // a string literal in the app's source
  const contentKey = Object.keys(full).find(key => !Object.hasOwn(core, key) && full[key] !== key)
  function Content() {
    const { t } = useI18n()
    return <><LanguageSelect /><p data-testid="ui">{t('Run example')}</p><p data-testid="content">{t(contentKey)}</p></>
  }
  render(<LocaleProvider><Content /></LocaleProvider>)
  fireEvent.change(screen.getByLabelText('Language / Bahasa'), { target: { value: 'es' } })
  expect(screen.getByTestId('ui').textContent).toBe(full['Run example']) // core is cached: at once
  await waitFor(() => expect(screen.getByTestId('content').textContent).toBe(full[contentKey]), { timeout: 20000 })
  expect(isLocaleComplete('es')).toBe(true)
})
