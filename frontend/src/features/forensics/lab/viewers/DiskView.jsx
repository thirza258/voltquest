/**
 * Layout of a disk or volume image: a proportional map with the list of its areas, a search for files by their content, slack
 * space, and everything the file system stores about one entry (what `istat` of The Sleuth Kit prints).
 *
 * Names of structures, fields and attributes, and the reasons the reader gives for a result, are shown as the engine returns them.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { create } from 'zustand'
import { useI18n } from '../../../../i18n/index.jsx'
import { evidenceOf } from '../../../../engine/forensics/refs.js'
import { useLab } from '../store.js'
import { useOp } from '../useOp.js'
import { Empty, Loading, Pager, Problem, RefLink, Warnings, formatBytes, hexOffset } from '../parts.jsx'

const PAGE = 100, RUNS = 12, SUGGESTED = 400

// One colour per meaning, tested for colour-blind readers on both themes; grey is space without an owner. Red always comes with a sign.
const BLUE = 'fill-[#338ced] [[data-theme=light]_&]:fill-[#257de0]', TEAL = 'fill-[#00a888] [[data-theme=light]_&]:fill-[#00b894]', ORANGE = 'fill-[#e76624] [[data-theme=light]_&]:fill-[#f47230]', GREY = 'fill-[color:var(--wb-border-strong)]', RED = 'fill-[color:var(--wb-danger)]'
/** Kinds of area. `front`: a higher one is drawn over its neighbours, so that a structure of one sector stays visible. */
const KINDS = {
  partition: { label: 'Partition', note: 'Open it to see its file system.', fill: BLUE, front: 1 },
  unpartitioned: { label: 'Unpartitioned', note: 'No partition covers it. Small gaps come from alignment. Content here can be left from a deleted partition or hidden on purpose.', fill: GREY, front: 0 },
  allocated: { label: 'Files', note: 'Content of files that exist now.', fill: BLUE, front: 1 },
  deleted: { label: 'Free, still listed by a deleted file', note: 'No current file uses it, but a deleted entry points here. Recovery from metadata reads it.', fill: ORANGE, front: 3 },
  unallocated: { label: 'Free', note: 'No entry points here. Old content can remain, and only carving finds it.', fill: GREY, front: 0 },
  metadata: { label: 'Structures', note: 'Boot sectors, tables, bitmaps, directories and journals.', onDisk: 'Boot record, partition tables and their copies.', fill: TEAL, front: 2 },
  unowned: { label: 'Allocated, but no file lists it', note: 'Damage, a feature this reader does not know, or data hidden on purpose.', fill: RED, front: 4, sign: true },
  bad: { label: 'Marked as bad', note: 'The file system never uses it, so data can be hidden here.', fill: RED, front: 4, sign: true },
  outside: { label: 'Outside the file system', note: 'Behind the last cluster: part of the volume that no file can use.', fill: GREY, front: 0 },
  more: { label: 'Not listed: too many areas', note: '', fill: GREY, front: 0 },
}
const TYPES = [['jpeg', 'JPEG'], ['png', 'PNG'], ['gif', 'GIF'], ['pdf', 'PDF'], ['zip', 'ZIP/DOCX/XLSX'], ['gzip', 'gzip'], ['sqlite', 'SQLite']]
const RECOVERY = { complete: 'Content can be complete', partial: 'Part of the content is gone', overwritten: 'Content was overwritten', unknown: 'State of the content is not known' }

/** The workbench unmounts this view when another tab opens, for example after a file was recovered. The place in each image is kept here. */
const usePlaces = create(() => ({}))
const START = { kind: '', picked: null, offset: 0, area: '', types: TYPES.map(([type]) => type), align: 1, search: null, volume: '', text: '', entry: null, slack: false, slackOffset: 0, bytes: null }
function usePlace(target) {
  const key = `${useLab(state => state.manifest.id)} ${target}`, place = usePlaces(state => state[key]) ?? START
  return [place, patch => usePlaces.setState(state => ({ [key]: { ...(state[key] ?? START), ...patch } }))]
}

