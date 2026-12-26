/**
 * Keys and values of a registry hive. The tree loads subkeys when a key is opened. Keys, values and times are the rows of the
 * record table (formats/windows-regf.js), so a bookmark or a timeline entry made here is the same one as there.
 */
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, FileText, Folder, Star, StarOff } from 'lucide-react'
import { create } from 'zustand'
import { useI18n } from '../../../../i18n/index.jsx'
import { evidenceOf, sameRef } from '../../../../engine/forensics/refs.js'
import { toUtc } from '../../../../engine/forensics/time.js'
import { useLab } from '../store.js'
import { useOp } from '../useOp.js'
import { BookmarkButton, CopyValue, Empty, Loading, Pager, Problem, Stamp, Warnings, formatBytes, hexOffset } from '../parts.jsx'

const BRANCH = 200, PAGE = 100, MATCHES = 200, BYTES = 512, CLIP = 240, ROOT = 'key/'

// -- shared parts ------------------------------------------------------------------------------
/** Where the learner is in each hive. The workbench unmounts this view when another tab opens, so the place is kept here. */
const usePlaces = create(() => ({}))
const START = { focus: null, wanted: null, jump: 0, placed: 0, open: [ROOT], reach: {}, key: ROOT, value: null, hit: null, offset: 0, query: '' }
function usePlace(target) {
  const slot = `${useLab(state => state.manifest.id)} ${target}`, place = usePlaces(state => state[slot]) ?? START
  return [place, patch => usePlaces.setState(state => { const now = state[slot] ?? START; return { [slot]: { ...now, ...(typeof patch === 'function' ? patch(now) : patch) } } })]
}
/** Milliseconds under the clock setting of this evidence item, so that a time here equals the time in the record table. */
function useMoment(target) { const clock = useLab(state => state.work.clocks[evidenceOf(target)]); return stamp => toUtc(stamp, clock ?? {})?.ms ?? null }
/** A stored time in the display zone, or as it is stored while the zone of the source is unknown. */
const Moment = ({ stamp, ms }) => ms === null ? <span className="whitespace-nowrap"><span className="wb-mono">{stamp.iso.replace('T', ' ')}</span> <Stamp ms={null} /></span> : <Stamp ms={ms} />
const clip = text => text.length > CLIP ? `${text.slice(0, CLIP)}…` : text

/** Adds the stored time of a key or value to the case timeline or takes it out again. */
function EventButton({ item, stamp, ms }) {
  const { t } = useI18n()
  const timeline = useLab(state => state.work.timeline)
  const toggleEvent = useLab(state => state.toggleEvent)
  if (!stamp) return null
  if (ms === null) { const reason = t('This time has no zone. Set the clock of this source in the evidence register first.'); return <button type="button" className="wb-icon-button" disabled aria-label={reason} title={reason}><StarOff size={13} /></button> }
  const known = timeline.find(event => sameRef(event.ref, item.ref) && event.ms === ms), label = known ? t('Remove from case timeline') : t('Add to case timeline')
  return <button type="button" className="wb-icon-button" aria-pressed={Boolean(known)} aria-label={`${label}: ${item.kind}`} title={`${label}: ${item.kind}`} onClick={() => toggleEvent(known ?? { ref: item.ref, ms, text: item.summary, kind: item.kind, raw: stamp.raw })}>{known ? <Star size={13} className="fx-star" /> : <StarOff size={13} />}</button>
}

