import React from 'react'
import { createRoot } from 'react-dom/client'
import { unstable_HistoryRouter as HistoryRouter } from 'react-router-dom'
import App from './App.jsx'
import './index.css'
import { LocaleProvider, bindLocaleUrl, loadLocaleCore, savedLocale } from './i18n/index.jsx'
import { createLocaleHistory, startLocale } from './i18n/localeHistory.js'
import { DEFAULT_LOCALE } from '../localeRoutes.js'

// The language comes from the address (`/ja/...`); see i18n/localeHistory.js.
const start = startLocale(window.location.pathname, savedLocale())
const listeners = new Set()
const history = createLocaleHistory({ locale: DEFAULT_LOCALE, onUrlLocale: locale => listeners.forEach(listener => listener(locale)) })

function render(locale) {
  history.setLocale(locale)
  bindLocaleUrl({
    initial: locale,
    onChange: next => history.setLocale(next),
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener) },
  })
  createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <HistoryRouter history={history}>
        <LocaleProvider><App /></LocaleProvider>
      </HistoryRouter>
    </React.StrictMode>,
  )
}

// Render once the interface strings are here, so the page never flashes English first; the provider
// loads the rest of the dictionary right after. If they cannot load, the page opens in English at the
// English address.
loadLocaleCore(start.locale).then(() => render(start.locale), () => render(DEFAULT_LOCALE))
