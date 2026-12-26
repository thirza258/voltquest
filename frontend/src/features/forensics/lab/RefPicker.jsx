import { useState } from 'react'
import { X } from 'lucide-react'
import { useI18n } from '../../../i18n/index.jsx'
import { formatRef, parseRef } from '../../../engine/forensics/refs.js'
import { useLab } from './store.js'

/** Chooses evidence references from bookmarks and the case timeline, or by typing one. */
export default function RefPicker({ refs, onChange, single = false }) {
  const { t } = useI18n()
  const { bookmarks, timeline } = useLab(state => state.work)
  const evidence = useLab(state => state.manifest.evidence)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  const options = [...new Map([...bookmarks.map(item => [item.ref, item.label]), ...timeline.map(item => [item.ref, item.text])]).entries()].filter(([ref]) => !refs.includes(ref))
  const add = ref => { const parsed = parseRef(ref); if (!parsed || !evidence.some(item => item.id === parsed.evidence) && !parsed.evidence.startsWith('DV-')) { setError(t('That is not a reference to an item in this case.')); return } setError(''); onChange([...refs.filter(item => item !== ref), formatRef(parsed)]); setTyped('') }
  return <div>
    <p className="wb-field">{single ? t('Evidence reference (optional)') : t('Evidence references')}</p>
    <div className="mt-1 flex flex-wrap gap-1.5">{refs.map(ref => <span key={ref} className="wb-chip is-accent"><span className="wb-mono">{ref}</span><button type="button" aria-label={t('Remove {ref}', { ref })} onClick={() => onChange(refs.filter(item => item !== ref))}><X size={11} /></button></span>)}</div>
    <div className="mt-1 flex flex-wrap items-end gap-2">
      <select className="wb-select" aria-label={t('Add from bookmarks and timeline')} value="" onChange={event => event.target.value && add(event.target.value)}><option value="">{options.length ? t('Add from bookmarks and timeline') : t('No bookmarks yet')}</option>{options.map(([ref, label]) => <option key={ref} value={ref}>{`${ref} · ${String(label).slice(0, 60)}`}</option>)}</select>
      <input className="wb-input wb-mono" aria-label={t('Type a reference')} placeholder="EV-001#L12" value={typed} onChange={event => setTyped(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (typed.trim()) add(typed.trim()) } }} />
      <button type="button" className="wb-button" disabled={!typed.trim()} onClick={() => add(typed.trim())}>{t('Add')}</button>
    </div>
    {error && <p role="alert" className="is-danger mt-1 text-xs">{error}</p>}
  </div>
}
