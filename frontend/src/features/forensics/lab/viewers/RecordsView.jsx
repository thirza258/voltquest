import { Fragment, useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Star, StarOff } from 'lucide-react'
import { useI18n } from '../../../../i18n/index.jsx'
import { evidenceOf, sameRef } from '../../../../engine/forensics/refs.js'
import { useLab } from '../store.js'
import { useOp } from '../useOp.js'
import { BookmarkButton, Empty, Loading, Pager, Problem, RefLink, Stamp, Warnings } from '../parts.jsx'

const PAGE = 100

/** Counts per value of one field: the quickest way to see what is normal in a log and what is rare. */
function FieldCounts({ target, field, query, year, onPick }) {
  const { t } = useI18n()
  const { value } = useOp('records.count', { ref: target, field, query, year })
  if (!value) return <Loading />
  return <div className="mt-2 max-h-56 overflow-auto"><table className="wb-table"><thead><tr><th>{field}</th><th>{t('Count')}</th></tr></thead><tbody>{value.slice(0, 200).map(item => <tr key={item.value}><td><button type="button" className="fx-ref" onClick={() => onPick(`${field}="${item.value}"`)}>{item.value}</button></td><td>{item.count}</td></tr>)}</tbody></table></div>
}

/** A threshold rule over this source and, if the learner wants, others: the clocks of all of them are applied first. */
function Correlate({ target, columns, clocks }) {
  const { t } = useI18n()
  const evidence = useLab(state => state.evidence), added = useLab(state => state.work.sources)
  const { call } = useLab.getState()
  const [rule, setRule] = useState({ query: '', groupBy: '', count: 5, windowSeconds: 300, then: '' })
  const [others, setOthers] = useState([])
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const available = [...new Set([...evidence.filter(item => item.hasCopy).map(item => item.id), ...(added ?? [])])].filter(ref => ref !== target)
  const field = (name, label, props = {}) => <label className="wb-field">{t(label)}<input value={rule[name]} onChange={event => setRule({ ...rule, [name]: event.target.value })} {...props} /></label>
  const moment = row => <><Stamp ms={row.ms} /> <RefLink value={row.ref} /></>
  async function run(event) {
    event.preventDefault(); setError('')
    const refs = [target, ...others.filter(ref => available.includes(ref))]
    try { setResult(await call('records.correlate', { refs, clocks, rule: { ...rule, count: Number(rule.count) || 1, windowSeconds: Number(rule.windowSeconds) || 300, groupBy: rule.groupBy || null, then: rule.then || null } })) } catch (problem) { setError(problem.message) }
  }
  return <details className="wb-step mt-3"><summary><span className="wb-step-title">{t('Correlation rule')}</span></summary><div className="wb-step-body">
    <p className="wb-note">{t('Finds groups of matching rows close together in time, optionally followed by another event. A match is a lead to check, not a finding.')}</p>
    <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={run}>
      {field('query', 'Rows that match', { placeholder: 'result=failed' })}
      <label className="wb-field">{t('Group by')}<select value={rule.groupBy} onChange={event => setRule({ ...rule, groupBy: event.target.value })}><option value="">{t('No grouping')}</option>{columns.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
      {field('count', 'At least', { inputMode: 'numeric', className: 'w-16' })}{field('windowSeconds', 'Within (seconds)', { inputMode: 'numeric', className: 'w-24' })}
      {field('then', 'Then followed by', { placeholder: 'result=accepted' })}
      <button type="submit" className="wb-button">{t('Run rule')}</button>
      {available.length > 0 && <fieldset className="w-full"><legend className="wb-note">{t('Search these sources too. With grouping, a row counts only if it has the same field.')}</legend><div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">{available.map(ref => <label key={ref} className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={others.includes(ref)} onChange={() => setOthers(others.includes(ref) ? others.filter(item => item !== ref) : [...others, ref])} /><span className="wb-mono break-all">{ref}</span></label>)}</div></fieldset>}
    </form>
    <Problem>{error}</Problem>
    {result && (result.length ? <div className="mt-2 overflow-x-auto"><table className="wb-table"><thead><tr><th>{t('Group')}</th><th>{t('Count')}</th><th>{t('First')}</th><th>{t('Last')}</th><th>{t('Then')}</th></tr></thead><tbody>{result.map(item => <tr key={`${item.group}${item.from.ref}`}><td>{item.group}</td><td>{item.count}</td><td>{moment(item.from)}</td><td>{moment(item.to)}</td><td>{item.followed ? <>{moment(item.followed)} {item.followed.text}</> : ''}</td></tr>)}</tbody></table></div> : <p className="wb-note mt-2" role="status">{t('No group of rows matches this rule. Rows without a known time zone are not considered.')}</p>)}
  </div></details>
}

/** Table over any record source: filter, count, bookmark and add to the case timeline. */
export default function RecordsView({ target, type, focus = null }) {
  const { t } = useI18n()
  const clocks = useLab(state => state.work.clocks)
  const timeline = useLab(state => state.work.timeline)
  const toggleEvent = useLab(state => state.toggleEvent)
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const [open, setOpen] = useState(null)
  const [counting, setCounting] = useState('')
  const row = useRef(null)
  const clock = clocks[evidenceOf(target)] ?? null, year = clock?.year ?? undefined
  const { value, error, loading } = useOp('records.open', { ref: target, query, offset, limit: PAGE, year, clock, type })
  useEffect(() => { if (focus) { setQuery(''); setDraft(''); setOpen(focus) } }, [focus])
  const located = useOp('records.locate', { ref: target, record: focus, year, type }, Boolean(focus))
  const at = located.value?.index
  useEffect(() => { if (at >= 0) setOffset(Math.floor(at / PAGE) * PAGE) }, [at])
  // Only the panel scrolls: scrollIntoView would also move the page around the workbench.
  useEffect(() => { const panel = row.current?.closest('.wb-panel-body'); if (panel) panel.scrollTop += row.current.getBoundingClientRect().top - panel.getBoundingClientRect().top - panel.clientHeight / 2 }, [value, focus])
  if (error) return <Problem>{error}</Problem>
  if (!value && loading) return <Loading />
  if (!value) return <Empty>{t('No record view exists for this format.')}</Empty>
  // `message` repeats what the parsed fields already show, so it is a column only when little else was parsed.
  const parsed = value.columns.filter(name => !/^(?:time|timecreated|timestamp|date)$/i.test(name)), columns = (parsed.length > 4 ? parsed.filter(name => name !== 'message') : parsed).slice(0, 9)
  const apply = next => { setDraft(next); setQuery(next); setOffset(0) }
  return <div>
    <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); apply(draft) }}>
      <label className="wb-field min-w-0 flex-1">{t('Filter')}<input type="search" className="wb-mono" value={draft} placeholder={'user=ana -status:200 "exact phrase"'} onChange={event => setDraft(event.target.value)} /></label>
      <button type="submit" className="wb-button">{t('Apply filter')}</button>
      <label className="wb-field">{t('Count values of')}<select value={counting} onChange={event => setCounting(event.target.value)}><option value="">{t('Choose a field')}</option>{value.columns.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
    </form>
    <Warnings items={value.warnings} />
    {counting && <FieldCounts target={target} field={counting} query={query} year={year} onPick={text => apply(`${query ? `${query} ` : ''}${text}`)} />}
    <p className="wb-note mt-2" role="status">{t('{matched} of {total} records match. Source: {title}.', { matched: value.matched, total: value.total, title: t(value.title) })}</p>
    <Pager offset={offset} limit={PAGE} total={value.matched} onChange={setOffset} />
    <div className="overflow-x-auto"><table className="wb-table"><thead><tr><th><span className="sr-only">{t('Actions')}</span></th><th>{t('Record')}</th><th>{t('Time')}</th>{columns.map(name => <th key={name}>{name}</th>)}</tr></thead>
      <tbody>{value.rows.map(item => { const isOpen = open === item.ref, isFocus = focus === item.ref, added = timeline.some(event => sameRef(event.ref, item.ref) && event.ms === item.ms); return <Fragment key={item.ref}>
        <tr ref={isFocus ? row : null} className={isFocus ? 'fx-hit' : ''}>
          <td className="whitespace-nowrap"><button type="button" className="wb-icon-button" aria-expanded={isOpen} aria-label={t('Details of {ref}', { ref: item.ref })} onClick={() => setOpen(isOpen ? null : item.ref)}>{isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button><BookmarkButton compact refValue={item.ref} label={item.text || item.raw || item.ref} />{item.stamp && <button type="button" className="wb-icon-button" aria-pressed={added} aria-label={added ? t('Remove from case timeline') : t('Add to case timeline')} title={added ? t('Remove from case timeline') : t('Add to case timeline')} onClick={() => toggleEvent(added ? timeline.find(event => sameRef(event.ref, item.ref) && event.ms === item.ms) : { ref: item.ref, ms: item.ms, text: item.text, kind: item.kind, raw: item.stamp.raw })}>{added ? <Star size={13} className="fx-star" /> : <StarOff size={13} />}</button>}</td>
          <td className="wb-mono whitespace-nowrap">{item.id}</td><td>{item.stamp ? <Stamp ms={item.ms} /> : ''}</td>{columns.map(name => <td key={name} className="fx-wrap">{String(item.cells[name] ?? '')}</td>)}
        </tr>
        {isOpen && <tr><td colSpan={columns.length + 3}><dl className="fx-facts">{item.text && <><dt>{t('Summary')}</dt><dd>{item.text}</dd></>}{Object.entries(item.cells).map(([key, cell]) => <div key={key} className="contents"><dt>{key}</dt><dd className="break-all">{String(cell)}</dd></div>)}{item.stamp && <><dt>{t('Stored value')}</dt><dd className="wb-mono">{item.stamp.raw} ({item.stamp.source}{item.stamp.zone === 'local' ? `, ${t('local time, zone not stored')}` : ''})</dd></>}<dt>{t('Reference')}</dt><dd className="wb-mono">{item.ref}</dd></dl>{item.raw && <pre className="wb-pre mt-2 !whitespace-pre-wrap">{item.raw}</pre>}</td></tr>}
      </Fragment> })}</tbody></table></div>
    {value.matched === 0 && <Empty>{t('No record matches the filter.')}</Empty>}
    <Correlate target={target} columns={value.columns} clocks={clocks} />
  </div>
}
