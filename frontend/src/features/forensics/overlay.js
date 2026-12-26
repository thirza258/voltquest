import { createContext, useContext, useEffect, useState } from 'react'
import { useI18n } from '../../i18n/index.jsx'

/**
 * Course and case bodies are English with an Indonesian overlay per file (docs/DIGITAL_FORENSICS.md §10): a dictionary
 * from the English text to its translation. A changed English text has no entry and stays English, so an overlay can
 * never show a stale meaning. Other languages show the English body.
 */
const FILES = import.meta.glob('../../../../content/digital-forensics/id/*/*.json', { import: 'default' })
const cache = new Map()
const pathOf = (kind, id) => `../../../../content/digital-forensics/id/${kind}/${id}.json`
export const hasOverlay = (kind, id) => Boolean(FILES[pathOf(kind, id)])

/** `tc(text)` for one course, case or shared file; identity until (or unless) a translation is loaded. */
export function useOverlay(kind, id) {
  const { locale } = useI18n()
  const key = locale === 'id' && id && hasOverlay(kind, id) ? pathOf(kind, id) : null
  const [, setLoaded] = useState(null)
  useEffect(() => {
    if (!key || cache.has(key)) return undefined
    let live = true
    FILES[key]().then(value => { cache.set(key, value); if (live) setLoaded(key) }, () => {})
    return () => { live = false }
  }, [key])
  const dictionary = key ? cache.get(key) : null
  return text => dictionary?.[text] ?? text
}

/** Lets nested panels translate content without passing `tc` through every component. */
export const ContentText = createContext(text => text)
export const useContentText = () => useContext(ContentText)
