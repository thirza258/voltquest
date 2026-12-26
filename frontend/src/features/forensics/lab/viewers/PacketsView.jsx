import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Star, StarOff } from 'lucide-react'
import { useI18n } from '../../../../i18n/index.jsx'
import { evidenceOf, sameRef } from '../../../../engine/forensics/refs.js'
import { useElementWidth } from '../../../sandbox/ide/useElementWidth.js'
import { useLab } from '../store.js'
import { useOp } from '../useOp.js'
import { BookmarkButton, CopyValue, Empty, Loading, Pager, Problem, RefLink, Stamp, Warnings, formatBytes, hexOffset } from '../parts.jsx'

/** Packets per page, bytes per page of the hex pane, and items per page of a conversation. */
const PAGE = 100, SLICE = 1024, ITEMS = 100
const frameOf = ref => { const match = /#frame\/(\d+)$/.exec(ref ?? ''); return match ? Number(match[1]) : null }
const span = ms => ms === null || ms === undefined ? '' : ms < 1000 ? `${Number(ms.toFixed(1))} ms` : `${Number((ms / 1000).toFixed(2))} s`

/** Scrolls a box until an item inside it is visible. The page itself does not move, unlike with scrollIntoView. */
function reveal(box, selector) {
  const item = box?.querySelector(selector)
  if (!item) return
  const outer = box.getBoundingClientRect(), inner = item.getBoundingClientRect()
  if (inner.top < outer.top + 24 || inner.bottom > outer.bottom - 8) box.scrollTop += inner.top - outer.top - outer.height / 3
}
/** Scrolls the panel around the view, and nothing outside it, so that `item` is at its top. */
function toTop(item) {
  const panel = item.closest('.wb-panel-body')
  if (panel) panel.scrollTop += item.getBoundingClientRect().top - panel.getBoundingClientRect().top - 4
}
/** Keeps the last answer on screen until the next one arrives, so lists do not jump while a packet or page loads. */
function useSteadyOp(op, args) {
  const { value, error } = useOp(op, args), [last, setLast] = useState(null)
  useEffect(() => { if (value) setLast(value) }, [value])
  return { value: value ?? (error ? null : last), error }
}

/** Bookmark and case timeline buttons for a packet. `item` has ref, ms, text, kind and the time as the capture stores it. */
function Keep({ item }) {
  const { t } = useI18n()
  const toggleEvent = useLab(state => state.toggleEvent)
  const known = useLab(state => state.work.timeline.find(event => sameRef(event.ref, item.ref) && event.ms === item.ms))
  const label = known ? t('Remove from case timeline') : t('Add to case timeline')
  return <span className="whitespace-nowrap"><BookmarkButton compact refValue={item.ref} label={item.text} />{item.raw && <button type="button" className="wb-icon-button" aria-pressed={Boolean(known)} aria-label={`${label}: ${item.text}`} title={label} onClick={() => toggleEvent(known ?? { ref: item.ref, ms: item.ms, text: item.text, kind: item.kind, raw: item.raw })}>{known ? <Star size={13} className="fx-star" /> : <StarOff size={13} />}</button>}</span>
}
function FrameLink({ number, onFrame }) {
  const { t } = useI18n()
  return number ? <button type="button" className="fx-ref whitespace-nowrap" aria-label={t('Packet {number}', { number })} onClick={() => onFrame(number)}>{number}</button> : null
}
const When = ({ item }) => item.utc ? <Stamp ms={item.ms} /> : null
/**
 * Fixed texts of the engine, word for word. They are listed because the translation check finds only literals. A note with a
 * number in it stays English, and so do the names of protocol fields, which are Wireshark's.
 */
const say = (t, text) => ({
  'handshake captured': t('handshake captured'), 'handshake not completed': t('handshake not completed'), 'SYN-ACK not captured': t('SYN-ACK not captured'), 'opening SYN not captured': t('opening SYN not captured'), 'started before the capture': t('started before the capture'),
  refused: t('refused'), 'no answer to the opening SYN': t('no answer to the opening SYN'), data: t('data'), 'no data': t('no data'), reset: t('reset'), closed: t('closed'), 'not closed in the capture': t('not closed in the capture'),
  'No response header for this request is in the capture. If the server sent data, it is only in the stream file': t('No response header for this request is in the capture. If the server sent data, it is only in the stream file'),
  'Incomplete: the end of the header is not in the capture': t('Incomplete: the end of the header is not in the capture'), 'The certificate signature was not verified': t('The certificate signature was not verified'), 'TLS 1.3 encrypts the certificate': t('TLS 1.3 encrypts the certificate'),
  'A part of this mail session is not in the capture. Commands, replies and mails near the gap may not be listed': t('A part of this mail session is not in the capture. Commands, replies and mails near the gap may not be listed'),
  'A part of this DNS session is not in the capture. Messages after the gap are not listed': t('A part of this DNS session is not in the capture. Messages after the gap are not listed'), 'The mail session switches to TLS after STARTTLS. What follows is encrypted and is not decoded': t('The mail session switches to TLS after STARTTLS. What follows is encrypted and is not decoded'),
  'The captured part of the frame ends inside a header': t('The captured part of the frame ends inside a header'), 'IPv4 header checksum incorrect': t('IPv4 header checksum incorrect'), 'TCP checksum incorrect': t('TCP checksum incorrect'), 'UDP checksum incorrect': t('UDP checksum incorrect'), 'ICMP checksum incorrect': t('ICMP checksum incorrect'), 'ICMPv6 checksum incorrect': t('ICMPv6 checksum incorrect'), 'TCP options are damaged': t('TCP options are damaged'),
  'Records after a missing segment may not be listed': t('Records after a missing segment may not be listed'), 'Data that is not a TLS record follows': t('Data that is not a TLS record follows'),
})[text] ?? text
const stateText = (t, state) => state.split(', ').map(part => say(t, part)).join(', ')
const noteText = (t, notes) => notes.map(note => say(t, note)).join('. ')

/** `head` holds translated column titles. */
const Table = ({ head, children }) => <div className="overflow-x-auto"><table className="wb-table"><thead><tr>{head.map((name, index) => <th key={index}>{name}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
const Part = ({ title, note, children }) => <section className="mt-4 first:mt-2"><h3 className="text-xs font-bold">{title}</h3>{note && <p className="wb-note mt-1">{note}</p>}<div className="mt-2">{children}</div></section>
const Facts = ({ rows }) => <dl className="fx-facts">{rows.filter(([, value]) => value !== '' && value !== null && value !== undefined).map(([name, value], index) => <div key={index} className="contents"><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
/** Pages through rows that are already here. */
function Paged({ rows, size = PAGE, children }) {
  const [offset, setOffset] = useState(0)
  return <>{children(rows.slice(offset, offset + size))}<Pager offset={offset} limit={size} total={rows.length} onChange={setOffset} /></>
}

// -- one packet ------------------------------------------------------------------------------------
const LOWER = new Set(['frame', 'eth', 'vlan', 'null', 'sll', 'ip', 'ipv6', 'tcp', 'udp', ''])
/** The protocol tree as a flat list. Keys are built from names, so a part that was opened stays open in the next packet. */
function treeRows(layers) {
  const rows = []
  const walk = (items, parents, buffer) => {
    const seen = new Map()
    for (const item of items) {
      const name = item.name || item.label || item.title, nth = seen.get(name) ?? 0, key = `${parents.at(-1) ?? ''}/${name}/${nth}`
      seen.set(name, nth + 1)
      rows.push({ key, parents, depth: parents.length, buffer: item.buffer ?? buffer, name: item.name, text: item.title ?? (item.value === '' ? item.label : `${item.label}: ${item.value}`), offset: item.offset, length: item.length, branch: Boolean(item.fields?.length) })
      walk(item.fields ?? [], [...parents, key], item.buffer ?? buffer)
    }
  }
  walk(layers, [], 0)
  return rows
}

/** Arrow keys work as in a file tree; the selected line marks its bytes in the hex pane. */
function ProtocolTree({ rows, open, setOpen, picked, height, onPick }) {
  const { t } = useI18n()
  const id = useId(), box = useRef(null)
  const visible = rows.filter(row => row.parents.every(key => open.has(key))), at = visible.findIndex(row => row.key === picked)
  const turn = (row, on) => setOpen(previous => { const next = new Set(previous); if (on) next.add(row.key); else next.delete(row.key); return next })
  useEffect(() => { reveal(box.current, '[aria-selected="true"]') }, [picked])
  function onKeyDown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const row = visible[at], go = index => { const next = visible[Math.min(visible.length - 1, Math.max(0, index))]; if (next) onPick(next) }
    if (event.key === 'ArrowDown') go(at + 1)
    else if (event.key === 'ArrowUp') go(at - 1)
    else if (event.key === 'Home') go(0)
    else if (event.key === 'End') go(visible.length - 1)
    else if (!row) return
    else if (event.key === 'ArrowRight') { if (row.branch && open.has(row.key)) go(at + 1); else if (row.branch) turn(row, true) }
    else if (event.key === 'ArrowLeft') { if (row.branch && open.has(row.key)) turn(row, false); else go(visible.findIndex(item => item.key === row.parents.at(-1))) }
    else if (event.key === 'Enter' || event.key === ' ') { if (row.branch) turn(row, !open.has(row.key)) }
    else return
    event.preventDefault()
  }
  return <ul ref={box} role="tree" tabIndex={0} aria-label={t('Protocol tree')} aria-activedescendant={at >= 0 ? `${id}-${at}` : undefined} onKeyDown={onKeyDown} className={`${height} overflow-auto rounded-lg border border-[color:var(--wb-border)] bg-[color:var(--wb-window)] py-1`}>
    {visible.map((row, index) => { const shown = open.has(row.key), selected = index === at; return <li key={row.key} id={`${id}-${index}`} role="treeitem" aria-level={row.depth + 1} aria-expanded={row.branch ? shown : undefined} aria-selected={selected} style={{ paddingLeft: 4 + row.depth * 14 }}
      className={`flex cursor-pointer items-start gap-1 pr-2 text-[12px] leading-[1.55] ${row.depth ? '' : 'font-semibold'} ${selected ? 'bg-[color:var(--wb-accent-fill)] text-white' : 'hover:bg-[color:var(--wb-hover)]'}`} onClick={() => { if (row.branch && (!shown || selected)) turn(row, !shown); onPick(row) }}>
      <span aria-hidden="true" className="flex h-6 w-5 flex-shrink-0 items-center justify-center" onClick={event => { if (!row.branch) return; event.stopPropagation(); turn(row, !shown) }}>{row.branch ? shown ? <ChevronDown size={13} /> : <ChevronRight size={13} /> : null}</span>
      <span className="wb-mono min-w-0 break-words py-0.5">{row.text}</span>
    </li> })}
  </ul>
}

/** Bytes of the packet, of a message put together from several packets, or of a decoded body. `mark` is the selected range. */
function HexPane({ buffers, view, setView, mark, columns, height, onByte }) {
  const { t } = useI18n()
  const box = useRef(null), buffer = buffers[view.buffer] ?? buffers[0], { from = -1, to = -1 } = mark?.buffer === buffer.index ? mark : {}
  const lines = buffer.rows.slice(view.start / 16, (view.start + SLICE) / 16).flatMap(row => columns === 16 ? [row] : [0, 8].filter(at => at < row.hex.length).map(at => ({ offset: row.offset + at, hex: row.hex.slice(at, at + 8), ascii: row.ascii.slice(at, at + 8) })))
  useEffect(() => { reveal(box.current, '.is-selected') }, [mark, view])
  return <div className="min-w-0">
    {buffers.length > 1 && <label className="wb-field mb-2">{t('Bytes shown')}<select value={buffer.index} onChange={event => setView({ ...view, buffer: Number(event.target.value), start: 0 })}>{buffers.map(item => <option key={item.index} value={item.index}>{item.title}</option>)}</select></label>}
    <div ref={box} className={`fx-hex ${height}`} tabIndex={0} role="group" aria-label={t('Hexadecimal view')}><table><thead><tr><th>{t('Offset')}</th>{Array.from({ length: columns }, (_, index) => <th key={index}>{index.toString(16).toUpperCase()}</th>)}<th>ASCII</th></tr></thead>
      <tbody>{lines.map(row => { const left = Math.min(row.hex.length, Math.max(0, from - row.offset)), right = Math.min(row.hex.length, Math.max(0, to - row.offset)); return <tr key={row.offset}><th scope="row">{row.offset.toString(16).padStart(4, '0')}</th>
        {Array.from({ length: columns }, (_, index) => { const pair = row.hex[index], position = row.offset + index; return <td key={index}>{pair && <button type="button" tabIndex={-1} aria-label={`${hexOffset(position)}: ${pair}`} className={position >= from && position < to ? 'is-selected' : pair === '00' ? 'is-zero' : ''} onClick={() => onByte(position)}>{pair}</button>}</td> })}
        <td className="fx-ascii">{row.ascii.slice(0, left)}<span className="bg-[color:var(--wb-accent-fill)] text-white">{row.ascii.slice(left, right)}</span>{row.ascii.slice(right)}</td></tr> })}</tbody></table></div>
    <Pager offset={view.start} limit={SLICE} total={Math.min(buffer.size, buffer.rows.length * 16)} onChange={start => setView({ ...view, start })} />
    {buffer.truncated && <p className="wb-note">{t('Only the first 64 KB are shown.')}</p>}
  </div>
}

const START = { key: null, buffer: 0, start: 0 }
/** Selected line, buffer and first byte on screen. A line without bytes of its own leaves the hex pane where it is. */
const select = (row, before) => row.length ? { key: row.key, buffer: row.buffer, start: Math.floor(row.offset / SLICE) * SLICE } : { ...before, key: row.key }
function FramePane({ target, clock, frame, width, previous, next, onOpen, onFrame, onStream, onOffset }) {
  const { t } = useI18n()
  const { value, error } = useSteadyOp('net.frame', { ref: target, frame, clock })
  const [open, setOpen] = useState(() => new Set())
  const [at, setAt] = useState(START)
  const rows = useMemo(() => value ? treeRows(value.layers) : [], [value])
  // The next packet keeps the opened layers and the selected line when it has them too, so one field can be compared from packet to packet.
  useEffect(() => {
    const layers = rows.filter(row => !row.depth), main = layers.find(row => !LOWER.has(row.name)) ?? layers.at(-1)
    if (main) setOpen(before => layers.some(row => before.has(row.key)) ? before : new Set([...before, main.key]))
    setAt(before => { const same = rows.find(row => row.key === before.key); return same ? select(same, START) : START })
  }, [rows])
  const ready = Boolean(value)
  useEffect(() => { if (ready) onOpen() }, [ready, onOpen])
  const field = rows.find(row => row.key === at.key) ?? null
  const mark = useMemo(() => field?.length ? { buffer: field.buffer, from: field.offset, to: field.offset + field.length } : null, [field])
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  /** The smallest part that contains the byte, as when a byte is chosen in a packet analyser. */
  const pickByte = position => {
    const hit = rows.filter(row => row.buffer === at.buffer && position >= row.offset && position < row.offset + row.length).reduce((best, row) => !best || row.length < best.length ? row : best, null)
    if (hit) { setOpen(before => new Set([...before, ...hit.parents])); setAt({ ...at, key: hit.key }) }
  }
  const beside = width >= 680, height = beside ? 'max-h-[45vh]' : 'max-h-[26vh]', bytes = field?.length ? Array.from({ length: Math.min(16, field.length) }, (_, i) => value.buffers[field.buffer].rows[(field.offset + i) >> 4]?.hex[(field.offset + i) & 15] ?? '').join(' ').trim() : ''
  const item = { ref: value.ref, ms: value.ms, raw: value.stamp?.raw, kind: value.protocol, text: `${value.src} → ${value.dst} ${value.protocol} ${value.info}` }
  return <section aria-label={t('Packet {number}', { number: value.number })} className="mt-3 border-t border-[color:var(--wb-border)] pt-2">
    <div className="flex flex-wrap items-center gap-2"><h3 className="text-xs font-bold">{t('Packet {number} of {total}', { number: value.number, total: value.total })}</h3><span className="wb-note">{value.stamp ? <><Stamp ms={value.ms} /> · </> : ''}{value.protocol} · {t('{count} bytes', { count: value.length })}</span><Keep item={item} /></div>
    <div className="mt-2 flex flex-wrap gap-2">
      <button type="button" className="wb-button" disabled={!previous} onClick={() => onFrame(previous)}>{t('Previous packet')}</button><button type="button" className="wb-button" disabled={!next} onClick={() => onFrame(next)}>{t('Next packet')}</button>
      {value.stream && <button type="button" className="wb-button is-primary" onClick={() => onStream(value.stream)}>{t('Follow stream')} {value.stream}</button>}
      {onOffset && <button type="button" className="wb-button" onClick={() => onOffset(value.offset + (mark?.buffer === 0 ? mark.from : 0))}>{t('Show in the Hex tab')}</button>}
    </div>
    {value.comment && <p className="wb-banner mt-2">{t('Comment stored in the capture: {comment}', { comment: value.comment })}</p>}
    <Warnings items={[...new Set(value.notes)].map(note => say(t, note))} />
    <div className="mt-2 grid items-start gap-3" style={{ gridTemplateColumns: beside ? 'minmax(0, 1fr) max-content' : 'minmax(0, 1fr)' }}>
      <div className="min-w-0"><ProtocolTree rows={rows} open={open} setOpen={setOpen} picked={at.key} height={height} onPick={row => setAt(before => select(row, before))} />
        <p className="wb-note mt-1 break-words" role="status">{!field ? t('Select a line to mark its bytes, or a byte to find its line.') : <>{field.name && <>{t('Field name in Wireshark: {name}', { name: field.name })} · </>}{field.length ? t('Offset {offset}, length {count}', { count: field.length, offset: hexOffset(field.offset) }) : t('Not stored in these bytes: calculated, or taken from the capture record.')}{bytes && <span className="wb-mono"> · {bytes}{field.length > 16 ? ' …' : ''}</span>}</>}</p></div>
      <HexPane buffers={value.buffers} view={at} setView={setAt} mark={mark} columns={width < 1000 ? 8 : 16} height={height} onByte={pickByte} />
    </div>
  </section>
}

// -- packet list -----------------------------------------------------------------------------------
/** IPv4 addresses stay on one line; long IPv6 addresses may break. */
const address = value => `wb-mono ${value?.length > 17 ? 'min-w-32 break-all' : 'whitespace-nowrap'}`
const EXAMPLES = ['protocol=DNS', 'ip.dst:203.0.113', 'tcp.dport=443 tls.sni:example', 'tcp.analysis:Retransmission', '-protocol=TCP', 'eth.src="02:00:5e:10:20:30"']
const listItem = row => ({ ref: row.ref, ms: row.ms, raw: row.stamp?.raw, kind: row.kind, text: row.text })
/** Cards below 640 px, both addresses in one column below 900 px, and otherwise one column each. */
function PacketRows({ rows, frame, width, clockTime, onFrame }) {
  const { t } = useI18n()
  const extra = ({ cells }) => <>{cells.checksum === 'bad' && <span className="is-danger block">{t('Checksum incorrect')}</span>}{cells['frame.comment'] && <span className="is-warn block">{cells['frame.comment']}</span>}</>
  if (width < 640) return <ul>{rows.map(row => { const { cells } = row, number = frameOf(row.ref), selected = number === frame; return <li key={row.ref} data-selected={selected || undefined} className={`flex items-start gap-1 border-b border-[color:var(--wb-border)] ${selected ? 'bg-[color:var(--wb-accent-soft)]' : ''}`}>
    <button type="button" aria-pressed={selected} className="min-w-0 flex-1 px-1 py-1.5 text-left" onClick={() => onFrame(number)}>
      <span className="flex flex-wrap items-baseline gap-x-2"><strong className="wb-mono">{number}</strong><strong>{cells.protocol}</strong><span className="wb-note">{t('{count} bytes', { count: cells.length })}</span><span className="wb-note wb-mono">{clockTime ? row.stamp && <Stamp ms={row.ms} /> : cells['frame.time_relative'] && `+${Number(cells['frame.time_relative']).toFixed(3)} s`}</span></span>
      <span className="wb-mono block break-all text-[11.5px]">{cells.src} → {cells.dst}</span><span className="block break-words">{cells.info}</span>{extra(row)}
    </button><Keep item={listItem(row)} /></li> })}</ul>
  const head = 'sticky top-0 bg-[color:var(--wb-editor)]', joined = width < 900
  return <table className="wb-table"><thead><tr><th className={head}><span className="sr-only">{t('Actions')}</span></th><th className={head}>{t('No.')}</th><th className={head}>{clockTime ? t('Time') : t('Seconds')}</th>{joined ? <th className={head}>{t('Source and destination')}</th> : <><th className={head}>{t('Source')}</th><th className={head}>{t('Destination')}</th></>}<th className={head}>{t('Protocol')}</th><th className={head}>{t('Length')}</th><th className={head}>{t('Info')}</th></tr></thead>
    <tbody>{rows.map(row => { const { cells } = row, number = frameOf(row.ref), selected = number === frame; return <tr key={row.ref} data-selected={selected || undefined} className={`cursor-pointer ${selected ? 'fx-hit' : ''}`} onClick={() => onFrame(number)}>
      <td onClick={event => event.stopPropagation()}><Keep item={listItem(row)} /></td><td><button type="button" className="fx-ref whitespace-nowrap" aria-pressed={selected} aria-label={t('Packet {number}', { number })}>{number}</button></td><td className="wb-mono whitespace-nowrap">{clockTime ? row.stamp && <Stamp ms={row.ms} /> : cells['frame.time_relative']}</td>
      {joined ? <td className={address(cells.src)}>{cells.src}<br />→ {cells.dst}</td> : <><td className={address(cells.src)}>{cells.src}</td><td className={address(cells.dst)}>{cells.dst}</td></>}<td className="whitespace-nowrap">{cells.protocol}</td><td>{cells.length}</td><td className="fx-wrap !max-w-none">{cells.info}{extra(row)}</td></tr> })}</tbody></table>
}

function Packets({ target, clock, list, setList, frame, setFrame, width, onStream, onOffset }) {
  const { t } = useI18n()
  const [draft, setDraft] = useState(list.query)
  const [clockTime, setClockTime] = useState(false)
  const box = useRef(null), input = useRef(null)
  const { value, error } = useSteadyOp('records.open', { ref: target, query: list.query, offset: list.offset, limit: PAGE, clock })
  useEffect(() => { setDraft(list.query) }, [list.query])
  useEffect(() => { reveal(box.current, '[data-selected]') }, [value, frame])
  // The first selected packet opens a pane below: bring the shortened list to the top, so list and pane are both visible.
  const bringUp = useCallback(() => { if (box.current) toTop(box.current) }, [])
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  const numbers = value.rows.map(row => frameOf(row.ref)), at = numbers.indexOf(frame)
  return <div>
    <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); setList({ query: draft, offset: 0 }) }}>
      <label className="wb-field min-w-0 flex-1 basis-48">{t('Filter')}<input ref={input} type="search" className="wb-mono" value={draft} placeholder="tcp.dport=443 tls.sni:app -protocol=TCP" onChange={event => setDraft(event.target.value)} /></label>
      <button type="submit" className="wb-button">{t('Apply filter')}</button>
      <label className="wb-field">{t('Insert a field')}<select value="" onChange={event => { setDraft(`${draft ? `${draft.trimEnd()} ` : ''}${event.target.value}:`); input.current?.focus() }}><option value="">{t('Choose a field')}</option>{value.columns.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
    </form>
    <details className="wb-note mt-1"><summary className="cursor-pointer">{t('How to write a filter')}</summary><p>{t('A word without a field name is searched everywhere. A colon searches inside a field, = compares the whole value, > and < compare numbers, and a minus sign in front excludes. Every part has to match. Put values that contain colons or spaces in quotes.')}</p><ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">{EXAMPLES.map(example => <li key={example}><button type="button" className="fx-ref" onClick={() => setList({ query: example, offset: 0 })}>{example}</button></li>)}</ul></details>
    <Warnings items={value.warnings} />
    <div className="my-1 flex flex-wrap items-center gap-x-3 gap-y-1"><p className="wb-note" role="status">{list.query ? t('{matched} of {total} packets match the filter.', { matched: value.matched, total: value.total }) : t('Packets: {total}', { total: value.total })}</p>{list.query && <button type="button" className="fx-ref" onClick={() => setList({ query: '', offset: 0 })}>{t('Clear filter')}</button>}
      <label className="wb-field ml-auto !flex-row !items-center">{t('Time column')}<select value={clockTime ? 'clock' : 'seconds'} onChange={event => setClockTime(event.target.value === 'clock')}><option value="seconds">{t('Seconds since the first packet')}</option><option value="clock">{t('Date and time')}</option></select></label></div>
    <Pager offset={list.offset} limit={PAGE} total={value.matched} onChange={offset => setList({ ...list, offset })} />
    {value.matched === 0 ? <Empty>{value.total ? t('No packet matches the filter.') : t('This capture has no packets.')}</Empty> : <div ref={box} tabIndex={0} role="region" aria-label={t('Packet list')} className={`overflow-auto rounded-lg border border-[color:var(--wb-border)] ${!frame ? '' : width < 640 ? 'max-h-[24vh]' : 'max-h-[30vh]'}`}><PacketRows rows={value.rows} frame={frame} width={width} clockTime={clockTime} onFrame={setFrame} /></div>}
    {frame ? <FramePane target={target} clock={clock} frame={frame} width={width} previous={at > 0 ? numbers[at - 1] : null} next={at >= 0 && at < numbers.length - 1 ? numbers[at + 1] : null} onOpen={bringUp} onFrame={setFrame} onStream={onStream} onOffset={onOffset} /> : value.matched > 0 && <p className="wb-note mt-2">{t('Select a packet to see its protocol layers and bytes.')}</p>}
  </div>
}

// -- one conversation ------------------------------------------------------------------------------
const dump = (rows, columns) => rows.flatMap(row => columns === 16 ? [row] : [0, 8].filter(at => at < row.hex.length).map(at => ({ offset: row.offset + at, hex: row.hex.slice(at, at + 8), ascii: row.ascii.slice(at, at + 8) }))).map(row => `${row.offset.toString(16).padStart(6, '0')}  ${row.hex.join(' ').padEnd(columns * 3 - 1)}  ${row.ascii}`).join('\n')
function StreamPane({ target, clock, stream, width, onClose, onPackets, onFrame }) {
  const { t } = useI18n()
  const [pages, setPages] = useState([0])
  const [mode, setMode] = useState('text')
  const offset = pages.at(-1)
  const { value, error } = useSteadyOp('net.stream', { ref: target, stream, offset, limit: ITEMS, clock })
  const back = <button type="button" className="wb-button" onClick={onClose}>{t('Back')}</button>
  if (error) return <div className="pt-2">{back}<Problem>{error}</Problem></div>
  if (!value) return <Loading />
  const way = { client: t('Client to server'), server: t('Server to client') }, arrow = { client: `${value.client} → ${value.server}`, server: `${value.server} → ${value.client}` }
  return <section aria-label={t('Conversation {stream}', { stream: value.stream })} className="pt-2">
    <div className="flex flex-wrap items-center gap-2">{back}<h3 className="text-xs font-bold">{t('Conversation {stream}', { stream: value.stream })} · {value.protocol}</h3><button type="button" className="wb-button" onClick={() => onPackets(`stream=${value.stream}`)}>{t('Show its packets')}</button>
      <label className="wb-field !flex-row !items-center">{t('Show data as')}<select value={mode} onChange={event => setMode(event.target.value)}><option value="text">{t('Text')}</option><option value="hex">{t('Hexadecimal')}</option></select></label></div>
    <div className="mt-2"><Facts rows={[[t('Client'), <span key="a" className="wb-mono">{value.client}</span>], [t('Server'), <span key="b" className="wb-mono">{value.server}</span>], [t('Start'), value.start.utc && <Stamp ms={value.start.ms} />], [t('Duration'), span(value.duration)], [t('State'), stateText(t, value.state)]]} /></div>
    {value.assumed && value.stream.startsWith('tcp') && <p className="wb-note mt-1">{t('The opening of this connection is not in the capture. Which side is the client was guessed from the port numbers and the first packet.')}</p>}
    <Warnings items={[...new Set([...value.notes, ...value.directions.flatMap(item => item.notes)])].map(note => say(t, note))} />
    <div className="mt-2"><Table head={[t('Direction'), t('Packets'), t('Data'), t('Missing'), t('Repeated'), t('File')]}>{value.directions.map(item => <tr key={item.way}><td>{way[item.way]}</td><td>{item.frames}</td><td>{formatBytes(item.bytes)}</td><td className={item.missing ? 'is-warn' : ''}>{formatBytes(item.missing)}</td><td>{formatBytes(item.repeated)}</td><td className="whitespace-nowrap"><RefLink value={item.path}>{item.path?.split('/').pop()}</RefLink></td></tr>)}</Table></div>
    <ol className="mt-3 space-y-2">{value.segments.map(item => <li key={item.index} className="fx-event" style={{ borderLeft: `3px solid var(${item.way === 'client' ? '--wb-accent' : '--wb-success'})` }}>
      <p className="wb-note break-words"><strong className="text-[color:var(--wb-text)]">{way[item.way]}</strong> · <span className="wb-mono">{arrow[item.way]}</span> · {t('Packet')} <FrameLink number={item.frame} onFrame={onFrame} />{item.lastFrame !== item.frame && <> – <FrameLink number={item.lastFrame} onFrame={onFrame} /></>}{item.utc && value.start.utc && ` · +${((item.ms - value.start.ms) / 1000).toFixed(3)} s`} · {t('{count} bytes', { count: item.size })}</p>
      {item.kind === 'gap' ? <p className="is-warn mt-1">{t('Missing here: {count} bytes. The capture does not contain them.', { count: item.size })}</p> : item.kind === 'repeat' ? <p className={`mt-1 ${item.differs ? 'is-danger' : 'wb-note'}`}>{item.differs ? t('Repeated data with different content than the first copy.') : item.keepAlive ? t('Keep-alive: one byte that was already sent.') : t('Repeated data, equal to the first copy.')}</p>
        : <><pre className={`wb-pre mt-1 ${mode === 'text' ? '!whitespace-pre-wrap [overflow-wrap:anywhere]' : ''}`}>{mode === 'text' ? item.text : dump(item.rows, width < 640 ? 8 : 16)}</pre>{item.cut > 0 && <p className="wb-note mt-1">{t('{count} more bytes are in the file of this direction.', { count: item.cut })}</p>}</>}
    </li>)}</ol>
    {value.total === 0 && <Empty>{t('This connection carried no data.')}</Empty>}
    {(offset > 0 || value.next !== null) && <div className="flex flex-wrap items-center gap-2 py-2"><button type="button" className="wb-button" disabled={offset === 0} onClick={() => setPages(pages.slice(0, -1))}>{t('Previous')}</button><span className="wb-note">{t('{from} to {to} of {total}', { from: offset + 1, to: offset + value.segments.length, total: value.total })}</span><button type="button" className="wb-button" disabled={value.next === null} onClick={() => setPages([...pages, value.next])}>{t('Next')}</button></div>}
  </section>
}

// -- summaries of the whole capture ------------------------------------------------------------------
const Follow = ({ id, onStream }) => <button type="button" className="fx-ref whitespace-nowrap" onClick={() => onStream(id)}>{id}</button>
function Conversations({ value, onStream }) {
  const { t } = useI18n()
  const both = (packets, bytes) => `${packets} / ${formatBytes(bytes)}`
  const streams = rows => <Paged rows={rows}>{page => <Table head={[t('Stream'), t('Client'), t('Server'), t('Protocol'), t('Packets'), t('Bytes'), t('Client to server'), t('Server to client'), t('Start'), t('Duration'), t('State')]}>{page.map(row => <tr key={row.id}><td><Follow id={row.id} onStream={onStream} /></td><td className="wb-mono whitespace-nowrap">{row.client}{row.assumed && row.state ? ' ?' : ''}</td><td className="wb-mono whitespace-nowrap">{row.server}</td><td>{row.protocol}</td><td>{row.packets}</td><td className="whitespace-nowrap">{formatBytes(row.bytes)}</td><td className="whitespace-nowrap">{both(row.packetsAB, row.bytesAB)}</td><td className="whitespace-nowrap">{both(row.packetsBA, row.bytesBA)}</td><td><When item={row} /></td><td className="whitespace-nowrap">{span(row.duration)}</td><td className="whitespace-nowrap">{stateText(t, row.state)}</td></tr>)}</Table>}</Paged>
  return <>
    <Part title={t('Address pairs')} note={t('Bytes count whole frames as they were on the wire.')}><Paged rows={value.ip}>{page => <Table head={[t('Address A'), t('Address B'), t('Packets'), t('Bytes'), t('A to B'), t('B to A'), t('Start'), t('Duration')]}>{page.map(row => <tr key={row.id}><td className="wb-mono whitespace-nowrap">{row.a}</td><td className="wb-mono whitespace-nowrap">{row.b}</td><td>{row.packets}</td><td className="whitespace-nowrap">{formatBytes(row.bytes)}</td><td className="whitespace-nowrap">{both(row.packetsAB, row.bytesAB)}</td><td className="whitespace-nowrap">{both(row.packetsBA, row.bytesBA)}</td><td><When item={row} /></td><td className="whitespace-nowrap">{span(row.duration)}</td></tr>)}</Table>}</Paged></Part>
    <Part title={t('TCP connections')} note={value.tcp.some(row => row.assumed) ? t('A question mark after the client means that the opening of the connection is not in the capture, so the roles are a guess.') : ''}>{value.tcp.length ? streams(value.tcp) : <Empty>{t('This capture has no TCP connections.')}</Empty>}</Part>
    <Part title={t('UDP exchanges')} note={t('UDP has no connections. Packets between the same two ports are listed together. The client is the side that sent first, unless the port numbers show that it is the service.')}>{value.udp.length ? streams(value.udp) : <Empty>{t('This capture has no UDP packets.')}</Empty>}</Part>
  </>
}

function Protocols({ value }) {
  const { t } = useI18n()
  return <Part title={t('Protocol hierarchy')} note={t('A packet counts once in every line it belongs to. The lines below a protocol are a part of it, not extra packets.')}>
    <Table head={[t('Protocol'), t('Packets'), t('Share'), t('Bytes')]}>{value.rows.map(row => <tr key={row.id}><td className="whitespace-nowrap"><span style={{ paddingLeft: row.depth * 16 }}>{row.title}</span></td><td>{row.frames}</td><td className="min-w-28"><span className="flex items-center gap-2"><span className="wb-mono w-12 flex-shrink-0 text-right">{row.share.toFixed(1)}%</span><span aria-hidden="true" className="h-2 flex-1 overflow-hidden rounded-full bg-[color:var(--wb-active)]"><span className="block h-full bg-[color:var(--wb-accent-fill)]" style={{ width: `${row.share}%` }} /></span></span></td><td className="whitespace-nowrap">{formatBytes(row.bytes)}</td></tr>)}</Table>
  </Part>
}

function Dns({ value, onFrame, onPackets }) {
  const { t } = useI18n()
  if (!value.total) return <Empty>{t('This capture has no DNS messages.')}</Empty>
  return <>
    <Part title={t('Queries per domain')} note={t('Names are grouped by their last two labels, which is not always the registered domain (example: co.uk). Entropy is the average per name, in bits per character of the part before the domain. Ordinary names are usually below 3, long encoded ones above 3.5. Many long, unique names are a reason to look closer, not a finding.')}>
      <Paged rows={value.domains} size={25}>{page => <Table head={[t('Domain'), t('Queries'), t('Unique names'), t('Not existing'), t('Unanswered'), t('Longest name'), t('Average length'), t('Entropy'), t('Types'), t('Clients')]}>{page.map(row => <tr key={row.domain}><td className="min-w-32">{row.domain && <button type="button" className="fx-ref" title={t('Filter the packet list')} onClick={() => onPackets(`dns.qry.name:"${row.domain}"`)}>{row.domain}</button>}</td><td>{row.queries}</td><td>{row.uniqueNames}</td><td>{row.nxdomain}</td><td>{row.unanswered}</td><td>{row.longestName}</td><td>{row.averageLength}</td><td>{row.entropy}</td><td className="whitespace-nowrap">{row.types}</td><td className="wb-mono">{row.clients}</td></tr>)}</Table>}</Paged></Part>
    <Part title={t('Queries and answers')}>
      <Paged rows={value.pairs}>{page => <Table head={[t('Packet'), t('Name'), t('Type'), t('Result'), t('Answers'), t('TTL (s)'), t('Delay'), t('Time'), t('Client'), t('Server'), t('Actions')]}>{page.map(row => <tr key={row.id}><td className="whitespace-nowrap"><FrameLink number={row.query} onFrame={onFrame} />{row.query && row.reply ? ' → ' : ''}<FrameLink number={row.reply} onFrame={onFrame} /></td><td className="wb-mono fx-wrap !min-w-44 break-all">{row.name}</td><td>{row.type}</td><td className={row.rcode === 'NOERROR' ? '' : 'is-warn'}>{row.reply ? row.rcode : t('no answer in the capture')}{row.query ? '' : ` (${t('query not in the capture')})`}{row.truncated ? ` (${t('cut short')})` : ''}</td><td className="wb-mono fx-wrap !min-w-44 break-words">{row.answers}</td><td>{row.ttl}</td><td className="whitespace-nowrap">{span(row.delay)}</td><td><When item={row} /></td><td className="wb-mono">{row.client}</td><td className="wb-mono">{row.server}</td><td><Keep item={{ ...row, kind: 'DNS', text: `${row.client} DNS ${row.type} ${row.name}: ${row.reply ? `${row.rcode} ${row.answers}`.trim() : 'no answer in the capture'}` }} /></td></tr>)}</Table>}</Paged></Part>
  </>
}

function Http({ value, onFrame, onStream }) {
  const { t } = useI18n()
  if (!value.total) return <Empty>{t('This capture has no unencrypted HTTP/1.x messages.')}</Empty>
  const file = path => path && <RefLink value={path}>{path.split('/').pop()}</RefLink>
  return <Part title={t('Requests and responses')} note={t('Only unencrypted HTTP/1.x is listed. Times and names in the headers come from the two programs, not from the capture.')}>
    <Paged rows={value.pairs} size={50}>{page => <ul className="space-y-2">{page.map(row => <li key={row.id}><details className="wb-step group"><summary><ChevronRight size={14} aria-hidden="true" className="wb-step-icon flex-shrink-0 group-open:rotate-90" />
      <span className="wb-step-title"><strong>{row.method || t('Response without a request')}</strong> <span className="wb-mono break-all">{row.url}</span><span className="wb-note block"><When item={row} /> · {row.client} · <span className={row.status >= 400 ? 'is-warn' : ''}>{row.status ? `${row.status} ${row.reason}` : t('no response header in the capture')}</span>{row.type && ` · ${row.type}`}{row.responseSize > 0 && ` · ${formatBytes(row.responseSize)}`}{row.status && !row.complete ? <span className="is-warn"> · {t('incomplete')}</span> : null}</span></span></summary>
      <div className="wb-step-body space-y-2">
        <Facts rows={[[t('Packets'), <span key="p"><FrameLink number={row.request} onFrame={onFrame} />{row.request && row.response ? ' → ' : ''}<FrameLink number={row.response} onFrame={onFrame} /></span>], [t('Stream'), <Follow key="s" id={row.stream} onStream={onStream} />], [t('Client'), row.client], [t('Server'), row.server], [t('Duration'), span(row.duration)], [t('Request body'), file(row.requestPath)], [t('Response body'), file(row.responsePath)], [t('Note'), noteText(t, row.notes)], [t('Actions'), <Keep key="k" item={{ ...row, kind: 'HTTP', text: `${row.client} ${row.method} ${row.url}: ${row.status ?? 'no response header in the capture'}` }} />]]} />
        {row.headers.request.length > 0 && <div><h4 className="text-xs font-bold">{t('Request headers')}</h4><pre className="wb-pre mt-1 !whitespace-pre-wrap [overflow-wrap:anywhere]">{row.headers.request.join('\n')}</pre></div>}
        {row.headers.response.length > 0 && <div><h4 className="text-xs font-bold">{t('Response headers')}</h4><pre className="wb-pre mt-1 !whitespace-pre-wrap [overflow-wrap:anywhere]">{row.headers.response.join('\n')}</pre></div>}
      </div></details></li>)}</ul>}</Paged>
  </Part>
}

function Tls({ value, onFrame, onStream }) {
  const { t } = useI18n()
  if (!value.total) return <Empty>{t('This capture has no TLS handshakes.')}</Empty>
  const day = text => { const ms = Date.parse(text); return Number.isFinite(ms) ? <Stamp ms={ms} /> : text }
  const hash = (name, value_, source) => value_ && <><span className="wb-mono break-all">{value_}</span><CopyValue value={value_} label={name} /><span className="wb-mono wb-note block break-all">{source}</span></>
  return <Part title={t('TLS handshakes')} note={t('The content is encrypted; only the handshake can be read. JA3 is an MD5 over values that the client offers. Programs with the same TLS library and settings share it, so it is a hint and not an identity.')}>
    <Paged rows={value.sessions} size={50}>{page => <ul className="space-y-2">{page.map(row => <li key={row.id}><details className="wb-step group"><summary><ChevronRight size={14} aria-hidden="true" className="wb-step-icon flex-shrink-0 group-open:rotate-90" />
      <span className="wb-step-title"><strong className="wb-mono break-all">{row.sni || (row.hello ? t('no server name') : t('ClientHello not in the capture'))}</strong><span className="wb-note block"><When item={row} /> · {row.client} → {row.server} · {row.version || t('ServerHello not in the capture')}{row.cipher && ` · ${row.cipher}`}</span></span></summary>
      <div className="wb-step-body space-y-2">
        <Facts rows={[[t('Packets'), <span key="p"><FrameLink number={row.hello} onFrame={onFrame} />{row.hello && row.reply ? ' → ' : ''}<FrameLink number={row.reply} onFrame={onFrame} /></span>], [t('Stream'), <Follow key="s" id={row.stream} onStream={onStream} />], [t('Server name (SNI)'), row.sni], [t('Version in use'), row.version], [t('Versions offered'), row.offeredVersions], [t('Cipher suite in use'), row.cipher], [t('Cipher suites offered'), row.offeredCiphers.join(', ')], [t('Application protocol (ALPN)'), row.alpn], [t('ALPN offered'), row.offeredAlpn], ['JA3', hash('JA3', row.ja3, row.ja3String)], ['JA3S', hash('JA3S', row.ja3s, row.ja3sString)], [t('Encrypted data'), t('{up} from the client, {down} from the server', { up: formatBytes(row.bytesUp), down: formatBytes(row.bytesDown) })], [t('Hello Retry Request'), row.retry ? t('yes') : ''], [t('Note'), noteText(t, row.notes)], [t('Actions'), <Keep key="k" item={{ ...row, kind: 'TLS', text: `${row.client} TLS ${row.sni || row.server} ${row.version}`.trim() }} />]]} />
        {row.certificates.map(item => <div key={item.index} className="fx-event"><h4 className="mb-1 text-xs font-bold">{t('Certificate {number}', { number: item.index })}</h4>{item.problem ? <p className="is-warn">{item.problem}</p> : <Facts rows={[[t('Subject'), item.subject], [t('Issuer'), item.issuer], [t('Valid from'), day(item.start)], [t('Valid until'), day(item.until)], [t('Names'), item.alternatives.join(', ')], [t('Serial number'), <span key="n" className="wb-mono break-all">{item.serial}</span>], [t('Public key'), item.key], [t('Signature algorithm'), item.signature], [t('Certificate authority'), item.authority ? t('yes') : t('no')], [t('Subject and issuer'), item.selfIssued ? t('the same name') : t('different names')]]} />}<p className="mt-1"><RefLink value={item.path}>{item.path?.split('/').pop()}</RefLink></p></div>)}
      </div></details></li>)}</ul>}</Paged>
  </Part>
}

const SUMMARIES = { conversations: ['net.conversations', Conversations], protocols: ['net.hierarchy', Protocols], dns: ['net.dns', Dns], http: ['net.http', Http], tls: ['net.tls', Tls] }
function Summary({ target, clock, id, ...actions }) {
  const [op, Body] = SUMMARIES[id], { value, error } = useOp(op, { ref: target, clock })
  return error ? <Problem>{error}</Problem> : value ? <Body value={value} {...actions} /> : <Loading />
}

/** Packets, conversations and protocol summaries of a capture (engine/forensics/formats/network.js). */
export default function PacketsView({ target, focus = null, onOffset }) {
  const { t } = useI18n()
  const clock = useLab(state => state.work.clocks[evidenceOf(target)]) ?? null
  const root = useRef(null), width = useElementWidth(root)
  const [tab, setTab] = useState('packets')
  const [list, setList] = useState({ query: '', offset: 0 })
  const [frame, setFrame] = useState(null)
  const [stream, setStream] = useState(null)
  // Without a filter the list holds every packet in order, so the page of a packet follows from its number.
  const goFrame = useCallback(number => { setStream(null); setTab('packets'); setList({ query: '', offset: Math.floor((number - 1) / PAGE) * PAGE }); setFrame(number) }, [])
  const goFilter = query => { setStream(null); setTab('packets'); setList({ query, offset: 0 }); setFrame(null) }
  useEffect(() => { const number = frameOf(focus); if (number) goFrame(number) }, [focus, goFrame])
  const tabs = [['packets', t('Packets')], ['conversations', t('Conversations')], ['protocols', t('Protocols')], ['dns', 'DNS'], ['http', 'HTTP'], ['tls', 'TLS']]
  return <div ref={root} className="min-w-0">
    <div className="wb-views mt-1 max-w-full overflow-x-auto" role="tablist" aria-label={t('Views of this capture')}>{tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className="flex-shrink-0" onClick={() => { setStream(null); setTab(id) }}>{label}</button>)}</div>
    {stream ? <StreamPane key={stream} target={target} clock={clock} stream={stream} width={width} onClose={() => setStream(null)} onPackets={goFilter} onFrame={goFrame} />
      : tab === 'packets' ? <Packets target={target} clock={clock} list={list} setList={setList} frame={frame} setFrame={setFrame} width={width} onStream={setStream} onOffset={onOffset} />
        : <Summary key={tab} target={target} clock={clock} id={tab} onFrame={goFrame} onStream={setStream} onPackets={goFilter} />}
  </div>
}
