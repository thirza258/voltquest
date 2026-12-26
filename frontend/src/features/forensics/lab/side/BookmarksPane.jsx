import { Trash2 } from 'lucide-react'
import { useI18n } from '../../../../i18n/index.jsx'
import { useLab } from '../store.js'
import { Empty, RefLink } from '../parts.jsx'

/** Artifacts the investigator marked, with their relevance and a reason. */
export default function BookmarksPane() {
  const { t } = useI18n()
  const bookmarks = useLab(state => state.work.bookmarks)
  const { toggleBookmark, updateBookmark } = useLab.getState()
  return <div className="wb-scroll px-3 pb-6">
    <p className="wb-note">{t('Mark an artifact as relevant only when it bears on a question. Everything else is context.')}</p>
    {!bookmarks.length ? <Empty>{t('Nothing marked yet. Use the bookmark button on a file or record.')}</Empty> : <ul className="mt-3 space-y-2">{bookmarks.map(item => <li key={item.ref} className="wb-card">
      <div className="flex items-start gap-2"><span className="min-w-0 flex-1"><RefLink value={item.ref} /><span className="fx-wrap mt-1 block text-xs">{item.label}</span></span><button type="button" className="wb-icon-button" aria-label={t('Remove bookmark')} title={t('Remove bookmark')} onClick={() => toggleBookmark(item.ref, item.label)}><Trash2 size={13} /></button></div>
      <label className="wb-field mt-2">{t('Relevance')}<select value={item.relevance} onChange={event => updateBookmark(item.ref, { relevance: event.target.value })}><option value="relevant">{t('Relevant to the case')}</option><option value="context">{t('Context only')}</option></select></label>
      <label className="wb-field mt-2">{t('Why it matters')}<input value={item.note} onChange={event => updateBookmark(item.ref, { note: event.target.value })} /></label>
    </li>)}</ul>}
  </div>
}
