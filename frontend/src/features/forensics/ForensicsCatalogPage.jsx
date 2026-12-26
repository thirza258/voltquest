import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useI18n } from '../../i18n/index.jsx'
import { AppHeader } from '../workspace/AppHeader.jsx'
import CourseRewards from '../courses/CourseRewards.jsx'
import { filterCourses, passed } from './academy.js'
import { COURSES, DOMAINS, HUB, LEVELS, MODE_LABELS, SYSTEM_LABELS, TOOLS } from './content.js'
import { CourseCard, LEVEL_SHORT, LanguageNotice, Meter, TextLink, fieldClass, linkClass, panelClass } from './components.jsx'
import { useAcademy } from './useAcademy.js'

const CODES = Object.fromEntries(COURSES.map(course => [course.id, course.code]))
const options = labels => Object.entries(labels)
/** The eight filters of PRD §14, each a URL parameter, so a filtered list can be linked and survives a reload. */
const FILTERS = [
  ['level', 'Difficulty', 'All levels', LEVELS.map(level => [level.id, LEVEL_SHORT[level.id]])],
  ['domain', 'Specialization', 'All domains', DOMAINS.map(domain => [domain.id, domain.title])],
  ['os', 'Operating system', 'All systems', options(SYSTEM_LABELS).filter(([id]) => id !== 'any')],
  ['tool', 'Forensic tool', 'All tools', TOOLS.map(tool => [tool.id, tool.title])],
  ['mode', 'Theory or practice', 'Theory and practice', options(MODE_LABELS)],
  ['time', 'Estimated duration', 'Any duration', [['short', 'Up to 80 minutes'], ['medium', '81 to 95 minutes'], ['long', 'More than 95 minutes']]],
  ['needs', 'Prerequisites', 'Any prerequisites', [['none', 'No prerequisites'], ['ready', 'Prerequisites passed']]],
  ['status', 'Completion', 'Any status', [['new', 'Not started'], ['started', 'In progress'], ['passed', 'Exam passed']]],
]

/** /courses?track=digital-forensics: find a course by what you need (PRD §14 "Course discovery"). */
export default function ForensicsCatalogPage() {
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const { progress } = useAcademy()
  const filters = Object.fromEntries(['q', ...FILTERS.map(([key]) => key)].map(key => [key, params.get(key) ?? '']))
  const active = Object.values(filters).some(Boolean)
  const searchable = useMemo(() => new Map(COURSES.map(course => [course.id, [course.code, course.title, t(course.title), course.summary, t(course.summary), ...course.lessons.map(lesson => lesson.title)].join(' ')])), [t])
  const matches = filterCourses(COURSES, progress, filters, course => searchable.get(course.id))
  function set(key, value) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value); else next.delete(key)
    setParams(next, { replace: true })
  }
  const clear = () => setParams({ track: 'digital-forensics' }, { replace: true })
  return <div className="min-h-screen bg-surface-page"><AppHeader /><main className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
    <CourseRewards />
    <LanguageNotice />
    <p className="flex flex-wrap gap-x-5 gap-y-2 text-sm"><TextLink to="/courses">{t('All courses')}</TextLink><TextLink to={HUB}>{t('Digital forensics academy')}</TextLink><TextLink to="/forensics-lab">{t('Forensic workbench')}</TextLink></p>
    <header className="my-7 max-w-3xl"><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{t('Digital forensics courses')}</h1><p className="mt-4 leading-7 text-ink-secondary">{t('Combine the filters to find the course that fits your question, your system and your time.')}</p></header>
    <section aria-label={t('Filters')} className={`${panelClass} mb-6`}>
      <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-4 lg:grid-cols-3">
        <label className="col-span-2 text-sm text-ink-secondary lg:col-span-1">{t('Search courses')}<input type="search" value={filters.q} onChange={event => set('q', event.target.value)} className={fieldClass} /></label>
        {FILTERS.map(([key, label, every, values]) => <label key={key} className="min-w-0 text-sm text-ink-secondary">{t(label)}<select value={filters[key]} onChange={event => set(key, event.target.value)} className={fieldClass}><option value="">{t(every)}</option>{values.map(([id, text]) => <option key={id} value={id}>{t(text)}</option>)}</select></label>)}
      </div>
      <div className="mt-5 grid gap-4 border-t border-line pt-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] sm:items-end"><p role="status" className="text-sm text-slate-600">{t('{count} courses found', { count: matches.length })}{active && <button type="button" onClick={clear} className={`${linkClass} ml-4`}>{t('Clear filters')}</button>}</p><Meter value={COURSES.filter(course => passed(course, progress[course.id])).length} total={COURSES.length} label="Exams passed" /></div>
    </section>
    {LEVELS.map(level => { const list = matches.filter(course => course.level === level.id); return list.length > 0 && <section key={level.id} aria-labelledby={`catalog-${level.id}`} className="mb-10">
      <h2 id={`catalog-${level.id}`} className="mb-4 text-xl font-semibold">{t(LEVEL_SHORT[level.id])}: {t(level.title)}</h2>
      <div className="grid gap-4 md:grid-cols-2">{list.map(course => <CourseCard key={course.id} course={course} progress={progress[course.id]} codes={CODES} />)}</div>
    </section> })}
    {!matches.length && <div className={panelClass}><p>{t('No course matches all filters. Remove one of them.')}</p></div>}
  </main></div>
}
