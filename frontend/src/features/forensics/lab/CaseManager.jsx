import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, FolderOpen, RotateCcw, Upload } from 'lucide-react'
import { useI18n } from '../../../i18n/index.jsx'
import { readJson, writeJson } from '../../../lib/storage.js'
import { downloadJson } from '../../../lib/download.js'
import { Button, Modal } from '../../../ui/index.js'
import { CASE_INDEX, packUrl } from './packs.js'
import { caseKey } from './store.js'
import { RESULTS_KEY, readResults, resultKey } from './results.js'
import { LEVEL_TITLES, LevelChip } from '../components.jsx'

const KIND = { mission: 'Investigation', capstone: 'Level capstone', lab: 'Guided lab' }
const statusOf = (item, results) => {
  const result = results[item.id], work = readJson(caseKey(item.id))
  if (item.exercises ? item.exercises.every(exercise => results[resultKey(item.id, exercise.id)]?.completed) : result?.passed) return 'passed'
  return work?.caseVersion === item.version && (work.activity?.length || Object.keys(work.answers ?? {}).length) ? 'started' : 'new'
}

/** Case manager: every investigation and guided lab, with saved work, downloads and a backup of all progress. */
export default function CaseManager({ onOpen }) {
  const { t } = useI18n()
  const [level, setLevel] = useState('')
  const [kind, setKind] = useState('')
  const [query, setQuery] = useState('')
  const [version, setVersion] = useState(0)
  const [asking, setAsking] = useState(null)
  const [message, setMessage] = useState('')
  const picker = useRef(null)
  const results = useMemo(() => { void version; return readResults() }, [version])
  useEffect(() => { const refresh = () => setVersion(value => value + 1); window.addEventListener('storage', refresh); return () => window.removeEventListener('storage', refresh) }, [])
  const list = CASE_INDEX.filter(item => (!level || item.level === level) && (!kind || (kind === 'lab') === (item.kind === 'lab')) && `${item.title} ${item.summary} ${item.code} ${item.tools.join(' ')}`.toLowerCase().includes(query.trim().toLowerCase()))
  function reset(id) { writeJson(caseKey(id), null); setAsking(null); setVersion(value => value + 1) }
  function backup() { downloadJson({ kind: 'voltquest-forensics-progress', version: 1, results: readResults(), cases: Object.fromEntries(CASE_INDEX.flatMap(item => { const work = readJson(caseKey(item.id)); return work ? [[item.id, work]] : [] })) }, 'voltquest-forensics-progress.json') }
  async function restore(event) {
    const file = event.target.files?.[0]; event.target.value = ''
    if (!file) return
    try {
      const data = JSON.parse(await file.text())
      if (data?.kind !== 'voltquest-forensics-progress' || typeof data.cases !== 'object') throw new Error()
      const known = new Set(CASE_INDEX.map(item => item.id))
      let count = 0
      for (const [id, work] of Object.entries(data.cases)) if (known.has(id) && work?.version === 1 && work.caseId === id) { writeJson(caseKey(id), work); count++ }
      writeJson(RESULTS_KEY, { ...(data.results ?? {}), ...readResults() }); setVersion(value => value + 1); setMessage(t('{count} cases restored.', { count }))
    } catch { setMessage(t('This file is not a forensics progress backup.')) }
  }
  return <div>
    <div className="flex flex-wrap items-end gap-3">
      <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-ink-secondary">{t('Search cases')}<input type="search" value={query} onChange={event => setQuery(event.target.value)} className="h-9 min-w-0 rounded-md border border-line-strong bg-white px-3 text-sm" /></label>
      <label className="flex flex-col gap-1 text-xs font-medium text-ink-secondary">{t('Difficulty')}<select value={level} onChange={event => setLevel(event.target.value)} className="h-9 rounded-md border border-line-strong bg-white px-2 text-sm"><option value="">{t('All levels')}</option>{Object.entries(LEVEL_TITLES).map(([id, title]) => <option key={id} value={id}>{t(title)}</option>)}</select></label>
      <label className="flex flex-col gap-1 text-xs font-medium text-ink-secondary">{t('Type')}<select value={kind} onChange={event => setKind(event.target.value)} className="h-9 rounded-md border border-line-strong bg-white px-2 text-sm"><option value="">{t('Investigations and labs')}</option><option value="case">{t('Investigations')}</option><option value="lab">{t('Guided labs')}</option></select></label>
      <Button variant="secondary" size="sm" onClick={backup}><Download size={14} aria-hidden="true" /> {t('Back up progress')}</Button>
      <Button variant="secondary" size="sm" onClick={() => picker.current?.click()}><Upload size={14} aria-hidden="true" /> {t('Restore progress')}</Button>
      <input ref={picker} type="file" accept="application/json,.json" className="hidden" aria-label={t('Restore progress')} onChange={restore} />
    </div>
    {message && <p role="status" className="mt-3 text-sm text-ink-secondary">{message}</p>}
    <p className="mt-4 text-sm text-slate-600" role="status">{t('{count} cases', { count: list.length })}</p>
    <ul className="mt-3 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{list.map(item => { const status = statusOf(item, results), result = results[item.id]; return <li key={item.id} className="flex min-w-0 flex-col rounded-lg border border-line bg-white p-4">
      <div className="flex flex-wrap items-center gap-2"><LevelChip level={item.level} /><span className="text-xs text-slate-600">{t(KIND[item.kind])} · {item.minutes} {t('min')}</span></div>
      <h2 className="mt-2 text-base font-semibold"><span className="font-mono text-xs text-slate-600">{item.code}</span> {t(item.title)}</h2>
      <p className="mt-1 flex-1 text-sm leading-6 text-ink-secondary">{t(item.summary)}</p>
      <p className={`mt-2 text-xs font-semibold ${status === 'passed' ? 'text-emerald-700' : 'text-slate-600'}`}>{status === 'passed' ? item.exercises ? t('All exercises complete') : t('Passed · best score {score}', { score: result.best }) : status === 'started' ? result ? t('In progress · best score {score}', { score: result.best }) : t('In progress') : t('Not started')}</p>
      {item.exercises && <ul className="mt-3 space-y-1 border-t border-line pt-3 text-sm">{item.exercises.map(exercise => <li key={exercise.id} className="flex items-start gap-2"><button type="button" className="min-w-0 text-left text-brand-700 underline underline-offset-2 focus:outline-none focus:ring-2 focus:ring-brand-500" onClick={() => onOpen(item.id, exercise.id)}>{t(exercise.title)}</button>{results[resultKey(item.id, exercise.id)]?.completed && <span className="shrink-0 text-xs font-semibold text-emerald-700">{t('Complete')}</span>}</li>)}</ul>}
      <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
        <Button size="sm" onClick={() => onOpen(item.id)}><FolderOpen size={14} aria-hidden="true" /> {status === 'new' ? t('Open case') : t('Continue')}</Button>
        <a href={packUrl(item.id)} download={`${item.id}.zip`} className="inline-flex items-center gap-1 rounded px-2 text-xs font-semibold text-brand-700 underline underline-offset-2 focus:outline-none focus:ring-2 focus:ring-brand-500">{t('Evidence pack ({size} KB)', { size: Math.max(1, Math.round(item.packBytes / 1024)) })}</a>
        {status !== 'new' && <button type="button" className="ml-auto inline-flex items-center gap-1 rounded px-2 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500" onClick={() => setAsking(item)}><RotateCcw size={12} aria-hidden="true" />{t('Start over')}</button>}
      </div>
    </li> })}</ul>
    <Modal open={Boolean(asking)} onClose={() => setAsking(null)} title={t('Start this case over?')} description={t('Your notes, timeline, answers and report for this case are deleted from this browser. Your best score stays.')} footer={<><Button variant="secondary" onClick={() => setAsking(null)}>{t('Cancel')}</Button><Button variant="danger" onClick={() => reset(asking.id)}>{t('Delete my work on this case')}</Button></>} />
  </div>
}
