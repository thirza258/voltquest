import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Search } from 'lucide-react'
import { api } from '../../api/client.js'
import { useI18n } from '../../i18n/index.jsx'
import { AppHeader } from '../workspace/AppHeader.jsx'
import { Badge, Button } from '../../ui/index.js'
import { useRemote } from '../paths/useRemote.js'
import { PAGE_SIZE, TYPES, TYPE_LABELS, TYPE_PLURALS, pageCount, readSearchParams, searchRequest } from './searchModel.js'

const fieldClass = 'h-10 rounded-md border border-line-strong bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500'

function Difficulty({ value }) {
  const { t } = useI18n()
  return value.split(' → ').map(part => t(part)).join(' → ')
}

function Result({ item }) {
  const { t } = useI18n()
  return <li className="rounded-lg border border-line bg-white p-4">
    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
      <Badge tone={item.type === 'path' ? 'brand' : item.type === 'thread' || item.type === 'project' ? 'info' : 'neutral'}>{t(TYPE_LABELS[item.type])}</Badge>
      {item.category && <span>{t(item.category.label)}</span>}
      {item.difficulty && <span>· <Difficulty value={item.difficulty} /></span>}
      {item.date && <span>· {item.date.slice(0, 10)}</span>}
    </div>
    <h2 className="mt-2 text-base font-semibold"><Link className="text-brand-700 underline-offset-4 hover:underline" to={item.url}>{item.title}</Link></h2>
    {item.summary && <p className="mt-1 text-sm leading-6 text-slate-600">{item.summary}</p>}
  </li>
}

