import { useState } from 'react'
import { Bookmark, BookmarkCheck, Check, Copy } from 'lucide-react'
import { useI18n } from '../../../i18n/index.jsx'
import { containerOf, sameRef } from '../../../engine/forensics/refs.js'
import { inZone } from '../../../engine/forensics/time.js'
import { useLab } from './store.js'
import { useDisplay } from './display.js'

export function Problem({ children }) { return children ? <p role="alert" className="wb-banner is-danger my-2">{children}</p> : null }
export function Warnings({ items = [] }) { return items.length ? <ul className="wb-banner my-2 list-disc pl-6">{items.map(item => <li key={item}>{item}</li>)}</ul> : null }
export function Loading() { const { t } = useI18n(); return <p role="status" className="wb-note p-3">{t('Working…')}</p> }
export function Empty({ children }) { return <p className="wb-note p-3">{children}</p> }

/** Opens the item a reference points to; a record reference opens its file and highlights the record. */
export function RefLink({ value, children }) {
  const { t } = useI18n()
  const openRef = useLab(state => state.openRef)
  if (!value) return null
  return <button type="button" className="fx-ref" title={t('Open {ref}', { ref: value })} onClick={() => openRef(containerOf(value), value)}>{children ?? value}</button>
}

/** A time in the display zone chosen in the status bar. `ms` null means the source zone is still unknown. */
export function Stamp({ ms }) {
  const { t } = useI18n()
  const offset = useDisplay(state => state.offsetMinutes)
  return ms === null || ms === undefined ? <span className="fx-unknown">{t('zone unknown')}</span> : <time dateTime={new Date(ms).toISOString()} className="wb-mono whitespace-nowrap">{inZone(ms, offset)}</time>
}

export function CopyValue({ value, label }) {
  const { t } = useI18n()
  const [done, setDone] = useState(false)
  async function copy() { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500) } catch { /* Clipboard access can be refused; the value stays selectable. */ } }
  return <button type="button" className="wb-icon-button" aria-label={t('Copy {name}', { name: label })} title={t('Copy {name}', { name: label })} onClick={copy}>{done ? <Check size={13} /> : <Copy size={13} />}</button>
}

export function BookmarkButton({ refValue, label, compact = false }) {
  const { t } = useI18n()
  const marked = useLab(state => Boolean(state.work?.bookmarks.some(item => sameRef(item.ref, refValue))))
  const toggle = useLab(state => state.toggleBookmark)
  const text = marked ? t('Remove bookmark') : t('Bookmark as relevant')
  return <button type="button" aria-pressed={marked} aria-label={`${text}: ${label}`} title={text} className={compact ? 'wb-icon-button' : 'wb-button'} onClick={() => toggle(refValue, label)}>{marked ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}{compact ? null : text}</button>
}

export const formatBytes = value => value === null || value === undefined ? '' : value < 1024 ? `${value} B` : value < 1048576 ? `${(value / 1024).toFixed(1)} KB` : `${(value / 1048576).toFixed(1)} MB`
export const hexOffset = value => `0x${value.toString(16).padStart(6, '0')}`

/** Previous/next paging for long lists. */
export function Pager({ offset, limit, total, onChange }) {
  const { t } = useI18n()
  if (total <= limit) return null
  return <div className="flex flex-wrap items-center gap-2 py-2">
    <button type="button" className="wb-button" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>{t('Previous')}</button>
    <span className="wb-note">{t('{from} to {to} of {total}', { from: offset + 1, to: Math.min(offset + limit, total), total })}</span>
    <button type="button" className="wb-button" disabled={offset + limit >= total} onClick={() => onChange(offset + limit)}>{t('Next')}</button>
  </div>
}
