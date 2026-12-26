import { useState } from 'react'
import { useI18n } from '../../../../i18n/index.jsx'
import { useLab } from '../store.js'
import { useOp } from '../useOp.js'
import { Empty, Loading, Problem, Warnings, formatBytes, hexOffset } from '../parts.jsx'

const SHOWN = 40
const CHANGES = {
  same: 'same content', content: 'content differs', 'only in A': 'only in A', 'only in B': 'only in B', 'address only': 'only the address differs',
  'place, size or type only': 'only place, size or type differ', 'not compared: outside of a dump': 'not compared: outside of a dump',
}

/** Everything in the case that can be the other side: whole evidence items, derived files and application slots of open flash dumps. */
function useCandidates(target) {
  const evidence = useLab(state => state.evidence), derived = useLab(state => state.derived)
  const files = [...evidence.filter(item => item.hasCopy), ...derived].filter(item => /\.(?:bin|img|dd|elf)$/i.test(item.name))
  return files.filter(item => item.id !== target)
}
function Slots({ id, type, target, value, onChange }) {
  const { t } = useI18n(), { value: content } = useOp('fs.list', { ref: id }, Boolean(id) && type === 'esp-app')
  const slots = (content?.entries ?? []).filter(entry => entry.open === 'esp-app' && entry.ref !== target)
  if (type !== 'esp-app' || !slots.length) return null
  return <label className="wb-field">{t('Application in this dump')}<select className="wb-select" value={value} onChange={event => onChange(event.target.value)}><option value="">{t('Choose an application')}</option>{slots.map(entry => <option key={entry.ref} value={entry.ref}>{entry.path.replace(/^\//, '')}</option>)}</select></label>
}

function Only({ title, side }) {
  const { t } = useI18n(), [all, setAll] = useState(false), rows = all ? side.list : side.list.slice(0, SHOWN)
  return <div className="min-w-0"><h4 className="text-xs font-bold">{t(title)}</h4>
    {rows.length ? <ul className="mt-1 space-y-1">{rows.map(item => <li key={`${item.offset}-${item.value}`} className="wb-mono break-all text-[11.5px]"><span className="wb-note">{hexOffset(item.offset)} {item.where}</span><br />{item.value}</li>)}</ul> : <Empty>{t('none')}</Empty>}
    {side.list.length > SHOWN && !all && <button type="button" className="wb-button mt-2" onClick={() => setAll(true)}>{t('Show all {count}', { count: side.list.length })}</button>}
    {side.more > 0 && <p className="wb-note mt-1">{t('{count} more are not listed.', { count: side.more })}</p>}
  </div>
}

function Pairs({ rows, name }) {
  const { t } = useI18n(), place = item => item ? `${hexOffset(item.offset)} · ${formatBytes(item.size)}` : ''
  return <div className="mt-2 overflow-x-auto"><table className="wb-table"><thead><tr><th>{t(name)}</th><th>A</th><th>B</th><th>{t('Result')}</th><th>{t('Changed bytes')}</th></tr></thead>
    <tbody>{rows.map((row, index) => <tr key={`${row.name ?? row.memory}-${index}`}><td className="wb-mono">{row.name ?? row.memory}</td><td className="wb-mono whitespace-nowrap">{place(row.a)}</td><td className="wb-mono whitespace-nowrap">{place(row.b)}</td><td className={row.change === 'same' ? '' : 'is-warn'}>{t(CHANGES[row.change] ?? row.change)}</td><td className="wb-mono">{row.changedBytes || ''}</td></tr>)}</tbody></table></div>
}

function Comparison({ a, b }) {
  const { t } = useI18n(), { value, error } = useOp('firmware.compare', { a, b })
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  return <div className="mt-3 space-y-5">
    <p role="status" className="text-xs">{value.identical ? t('Both images hold the same bytes.') : t('{bytes} bytes differ. Two builds of one program differ almost everywhere, because addresses move: compare the parts and the readable text.', { bytes: value.changedBytes })}</p>
    <Warnings items={value.warnings} />
    <div className="overflow-x-auto"><table className="wb-table"><thead><tr><th>{t('Field')}</th><th>A · {value.a.ref}</th><th>B · {value.b.ref}</th></tr></thead><tbody>{value.fields.map(field => <tr key={field.name}><td>{t(field.name)}</td><td className="wb-mono break-all">{String(field.a)}</td><td className={`wb-mono break-all ${field.same ? '' : 'is-warn'}`}>{String(field.b)}</td></tr>)}<tr><td>SHA-256</td><td className="wb-mono break-all">{value.a.sha256}</td><td className="wb-mono break-all">{value.b.sha256}</td></tr></tbody></table></div>
    {value.segments.length > 0 && <Pairs rows={value.segments} name="Segment" />}
    {value.partitions.length > 0 && <Pairs rows={value.partitions} name="Partition" />}
    {!value.identical && <div className="grid gap-5 lg:grid-cols-2"><Only title="Readable text only in A" side={value.onlyA} /><Only title="Readable text only in B" side={value.onlyB} /></div>}
    {value.ranges.length > 0 && <details><summary className="cursor-pointer text-xs font-bold">{t('Changed ranges')} ({value.ranges.length}{value.moreRanges ? '+' : ''})</summary><div className="mt-2 overflow-x-auto"><table className="wb-table"><thead><tr><th>{t('Part')}</th><th>{t('Offset in A')}</th><th>{t('Offset in B')}</th><th>{t('Length')}</th></tr></thead><tbody>{value.ranges.map(range => <tr key={`${range.where}-${range.a}`}><td className="wb-mono">{range.where}</td><td className="wb-mono">{hexOffset(range.a)}</td><td className="wb-mono">{hexOffset(range.b)}</td><td className="wb-mono">{range.length}</td></tr>)}</tbody></table></div></details>}
  </div>
}

/** Two ESP32 application images, or two flash dumps, side by side. */
export default function FirmwareView({ target }) {
  const { t } = useI18n(), [other, setOther] = useState(''), [slot, setSlot] = useState('')
  const { value: stat } = useOp('fs.stat', { ref: target })
  const candidates = useCandidates(target), type = stat?.entry?.open ?? stat?.kind.type
  const { value: kind } = useOp('fs.stat', { ref: other }, Boolean(other))
  // A slot of a dump, the same dump's other slot, or a separate file: whatever has the same type as the target.
  const partner = slot || (kind?.kind.type === type ? other : '')
  const home = target.slice(0, target.includes(':') ? target.indexOf(':') : undefined)
  const choices = type === 'esp-app' && home !== target && !candidates.some(item => item.id === home) ? [{ id: home, name: t('this dump') }, ...candidates] : candidates
  return <section aria-labelledby="fx-firmware"><h3 id="fx-firmware" className="text-xs font-bold">{t('Compare with another image')}</h3>
    <p className="wb-note mt-1">{t('A is the image you choose, B is the one that is open. A difference shows that the content changed, not who changed it or why.')}</p>
    <div className="mt-2 flex flex-wrap items-end gap-3"><label className="wb-field min-w-0">{t('Other file')}<select className="wb-select max-w-full" value={other} onChange={event => { setOther(event.target.value); setSlot('') }}><option value="">{choices.length ? t('Choose an image') : t('No other image has a working copy')}</option>{choices.map(item => <option key={item.id} value={item.id}>{`${item.id} · ${item.name}`}</option>)}</select></label>
      <Slots id={other} type={type} target={target} value={slot} onChange={setSlot} /></div>
    {other && kind && !partner && type !== 'esp-app' && <Problem>{t('Only two images of the same kind can be compared.')}</Problem>}
    {partner && <Comparison a={partner} b={target} />}
  </section>
}
