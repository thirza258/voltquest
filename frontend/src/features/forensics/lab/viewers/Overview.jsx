import { useI18n } from '../../../../i18n/index.jsx'
import { useLab } from '../store.js'
import { CopyValue, Warnings, formatBytes } from '../parts.jsx'

const TIMES = [['created', 'Created'], ['modified', 'Modified'], ['accessed', 'Accessed'], ['changed', 'Metadata changed'], ['deleted', 'Deleted']]
const HIDDEN = new Set(['path', 'name', 'dir', 'size', 'times', 'open', 'implied', 'offset', 'extents'])
const show = value => value === null || value === undefined ? '' : typeof value === 'object' ? value.iso ?? JSON.stringify(value) : String(value)

/** Header fields of a container or filesystem, as the parser read them. */
function Structure({ info, label, warnings }) {
  const { t } = useI18n()
  const rows = Object.entries(info ?? {}).filter(([, value]) => value !== null && value !== undefined && value !== '')
  return rows.length || warnings.length ? <section aria-labelledby="fx-structure"><h3 id="fx-structure" className="text-xs font-bold">{t('Structure')}: {label}</h3><Warnings items={warnings} /><dl className="fx-facts mt-2">{rows.map(([key, value]) => <div key={key} className="contents"><dt>{key}</dt><dd className="wb-mono break-all">{show(value)}</dd></div>)}</dl></section> : null
}

/** File identity, filesystem metadata and metadata stored inside the file, each labelled with its origin. */
export default function Overview({ stat }) {
  const { t } = useI18n()
  const derive = useLab(state => state.derive)
  const openRef = useLab(state => state.openRef)
  const mount = useLab(state => state.mount)
  const { kind, entry, metadata, container } = stat
  const extra = entry ? Object.entries(entry).filter(([key, value]) => !HIDDEN.has(key) && value !== '' && value !== null && value !== undefined) : []
  async function extract() { const record = await derive('fs.extract', { ref: stat.ref }); openRef(record.id) }
  return <div className="space-y-5">
    <Warnings items={stat.problem ? [stat.problem] : []} />
    {kind.mismatch && <p className="wb-banner">{t('The name ends in .{extension}, but the content is {label}. A file name does not establish the format.', { extension: kind.extension, label: kind.label })}</p>}
    <section aria-labelledby="fx-identity"><h3 id="fx-identity" className="text-xs font-bold">{t('Identified from content')}</h3>
      <dl className="fx-facts mt-2"><dt>{t('Name')}</dt><dd>{stat.name}</dd><dt>{t('Format')}</dt><dd>{kind.label}</dd><dt>MIME</dt><dd className="wb-mono">{kind.mime}</dd><dt>{t('Size')}</dt><dd>{formatBytes(stat.size)} ({stat.size.toLocaleString('en')} B)</dd><dt>{t('Reference')}</dt><dd className="wb-mono break-all">{stat.ref}<CopyValue value={stat.ref} label={t('Reference')} /></dd></dl>
      <div className="mt-3 flex flex-wrap gap-2">
        {container && <button type="button" className="wb-button is-primary" onClick={() => mount(stat.ref)}>{t('Browse contents ({count} entries)', { count: container.entries })}</button>}
        {stat.ref.includes(':/') && <button type="button" className="wb-button" onClick={extract}>{t('Extract as derived artifact')}</button>}
      </div>
    </section>
    {container && <Structure info={container.info} label={container.label} warnings={container.warnings} />}
    {entry && <section aria-labelledby="fx-fs"><h3 id="fx-fs" className="text-xs font-bold">{t('Recorded by the container or filesystem')}</h3>
      <dl className="fx-facts mt-2">{TIMES.map(([key, label]) => { const stamp = entry.times?.[key]; return stamp ? <div key={key} className="contents"><dt>{t(label)}</dt><dd className="wb-mono">{stamp.iso.replace('T', ' ')} {stamp.zone === 'local' ? <span className="fx-unknown">{t('local time, zone not stored')}</span> : null} <span className="wb-note">({stamp.source}, {stamp.raw})</span></dd></div> : null })}
        {extra.map(([key, value]) => <div key={key} className="contents"><dt>{key}</dt><dd className="wb-mono break-all">{show(value)}</dd></div>)}</dl>
      <p className="wb-note mt-2">{t('These times describe what the system recorded. They are not proof that a person did something at that moment.')}</p></section>}
    {metadata.length > 0 && <section aria-labelledby="fx-embedded"><h3 id="fx-embedded" className="text-xs font-bold">{t('Stored inside the file')}</h3>
      <dl className="fx-facts mt-2">{metadata.map((item, index) => <div key={`${item.label}-${index}`} className="contents"><dt>{item.label}</dt><dd className="break-all">{show(item.value)} {item.source && <span className="wb-note">({item.source})</span>}</dd></div>)}</dl>
      <p className="wb-note mt-2">{t('Embedded fields are written by software and can be edited. They support a finding; they do not prove authorship.')}</p></section>}
  </div>
}
