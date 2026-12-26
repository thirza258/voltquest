import { useState } from 'react'
import { useI18n } from '../../../../i18n/index.jsx'
import { compareHash, normalizeHash } from '../../../../engine/forensics/hash.js'
import { useLab } from '../store.js'
import { CopyValue, Problem, RefLink, formatBytes } from '../parts.jsx'

/** Calculates hashes of any artifact, hashes whole containers and compares values. */
export default function HashTool() {
  const { t } = useI18n()
  const evidence = useLab(state => state.evidence)
  const call = useLab(state => state.call)
  const [ref, setRef] = useState(evidence[0]?.id ?? '')
  const [result, setResult] = useState(null)
  const [rows, setRows] = useState(null)
  const [wanted, setWanted] = useState('')
  const [expected, setExpected] = useState('')
  const [error, setError] = useState('')
  const compared = expected && result ? compareHash(expected, normalizeHash(expected)?.length === 32 ? result.md5 : normalizeHash(expected)?.length === 40 ? result.sha1 : result.sha256) : null
  const target = normalizeHash(wanted)
  async function run(action) { setError(''); try { await action() } catch (problem) { setError(problem.message) } }
  const copied = evidence.filter(item => item.hasCopy)
  return <div className="wb-scroll h-full p-3 sm:p-4">
    <h2 className="text-sm font-bold">{t('Hash utility')}</h2>
    <p className="wb-note mt-1">{t('Hashes are calculated from the bytes in the working copy. Equal SHA-256 values show equal content; they say nothing about who wrote it. MD5 and SHA-1 are shown because older records use them. They are not safe against deliberate collisions.')}</p>
    <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void run(async () => { setRows(null); setResult(await call('fs.hash', { ref: ref.trim() })) }) }}>
      <label className="wb-field min-w-0 flex-1">{t('Reference')}<input list="fx-hash-refs" value={ref} onChange={event => setRef(event.target.value)} className="wb-mono" /></label>
      <datalist id="fx-hash-refs">{copied.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</datalist>
      <button type="submit" className="wb-button is-primary">{t('Calculate hashes')}</button>
      <button type="button" className="wb-button" onClick={() => run(async () => { setResult(null); setRows((await call('fs.hashAll', { ref: ref.trim() })).rows) })}>{t('Hash every file inside')}</button>
    </form>
    {!copied.length && <p className="wb-banner mt-3">{t('Make working copies in the evidence register first.')}</p>}
    <Problem>{error}</Problem>
    {result && <section className="wb-card mt-4" aria-label={t('Calculated hashes')}>
      <p className="wb-note">{result.ref} · {formatBytes(result.size)}</p>
      <dl className="fx-facts mt-2">{[['SHA-256', result.sha256], ['SHA-1', result.sha1], ['MD5', result.md5]].map(([name, value]) => <div key={name} className="contents"><dt>{name}</dt><dd className="wb-mono break-all">{value}<CopyValue value={value} label={name} /></dd></div>)}</dl>
      <label className="wb-field mt-3">{t('Compare with a recorded value')}<input className="wb-mono" value={expected} onChange={event => setExpected(event.target.value)} placeholder="SHA-256, SHA-1 or MD5" /></label>
      {compared && <p role="status" className={`mt-2 text-xs font-semibold ${!compared.comparable ? 'is-warn' : compared.match ? 'is-ok' : 'is-danger'}`}>{!compared.comparable ? t('Enter a full MD5, SHA-1 or SHA-256 value.') : compared.match ? t('Match ({algorithm}): the contents are the same.', { algorithm: compared.algorithm }) : t('No match ({algorithm}): the contents differ.', { algorithm: compared.algorithm })}</p>}
    </section>}
    {rows && <section className="mt-4" aria-label={t('Hashes of files')}>
      <label className="wb-field">{t('Find a SHA-256, SHA-1 or MD5 value in this list')}<input className="wb-mono" value={wanted} onChange={event => setWanted(event.target.value)} /></label>
      <div className="mt-2 overflow-x-auto"><table className="wb-table"><thead><tr><th>{t('Path')}</th><th>{t('Size')}</th><th>SHA-256</th><th>MD5</th><th>{t('Reference')}</th></tr></thead><tbody>{rows.map(row => { const hit = target && [row.sha256, row.sha1, row.md5].includes(target); return <tr key={row.ref} className={hit ? 'fx-hit' : ''}><td className="fx-wrap">{row.path}{row.deleted ? ` (${t('deleted')})` : ''}{hit ? <strong className="is-ok"> {t('match')}</strong> : null}</td><td>{formatBytes(row.size)}</td><td className="wb-mono break-all">{row.sha256 ?? row.problem}</td><td className="wb-mono break-all">{row.md5}</td><td><RefLink value={row.ref}>{t('Open')}</RefLink></td></tr> })}</tbody></table></div>
      {target && !rows.some(row => [row.sha256, row.sha1, row.md5].includes(target)) && <p role="status" className="wb-note mt-2">{t('No file in this list has that value.')}</p>}
    </section>}
  </div>
}
