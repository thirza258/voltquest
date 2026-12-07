import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { CheckCircle2, Circle, Clock, Lock } from 'lucide-react'
import { api } from '../../api/client.js'
import { useI18n } from '../../i18n/index.jsx'
import { usePlayerStore } from '../../store/playerStore.js'
import { AppHeader } from '../workspace/AppHeader.jsx'
import { Badge, Button, ProgressBar } from '../../ui/index.js'
import { COURSE_PROGRESS_EVENT } from '../courses/progressSync.js'
import { COMPETENCY_STATE, MODULE_STATUS, coursesById, estimateHours, passLabel, pathStanding } from './pathsModel.js'
import { useRemote } from './useRemote.js'

function CourseRow({ course, status, locked }) {
  const { t } = useI18n(), pass = passLabel(status?.passed_by)
  return <li className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2 first:border-t-0">
    <span className="flex items-center gap-2">
      {pass ? <CheckCircle2 size={16} className="text-emerald-600" aria-hidden="true" /> : locked ? <Lock size={16} className="text-slate-400" aria-hidden="true" /> : <Circle size={16} className="text-slate-400" aria-hidden="true" />}
      <Link className="text-sm font-medium text-brand-700 underline-offset-4 hover:underline" to={course.path}>{course.title}</Link>
    </span>
    <span className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
      {status && !pass && status.read > 0 && <span>{t('{read} of {lessons} lessons read', { read: status.read, lessons: status.lessons })}</span>}
      {pass && <Badge tone={pass.tone}>{t(pass.label)}</Badge>}
      <span className="inline-flex items-center gap-1"><Clock size={12} aria-hidden="true" />{t('{minutes} min', { minutes: course.minutes })}</span>
    </span>
  </li>
}

function ModuleCard({ module, index, state, statuses, titles }) {
  const { t } = useI18n(), meta = state ? MODULE_STATUS[state.status] : null, locked = state?.status === 'locked'
  return <li className="rounded-lg border border-line bg-white p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">{t('Module {number}', { number: index + 1 })}</p>
        <h3 className="mt-1 text-lg font-semibold text-ink">{module.title}</h3>
      </div>
      <div className="flex flex-wrap gap-2">
        {module.optional && <Badge tone="info">{t('Optional')}</Badge>}
        {meta && <Badge tone={meta.tone} dot>{t(meta.label)} · {state.passed}/{state.total}</Badge>}
      </div>
    </div>
    <p className="mt-2 text-sm leading-6 text-slate-600">{module.summary}</p>
    {module.requires.length > 0 && <p className="mt-2 text-xs text-slate-500">{t('Unlocks after: {modules}', { modules: module.requires.map(id => titles[id] ?? id).join(', ') })}</p>}
    {locked && <p className="mt-2 rounded-md bg-slate-50 p-2 text-xs text-slate-600">{t('Locked in this path. The courses stay open: study them any time, and their passes count here once the module unlocks.')}</p>}
    <ul className="mt-3">{module.courses.map(course => <CourseRow key={course.id} course={course} status={statuses[course.id]} locked={locked} />)}</ul>
  </li>
}

function Competencies({ competencies, states }) {
  const { t } = useI18n()
  if (!competencies.length) return null
  return <section aria-labelledby="path-competencies">
    <h2 id="path-competencies" className="text-xl font-semibold">{t('Competencies')}</h2>
    <p className="mt-2 text-sm text-slate-600">{t('A competency is mastered when every related course exam is passed at its mastery threshold and graded on the server. Self-reported passes from browser history do not count.')}</p>
    <ul className="mt-4 grid gap-3 md:grid-cols-2">{competencies.map(item => {
      const state = states[item.id], meta = state ? COMPETENCY_STATE[state.state] : null
      return <li key={item.id} id={`competency-${item.id}`} className="scroll-mt-16 rounded-lg border border-line bg-white p-4 target:ring-2 target:ring-brand-500">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{item.title}</h3>{meta && <Badge tone={meta.tone}>{t(meta.label)} · {state.mastered_courses}/{state.total_courses}</Badge>}</div>
        <p className="mt-2 text-sm text-slate-600">{item.description}</p>
        <details className="mt-2 text-sm"><summary className="cursor-pointer text-brand-700">{t('Evidence and criteria')}</summary>
          <p className="mt-2 text-slate-600">{item.assessment_criteria} {t('Mastery threshold: {percent}%.', { percent: item.mastery_threshold })}</p>
          <ul className="mt-2 space-y-1">{item.courses.map(course => {
            const evidence = state?.evidence.find(entry => entry.course_id === course.id)
            return <li key={course.id} className="flex items-center justify-between gap-2"><Link className="text-brand-700 underline" to={course.path}>{course.title}</Link>
              <span className="flex items-center gap-1 text-xs text-slate-600">{evidence?.meets_threshold && <CheckCircle2 size={12} className="text-emerald-600" aria-hidden="true" />}{evidence?.best_percent != null ? t('Best {percent}%', { percent: evidence.best_percent }) : evidence?.imported_best_percent != null ? t('Self-reported only') : t('No graded exam yet')}</span></li>
          })}</ul>
        </details>
      </li>
    })}</ul>
  </section>
}

