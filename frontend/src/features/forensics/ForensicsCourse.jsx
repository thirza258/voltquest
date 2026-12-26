import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CheckCircle2, Download, FlaskConical, Microscope } from 'lucide-react'
import { useI18n } from '../../i18n/index.jsx'
import { downloadText } from '../../lib/download.js'
import { SITE_ORIGIN } from '../../ui/SeoManager.jsx'
import { readCourseProgress, saveCourseProgress, useCourseProgress } from '../courses/progress.js'
import Assessment from '../courses/Assessment.jsx'
import LessonConnections from '../courses/LessonConnections.jsx'
import { breadcrumbData, useStructuredData } from '../cryptography/structuredData.js'
import { dependents, missingPrerequisites, passed, relatedCourses } from './academy.js'
import { COURSES, COURSE_BY_ID, EXERCISES, HUB, LEVEL_BY_ID, SYSTEM_LABELS, TOOL_BY_ID, courseHref, levelHref, pythonHref, toolHref } from './content.js'
import { CaseTag, Crumbs, ExternalLink, LEVEL_SHORT, LevelChip, Notice, TextLink, linkClass, panelClass, primaryButton, secondaryButton } from './components.jsx'
import { CASE_BY_ID, labHref, packUrl } from './lab/packs.js'
import { resultKey } from './lab/results.js'
import { ContentText, useContentText, useOverlay } from './overlay.js'
import Diagram from './Diagram.jsx'
import { referenceSheet } from './sheet.js'
import { noteVisit } from './recent.js'
import { courseData } from './structuredData.js'
import { useAcademy, useCourseBody } from './useAcademy.js'

const OUTLINE = [['objectives', 'Learning objectives'], ['artifacts', 'Forensic artifacts'], ['example', 'From a documented case'], ['lab', 'Guided laboratory'], ['challenge', 'Independent challenge'], ['practice', 'Practice questions'], ['exam', 'Course exam'], ['materials', 'Materials and references']]
const preClass = 'mt-2 max-w-full overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-line bg-slate-50 p-4 font-mono text-xs leading-6 text-slate-800'
const translated = (question, tc) => ({ ...question, prompt: tc(question.prompt), explanation: tc(question.explanation), options: question.options.map(option => ({ ...option, text: tc(option.text) })) })

function Section({ id, title, children }) {
  const { t } = useI18n()
  return <section id={id} className={`${panelClass} scroll-mt-6`} aria-labelledby={`${id}-title`}><h2 id={`${id}-title`} className="text-xl font-semibold">{t(title)}</h2>{children}</section>
}

function Lesson({ lesson, index, read, onToggle }) {
  const { t } = useI18n(), tc = useContentText()
  return <section id={lesson.id} className={`${panelClass} scroll-mt-6`} aria-labelledby={`${lesson.id}-title`}>
    <p className="text-xs font-semibold text-brand-700">{t('Lesson {number}', { number: index + 1 })}</p>
    <h2 id={`${lesson.id}-title`} className="mt-1 text-xl font-semibold">{tc(lesson.title)}</h2>
    {lesson.paragraphs.map(text => <p key={text.slice(0, 48)} className="mt-4 leading-7 text-ink-secondary">{tc(text)}</p>)}
    {lesson.diagram && <Diagram diagram={lesson.diagram} />}
    <h3 className="mt-5 text-sm font-semibold">{t('Example, step by step')}</h3>
    <pre className={preClass} tabIndex={0}>{tc(lesson.example)}</pre>
    <div className="mt-5 rounded-md border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900"><strong>{t('Common mistake')}</strong><p className="mt-1">{tc(lesson.pitfall)}</p></div>
    <details className="mt-5 border-t border-line pt-4"><summary className="cursor-pointer rounded font-semibold text-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500">{t('Knowledge checkpoint')}</summary><div className="mt-4"><Assessment questions={[translated(lesson.question, tc)]} /></div></details>
    <label className="mt-4 flex min-h-10 items-center gap-2 text-sm font-medium text-brand-700"><input type="checkbox" className="h-4 w-4 accent-teal-700" checked={read} onChange={onToggle} />{t('Mark lesson {number} as read', { number: index + 1 })}</label>
  </section>
}