// -- positions -----------------------------------------------------------------------------------
/** `at(ref, offset, imageOffset)` is the same position in the open item, or null. Only the Hex tab of the open item can jump to it. */
const Positions = createContext(null)
function positionsOf(layout, target, wrapped, onOffset) {
  const evidence = evidenceOf(target)
  if (!layout) return { onOffset, evidence, at: (ref, offset) => wrapped ? null : offset }
  const [first] = layout.segments, shift = !first || first.imageOffset === null ? null : first.imageOffset - first.offset, fixed = shift !== null && layout.segments.every(item => item.imageOffset !== null && item.imageOffset - item.offset === shift)
  return { onOffset, evidence, at: (ref, offset, imageOffset) => layout.decoded || offset === null ? null : ref === layout.ref ? offset : fixed && imageOffset !== null ? imageOffset - shift : null }
}
/** An offset. It opens the Hex tab when it is a position in the open item, and is plain text otherwise. */
function Offset({ of, value, image = null }) {
  const { t } = useI18n(), { at, onOffset } = useContext(Positions), to = at(of, value, image)
  if (value === null || value === undefined) return null
  return to === null ? <span className="wb-mono whitespace-nowrap">{hexOffset(value)}</span> : <button type="button" className="fx-ref whitespace-nowrap" title={t('Show in the Hex tab')} onClick={() => onOffset(to)}>{hexOffset(value)}</button>
}

function Section({ id, title, note, children }) { return <section aria-labelledby={id}><h3 id={id} className="text-xs font-bold">{title}</h3>{note && <p className="wb-note mt-1">{note}</p>}{children}</section> }
function Table({ head, children, className = '', box = null }) { return <div ref={box} className={`relative mt-2 overflow-auto ${className}`}><table className="wb-table"><thead><tr>{head.map((name, index) => <th key={index}>{name}</th>)}</tr></thead><tbody>{children}</tbody></table></div> }
function Bytes({ rows }) { const { t } = useI18n(); return <pre className="wb-pre mt-2" tabIndex={0} aria-label={t('Hexadecimal view')}>{rows.map(row => `${row.offset.toString(16).padStart(8, '0')}  ${row.hex.join(' ').padEnd(47)}  ${row.ascii}`).join('\n')}</pre> }

// -- the map -------------------------------------------------------------------------------------
const WIDTH = 720, GUTTER = 74, NARROW = 2
/**
 * Pieces of the map. A volume is cut into rows that read like text, so that areas of a few kilobytes stay visible; a partitioned
 * disk is one bar. Between wide pieces stays a gap of two units, and narrow ones get a minimum width.
 */
function piecesOf(segments, size, rows, plot) {
  const span = Math.max(512, Math.ceil(size / rows / 512) * 512), pieces = []
  segments.forEach((segment, index) => {
    for (let from = segment.offset, end = from + segment.length; from < end;) {
      const row = Math.floor(from / span), to = Math.min(end, (row + 1) * span), room = (to - from) / span * plot, width = Math.max(NARROW, room > 6 ? room - 2 : room)
      pieces.push({ index, row, left: Math.min((from - row * span) / span * plot, plot - width), width })
      from = to
    }
  })
  const front = piece => KINDS[segments[piece.index].kind].front
  return { span, pieces: pieces.sort((a, b) => front(a) - front(b) || b.width - a.width) }
}