export default function SearchPage() {
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const state = readSearchParams(params)
  const [draft, setDraft] = useState(state.q)
  useEffect(() => { setDraft(state.q) }, [state.q])

  function update(changes, { replace = false } = {}) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      next.delete(key)
      for (const item of Array.isArray(value) ? value : [value]) if (item) next.append(key, item)
    }
    if (!('page' in changes)) next.delete('page')
    setParams(next, { replace })
  }

  // Typing searches after a pause; the address keeps every search linkable and Back restores it.
  useEffect(() => {
    if (draft === state.q) return undefined
    const timer = setTimeout(() => update({ q: draft.trim() ? draft : '' }, { replace: true }), 350)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft])

  const request = searchRequest(state)
  const result = useRemote(signal => api.search.query(request, { signal }), JSON.stringify(request))
  const wantSuggestions = draft.trim().length >= 2
  const suggestions = useRemote(signal => api.search.suggest(draft.trim(), { signal }), wantSuggestions ? draft.trim() : null)
  const data = result.data
  const counts = Object.fromEntries((data?.facets.types ?? []).map(facet => [facet.id, facet.count]))
  const pages = pageCount(data?.total ?? 0)

  function toggleType(kind) {
    update({ type: state.types.includes(kind) ? state.types.filter(item => item !== kind) : [...state.types, kind] })
  }

  return <div className="min-h-screen bg-surface-page"><AppHeader /><main className="mx-auto max-w-4xl space-y-5 px-4 py-8 sm:px-8">
    <h1 className="text-3xl font-semibold tracking-tight text-ink">{t('Search')}</h1>
    <form role="search" onSubmit={event => { event.preventDefault(); update({ q: draft.trim() ? draft : '' }) }}>
      <label className="block text-sm font-medium text-ink-secondary" htmlFor="site-search">{t('Search courses, learning paths, tutorials, levels, projects and discussions')}</label>
      <div className="mt-2 flex gap-2">
        <input id="site-search" type="search" value={draft} onChange={event => setDraft(event.target.value)} maxLength={200} autoComplete="off" className={`${fieldClass} min-w-0 flex-1`} placeholder={t('For example: subnetting, PWM, OpenCV contours')} />
        <Button type="submit" size="lg" icon={<Search size={14} aria-hidden="true" />}>{t('Search')}</Button>
      </div>
    </form>
    {wantSuggestions && suggestions.data?.suggestions.length > 0 && <nav aria-label={t('Suggestions')} className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-slate-500">{t('Jump to')}:</span>
      {suggestions.data.suggestions.map(item => <Link key={item.url} className="rounded-md border border-line bg-white px-2 py-1 text-brand-700 hover:border-brand-600" to={item.url}>{item.title}</Link>)}
    </nav>}

    <div className="flex flex-wrap gap-2" role="group" aria-label={t('Content types')}>
      <button type="button" aria-pressed={state.types.length === 0} onClick={() => update({ type: [] })} className={`rounded-md border px-3 py-1 text-sm ${state.types.length === 0 ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-line bg-white'}`}>{t('All')}</button>
      {TYPES.filter(kind => counts[kind] || state.types.includes(kind)).map(kind => <button key={kind} type="button" aria-pressed={state.types.includes(kind)} onClick={() => toggleType(kind)} className={`rounded-md border px-3 py-1 text-sm ${state.types.includes(kind) ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-line bg-white'}`}>{t(TYPE_PLURALS[kind])} <span className="text-slate-500">{counts[kind] ?? 0}</span></button>)}
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="space-y-1 text-sm text-ink-secondary"><span>{t('Difficulty')}</span><select className={`${fieldClass} w-full`} value={state.difficulty} onChange={event => update({ difficulty: event.target.value })}>
        <option value="">{t('All levels')}</option>
        {['Fundamental', 'Intermediate', 'Advanced'].map(level => { const facet = data?.facets.difficulties.find(item => item.id === level); return <option key={level} value={level}>{t(level)}{facet ? ` (${facet.count})` : ''}</option> })}
      </select></label>
      <label className="space-y-1 text-sm text-ink-secondary"><span>{t('Category')}</span><select className={`${fieldClass} w-full`} value={state.category} onChange={event => update({ category: event.target.value })}>
        <option value="">{t('All categories')}</option>
        {state.category && !data?.facets.categories.some(item => item.id === state.category) && <option value={state.category}>{state.category}</option>}
        {(data?.facets.categories ?? []).map(item => <option key={item.id} value={item.id}>{t(item.label)} ({item.count})</option>)}
      </select></label>
      <label className="space-y-1 text-sm text-ink-secondary"><span>{t('Sort by')}</span><select className={`${fieldClass} w-full`} value={state.sort} onChange={event => update({ sort: event.target.value === 'recent' ? 'recent' : '' })}>
        <option value="relevance">{t('Relevance')}</option><option value="recent">{t('Most recent activity')}</option>
      </select></label>
    </div>

    {result.error ? <div className="rounded-lg border border-line bg-white p-5"><p role="alert" className="text-sm text-rose-700">{t(result.status === 429 ? 'Too many searches from this connection. Wait a minute and try again.' : 'Search is not available right now. Courses and learning paths remain available from their own pages.')}</p><Button className="mt-3" variant="secondary" onClick={result.retry}>{t('Try again')}</Button></div>
      : !data ? <p role="status" className="text-sm text-slate-600">{t('Searching…')}</p>
        : <section aria-label={t('Search results')} className="space-y-4">
          <p role="status" className="text-sm text-slate-600">{data.total === 1 ? t('1 result') : t('{count} results', { count: data.total })}</p>
          {data.total === 0 ? <div className="rounded-lg border border-line bg-white p-5">
            <p className="font-medium">{state.q ? t('No results for “{query}”.', { query: state.q }) : t('Nothing matches these filters.')}</p>
            <p className="mt-2 text-sm text-slate-600">{t('Try fewer or shorter words, or remove a filter. Course and path text is in English.')}</p>
            {data.recommendations.length > 0 && <><h2 className="mt-4 text-sm font-semibold">{t('Start with a learning path')}</h2><ul className="mt-2 space-y-1">{data.recommendations.map(item => <li key={item.url}><Link className="text-sm text-brand-700 underline" to={item.url}>{item.title}</Link></li>)}</ul></>}
          </div> : <ol className="space-y-3">{data.results.map(item => <Result key={`${item.type}:${item.id}`} item={item} />)}</ol>}
          {pages > 1 && <nav aria-label={t('Result pages')} className="flex items-center justify-between gap-3">
            <Button variant="secondary" disabled={state.page <= 1} onClick={() => update({ page: state.page > 2 ? String(state.page - 1) : '' })} icon={<ArrowLeft size={14} aria-hidden="true" />}>{t('Previous')}</Button>
            <span className="text-sm text-slate-600">{t('Page {page} of {pages}', { page: state.page, pages })}</span>
            <Button variant="secondary" disabled={state.page >= pages} onClick={() => update({ page: String(state.page + 1) })} iconRight={<ArrowRight size={14} aria-hidden="true" />}>{t('Next')}</Button>
          </nav>}
          {data.total > PAGE_SIZE * pages && <p className="text-xs text-slate-500">{t('Only the first {count} results can be paged. Add a word or a filter to narrow the search.', { count: PAGE_SIZE * pages })}</p>}
        </section>}
  </main></div>
}
