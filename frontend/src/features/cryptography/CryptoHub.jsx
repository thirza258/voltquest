import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Award, FlaskConical } from 'lucide-react'
import { useI18n } from '../../i18n/index.jsx'
import { readCourseProgress, useCourseProgressUpdates } from '../courses/progress.js'
import { CRYPTO_BADGES, CRYPTO_COURSES, CRYPTO_LEVELS, CRYPTO_LIBRARY, LEVEL_BY_ID, benchHref, courseHref, levelHref } from './content.js'
import { earnedBadges, levelStatuses, nextCourse, totals } from './academy.js'
import { CourseCard, LevelChip, Meter, StatusText, fieldClass, linkClass, panelClass, primaryButton, secondaryButton } from './components.jsx'
import { STUDIOS, TOOLS } from './lab/registry.js'
import { CRYPTO_HUB_PAGE } from './seo.js'

export function useAcademyProgress() {
  useCourseProgressUpdates()
  const progress = Object.fromEntries(CRYPTO_COURSES.map(course => [course.id, readCourseProgress(course)]))
  const statuses = levelStatuses(CRYPTO_LEVELS, CRYPTO_COURSES, progress)
  return { progress, statuses, badges: earnedBadges(CRYPTO_BADGES, CRYPTO_COURSES, progress), next: nextCourse(CRYPTO_COURSES, statuses, progress) }
}