function DiskMap({ layout, kind, active, onPoint, onPick }) {
  const { t } = useI18n(), { segments, size, level } = layout, bar = level === 'disk', rows = bar ? 1 : 8, high = bar ? 28 : 16, step = bar ? 48 : 22, gutter = bar ? 0 : GUTTER, height = rows * step - (bar ? 0 : 6)
  const { span, pieces } = useMemo(() => piecesOf(segments, size, rows, WIDTH - gutter), [segments, size, rows, gutter])
  /** The piece under the pointer. A narrow one also catches the pointer next to it. */
  function hit(event) {
    const box = event.currentTarget.getBoundingClientRect(), x = (event.clientX - box.left) / box.width * WIDTH - gutter, row = Math.floor((event.clientY - box.top) / box.height * height / step)
    const near = pieces.filter(piece => piece.row === row && x >= piece.left - (piece.width < 8 ? 4 : 2) && x <= piece.left + piece.width + (piece.width < 8 ? 4 : 2))
    return near.length ? near.reduce((best, piece) => piece.width < best.width ? piece : best).index : null
  }
  const parts = Object.entries(layout.totals).filter(([, bytes]) => bytes).map(([name, bytes]) => `${t(KINDS[name].label)} ${formatBytes(bytes)}`).join(', ')
  return <div className="mt-2 overflow-x-auto"><svg viewBox={`0 0 ${WIDTH} ${height}`} className="w-full min-w-[640px] max-w-[900px] cursor-pointer" role="img" aria-label={t('Map of {size}. {parts}. The tables below list the same areas.', { size: formatBytes(size), parts })} onPointerMove={event => onPoint(hit(event))} onPointerLeave={() => onPoint(null)} onClick={event => onPick(hit(event))}>
    {!bar && Array.from({ length: rows }, (_, row) => row * span < size && <text key={row} x="0" y={row * step + high / 2 + 4} className="fx-label wb-mono">{hexOffset(row * span)}</text>)}
    {pieces.map(({ index, row, left, width }) => <rect key={`${index}.${row}`} x={gutter + left} y={row * step} width={width} height={high} rx={width > 8 ? 3 : 0} className={KINDS[segments[index].kind].fill} opacity={!kind || segments[index].kind === kind ? 1 : 0.2} />)}
    {pieces.filter(piece => piece.index === active).map(({ index, row, left, width }) => <rect key={`${index}.${row}`} x={gutter + left - 1.5} y={row * step + 1} width={width + 3} height={high - 2} rx="3" fill="none" stroke="var(--wb-text)" strokeWidth="2" />)}
    {bar && pieces.filter(({ index, width }) => segments[index].kind === 'partition' && width > 26).map(({ index, left }) => <text key={index} x={gutter + left + 7} y={high / 2 + 4} fill="#ffffff" fontSize="12" fontWeight="600" pointerEvents="none">{segments[index].ref.split('/').pop()}</text>)}
    {bar && <><text x="0" y={high + 15} className="fx-label">0</text><text x={WIDTH} y={high + 15} textAnchor="end" className="fx-label">{formatBytes(size)}</text></>}
  </svg></div>
}
const Swatch = ({ kind }) => KINDS[kind].sign ? <TriangleAlert size={12} aria-hidden="true" className="is-danger inline shrink-0" /> : <svg width="10" height="10" aria-hidden="true" className="inline shrink-0"><rect width="10" height="10" rx="2" className={KINDS[kind].fill} /></svg>
const Kind = ({ kind, children }) => <span className="flex items-center gap-1.5"><Swatch kind={kind} />{children}</span>

/** What lies in one area: the name of a structure, a partition with its type, or whether an unused part holds data. */
function Content({ segment }) {
  const { t } = useI18n()
  if (segment.kind === 'metadata') return <span className="wb-mono">{segment.label}</span>
  if (!segment.ref) return null
  return <><RefLink value={segment.ref}>{segment.ref.split(':').pop()}</RefLink> <span className="wb-note">{segment.kind === 'unpartitioned' ? segment.blank ? t('zeros only') : t('has data') : segment.detail}</span></>
}
const Range = ({ of, segment }) => <><Offset of={of} value={segment.offset} image={segment.imageOffset} /> – <span className="wb-mono">{hexOffset(segment.offset + segment.length - 1)}</span></>

