import { Link } from 'react-router-dom'
import { Archive, CheckCircle2, Circle, ClipboardList, Code2, Database, FileClock, FileSearch, FileText, Fingerprint, FolderTree, Network, NotebookPen, Regex, Wrench } from 'lucide-react'
import { useI18n } from '../../i18n/index.jsx'
import { competencyProgress, levelProgress, nextCourse, passed, tierProgress } from './academy.js'
import { CATALOG_HREF, COMPETENCIES, CORRECTNESS, COURSES, COURSE_BY_ID, DISCLAIMER, DOMAINS, EXERCISES, HUB, LEVELS, LIBRARY, PATHS, TIERS, TOOLS, courseHref, levelHref, pythonHref, toolHref } from './content.js'
import { CaseTag, CourseStatus, ExternalLink, LevelChip, Meter, TextLink, cardClass, linkClass, panelClass, primaryButton, secondaryButton } from './components.jsx'
import { CASE_BY_ID, CASE_INDEX, labHref } from './lab/packs.js'
import { FORENSICS_HUB_PAGE } from './seo.js'
import { readRecent } from './recent.js'
import { breadcrumbData, useStructuredData } from '../cryptography/structuredData.js'
import { useAcademy } from './useAcademy.js'

/** The twelve panels of the workbench (PRD §6.1). */
const PANELS = [
  [Archive, 'Case manager', 'Open, continue and back up investigations.'],
  [FolderTree, 'Evidence browser', 'Walk through images, archives and file systems, deleted entries included.'],
  [Fingerprint, 'Hash utility', 'Calculate and compare SHA-256, SHA-1 and MD5 values of any file or region.'],
  [ClipboardList, 'Evidence register', 'Verify items, make working copies and keep a chained custody log.'],
  [Code2, 'Hex viewer', 'Read bytes with offsets, a data inspector and search.'],
  [FileSearch, 'Metadata inspector', 'Compare times, permissions, embedded properties and the real file type.'],
  [FileText, 'Log analyzer', 'Filter event logs, system logs and cloud records, and turn rows into events.'],
  [Network, 'Network analyzer', 'Packets, conversations, DNS, HTTP, TLS metadata and reassembled streams.'],
  [Database, 'SQLite viewer', 'Tables, write-ahead logs and deleted rows of application databases.'],
  [FileClock, 'Timeline analyzer', 'Merge sources in UTC with a documented offset and clock error.'],
  [NotebookPen, 'Investigation notes', 'Observations, hypotheses and findings, each tied to evidence.'],
  [Regex, 'Report builder', 'A structured report with references, limits and an exportable manifest.'],
]
const FEATURED = ['missing-document', 'unauthorized-account', 'compromised-infrastructure', 'multi-environment']

function Heading({ id, title, children }) {
  const { t } = useI18n()
  return <div className="mb-4 max-w-3xl"><h2 id={id} className="text-xl font-semibold">{t(title)}</h2>{children && <p className="mt-2 text-sm leading-6 text-ink-secondary">{children}</p>}</div>
}