function Enrollment({ path, progress, onChange, courses }) {
  const { t } = useI18n(), [busy, setBusy] = useState(false), [error, setError] = useState('')
  async function toggle() {
    setBusy(true); setError('')
    try { onChange(progress.enrolled ? await api.paths.leave(path.id).then(() => null) : await api.paths.enroll(path.id)) } catch (failure) { setError(failure.message) } finally { setBusy(false) }
  }
  const standing = pathStanding(progress), next = progress.next_course_id ? courses[progress.next_course_id] : null
  return <section className="rounded-lg border border-line bg-white p-5" aria-label={t('Your progress in this path')}>
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-[16rem] flex-1">
        <ProgressBar value={progress.passed_courses} max={progress.required_courses} tone={progress.complete ? 'success' : 'brand'} label={t('Required courses passed')} />
        <p className="mt-2 text-sm text-ink">{t(standing, { passed: progress.passed_courses, required: progress.required_courses })}</p>
        {progress.passed_courses > progress.verified_courses && !progress.complete && <p className="mt-1 text-xs text-slate-600">{t('{count} of these passes are self-reported from browser history.', { count: progress.passed_courses - progress.verified_courses })}</p>}
        {next && <Link className="mt-3 inline-block text-sm font-medium text-brand-700 underline" to={next.path}>{t('Continue: {title}', { title: next.title })}</Link>}
      </div>
      <div className="text-right">
        {progress.enrolled && <p className="mb-2 text-xs text-slate-600">{t('Following since {date}', { date: progress.enrolled_at.slice(0, 10) })}</p>}
        <Button variant={progress.enrolled ? 'secondary' : 'primary'} disabled={busy} onClick={toggle}>{t(progress.enrolled ? 'Stop following this path' : 'Follow this path')}</Button>
        {error && <p role="alert" className="mt-2 text-xs text-rose-700">{t(error)}</p>}
      </div>
    </div>
  </section>
}