function Areas({ layout, place, change }) {
  const { t } = useI18n(), box = useRef(null), [point, setPoint] = useState(null), { segments, size, totals, level } = layout, { evidence } = useContext(Positions)
  const rows = segments.map((segment, index) => ({ ...segment, index })).filter(item => !place.kind || item.kind === place.kind), offset = place.offset < rows.length ? place.offset : 0, active = point ?? place.picked, shown = segments[active]
  const moved = segments.some(item => item.imageOffset !== null && item.imageOffset !== item.offset)
  const pick = index => { if (index === null) return; const kind = place.kind && place.kind !== segments[index].kind ? '' : place.kind, among = kind ? segments.filter(item => item.kind === kind).indexOf(segments[index]) : index; change({ picked: index, kind, offset: among - among % PAGE }) }
  // Brings the selected area into view inside the list, without moving the page.
  useEffect(() => { const row = box.current?.querySelector('[data-picked]'); if (row) box.current.scrollTop = row.offsetTop - box.current.clientHeight / 2 }, [place.picked, offset])
  return <>
    <Section id="fx-map" title={t('Map')} note={level === 'disk' ? t('The bar shows the whole disk from the first to the last byte, in proportion. Very small areas are drawn wider than they are.') : t('Read the map like text: from left to right, then the next row. The number is the offset where a row starts. Very small areas are drawn wider than they are.')}>
      <DiskMap layout={layout} kind={place.kind} active={active} onPoint={setPoint} onPick={pick} />
      <p className="mt-1 min-h-[3em] text-xs leading-[1.5]" aria-live="polite">{shown ? <><Swatch kind={shown.kind} /> <strong>{t(KINDS[shown.kind].label)}</strong> <Content segment={shown} /> · {formatBytes(shown.length)} · <Range of={layout.ref} segment={shown} /></> : <span className="wb-note">{t('Point to an area of the map to see what it is. Select it to find it in the list.')}</span>}</p>
      <Table head={[t('Area'), t('Size'), t('Share'), t('Pieces')]}>{Object.entries(KINDS).filter(([kind]) => totals[kind]).map(([kind, { label, note, onDisk }]) => <tr key={kind}><td><Kind kind={kind}><button type="button" className="fx-ref" aria-pressed={place.kind === kind} title={t('Show only these areas')} onClick={() => change({ kind: place.kind === kind ? '' : kind, picked: null, offset: 0 })}>{t(label)}</button></Kind><span className="wb-note block">{t(level === 'disk' && onDisk ? onDisk : note)}</span></td><td className="whitespace-nowrap">{formatBytes(totals[kind])}</td><td className="whitespace-nowrap">{totals[kind] / size < 0.001 ? '< 0.1%' : `${(totals[kind] / size * 100).toFixed(1)}%`}</td><td>{segments.filter(item => item.kind === kind).length}</td></tr>)}</Table>
    </Section>
    <Section id="fx-areas" title={t('Areas in order')} note={place.kind ? <>{t('Only: {kind}.', { kind: t(KINDS[place.kind].label) })} <button type="button" className="fx-ref" onClick={() => change({ kind: '', offset: 0 })}>{t('Show all areas')}</button></> : null}>
      <Pager offset={offset} limit={PAGE} total={rows.length} onChange={value => change({ offset: value })} />
      <Table box={box} className="max-h-80" head={[t('Start and end'), ...(moved ? [t('Start in {name}', { name: evidence })] : []), t('Size'), t('Area'), t('Content')]}>{rows.slice(offset, offset + PAGE).map(item => <tr key={item.index} data-picked={item.index === place.picked ? '' : undefined} className={item.index === active ? 'fx-hit' : ''} onPointerEnter={() => setPoint(item.index)} onPointerLeave={() => setPoint(null)} onFocus={() => setPoint(item.index)} onBlur={() => setPoint(null)}><td className="whitespace-nowrap"><Range of={layout.ref} segment={item} /></td>{moved && <td className="wb-mono">{item.imageOffset === null ? '' : hexOffset(item.imageOffset)}</td>}<td className="whitespace-nowrap">{formatBytes(item.length)}</td><td><Kind kind={item.kind}>{t(KINDS[item.kind].label)}</Kind></td><td><Content segment={item} /></td></tr>)}</Table>
    </Section>
  </>
}

// -- carving -------------------------------------------------------------------------------------
function Hit({ hit, source, moved }) {
  const { t } = useI18n(), derive = useLab(state => state.derive), openRef = useLab(state => state.openRef), known = useLab(state => state.derived.find(item => item.parent === source && item.name === hit.name && item.size === hit.length))
  const [problem, setProblem] = useState('')
  async function recover() { setProblem(''); try { const record = await derive('disk.carveExtract', { ref: source, offset: hit.offset, length: hit.length, type: hit.extension }); openRef(record.id) } catch (error) { setProblem(error.message) } }
  return <tr>
    <td>{hit.label}<span className="wb-note block">{hit.detail}</span></td>
    <td><Offset of={source} value={hit.offset} image={hit.imageOffset} /></td>
    {moved && <td>{hit.imageOffset === null ? t('no fixed position') : <span className="wb-mono">{hexOffset(hit.imageOffset)}</span>}</td>}
    <td className="whitespace-nowrap">{formatBytes(hit.length)}</td>
    <td className={hit.endFound ? '' : 'is-warn'}>{hit.endFound ? t('found') : t('not found')}</td>
    <td className="fx-wrap !min-w-[13rem]"><span className={hit.valid === null ? '' : hit.valid ? 'is-ok' : 'is-danger'}>{hit.valid === null ? t('Structure fits, no checksum') : hit.valid ? t('Checksum matches') : t('Does not fit')}</span><span className="wb-note block">{hit.check}</span>{hit.pieces > 1 && <span className="is-warn block text-xs">{t('It covers {count} separate free areas, so it can be made of parts of different files.', { count: hit.pieces })}</span>}</td>
    <td>{known ? <span className="whitespace-nowrap text-xs">{t('Saved as')} <RefLink value={known.id} /></span> : <button type="button" className="wb-button" aria-label={`${t('Recover as derived artifact')}: ${hit.name}`} onClick={recover}>{t('Recover as derived artifact')}</button>}<Problem>{problem}</Problem></td>
  </tr>
}