/** Artifact table on wide screens, one card per artifact on a phone. */
function Artifacts({ artifacts }) {
  const { t } = useI18n(), tc = useContentText()
  const columns = [['name', 'Artifact'], ['where', 'Where it is found'], ['shows', 'What it can show'], ['limits', 'What it cannot prove']]
  return <Section id="artifacts" title="Forensic artifacts">
    <table className="mt-4 w-full border-collapse text-left text-sm max-md:block">
      <thead className="max-md:sr-only"><tr>{columns.map(([key, label]) => <th key={key} scope="col" className="border-b border-line-strong py-2 pr-4 font-semibold">{t(label)}</th>)}</tr></thead>
      <tbody className="max-md:block">{artifacts.map(item => <tr key={item.name} className="align-top max-md:mb-4 max-md:block max-md:rounded-md max-md:border max-md:border-line max-md:p-3">{columns.map(([key, label], index) => {
        const Cell = index ? 'td' : 'th'
        return <Cell key={key} {...(index ? {} : { scope: 'row' })} className={`border-b border-line py-3 pr-4 leading-6 max-md:block max-md:border-0 max-md:py-1 ${index ? 'text-ink-secondary' : 'font-semibold text-ink'} md:w-1/4`}>{index > 0 && <span className="mr-1 text-xs font-semibold text-slate-600 md:hidden">{t(label)}:</span>}{tc(item[key])}</Cell>
      })}</tr>)}</tbody>
    </table>
  </Section>
}

function Lab({ course, lab, results }) {
  const { t } = useI18n(), tc = useOverlay('cases', lab.pack), pack = CASE_BY_ID[lab.pack]
  const result = results[lab.investigation ? lab.pack : resultKey(lab.pack, course.id)]
  const finished = lab.investigation ? result?.passed : result?.completed
  return <Section id="lab" title="Guided laboratory">
    <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-600">{pack && <CaseTag>{pack.code}</CaseTag>}{pack && <span>{t(pack.title)}</span>}{finished && <span className="inline-flex items-center gap-1 font-semibold text-emerald-700"><CheckCircle2 size={14} aria-hidden="true" />{t('Complete')}</span>}</p>
    <h3 className="mt-2 text-lg font-semibold">{tc(lab.title)}</h3>
    <p className="mt-2 leading-7 text-ink-secondary">{tc(lab.goal)}</p>
    {lab.investigation && <p className="mt-2 text-sm leading-6 text-ink-secondary">{t('This laboratory is a complete investigation with a scored report. It counts as done when you pass it.')}</p>}
    {!pack && <p className="mt-4 rounded-md border border-line bg-slate-50 p-4 text-sm leading-6">{t('The evidence for this laboratory is not available yet. You can read the procedure below; the lab opens here when its evidence pack is ready.')}</p>}
    <div className="mt-4 flex flex-wrap items-center gap-3">{pack && <Link to={labHref(lab.pack, lab.investigation ? null : course.id)} className={primaryButton}><FlaskConical size={16} aria-hidden="true" />{finished ? t('Open the lab again') : t('Open the lab')}</Link>}
      {pack && <a href={packUrl(lab.pack)} download={`${lab.pack}.zip`} className={secondaryButton}><Download size={16} aria-hidden="true" />{t('Evidence pack ({size} KB)', { size: Math.max(1, Math.round(pack.packBytes / 1024)) })}</a>}
      <span className="text-sm text-slate-600">{t('{count} checked steps', { count: lab.questions })}</span></div>
    <h4 className="mt-6 font-semibold">{t('Procedure')}</h4>
    <ol className="mt-2 list-decimal space-y-3 pl-5 text-sm leading-6 text-ink-secondary">{lab.steps.map(step => <li key={step.title}><strong className="text-ink">{tc(step.title)}.</strong> {tc(step.text)}</li>)}</ol>
    {lab.expected && <div className="mt-5 rounded-md border border-line bg-slate-50 p-4 text-sm leading-6"><strong>{t('What you should see')}</strong><p className="mt-1 text-ink-secondary">{tc(lab.expected)}</p></div>}
    {lab.reflection && <div className="mt-4 rounded-md border border-brand-200 bg-brand-50 p-4 text-sm leading-6"><strong>{t('Limits and other explanations')}</strong><p className="mt-1 text-ink-secondary">{tc(lab.reflection)}</p></div>}
    {lab.local?.length > 0 && <details className="mt-5 border-t border-line pt-4"><summary className="cursor-pointer rounded font-semibold text-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500">{t('Repeat it with tools on your own computer')}</summary>
      <p className="mt-2 text-sm leading-6 text-ink-secondary">{t('Optional. Download the evidence pack, unpack it into an empty folder and run the commands there.')}</p>
      {lab.local.map(item => <div key={item.run} className="mt-4"><p className="text-sm leading-6 text-ink-secondary">{tc(item.note)}</p><pre className={preClass} tabIndex={0}>{item.run}</pre><p className="mt-1 text-xs text-slate-600">{item.tested ? t('Run on {system}', { system: item.tested }) : t('Taken from the tool documentation, not run here')}</p></div>)}
    </details>}
  </Section>
}