// -- the key tree ------------------------------------------------------------------------------
function KeyRow({ item, depth, tree }) {
  const { t } = useI18n()
  const row = useRef(null), { place, scroll } = tree
  const active = place.key === item.id, isOpen = place.open.includes(item.id)
  // The whole line is scrolled into view, not the name: it starts at the left edge, so the tree never moves sideways.
  useEffect(() => { if (active && scroll) row.current?.scrollIntoView?.({ block: 'nearest' }) }, [active, scroll])
  return <li>
    <div ref={row} className="flex items-center" style={{ paddingLeft: depth * 12 }}>
      {item.children > 0 ? <button type="button" className="wb-icon-button !h-6 !min-w-6 shrink-0 !px-0" aria-expanded={isOpen} aria-label={t('Subkeys of {name}', { name: item.name })} onClick={() => tree.toggle(item.id)}>{isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</button> : <span className="w-6 shrink-0" />}
      <button type="button" className="wb-tree-row !pl-1" aria-current={active ? 'true' : undefined} title={item.path || item.name} onClick={() => tree.choose(item.id)}>
        <Folder size={13} aria-hidden="true" className={`shrink-0${item.deleted ? ' is-warn' : ''}`} /><span className="max-w-md truncate">{item.name}{item.deleted && <span className="is-warn"> ({t('deleted')})</span>}</span>{' '}
        {item.values > 0 && <span className="wb-meta !ml-0"><span aria-hidden="true">{item.values}</span><span className="sr-only">{t('{count} values', { count: item.values })}</span></span>}
      </button>
    </div>
    {isOpen && item.children > 0 && <Branch id={item.id} depth={depth + 1} tree={tree} />}
  </li>
}
/** One part of the subkeys of a key. Parts load on their own, so the rows above stay in place when the learner asks for more. */
function BranchPart({ id, offset, depth, tree, onMore }) {
  const { t } = useI18n()
  const { value, error } = useOp('registry.keys', { ref: tree.target, record: id, offset, limit: BRANCH })
  if (error) return <li><Problem>{error}</Problem></li>
  if (!value) return <li><Loading /></li>
  const left = value.total - offset - value.keys.length
  return <>
    {value.keys.map(item => <KeyRow key={item.id} item={item} depth={depth} tree={tree} />)}
    {onMore && left > 0 && <li style={{ paddingLeft: depth * 12 + 28 }}><button type="button" className="fx-ref" onClick={onMore}>{t('Show more keys ({count} left)', { count: left })}</button></li>}
  </>
}
function Branch({ id, depth, tree }) {
  const [asked, setAsked] = useState(1)
  // A key that a reference or a search asks for can stand far down in a long list.
  const parts = Math.max(asked, Math.floor((tree.place.reach[id] ?? 0) / BRANCH) + 1)
  return <ul>{Array.from({ length: parts }, (_, index) => <BranchPart key={index} id={id} offset={index * BRANCH} depth={depth} tree={tree} onMore={index === parts - 1 ? () => setAsked(parts + 1) : null} />)}</ul>
}

// -- search ------------------------------------------------------------------------------------
function Search({ target, place, change, onGo }) {
  const { t } = useI18n()
  const [draft, setDraft] = useState(place.query)
  const { value, error } = useOp('registry.search', { ref: target, query: place.query, limit: MATCHES }, Boolean(place.query))
  return <div className="mb-3">
    <form role="search" className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); change({ query: draft.trim() }) }}>
      <label className="wb-field min-w-0 flex-1">{t('Search in names, data and meanings')}<input type="search" className="wb-mono" value={draft} placeholder=".exe" onChange={event => { setDraft(event.target.value); if (!event.target.value) change({ query: '' }) }} /></label>
      <button type="submit" className="wb-button">{t('Search')}</button>
    </form>
    <Problem>{error}</Problem>
    {place.query && !value && !error && <Loading />}
    {place.query && value && <>
      <p className="wb-note mt-2" role="status">{value.matches.length ? t('{count} matches', { count: `${value.matches.length}${value.more ? '+' : ''}` }) : t('No key and no value contains this text.')}</p>
      {value.matches.length > 0 && <ul className="mt-1 max-h-60 overflow-auto rounded-lg border border-[color:var(--wb-border)]">{value.matches.map(match => <li key={match.id}>
        <button type="button" className="wb-tree-row !items-start !pl-2.5" aria-current={match.id === (place.hit ?? place.key) ? 'true' : undefined} onClick={() => onGo(match.id)}>
          {match.type === 'key' ? <Folder size={13} aria-hidden="true" className="mt-1 shrink-0" /> : <FileText size={13} aria-hidden="true" className="mt-1 shrink-0" />}
          <span className="min-w-0"><span className="block break-all">{match.name}{match.deleted && <span className="is-warn"> ({t('deleted')})</span>}</span><span className="wb-note block break-all">{match.path}</span>{match.text && <span className="block text-xs [overflow-wrap:anywhere]">{match.text}</span>}</span>
        </button></li>)}</ul>}
    </>}
  </div>
}

// -- the selected key --------------------------------------------------------------------------
/** The bytes of a value as the hive stores them, and the way to the same bytes in the Hex tab. */
function ValueBytes({ target, item, onOffset }) {
  const { t } = useI18n()
  const [offset, setOffset] = useState(0)
  const { value, error } = useOp('registry.data', { ref: target, record: item.id, offset, length: BYTES })
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  if (!value.size) return <p className="wb-note mt-2">{t('This value has no data.')}</p>
  return <div className="mt-2">
    <Pager offset={offset} limit={BYTES} total={value.size} onChange={setOffset} />
    <pre className="wb-pre" tabIndex={0} aria-label={t('Hexadecimal view')}>{value.rows.map(row => `${row.offset.toString(16).padStart(4, '0')}  ${row.hex.join(' ').padEnd(47)}  ${row.ascii}`).join('\n')}</pre>
    {value.at !== null && <button type="button" className="wb-button mt-2" onClick={() => onOffset(value.at)}>{t('Show in the Hex tab')} ({hexOffset(value.at)})</button>}
    {value.parts > 1 && <p className="wb-note mt-1">{t('The hive stores this data in {count} separate parts. The Hex tab opens at the first one.', { count: value.parts })}</p>}
  </div>
}

