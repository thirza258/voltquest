import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useI18n } from '../../../../i18n/index.jsx'
import { useLab } from '../store.js'
import { useOp } from '../useOp.js'
import { Loading, Problem, RefLink, Stamp, Warnings, formatBytes } from '../parts.jsx'

const CHANGE = { added: 'added', changed: 'changed', deleted: 'deleted', 'directory cleared': 'directory cleared', replaced: 'replaced', 'opaque directory': 'opaque directory' }

function Layer({ layer }) {
  const { t } = useI18n()
  const mount = useLab(state => state.mount)
  const [open, setOpen] = useState(false)
  const verified = layer.diffIdOk === false || layer.digestOk === false ? false : layer.diffIdOk || layer.digestOk || null
  return <>
    <tr><td className="whitespace-nowrap"><button type="button" className="wb-icon-button" aria-expanded={open} aria-label={t('Changes in layer {number}', { number: layer.n })} onClick={() => setOpen(!open)}>{open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button><RefLink value={layer.ref}>{layer.n}</RefLink></td><td className="wb-mono fx-wrap">{layer.createdBy}</td><td>{formatBytes(layer.size)}</td><td>{layer.total}</td><td className={verified === false ? 'is-danger' : verified ? 'is-ok' : ''}>{verified === null ? t('not recorded') : verified ? t('matches') : t('does not match')}</td></tr>
    {open && <tr><td colSpan={5}><dl className="fx-facts"><dt>diff_id</dt><dd className="wb-mono break-all">{layer.diffId}</dd><dt>{t('Path in the archive')}</dt><dd className="wb-mono break-all">{layer.member}</dd></dl>
      <button type="button" className="wb-button my-2" onClick={() => mount(layer.ref)}>{t('Browse this layer')}</button>
      <table className="wb-table"><thead><tr><th>{t('Path')}</th><th>{t('Change')}</th><th>{t('Size')}</th><th>{t('Modified')}</th></tr></thead><tbody>{layer.files.map((file, index) => <tr key={`${index}-${file.path}`}><td>{file.ref ? <RefLink value={file.ref}>{file.path}</RefLink> : <span className="wb-mono">{file.path}</span>}</td><td className={file.change === 'added' ? '' : 'is-warn'}>{t(CHANGE[file.change])}</td><td>{file.ref ? formatBytes(file.size) : ''}</td><td>{file.ms === null || file.ms === undefined ? '' : <Stamp ms={file.ms} />}</td></tr>)}</tbody></table>
      {layer.total > layer.files.length && <p className="wb-note">{t('Only the first {count} changes are listed.', { count: layer.files.length })}</p>}</td></tr>}
  </>
}

/** A container image as an examiner needs it: configuration, layers in build order and what later layers hide. */
export default function LayersView({ target }) {
  const { t } = useI18n()
  const { value, error } = useOp('cloud.layers', { ref: target })
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  const { image } = value
  const facts = [['Tags', image.tags.join(', ')], ['Platform', image.platform], ['User', image.user || 'root'], ['Working directory', image.workdir], ['Entrypoint', image.entrypoint], ['Command', image.cmd], ['Ports', image.ports], ['Author', image.author], ...Object.entries(image.labels)].filter(([, content]) => content)
  return <div className="space-y-5">
    <Warnings items={value.warnings} />
    <section aria-labelledby="fx-image"><h3 id="fx-image" className="text-xs font-bold">{t('Image configuration')}</h3>
      <dl className="fx-facts mt-2">{image.created && <><dt>{t('Created')}</dt><dd className="wb-mono">{image.created}</dd></>}{facts.map(([name, content]) => <div key={name} className="contents"><dt>{t(name)}</dt><dd className="wb-mono break-all">{content}</dd></div>)}<dt>{t('Environment')}</dt><dd className="wb-mono break-all">{image.env.map(item => <span key={item} className="block">{item}</span>)}</dd></dl>
      <p className="wb-note mt-2">{t('The builder writes the creation time, and reproducible builds set it to a fixed date. Secrets found here are evidence: record them, do not use them.')}</p></section>
    <section aria-labelledby="fx-layers"><h3 id="fx-layers" className="text-xs font-bold">{t('Layers in build order')}</h3><div className="mt-2 overflow-x-auto"><table className="wb-table"><thead><tr><th>{t('Layer')}</th><th>{t('Build step')}</th><th>{t('Size')}</th><th>{t('Changes')}</th><th>{t('Digest')}</th></tr></thead><tbody>{value.layers.map(layer => <Layer key={layer.n} layer={layer} />)}</tbody></table></div></section>
    <section aria-labelledby="fx-hidden"><h3 id="fx-hidden" className="text-xs font-bold">{t('Hidden by later layers')}</h3><p className="wb-note mt-1">{t('A running container does not show these files, but the image still contains them.')}</p>
      {value.hidden.length ? <div className="mt-2 overflow-x-auto"><table className="wb-table"><thead><tr><th>{t('Path')}</th><th>{t('In layer')}</th><th>{t('Hidden by layer')}</th><th>{t('Reason')}</th><th>{t('Size')}</th></tr></thead><tbody>{value.hidden.map((item, index) => <tr key={`${index}-${item.path}`}><td><RefLink value={item.ref}>{item.path}</RefLink></td><td>{item.layer}</td><td>{item.by}</td><td>{t(CHANGE[item.reason])}</td><td>{formatBytes(item.size)}</td></tr>)}</tbody></table></div> : <p className="wb-note mt-2">{t('No layer hides a file of an earlier one.')}</p>}</section>
  </div>
}
