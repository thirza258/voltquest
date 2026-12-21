import { Link } from 'react-router-dom'
import { CheckCircle2, Circle, Lock } from 'lucide-react'
import { useI18n } from '../../i18n/index.jsx'
import { courseHref } from './content.js'

export const panelClass = 'min-w-0 rounded-lg border border-line bg-white p-5 sm:p-6'
export const linkClass = 'rounded font-medium text-brand-700 underline underline-offset-4 focus:outline-none focus:ring-2 focus:ring-brand-500'
export const primaryButton = 'inline-flex items-center rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white focus:outline-none focus:ring-2 focus:ring-brand-500'
export const secondaryButton = 'inline-flex items-center rounded-md border border-brand-600 px-4 py-2 text-sm font-semibold text-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500'
export const fieldClass = 'w-full min-w-0 rounded-md border border-line-strong bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500'

const LEVEL_TONE = {
  beginner: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  intermediate: 'border-sky-300 bg-sky-50 text-sky-900',
  advanced: 'border-violet-300 bg-violet-50 text-violet-900',
  expert: 'border-amber-300 bg-amber-50 text-amber-900',
}
const LEVEL_SHORT = { beginner: 'Level 1', intermediate: 'Level 2', advanced: 'Level 3', expert: 'Level 4' }

/** Level chip; the text names the level, so colour is never the only signal. */
export function LevelChip({ level, title }) {
  const { t } = useI18n()
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${LEVEL_TONE[level]}`}>{t(LEVEL_SHORT[level])} · {t(title)}</span>
}

/** Level status with an icon and words: completed, available or locked. */
export function StatusText({ status }) {
  const { t } = useI18n()
  const Icon = status === 'completed' ? CheckCircle2 : status === 'locked' ? Lock : Circle
  const label = { completed: 'Completed', available: 'Available', locked: 'Locked until the previous level is complete' }[status]
  return <span className={`inline-flex items-center gap-1 text-xs font-medium ${status === 'completed' ? 'text-emerald-700' : status === 'locked' ? 'text-slate-600' : 'text-brand-700'}`}><Icon size={14} aria-hidden="true" />{t(label)}</span>
}

/** A course card for hub, level and search lists. */
export function CourseCard({ course, progress, levelTitle }) {
  const { t } = useI18n()
  const passed = progress.bestPercent >= course.exam.passPercent
  return <Link to={courseHref(course.id)} className={`${panelClass} flex flex-col hover:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500`}>
    <div className="flex flex-wrap items-center justify-between gap-2"><LevelChip level={course.level} title={levelTitle} /><span className="text-xs text-slate-600">{t('Course {number}', { number: course.order })} · {course.minutes} {t('min')}</span></div>
    <h3 className="mt-3 text-lg font-semibold">{t(course.title)}</h3>
    <p className="mt-2 flex-1 text-sm leading-6 text-ink-secondary">{t(course.summary)}</p>
    <p className="mt-3 text-xs text-slate-600">{t('4 sections · interactive lab · code exercise · 5-question exam')}</p>
    <div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-line pt-3 text-sm">
      <span className={passed ? 'font-semibold text-emerald-700' : 'text-slate-600'}>{passed ? `${t('Passed')} · ${progress.bestPercent}%` : t('{count} of {total} sections read', { count: progress.read.length, total: course.lessons.length })}</span>
      <span className="font-semibold text-brand-700">{t('Open course')} →</span>
    </div>
  </Link>
}

/** Text progress bar with an accessible value. */
export function Meter({ value, total, label }) {
  const { t } = useI18n()
  const percent = total ? Math.round((100 * value) / total) : 0
  return <div>
    <div className="flex justify-between text-sm"><span>{t(label)}</span><span className="font-mono tabular-nums">{value} / {total}</span></div>
    <div className="mt-1 h-2 rounded-full bg-slate-200" role="progressbar" aria-label={t(label)} aria-valuemin={0} aria-valuemax={total} aria-valuenow={value} aria-valuetext={`${value} / ${total}`}><div className="h-2 rounded-full bg-brand-600" style={{ width: `${percent}%` }} /></div>
  </div>
}