/** /cryptography — the academy landing page (PRD §12.1). */
export default function CryptoHub() {
  const { t } = useI18n()
  const [search, setSearch] = useSearchParams()
  const { progress, statuses, badges, next } = useAcademyProgress()
  const query = search.get('q') ?? '', level = search.get('level') ?? ''
  const count = totals(CRYPTO_COURSES)
  const passedCount = CRYPTO_COURSES.filter(course => progress[course.id].bestPercent >= course.exam.passPercent).length
  const readCount = CRYPTO_COURSES.reduce((sum, course) => sum + progress[course.id].read.length, 0)
  const matches = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase()
    return CRYPTO_COURSES.filter(course => (!level || course.level === level) && (!needle || [course.title, course.summary, ...course.lessons.map(lesson => lesson.title)].flatMap(text => [text, t(text)]).join(' ').toLocaleLowerCase().includes(needle)))
  }, [query, level, t])
  function filter(key, value) {
    const params = new URLSearchParams(search)
    value ? params.set(key, value) : params.delete(key)
    setSearch(params, { replace: true })
  }
  return <>
    <Link to="/courses" className={linkClass}>{t('All courses')}</Link>
    <header className="my-7 max-w-4xl">
      <p className="text-sm font-semibold text-brand-700">{t('Beginner → Intermediate → Advanced → Expert')}</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">{t('Cryptography Engineering Academy')}</h1>
      <p className="mt-4 text-base leading-7 text-ink-secondary">{t(CRYPTO_HUB_PAGE.description)}</p>
      <p className="mt-4 text-sm font-semibold text-brand-700">{t('{courses} courses · {lessons} theory sections · {labs} interactive labs · {questions} exam questions', { courses: count.courses, lessons: count.lessons, labs: count.labs, questions: count.examQuestions })}</p>
      <div className="mt-5 flex flex-wrap gap-3">
        {next && <Link className={primaryButton} to={courseHref(next.id)}>{passedCount ? t('Continue: {title}', { title: t(next.title) }) : t('Start with course 1')}</Link>}
        <Link className={secondaryButton} to={benchHref()}><FlaskConical size={16} className="mr-2" aria-hidden="true" />{t('Open the cryptography laboratory')}</Link>
      </div>
    </header>

    <section aria-labelledby="crypto-levels-title" className="mb-6">
      <h2 id="crypto-levels-title" className="mb-3 text-xl font-semibold">{t('Four levels')}</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{CRYPTO_LEVELS.map((item, index) => {
        const status = statuses[index]
        return <Link key={item.id} to={levelHref(item.id)} className={`${panelClass} flex flex-col hover:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500`}>
          <LevelChip level={item.id} title={item.title} />
          <h3 className="mt-3 text-lg font-semibold">{t(item.theme)}</h3>
          <p className="mt-2 flex-1 text-sm leading-6 text-ink-secondary">{t(item.summary)}</p>
          <div className="mt-4 space-y-2 border-t border-line pt-3"><StatusText status={status.status} /><Meter value={status.passedCount} total={status.total} label="Exams passed" /></div>
        </Link>
      })}</div>
      <p className="mt-3 text-sm leading-6 text-slate-600">{t('Beginner is open from the start; each later level unlocks when every exam of the level before it, capstone included, is passed. Locking is a recommendation: every course stays open to read, practise and test.')}</p>
    </section>

    <div className="mb-6 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <section className={panelClass} aria-labelledby="crypto-progress-title">
        <h2 id="crypto-progress-title" className="text-xl font-semibold">{t('Your progress')}</h2>
        <div className="mt-4 space-y-4"><Meter value={passedCount} total={count.exams} label="Course exams passed" /><Meter value={readCount} total={count.lessons} label="Theory sections read" /><Meter value={badges.filter(badge => badge.earned).length} total={badges.length} label="Badges earned" /></div>
        <p className="mt-4 text-sm leading-6 text-slate-600">{t('Progress is saved in this browser and, when online, to your VoltQuest account. Exams are graded again on the server. Passing an exam (80%) adds a course certificate to your account; certificates describe self-study and are not an accredited qualification.')}</p>
      </section>
      {next && <section className={panelClass} aria-labelledby="crypto-next-title">
        <h2 id="crypto-next-title" className="text-xl font-semibold">{t('Recommended next course')}</h2>
        <p className="mt-3"><LevelChip level={next.level} title={LEVEL_BY_ID[next.level].title} /></p>
        <h3 className="mt-3 text-lg font-semibold"><Link className={linkClass} to={courseHref(next.id)}>{t(next.title)}</Link></h3>
        <p className="mt-2 text-sm leading-6 text-ink-secondary">{t(next.summary)}</p>
      </section>}
    </div>

    <section className={`${panelClass} mb-6`} aria-labelledby="crypto-lab-title">
      <h2 id="crypto-lab-title" className="text-xl font-semibold">{t('Interactive cryptography laboratory')}</h2>
      <p className="mt-2 text-sm leading-6 text-ink-secondary">{t('Eight studios, one lab per course. Every lab runs in your browser: change parameters, step through the algorithm, compare runs and export results. Each lab is labelled as an educational toy, a simplified model or a standardized implementation.')}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{STUDIOS.map(studio => <div key={studio.id} className="rounded-md border border-line p-4">
        <p className="font-mono text-xs text-brand-700">{studio.letter}</p>
        <h3 className="mt-1 font-semibold">{t(studio.title)}</h3>
        <p className="mt-1 text-sm leading-6 text-ink-secondary">{t(studio.summary)}</p>
        <ul className="mt-2 space-y-1 text-sm">{TOOLS.filter(tool => tool.studio === studio.id).map(tool => <li key={tool.id}><Link className={linkClass} to={benchHref(null, tool.id)}>{t(tool.title)}</Link></li>)}</ul>
      </div>)}</div>
    </section>

    <section className="mb-6" aria-labelledby="crypto-roadmap-title">
      <h2 id="crypto-roadmap-title" className="text-xl font-semibold">{t('Curriculum roadmap')}</h2>
      <div className="my-4 grid gap-4 sm:grid-cols-2">
        <label className="text-sm"><span>{t('Search cryptography courses')}</span><input type="search" className={`${fieldClass} mt-1`} value={query} onChange={event => filter('q', event.target.value)} /></label>
        <label className="text-sm"><span>{t('Level')}</span><select className={`${fieldClass} mt-1`} value={level} onChange={event => filter('level', event.target.value)}><option value="">{t('All levels')}</option>{CRYPTO_LEVELS.map(item => <option key={item.id} value={item.id}>{t(item.title)}</option>)}</select></label>
      </div>
      <p role="status" className="mb-4 text-sm text-slate-600">{t('{count} courses found', { count: matches.length })} · {t('{count} of {total} exams passed', { count: passedCount, total: count.exams })}</p>
      {CRYPTO_LEVELS.filter(item => matches.some(course => course.level === item.id)).map(item => <div key={item.id} className="mb-6">
        <h3 className="mb-3 flex flex-wrap items-center gap-3 font-semibold"><Link className={linkClass} to={levelHref(item.id)}>{t(item.title)}: {t(item.theme)}</Link><StatusText status={statuses.find(status => status.id === item.id).status} /></h3>
        <div className="grid gap-4 md:grid-cols-2">{matches.filter(course => course.level === item.id).map(course => <CourseCard key={course.id} course={course} progress={progress[course.id]} levelTitle={item.title} />)}</div>
      </div>)}
      {!matches.length && <div className={panelClass}><p>{t('No courses match')}</p><button type="button" className={`${linkClass} mt-2 text-sm`} onClick={() => setSearch({})}>{t('Clear filters')}</button></div>}
    </section>

    <section className={`${panelClass} mb-6`} aria-labelledby="crypto-badges-title">
      <h2 id="crypto-badges-title" className="text-xl font-semibold">{t('Badges and achievements')}</h2>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{badges.map(badge => <li key={badge.id} className={`rounded-md border p-3 ${badge.earned ? 'border-emerald-300 bg-emerald-50' : 'border-line'}`}>
        <p className="flex items-center gap-2 font-semibold"><Award size={16} aria-hidden="true" className={badge.earned ? 'text-emerald-700' : 'text-slate-400'} />{t(badge.title)}</p>
        <p className="mt-1 text-sm text-ink-secondary">{t(badge.description)}</p>
        <p className="mt-2 text-xs text-slate-600">{badge.earned ? t('Earned') : t('{count} of {total} courses passed', { count: badge.done, total: badge.courses.length })}</p>
      </li>)}</ul>
      <p className="mt-3 text-sm text-slate-600">{t('Badges follow from passed exams. Learning XP, streaks and the platform badges work as on every other course.')}</p>
    </section>

    <section className={panelClass} aria-labelledby="crypto-library-title">
      <h2 id="crypto-library-title" className="text-xl font-semibold">{t('Research and reference library')}</h2>
      <ul className="mt-4 space-y-3 text-sm">{CRYPTO_LIBRARY.map(entry => <li key={entry.url}>
        <a href={entry.url} target="_blank" rel="noopener noreferrer" className={linkClass}>{entry.title}</a>
        <span className="text-slate-600"> — {t(entry.purpose)}. {t('Used in')}: </span>
        {entry.courses.map((id, index) => <span key={id}>{index ? ', ' : ''}<Link className={linkClass} to={courseHref(id)}>{t(CRYPTO_COURSES.find(course => course.id === id).title)}</Link></span>)}
      </li>)}</ul>
    </section>
    <p className="mt-6 text-sm leading-6 text-slate-600">{t('Completing browser exercises does not make anyone a professional cryptographer. The academy builds understanding and research literacy; production systems use maintained libraries, reviewed designs and expert audits.')}</p>
  </>
}