const WHOLE = { disk: 'The whole disk', volume: 'The whole volume', none: 'The whole image' }
function Carving({ areas, level = 'none', place, change }) {
  const { t } = useI18n(), { evidence } = useContext(Positions), { value, error, loading } = useOp('disk.carve', place.search ?? {}, Boolean(place.search))
  const area = areas.find(item => item.ref === place.area) ?? areas[0], toggle = type => change({ types: place.types.includes(type) ? place.types.filter(item => item !== type) : [...place.types, type] })
  const moved = Boolean(value?.hits.some(hit => hit.imageOffset !== hit.offset))
  return <Section id="fx-carve" title={t('Find files by their content')} note={t('Carving looks for the first bytes of known formats and follows the format to its end. It needs no file system, so it finds neither names nor times, and only a file stored in one piece comes out whole.')}>
    <form className="mt-2 flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); change({ search: { ref: area.ref, types: TYPES.map(([type]) => type).filter(type => place.types.includes(type)), align: place.align } }) }}>
      <label className="wb-field">{t('Search in')}<select className="wb-select" value={area.ref} onChange={event => change({ area: event.target.value })}>{areas.map(item => <option key={item.ref} value={item.ref}>{`${item.label === '' ? t(WHOLE[level]) : item.label === '/$Unallocated' ? `${t('Free space')} (${item.label})` : item.label}${item.size === undefined ? '' : ` · ${formatBytes(item.size)}`}`}</option>)}</select></label>
      <label className="wb-field">{t('A file can start')}<select className="wb-select" value={place.align} onChange={event => change({ align: Number(event.target.value) })}><option value={1}>{t('at every byte')}</option><option value={512}>{t('only at the start of a sector (faster)')}</option></select></label>
      <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"><legend className="mb-1 text-[11.5px] text-[color:var(--wb-muted)]">{t('File types')}</legend>{TYPES.map(([type, label]) => <label key={type} className="flex items-center gap-1"><input type="checkbox" checked={place.types.includes(type)} onChange={() => toggle(type)} />{label}</label>)}</fieldset>
      <button type="submit" className="wb-button is-primary" disabled={!place.types.length}>{t('Search')}</button>
    </form>
    <Problem>{error}</Problem>{place.search && loading && !value && <Loading />}
    {value && <><p role="status" className="mt-2 text-xs">{t('{count} files found in {name}, {size} searched.', { count: `${value.hits.length}${value.more ? '+' : ''}`, name: value.ref, size: formatBytes(value.size) })}</p><Warnings items={value.notes} />
      {value.hits.length > 0 && <Table head={[t('Type'), t('Offset'), ...(moved ? [t('Offset in {name}', { name: evidence })] : []), t('Size'), t('End'), t('Check'), '']}>{value.hits.map(hit => <Hit key={hit.offset} hit={hit} source={value.ref} moved={moved} />)}</Table>}</>}
  </Section>
}

// -- slack ---------------------------------------------------------------------------------------
/** The bytes behind the end of one file, up to the end of its last cluster or of its metadata record. */
function SlackBytes({ refValue }) {
  const { t } = useI18n(), { value, error } = useOp('disk.slack', { ref: refValue })
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  return <div className="mt-2 text-xs"><p>{t('Slack of {name}: {count} bytes', { name: value.path, count: value.length })}{value.extents.length > 0 && <> · {value.extents.map(item => <Offset key={item.offset} of={refValue.slice(0, refValue.lastIndexOf(':/'))} value={item.offset} image={item.imageOffset} />)}</>}</p>
    <p className="wb-note">{value.inside ? t('The content is stored inside the metadata record. This is the unused end of the record.') : t('The first {count} bytes fill the last sector. Systems write zeros there. The sectors behind it keep what was there before.', { count: value.padding })}</p>
    <Bytes rows={value.rows} />{value.more > 0 && <p className="wb-note">{t('{count} more bytes are not shown.', { count: value.more })}</p>}</div>
}