function Challenge({ challenge, results }) {
  const { t } = useI18n(), tc = useContentText(), item = CASE_BY_ID[challenge.case], result = results[challenge.case]
  return <Section id="challenge" title="Independent challenge">
    <p className="mt-3 leading-7 text-ink-secondary">{tc(challenge.task)}</p>
    <h3 className="mt-5 font-semibold">{t('Your result should meet these criteria')}</h3>
    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-ink-secondary">{challenge.acceptance.map(text => <li key={text}>{tc(text)}</li>)}</ul>
    {item && <div className="mt-5 rounded-md border border-line p-4"><p className="flex flex-wrap items-center gap-2"><CaseTag>{item.code}</CaseTag><LevelChip level={item.level} />{result?.passed && <span className="text-sm font-semibold text-emerald-700">{t('Passed · best score {score}', { score: result.best })}</span>}</p><p className="mt-2 font-semibold">{t(item.title)}</p><p className="mt-1 text-sm leading-6 text-ink-secondary">{t(item.summary)}</p><p className="mt-3"><Link to={labHref(item.id)} className={secondaryButton}><Microscope size={16} aria-hidden="true" />{t('Open the case')}</Link></p></div>}
    {!item && <p className="mt-5 rounded-md border border-line bg-slate-50 p-4 text-sm leading-6">{t('The case for this challenge is not available yet.')}</p>}
  </Section>
}

function CourseList({ ids, progress }) {
  const { t } = useI18n()
  return <ul className="mt-2 space-y-1 text-sm">{ids.map(id => { const item = COURSE_BY_ID[id]; return <li key={id}><span className="mr-2 font-mono text-xs text-slate-600">{item.code}</span><Link className={linkClass} to={courseHref(id)}>{t(item.title)}</Link>{progress && <span className="text-slate-600"> · {t(passed(item, progress[id]) ? 'Passed' : 'Not passed yet')}</span>}</li> })}</ul>
}

