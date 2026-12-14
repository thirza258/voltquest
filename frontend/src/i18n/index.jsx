import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { readJson, writeJson } from '../lib/storage.js'
import { DEFAULT_LOCALE, LOCALES, LOCALE_NAMES, isLocale } from '../../localeRoutes.js'

export { LOCALES, LOCALE_NAMES }

/**
 * English is the source language: messages are English text and need no dictionary. Every other
 * locale has one file in `locales/` with the same keys. Each file is about 1.2–1.6 MB gzipped, so
 * they are separate chunks loaded on demand (`loadLocale`) and cached; nothing is in the initial bundle.
 */
const loaders = import.meta.glob('./locales/*.json', { import: 'default' })
const dictionaries = { [DEFAULT_LOCALE]: {} }

export function hasLocale(locale) {
  return Object.hasOwn(dictionaries, locale)
}

/** Loads (once) and returns the dictionary for `locale`. */
export async function loadLocale(locale) {
  if (!isLocale(locale)) throw new Error(`Unknown locale: ${locale}`)
  if (!hasLocale(locale)) dictionaries[locale] = await loaders[`./locales/${locale}.json`]()
  return dictionaries[locale]
}

export function translate(locale, message, values = {}) {
  if (typeof message !== 'string') return message
  const key = message.trim()
  const dictionary = dictionaries[locale]
  const translated = locale !== DEFAULT_LOCALE && dictionary && Object.hasOwn(dictionary, key) ? dictionary[key] : undefined
  const text = translated == null ? message : message.slice(0, message.length - message.trimStart().length) + translated + message.slice(message.trimEnd().length)
  return text.replace(/\{(\w+)\}/g, (match, key) => Object.hasOwn(values, key) ? String(values[key]) : match)
}

/** The stored choice, or English. */
export function savedLocale() {
  const saved = readJson('vq.locale')
  return isLocale(saved) ? saved : DEFAULT_LOCALE
}

/**
 * Language-specific URLs (`src/main.jsx` binds them through `localeHistory.js`). Without a binding —
 * in tests and anywhere a plain router is used — the locale lives only in state and storage.
 * Binding: `{ initial, onChange(locale), subscribe(listener) → unsubscribe }`.
 */
let urlBinding = null
export function bindLocaleUrl(binding) {
  urlBinding = binding
}

const english = (message, values) => translate(DEFAULT_LOCALE, message, values)
const LocaleContext = createContext({ locale: DEFAULT_LOCALE, t: english, setLocale: () => {} })

export function LocaleProvider({ children }) {
  const [locale, updateLocale] = useState(() => {
    const initial = urlBinding?.initial ?? savedLocale()
    return hasLocale(initial) ? initial : DEFAULT_LOCALE
  })
  const latest = useRef(0)

  // Applies at once when the dictionary is cached; otherwise the current language stays until it loads.
  const setLocale = useCallback(value => {
    if (!isLocale(value)) return
    const request = ++latest.current
    const apply = () => {
      if (request !== latest.current) return
      writeJson('vq.locale', value)
      updateLocale(value)
    }
    if (hasLocale(value)) apply()
    else loadLocale(value).then(apply, () => {})
  }, [])

  useEffect(() => urlBinding?.subscribe(setLocale), [setLocale])
  useEffect(() => {
    document.documentElement.lang = locale
    urlBinding?.onChange(locale)
  }, [locale])
  const t = useCallback((message, values) => translate(locale, message, values), [locale])
  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t])
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
}

export function useI18n() { return useContext(LocaleContext) }

export function LanguageSelect() {
  const { locale, setLocale } = useI18n()
  return <select aria-label="Language / Bahasa" value={locale} onChange={event => setLocale(event.target.value)} className="h-8 max-w-24 rounded-md border border-line-strong bg-white px-1 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-brand-500">
    {LOCALES.map(code => <option key={code} value={code} lang={code}>{LOCALE_NAMES[code]}</option>)}
  </select>
}
