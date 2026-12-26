import { useMemo, useState } from 'react'
import { Star, StarOff, Trash2 } from 'lucide-react'
import { useI18n } from '../../../../i18n/index.jsx'
import { eventsNear, filterEvents, timelineCsv } from '../../../../engine/forensics/timeline.js'
import { fromIso } from '../../../../engine/forensics/time.js'
import { sameRef } from '../../../../engine/forensics/refs.js'
import { downloadText } from '../../../../lib/download.js'
import { useLab } from '../store.js'
import { useDisplay } from '../display.js'
import { useOp } from '../useOp.js'
import { Empty, Loading, Pager, Problem, RefLink, Stamp } from '../parts.jsx'

const PAGE = 150
const parseUtc = value => { const text = value.trim(); return text ? fromIso(/Z$|[+-]\d{2}:?\d{2}$/.test(text) ? text.replace(' ', 'T') : `${text.replace(' ', 'T')}Z`)?.ms ?? null : null }

function Histogram({ data, onPick }) {
  const { t } = useI18n()
  if (!data?.counts.length) return null
  const max = Math.max(...data.counts), width = 720 / data.counts.length
  return <div className="mt-3 overflow-x-auto"><svg viewBox="0 0 720 84" className="h-20 w-full min-w-[320px]" role="img" aria-label={t('Events over time: {count} intervals, busiest has {max} events', { count: data.counts.length, max })}>
    {data.counts.map((count, index) => count ? <rect key={index} x={index * width + 0.5} width={Math.max(1, width - 1)} y={76 - (count / max) * 68} height={(count / max) * 68} className="fx-bar" onClick={() => onPick(data.from + index * data.width, data.from + (index + 1) * data.width - 1)}><title>{`${new Date(data.from + index * data.width).toISOString()} · ${count}`}</title></rect> : null)}
    <line x1="0" x2="720" y1="77" y2="77" className="fx-axis" />
  </svg></div>
}

function CaseTimeline() {
  const { t } = useI18n()
  const events = useLab(state => state.work.timeline)
  const manifest = useLab(state => state.manifest)
  const offset = useDisplay(state => state.offsetMinutes)
  const { updateEvent, toggleEvent } = useLab.getState()
  return <section aria-labelledby="fx-case-timeline" className="wb-card">
    <div className="flex flex-wrap items-center gap-2"><h2 id="fx-case-timeline" className="mr-auto text-sm font-bold">{t('Case timeline')} ({events.length})</h2>
      <button type="button" className="wb-button" disabled={!events.length} onClick={() => downloadText(timelineCsv(events.map(event => ({ ...event, iso: event.ms === null ? null : new Date(event.ms).toISOString(), source: '', kind: event.kind ?? '' })), offset), `${manifest.id}-timeline.csv`, 'text/csv;charset=utf-8')}>{t('Export CSV')}</button></div>
    <p className="wb-note mt-1">{t('Only events you add here count as your reconstruction. Edit the text so a reader understands what happened.')}</p>
    {!events.length ? <Empty>{t('Add events from the list below with the star button.')}</Empty> : <ol className="mt-3 space-y-2">{events.map(event => <li key={event.id} className="fx-event">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><Stamp ms={event.ms} /><RefLink value={event.ref} /><button type="button" className="wb-icon-button ml-auto" aria-label={t('Remove from case timeline')} title={t('Remove from case timeline')} onClick={() => toggleEvent(event)}><Trash2 size={13} /></button></div>
      <input className="wb-input mt-1 w-full" aria-label={t('Event description')} value={event.text} onChange={change => updateEvent(event.id, { text: change.target.value })} />
    </li>)}</ol>}
  </section>
}