function ValueRow({ target, item, place, change, moment, scroll, onOffset }) {
  const { t } = useI18n()
  const row = useRef(null), isOpen = place.value === item.id, isHit = place.hit === item.id, ms = item.stamp && moment(item.stamp)
  useEffect(() => { if (isHit && scroll) row.current?.scrollIntoView?.({ block: 'center' }) }, [isHit, scroll])
  return <>
    <tr ref={row} className={isHit ? 'fx-hit' : ''}>
      <td className="whitespace-nowrap"><button type="button" className="wb-icon-button" aria-expanded={isOpen} aria-label={t('Details of {ref}', { ref: item.name })} onClick={() => change({ value: isOpen ? null : item.id })}>{isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button><BookmarkButton compact refValue={item.ref} label={item.summary} /><EventButton item={item} stamp={item.stamp} ms={ms} /></td>
      <td className="fx-wrap [overflow-wrap:anywhere]">{item.name}{item.deleted && <> <span className="wb-chip is-warning">{t('deleted')}</span></>}</td>
      <td className="whitespace-nowrap">{item.type}</td>
      <td className="fx-wrap wb-mono [overflow-wrap:anywhere]">{clip(item.text)}</td>
      <td className="fx-wrap">{item.decoded}{item.stamp && <span className="block text-[color:var(--wb-accent)]"><Moment stamp={item.stamp} ms={ms} /></span>}{item.note && <span className="is-warn block">{item.note}</span>}</td>
    </tr>
    {isOpen && <tr><td colSpan={5}><div className="sticky left-2 max-w-[calc(100cqw-1rem)]">
      <dl className="fx-facts">
        {item.text.length > CLIP && <><dt>{t('Data')}</dt><dd className="wb-mono max-h-60 overflow-auto whitespace-pre-wrap">{item.text}</dd></>}
        <dt>{t('Size')}</dt><dd>{formatBytes(item.size)}</dd>
        {item.stamp && <><dt>{t('Stored value')}</dt><dd className="wb-mono">{item.stamp.raw} ({item.stamp.source}{item.stamp.zone === 'local' ? `, ${t('local time, zone not stored')}` : ''})</dd></>}
        <dt>{t('Reference')}</dt><dd className="wb-mono">{item.ref} <CopyValue value={item.ref} label={t('Reference')} /></dd>
      </dl>
      <ValueBytes target={target} item={item} onOffset={onOffset} />
    </div></td></tr>}
  </>
}

function KeyPanel({ target, place, change, moment, scroll, onOffset }) {
  const { t } = useI18n()
  const { value, error } = useOp('registry.values', { ref: target, record: place.key, offset: place.offset, limit: PAGE })
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  // Items whose key is gone hang under a heading that is not a key: it has no time, no reference and no place in the file.
  const { key } = value, real = key.at !== null, ms = moment(key.written)
  return <section aria-labelledby="fx-registry-key">
    <div className="flex items-start gap-1">
      <h3 id="fx-registry-key" className="wb-mono min-w-0 flex-1 break-all pt-1 text-xs font-bold">{real ? key.path || key.name : t('Items without a known key')} {key.deleted && real && <span className="wb-chip is-warning">{t('deleted')}</span>}</h3>
      {real && <>{key.path && <CopyValue value={key.path} label={t('Path')} />}<BookmarkButton compact refValue={key.ref} label={key.summary} /><EventButton item={key} stamp={key.written} ms={ms} /></>}
    </div>
    {real && <dl className="fx-facts mt-1">
      {key.decoded && <><dt>{t('Meaning')}</dt><dd>{key.decoded}</dd></>}
      <dt>{t('Last written')}</dt><dd>{key.written ? <><Stamp ms={ms} /> <span className="wb-note">({key.written.raw}, {key.written.source})</span></> : t('no time stored')}</dd>
      <dt>{t('Reference')}</dt><dd className="wb-mono">{key.ref} <CopyValue value={key.ref} label={t('Reference')} /></dd>
      <dt>{t('Offset')}</dt><dd><button type="button" className="fx-ref" title={t('Show in the Hex tab')} onClick={() => onOffset(key.at)}>{hexOffset(key.at)}</button></dd>
    </dl>}
    <p className="wb-note mt-2">{!real ? t('These items were found in space that the hive no longer uses. The key they belonged to was overwritten.')
      : key.deleted ? t('This key was found in space that the hive no longer uses, so its content can be incomplete. The time is the last change that was stored in the key. A hive does not store when a key was deleted.')
        : t('A hive stores one time per key. It changes when a value is written or deleted, and when a subkey is added or removed. It does not say which of these happened last.')}</p>
    {value.total > 0 ? <>
      <Pager offset={place.offset} limit={PAGE} total={value.total} onChange={offset => change({ offset, value: null, hit: null })} />
      <div className="mt-2 overflow-x-auto [container-type:inline-size]"><table className="wb-table"><thead><tr><th><span className="sr-only">{t('Actions')}</span></th><th>{t('Name')}</th><th>{t('Type')}</th><th>{t('Data')}</th><th>{t('Meaning')}</th></tr></thead>
        <tbody>{value.values.map(item => <ValueRow key={item.id} target={target} item={item} place={place} change={change} moment={moment} scroll={scroll} onOffset={onOffset} />)}</tbody></table></div>
    </> : <Empty>{t('This key has no values.')}</Empty>}
  </section>
}

/** Facts from the file header. The usual file name is a guess from the keys below the root. */
function About({ hive, moment }) {
  const { t } = useI18n()
  return <details className="wb-step mt-3"><summary><span className="wb-step-title">{t('About this hive')}</span></summary><div className="wb-step-body"><dl className="fx-facts">
    <dt>{t('Usual file name')}</dt><dd>{hive.hive}</dd><dt>{t('Path in the header')}</dt><dd className="wb-mono">{hive.storedName || '—'}</dd><dt>{t('Format version')}</dt><dd>{hive.format}</dd><dt>{t('Last written')}</dt><dd>{hive.written ? <Stamp ms={moment(hive.written)} /> : t('no time stored')}</dd></dl></div></details>
}

export default function RegistryView({ target, focus = null, onOffset }) {
  const { t } = useI18n()
  const [place, change] = usePlace(target), moment = useMoment(target)
  // The chosen key scrolls into view after a jump or a return to this tab, but not when the learner clicks in the tree.
  const [scroll, setScroll] = useState(true)
  const waiting = place.wanted !== null && place.placed !== place.jump
  const top = useOp('registry.keys', { ref: target, limit: 0 })
  const located = useOp('registry.locate', { ref: target, record: place.wanted }, waiting)
  const goTo = record => { setScroll(true); change(last => ({ wanted: record, jump: last.jump + 1 })) }
  useEffect(() => {
    // A new reference moves the view. The same one does not bring the learner back who has moved on since.
    if (focus !== place.focus) change(last => focus ? { focus, wanted: focus, jump: last.jump + 1 } : { focus })
  })
  useEffect(() => {
    const found = located.value
    if (!waiting || !found) return
    const ids = found.trail.map(step => step.id)
    change(last => ({
      placed: last.jump, key: found.key, value: found.value, hit: found.value, offset: Math.floor(Math.max(0, found.index) / PAGE) * PAGE, open: [...new Set([...last.open, ...ids])],
      reach: found.trail.reduce((reach, step, index) => index ? { ...reach, [ids[index - 1]]: Math.max(reach[ids[index - 1]] ?? 0, step.index) } : reach, last.reach),
    }))
  })
  if (top.error) return <Problem>{top.error}</Problem>
  if (!top.value) return <Loading />
  // Root keys carry a generated name that says little, so the tree starts with the usual file name of the hive.
  const root = { ...top.value.key, name: top.value.hive === 'unknown' ? top.value.key.name : top.value.hive }
  const tree = {
    target, place, scroll,
    toggle: id => { setScroll(false); change(last => ({ open: last.open.includes(id) ? last.open.filter(other => other !== id) : [...last.open, id] })) },
    choose: id => { setScroll(false); change(last => ({ placed: last.jump, key: id, value: null, hit: null, offset: 0, open: last.open.includes(id) ? last.open : [...last.open, id] })) },
  }
  return <div>
    <Warnings items={top.value.warnings} />
    <Search target={target} place={place} change={change} onGo={goTo} />
    {waiting && <Problem>{located.error}</Problem>}
    <div className="flex flex-wrap items-start gap-3">
      <nav aria-label={t('Registry keys')} className="max-h-64 min-w-0 flex-[1_1_16rem] overflow-auto lg:max-h-[34rem]"><ul className="min-w-max"><KeyRow item={root} depth={0} tree={tree} /></ul></nav>
      <div className="min-w-0 flex-[999_1_22rem]">{waiting && !located.error ? <Loading /> : <KeyPanel key={place.key} target={target} place={place} change={change} moment={moment} scroll={scroll} onOffset={onOffset} />}</div>
    </div>
    <About hive={top.value} moment={moment} />
  </div>
}
