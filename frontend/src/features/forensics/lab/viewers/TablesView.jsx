import { Fragment, useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Star, StarOff } from 'lucide-react'
import { useI18n } from '../../../../i18n/index.jsx'
import { evidenceOf, parseRef, recordRef, sameRef } from '../../../../engine/forensics/refs.js'
import { useLab } from '../store.js'
import { useOp } from '../useOp.js'
import { BookmarkButton, Empty, Loading, Pager, Problem, RefLink, Stamp, Warnings, formatBytes, hexOffset } from '../parts.jsx'

const PAGE = 50, FRAMES = 100, RECOVERED = /^recovered\/(wal|journal)?/
// The bytes of a row open in the Hex tab, which takes this view away. The row is kept here, so that coming back shows it again.
const leftAt = new Map()
const placeKey = (caseId, target) => `${caseId} ${target}`

// The engine names units, states and places with short ids. Every text a learner reads is written out here, so that it can
// be translated.
const unitNames = t => ({ 'unix-s': t('Unix seconds'), 'unix-ms': t('Unix milliseconds'), 'unix-us': t('Unix microseconds'), 'unix-ns': t('Unix nanoseconds'), webkit: t('WebKit microseconds (1601)'), 'mac-s': t('Mac absolute seconds (2001)'), 'mac-ns': t('Mac absolute nanoseconds (2001)'), filetime: t('Windows FILETIME (1601)'), julian: t('Julian day number'), iso: t('Date text') })
/** A write-ahead log is newer than the main file, a rollback journal is older, so the same difference reads differently. */
const changeText = (t, change, kind) => (kind === 'journal'
  ? { added: t('added by the last transaction'), changed: t('changed by the last transaction'), deleted: t('deleted by the last transaction') }
  : { added: t('added in the log'), changed: t('changed in the log'), deleted: t('deleted in the log') })[change] ?? change
const stateNames = (t, kind) => ({ main: t('Main file'), wal: kind === 'journal' ? t('Before the last transaction') : t('With the log applied') })
const placeText = (t, place) => ({ 'same folder': t('same folder'), 'evidence item': t('evidence item'), 'extracted file': t('extracted file') })[place] ?? place
const completenessText = (t, value) => ({ complete: t('complete'), 'rowid lost': t('row number lost'), partial: t('partial') })[value] ?? value
const regionText = (t, value) => ({ 'free block': t('Free block'), 'unallocated space': t('Unallocated space'), cell: t('Whole row') })[value] ?? value
const holderText = (t, value) => ({ 'page in use': t('page in use'), 'freelist page': t('free page'), 'page without an owner': t('page without an owner'), 'replaced log frame': t('replaced log frame'), 'uncommitted log frame': t('log frame without a commit'), 'stale log frame': t('log frame from before a restart'), 'damaged log frame': t('damaged log frame'), 'journal page image': t('page in the rollback journal') })[value] ?? value
const basisText = (t, value) => ({ page: t('the page belongs to this table'), layout: t('the columns fit this table'), several: t('the columns fit several tables'), none: t('no table fits') })[value] ?? value
const frameText = (t, value) => ({ committed: t('committed'), uncommitted: t('valid, but no commit follows'), stale: t('from before the log was restarted'), damaged: t('checksum does not fit') })[value] ?? ''
// Details stay inside the visible part of a table that is wider than the panel, whatever its scroll position.
const SCROLL = 'overflow-x-auto [container-type:inline-size]', INSIDE = 'sticky left-2 max-w-[calc(100cqw-1rem)]'
// Ids, flags and counters are far too small to be a time in any of the units. A Julian day of our time is about 2.46 million.
const timeLike = value => Math.abs(Number(value ?? 0)) >= 1e8 || (typeof value === 'number' && value > 2.4e6 && value < 2.5e6 && !Number.isInteger(value))
const show = value => value === null || value === undefined ? 'NULL' : String(value)

/** Like useOp, but the last answer stays while the next page or filter loads: buttons and fields keep their place and the keyboard focus. */
function useSteadyOp(op, args) {
  const { value, error } = useOp(op, args)
  const [last, setLast] = useState(null)
  useEffect(() => { if (value) setLast(value) }, [value])
  return { value: value ?? (error ? null : last), error, last }
}