/** Collects events from chosen sources, normalizes them to UTC and lets the learner build the case timeline. */
export default function Timeline() {
  const { t } = useI18n()
  const { evidence, work } = useLab()
  const { setSources, toggleEvent } = useLab.getState()
  const [filters, setFilters] = useState({ query: '', from: '', to: '' })
  const [near, setNear] = useState(null)
  const [offset, setOffset] = useState(0)
  const available = [...new Set([...evidence.filter(item => item.hasCopy).map(item => item.id), ...(work.sources ?? [])])]
  const sources = (work.sources ?? available).filter(ref => available.includes(ref))
  const { value, error, loading } = useOp('timeline.collect', { refs: sources, clocks: work.clocks }, sources.length > 0)
  const events = useMemo(() => {
    if (!value) return []
    const list = near ? eventsNear(value.events, near.ms, near.seconds) : value.events
    return filterEvents(list, { query: filters.query, from: parseUtc(filters.from), to: parseUtc(filters.to) })
  }, [value, filters, near])
  const unknown = value ? value.events.filter(event => event.ms === null).length : 0
  const setFilter = patch => { setFilters({ ...filters, ...patch }); setOffset(0) }
  const chosen = event => work.timeline.some(item => sameRef(item.ref, event.ref) && item.ms === event.ms && item.text.startsWith(event.text.slice(0, 20)))
  return <div className="wb-scroll h-full p-3 sm:p-4">
    <CaseTimeline />
    <section className="mt-5" aria-labelledby="fx-sources">
      <h2 id="fx-sources" className="text-sm font-bold">{t('All events')}</h2>
      {!available.length ? <Empty>{t('Make working copies in the evidence register first.')}</Empty> : <fieldset className="mt-2"><legend className="wb-note">{t('Sources on the timeline')}</legend><div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">{available.map(ref => <label key={ref} className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={sources.includes(ref)} onChange={() => setSources(sources.includes(ref) ? sources.filter(item => item !== ref) : [...sources, ref])} /><span className="wb-mono">{ref}</span></label>)}</div></fieldset>}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="wb-field min-w-0 flex-1">{t('Search events')}<input type="search" value={filters.query} onChange={event => setFilter({ query: event.target.value })} /></label>
        <label className="wb-field">{t('From (UTC)')}<input value={filters.from} placeholder="2026-03-02 02:00:00" onChange={event => setFilter({ from: event.target.value })} /></label>
        <label className="wb-field">{t('To (UTC)')}<input value={filters.to} placeholder="2026-03-02 03:00:00" onChange={event => setFilter({ to: event.target.value })} /></label>
        {near && <button type="button" className="wb-button" onClick={() => setNear(null)}>{t('Show all events again')}</button>}
      </div>
      <Problem>{error}</Problem>
      {value?.skipped.map(item => <Problem key={item.ref}>{`${item.ref}: ${item.reason}`}</Problem>)}
      {loading && <Loading />}
      {unknown > 0 && <p className="wb-banner mt-2">{t('{count} events come from a source whose time zone is not set. Set the clock of that source in the evidence register; until then they are not placed in time.', { count: unknown })}</p>}
      <Histogram data={value?.histogram} onPick={(from, to) => setFilter({ from: new Date(from).toISOString().slice(0, 19), to: new Date(to).toISOString().slice(0, 19) })} />
      {value && <>
        <p className="wb-note mt-2" role="status">{t('{shown} of {total} events', { shown: events.length, total: value.total })}</p>
        <Pager offset={offset} limit={PAGE} total={events.length} onChange={setOffset} />
        <div className="overflow-x-auto"><table className="wb-table"><thead><tr><th>{t('Add')}</th><th>{t('Time')}</th><th>{t('Source')}</th><th>{t('Kind')}</th><th>{t('Description')}</th><th>{t('Reference')}</th><th>{t('Stored value')}</th></tr></thead>
          <tbody>{events.slice(offset, offset + PAGE).map((event, index) => { const on = chosen(event); return <tr key={`${event.ref}-${event.kind}-${index}`}>
            <td><button type="button" className="wb-icon-button" aria-pressed={on} aria-label={on ? t('Remove from case timeline') : t('Add to case timeline')} title={on ? t('Remove from case timeline') : t('Add to case timeline')} onClick={() => toggleEvent(on ? work.timeline.find(item => sameRef(item.ref, event.ref) && item.ms === event.ms) : event)}>{on ? <Star size={14} className="fx-star" /> : <StarOff size={14} />}</button></td>
            <td>{event.ms === null ? <Stamp ms={null} /> : <button type="button" className="fx-ref" title={t('Show events within 5 minutes')} onClick={() => { setNear({ ms: event.ms, seconds: 300 }); setOffset(0) }}><Stamp ms={event.ms} /></button>}</td>
            <td>{event.source}</td><td>{event.kind}</td><td className="fx-wrap">{event.text}</td><td><RefLink value={event.ref} /></td><td className="wb-mono">{event.raw}</td></tr> })}</tbody></table></div>
        {near && <p className="wb-note mt-2">{t('Events within 5 minutes, nearest first. Closeness in time suggests a link; it does not prove one.')}</p>}
      </>}
    </section>
  </div>
}