/** Everything below the header; rendered once the lazy course body has arrived. */
function Body({ course, academy }) {
  const { t } = useI18n(), tc = useOverlay('courses', course.id), labText = useOverlay('cases', course.lab.pack), { hash } = useLocation()
  const [progress, setProgress] = useCourseProgress(course)
  const [storageFailed, setStorageFailed] = useState(false)
  const card = COURSE_BY_ID[course.id], missing = missingPrerequisites(card, COURSES, academy.progress), later = dependents(card, COURSES), related = relatedCourses(card, COURSES)
  const exercises = EXERCISES.filter(item => course.python.includes(item.id))
  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: 'start' }) }, [hash, course.id])
  function save(value) { setProgress(value); setStorageFailed(!saveCourseProgress(course, value)) }
  function toggleRead(id) { save({ ...progress, read: progress.read.includes(id) ? progress.read.filter(item => item !== id) : [...progress.read, id] }) }
  function examResult(result) {
    const stored = readCourseProgress(course)
    save({ ...progress, attempts: Math.max(progress.attempts, stored.attempts) + 1, bestPercent: Math.max(progress.bestPercent ?? 0, stored.bestPercent ?? 0, result.percent), lastPercent: result.percent })
  }
  return <ContentText.Provider value={tc}><div className="grid items-start gap-6 lg:grid-cols-[230px_minmax(0,1fr)]">
    <aside className={`${panelClass} lg:sticky lg:top-6`} aria-label={t('Course outline')}>
      <h2 className="font-semibold">{t('In this course')}</h2>
      <nav className="mt-4 flex flex-col gap-3 text-sm" aria-label={t('Course sections')}>
        <a href="#objectives" className={linkClass}>{t('Learning objectives')}</a>
        {course.lessons.map((lesson, number) => <a key={lesson.id} href={`#${lesson.id}`} className={linkClass}>{number + 1}. {tc(lesson.title)}{progress.read.includes(lesson.id) ? ' ✓' : ''}</a>)}
        {OUTLINE.slice(1).map(([id, label]) => <a key={id} href={`#${id}`} className={linkClass}>{t(label)}</a>)}
      </nav>
      <div className="mt-5 space-y-2 border-t border-line pt-4 text-sm text-slate-600">
        <p>{t('{count} of {total} lessons read', { count: progress.read.length, total: course.lessons.length })}</p>
        <p>{t('Exam attempts: {count}', { count: progress.attempts })}</p>
        <p>{t('Best exam score')}: {progress.bestPercent === null ? '—' : `${progress.bestPercent}%`}</p>
        {passed(course, progress) && <p className="font-semibold text-emerald-700">{t('Exam passed')}</p>}
      </div>
    </aside>
    <div className="min-w-0 space-y-6">
      {storageFailed && <p role="alert" className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{t('Browser storage is unavailable. Progress will last only for this visit.')}</p>}
      <Section id="objectives" title="Learning objectives">
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-6 text-ink-secondary">{course.objectives.map(text => <li key={text}>{tc(text)}</li>)}</ul>
        <h3 className="mt-5 font-semibold">{t('Prerequisites')}</h3>
        {course.prerequisites.length ? <CourseList ids={course.prerequisites} progress={academy.progress} /> : <p className="mt-2 text-sm text-slate-600">{t('None. This course starts from first principles.')}</p>}
        {missing.length > 0 && <p className="mt-3 text-sm text-slate-600">{t('Prerequisites are a recommendation. You can read this course and take its exam now.')}</p>}
      </Section>
      {course.lessons.map((lesson, number) => <Lesson key={lesson.id} lesson={lesson} index={number} read={progress.read.includes(lesson.id)} onToggle={() => toggleRead(lesson.id)} />)}
      <Artifacts artifacts={course.artifacts} />
      <Section id="example" title="From a documented case">
        <h3 className="mt-3 font-semibold">{tc(course.caseNote.title)}</h3><p className="mt-2 leading-7 text-ink-secondary">{tc(course.caseNote.text)}</p>
        <p className="mt-3 border-l-2 border-brand-600 pl-3 text-sm leading-6"><strong>{t('What to take from it')}: </strong>{tc(course.caseNote.lesson)}</p>
        <p className="mt-3 text-sm text-slate-600">{t('Source')}: <ExternalLink href={course.caseNote.source.url}>{course.caseNote.source.title}</ExternalLink></p>
      </Section>
      <Lab course={course} lab={course.lab} results={academy.results} />
      <Challenge challenge={course.challenge} results={academy.results} />
      <Section id="practice" title="Practice questions"><div className="mt-4"><Assessment questions={course.practice.map(question => translated(question, tc))} /></div></Section>
      <Section id="exam" title="Course exam"><div className="mt-4"><Assessment exam course={course} questions={course.exam.questions.map(question => translated(question, tc))} passPercent={course.exam.passPercent} onResult={examResult} /></div></Section>
      <Notice>{t('Lessons marked as read and exam scores are saved in this browser and sync to your account when online, where each exam is graded again. Laboratory and investigation results stay in this browser.')}</Notice>
      <LessonConnections href={courseHref(course.id)} />
      <Section id="materials" title="Materials and references">
        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <div><h3 className="font-semibold">{t('Downloads')}</h3><ul className="mt-2 space-y-2 text-sm">
            <li><button type="button" className={linkClass} onClick={() => downloadText(referenceSheet(course, { t, tc, labText, title: t(course.title), origin: SITE_ORIGIN }), `${course.code.toLowerCase()}-reference.md`, 'text/markdown;charset=utf-8')}>{t('Reference sheet (Markdown)')}</button></li>
            {[...new Set([course.lab.pack, course.challenge.case])].filter(id => CASE_BY_ID[id]).map(id => <li key={id}><a href={packUrl(id)} download={`${id}.zip`} className={linkClass}>{t('Evidence: {title}', { title: t(CASE_BY_ID[id].title) })}</a></li>)}
          </ul></div>
          <div><h3 className="font-semibold">{t('Tools used in practice')}</h3><ul className="mt-2 space-y-2 text-sm">{card.tools.filter(id => TOOL_BY_ID[id]).map(id => <li key={id}><Link className={linkClass} to={toolHref(id)}>{TOOL_BY_ID[id].title}</Link> <span className="text-slate-600">— {t(TOOL_BY_ID[id].use)}</span></li>)}</ul>
            {exercises.length > 0 && <><h3 className="mt-4 font-semibold">{t('Python lab')}</h3><ul className="mt-2 space-y-2 text-sm">{exercises.map(item => <li key={item.id}><Link className={linkClass} to={pythonHref(item.id)}>{t(item.title)}</Link></li>)}</ul></>}</div>
        </div>
        <h3 className="mt-6 font-semibold">{t('References')}</h3>
        <ul className="mt-2 space-y-2 text-sm">{course.sources.map(source => <li key={source.url}><ExternalLink href={source.url}>{source.title}</ExternalLink></li>)}</ul>
      </Section>
      {(later.length > 0 || related.length > 0) && <section className={panelClass} aria-labelledby="related-title"><h2 id="related-title" className="text-xl font-semibold">{t('Related courses')}</h2>
        {later.length > 0 && <><h3 className="mt-4 font-semibold">{t('This course prepares you for')}</h3><CourseList ids={later.map(item => item.id)} /></>}
        {related.length > 0 && <><h3 className="mt-4 font-semibold">{t('More from this domain')}</h3><CourseList ids={related.map(item => item.id)} /></>}
      </section>}
    </div>
  </div></ContentText.Provider>
}