/** Adds one event of a row to the case timeline or takes it out again. Without a known zone it has no place there yet. */
function EventButton({ item, refValue }) {
  const { t } = useI18n()
  const timeline = useLab(state => state.work.timeline)
  const toggleEvent = useLab(state => state.toggleEvent)
  if (!item) return null
  if (item.ms === null) { const reason = t('This time has no zone. Set the clock of this source in the evidence register first.'); return <button type="button" className="wb-icon-button" disabled aria-label={reason} title={reason}><StarOff size={13} /></button> }
  const event = { ref: refValue, ms: item.ms, text: item.text, kind: item.kind, raw: item.raw }
  const existing = timeline.find(other => sameRef(other.ref, refValue) && other.ms === item.ms && other.text === item.text), label = existing ? t('Remove from case timeline') : t('Add to case timeline')
  return <button type="button" className="wb-icon-button" aria-pressed={Boolean(existing)} aria-label={`${label}: ${item.kind}`} title={`${label}: ${item.kind}`} onClick={() => toggleEvent(existing ?? event)}>{existing ? <Star size={13} className="fx-star" /> : <StarOff size={13} />}</button>
}
/** A stored time: the value in the display zone, or the stored text when the source does not say its zone. */
const Moment = ({ time }) => time.ms === null ? <span className="whitespace-nowrap"><span className="wb-mono">{time.stored}</span> <Stamp ms={null} /></span> : <Stamp ms={time.ms} />

/** The bytes behind a row, part by part. A row that comes from the log has its bytes in the log file, not in this one. */
function RowBytes({ target, id, wal, onOffset }) {
  const { t } = useI18n()
  const openRef = useLab(state => state.openRef)
  const caseId = useLab(state => state.manifest.id)
  const { value, error } = useOp('sqlite.hexAt', { ref: target, id, wal: wal || null })
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  const leave = open => { leftAt.set(placeKey(caseId, target), { ref: recordRef(target, id), wal }); open() }
  const here = value.ref === target, place = offset => here ? <button type="button" className="fx-ref whitespace-nowrap" onClick={() => leave(() => onOffset(offset))}>{hexOffset(offset)}</button> : <span className="wb-mono">{hexOffset(offset)}</span>
  return <div className="mt-2">
    <p className="wb-note">{t('Page {page}, {length} bytes from file offset', { page: value.page, length: value.length })} {place(value.offset)}{!here && <> {t('in the log file')} <button type="button" className="fx-ref" onClick={() => leave(() => openRef(value.ref, null, 'hex'))}>{value.ref}</button></>}</p>
    {value.parts.length > 0 && <div className="mt-1 max-h-72 overflow-auto"><table className="wb-table"><thead><tr><th>{t('Offset')}</th><th>{t('Bytes')}</th><th>{t('Part')}</th><th>{t('Value')}</th></tr></thead><tbody>{value.parts.map((part, index) => <tr key={`${index}-${part.name}`}><td>{place(part.offset)}{part.continues?.map(more => <span key={more.offset} className="block">{place(more.offset)}</span>)}</td><td>{part.length}{part.continues?.map(more => <span key={more.offset} className="block">{more.length}</span>)}</td><td className="wb-mono">{part.name}</td><td className="fx-wrap">{show(part.value)}{part.meaning ? ` (${part.meaning})` : ''}</td></tr>)}</tbody></table></div>}
  </div>
}