function Slack({ layout, place, change }) {
  const { t } = useI18n(), { files, bytes, used } = layout.slack, { value, error } = useOp('disk.slack', { ref: layout.ref }, place.slack)
  return <Section id="fx-slack" title={t('Slack space')} note={t('A file rarely fills its last cluster. {files} entries leave {size} behind their end, and {used} of them have other bytes than zeros there.', { files, size: formatBytes(bytes), used })}>
    {used > 0 && <button type="button" className="wb-button mt-2" aria-expanded={place.slack} onClick={() => change({ slack: !place.slack, bytes: null })}>{place.slack ? t('Hide the list') : t('List files with data in their slack')}</button>}
    <Problem>{error}</Problem>{place.slack && !value && !error && <Loading />}
    {value && <><Pager offset={place.slackOffset} limit={PAGE} total={value.files.length} onChange={slackOffset => change({ slackOffset })} /><Table head={[t('File'), t('Slack'), t('Not zero'), t('Readable text')]}>{value.files.slice(place.slackOffset, place.slackOffset + PAGE).map(item => <tr key={item.ref} className={item.ref === place.bytes ? 'fx-hit' : ''}><td><RefLink value={item.ref}>{item.path}</RefLink></td><td className="whitespace-nowrap">{item.length} B</td><td className="whitespace-nowrap">{item.used} B</td><td className="fx-wrap">{item.preview ? <span className="wb-mono">{item.preview}</span> : <span className="wb-note">{t('no text, only binary data')}</span>} <button type="button" className="fx-ref" aria-label={`${t('Show the bytes')}: ${item.path}`} onClick={() => change({ bytes: item.ref === place.bytes ? null : item.ref })}>{t('Show the bytes')}</button></td></tr>)}</Table>{value.more > 0 && <p className="wb-note">{t('{count} more are not listed', { count: value.more })}</p>}</>}
    {place.slack && place.bytes && <SlackBytes key={place.bytes} refValue={place.bytes} />}
  </Section>
}

// -- one entry -----------------------------------------------------------------------------------
/** Times keep every digit that is stored: a fraction of zeros can matter. A FAT access date has no time of day. */
const when = stamp => !stamp ? '' : /no time of day/.test(stamp.source) ? stamp.iso.slice(0, 10) : stamp.iso.replace('T', ' ')
const TIMES = [['created', 'Created'], ['modified', 'Modified'], ['changed', 'Metadata changed'], ['accessed', 'Accessed'], ['deleted', 'Deleted']]
const kindsIn = rows => TIMES.filter(([key]) => rows.some(row => row[key]))
/** The time sets of one entry side by side, so that a difference shows within one line. */
function TimeSets({ sets }) {
  const { t } = useI18n(), shown = kindsIn(sets)
  return <><Table head={['', ...sets.map((set, index) => <span key={index} className="wb-mono">{set.source}{set.name && <span className="block">{set.name}</span>}</span>)]}>{shown.map(([key, label]) => <tr key={key}><td className="whitespace-nowrap">{t(label)}</td>{sets.map((set, index) => <td key={index} className="wb-mono whitespace-nowrap">{when(set[key])}</td>)}</tr>)}</Table>
    {shown.some(([key]) => sets.some(set => set[key]?.zone === 'local')) && <p className="wb-note mt-1">{t('These are local times of the device that wrote them. The volume does not store the zone.')}</p>}</>
}
/** Older copies of an entry, one per line, with their times. */
function Copies({ rows, first }) {
  const { t } = useI18n(), shown = kindsIn(rows)
  return <Table head={[...first.map(([name]) => name), ...shown.map(([, label]) => t(label))]}>{rows.map((row, index) => <tr key={index}>{first.map(([name, render]) => <td key={name} className="whitespace-nowrap">{render(row)}</td>)}{shown.map(([key]) => <td key={key} className="wb-mono whitespace-nowrap">{when(row[key])}</td>)}</tr>)}</Table>
}

