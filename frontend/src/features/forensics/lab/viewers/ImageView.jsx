import { useState } from 'react'
import { useI18n } from '../../../../i18n/index.jsx'
import { useLab } from '../store.js'
import { useOp } from '../useOp.js'
import { Empty, Loading, Pager, Problem, RefLink, Warnings, formatBytes, hexOffset } from '../parts.jsx'

const PAGE = 100
const SOURCES = { stored: 'Stored in this file', zero: 'Recorded as empty', parent: 'Only in the parent disk', damaged: 'Stored but damaged', unknown: 'Not in this file' }
const CHANGES = { written: 'written', cleared: 'cleared', changed: 'changed' }
const IMAGE_NAME = /\.(?:e01|s01|ewf|vmdk|a?vhdx|dd|raw|img|001)$/i

/** Other disk images of the case, for a comparison or as the parent of a delta. */
function useImages(target) {
  const evidence = useLab(state => state.evidence), derived = useLab(state => state.derived)
  return [...evidence, ...derived].filter(item => item.id !== target && IMAGE_NAME.test(item.name) && (item.hasCopy || item.parent))
}
function ImagePicker({ label, value, images, onChange }) {
  const { t } = useI18n()
  return <label className="wb-field">{t(label)}<select className="wb-select" value={value} onChange={event => onChange(event.target.value)}><option value="">{images.length ? t('Choose an image') : t('No other image has a working copy')}</option>{images.map(item => <option key={item.id} value={item.id}>{`${item.id} · ${item.name}`}</option>)}</select></label>
}

function Verification({ target }) {
  const { t } = useI18n(), { value, error } = useOp('image.verify', { ref: target })
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  return <>
    <table className="wb-table mt-2"><thead><tr><th>{t('Hash of the decoded disk')}</th><th>{t('Stored in the file')}</th><th>{t('Calculated')}</th><th>{t('Result')}</th></tr></thead>
      <tbody>{value.results.map(item => <tr key={item.algorithm}><td>{item.algorithm}</td><td className="wb-mono break-all">{item.stored}</td><td className="wb-mono break-all">{item.calculated}</td><td className={item.match === null ? '' : item.match ? 'is-ok' : 'is-danger'}>{t(item.match === null ? 'not checked' : item.match ? 'matches' : 'does not match')}</td></tr>)}
        <tr><td>SHA-256</td><td>{t('not stored')}</td><td className="wb-mono break-all">{value.calculated.sha256}</td><td /></tr></tbody></table>
    <Warnings items={[...value.notes, ...value.warnings]} />
    {value.chunks?.damagedCount > 0 && <table className="wb-table mt-2"><thead><tr><th>{t('Damaged part')}</th><th>{t('Sectors')}</th><th>{t('Offset in the file')}</th><th>{t('Problem')}</th></tr></thead><tbody>{value.chunks.damaged.map(item => <tr key={item.index}><td className="wb-mono">{item.index}</td><td className="wb-mono">{`${item.sector} – ${item.sector + item.sectors - 1}`}</td><td className="wb-mono">{hexOffset(item.fileOffset)}</td><td>{item.problem}</td></tr>)}</tbody></table>}
    {value.readErrors.length > 0 && <p className="wb-note mt-2">{t('Read errors recorded at acquisition: {ranges}', { ranges: value.readErrors.map(item => `${item.sector} – ${item.sector + item.sectors - 1}`).join(', ') })}</p>}
  </>
}

function Ranges({ target }) {
  const { t } = useI18n(), [source, setSource] = useState(''), [offset, setOffset] = useState(0)
  const { value, error } = useOp('image.map', { ref: target, offset, limit: PAGE, source: source || null })
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  return <>
    <table className="wb-table mt-2"><thead><tr><th>{t('Source')}</th><th>{t('Size')}</th><th>{t('Ranges')}</th></tr></thead><tbody>{Object.entries(value.totals).map(([key, item]) => <tr key={key}><td><button type="button" className="fx-ref" aria-pressed={source === key} onClick={() => { setSource(source === key ? '' : key); setOffset(0) }}>{t(SOURCES[key])}</button></td><td>{formatBytes(item.bytes)}</td><td>{item.ranges}</td></tr>)}</tbody></table>
    <Pager offset={offset} limit={PAGE} total={value.total} onChange={setOffset} />
    <div className="mt-2 overflow-x-auto"><table className="wb-table"><thead><tr><th>{t('Sectors')}</th><th>{t('Size')}</th><th>{t('Source')}</th><th>{t('Offset in the file')}</th></tr></thead><tbody>{value.runs.map(run => <tr key={run.offset}><td className="wb-mono whitespace-nowrap">{`${run.sector} – ${run.sector + run.sectors - 1}`}</td><td>{formatBytes(run.length)}</td><td>{t(SOURCES[run.source])}</td><td className="wb-mono">{run.fileOffset === null || run.fileOffset === undefined ? '' : hexOffset(run.fileOffset)}</td></tr>)}</tbody></table></div>
  </>
}