/** Everything about one row: full values, each stored time with its assumed unit, the reference and the bytes. */
function RowDetails({ target, item, wal, onOffset, children }) {
  const { t } = useI18n()
  const [bytes, setBytes] = useState(false)
  const units = unitNames(t), byTime = new Map(item.events.map(event => [event.source, event]))
  return <>
    <dl className="fx-facts">{Object.entries(item.cells).map(([name, cell]) => { const time = item.times[name]; return <div key={name} className="contents"><dt className="wb-mono">{name}</dt><dd>{show(cell)}{time && <span className="mt-0.5 flex flex-wrap items-center gap-1"><Moment time={time} /><EventButton item={byTime.get(time.source)} refValue={item.ref} /><span className="wb-note">{units[time.unit]}{time.basis === 'values' ? ` (${t('assumed from the name and the values')})` : ''}</span></span>}</dd></div> })}
      {item.text && <><dt>{t('Summary')}</dt><dd>{item.text}</dd></>}{children}<dt>{t('Reference')}</dt><dd className="wb-mono">{item.ref}</dd></dl>
    <button type="button" className="wb-button mt-2" aria-expanded={bytes} onClick={() => setBytes(!bytes)}>{t('Bytes of this row')}</button>
    {bytes && <RowBytes target={target} id={item.id} wal={wal} onOffset={onOffset} />}
  </>
}
const RowLink = ({ value, onRow, children }) => <button type="button" className="fx-ref" onClick={() => onRow(value)}>{children ?? value}</button>
const Toggle = ({ open, label, onClick }) => <button type="button" className="wb-icon-button" aria-expanded={open} aria-label={label} onClick={onClick}>{open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button>

/** One table, page by page. Mounted again for every table and state, so filter, page and units never carry over. */
function Rows({ target, table, state, log, wal, clock, start, focus, onOffset }) {
  const { t } = useI18n()
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(start)
  const [open, setOpen] = useState(focus)
  const [units, setUnits] = useState({})
  const row = useRef(null), names = unitNames(t), kind = log?.kind
  const { value, error } = useSteadyOp('sqlite.rows', { ref: target, table: table.name, wal: wal || null, state, query, offset, limit: PAGE, units, clock })
  useEffect(() => { row.current?.scrollIntoView?.({ block: 'center' }) }, [value])
  // Only a column that can hold a time gets a selector.
  const timed = column => !column.rowid && (column.unit || units[column.name] !== undefined || value.rows.some(item => timeLike(item.cells[column.name])))
  // The table is wider than the panel anyway, so a column with sentences or addresses gets the room to be read.
  const long = new Set(value?.columns.map(column => column.name).filter(name => value.rows.some(item => String(item.cells[name] ?? '').length > 24)))
  return <>
    <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); setQuery(draft); setOffset(0) }}><label className="wb-field min-w-0 flex-1">{t('Filter')}<input type="search" className="wb-mono" value={draft} placeholder={'sender=dina "exact phrase"'} onChange={event => setDraft(event.target.value)} /></label><button type="submit" className="wb-button">{t('Apply filter')}</button></form>
    <Problem>{error}</Problem>
    {!value && !error && <Loading />}
    {value && <>
      <Warnings items={value.warnings} />
      <p className="wb-note mt-2" role="status">{t('{matched} of {total} rows match.', { matched: value.matched, total: value.total })}</p>
      <Pager offset={offset} limit={PAGE} total={value.matched} onChange={setOffset} />
      {value.rows.length > 0 && <div className={SCROLL}><table className="wb-table"><thead><tr className="align-bottom"><th><span className="sr-only">{t('Actions')}</span></th><th>{t('Row')}</th>{value.columns.map(column => <th key={column.name}><span className="wb-mono">{column.name}</span>{timed(column) && <select className="wb-select mt-1 block w-44 font-normal" aria-label={t('Read {column} as a time', { column: column.name })} value={column.unit ?? ''} onChange={event => setUnits({ ...units, [column.name]: event.target.value })}><option value="">{t('as stored')}</option>{Object.entries(names).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}</th>)}</tr></thead>
        <tbody>{value.rows.map(item => { const isOpen = open === item.ref, isFocus = focus === item.ref; return <Fragment key={item.ref}>
          <tr ref={isFocus ? row : null} className={isFocus ? 'fx-hit' : ''}>
            <td className="whitespace-nowrap"><Toggle open={isOpen} label={t('Details of {ref}', { ref: item.ref })} onClick={() => setOpen(isOpen ? null : item.ref)} /><BookmarkButton compact refValue={item.ref} label={item.text || item.ref} /><EventButton item={item.events[0]} refValue={item.ref} /></td>
            <td className="wb-mono whitespace-nowrap">{item.rowid ?? item.id.slice(item.id.indexOf('/') + 1)}{item.change && <> <span className="wb-chip is-warning">{changeText(t, item.change, kind)}</span></>}</td>
            {value.columns.map(({ name }) => <td key={name} className={`fx-wrap${long.has(name) ? ' !min-w-56' : ''}`}>{show(item.cells[name])}{item.times[name] && <span className="block text-[color:var(--wb-accent)]"><Moment time={item.times[name]} /></span>}</td>)}
          </tr>
          {isOpen && <tr><td colSpan={value.columns.length + 2}><div className={INSIDE}><RowDetails target={target} item={item} wal={wal} onOffset={onOffset}><dt>{t('Found in')}</dt><dd>{item.from === 'main' ? t('main file, page {page}', { page: item.page }) : t('log frame {frame}, page {page}', { frame: item.frame, page: item.page })}</dd></RowDetails></div></td></tr>}
        </Fragment> })}</tbody></table></div>}
      {value.matched === 0 && <Empty>{value.total ? t('No row matches the filter.') : t('This table has no rows.')}</Empty>}
    </>}
  </>
}

