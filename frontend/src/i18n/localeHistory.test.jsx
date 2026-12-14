// @vitest-environment jsdom
// @vitest-environment-options { "url": "http://localhost:5173/ja/courses" }
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Link, Route, Routes, unstable_HistoryRouter as HistoryRouter, useLocation } from 'react-router-dom'
import { LanguageSelect, LocaleProvider, bindLocaleUrl, loadLocale, useI18n } from './index.jsx'
import { createLocaleHistory, startLocale } from './localeHistory.js'
import { installMemoryStorage } from '../test-utils/localStorage.js'

function Page() {
  const { pathname } = useLocation()
  const { t } = useI18n()
  return <><LanguageSelect /><p data-testid="path">{pathname}</p><h1>{t('Your circuit')}</h1>
    <textarea aria-label="Sketch" defaultValue="" /><Link to="/paths">paths</Link></>
}

function mount(locale) {
  const listeners = new Set()
  const history = createLocaleHistory({ locale: 'en', onUrlLocale: next => listeners.forEach(fn => fn(next)) })
  history.setLocale(locale)
  bindLocaleUrl({ initial: locale, onChange: next => history.setLocale(next), subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn) } })
  render(<HistoryRouter history={history}><LocaleProvider><Routes><Route path="*" element={<Page />} /></Routes></LocaleProvider></HistoryRouter>)
  return history
}

beforeAll(async () => { await loadLocale('ja') })
beforeEach(() => installMemoryStorage())
afterEach(() => { cleanup(); bindLocaleUrl(null); window.history.replaceState(null, '', '/ja/courses') })

describe('start-up locale', () => {
  it('lets the address win and moves unprefixed addresses to a stored choice', () => {
    expect(startLocale('/ja/courses', 'id')).toEqual({ locale: 'ja', redirect: false })
    expect(startLocale('/courses', 'id')).toEqual({ locale: 'id', redirect: true })
    expect(startLocale('/courses', 'en')).toEqual({ locale: 'en', redirect: false })
  })
})

describe('locale-prefixed history', () => {
  it('hides the prefix from the app and keeps it on every link', () => {
    mount('ja')
    expect(screen.getByTestId('path').textContent).toBe('/courses')
    expect(screen.getByRole('heading').textContent).not.toBe('Your circuit')
    expect(screen.getByRole('link', { name: 'paths' }).getAttribute('href')).toBe('/ja/paths')
    fireEvent.click(screen.getByRole('link', { name: 'paths' }))
    expect(window.location.pathname).toBe('/ja/paths')
    expect(screen.getByTestId('path').textContent).toBe('/paths')
  })

  it('switches language in place: new address, same page, nothing typed is lost', () => {
    mount('ja')
    fireEvent.change(screen.getByLabelText('Sketch'), { target: { value: '// unsaved code' } })
    fireEvent.change(screen.getByLabelText('Language / Bahasa'), { target: { value: 'id' } })
    expect(window.location.pathname).toBe('/id/courses')
    expect(screen.getByRole('heading').textContent).toBe('Rangkaian Anda')
    expect(screen.getByLabelText('Sketch').value).toBe('// unsaved code')
    expect(document.documentElement.lang).toBe('id')
    fireEvent.change(screen.getByLabelText('Language / Bahasa'), { target: { value: 'en' } })
    expect(window.location.pathname).toBe('/courses')
    expect(screen.getByRole('heading').textContent).toBe('Your circuit')
  })

  it('follows the language of the entry it goes back to', async () => {
    mount('ja')
    fireEvent.click(screen.getByRole('link', { name: 'paths' }))
    fireEvent.change(screen.getByLabelText('Language / Bahasa'), { target: { value: 'id' } })
    expect(window.location.pathname).toBe('/id/paths')
    // Back to the Japanese /courses entry.
    act(() => { window.history.back() })
    await waitFor(() => expect(window.location.pathname).toBe('/ja/courses'))
    await waitFor(() => expect(screen.getByLabelText('Language / Bahasa').value).toBe('ja'))
    expect(screen.getByTestId('path').textContent).toBe('/courses')
  })
})
