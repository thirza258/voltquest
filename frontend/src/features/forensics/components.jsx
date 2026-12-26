import { Link } from 'react-router-dom'
import { CheckCircle2, Clock } from 'lucide-react'
import { useI18n } from '../../i18n/index.jsx'
import { completionOf } from './academy.js'
import { MODE_LABELS, courseHref } from './content.js'

export const panelClass = 'min-w-0 rounded-lg border border-line bg-white p-5 sm:p-6'
export const linkClass = 'rounded font-medium text-brand-700 underline underline-offset-4 focus:outline-none focus:ring-2 focus:ring-brand-500'
export const primaryButton = 'inline-flex items-center gap-2 rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2'
export const secondaryButton = 'inline-flex items-center gap-2 rounded-md border border-brand-600 px-4 py-2 text-sm font-semibold text-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500'
export const fieldClass = 'mt-1 h-10 w-full min-w-0 rounded-md border border-line-strong bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500'
export const cardClass = 'flex min-w-0 flex-col rounded-lg border border-line bg-white p-5 hover:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500'

export const LEVEL_TITLES = { beginner: 'Digital Evidence Foundations', intermediate: 'Practical Forensic Investigation', advanced: 'Specialized Forensic Analysis', expert: 'Forensic Research & Complex Investigations' }
const LEVEL_TONE = { beginner: 'border-emerald-300 bg-emerald-50 text-emerald-900', intermediate: 'border-sky-300 bg-sky-50 text-sky-900', advanced: 'border-violet-300 bg-violet-50 text-violet-900', expert: 'border-amber-300 bg-amber-50 text-amber-900' }
export const LEVEL_SHORT = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', expert: 'Expert' }

export function LevelChip({ level }) {
  const { t } = useI18n()
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${LEVEL_TONE[level]}`}>{t(LEVEL_SHORT[level])}</span>
}

/** Course and case codes, drawn like the label on an evidence bag. */
export function CaseTag({ children }) { return <span className="inline-flex shrink-0 items-center rounded border border-dashed border-line-strong bg-surface-page px-1.5 py-0.5 font-mono text-xs text-slate-700">{children}</span> }

/** Accessible count bar. */
export function Meter({ value, total, label }) {
  const { t } = useI18n()
  return <div>
    <div className="flex justify-between gap-3 text-sm"><span>{t(label)}</span><span className="font-mono tabular-nums">{value} / {total}</span></div>
    <div className="mt-1 h-2 rounded-full bg-slate-200" role="progressbar" aria-label={t(label)} aria-valuemin={0} aria-valuemax={total} aria-valuenow={value} aria-valuetext={`${value} / ${total}`}><div className="h-2 rounded-full bg-brand-600" style={{ width: `${total ? Math.round((100 * value) / total) : 0}%` }} /></div>
  </div>
}

export function Notice({ children }) { return <p className="rounded-md border border-line bg-surface-sunken p-3 text-xs leading-5 text-slate-700">{children}</p> }
export function TextLink({ to, children }) { return <Link to={to} className={linkClass}>{children}</Link> }
export function ExternalLink({ href, children }) { return <a href={href} target="_blank" rel="noopener noreferrer" className={linkClass}>{children}</a> }

/** `items`: `[{ label, to }]`; the last one is the current page. */
export function Crumbs({ items }) {
  const { t } = useI18n()
  return <nav aria-label={t('Breadcrumb')} className="text-sm"><ol className="flex flex-wrap items-center gap-x-2 gap-y-1">{items.map((item, index) => index < items.length - 1
    ? <li key={item.to} className="flex items-center gap-2"><Link to={item.to} className={linkClass}>{t(item.label)}</Link><span aria-hidden="true">/</span></li>
    : <li key={item.label} aria-current="page" className="text-slate-600">{t(item.label)}</li>)}</ol></nav>
}

/** Course bodies exist in English and Indonesian; other languages read the English text. */
export function LanguageNotice() {
  const { t, locale } = useI18n()
  return ['en', 'id'].includes(locale) ? null : <p className="mb-5 text-sm leading-6 text-slate-600">{t('Course texts, questions and investigation files of this academy are in English and Indonesian. Navigation, titles and summaries are translated.')}</p>
}

/** Exam state of a course in words, so colour is never the only signal. */
export function CourseStatus({ course, progress }) {
  const { t } = useI18n()
  const state = completionOf(course, progress)
  if (state === 'passed') return <span className="inline-flex items-center gap-1 font-semibold text-emerald-700"><CheckCircle2 size={14} aria-hidden="true" />{t('Passed')} · {progress.bestPercent}%</span>
  return <span className="text-slate-600">{state === 'started' ? t('{count} of {total} lessons read', { count: progress.read.length, total: course.lessons.length }) : t('Not started')}</span>
}

export function CourseCard({ course, progress, codes = {} }) {
  const { t } = useI18n()
  return <Link to={courseHref(course.id)} className={cardClass}>
    <div className="flex flex-wrap items-center gap-2"><CaseTag>{course.code}</CaseTag><LevelChip level={course.level} /><span className="ml-auto inline-flex items-center gap-1 text-xs text-slate-600"><Clock size={12} aria-hidden="true" />{t('{minutes} min', { minutes: course.minutes })}</span></div>
    <h3 className="mt-3 text-lg font-semibold leading-snug text-ink">{t(course.title)}</h3>
    <p className="mt-2 flex-1 text-sm leading-6 text-ink-secondary">{t(course.summary)}</p>
    <p className="mt-3 text-xs text-slate-600">{t(MODE_LABELS[course.mode])}{course.prerequisites.length > 0 && <> · {t('Builds on {codes}', { codes: course.prerequisites.map(id => codes[id] ?? id).join(', ') })}</>}</p>
    <div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-line pt-3 text-sm"><CourseStatus course={course} progress={progress} /><span className="font-semibold text-brand-700" aria-hidden="true">{t('Open course')} →</span></div>
  </Link>
}