/** Tables with their row counts, the definition of the chosen one, and its rows. */
function Tables({ target, schema, state, setState, log, wal, clock, table, setTable, jump, onOffset }) {
  const { t } = useI18n()
  const own = schema.tables.filter(item => !item.internal), internal = schema.tables.filter(item => item.internal)
  const chosen = schema.tables.find(item => item.name === table) ?? own.find(item => item.rows > 0) ?? own[0] ?? internal[0], names = stateNames(t, log?.kind)
  const at = jump?.table === chosen.name && jump.state === state ? jump : null
  const button = item => <button key={item.name} type="button" aria-pressed={item === chosen} className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-xs ${item === chosen ? 'bg-[color:var(--wb-accent-soft)] text-[color:var(--wb-accent)]' : 'text-[color:var(--wb-text)]'}`} onClick={() => setTable(item.name)}><span className="wb-mono min-w-0 break-all">{item.name}</span><span className="wb-note">{item.problem ? t('unreadable') : item.rows}</span></button>
  return <div>
    {log && <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label={t('State of the database')}>{Object.entries(names).map(([id, name]) => <button key={id} type="button" className={`wb-button${state === id ? ' is-primary' : ''}`} aria-pressed={state === id} onClick={() => setState(id)}>{name}</button>)}</div>}
    <div className="flex flex-wrap items-start gap-3">
      <nav aria-label={t('Tables')} className="max-h-44 min-w-0 flex-[1_1_11rem] overflow-auto lg:max-h-96">{own.map(button)}{own.length === 0 && <p className="wb-note">{t('This file has no tables of its own.')}</p>}<p className="wb-note mt-2 px-2">{t('Internal tables')}</p>{internal.map(button)}</nav>
      <div className="min-w-0 flex-[999_1_20rem]">
        <h3 className="wb-mono break-all text-xs font-bold">{chosen.name}</h3>
        {chosen.sql && <details className="wb-step my-2"><summary><span className="wb-step-title">{t('Table definition')}</span></summary><div className="wb-step-body"><pre className="wb-pre !whitespace-pre-wrap">{chosen.sql}</pre></div></details>}
        {chosen.problem ? <Problem>{chosen.problem}</Problem> : <Rows key={`${chosen.name}\u0001${state}\u0001${wal}\u0001${at?.id ?? ''}`} target={target} table={chosen} state={state} log={log} wal={wal} clock={clock} start={at?.offset ?? 0} focus={at?.focus ?? null} onOffset={onOffset} />}
      </div>
    </div>
  </div>
}

/** Carved rows, never mixed with the tables: what is left, where it lies and how much of it is certain. */
function Recovered({ target, wal, clock, jump, onRow, onOffset }) {
  const { t } = useI18n()
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [table, setTable] = useState('')
  const [offset, setOffset] = useState(jump?.offset ?? 0)
  const [open, setOpen] = useState(jump?.focus ?? null)
  const row = useRef(null)
  const { value, error, last } = useSteadyOp('sqlite.recover', { ref: target, wal: wal || null, query, table: table || null, offset, limit: PAGE, clock })
  useEffect(() => { row.current?.scrollIntoView?.({ block: 'center' }) }, [value])
  return <div>
    <p className="wb-banner">{t('These rows were carved from space that SQLite no longer uses. Table, columns and completeness are the best reading of the remaining bytes and can be wrong. A recovered row shows that its content was once stored in this database. It does not show who removed it, when, or whether it was deleted or only replaced by a newer version.')}</p>
    <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); setQuery(draft); setOffset(0) }}>
      <label className="wb-field">{t('Table')}<select value={table} onChange={event => { setTable(event.target.value); setOffset(0) }}><option value="">{t('All tables')}</option>{Object.entries(last?.tables ?? {}).map(([name, count]) => <option key={name} value={name}>{`${name === 'unknown' ? t('unknown') : name} (${count})`}</option>)}</select></label>
      <label className="wb-field min-w-0 flex-1">{t('Filter')}<input type="search" className="wb-mono" value={draft} onChange={event => setDraft(event.target.value)} /></label><button type="submit" className="wb-button">{t('Apply filter')}</button>
    </form>
    <Problem>{error}</Problem>
    {!value && !error && <Loading />}
    {value && <>
      <Warnings items={value.warnings} />
      <p className="wb-note mt-2" role="status">{t('{matched} of {total} candidates match. {copies} exact copies of existing rows are left out.', { matched: value.matched, total: value.total, copies: value.copies })}</p>
      <Pager offset={offset} limit={PAGE} total={value.matched} onChange={setOffset} />
      {value.rows.length > 0 && <div className={SCROLL}><table className="wb-table"><thead><tr><th><span className="sr-only">{t('Actions')}</span></th><th>{t('Table')}</th><th>{t('Row')}</th><th>{t('Remaining content')}</th><th>{t('Completeness')}</th><th>{t('Found in')}</th></tr></thead>
        <tbody>{value.rows.map(item => { const isFocus = Boolean(jump) && [item.ref, ...item.also].includes(jump.focus), isOpen = open === item.ref || (isFocus && open === jump.focus); return <Fragment key={item.ref}>
          <tr ref={isFocus ? row : null} className={isFocus ? 'fx-hit' : ''}>
            <td className="whitespace-nowrap"><Toggle open={isOpen} label={t('Details of {ref}', { ref: item.ref })} onClick={() => setOpen(isOpen ? null : item.ref)} /><BookmarkButton compact refValue={item.ref} label={item.text || item.ref} /><EventButton item={item.events[0]} refValue={item.ref} /></td>
            <td className="wb-mono">{item.table ?? t('unknown')}</td><td className="wb-mono whitespace-nowrap">{item.rowid ?? '?'}</td>
            <td className="fx-wrap">{item.text}{item.events[0] && <span className="block text-[color:var(--wb-accent)]"><Moment time={item.events[0]} /></span>}</td>
            <td><span className={item.completeness === 'complete' ? 'is-ok' : 'is-warn'}>{completenessText(t, item.completeness)}</span></td><td>{regionText(t, item.region)}, {holderText(t, item.holder)}</td>
          </tr>
          {isOpen && <tr><td colSpan={6}><div className={INSIDE}><RowDetails target={target} item={item} wal={wal} onOffset={onOffset}>
            {item.missing.length > 0 && <><dt>{t('Lost')}</dt><dd className="wb-mono">{item.missing.join(', ')}</dd></>}{item.inferred.length > 0 && <><dt>{t('Deduced from the length')}</dt><dd className="wb-mono">{item.inferred.join(', ')}</dd></>}
            <dt>{t('Reason for this table')}</dt><dd>{basisText(t, item.basis)}{item.others.length ? `: ${[item.table, ...item.others].join(', ')}` : ''}{item.dropped ? `, ${t('which no longer exists')}` : ''}</dd>
            {item.current && <><dt>{item.relation === 'similar' ? t('Similar existing row') : t('Row with this number today')}</dt><dd><RowLink value={item.current} onRow={onRow} />{Object.entries(item.differs).map(([name, now]) => <span key={name} className="block"><span className="wb-mono">{name}</span>: {show(item.cells[name])} → {show(now)}</span>)}</dd></>}
            {item.also.length > 0 && <><dt>{t('Also at')}</dt><dd className="wb-mono">{item.also.map(ref => <span key={ref} className="block">{ref}</span>)}</dd></>}
          </RowDetails></div></td></tr>}
        </Fragment> })}</tbody></table></div>}
      {value.matched === 0 && <Empty>{value.total ? t('No row matches the filter.') : t('No deleted rows were found in unused space. A database that was cleaned, or that overwrites deleted rows, leaves none.')}</Empty>}
    </>}
  </div>
}

function Change({ item, kind, onRow }) {
  const { t } = useI18n()
  return <tr><td>{changeText(t, item.change, kind)}</td><td>{onRow ? <RowLink value={item.ref} onRow={onRow}>{item.id}</RowLink> : <span className="wb-mono">{item.id}</span>}</td><td className="fx-wrap">{item.change === 'changed' ? item.columns.map(name => <span key={name} className="block"><span className="wb-mono">{name}</span>: {show(item.before[name])} → {show(item.after[name])}</span>) : item.text ?? Object.values(item.after ?? item.before).filter(value => value !== null).slice(0, 5).join(', ')}</td></tr>
}
const Changes = ({ items, kind, onRow = null }) => { const { t } = useI18n(); return <div className="overflow-x-auto"><table className="wb-table"><thead><tr><th>{t('Change')}</th><th>{t('Row')}</th><th>{t('Content')}</th></tr></thead><tbody>{items.map((item, index) => <Change key={`${index}-${item.id}`} item={item} kind={kind} onRow={onRow} />)}</tbody></table></div> }

/** The chosen log: which rows it changes, the transactions in order, and every frame with its checks. */
function Log({ target, wal, onRow }) {
  const { t } = useI18n()
  const [offset, setOffset] = useState(0)
  const { value, error } = useSteadyOp('sqlite.wal', { ref: target, wal, offset, limit: FRAMES })
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  // A finished rollback journal has lost its header. Without the database nothing can open it, so its pages get no link.
  const { log, counts } = value, journal = log.kind === 'journal', alone = !journal || log.hot
  return <div className="space-y-4">
    <p className="wb-note">{journal ? t('A rollback journal keeps pages as they were before the last transaction. SQLite uses it to undo a transaction that was interrupted.') : t('SQLite writes new page versions to this log first and copies them into the main file later. Without the log you see an older state.')}</p>
    <Warnings items={value.warnings} />
    <dl className="fx-facts"><dt>{t('Log file')}</dt><dd className="wb-mono">{log.name} ({log.ref})</dd><dt>{t('Page size')}</dt><dd>{log.pageSize}</dd><dt>{t('Frames')}</dt><dd>{journal ? log.frames : t('{total}, of which {committed} belong to the current state', { total: log.frames, committed: log.committed })}</dd>{journal ? <><dt>{t('Active')}</dt><dd>{log.hot ? t('yes, SQLite would undo the last transaction when it opens this database') : t('no, the last transaction was completed')}</dd></> : <><dt>{t('Transactions')}</dt><dd>{log.commits}</dd><dt>{t('Salts')}</dt><dd className="wb-mono">{log.salts?.join(' ') ?? '—'}</dd><dt>{t('Restarts of the log')}</dt><dd>{log.sequence ?? '—'}</dd></>}</dl>
    <section aria-labelledby="fx-log-rows"><h3 id="fx-log-rows" className="text-xs font-bold">{t('Rows that differ from the main file')}</h3><p className="wb-note mt-1">{t('{added} added, {changed} changed, {deleted} deleted', counts)}</p>{value.changes.length > 0 && <Changes items={value.changes} kind={log.kind} onRow={onRow} />}</section>
    {value.transactions.length > 0 && <section aria-labelledby="fx-log-steps"><h3 id="fx-log-steps" className="text-xs font-bold">{t('Transactions in order')}</h3><div className="mt-2 space-y-2">{value.transactions.map(item => <details key={item.number} className="wb-step"><summary><span className="wb-step-title">{t('Transaction {number}: {frames} frames, {changes} changed rows', { number: item.number, frames: item.frames.length, changes: item.changes.length })}</span></summary><div className="wb-step-body">{item.changes.length ? <Changes items={item.changes} kind={log.kind} /> : <p className="wb-note">{t('No row changed. The transaction wrote only other pages, for example an index.')}</p>}</div></details>)}</div></section>}
    <section aria-labelledby="fx-log-frames"><h3 id="fx-log-frames" className="text-xs font-bold">{t('Frames')}</h3><Pager offset={offset} limit={FRAMES} total={value.total} onChange={setOffset} /><div className="mt-2 overflow-x-auto"><table className="wb-table"><thead><tr><th>{t('Frame')}</th><th>{t('Page')}</th><th>{t('Table or index')}</th>{!journal && <><th>{t('Transaction')}</th><th>{t('Ends a transaction')}</th><th>{t('State')}</th></>}<th>{t('Checksum')}</th></tr></thead>
      <tbody>{value.frames.map(frame => <tr key={frame.id}><td>{alone ? <RefLink value={frame.ref}>{frame.frame}</RefLink> : frame.frame}</td><td>{frame.page}</td><td className="wb-mono">{frame.owner ?? '—'}</td>{!journal && <><td>{frame.transaction ?? '—'}</td><td>{frame.commit ? t('yes, {pages} pages', { pages: frame.commit }) : t('no')}</td><td className={frame.state === 'committed' ? '' : 'is-warn'}>{frameText(t, frame.state)}{frame.current ? `, ${t('current')}` : ''}</td></>}<td className={frame.checksum === false ? 'is-danger' : ''}>{frame.checksum === null ? t('cannot be checked') : frame.checksum ? t('valid') : t('does not fit')}</td></tr>)}</tbody></table></div></section>
  </div>
}

/** An iTunes or Finder backup stores files under hashed names; its index says what they were called on the device. */
function BackupFiles({ target }) {
  const { t } = useI18n()
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const { value, error } = useSteadyOp('ios.files', { ref: target, query, offset, limit: PAGE })
  if (error) return <Problem>{error}</Problem>
  return <div>
    <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); setQuery(draft); setOffset(0) }}><label className="wb-field min-w-0 flex-1">{t('Domain, path or file name in the backup')}<input type="search" className="wb-mono" value={draft} onChange={event => setDraft(event.target.value)} /></label><button type="submit" className="wb-button">{t('Apply filter')}</button></form>
    {!value ? <Loading /> : <>
      <Warnings items={value.warnings} />
      <p className="wb-note mt-2" role="status">{t('{matched} of {total} items match. Listed but missing from the backup: {missing}.', { matched: value.matched, total: value.total, missing: value.listedOnly.length })}</p>
      <Pager offset={offset} limit={PAGE} total={value.matched} onChange={setOffset} />
      <div className="overflow-x-auto"><table className="wb-table"><thead><tr><th>{t('Path on the device')}</th><th>{t('Size')}</th><th>{t('Modified')}</th><th>{t('File in the backup')}</th></tr></thead><tbody>{value.files.map(file => <tr key={file.rowid}><td className="fx-wrap !min-w-48 [overflow-wrap:anywhere]"><span className="wb-note block">{file.domain}</span>{file.path || '/'}</td><td className="whitespace-nowrap">{file.kind === 'file' ? formatBytes(file.size) : t('folder')}</td><td>{file.times.modified && <Stamp ms={Date.parse(file.times.modified)} />}</td><td className="fx-wrap">{file.ref ? <RefLink value={file.ref}>{file.id}</RefLink> : file.kind === 'file' ? <span className="is-warn">{t('not in the backup')}</span> : ''}{!file.idMatches && <span className="is-danger block">{t('The name does not fit domain and path')}</span>}</td></tr>)}</tbody></table></div>
    </>}
  </div>
}

/** Facts from the file header, for a report and for judging whether a log can exist. */
function About({ schema }) {
  const { t } = useI18n()
  return <details className="wb-step mt-3"><summary><span className="wb-step-title">{t('About this database file')}</span></summary><div className="wb-step-body"><dl className="fx-facts">
    <dt>{t('Page size')}</dt><dd>{schema.pageSize}</dd><dt>{t('Pages')}</dt><dd>{schema.pages}</dd><dt>{t('Free pages')}</dt><dd>{schema.freelist.pages}</dd><dt>{t('Text encoding')}</dt><dd>{schema.encoding}</dd><dt>{t('Journal')}</dt><dd>{schema.journalMode === 'write-ahead log' ? t('write-ahead log') : t('rollback journal')}</dd>
    <dt>{t('Written by SQLite')}</dt><dd>{schema.library}</dd><dt>user_version</dt><dd>{schema.userVersion}</dd><dt>application_id</dt><dd>{schema.applicationId}</dd><dt>{t('Indexes')}</dt><dd className="wb-mono">{schema.indexes.map(item => item.name).join(', ') || '—'}</dd></dl></div></details>
}

/** Log file for a reference into a state with a log: the one with the fitting name, or the only one of that kind. */
function fittingLog(logs, kind) {
  const ready = logs.filter(item => item.ready && item.kind === kind)
  return ready.find(item => item.exact) ?? (ready.length === 1 ? ready[0] : null)
}

/** Tables of a SQLite database, its write-ahead log and the rows that survive in unused space. */
export default function TablesView({ target, focus = null, onOffset }) {
  const { t } = useI18n()
  const clocks = useLab(state => state.work.clocks)
  // What the learner asked to see. Links inside this tab ask for rows too, and the same row can be asked for again.
  const kept = placeKey(useLab(state => state.manifest.id), target)
  const [wanted, setWanted] = useState(() => ({ id: 0, ref: leftAt.get(kept)?.ref ?? null }))
  const goTo = ref => setWanted(last => ({ id: last.id + 1, ref }))
  useEffect(() => { if (focus) setWanted(last => ({ id: last.id + 1, ref: focus })) }, [focus])
  const clock = clocks[evidenceOf(target)] ?? null, record = (wanted.ref && parseRef(wanted.ref)?.record) || ''
  // A reference can belong to a state that needs a log: `messages/12@wal`, `recovered/wal3-120`.
  const needs = /@(wal|journal)$/.exec(record)?.[1] ?? RECOVERED.exec(record)?.[1] ?? null, carved = record.startsWith('recovered/')
  const [tab, setTab] = useState('tables')
  const [wal, setWal] = useState(() => leftAt.get(kept)?.wal ?? '')
  useEffect(() => { leftAt.delete(kept) }, [kept])
  const [state, setState] = useState('main')
  const [table, setTable] = useState(null)
  const [jump, setJump] = useState(null)
  const main = useOp('sqlite.schema', { ref: target }), logs = main.value?.logs, log = logs?.find(item => item.ref === wal) ?? null
  const applied = useOp('sqlite.schema', { ref: target, wal }, Boolean(log) && state === 'wal')
  const located = useOp('sqlite.locate', { ref: target, record: wanted.ref, wal: log?.ref ?? null }, Boolean(record) && Boolean(logs) && (!needs || log?.kind === needs))
  const prepared = useRef(null), placed = useRef(null)
  useEffect(() => {
    if (!record || !logs || prepared.current === wanted.id) return
    prepared.current = wanted.id
    setTab(carved ? 'recovered' : 'tables')
    const fitting = needs && log?.kind !== needs && fittingLog(logs, needs)
    if (fitting) setWal(fitting.ref)
  }, [wanted, record, logs, log, needs, carved])
  const place = located.value
  useEffect(() => {
    // Once per request: afterwards the learner decides which table and page to look at.
    if (!place || place.index < 0 || placed.current === wanted.id) return
    placed.current = wanted.id
    const next = !carved && needs ? 'wal' : 'main'
    // The position is only right for the log it was looked up with. Rows of the main file do not depend on one.
    setJump({ id: wanted.id, focus: wanted.ref, table: place.table, state: next, wal: carved || needs ? wal : null, offset: Math.floor(place.index / PAGE) * PAGE })
    if (carved) return
    setState(next); setTable(place.table)
  }, [place, wanted, carved, needs, wal])
  if (main.error) return <Problem>{main.error}</Problem>
  if (!main.value) return <Loading />
  const which = log ? state : 'main', shown = which === 'wal' ? applied : main, backup = main.value.application === 'iOS backup index'
  const tabs = [['tables', t('Existing rows')], ['recovered', t('Recovered rows')], ['log', t('Write-ahead log')], ...(backup ? [['backup', t('Backup files')]] : [])]
  const choose = ref => { setWal(ref); if (!ref) setState('main') }
  const at = jump && (jump.wal === null || jump.wal === wal) ? jump : null, inList = at?.table === null ? at : null
  return <div>
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div className="wb-panel-tabs max-w-full flex-wrap !px-0" role="tablist" aria-label={t('Parts of this database')}>{tabs.map(([id, label]) => <button key={id} type="button" role="tab" id={`fx-tables-${id}`} aria-selected={tab === id} aria-controls="fx-tables-panel" className="wb-panel-tab" onClick={() => setTab(id)}>{label}</button>)}</div>
      {logs.length > 0 && tab !== 'backup' && <label className="wb-field">{t('Log file')}<select className="max-w-[min(20rem,80vw)]" value={wal} onChange={event => choose(event.target.value)}><option value="">{t('none, main file only')}</option>{logs.map(item => <option key={item.ref} value={item.ref} disabled={!item.ready}>{`${item.name} (${item.ready ? `${item.ref.length > 24 ? '' : `${item.ref}, `}${placeText(t, item.place)}` : t('make a working copy first')})`}</option>)}</select></label>}
    </div>
    <div id="fx-tables-panel" role="tabpanel" aria-labelledby={`fx-tables-${tab}`} className="mt-3">
      {needs && log?.kind !== needs && jump?.id !== wanted.id && <p role="status" className="wb-banner mb-3">{t('The reference {ref} belongs to the state with a log. Choose that log file to see the row.', { ref: wanted.ref })}{logs.every(item => item.kind !== needs) && ` ${t('No log file lies beside this database or among the evidence items.')}`}</p>}
      {located.error && <Problem>{located.error}</Problem>}
      {place && place.index < 0 && <Problem>{t('{ref} was not found in this database.', { ref: wanted.ref })}</Problem>}
      {tab === 'tables' && <><Problem>{shown.error}</Problem>{!shown.value && !shown.error && <Loading />}{shown.value && <><Warnings items={shown.value.warnings} />{which === 'main' && !log && main.value.journalMode === 'write-ahead log' && <p className="wb-banner mb-3">{t('This database uses a write-ahead log. The main file alone can be older than what the application showed. Look for a file with the same name that ends in -wal and choose it as the log file.')}</p>}<Tables target={target} schema={shown.value} state={which} setState={setState} log={log} wal={log?.ref ?? ''} clock={clock} table={table} setTable={setTable} jump={at} onOffset={onOffset} /><About schema={shown.value} /></>}</>}
      {tab === 'recovered' && <Recovered key={`${wal}\u0001${inList?.id ?? ''}`} target={target} wal={log?.ref ?? ''} clock={clock} jump={inList} onRow={goTo} onOffset={onOffset} />}
      {tab === 'log' && (log ? <Log key={wal} target={target} wal={log.ref} onRow={goTo} /> : <Empty>{logs.length ? t('Choose the log file that belongs to this database.') : t('No log file lies beside this database or among the evidence items.')}</Empty>)}
      {tab === 'backup' && <BackupFiles target={target} />}
    </div>
  </div>
}