/** /digital-forensics: the academy landing page (PRD §14). */
export default function ForensicsHub() {
  const { t, locale } = useI18n()
  const academy = useAcademy()
  const { progress, results } = academy
  const next = nextCourse(COURSES, progress), examsPassed = COURSES.filter(course => passed(course, progress[course.id])).length
  const missions = CASE_INDEX.filter(item => item.kind !== 'lab'), labs = CASE_INDEX.filter(item => item.kind === 'lab')
  const recent = readRecent().map(entry => COURSE_BY_ID[entry.id]).filter(Boolean).slice(0, 4)
  const tiers = tierProgress(TIERS, academy)
  const featured = FEATURED.map(id => CASE_BY_ID[id]).filter(Boolean)
  const lessons = COURSES.reduce((sum, course) => sum + course.lessons.length, 0)
  useStructuredData(breadcrumbData([{ name: 'Digital forensics academy', path: HUB }], locale))

  return <>
    <TextLink to="/courses">{t('All courses')}</TextLink>
    <header className="my-7 grid gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start">
      <div>
        <p className="text-sm font-semibold text-brand-700">{t('Beginner → Intermediate → Advanced → Expert')}</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">{t('Digital Forensics & Cyber Investigation Academy')}</h1>
        <p className="mt-4 text-base leading-7 text-ink-secondary">{t(FORENSICS_HUB_PAGE.description)}</p>
        <p className="mt-3 text-sm leading-6 text-ink-secondary">{t('Every case is fictional and every evidence file is synthetic, but the formats are real: you can open the same files in the workbench and in established forensic tools. Nothing here scans a network or runs an unknown program.')}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          {next && <Link className={primaryButton} to={courseHref(next.id)}>{examsPassed || recent.length ? t('Continue: {title}', { title: t(next.title) }) : t('Start with course 1')}</Link>}
          <Link className={secondaryButton} to="/forensics-lab"><Fingerprint size={16} aria-hidden="true" />{t('Open the forensic workbench')}</Link>
        </div>
        <dl className="mt-7 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line pt-5 sm:grid-cols-4">{[['Courses', COURSES.length], ['Lessons', lessons], ['Investigations', missions.length], ['Guided evidence packs', labs.length]].map(([label, value]) => <div key={label}><dt className="text-xs text-slate-600">{t(label)}</dt><dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">{value}</dd></div>)}</dl>
      </div>
      <div className="space-y-4">
        {next && <section className="rounded-lg border-2 border-dashed border-line-strong bg-white p-5" aria-labelledby="df-next-title">
          <h2 id="df-next-title" className="text-sm font-semibold text-brand-700">{t('Recommended next course')}</h2>
          <p className="mt-3 flex flex-wrap items-center gap-2"><CaseTag>{next.code}</CaseTag><LevelChip level={next.level} /></p>
          <h3 className="mt-2 text-lg font-semibold leading-snug"><Link className={linkClass} to={courseHref(next.id)}>{t(next.title)}</Link></h3>
          <p className="mt-2 text-sm leading-6 text-ink-secondary">{t(next.summary)}</p>
          <p className="mt-3 text-sm"><CourseStatus course={next} progress={progress[next.id]} /></p>
        </section>}
        <section className={panelClass} aria-labelledby="df-recent-title">
          <h2 id="df-recent-title" className="font-semibold">{t('Recently studied')}</h2>
          {recent.length ? <ul className="mt-3 space-y-3 text-sm">{recent.map(course => <li key={course.id}><Link className={linkClass} to={courseHref(course.id)}>{t(course.title)}</Link><br /><CourseStatus course={course} progress={progress[course.id]} /></li>)}</ul>
            : <p className="mt-2 text-sm leading-6 text-slate-600">{t('Courses you open appear here, so you can pick up where you left off.')}</p>}
        </section>
      </div>
    </header>

    <section aria-labelledby="df-levels-title" className="mb-10">
      <Heading id="df-levels-title" title="Four levels">{t('The levels build on each other, but nothing is locked. Every course names what it expects you to know.')}</Heading>
      <ol className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{LEVELS.map((level, index) => { const state = levelProgress(level.id, academy); return <li key={level.id} className="flex"><Link to={levelHref(level.id)} className={`${cardClass} w-full`}>
        <div className="flex items-center justify-between gap-2"><LevelChip level={level.id} /><span className="font-mono text-xs text-slate-600">{t('Level {number}', { number: index + 1 })}</span></div>
        <h3 className="mt-3 text-lg font-semibold leading-snug">{t(level.title)}</h3>
        <p className="mt-2 flex-1 text-sm leading-6 text-ink-secondary">{t(level.summary)}</p>
        <div className="mt-4 space-y-3 border-t border-line pt-3"><Meter value={state.passed} total={state.courses} label="Exams passed" /><Meter value={state.solved} total={state.missions} label="Investigations passed" /></div>
      </Link></li> })}</ol>
      <p className="mt-4 text-sm"><TextLink to={CATALOG_HREF}>{t('Find a course by topic, system, tool or duration')}</TextLink></p>
    </section>

    <section aria-labelledby="df-cases-title" className="mb-10">
      <Heading id="df-cases-title" title="Featured investigations">{t('An investigation gives you evidence and questions, not steps. The score rewards verified evidence, a correct timeline and conclusions the evidence supports. Clicking through every file earns nothing.')}</Heading>
      <div className="grid gap-4 md:grid-cols-2">{featured.map(item => <Link key={item.id} to={labHref(item.id)} className={cardClass}>
        <div className="flex flex-wrap items-center gap-2"><CaseTag>{item.code}</CaseTag><LevelChip level={item.level} /><span className="ml-auto text-xs text-slate-600">{t('{count} evidence items', { count: item.evidence })} · {t('{minutes} min', { minutes: item.minutes })}</span></div>
        <h3 className="mt-3 text-lg font-semibold">{t(item.title)}</h3>
        <p className="mt-2 flex-1 text-sm leading-6 text-ink-secondary">{t(item.summary)}</p>
        <p className={`mt-3 text-sm font-semibold ${results[item.id]?.passed ? 'text-emerald-700' : 'text-brand-700'}`}>{results[item.id]?.passed ? t('Passed · best score {score}', { score: results[item.id].best }) : results[item.id]?.best ? t('Best score {score} of 100', { score: results[item.id].best }) : `${t('Open the case')} →`}</p>
      </Link>)}</div>
      <p className="mt-4 text-sm"><TextLink to="/forensics-lab">{t('All {count} investigations and guided labs', { count: CASE_INDEX.length })}</TextLink></p>
    </section>

    <section aria-labelledby="df-lab-title" className={`${panelClass} mb-10`}>
      <Heading id="df-lab-title" title="One workbench for every kind of evidence">{t('The lab reads the bytes of the evidence in your browser. Originals stay protected, analysis runs on working copies, and every result has a reference you can cite.')}</Heading>
      <ul className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">{PANELS.map(([Icon, title, text]) => <li key={title} className="flex gap-3"><Icon size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-brand-700" /><div className="min-w-0"><h3 className="text-sm font-semibold">{t(title)}</h3><p className="mt-0.5 text-sm leading-6 text-ink-secondary">{t(text)}</p></div></li>)}</ul>
      <div className="mt-6 grid gap-4 border-t border-line pt-5 md:grid-cols-2">
        <div><h3 className="flex items-center gap-2 font-semibold"><Wrench size={16} aria-hidden="true" className="text-brand-700" /><Link className={linkClass} to={toolHref()}>{t('External tool guides')}</Link></h3><p className="mt-2 text-sm leading-6 text-ink-secondary">{t('{count} guides from installation to a compared result. The browser lab teaches the method and does not replace a professional suite.', { count: TOOLS.length })}</p></div>
        <div><h3 className="flex items-center gap-2 font-semibold"><Code2 size={16} aria-hidden="true" className="text-brand-700" /><Link className={linkClass} to={pythonHref()}>{t('Forensic Python lab')}</Link></h3><p className="mt-2 text-sm leading-6 text-ink-secondary">{t('{count} exercises in real Python: write a parser, test it against known data and measure where it fails.', { count: EXERCISES.length })}</p></div>
      </div>
    </section>

    <section aria-labelledby="df-domains-title" className="mb-10">
      <Heading id="df-domains-title" title="Specialist domains">{t('Follow one subject through all levels without completing every other course.')}</Heading>
      <ul className="divide-y divide-line rounded-lg border border-line bg-white">{DOMAINS.map(domain => { const members = COURSES.filter(course => course.domain === domain.id); return <li key={domain.id} className="grid gap-2 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6 sm:px-6">
        <div className="min-w-0"><h3 className="font-semibold"><Link className={linkClass} to={`${CATALOG_HREF}&domain=${domain.id}`}>{t(domain.title)}</Link></h3><p className="mt-1 text-sm leading-6 text-ink-secondary">{t(domain.summary)}</p></div>
        <p className="text-sm text-slate-600">{t('{count} of {total} exams passed', { count: members.filter(course => passed(course, progress[course.id])).length, total: members.length })}</p>
      </li> })}</ul>
    </section>

    {PATHS.length > 0 && <section aria-labelledby="df-paths-title" className="mb-10">
      <Heading id="df-paths-title" title="Career-oriented learning paths">{t('A path puts the courses for one role in order and records your progress in your VoltQuest account.')}</Heading>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{PATHS.map(path => <Link key={path.id} to={`/paths/${path.id}`} className={cardClass}><h3 className="font-semibold">{t(path.title)}</h3><p className="mt-2 flex-1 text-sm leading-6 text-ink-secondary">{t(path.summary)}</p><p className="mt-3 text-xs text-slate-600">{t('{count} courses', { count: path.courses })}</p></Link>)}</div>
    </section>}

    <section aria-labelledby="df-skills-title" className={`${panelClass} mb-10`}>
      <Heading id="df-skills-title" title="Competencies">{t('A competency counts as demonstrated when the listed exams and practical exercises are both passed. An exam alone is not enough.')}</Heading>
      <ul className="divide-y divide-line">{COMPETENCIES.map(item => { const state = competencyProgress(item, academy); return <li key={item.id}><details className="group py-3"><summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 rounded focus:outline-none focus:ring-2 focus:ring-brand-500">
        {state.demonstrated ? <CheckCircle2 size={16} aria-hidden="true" className="text-emerald-700" /> : <Circle size={16} aria-hidden="true" className="text-slate-400" />}
        <span className="min-w-0 flex-1 font-semibold">{t(item.title)}</span>
        <span className="text-xs text-slate-600">{t(item.difficulty)}</span>
        <span className={`text-xs ${state.demonstrated ? 'font-semibold text-emerald-700' : 'text-slate-600'}`}>{state.demonstrated ? t('Demonstrated') : t('Exams {exams}, practice {practice}', { exams: `${state.exams}/${item.courses.length}`, practice: `${state.practicals}/${item.practicals.length}` })}</span>
      </summary>
        <div className="mt-3 grid gap-5 pl-7 text-sm leading-6 md:grid-cols-2">
          <div><p className="text-ink-secondary">{t(item.description)}</p><ul className="mt-2 list-disc space-y-1 pl-5 text-ink-secondary">{item.criteria.map(text => <li key={text}>{t(text)}</li>)}</ul></div>
          <div><p className="font-semibold">{t('Required courses')}</p><ul className="mt-1 space-y-1">{item.courses.map(id => <li key={id}><Link className={linkClass} to={courseHref(id)}>{t(COURSE_BY_ID[id].title)}</Link></li>)}</ul>
            <p className="mt-3 font-semibold">{t('Required practical exercises')}</p><ul className="mt-1 space-y-1">{item.practicals.map(id => { const [pack, exercise] = id.split('/'); const python = pack === 'python'; const target = python ? EXERCISES.find(entry => entry.id === exercise) : CASE_BY_ID[pack]; const title = python ? target?.title : target?.exercises?.find(entry => entry.id === exercise)?.title ?? target?.title; return <li key={id}>{target ? <Link className={linkClass} to={python ? pythonHref(exercise) : labHref(pack, exercise)}>{title ? t(title) : id}</Link> : <span className="text-slate-600">{t('Not available yet')}</span>}</li> })}</ul></div>
        </div>
      </details></li> })}</ul>
    </section>

    <section aria-labelledby="df-tiers-title" className="mb-10">
      <Heading id="df-tiers-title" title="Self-study achievements">{t(DISCLAIMER)}</Heading>
      <ol className="grid gap-4 md:grid-cols-2">{tiers.map(tier => <li key={tier.id} className={`rounded-lg border p-5 ${tier.earned ? 'border-emerald-300 bg-emerald-50' : 'border-line bg-white'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{t(tier.title)}</h3><span className={`text-xs font-semibold ${tier.earned ? 'text-emerald-800' : 'text-slate-600'}`}>{tier.earned ? t('Earned') : t('{count} of {total} requirements met', { count: tier.requirements.filter(item => item.met).length, total: tier.requirements.length })}</span></div>
        <ul className="mt-3 space-y-2 text-sm">{tier.requirements.map(item => <li key={item.text} className="flex items-start gap-2">{item.met ? <CheckCircle2 size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-emerald-700" /> : <Circle size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-slate-400" />}<span className="min-w-0 flex-1 text-ink-secondary">{t(item.text)}</span>{item.total > 1 && <span className="font-mono text-xs tabular-nums text-slate-600">{item.value}/{item.total}</span>}</li>)}</ul>
      </li>)}</ol>
      <p className="mt-3 text-sm leading-6 text-slate-600">{t('These achievements and your investigation results are calculated and stored in this browser. Exam scores also sync to your account when online, where each exam is graded again; passing one adds a course certificate.')}</p>
    </section>

    <section aria-labelledby="df-rules-title" className={`${panelClass} mb-10`}>
      <Heading id="df-rules-title" title="Rules this academy holds you to">{t('These mistakes turn good analysis into wrong conclusions. The exams and the investigation feedback test every one of them.')}</Heading>
      <ul className="grid gap-x-8 gap-y-2 text-sm leading-6 text-ink-secondary sm:grid-cols-2">{Object.values(CORRECTNESS).map(text => <li key={text} className="border-l-2 border-amber-400 pl-3">{t(text)}</li>)}</ul>
      <p className="mt-5 text-sm leading-6 text-ink-secondary">{t('Examine only devices, accounts and data that you own or are authorised to examine. The skills of this academy do not grant that authorisation.')}</p>
    </section>

    <section aria-labelledby="df-library-title" className={panelClass}>
      <Heading id="df-library-title" title="Reference library" />
      <ul className="space-y-2 text-sm">{LIBRARY.map(entry => <li key={entry.url}><ExternalLink href={entry.url}>{entry.title}</ExternalLink> <span className="text-slate-600">— {t(entry.purpose)}</span></li>)}</ul>
    </section>
  </>
}