function Runs({ item, volume }) {
  const { t } = useI18n(), [all, setAll] = useState(false)
  if (item.resident) return t('inside the metadata record')
  return <>{item.runs.slice(0, all ? item.runs.length : RUNS).map((run, index) => <span key={index} className="block whitespace-nowrap">{run.cluster === null ? t('{count} not stored, read as zeros', { count: run.count }) : <><span className="wb-mono">{run.count > 1 ? `${run.cluster} – ${run.cluster + run.count - 1}` : run.cluster}</span> · <Offset of={volume} value={run.offset} image={run.imageOffset} /></>}</span>)}
    {!all && item.runs.length > RUNS && <button type="button" className="fx-ref" onClick={() => setAll(true)}>{t('Show {count} more', { count: item.runs.length - RUNS })}</button>}{item.moreRuns > 0 && <span className="wb-note block">{t('{count} more are not listed', { count: item.moreRuns })}</span>}</>
}

function EntryDetails({ value, place, change }) {
  const { t } = useI18n(), ntfs = value.type === 'ntfs', of = value.volume, slackShown = place.bytes === value.ref && !place.slack
  return <div className="mt-3 space-y-4">
    <div><p className="flex flex-wrap items-center gap-2 text-xs"><RefLink value={value.ref}>{value.path}</RefLink><span className="wb-mono">{value.id}</span>{value.deleted && <span className="wb-chip is-warning">{t('deleted')}</span>}{value.deleted && value.recovery && <span className={`wb-chip ${value.recovery === 'complete' ? 'is-accent' : 'is-warning'}`}>{t(RECOVERY[value.recovery])}</span>}</p>{value.recoveryNote && <p className="wb-note mt-1">{value.recoveryNote}</p>}{value.foundIn && <p className="wb-note mt-1">{t('Found in: {place}', { place: value.foundIn })}</p>}</div>
    <dl className="fx-facts">{value.facts.map(({ name, value: content }) => <div key={name} className="contents"><dt>{name}</dt><dd className="wb-mono">{String(content)}</dd></div>)}</dl>
    {value.times.length > 0 && <div><h4 className="text-xs font-bold">{t('Times')}</h4>{ntfs && <p className="wb-note mt-1">{t('NTFS stores two sets. Programs can set the first one; Windows itself writes the second when a file is created, renamed or moved.')}</p>}<TimeSets sets={value.times} /></div>}
    {value.attributes.length > 0 && <div><h4 className="text-xs font-bold">{t('Where the content is')}</h4><Table head={[t('Attribute'), t('Size'), t('Reserved'), t('Initialized'), value.type === 'ext4' ? t('Blocks and offset') : t('Clusters and offset')]}>{value.attributes.map((item, index) => <tr key={index}><td className="wb-mono">{item.type}{item.name && `:${item.name}`}{ntfs && <span className="wb-note"> {item.id}</span>}{item.flags && <span className="wb-note block">{item.flags}</span>}</td><td className="whitespace-nowrap">{item.size} B</td><td className="whitespace-nowrap">{item.allocated} B</td><td className="whitespace-nowrap">{item.initialized} B</td><td><Runs item={item} volume={of} /></td></tr>)}</Table></div>}
    {value.versions.length > 0 && <div><h4 className="text-xs font-bold">{t('Older copies of this inode in the journal')}</h4><Copies rows={value.versions} first={[[t('Stored in'), row => row.source], [t('Written'), row => <span className="wb-mono">{when(row.committed)}</span>], [t('Size'), row => `${row.size} B`], [t('Links'), row => row.links], [t('Offset'), row => <Offset of={of} value={row.offset} image={row.imageOffset} />]]} /></div>}
    {value.remnants.length > 0 && <div><h4 className="text-xs font-bold">{t('Older entries in the unused part of this directory index')}</h4><Copies rows={value.remnants} first={[[t('Name'), row => row.name], [t('File reference'), row => <span className="wb-mono">{row.file}</span>], [t('Size'), row => `${row.size} B`], [t('Offset'), row => <Offset of={of} value={row.offset} image={row.imageOffset} />]]} /></div>}
    <div className="flex flex-wrap items-center gap-2">
      {value.slack.size > 0 && <button type="button" className="wb-button" aria-expanded={slackShown} onClick={() => change({ bytes: slackShown ? null : value.ref, slack: false })}>{value.slack.used ? t('Slack: {count} bytes, with data', { count: value.slack.size }) : t('Slack: {count} bytes, zeros only', { count: value.slack.size })}</button>}
      {value.record.map(item => <span key={item.offset} className="text-xs">{t('Metadata record: {count} bytes at', { count: item.length })} <Offset of={of} value={item.offset} image={item.imageOffset} /></span>)}
    </div>
    {slackShown && <SlackBytes refValue={value.ref} />}
    {value.recordRows.length > 0 && <details className="wb-step"><summary><span className="wb-step-title">{t('Bytes of the metadata record')}</span></summary><div className="wb-step-body"><Bytes rows={value.recordRows} /></div></details>}
  </div>
}

