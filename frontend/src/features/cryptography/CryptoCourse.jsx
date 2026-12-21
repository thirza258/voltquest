import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CheckCircle2, FlaskConical } from 'lucide-react'
import { useI18n } from '../../i18n/index.jsx'
import { readCourseProgress, saveCourseProgress, useCourseProgress } from '../courses/progress.js'
import Assessment from '../courses/Assessment.jsx'
import LessonConnections from '../courses/LessonConnections.jsx'
import { CRYPTO_COURSES, CRYPTO_LIBRARY, LEVEL_BY_ID, benchHref, courseHref, levelHref } from './content.js'
import { dependents, missingPrerequisites, passed } from './academy.js'
import { challengeComplete, checkAnswer, readChallenge, saveChallenge } from './challenges.js'
import { LevelChip, fieldClass, linkClass, panelClass } from './components.jsx'
import { useAcademyProgress } from './CryptoHub.jsx'
import { breadcrumbData, courseData, useStructuredData } from './structuredData.js'

const CryptoLab = lazy(() => import('./lab/CryptoLab.jsx'))
const CodePlayground = lazy(() => import('./playground/CodePlayground.jsx'))

const OUTLINE = [['objectives', 'Learning objectives'], ['formulas', 'Formula cards'], ['interactive-lab', 'Interactive lab'], ['challenge', 'Applied challenge'], ['implementation', 'Implementation exercise'], ['practice', 'Practice questions'], ['exam', 'Course exam'], ['references', 'References']]

function Loading({ label }) {
  const { t } = useI18n()
  return <p className={`${panelClass} text-sm text-slate-600`} role="status">{t(label)}</p>
}

function Lesson({ lesson, index, read, onToggle }) {
  const { t } = useI18n()
  return <section id={lesson.id} className={`${panelClass} scroll-mt-6`} aria-labelledby={`${lesson.id}-title`}>
    <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{t('Section {number}', { number: index + 1 })}</p>
    <h2 id={`${lesson.id}-title`} className="mt-2 text-xl font-semibold">{t(lesson.title)}</h2>
    {lesson.paragraphs.map(text => <p key={text.slice(0, 48)} className="mt-4 leading-7 text-ink-secondary">{t(text)}</p>)}
    <h3 className="mt-5 text-sm font-semibold">{t('Worked example')}</h3>
    <pre className="mt-2 max-w-full overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-line bg-slate-50 p-4 font-mono text-xs leading-6 text-slate-800" tabIndex={0}>{lesson.example}</pre>
    <div className="mt-5 rounded-md border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900"><strong>{t('Common mistake')}</strong><p className="mt-1">{t(lesson.pitfall)}</p></div>
    <details className="mt-5 border-t border-line pt-4"><summary className="cursor-pointer font-semibold text-brand-700">{t('Check this section')}</summary><div className="mt-4"><Assessment questions={[lesson.question]} /></div></details>
    <label className="mt-4 flex min-h-10 items-center gap-2 text-sm font-medium text-brand-700"><input type="checkbox" className="h-4 w-4 accent-teal-700" checked={read} onChange={onToggle} />{t('Mark section {number} as read', { number: index + 1 })}</label>
  </section>
}

