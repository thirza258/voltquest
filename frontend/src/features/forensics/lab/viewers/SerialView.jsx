import { useState } from 'react'
import { useI18n } from '../../../../i18n/index.jsx'
import { parseRef } from '../../../../engine/forensics/refs.js'
import { useOp } from '../useOp.js'
import { Empty, Loading, Pager, Problem, RefLink, Warnings } from '../parts.jsx'

const PAGE = 200
/** Milliseconds as the device counts them, readable: 3 725 040 ms is 1:02:05.040. */
export function uptime(ms) {
  if (ms === null || ms === undefined) return ''
  const pad = (value, width = 2) => String(value).padStart(width, '0'), rest = Math.floor(ms / 1000)
  return `${Math.floor(rest / 3600)}:${pad(Math.floor(rest / 60) % 60)}:${pad(rest % 60)}.${pad(Math.floor(ms % 1000), 3)}`
}
const lineOf = ref => parseRef(ref)?.record ?? ref

function Runs({ boots }) {
  const { t } = useI18n()
  const begin = boot => boot.startUtc ?? (boot.startNotBefore ? t('not before {time}', { time: boot.startNotBefore }) : boot.startNotAfter ? t('not after {time}', { time: boot.startNotAfter }) : '')
  return <div className="mt-2 overflow-x-auto"><table className="wb-table"><thead><tr><th>{t('Run')}</th><th>{t('First line')}</th><th>{t('Reason of the reset')}</th><th>{t('Said before the reset')}</th><th>{t('Version')}</th><th>{t('Last uptime')}</th><th>{t('Start (UTC)')}</th></tr></thead>
    <tbody>{boots.map(boot => <tr key={boot.index}><td className="wb-mono">{boot.index + 1}</td><td><RefLink value={boot.ref}>{lineOf(boot.ref)}</RefLink></td>
      <td className="fx-wrap">{boot.reset ? <><span className="wb-mono">{boot.reset.name}</span>{boot.reset.meaning && <span className="wb-note block">{t(boot.reset.meaning)}</span>}</> : t('not in the log')}</td>
      <td className="fx-wrap">{boot.before && <><RefLink value={boot.before.ref}>{lineOf(boot.before.ref)}</RefLink> <span className="wb-mono break-all">{boot.before.text}</span></>}</td>
      <td className="wb-mono">{boot.firmware.version ?? ''}</td><td className="wb-mono whitespace-nowrap">{uptime(boot.lastMs)}</td><td className="wb-mono">{begin(boot)}</td></tr>)}</tbody></table></div>
}

/** One line with a known true time turns the counter of its run into UTC times. */
function Anchor({ clocks, anchor, onChange }) {
  const { t } = useI18n()
  const [line, setLine] = useState(anchor ? String(anchor.line) : ''), [utc, setUtc] = useState(anchor?.utc ?? '')
  function apply(event) { event.preventDefault(); onChange({ line: Number(line), utc: utc.trim() }) }
  return <form className="mt-2 flex flex-wrap items-end gap-3" onSubmit={apply}>
    {clocks.length > 0 && <label className="wb-field min-w-0">{t('Lines that contain a date')}<select className="wb-select max-w-full" value="" onChange={event => { const item = clocks[Number(event.target.value)]; setLine(String(item.line)); if (item.zone === 'utc') setUtc(item.iso) }}><option value="" disabled>{t('Choose a line')}</option>{clocks.map((item, index) => <option key={item.ref} value={index}>{`L${item.line} · ${item.iso}`}</option>)}</select></label>}
    <label className="wb-field">{t('Line')}<input className="wb-input wb-mono w-20" inputMode="numeric" value={line} onChange={event => setLine(event.target.value)} /></label>
    <label className="wb-field">{t('True time of this line')}<input className="wb-input wb-mono w-64 max-w-full" placeholder="2026-03-02T02:10:04Z" value={utc} onChange={event => setUtc(event.target.value)} /></label>
    <button type="submit" className="wb-button is-primary" disabled={!line || !utc.trim()}>{t('Calculate times')}</button>
    {anchor && <button type="button" className="wb-button" onClick={() => onChange(null)}>{t('Remove the anchor')}</button>}
  </form>
}