export default function PathPage() {
  const { t } = useI18n(), { pathId } = useParams(), player = usePlayerStore(state => state.player)
  const definition = useRemote(signal => api.paths.get(pathId, { signal }), pathId)
  const live = useRemote(signal => api.paths.progress(pathId, { signal }), player?.id ? `${pathId}:${player.id}` : null)
  const progress = live.data
  const { reload, replace } = live
  useEffect(() => {
    window.addEventListener(COURSE_PROGRESS_EVENT, reload)
    return () => window.removeEventListener(COURSE_PROGRESS_EVENT, reload)
  }, [reload])
  const path = definition.data
  const { hash } = useLocation()
  // Search links to a competency as /paths/:id#competency-:id; the anchor exists only after loading.
  useEffect(() => {
    if (!path || !hash) return
    const target = document.getElementById(decodeURIComponent(hash.slice(1)))
    target?.scrollIntoView?.({ block: 'start' })
    target?.querySelector('details')?.setAttribute('open', '')
  }, [path, hash])

  if (definition.error) {
    return <div className="min-h-screen bg-surface-page"><AppHeader /><main className="mx-auto max-w-4xl px-4 py-8 sm:px-8">
      <Link to="/paths" className="text-sm text-brand-700 underline">{t('All learning paths')}</Link>
      {definition.status === 404 ? <h1 className="mt-5 text-2xl font-semibold">{t('This learning path does not exist.')}</h1>
        : <><p role="alert" className="mt-5 text-sm text-rose-700">{t('This learning path could not be loaded.')}</p><Button className="mt-3" variant="secondary" onClick={definition.retry}>{t('Try again')}</Button></>}
    </main></div>
  }
  if (!path) return <div className="min-h-screen bg-surface-page"><AppHeader /><main className="mx-auto max-w-4xl px-4 py-8 sm:px-8"><p role="status">{t('Loading learning path…')}</p></main></div>

  const courses = coursesById(path), titles = Object.fromEntries(path.modules.map(module => [module.id, module.title]))
  const moduleStates = Object.fromEntries((progress?.modules ?? []).map(entry => [entry.module_id, entry]))
  const courseStates = Object.fromEntries((progress?.courses ?? []).map(entry => [entry.course_id, entry]))
  const competencyStates = Object.fromEntries((progress?.competencies ?? []).map(entry => [entry.competency_id, entry]))
  function changed(value) {
    if (value) replace(value)
    else reload()
  }

  return <div className="min-h-screen bg-surface-page"><AppHeader /><main className="mx-auto max-w-4xl space-y-7 px-4 py-8 sm:px-8">
    <Link to="/paths" className="text-sm text-brand-700 underline">{t('All learning paths')}</Link>
    <header>
      <p className="text-xs font-semibold uppercase tracking-widest text-brand-700">{path.category}</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">{path.title}</h1>
      <p className="mt-3 text-base leading-relaxed text-ink-secondary">{path.summary}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Badge tone="brand">{t(path.difficulty_from)}{path.difficulty_to !== path.difficulty_from ? ` → ${t(path.difficulty_to)}` : ''}</Badge>
        <Badge>{t('{count} courses', { count: path.course_count })}</Badge>
        <Badge><Clock size={12} />{t('About {hours} hours', { hours: estimateHours(path.estimated_minutes) })}</Badge>
        {path.optional_course_count > 0 && <Badge tone="info">{t('{count} optional courses', { count: path.optional_course_count })}</Badge>}
        <Badge>{t('Version {version}', { version: path.version })}</Badge>
      </div>
    </header>
    {!player?.id ? <p className="rounded-lg border border-line bg-white p-4 text-sm text-slate-600">{t('Connect to the server to follow this path and see which modules you have completed. Every course stays open.')}</p>
      : live.error && !progress ? <div className="rounded-lg border border-line bg-white p-4"><p role="alert" className="text-sm text-rose-700">{t('Your progress in this path could not be loaded.')}</p><Button className="mt-3" size="sm" variant="secondary" onClick={live.retry}>{t('Try again')}</Button></div>
        : progress ? <Enrollment path={path} progress={progress} courses={courses} onChange={changed} />
          : <p role="status" className="text-sm text-slate-600">{t('Loading your progress…')}</p>}
    <section className="space-y-3">
      <p className="text-base leading-relaxed text-ink">{path.introduction}</p>
      <h2 className="pt-2 text-xl font-semibold">{t('What you will be able to do')}</h2>
      <ul className="list-disc space-y-1 pl-6 text-sm leading-6 text-slate-700">{path.objectives.map(objective => <li key={objective}>{objective}</li>)}</ul>
    </section>
    <section aria-labelledby="path-modules">
      <h2 id="path-modules" className="text-xl font-semibold">{t('Modules')}</h2>
      <p className="mt-2 text-sm text-slate-600">{t('Modules unlock in order. A course counts toward the path when you pass its exam with at least 80%, and a module completes when all of its courses are passed after the modules before it. The path is complete when every required module is complete.')}</p>
      <ol className="mt-4 space-y-4">{path.modules.map((module, index) => <ModuleCard key={module.id} module={module} index={index} state={moduleStates[module.id]} statuses={courseStates} titles={titles} />)}</ol>
    </section>
    <Competencies competencies={path.competencies} states={competencyStates} />
    {path.next_steps.length > 0 && <section aria-labelledby="path-next"><h2 id="path-next" className="text-xl font-semibold">{t('Recommended next paths')}</h2><ul className="mt-3 flex flex-wrap gap-3">{path.next_steps.map(next => <li key={next.id}><Link className="text-sm font-medium text-brand-700 underline" to={`/paths/${next.id}`}>{next.title}</Link></li>)}</ul></section>}
  </main></div>
}
