import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, File, FileX2, Folder, HardDrive, ShieldAlert, ShieldCheck } from 'lucide-react'
import { useI18n } from '../../../../i18n/index.jsx'
import { useLab } from '../store.js'
import { useOp } from '../useOp.js'
import { Loading, Problem, Warnings, formatBytes } from '../parts.jsx'

/** Nested folders from the flat listing of a container. */
export function treeOf(entries) {
  const root = { children: new Map(), entry: null, name: '/' }, own = entry => `#${entry.id ?? entry.ref}`
  for (const entry of entries) {
    const parts = entry.path.split('/').filter(Boolean)
    let node = root
    parts.forEach((part, index) => {
      const last = index === parts.length - 1, taken = node.children.get(part)
      // A deleted folder takes the plain name while no other entry has it, so that the files below its path hang under it.
      const key = last && entry.deleted && (!entry.dir || taken?.entry) ? part + own(entry) : part
      if (last && !entry.deleted && taken?.entry?.deleted) { node.children.set(part + own(taken.entry), { children: new Map(), entry: taken.entry, name: part }); taken.entry = null }
      if (!node.children.has(key)) node.children.set(key, { children: new Map(), entry: null, name: part })
      node = node.children.get(key)
      if (last) node.entry = entry
    })
  }
  return root
}
const sorted = node => [...node.children.values()].sort((a, b) => (b.children.size > 0) - (a.children.size > 0) || a.name.localeCompare(b.name, 'en', { numeric: true }))