function Challenge({ course }) {
  const { t } = useI18n()
  const [state, setState] = useState(() => readChallenge(course.id))
  const [answer, setAnswer] = useState('')
  const [feedback, setFeedback] = useState(null)
  const { challenge } = course
  function update(next) { setState(next); saveChallenge(course.id, next) }
  function toggle(index) {
    const checked = state.checked.includes(index) ? state.checked.filter(item => item !== index) : [...state.checked, index]
    update({ ...state, checked })
  }
  function submit(event) {
    event.preventDefault()
    const ok = checkAnswer(challenge.check, answer)
    setFeedback(ok)
    if (ok && !state.matched) update({ ...state, matched: true })
  }
  const complete = challengeComplete(course, state)
  return <section id="challenge" className={`${panelClass} scroll-mt-6`} aria-labelledby="challenge-title">
    <h2 id="challenge-title" className="text-xl font-semibold">{t('Applied challenge')}</h2>
    <p className="mt-3 leading-7 text-ink-secondary">{t(challenge.task)}</p>
    {challenge.check && <form className="mt-5 rounded-md border border-line p-4" onSubmit={submit}>
      <label className="block text-sm font-medium" htmlFor={`${course.id}-answer`}>{t('Your answer')}</label>
      <div className="mt-2 flex flex-wrap gap-2"><input id={`${course.id}-answer`} className={`${fieldClass} max-w-md font-mono`} value={answer} inputMode={challenge.check.type === 'number' ? 'numeric' : 'text'} autoComplete="off" spellCheck={false} onChange={event => { setAnswer(event.target.value); setFeedback(null) }} /><button type="submit" className="rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white focus:outline-none focus:ring-2 focus:ring-brand-500">{t('Check answer')}</button></div>
      <p className="mt-2 text-xs text-slate-600">{t(challenge.check.hint)}</p>
      <p role="status" className={`mt-2 text-sm font-semibold ${feedback ? 'text-emerald-700' : 'text-red-700'}`}>{feedback === null ? (state.matched ? t('You already found the answer.') : '') : feedback ? t('Correct. The answer matches.') : t('Not yet. Check your working and try again.')}</p>
    </form>}
    <fieldset className="mt-5"><legend className="font-semibold">{t(course.level === 'expert' ? 'Project rubric (self-assessed)' : 'Acceptance criteria (self-assessed)')}</legend>
      <ul className="mt-3 space-y-2">{challenge.acceptance.map((item, index) => <li key={item}><label className="flex items-start gap-2 text-sm leading-6 text-ink-secondary"><input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-teal-700" checked={state.checked.includes(index)} onChange={() => toggle(index)} />{t(item)}</label></li>)}</ul>
    </fieldset>
    <p className={`mt-4 text-sm font-semibold ${complete ? 'text-emerald-700' : 'text-slate-600'}`} role="status">{complete ? <><CheckCircle2 size={16} className="mr-1 inline" aria-hidden="true" />{t('Challenge complete')}</> : t('{count} of {total} criteria met', { count: state.checked.length, total: challenge.acceptance.length })}</p>
    <p className="mt-2 text-xs leading-5 text-slate-600">{t('Challenge progress is your own assessment and stays in this browser. The course exam is the graded record.')}</p>
  </section>
}

/** /cryptography/:courseId — one course (PRD §12.2). */
export default function CryptoCourse({ course }) {
  const { t, locale } = useI18n()
  const { hash } = useLocation()
  const heading = useRef(null)
  const [progress, setProgress] = useCourseProgress(course)
  const [storageFailed, setStorageFailed] = useState(false)
  const { progress: all, statuses } = useAcademyProgress()
  const level = LEVEL_BY_ID[course.level]
  const index = CRYPTO_COURSES.indexOf(course)
  const previous = CRYPTO_COURSES[index - 1], next = CRYPTO_COURSES[index + 1]
  const missing = missingPrerequisites(course, CRYPTO_COURSES, all)
  const later = dependents(course, CRYPTO_COURSES)
  const library = CRYPTO_LIBRARY.filter(entry => entry.courses.includes(course.id))
  const levelStatus = statuses.find(status => status.id === course.level)
  useStructuredData([courseData(course, locale), breadcrumbData([{ name: 'Cryptography Engineering Academy', path: '/cryptography' }, { name: level.title, path: levelHref(level.id) }, { name: course.title, path: courseHref(course.id) }], locale)])

  useEffect(() => {
    const target = hash ? document.getElementById(hash.slice(1)) : null
    if (target) target.scrollIntoView?.({ block: 'start' })
    else heading.current?.focus()
  }, [hash, course.id])
  function save(value) { setProgress(value); setStorageFailed(!saveCourseProgress(course, value)) }
  function toggleRead(id) { save({ ...progress, read: progress.read.includes(id) ? progress.read.filter(item => item !== id) : [...progress.read, id] }) }
  function examResult(result) {
    const stored = readCourseProgress(course)
    save({ ...progress, attempts: Math.max(progress.attempts, stored.attempts) + 1, bestPercent: Math.max(progress.bestPercent ?? 0, stored.bestPercent ?? 0, result.percent), lastPercent: result.percent })
  }
  const isPassed = passed(course, progress)

  return <>
    <nav aria-label={t('Breadcrumb')} className="text-sm"><ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <li><Link to="/cryptography" className={linkClass}>{t('Cryptography Engineering Academy')}</Link></li><li aria-hidden="true">/</li>
      <li><Link to={levelHref(level.id)} className={linkClass}>{t(level.title)}</Link></li><li aria-hidden="true">/</li>
      <li aria-current="page" className="text-slate-600">{t(course.title)}</li>
    </ol></nav>
    <header className="my-7 max-w-4xl">
      <div className="flex flex-wrap items-center gap-3"><LevelChip level={course.level} title={level.title} /><span className="text-sm text-slate-600">{t('Course {number} of {total}', { number: course.order, total: CRYPTO_COURSES.length })} · {course.minutes} {t('min')}</span></div>
      <h1 ref={heading} tabIndex={-1} className="mt-3 text-3xl font-semibold tracking-tight outline-none sm:text-4xl">{t(course.title)}</h1>
      <p className="mt-4 leading-7 text-ink-secondary">{t(course.summary)}</p>
      <div className="mt-4 flex flex-wrap gap-4 text-sm"><a href="#interactive-lab" className={linkClass}>{t('Jump to the interactive lab')}</a><Link to={benchHref(course.id)} className={linkClass}><FlaskConical size={14} className="mr-1 inline" aria-hidden="true" />{t('Open in the cryptography sandbox')}</Link></div>
      {levelStatus?.status === 'locked' && <p className="mt-4 rounded-md border border-sky-200 bg-sky-50 p-3 text-sm leading-6 text-sky-900">{t('The {level} level unlocks after every exam of the level before it is passed. You can still read this course and take its exam.', { level: t(level.title) })}</p>}
    </header>
    <div className="grid items-start gap-6 lg:grid-cols-[230px_minmax(0,1fr)]">
      <aside className={`${panelClass} lg:sticky lg:top-6`} aria-label={t('Course outline')}>
        <h2 className="font-semibold">{t('In this course')}</h2>
        <nav className="mt-4 flex flex-col gap-3 text-sm" aria-label={t('Course sections')}>
          {course.lessons.map((lesson, number) => <a key={lesson.id} href={`#${lesson.id}`} className={linkClass}>{number + 1}. {t(lesson.title)}{progress.read.includes(lesson.id) ? ' ✓' : ''}</a>)}
          {OUTLINE.map(([id, label]) => (id !== 'formulas' || course.formulas.length > 0) && <a key={id} href={`#${id}`} className={linkClass}>{t(label)}</a>)}
        </nav>
        <div className="mt-5 space-y-2 border-t border-line pt-4 text-sm text-slate-600">
          <p>{t('{count} of {total} sections read', { count: progress.read.length, total: course.lessons.length })}</p>
          <p>{t('Exam attempts: {count}', { count: progress.attempts })}</p>
          <p>{t('Best exam score')}: {progress.bestPercent === null ? '—' : `${progress.bestPercent}%`}</p>
          {progress.lastPercent !== null && <p>{t('Last exam score: {percent}%', { percent: progress.lastPercent })}</p>}
          {isPassed && <p className="font-semibold text-emerald-700">{t('Exam passed')}</p>}
        </div>
      </aside>
      <div className="min-w-0 space-y-6">
        {storageFailed && <p role="alert" className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{t('Browser storage is unavailable. Progress will last only for this visit.')}</p>}
        <section id="objectives" className={`${panelClass} scroll-mt-6`} aria-labelledby="objectives-title">
          <h2 id="objectives-title" className="text-xl font-semibold">{t('Learning objectives')}</h2>
          <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-6 text-ink-secondary">{course.objectives.map(item => <li key={item}>{t(item)}</li>)}</ul>
          <h3 className="mt-5 font-semibold">{t('Prerequisites')}</h3>
          {course.prerequisites.length ? <ul className="mt-2 space-y-1 text-sm">{course.prerequisites.map(id => { const item = CRYPTO_COURSES.find(entry => entry.id === id); return <li key={id}><Link className={linkClass} to={courseHref(id)}>{t(item.title)}</Link> <span className="text-slate-600">· {t(passed(item, all[id]) ? 'Passed' : 'Not passed yet')}</span></li> })}</ul> : <p className="mt-2 text-sm text-slate-600">{t('None. This course starts from first principles.')}</p>}
          {missing.length > 0 && <p className="mt-3 text-sm text-slate-600">{t('Recommended first: {titles}.', { titles: missing.map(item => t(item.title)).join(', ') })}</p>}
        </section>
        {course.lessons.map((lesson, number) => <Lesson key={lesson.id} lesson={lesson} index={number} read={progress.read.includes(lesson.id)} onToggle={() => toggleRead(lesson.id)} />)}
        {course.formulas.length > 0 && <section id="formulas" className={`${panelClass} scroll-mt-6`} aria-labelledby="formulas-title">
          <h2 id="formulas-title" className="text-xl font-semibold">{t('Formula cards')}</h2>
          <div className="mt-4 space-y-4">{course.formulas.map(formula => <article key={formula.title} className="min-w-0 rounded-md border border-teal-200 bg-teal-50 p-4">
            <h3 className="font-semibold">{t(formula.title)}</h3>
            <p className="my-4 overflow-x-auto font-mono text-sm leading-6" tabIndex={0}>{formula.equation}</p>
            <p className="text-sm leading-6">{t(formula.symbols)}</p>
            <p className="mt-3 text-sm leading-6 text-teal-900"><strong>{t('When this formula applies')}: </strong>{t(formula.assumptions)}</p>
            <p className="mt-3 text-sm leading-6"><strong>{t('Worked calculation')}: </strong><span className="font-mono">{formula.example}</span></p>
          </article>)}</div>
        </section>}
        <section id="interactive-lab" className="scroll-mt-6 space-y-5" aria-labelledby="lab-title">
          <div className={panelClass}>
            <h2 id="lab-title" className="text-xl font-semibold">{t('Guided experiment')}</h2>
            <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-6 text-ink-secondary">{course.steps.map(step => <li key={step}>{t(step)}</li>)}</ol>
            <p className="mt-4 rounded-md border border-line bg-slate-50 p-3 text-sm leading-6"><strong>{t('What you should see')}: </strong>{t(course.expected)}</p>
          </div>
          <Suspense fallback={<Loading label="Loading the lab…" />}><CryptoLab courseId={course.id} lab={course.lab} /></Suspense>
        </section>
        <Challenge key={course.id} course={course} />
        <section id="implementation" className="scroll-mt-6" aria-labelledby="implementation-title">
          <div className={`${panelClass} mb-4`}><h2 id="implementation-title" className="text-xl font-semibold">{t('Implementation exercise')}</h2><p className="mt-2 text-sm leading-6 text-ink-secondary">{t('Implement the idea in JavaScript and run the tests here. Guided mode gives a partial solution with hints; independent mode starts from the signature; challenge mode adds hidden tests. The companion programs show the production approach with maintained libraries.')}</p></div>
          <Suspense fallback={<Loading label="Loading the exercise…" />}><CodePlayground key={course.id} courseId={course.id} /></Suspense>
        </section>
        <section id="practice" className={`${panelClass} scroll-mt-6`}><h2 className="mb-4 text-xl font-semibold">{t('Practice questions')}</h2><Assessment questions={course.practice} /></section>
        <section id="exam" className={`${panelClass} scroll-mt-6`}><h2 className="mb-4 text-xl font-semibold">{t('Course exam')}</h2><Assessment exam course={course} questions={course.exam.questions} passPercent={course.exam.passPercent} onResult={examResult} /></section>
        <p className="text-sm leading-6 text-slate-600">{t('Section checks and exam scores are saved in this browser. Lessons marked as read and exam scores also sync to your account when online, where each exam is graded again. Unsubmitted answers last for this visit. Self-study exams do not award campaign XP.')}</p>
        <LessonConnections href={courseHref(course.id)} />
        {later.length > 0 && <section className={panelClass} aria-labelledby="builds-title"><h2 id="builds-title" className="text-lg font-semibold">{t('This course prepares you for')}</h2><ul className="mt-3 space-y-2 text-sm">{later.map(item => <li key={item.id}><Link className={linkClass} to={courseHref(item.id)}>{t(item.title)}</Link> <span className="text-slate-600">· {t(LEVEL_BY_ID[item.level].title)}</span></li>)}</ul></section>}
        <section id="references" className={`${panelClass} scroll-mt-6`} aria-labelledby="references-title">
          <h2 id="references-title" className="text-lg font-semibold">{t('References')}</h2>
          <ul className="mt-4 space-y-3 text-sm">{course.sources.map(source => <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer" className={linkClass}>{source.title}</a></li>)}</ul>
          {library.length > 0 && <><h3 className="mt-5 font-semibold">{t('From the reference library')}</h3><ul className="mt-3 space-y-2 text-sm">{library.map(entry => <li key={entry.url}><a href={entry.url} target="_blank" rel="noopener noreferrer" className={linkClass}>{entry.title}</a> <span className="text-slate-600">— {t(entry.purpose)}</span></li>)}</ul></>}
        </section>
        <nav className="flex flex-wrap justify-between gap-4 border-t border-line pt-5 text-sm" aria-label={t('Course navigation')}>
          <Link className={linkClass} to={previous ? courseHref(previous.id) : '/cryptography'}>{previous ? `← ${t(previous.title)}` : t('All cryptography courses')}</Link>
          <Link className={linkClass} to={next ? courseHref(next.id) : '/cryptography'}>{next ? `${t(next.title)} →` : t('Back to the academy')}</Link>
        </nav>
      </div>
    </div>
  </>
}
