import { useEffect, useState } from 'react'
import { useI18n } from '../../../../i18n/index.jsx'
import { interpretNumber } from '../../../../engine/forensics/time.js'
import { useLab } from '../store.js'
import { useOp } from '../useOp.js'
import { Loading, Problem, hexOffset } from '../parts.jsx'

const PAGE = 512
const parseOffset = value => { const text = value.trim(); const number = /^0x[0-9a-f]+$/i.test(text) ? parseInt(text, 16) : /^\d+$/.test(text) ? Number(text) : null; return Number.isSafeInteger(number) ? number : null }

/** Values at the selected byte in both byte orders, with timestamp readings. */
function Inspector({ bytes, offset }) {
  const { t } = useI18n()
  const read = (size, little) => { if (bytes.length < size) return null; let value = 0n; for (let i = 0; i < size; i++) value = value * 256n + BigInt(bytes[little ? size - 1 - i : i]); return value }
  const rows = [[1, 'u8'], [2, 'u16'], [4, 'u32'], [8, 'u64']].map(([size, name]) => [name, read(size, true), read(size, false)])
  const times = [['u32 LE', read(4, true)], ['u32 BE', read(4, false)], ['u64 LE', read(8, true)], ['u64 BE', read(8, false)]].flatMap(([name, value]) => value === null ? [] : interpretNumber(value.toString()).map(item => ({ name, ...item })))
  return <section className="wb-card mt-3" aria-label={t('Data inspector')}>
    <h3>{t('Data inspector')} · <span className="wb-mono">{hexOffset(offset)}</span> ({offset})</h3>
    <table className="wb-table mt-2"><thead><tr><th>{t('Type')}</th><th>{t('Little-endian')}</th><th>{t('Big-endian')}</th></tr></thead><tbody>{rows.map(([name, little, big]) => <tr key={name}><td>{name}</td><td className="wb-mono">{little?.toString() ?? ''}</td><td className="wb-mono">{big?.toString() ?? ''}</td></tr>)}</tbody></table>
    {times.length > 0 && <><p className="wb-note mt-2">{t('Plausible times at this position. Only the file format says whether a time is stored here.')}</p><ul className="wb-note list-disc pl-5">{times.map(item => <li key={`${item.name}${item.label}`}>{item.name}, {item.label}: <span className="wb-mono">{item.iso}</span></li>)}</ul></>}
  </section>
}

