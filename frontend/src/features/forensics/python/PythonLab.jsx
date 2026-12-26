import { Link } from 'react-router-dom'
import { CheckCircle2 } from 'lucide-react'
import { useI18n } from '../../../i18n/index.jsx'
import { EXERCISES, HUB, pythonHref } from '../content.js'
import { Crumbs, LevelChip, Notice, cardClass, linkClass, panelClass } from '../components.jsx'
import { FORENSICS_PAGES } from '../seo.js'
import { useExercises } from '../useAcademy.js'
import PythonExercise from './PythonExercise.jsx'
import { readPythonResults } from './results.js'

/** /digital-forensics/python and /digital-forensics/python/<exerciseId> (PRD phase 4). */
export default function PythonLab({ exerciseId = null }) {
  const { t } = useI18n(), { value, failed, retry } = useExercises(), results = readPythonResults()
  if (EXERCISES.some(item => item.id === exerciseId)) {
    if (value) return <PythonExercise key={exerciseId} exercise={value.exercises.find(item => item.id === exerciseId)} harness={value.harness} />
    return <div className={panelClass} role="status">{failed ? <><p className="text-sm">{t('This exercise could not be loaded. Check your connection.')}</p><button type="button" className={`${linkClass} mt-2 text-sm`} onClick={retry}>{t('Try again')}</button></> : <p className="text-sm text-slate-600">{t('Loading…')}</p>}</div>
  }
  return <>
    <Crumbs items={[{ label: 'Digital forensics academy', to: HUB }, { label: 'Forensic Python lab' }]} />
    <header className="my-7 max-w-3xl"><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{t('Forensic Python lab')}</h1><p className="mt-4 leading-7 text-ink-secondary">{t(FORENSICS_PAGES['/digital-forensics/python'].description)}</p></header>
    <div className="mb-6"><Notice>{t('Python runs in your browser. The first run downloads the interpreter from this site, about 5 MB compressed. Your code gets read-only copies of synthetic evidence, no network access and a time limit.')}</Notice></div>
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{EXERCISES.map(item => <li key={item.id} className="flex"><Link to={pythonHref(item.id)} className={`${cardClass} w-full`}>
      <span className="flex flex-wrap items-center justify-between gap-2"><LevelChip level={item.level} /><span className="text-xs text-slate-600">{t('{minutes} min', { minutes: item.minutes })}</span></span>
      <h2 className="mt-3 flex-1 text-lg font-semibold leading-snug">{t(item.title)}</h2>
      <p className="mt-3 text-sm">{results[item.id]?.hidden ? <span className="inline-flex items-center gap-1 font-semibold text-emerald-700"><CheckCircle2 size={14} aria-hidden="true" />{t('Passed with hidden checks')}</span> : results[item.id]?.passed ? <span className="font-semibold text-emerald-700">{t('Visible checks passed')}</span> : <span className="text-slate-600">{t('Not solved yet')}</span>}</p>
    </Link></li>)}</ul>
  </>
}