function Comparison({ target, images }) {
  const { t } = useI18n(), [other, setOther] = useState('')
  const { value, error, loading } = useOp('image.compare', { refs: [other, target], limit: PAGE }, Boolean(other))
  return <><div className="mt-2 max-w-md"><ImagePicker label="Earlier image" value={other} images={images} onChange={setOther} /></div>
    {error && <Problem>{error}</Problem>}{loading && <Loading />}
    {value && <><p className="mt-2 text-xs" role="status">{value.identical ? t('Every sector is identical.') : t('{sectors} sectors differ in {ranges} ranges, {bytes} bytes in total.', { sectors: value.changedSectors, ranges: value.total, bytes: value.changedBytes })}</p>
      <Warnings items={value.notes} />
      {value.ranges.length > 0 && <div className="mt-2 overflow-x-auto"><table className="wb-table"><thead><tr><th>{t('Sectors')}</th><th>{t('Offset on the disk')}</th><th>{t('Change')}</th><th>{t('Changed bytes')}</th></tr></thead><tbody>{value.ranges.map(range => <tr key={range.offset}><td className="wb-mono whitespace-nowrap">{`${range.sector} – ${range.sector + range.sectors - 1}`}</td><td className="wb-mono">{hexOffset(range.offset)}</td><td>{t(CHANGES[range.change])}</td><td>{range.changedBytes}</td></tr>)}</tbody></table></div>}</>}
  </>
}

function Overlay({ target, images }) {
  const { t } = useI18n(), derive = useLab(state => state.derive)
  const [parent, setParent] = useState(''), [force, setForce] = useState(false), [result, setResult] = useState(null), [problem, setProblem] = useState('')
  async function merge() { setProblem(''); setResult(null); try { setResult(await derive('image.overlay', { refs: [target, parent], force })) } catch (error) { setProblem(error.message) } }
  return <><div className="mt-2 flex flex-wrap items-end gap-3"><div className="min-w-64"><ImagePicker label="Parent disk" value={parent} images={images} onChange={setParent} /></div>
    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={force} onChange={event => setForce(event.target.checked)} />{t('Merge even if the IDs do not match')}</label>
    <button type="button" className="wb-button is-primary" disabled={!parent} onClick={merge}>{t('Merge into a derived disk')}</button></div>
    <Problem>{problem}</Problem>
    {result && <div role="status" className="mt-2 text-xs"><p>{t('Saved as')} <RefLink value={result.id}>{`${result.id} · ${result.name}`}</RefLink></p><p className="wb-mono break-all">SHA-256 {result.sha256}</p><Warnings items={result.warnings} /></div>}
  </>
}

/** An E01, VMDK or VHDX file as a disk: stored hashes, where each range comes from, comparison and snapshot merging. */
export default function ImageView({ target }) {
  const { t } = useI18n(), images = useImages(target)
  const { value: map } = useOp('image.map', { ref: target, limit: 1 })
  return <div className="space-y-6">
    <section aria-labelledby="fx-verify"><h3 id="fx-verify" className="text-xs font-bold">{t('Verification')}</h3><p className="wb-note mt-1">{t('The hash inside an image file covers the disk content, not the file. The hash of the evidence item covers the file.')}</p><Verification target={target} /></section>
    <section aria-labelledby="fx-ranges"><h3 id="fx-ranges" className="text-xs font-bold">{t('Where each range comes from')}</h3><Ranges target={target} /></section>
    {map?.parent && <section aria-labelledby="fx-overlay"><h3 id="fx-overlay" className="text-xs font-bold">{t('Snapshot delta')}</h3><p className="wb-note mt-1">{t('This file holds only changes. It was made for the parent {name} with the content ID {id}.', { name: map.parent.name ?? '', id: map.parent.id ?? '' })}</p><Overlay target={target} images={images} /></section>}
    <section aria-labelledby="fx-compare"><h3 id="fx-compare" className="text-xs font-bold">{t('Compare with an earlier image')}</h3>{images.length ? <Comparison target={target} images={images} /> : <Empty>{t('No other image has a working copy')}</Empty>}</section>
  </div>
}