function Node({ node, depth, query }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(depth < 2)
  const active = useLab(state => state.active)
  const mounts = useLab(state => state.work.mounts)
  const { openRef, mount, unmount } = useLab.getState()
  const { entry } = node, folder = node.children.size > 0 || entry?.dir, mounted = entry && mounts.includes(entry.ref)
  const shown = query ? true : open
  const Icon = folder ? Folder : entry?.deleted ? FileX2 : entry?.open ? HardDrive : File
  return <li>
    <div className="flex items-center">
      <button type="button" className="wb-tree-row" style={{ paddingLeft: 10 + depth * 14 }} aria-expanded={folder ? shown : undefined} aria-current={entry && active === entry.ref ? 'true' : undefined} title={entry?.path ?? node.name} onClick={() => folder ? setOpen(!open) : openRef(entry.ref)}>
        {folder ? shown ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" /> : <span className="w-3" />}
        <Icon size={13} aria-hidden="true" className={entry?.deleted ? 'is-warn' : ''} /><span className="min-w-0 truncate">{node.name}{entry?.deleted ? <span className="is-warn"> ({t('deleted')})</span> : null}</span>{!folder && <span className="wb-meta">{formatBytes(entry.size)}</span>}
      </button>
      {entry && !folder && (entry.open || /\.(?:zip|tar|tgz|gz|docx|xlsx|apk|cpio|ab)$/i.test(node.name)) && <button type="button" className="wb-icon-button" aria-expanded={Boolean(mounted)} aria-label={mounted ? t('Close the contents of {name}', { name: node.name }) : t('Browse the contents of {name}', { name: node.name })} title={t('Browse contents')} onClick={() => mounted ? unmount(entry.ref) : mount(entry.ref)}>{mounted ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button>}
    </div>
    {folder && shown && <ul>{sorted(node).map(child => <Node key={child.entry?.ref ?? child.name} node={child} depth={depth + 1} query={query} />)}</ul>}
    {mounted && <Contents target={entry.ref} depth={depth + 1} query={query} />}
  </li>
}

function Contents({ target, depth, query }) {
  const { t } = useI18n()
  const { value, error } = useOp('fs.list', { ref: target })
  const tree = useMemo(() => value ? treeOf(value.entries.filter(entry => !query || (!entry.dir && entry.path.toLowerCase().includes(query.toLowerCase())))) : null, [value, query])
  if (error) return <Problem>{error}</Problem>
  if (value === null && !tree) return <Loading />
  return <div><p className="wb-note" style={{ paddingLeft: 12 + depth * 14 }}>{value.label} · {t('{count} entries', { count: value.entries.filter(entry => !entry.implied).length })}</p><Warnings items={value.warnings} /><ul>{sorted(tree).map(node => <Node key={node.entry?.ref ?? node.name} node={node} depth={depth} query={query} />)}</ul></div>
}

function EvidenceItem({ item, query }) {
  const { t } = useI18n()
  const active = useLab(state => state.active)
  const check = useLab(state => state.work.verifications[item.id])
  const mounts = useLab(state => state.work.mounts)
  const { openRef, mount, unmount, show } = useLab.getState()
  const latest = check?.after ?? check?.before, mounted = mounts.includes(item.id)
  return <li className="border-b border-[color:var(--wb-border)] py-1">
    <div className="flex items-center">
      <button type="button" className="wb-tree-row !pl-2" aria-current={active === item.id ? 'true' : undefined} onClick={() => item.hasCopy ? openRef(item.id) : show('register')}>
        {latest ? latest.match ? <ShieldCheck size={14} className="is-ok shrink-0" aria-label={t('verified')} /> : <ShieldAlert size={14} className="is-danger shrink-0" aria-label={t('hash mismatch')} /> : <ShieldAlert size={14} className="shrink-0 opacity-50" aria-label={t('not verified')} />}
        <span className="min-w-0"><span className="wb-mono block text-[11px] text-[color:var(--wb-muted)]">{item.id}</span><span className="block truncate">{item.name}</span></span><span className="wb-meta">{formatBytes(item.size)}</span>
      </button>
      {item.hasCopy && <button type="button" className="wb-icon-button" aria-expanded={mounted} aria-label={mounted ? t('Close the contents of {name}', { name: item.name }) : t('Browse the contents of {name}', { name: item.name })} title={t('Browse contents')} onClick={() => mounted ? unmount(item.id) : mount(item.id)}>{mounted ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button>}
    </div>
    {mounted && item.hasCopy && <MaybeContents target={item.id} query={query} />}
  </li>
}
/** Not every item is a container; say so instead of showing nothing. */
function MaybeContents({ target, query }) {
  const { t } = useI18n()
  const { value, loading, error } = useOp('fs.list', { ref: target })
  if (error) return <Problem>{error}</Problem>
  if (loading && !value) return <Loading />
  return value ? <Contents target={target} depth={1} query={query} /> : <p className="wb-note px-4 pb-2">{t('This item is a single file. Open it to examine it.')}</p>
}

export default function EvidenceTree() {
  const { t } = useI18n()
  const { evidence, derived, active } = useLab()
  const { openRef, show } = useLab.getState()
  const [query, setQuery] = useState('')
  const waiting = evidence.filter(item => !item.hasCopy).length
  return <div className="wb-scroll">
    <div className="p-2"><input type="search" className="wb-input w-full" aria-label={t('Filter files by name')} placeholder={t('Filter files by name')} value={query} onChange={event => setQuery(event.target.value)} /></div>
    {waiting > 0 && <p className="wb-note px-3 pb-2">{t('{count} items have no working copy yet.', { count: waiting })} <button type="button" className="fx-ref" onClick={() => show('register')}>{t('Open the evidence register')}</button></p>}
    <ul>{evidence.map(item => <EvidenceItem key={item.id} item={item} query={query} />)}</ul>
    {derived.length > 0 && <><p className="wb-section-title">{t('Derived artifacts')}</p><ul>{derived.map(item => <li key={item.id}><button type="button" className="wb-tree-row" aria-current={active === item.id ? 'true' : undefined} onClick={() => openRef(item.id)}><File size={13} aria-hidden="true" /><span className="min-w-0 truncate"><span className="wb-mono text-[11px]">{item.id}</span> {item.name}</span><span className="wb-meta">{formatBytes(item.size)}</span></button></li>)}</ul></>}
  </div>
}