function EntryPanel({ layout, place, change }) {
  const { t } = useI18n(), volumes = layout.level === 'disk' ? layout.segments.filter(item => item.kind === 'partition' && item.ref) : [{ ref: layout.ref }], volume = volumes.find(item => item.ref === place.volume)?.ref ?? volumes[0]?.ref ?? null
  const { value: listing } = useOp('fs.list', { ref: volume }, Boolean(volume)), entries = useMemo(() => (listing?.entries ?? []).filter(entry => entry.id !== undefined && !entry.implied), [listing])
  const { value, error } = useOp('disk.istat', place.entry ?? {}, Boolean(place.entry)), wanted = place.text.trim(), example = { ntfs: '64-1', fat: '4' }[listing?.type] ?? '12'
  function show(event) { event.preventDefault(); const same = entries.filter(entry => entry.path === wanted), found = same.find(entry => !entry.deleted) ?? same[0]; change({ bytes: null, entry: found ? { ref: found.ref } : wanted.startsWith('/') ? { ref: `${volume}:${wanted}` } : { ref: volume, id: wanted } }) }
  return <Section id="fx-istat" title={t('One entry in detail')} note={t('Everything the file system stores about one file or directory. The address is the MFT entry on NTFS, the inode on ext and the directory slot on FAT.')}>
    {volume === null ? <Empty>{t('This disk has no partition.')}</Empty> : <form className="mt-2 flex flex-wrap items-end gap-3" onSubmit={show}>
      {layout.level === 'disk' && <label className="wb-field">{t('Partition')}<select className="wb-select" value={volume} onChange={event => change({ volume: event.target.value, text: '', entry: null, bytes: null })}>{volumes.map(item => <option key={item.ref} value={item.ref}>{`${item.ref.split(':').pop()} · ${item.detail}`}</option>)}</select></label>}
      <label className="wb-field w-64 max-w-full">{t('Metadata address or path')}<input className="wb-mono" list="fx-entries" value={place.text} placeholder={example} onChange={event => change({ text: event.target.value })} /></label>
      <datalist id="fx-entries">{entries.slice(0, SUGGESTED).map(entry => <option key={entry.ref} value={entry.id}>{entry.path}</option>)}</datalist>
      <button type="submit" className="wb-button is-primary" disabled={!wanted}>{t('Show details')}</button>
    </form>}
    <Problem>{error}</Problem>{place.entry && !value && !error && <Loading />}
    {value && <EntryDetails key={value.ref + value.id} value={value} place={place} change={change} />}
  </Section>
}

/** Tab "Disk layout" of a disk or volume image, also when it is stored in an E01, VMDK or VHDX file. */
export default function DiskView({ target, stat, onOffset }) {
  const { t } = useI18n(), [place, change] = usePlace(target), { value: layout, error } = useOp('disk.layout', { ref: target }), wrapped = stat.views.includes('image')
  const positions = useMemo(() => positionsOf(layout, target, wrapped, onOffset), [layout, target, wrapped, onOffset])
  // Without a file system, as on a wiped disk or in a snapshot delta, a search by content is what remains.
  if (error) return <Positions.Provider value={positions}><div className="space-y-6"><Problem>{error}</Problem><Carving areas={[{ ref: target, label: '' }]} place={place} change={change} /></div></Positions.Provider>
  if (!layout) return <Loading />
  return <Positions.Provider value={positions}><div className="space-y-6">
    <p className="text-xs">{layout.label} · {formatBytes(layout.size)} · {t(layout.level === 'disk' ? 'Sectors of {size} bytes' : layout.type === 'ext4' ? 'Blocks of {size} bytes' : 'Clusters of {size} bytes', { size: layout.unit })}</p>
    {layout.decoded && <p className="wb-note !mt-2">{t('Offsets on this page count on the decoded disk, not in the image file. To see the bytes there, open')} <RefLink value={layout.decoded} />.</p>}
    <Areas layout={layout} place={place} change={change} />
    <Carving areas={layout.areas} level={layout.level} place={place} change={change} />
    {layout.slack && <Slack layout={layout} place={place} change={change} />}
    <EntryPanel layout={layout} place={place} change={change} />
  </div></Positions.Provider>
}
