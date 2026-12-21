import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../../i18n/index.jsx'
import { CRYPTO_COURSES, CRYPTO_LEVELS, benchHref, courseHref, levelHref } from './content.js'
import { challengeComplete, readChallenges } from './challenges.js'
import { CourseCard, LevelChip, Meter, StatusText, linkClass, panelClass, primaryButton, secondaryButton } from './components.jsx'
import { useAcademyProgress } from './CryptoHub.jsx'
import { breadcrumbData, useStructuredData } from './structuredData.js'
import { TOOL_BY_COURSE } from './lab/registry.js'

/** /cryptography/<level> — one difficulty level's curriculum and completion criteria. */
export default function CryptoLevel({ level }) {
  const { t, locale } = useI18n()
  const heading = useRef(null)
  const { progress, statuses } = useAcademyProgress()
  const index = CRYPTO_LEVELS.indexOf(level)
  const status = statuses[index]
  const previous = CRYPTO_LEVELS[index - 1], following = CRYPTO_LEVELS[index + 1]
  const courses = CRYPTO_COURSES.filter(course => course.level === level.id)
  const challenges = readChallenges()
  const challengesDone = courses.filter(course => challengeComplete(course, challenges[course.id])).length
  const lessonsRead = courses.reduce((sum, course) => sum + progress[course.id].read.length, 0)
  const lessonTotal = courses.reduce((sum, course) => sum + course.lessons.length, 0)
  const next = courses.find(course => (progress[course.id].bestPercent ?? -1) < course.exam.passPercent) ?? courses[0]
  useStructuredData(breadcrumbData([{ name: 'Cryptography Engineering Academy', path: '/cryptography' }, { name: level.title, path: levelHref(level.id) }], locale))
  useEffect(() => { heading.current?.focus() }, [level.id])

  return <>
    <nav aria-label={t('Breadcrumb')} className="text-sm"><ol className="flex flex-wrap items-center gap-x-2">
      <li><Link to="/cryptography" className={linkClass}>{t('Cryptography Engineering Academy')}</Link></li><li aria-hidden="true">/</li>
      <li aria-current="page" className="text-slate-600">{t(level.title)}</li>
    </ol></nav>
    <header className="my-7 max-w-4xl">
      <div className="flex flex-wrap items-center gap-3"><LevelChip level={level.id} title={level.title} /><StatusText status={status.status} /></div>
      <h1 ref={heading} tabIndex={-1} className="mt-3 text-3xl font-semibold tracking-tight outline-none sm:text-4xl">{t('{level}: {theme}', { level: t(level.title), theme: t(level.theme) })}</h1>
      <p className="mt-4 leading-7 text-ink-secondary">{t(level.summary)}</p>
      <p className="mt-3 leading-7 text-ink-secondary"><strong>{t('Objective')}: </strong>{t(level.objective)}</p>
      <div className="mt-5 flex flex-wrap gap-3">
        <Link className={primaryButton} to={courseHref(next.id)}>{t('Continue: {title}', { title: t(next.title) })}</Link>
        <Link className={secondaryButton} to={benchHref(courses[0].id)}>{t('Open the laboratory')}</Link>
      </div>
      {status.status === 'locked' && <p className="mt-4 rounded-md border border-sky-200 bg-sky-50 p-3 text-sm leading-6 text-sky-900">{t('This level unlocks when every exam of the {level} level is passed. Locking is a recommendation: you can read every course and take every exam now.', { level: t(previous.title) })}</p>}
    </header>
    <div className="mb-6 grid gap-4 lg:grid-cols-2">
      <section className={panelClass} aria-labelledby="level-progress-title">
        <h2 id="level-progress-title" className="text-xl font-semibold">{t('Level progress')}</h2>
        <div className="mt-4 space-y-4"><Meter value={status.passedCount} total={status.total} label="Course exams passed" /><Meter value={challengesDone} total={courses.length} label="Applied challenges completed" /><Meter value={lessonsRead} total={lessonTotal} label="Theory sections read" /></div>
      </section>
      <section className={panelClass} aria-labelledby="level-criteria-title">
        <h2 id="level-criteria-title" className="text-xl font-semibold">{t('Completion criteria')}</h2>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-6 text-ink-secondary">{level.completion.map(item => <li key={item}>{t(item)}</li>)}</ul>
        <p className="mt-3 text-xs leading-5 text-slate-600">{t('The level counts as complete when all its exams are passed. Challenges are self-assessed and stay in this browser.')}</p>
      </section>
    </div>
    <section aria-labelledby="level-courses-title">
      <h2 id="level-courses-title" className="mb-4 text-xl font-semibold">{t('Courses in this level')}</h2>
      <ol className="grid gap-4 md:grid-cols-2">{courses.map(course => <li key={course.id} className="flex"><div className="flex w-full flex-col">
        <CourseCard course={course} progress={progress[course.id]} levelTitle={level.title} />
        <p className="mt-2 px-1 text-xs text-slate-600">{t('Lab')}: <Link className={linkClass} to={benchHref(course.id)}>{t(TOOL_BY_COURSE[course.id]?.title ?? course.lab.title)}</Link></p>
      </div></li>)}</ol>
    </section>
    <nav className="mt-8 flex flex-wrap justify-between gap-4 border-t border-line pt-5 text-sm" aria-label={t('Level navigation')}>
      <Link className={linkClass} to={previous ? levelHref(previous.id) : '/cryptography'}>{previous ? `← ${t(previous.title)}` : t('Back to the academy')}</Link>
      <Link className={linkClass} to={following ? levelHref(following.id) : '/cryptography'}>{following ? `${t(following.title)} →` : t('Back to the academy')}</Link>
    </nav>
  </>
}