export default function HexView({ target, start = 0 }) {
  const { t } = useI18n()
  const [offset, setOffset] = useState(start - (start % 16))
  const [selected, setSelected] = useState(start)
  const [jump, setJump] = useState('')
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState('text')
  const [hits, setHits] = useState(null)
  const [edit, setEdit] = useState('')
  const [message, setMessage] = useState('')
  const call = useLab(state => state.call)
  const editCopy = useLab(state => state.editCopy)
  const { value, error } = useOp('fs.read', { ref: target, offset, length: PAGE })
  useEffect(() => { setOffset(start - (start % 16)); setSelected(start) }, [start])
  const go = to => { setOffset(Math.max(0, to - (to % 16))); setSelected(to) }
  const flat = value ? value.rows.flatMap(row => row.hex.map((pair, index) => [row.offset + index, parseInt(pair, 16)])) : []
  const at = flat.findIndex(([position]) => position === selected)
  async function find(event) { event.preventDefault(); setMessage(''); try { const result = await call('fs.find', { ref: target, query, mode }); setHits(result); if (result.offsets.length) go(result.offsets[0]) } catch (problem) { setMessage(problem.message) } }
  async function change(event) {
    event.preventDefault()
    if (!/^(?:[0-9a-f]{2}\s?)+$/i.test(edit.trim())) { setMessage(t('Write bytes as pairs of hexadecimal digits.')); return }
    try { const result = await editCopy(target, selected, edit.trim().match(/[0-9a-f]{2}/gi).map(pair => parseInt(pair, 16))); setMessage(result.match ? t('The working copy still matches the original.') : t('The working copy no longer matches the original. Its SHA-256 is now {hash}.', { hash: result.sha256 })) } catch (problem) { setMessage(problem.message) }
  }
  return <div>
    <div className="flex flex-wrap items-end gap-2">
      <form className="flex items-end gap-2" onSubmit={event => { event.preventDefault(); const to = parseOffset(jump); if (to === null || (value && to >= value.size)) setMessage(t('Enter an offset inside the file, such as 512 or 0x200.')); else { setMessage(''); go(to) } }}><label className="wb-field">{t('Go to offset')}<input className="wb-mono w-28" value={jump} placeholder="0x200" onChange={event => setJump(event.target.value)} /></label><button type="submit" className="wb-button">{t('Go')}</button></form>
      <form className="flex flex-wrap items-end gap-2" onSubmit={find}><label className="wb-field">{t('Find')}<input className="wb-mono w-40" value={query} onChange={event => setQuery(event.target.value)} placeholder={mode === 'hex' ? '50 4B 03 04' : 'PK'} /></label><label className="wb-field">{t('As')}<select value={mode} onChange={event => setMode(event.target.value)}><option value="text">{t('Text')}</option><option value="hex">{t('Hexadecimal')}</option></select></label><button type="submit" className="wb-button" disabled={!query}>{t('Find')}</button></form>
      <button type="button" className="wb-button" disabled={offset === 0} onClick={() => go(Math.max(0, offset - PAGE))}>{t('Previous')}</button>
      <button type="button" className="wb-button" disabled={!value || offset + PAGE >= value.size} onClick={() => go(offset + PAGE)}>{t('Next')}</button>
    </div>
    {hits && <p className="wb-note mt-2" role="status">{hits.offsets.length ? t('{count} matches', { count: `${hits.offsets.length}${hits.more ? '+' : ''}` }) : t('Not found')} {hits.offsets.slice(0, 24).map(position => <button key={position} type="button" className="fx-ref mr-2" onClick={() => go(position)}>{hexOffset(position)}</button>)}</p>}
    <Problem>{error}</Problem>
    {!value && !error ? <Loading /> : value && <>
      <div className="fx-hex mt-3" tabIndex={0} aria-label={t('Hexadecimal view')}><table><thead><tr><th>{t('Offset')}</th>{Array.from({ length: 16 }, (_, index) => <th key={index}>{index.toString(16).toUpperCase()}</th>)}<th>ASCII</th></tr></thead><tbody>{value.rows.map(row => <tr key={row.offset}><th scope="row">{row.offset.toString(16).padStart(8, '0')}</th>{Array.from({ length: 16 }, (_, index) => { const position = row.offset + index, pair = row.hex[index]; return <td key={index}>{pair ? <button type="button" className={position === selected ? 'is-selected' : pair === '00' ? 'is-zero' : ''} aria-label={`${hexOffset(position)}: ${pair}`} tabIndex={position === selected ? 0 : -1} onClick={() => setSelected(position)}>{pair}</button> : null}</td> })}<td className="fx-ascii">{row.ascii}</td></tr>)}</tbody></table></div>
      <p className="wb-note mt-1">{t('Offsets {from} to {to} of {size} bytes. Offsets are positions in this file, starting at 0.', { from: hexOffset(offset), to: hexOffset(Math.min(value.size, offset + PAGE) - 1), size: value.size.toLocaleString('en') })}</p>
      {at >= 0 && <Inspector bytes={flat.slice(at, at + 8).map(([, byte]) => byte)} offset={selected} />}
      {/^EV-\d{3}$/.test(target) && <details className="wb-step mt-3"><summary><span className="wb-step-title">{t('Integrity exercise: change bytes in the working copy')}</span></summary><form className="wb-step-body flex flex-wrap items-end gap-2" onSubmit={change}><label className="wb-field">{t('New bytes at {offset}', { offset: hexOffset(selected) })}<input className="wb-mono" value={edit} placeholder="00" onChange={event => setEdit(event.target.value)} /></label><button type="submit" className="wb-button">{t('Write to working copy')}</button><p className="wb-note w-full">{t('The original cannot be changed. Make a fresh working copy in the evidence register to undo this.')}</p></form></details>}
    </>}
    {message && <p role="status" className="wb-banner mt-2 break-all">{message}</p>}
  </div>
}
