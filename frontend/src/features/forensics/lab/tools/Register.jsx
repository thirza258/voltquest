import { useState } from 'react'
import { CheckCircle2, ShieldAlert, ShieldQuestion } from 'lucide-react'
import { useI18n } from '../../../../i18n/index.jsx'
import { CUSTODY_ACTIONS, custodyGaps, verifyCustody } from '../../../../engine/forensics/custody.js'
import { evidenceManifest } from '../../../../engine/forensics/report.js'
import { formatOffset, parseOffset } from '../../../../engine/forensics/time.js'
import { downloadJson, downloadText } from '../../../../lib/download.js'
import { useContentText } from '../../overlay.js'
import { useLab } from '../store.js'
import { CopyValue, Problem, RefLink, Stamp, formatBytes } from '../parts.jsx'

function Check({ label, value }) {
  const { t } = useI18n()
  return <p className="wb-note"><strong className="text-[color:var(--wb-text)]">{label}:</strong> {!value ? t('not verified') : value.match ? <span className="is-ok">{t('match')}</span> : <span className="is-danger">{t('MISMATCH')}</span>} {value && <span className="wb-mono break-all">{value.sha256}</span>}</p>
}

function Clock({ item }) {
  const { t } = useI18n()
  const tc = useContentText()
  const info = useLab(state => state.manifest.clocks.find(clock => clock.evidence === item.id))
  const saved = useLab(state => state.work.clocks[item.id])
  const setClock = useLab(state => state.setClock)
  const [offset, setOffset] = useState(saved ? formatOffset(saved.offsetMinutes) : '')
  const [skew, setSkew] = useState(saved ? String(saved.skewSeconds ?? 0) : '0')
  const [year, setYear] = useState(saved?.year ? String(saved.year) : '')
  const [error, setError] = useState('')
  function save(event) {
    event.preventDefault()
    const minutes = /^[+-]\d{2}:?\d{2}$/.test(offset.trim()) ? parseOffset(offset.trim()) : null
    if (minutes === null) { setError(t('Write the offset as +07:00 or -05:00. Use +00:00 for UTC.')); return }
    if (!/^-?\d+(\.\d+)?$/.test(skew.trim())) { setError(t('Write the clock difference in seconds.')); return }
    setError(''); setClock(item.id, { offsetMinutes: minutes, skewSeconds: Number(skew), year: /^\d{4}$/.test(year) ? Number(year) : null, note: t('Set by the investigator') })
  }
  return <form onSubmit={save} className="mt-3 border-t border-[color:var(--wb-border)] pt-3">
    <p className="font-semibold">{t('Clock of this source')}</p>
    {info && <p className="wb-note mt-1">{tc(info.note)}</p>}
    <div className="mt-2 flex flex-wrap items-end gap-2">
      <label className="wb-field">{t('Offset from UTC')}<input value={offset} placeholder="+07:00" onChange={event => setOffset(event.target.value)} className="w-24" /></label>
      <label className="wb-field">{t('Clock ahead by (seconds)')}<input value={skew} inputMode="decimal" onChange={event => setSkew(event.target.value)} className="w-28" /></label>
      <label className="wb-field">{t('Year (logs without one)')}<input value={year} inputMode="numeric" placeholder="2026" onChange={event => setYear(event.target.value)} className="w-24" /></label>
      <button type="submit" className="wb-button">{t('Apply clock')}</button>
      {saved && <span className="wb-chip is-success">{formatOffset(saved.offsetMinutes)} · {t('{seconds} s ahead', { seconds: saved.skewSeconds ?? 0 })}</span>}
    </div>
    <Problem>{error}</Problem>
  </form>
}

