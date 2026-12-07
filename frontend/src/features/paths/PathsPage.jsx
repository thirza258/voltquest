import { Link } from 'react-router-dom'
import { ArrowRight, Clock, Route } from 'lucide-react'
import { api } from '../../api/client.js'
import { useI18n } from '../../i18n/index.jsx'
import { usePlayerStore } from '../../store/playerStore.js'
import { AppHeader } from '../workspace/AppHeader.jsx'
import { Badge, Button } from '../../ui/index.js'
import { estimateHours } from './pathsModel.js'
import { YourPaths } from './MyLearning.jsx'
import { useRemote } from './useRemote.js'

export function PathCard({ path }) {
  const { t } = useI18n()
  return <li className="flex flex-col rounded-lg border border-line bg-white p-5">
    <p className="text-xs font-semibold uppercase tracking-widest text-brand-700">{path.category}</p>
    <h2 className="mt-2 text-lg font-semibold text-ink"><Link className="hover:underline" to={`/paths/${path.id}`}>{path.title}</Link></h2>
    <p className="mt-2 flex-1 text-sm leading-6 text-slate-600">{path.summary}</p>
    <div className="mt-4 flex flex-wrap gap-2">
      <Badge tone="brand">{t(path.difficulty_from)}{path.difficulty_to !== path.difficulty_from ? ` → ${t(path.difficulty_to)}` : ''}</Badge>
      <Badge>{t('{count} courses', { count: path.course_count })}</Badge>
      <Badge><Clock size={12} />{t('About {hours} hours', { hours: estimateHours(path.estimated_minutes) })}</Badge>
    </div>
    <Link className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-brand-700 underline-offset-4 hover:underline" to={`/paths/${path.id}`}>{t('View path')}<ArrowRight size={14} /></Link>
  </li>
}

export default function PathsPage() {
  const { t } = useI18n(), player = usePlayerStore(state => state.player)
  const { data, error, retry } = useRemote(signal => api.paths.list({ signal }), 'paths')
  return <div className="min-h-screen bg-surface-page"><AppHeader /><main className="mx-auto max-w-6xl space-y-7 px-4 py-8 sm:px-8">
    <Link to="/courses" className="text-sm text-brand-700 underline">{t('All courses')}</Link>
    <header className="max-w-3xl">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-brand-700"><Route size={14} />{t('Learning paths')}</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{t('Follow a route from first principles to a capstone')}</h1>
      <p className="mt-4 text-base leading-relaxed text-ink-secondary">{t('A learning path puts existing courses into modules, in order, and tracks which modules you have completed. Every course stays open on its own page: a path decides the order and what counts as done, never what you may study.')}</p>
    </header>
    <YourPaths player={player} />
    {error ? <div className="rounded-lg border border-line bg-white p-5"><p role="alert" className="text-sm text-rose-700">{t('Learning paths could not be loaded. Courses remain available from the course catalogue.')}</p><Button className="mt-3" variant="secondary" onClick={retry}>{t('Try again')}</Button></div>
      : !data ? <p role="status" className="text-sm text-slate-600">{t('Loading learning paths…')}</p>
        : <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3" aria-label={t('All learning paths')}>{data.paths.map(path => <PathCard key={path.id} path={path} />)}</ul>}
  </main></div>
}