/** A serial console log by starts of the device: why each one happened, and UTC times once one line has a known time. */
export default function SerialView({ target }) {
  const { t } = useI18n()
  const [anchor, setAnchor] = useState(null), [draft, setDraft] = useState(''), [query, setQuery] = useState(''), [offset, setOffset] = useState(0)
  const { value, error } = useOp('firmware.uart', { ref: target, anchor, query, offset, limit: PAGE })
  const plain = useOp('firmware.uart', { ref: target, limit: 1 })
  const known = value ?? plain.value
  if (!known) return plain.error ? <Problem>{plain.error}</Problem> : <Loading />
  return <div className="space-y-6">
    <Warnings items={known.warnings} />
    <section aria-labelledby="fx-runs"><h3 id="fx-runs" className="text-xs font-bold">{t('Starts of the device')}</h3>
      <p className="wb-note mt-1">{t('The device counts milliseconds from its last start and never prints a date. The reason of a reset is what the hardware recorded, not proof of its cause.')}</p><Runs boots={known.boots} /></section>
    <section aria-labelledby="fx-anchor"><h3 id="fx-anchor" className="text-xs font-bold">{t('Anchor')}</h3>
      <p className="wb-note mt-1">{t('Name one line whose true time you know from another source. The times of the same run follow from the counter; for other runs the log only gives limits.')}</p>
      <Anchor clocks={known.clocks} anchor={anchor} onChange={next => { setAnchor(next); setOffset(0) }} />
      {anchor && error && <Problem>{error}</Problem>}
      {value?.anchor && <p role="status" className="mt-2 text-xs">{t('Run {run} is anchored at line {line}. The true times can be up to {seconds} s later than the calculated ones; the drift of the counter comes on top.', { run: value.anchor.boot + 1, line: value.anchor.line, seconds: value.anchor.precisionMs / 1000 })}</p>}</section>
    <section aria-labelledby="fx-lines"><h3 id="fx-lines" className="text-xs font-bold">{t('Lines')}</h3>
      <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); setQuery(draft); setOffset(0) }}><label className="wb-field min-w-0 flex-1">{t('Filter')}<input className="wb-input wb-mono" value={draft} placeholder="level=E tag=wifi" onChange={event => setDraft(event.target.value)} /></label><button type="submit" className="wb-button">{t('Apply filter')}</button></form>
      {!anchor && error && <Problem>{error}</Problem>}
      {value && <><p className="wb-note mt-2" role="status">{t('{matched} of {total} lines match.', { matched: value.matched, total: value.total })}</p>
        {value.entries.length ? <div className="mt-2 overflow-x-auto"><table className="wb-table"><thead><tr><th>{t('Line')}</th><th>{t('Run')}</th><th>{t('Uptime')}</th>{value.anchor && <th>{t('Time (UTC)')}</th>}<th>{t('Level')}</th><th>{t('Tag')}</th><th>{t('Text')}</th></tr></thead>
          <tbody>{value.entries.map(entry => <tr key={entry.line}><td><RefLink value={entry.ref}>{`L${entry.line}`}</RefLink></td><td className="wb-mono">{entry.boot + 1}</td><td className="wb-mono whitespace-nowrap">{uptime(entry.ms)}</td>{value.anchor && <td className="wb-mono whitespace-nowrap">{entry.utc ?? ''}</td>}<td className={entry.level === 'E' ? 'is-danger' : entry.level === 'W' ? 'is-warn' : ''}>{entry.level}</td><td className="wb-mono">{entry.tag}</td><td className="wb-mono fx-wrap">{entry.message}</td></tr>)}</tbody></table></div> : <Empty>{t('No line matches.')}</Empty>}
        <Pager offset={offset} limit={PAGE} total={value.matched} onChange={setOffset} /></>}</section>
  </div>
}