function Item({ item }) {
  const { t } = useI18n()
  const tc = useContentText()
  const { verifications, integrityStatement, mismatchNotes } = useLab(state => state.work)
  const investigator = useLab(state => state.investigator)
  const { verify, copy, stateIntegrity, noteMismatch, addCustody, openRef } = useLab.getState()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const check = verifications[item.id] ?? {}, latest = check.after ?? check.before, recorded = item.recordedSha256
  const by = investigator.trim() || t('Examiner')
  async function run(action) { setBusy(true); setError(''); try { await action() } catch (problem) { setError(problem.message) } setBusy(false) }
  const Icon = !latest ? ShieldQuestion : latest.match ? CheckCircle2 : ShieldAlert
  return <article className="wb-card" aria-label={`${item.id} ${item.name}`}>
    <div className="flex flex-wrap items-center gap-2"><Icon size={16} className={!latest ? '' : latest.match ? 'is-ok' : 'is-danger'} aria-hidden="true" /><h3><span className="wb-mono">{item.id}</span> · {item.name}</h3><span className="wb-chip">{formatBytes(item.size)}</span><span className="wb-chip">{item.hasCopy ? item.modified ? t('working copy, modified') : t('working copy ready') : t('original only')}</span></div>
    <p className="wb-note mt-2">{tc(item.description)}</p>
    <dl className="fx-facts mt-2">
      <dt>{t('Source')}</dt><dd>{tc(item.source)}</dd>
      <dt>{t('Device')}</dt><dd>{item.device}</dd>
      <dt>{t('Acquired')}</dt><dd>{item.acquisition.acquiredAt} · {item.acquisition.acquiredBy}</dd>
      <dt>{t('Method')}</dt><dd>{tc(item.acquisition.method)} · {tc(item.acquisition.tool)}</dd>
      {item.acquisition.notes && <><dt>{t('Notes')}</dt><dd>{tc(item.acquisition.notes)}</dd></>}
      <dt>{t('Recorded SHA-256')}</dt><dd className="wb-mono break-all">{recorded}<CopyValue value={recorded} label="SHA-256" /></dd>
    </dl>
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className="wb-button is-primary" disabled={busy} onClick={() => run(async () => { const result = await verify(item.id); addCustody([...(useLab.getState().work.custody.some(entry => entry.item === item.id && entry.action === 'received') ? [] : [{ action: 'received', item: item.id, by, from: item.acquisition.acquiredBy, to: by, purpose: t('Receipt for examination') }]), { action: 'verified', item: item.id, by, sha256: result.sha256, purpose: result.match ? t('SHA-256 matches the record') : t('SHA-256 does not match the record') }]) })}>{t('Verify original')}</button>
      <button type="button" className="wb-button" disabled={busy} onClick={() => run(async () => { await copy(item.id); addCustody([{ action: 'copied', item: item.id, by, purpose: t('Working copy for analysis') }]) })}>{item.hasCopy ? t('Make a fresh working copy') : t('Make a working copy')}</button>
      <button type="button" className="wb-button" disabled={!item.hasCopy} onClick={() => openRef(item.id)}>{t('Examine')}</button>
      <button type="button" className="wb-button" disabled={!item.hasCopy} onClick={() => addCustody([{ action: 'examined', item: item.id, by, purpose: t('Examination on a working copy') }])}>{t('Record examination')}</button>
    </div>
    <Problem>{error}</Problem>
    <div className="mt-3 space-y-1"><Check label={t('Before analysis')} value={check.before} /><Check label={t('After analysis')} value={check.after} /></div>
    <div className="mt-3 flex flex-wrap items-end gap-3">
      <label className="wb-field">{t('Your integrity statement')}<select value={integrityStatement[item.id] ?? ''} onChange={event => stateIntegrity(item.id, event.target.value)}><option value="">{t('Not stated')}</option><option value="verified">{t('Verified: hashes match')}</option><option value="mismatch">{t('Exception: hashes differ')}</option><option value="not-verified">{t('Not verified')}</option></select></label>
      {latest && !latest.match && <label className="wb-field min-w-0 flex-1">{t('Describe the mismatch and how you treat this item')}<input value={mismatchNotes[item.id] ?? ''} onChange={event => noteMismatch(item.id, event.target.value)} /></label>}
    </div>
    <Clock item={item} />
  </article>
}

