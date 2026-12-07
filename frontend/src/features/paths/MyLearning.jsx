import { Link } from 'react-router-dom'
import { api } from '../../api/client.js'
import { useI18n } from '../../i18n/index.jsx'
import { Badge, Button, ProgressBar } from '../../ui/index.js'
import { COMPETENCY_STATE } from './pathsModel.js'
import { useRemote } from './useRemote.js'

/** The paths the current player follows, with progress and a link to the next course. */
export function YourPaths({ player, title = 'Your learning paths' }) {
  const { t } = useI18n()
  const { data, error, retry } = useRemote(signal => api.paths.mine({ signal }), player?.id)
  if (!player?.id) return null
  return <section className="rounded-xl border border-line bg-white p-5" aria-label={t(title)}>
    <h2 className="text-lg font-semibold">{t(title)}</h2>
    {error ? <><p role="alert" className="mt-3 text-sm text-rose-700">{t('Your learning paths could not be loaded.')}</p><Button className="mt-3" size="sm" variant="secondary" onClick={retry}>{t('Try again')}</Button></>
      : !data ? <p className="mt-3 text-sm text-slate-600" role="status">{t('Loading your learning paths…')}</p>
        : data.paths.length ? <ul className="mt-4 grid gap-3 sm:grid-cols-2">{data.paths.map(entry => <li key={entry.path.id} className="rounded-lg border border-line p-4">
          <Link className="font-semibold text-brand-700 underline-offset-4 hover:underline" to={`/paths/${entry.path.id}`}>{entry.path.title}</Link>
          <ProgressBar className="mt-3" value={entry.passed_courses} max={entry.required_courses} label={t('{passed} of {required} required courses passed', { passed: entry.passed_courses, required: entry.required_courses })} />
          <p className="mt-2 text-xs text-slate-600">{t('{passed} of {required} required courses passed', { passed: entry.passed_courses, required: entry.required_courses })}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {entry.complete && <Badge tone={entry.verified ? 'success' : 'warning'}>{t(entry.verified ? 'Complete and verified' : 'Complete, not verified')}</Badge>}
            {entry.next_course && <Link className="text-sm text-brand-700 underline" to={entry.next_course.path}>{t('Continue: {title}', { title: entry.next_course.title })}</Link>}
          </div>
        </li>)}</ul>
          : <p className="mt-3 text-sm text-slate-600">{t('You do not follow a learning path yet.')} <Link className="text-brand-700 underline" to="/paths">{t('Browse learning paths')}</Link></p>}
  </section>
}

/** Mastered and in-progress competencies for the current player (server-graded exams only). */
export function YourCompetencies({ player }) {
  const { t } = useI18n()
  const { data, error, retry } = useRemote(signal => Promise.all([api.competencies.list({ signal }), api.competencies.mine({ signal })]), player?.id)
  if (!player?.id) return null
  const titles = Object.fromEntries((data?.[0]?.competencies ?? []).map(item => [item.id, item.title]))
  const states = data?.[1]?.competencies ?? []
  const shown = states.filter(item => item.state !== 'not_started')
  const mastered = states.filter(item => item.state === 'mastered').length
  return <section className="rounded-xl border border-line bg-white p-5" aria-label={t('Competencies')}>
    <h2 className="text-lg font-semibold">{t('Competencies')}</h2>
    <p className="mt-2 text-sm text-slate-600">{t('A competency is mastered when every related course exam is passed at its mastery threshold and graded on the server.')}</p>
    {error ? <><p role="alert" className="mt-3 text-sm text-rose-700">{t('Competencies could not be loaded.')}</p><Button className="mt-3" size="sm" variant="secondary" onClick={retry}>{t('Try again')}</Button></>
      : !data ? <p className="mt-3 text-sm text-slate-600" role="status">{t('Loading competencies…')}</p>
        : <>
          <p className="mt-3 text-sm font-medium">{t('{mastered} of {total} competencies mastered', { mastered, total: states.length })}</p>
          {shown.length ? <ul className="mt-3 grid gap-2 sm:grid-cols-2">{shown.map(item => <li key={item.competency_id} className="flex items-center justify-between gap-3 rounded-md border border-line px-3 py-2 text-sm">
            <span>{titles[item.competency_id] ?? item.competency_id}</span>
            <Badge tone={COMPETENCY_STATE[item.state].tone}>{t(COMPETENCY_STATE[item.state].label)} · {item.mastered_courses}/{item.total_courses}</Badge>
          </li>)}</ul> : <p className="mt-2 text-sm text-slate-600">{t('Read a lesson or take an exam in a related course to start a competency.')}</p>}
        </>}
  </section>
}
