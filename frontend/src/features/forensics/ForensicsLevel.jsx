import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../../i18n/index.jsx'
import { levelProgress, passed } from './academy.js'
import { COURSES, HUB, LEVELS, courseHref, levelHref } from './content.js'
import { CaseTag, CourseCard, Crumbs, LEVEL_SHORT, LevelChip, Meter, TextLink, cardClass, linkClass, panelClass, primaryButton } from './components.jsx'
import { CASE_INDEX, labHref } from './lab/packs.js'
import { resultKey } from './lab/results.js'
import { breadcrumbData, useStructuredData } from '../cryptography/structuredData.js'
import { useAcademy } from './useAcademy.js'

const CODES = Object.fromEntries(COURSES.map(course => [course.id, course.code]))

/** /digital-forensics/<level>: one level's courses, evidence packs, investigations and completion criteria. */
export default function ForensicsLevel({ level }) {
  const { t, locale } = useI18n()
  const heading = useRef(null), academy = useAcademy(), { progress, results } = academy
  const index = LEVELS.indexOf(level), previous = LEVELS[index - 1], following = LEVELS[index + 1]
  const courses = COURSES.filter(course => course.level === level.id), state = levelProgress(level.id, academy)
  const missions = CASE_INDEX.filter(item => item.level === level.id && item.kind !== 'lab')
  const packs = CASE_INDEX.filter(item => item.kind === 'lab' && item.exercises.some(exercise => courses.some(course => course.id === exercise.id)))
  const next = courses.find(course => !passed(course, progress[course.id])) ?? courses[0]
  useStructuredData(breadcrumbData([{ name: 'Digital forensics academy', path: HUB }, { name: level.title, path: levelHref(level.id) }], locale))
  useEffect(() => { heading.current?.focus() }, [level.id])

  return <>
    <Crumbs items={[{ label: 'Digital forensics academy', to: HUB }, { label: LEVEL_SHORT[level.id] }]} />
    <header className="my-7 max-w-4xl">
      <LevelChip level={level.id} />
      <h1 ref={heading} tabIndex={-1} className="mt-3 text-3xl font-semibold tracking-tight outline-none sm:text-4xl">{t(level.title)}</h1>
      <p className="mt-4 leading-7 text-ink-secondary">{t(level.summary)}</p>
      <p className="mt-3 leading-7 text-ink-secondary"><strong className="text-ink">{t('What you can do afterwards')}: </strong>{t(level.outcome)}</p>
      {next && <p className="mt-5"><Link className={primaryButton} to={courseHref(next.id)}>{t('Continue: {title}', { title: t(next.title) })}</Link></p>}
    </header>
    <div className="mb-8 grid gap-4 lg:grid-cols-2">
      <section className={panelClass} aria-labelledby="level-progress-title"><h2 id="level-progress-title" className="text-xl font-semibold">{t('Level progress')}</h2><div className="mt-4 space-y-4"><Meter value={state.passed} total={state.courses} label="Exams passed" /><Meter value={state.solved} total={state.missions} label="Investigations passed" /><Meter value={state.read} total={state.lessons} label="Lessons read" /></div></section>
      <section className={panelClass} aria-labelledby="level-criteria-title"><h2 id="level-criteria-title" className="text-xl font-semibold">{t('Completion criteria')}</h2><ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-6 text-ink-secondary">{level.completion.map(text => <li key={text}>{t(text)}</li>)}</ul></section>
    </div>
    <section aria-labelledby="level-courses-title" className="mb-10"><h2 id="level-courses-title" className="mb-4 text-xl font-semibold">{t('Courses in this level')}</h2>
      <ol className="grid gap-4 md:grid-cols-2">{courses.map(course => <li key={course.id} className="flex [&>a]:w-full"><CourseCard course={course} progress={progress[course.id]} codes={CODES} /></li>)}</ol>
    </section>
    <section aria-labelledby="level-cases-title" className="mb-10"><h2 id="level-cases-title" className="mb-4 text-xl font-semibold">{t('Investigations')}</h2>
      <div className="grid gap-4 md:grid-cols-2">{missions.map(item => <Link key={item.id} to={labHref(item.id)} className={cardClass}>
        <div className="flex flex-wrap items-center gap-2"><CaseTag>{item.code}</CaseTag>{item.kind === 'capstone' && <span className="text-xs font-semibold text-brand-700">{t('Level capstone')}</span>}<span className="ml-auto text-xs text-slate-600">{t('{minutes} min', { minutes: item.minutes })}</span></div>
        <h3 className="mt-2 font-semibold">{t(item.title)}</h3><p className="mt-1 flex-1 text-sm leading-6 text-ink-secondary">{t(item.summary)}</p>
        <p className={`mt-3 text-xs font-semibold ${results[item.id]?.passed ? 'text-emerald-700' : 'text-slate-600'}`}>{results[item.id]?.passed ? t('Passed · best score {score}', { score: results[item.id].best }) : results[item.id]?.best ? t('Best score {score} of 100', { score: results[item.id].best }) : t('Not started')}</p>
      </Link>)}</div>
    </section>
    {packs.length > 0 && <section aria-labelledby="level-labs-title" className={`${panelClass} mb-8`}><h2 id="level-labs-title" className="text-xl font-semibold">{t('Guided labs')}</h2>
      <ul className="mt-4 divide-y divide-line">{packs.map(item => <li key={item.id} className="py-3 first:pt-0 last:pb-0"><p className="flex flex-wrap items-center gap-2"><CaseTag>{item.code}</CaseTag><Link className={linkClass} to={labHref(item.id)}>{t(item.title)}</Link></p><ul className="mt-2 space-y-1 text-sm">{item.exercises.filter(exercise => courses.some(course => course.id === exercise.id)).map(exercise => <li key={exercise.id} className="flex flex-wrap gap-x-3"><TextLink to={labHref(item.id, exercise.id)}>{t(exercise.title)}</TextLink>{results[resultKey(item.id, exercise.id)]?.completed && <span className="font-semibold text-emerald-700">{t('Complete')}</span>}</li>)}</ul></li>)}</ul>
    </section>}
    <nav className="mt-8 flex flex-wrap justify-between gap-4 border-t border-line pt-5 text-sm" aria-label={t('Level navigation')}>
      <TextLink to={previous ? levelHref(previous.id) : HUB}>{previous ? `← ${t(previous.title)}` : t('Back to the academy')}</TextLink>
      <TextLink to={following ? levelHref(following.id) : HUB}>{following ? `${t(following.title)} →` : t('Back to the academy')}</TextLink>
    </nav>
  </>
}