function CustodyLog() {
  const { t } = useI18n()
  const log = useLab(state => state.work.custody)
  const manifest = useLab(state => state.manifest)
  const investigator = useLab(state => state.investigator)
  const addCustody = useLab(state => state.addCustody)
  const tc = useContentText()
  const [draft, setDraft] = useState({ action: 'transferred', item: manifest.evidence[0].id, to: '', purpose: '' })
  const chain = verifyCustody(log), gaps = manifest.evidence.flatMap(item => custodyGaps(log, item.id).map(gap => ({ ...gap, item: item.id })))
  const by = investigator.trim() || t('Examiner')
  function add(event) { event.preventDefault(); addCustody([{ action: draft.action, item: draft.item, by, from: draft.action === 'transferred' ? by : '', to: draft.to, purpose: draft.purpose }]); setDraft({ ...draft, to: '', purpose: '' }) }
  return <section aria-labelledby="fx-custody" className="mt-6">
    <h2 id="fx-custody" className="text-sm font-bold">{t('Chain of custody')}</h2>
    <p className="wb-note mt-1">{t('Each entry stores the SHA-256 of the entry before it, so a removed or edited entry breaks the chain. The chain shows that the log is intact. It does not prove who typed it.')}</p>
    {manifest.custody.length > 0 && <details className="wb-step mt-3"><summary><span className="wb-step-title">{t('Handover record from the collection')}</span><span className="wb-step-meta">{manifest.custody.length}</span></summary><div className="wb-step-body overflow-x-auto"><table className="wb-table"><thead><tr>{['Time', 'Action', 'Item', 'By', 'To', 'Purpose'].map(name => <th key={name}>{t(name)}</th>)}</tr></thead><tbody>{manifest.custody.map((entry, index) => <tr key={index}><td className="wb-mono">{entry.time}</td><td>{t(entry.action)}</td><td>{entry.item}</td><td>{entry.by}</td><td>{entry.to}</td><td>{tc(entry.purpose)}</td></tr>)}</tbody></table></div></details>}
    <form onSubmit={add} className="mt-3 flex flex-wrap items-end gap-2">
      <label className="wb-field">{t('Action')}<select value={draft.action} onChange={event => setDraft({ ...draft, action: event.target.value })}>{CUSTODY_ACTIONS.map(action => <option key={action} value={action}>{t(action)}</option>)}</select></label>
      <label className="wb-field">{t('Item')}<select value={draft.item} onChange={event => setDraft({ ...draft, item: event.target.value })}>{manifest.evidence.map(item => <option key={item.id} value={item.id}>{item.id}</option>)}</select></label>
      <label className="wb-field">{t('To (person or place)')}<input value={draft.to} onChange={event => setDraft({ ...draft, to: event.target.value })} /></label>
      <label className="wb-field min-w-0 flex-1">{t('Purpose')}<input value={draft.purpose} onChange={event => setDraft({ ...draft, purpose: event.target.value })} /></label>
      <button type="submit" className="wb-button">{t('Add entry')}</button>
    </form>
    <div className="mt-3 overflow-x-auto"><table className="wb-table"><thead><tr>{['#', 'Time', 'Action', 'Item', 'From', 'To', 'By', 'Purpose', 'Entry hash'].map(name => <th key={name}>{t(name)}</th>)}</tr></thead>
      <tbody>{log.map(entry => <tr key={entry.seq}><td>{entry.seq}</td><td><Stamp ms={Date.parse(entry.time)} /></td><td>{t(entry.action)}</td><td><RefLink value={entry.item} /></td><td>{entry.from}</td><td>{entry.to}</td><td>{entry.by}</td><td>{entry.purpose}</td><td className="wb-mono" title={entry.hash}>{entry.hash.slice(0, 12)}</td></tr>)}</tbody></table></div>
    {!log.length && <p className="wb-note mt-2">{t('No entries yet. Verifying and copying an item adds entries automatically.')}</p>}
    {log.length > 0 && <p className={`mt-2 text-xs ${chain.ok ? 'is-ok' : 'is-danger'}`} role="status">{chain.ok ? t('Chain intact: {count} entries', { count: log.length }) : t('Chain broken at entry {number}', { number: chain.brokenAt })}</p>}
    {gaps.map(gap => <p key={`${gap.item}-${gap.seq}`} className="wb-banner mt-2">{t('{item}: entry {number} says it came from {found}, but the last holder was {expected}.', { item: gap.item, number: gap.seq, found: gap.found, expected: gap.expected })}</p>)}
  </section>
}

/** Evidence register: acquisition records, verification, working copies, clocks, custody log and exports. */
export default function Register() {
  const { t } = useI18n()
  const { evidence, derived, manifest, work, investigator } = useLab()
  const setInvestigator = useLab(state => state.setInvestigator)
  return <div className="wb-scroll h-full p-3 sm:p-4">
    <div className="flex flex-wrap items-end gap-3">
      <label className="wb-field">{t('Investigator name for your records')}<input value={investigator} maxLength={60} placeholder={t('Examiner')} onChange={event => setInvestigator(event.target.value)} /></label>
      <button type="button" className="wb-button" onClick={() => downloadJson(evidenceManifest(manifest, work, derived), `${manifest.id}-evidence-manifest.json`)}>{t('Export evidence manifest')}</button>
      <button type="button" className="wb-button" onClick={() => downloadJson({ case: manifest.id, entries: work.custody, note: 'Synthetic training data' }, `${manifest.id}-custody.json`)}>{t('Export custody log')}</button>
      <button type="button" className="wb-button" onClick={() => downloadText(`${evidence.map(item => `${item.recordedSha256}  ${item.path}`).join('\n')}\n`, `${manifest.id}-SHA256SUMS.txt`)}>{t('Export SHA-256 list')}</button>
    </div>
    <div className="mt-4 grid gap-3 xl:grid-cols-2">{evidence.map(item => <Item key={item.id} item={item} />)}</div>
    {derived.length > 0 && <section className="mt-6" aria-labelledby="fx-derived"><h2 id="fx-derived" className="text-sm font-bold">{t('Derived artifacts')}</h2><p className="wb-note mt-1">{t('Files you extracted, recovered or carved. They are results, not original evidence.')}</p>
      <div className="mt-2 overflow-x-auto"><table className="wb-table"><thead><tr>{['Item', 'Name', 'Taken from', 'Method', 'Size', 'SHA-256'].map(name => <th key={name}>{t(name)}</th>)}</tr></thead><tbody>{derived.map(item => <tr key={item.id}><td><RefLink value={item.id} /></td><td>{item.name}</td><td><RefLink value={item.parent} /></td><td>{t(item.method)}</td><td>{formatBytes(item.size)}</td><td className="wb-mono break-all">{item.sha256}</td></tr>)}</tbody></table></div></section>}
    <CustodyLog />
  </div>
}