/** /digital-forensics/<courseId> (PRD §8 and §14: ten parts, in this order). */
export default function ForensicsCourse({ course: card }) {
  const { t, locale } = useI18n()
  const heading = useRef(null), { hash } = useLocation(), academy = useAcademy(), { value: course, failed, retry } = useCourseBody(card.id)
  const level = LEVEL_BY_ID[card.level], index = COURSES.indexOf(card), previous = COURSES[index - 1], next = COURSES[index + 1]
  useStructuredData([courseData(card, locale), breadcrumbData([{ name: 'Digital forensics academy', path: HUB }, { name: level.title, path: levelHref(level.id) }, { name: card.title, path: courseHref(card.id) }], locale)])
  useEffect(() => { noteVisit(card.id); if (!hash) heading.current?.focus() }, [card.id, hash])
  return <>
    <Crumbs items={[{ label: 'Digital forensics academy', to: HUB }, { label: LEVEL_SHORT[level.id], to: levelHref(level.id) }, { label: card.title }]} />
    <header className="my-7 max-w-4xl">
      <p className="flex flex-wrap items-center gap-3 text-sm text-slate-600"><CaseTag>{card.code}</CaseTag><LevelChip level={card.level} /><span>{t('Course {number} of {total}', { number: card.order, total: COURSES.length })} · {t('{minutes} min', { minutes: card.minutes })}</span></p>
      <h1 ref={heading} tabIndex={-1} className="mt-3 text-3xl font-semibold tracking-tight outline-none sm:text-4xl">{t(card.title)}</h1>
      <p className="mt-4 leading-7 text-ink-secondary">{t(card.summary)}</p>
      <p className="mt-3 text-sm text-slate-600">{t('Systems')}: {card.os.map(id => t(SYSTEM_LABELS[id])).join(', ')}</p>
      <p className="mt-4 flex flex-wrap gap-4 text-sm"><a href="#lab" className={linkClass}>{t('Jump to the laboratory')}</a><a href="#exam" className={linkClass}>{t('Jump to the exam')}</a></p>
    </header>
    {course ? <Body key={course.id} course={course} academy={academy} />
      : <div className={panelClass} role="status">{failed ? <><p className="text-sm">{t('This course could not be loaded. Check your connection.')}</p><button type="button" className={`${linkClass} mt-2 text-sm`} onClick={retry}>{t('Try again')}</button></> : <p className="text-sm text-slate-600">{t('Loading the course…')}</p>}</div>}
    <nav className="mt-8 flex flex-wrap justify-between gap-4 border-t border-line pt-5 text-sm" aria-label={t('Course navigation')}>
      <TextLink to={previous ? courseHref(previous.id) : HUB}>{previous ? `← ${t(previous.title)}` : t('Back to the academy')}</TextLink>
      <TextLink to={next ? courseHref(next.id) : HUB}>{next ? `${t(next.title)} →` : t('Back to the academy')}</TextLink>
    </nav>
  </>
}
