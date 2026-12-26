/**
 * Processes, memory regions, connections and page tables of a memory image. The rows come from our own reader (formats/memory.js);
 * next to every table stands the Volatility 3 command that answers the same question on the learner's own computer.
 */
import { Fragment, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Star, StarOff, X } from 'lucide-react'
import { create } from 'zustand'
import { useI18n } from '../../../../i18n/index.jsx'
import { evidenceOf, parseRef, sameRef } from '../../../../engine/forensics/refs.js'
import { toUtc } from '../../../../engine/forensics/time.js'
import { useLab } from '../store.js'
import { useOp } from '../useOp.js'
import { BookmarkButton, CopyValue, Empty, Loading, Pager, Problem, RefLink, Stamp, Warnings, formatBytes } from '../parts.jsx'

const BYTES = 512, LINE = '1px solid var(--wb-border-strong)'

// -- shared parts ------------------------------------------------------------------------------
/**
 * Where the learner is in each image. The workbench unmounts this view when another tab opens or when an item is added to the evidence,
 * so the open process, its tab and the message about a saved region are kept here and not in the components.
 */
const usePlaces = create(() => ({}))
const START = { symbols: '', mode: 'tree', open: null, asked: null, focus: null }
function usePlace(target) {
  const key = `${useLab(state => state.manifest.id)} ${target}`, place = usePlaces(state => state[key]) ?? START
  return [place, patch => usePlaces.setState(state => { const now = state[key] ?? START; return { [key]: { ...now, ...(typeof patch === 'function' ? patch(now) : patch) } } })]
}

/** Milliseconds under the clock setting of this evidence item, so that a time here equals the time in the record table. */
function useMoment(target) { const clock = useLab(state => state.work.clocks[evidenceOf(target)]); return stamp => toUtc(stamp, clock ?? {})?.ms ?? null }
function When({ stamp, target }) { const moment = useMoment(target); return stamp ? <Stamp ms={moment(stamp)} /> : null }

/** Where the rows come from, and how to get them again with Volatility 3. `commands` are `[command, label]` pairs. */
function Source({ commands, note }) {
  const { t } = useI18n()
  const known = commands.filter(([command]) => command)
  return <div className="wb-note mb-2">
    <p><span className="wb-chip is-accent mr-2">{t('VoltQuest parser')}</span>{note}</p>
    {known.length ? <dl className="fx-facts mt-1">{known.map(([command, label]) => <div key={command} className="contents"><dt>{label ?? 'Volatility 3'}</dt><dd><code className="wb-mono">{command}</code> <CopyValue value={command} label={t('command')} /></dd></div>)}</dl>
      : <p className="mt-1">{t('Volatility 3 has no command for this: it looks for the process on the active list, and this process is not there.')}</p>}
  </div>
}

function TimelineButton({ target, refValue, stamp, text, kind }) {
  const { t } = useI18n()
  const moment = useMoment(target), timeline = useLab(state => state.work.timeline), toggleEvent = useLab(state => state.toggleEvent)
  if (!stamp) return null
  const ms = moment(stamp), known = timeline.find(event => sameRef(event.ref, refValue) && event.ms === ms), label = known ? t('Remove from case timeline') : t('Add to case timeline')
  return <button type="button" className="wb-icon-button" aria-pressed={Boolean(known)} aria-label={`${label}: ${text}`} title={label} onClick={() => toggleEvent(known ?? { ref: refValue, ms, text, kind, raw: stamp.raw })}>{known ? <Star size={13} className="fx-star" /> : <StarOff size={13} />}</button>
}
const Actions = ({ target, row, stamp, kind }) => <span className="inline-flex whitespace-nowrap"><BookmarkButton compact refValue={row.ref} label={row.text} /><TimelineButton target={target} refValue={row.ref} stamp={stamp} text={row.text} kind={kind} /></span>

/** A table in pages, so that thousands of rows stay quick on a phone. */
function Rows({ head, rows, render, empty, limit = 100 }) {
  const [offset, setOffset] = useState(0), from = offset < rows.length ? offset : 0
  if (!rows.length) return empty ? <Empty>{empty}</Empty> : null
  return <><Pager offset={from} limit={limit} total={rows.length} onChange={setOffset} /><div className="relative overflow-x-auto"><table className="wb-table"><thead><tr>{head.map((name, index) => <th key={index}>{name}</th>)}</tr></thead><tbody>{rows.slice(from, from + limit).map(render)}</tbody></table></div></>
}
function Facts({ items }) { return <dl className="fx-facts">{items.filter(([, value]) => value !== null && value !== undefined && value !== '').map(([name, value]) => <div key={name} className="contents"><dt>{name}</dt><dd>{value}</dd></div>)}</dl> }
const Code = ({ children }) => <span className="wb-mono [overflow-wrap:anywhere]">{children}</span>

function Flags({ row }) {
  const { t } = useI18n()
  return <>
    {row.hidden && <span className="wb-chip is-danger">{t('running, not on the list')}</span>}
    {row.terminated && <span className="wb-chip">{row.listed ? t('ended, still on the list') : t('ended')}</span>}
    {row.wow64 && <span className="wb-chip">{t('32-bit')}</span>}
  </>
}

const pageState = (t, state) => ({
  transition: t('in memory, but no longer in the working set (transition)'), prototype: t('shared page that is reached through a prototype entry, which this reader does not follow'),
  'paged-out': t('in the page file and not in this image'), empty: t('not mapped'), outside: t('the entry points outside this image'), valid: t('in memory'),
})[state] ?? state
const reasonText = (t, reason) => ({
  'write-execute': t('The region can be written and executed.'), 'changed-code': t('The region may only be read and executed, but its pages were changed after they were mapped.'),
  private: t('It is private memory: no file on disk explains the code.'), 'unusual-mapping': t('It is mapped with a protection that the loader does not use for program files.'),
  mz: t('It starts with the letters MZ, like a program file.'), prologue: t('It starts with bytes that many x86 functions start with.'),
})[reason.id] ?? reason.text

/** Bytes at a virtual address, with the place in the image file where they are. Without `process` the address is a kernel address. */
function Bytes({ source, process, name, from, size, onOffset, onTranslate, onStrings, onClose }) {
  const { t } = useI18n()
  const [offset, setOffset] = useState(0)
  useEffect(() => { setOffset(0) }, [from])
  const { value, error } = useOp('memory.region', { ...source, id: process, address: `0x${(BigInt(from) + BigInt(offset)).toString(16)}`, length: Math.min(BYTES, size - offset) })
  const first = value?.rows[0]
  return <section className="wb-card mt-3" aria-label={t('Memory at {address}', { address: from })}>
    <div className="flex items-start gap-2"><h3 className="min-w-0 flex-1 break-all">{name} · <span className="wb-mono">{from}</span></h3><button type="button" className="wb-icon-button" aria-label={t('Close')} onClick={onClose}><X size={13} /></button></div>
    <Problem>{error}</Problem>
    {!value ? !error && <Loading /> : <>
      <Pager offset={offset} limit={BYTES} total={size} onChange={setOffset} />
      {value.rows.length > 0 && <pre className="wb-pre mt-2" tabIndex={0} aria-label={t('Hexadecimal view')}>{value.rows.map(row => `${row.address}  ${row.hex.join(' ').padEnd(47)}  ${row.ascii}`).join('\n')}</pre>}
      {value.gaps.map(gap => <p key={gap.start} className="wb-note mt-2">{t('{from} to {to}: no bytes, {reason}.', { from: gap.start, to: gap.end, reason: pageState(t, gap.state) })}</p>)}
      {first && <p className="wb-note mt-2">{t('Virtual address {virtual} is at offset {physical} of the image file.', { virtual: first.address, physical: first.physical })}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {first && <button type="button" className="wb-button" onClick={() => onOffset(Number(first.physical))}>{t('Show in the Hex tab')}</button>}
        <button type="button" className="wb-button" onClick={() => onTranslate(process, `0x${(BigInt(from) + BigInt(offset)).toString(16)}`)}>{t('Translate this address')}</button>
        {onStrings && <button type="button" className="wb-button" onClick={onStrings}>{t('Strings in this region')}</button>}
      </div>
      {value.command && <div className="mt-2"><Source commands={[[value.command]]} note={t('Volatility writes the whole region into the folder "out". Create that folder first.')} /></div>}
    </>}
  </section>
}

// -- the process tree ----------------------------------------------------------------------------
/** The lines of the tree: one column per ancestor level, then the corner that leads to this row. */
function Rails({ rails, last }) {
  if (!rails.length) return null
  return <span aria-hidden="true" className="flex shrink-0">
    {rails.slice(-8).slice(1).map((goesOn, index) => <span key={index} className="relative w-4">{goesOn && <span className="absolute inset-y-0 left-[7px]" style={{ borderLeft: LINE }} />}</span>)}
    <span className="relative w-4"><span className="absolute top-0 left-[7px]" style={{ borderLeft: LINE, height: last ? 17 : '100%' }} /><span className="absolute top-[17px] left-[7px] w-2" style={{ borderTop: LINE }} /></span>
  </span>
}

function ProcessTree({ source, target, onOpen }) {
  const { t } = useI18n()
  const { value, error } = useOp('memory.tree', source)
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  return <div>
    <Source commands={[[value.command]]} note={t('The tree joins the active list and the pool scan. Volatility builds its tree from the active list alone, so processes that are not on it are missing there.')} />
    <Warnings items={value.warnings} />
    <ul aria-label={t('Process tree')}>{value.rows.map(row => <li key={row.id} aria-level={row.depth + 1} className="flex items-stretch">
      <Rails rails={row.rails} last={row.last} />
      <div className="min-w-0 flex-1 py-1">
        <div className="flex flex-wrap items-center gap-x-2">
          <button type="button" className="fx-ref" data-process={row.id} onClick={() => onOpen(row.id)}>{row.name}</button><span className="wb-mono text-xs">{row.pid}</span><Flags row={row} />
          {row.orphan && <span className="wb-note">{row.orphan === 'reused' ? t('PID {pid} belongs to a younger process now', { pid: row.ppid }) : t('parent {pid} is not in the image', { pid: row.ppid })}</span>}
          <span className="ml-auto flex items-center text-xs"><When stamp={row.created} target={target} /><Actions target={target} row={row} stamp={row.created} kind="Process started" /></span>
        </div>
        {row.command && <p className="wb-note wb-mono truncate" title={row.command}>{row.command}</p>}
      </div>
    </li>)}</ul>
    <p className="wb-note mt-3">{t('A missing parent is often normal. Windows starts Explorer, csrss and winlogon from helper processes that end at once.')}</p>
  </div>
}

function Comparison({ source, target, onOpen }) {
  const { t } = useI18n()
  const [differences, setDifferences] = useState(false)
  const { value, error } = useOp('memory.processes', source)
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  const rows = differences ? value.rows.filter(row => !row.listed || !row.scanned || row.terminated) : value.rows, yes = found => found ? <span className="is-ok">{t('yes')}</span> : <span className="is-warn">{t('no')}</span>
  return <div>
    <Source commands={[[value.commands.list, t('Active list')], [value.commands.scan, t('Pool scan')]]} note={t('The active list is what Windows itself keeps. The scan searches kernel memory for process objects and does not need the list.')} />
    <Warnings items={value.warnings} />
    <p role="status">{t('{listed} processes are on the list, the scan finds {scanned}.', value.counts)}{' '}{value.counts.hidden ? <strong className="is-danger">{t('Running, but not on the list: {hidden}.', value.counts)}</strong> : t('No running process is missing from the list.')}</p>
    <p className="wb-note mt-1">{t('A process that only the scan finds has usually ended, and its memory was not used again yet. If it has no exit time, something took it off the list.')}</p>
    <label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={differences} onChange={event => setDifferences(event.target.checked)} />{t('Only differences and ended processes')}</label>
    <Rows head={[t('Process'), 'PID', t('On the list'), t('Found by the scan'), t('State'), t('Parent'), t('Started'), t('Ended'), t('Threads'), t('Session'), t('Address'), <span key="actions" className="sr-only">{t('Actions')}</span>]} rows={rows} empty={t('No process matches.')}
      render={row => <tr key={row.id}><td className="whitespace-nowrap"><button type="button" className="fx-ref" onClick={() => onOpen(row.id)}>{row.name}</button></td><td className="wb-mono">{row.pid}</td><td>{yes(row.listed)}</td><td>{yes(row.scanned)}</td><td className={`whitespace-nowrap ${row.hidden ? 'is-danger' : ''}`}>{row.hidden ? t('running, not on the list') : row.terminated ? t('ended') : t('running')}</td><td className="whitespace-nowrap">{row.parent} <span className="wb-mono">{row.ppid}</span></td><td><When stamp={row.created} target={target} /></td><td><When stamp={row.exited} target={target} /></td><td>{row.threads}</td><td>{row.session}</td><td className="wb-mono">{row.offset}</td><td><Actions target={target} row={row} stamp={row.created} kind="Process started" /></td></tr>} />
  </div>
}

// -- one process ----------------------------------------------------------------------------------
function Start({ value, target, onOpen }) {
  const { t } = useI18n()
  const link = process => <button key={process.id} type="button" className="fx-ref mr-3" onClick={() => onOpen(process.id)}>{process.name} ({process.pid})</button>, { token, links, commands } = value
  const notes = {
    ended: t('The process has ended and Windows released its memory. What remains is the process object in kernel memory: name, PIDs, times and the full file name.'), 'kernel-only': t('This process lives in the kernel. It has no command line, no modules and no user memory.'),
    'not-resident': t('The page with the start parameters is not in the image, so the command line cannot be read.'), 'environment-missing': t('The environment block is not in the image.'),
  }
  return <div className="space-y-4">
    {value.notes.map(note => <p key={note} className="wb-note">{notes[note] ?? note}</p>)}
    <Facts items={[
      [t('Command line'), value.command && <Code>{value.command}</Code>], [t('Path'), value.path && <Code>{value.path}</Code>], [t('File of the process'), value.file && <Code>{value.file}</Code>], [t('Working directory'), value.directory && <Code>{value.directory}</Code>], [t('Window title'), value.title],
      [t('Account'), token && <><Code>{token.sid}</Code>{token.account && ` ${token.account}`}</>], [t('Integrity level'), token?.integrity], [t('Parent'), value.parent ? link(value.parent) : value.ppid ? t('PID {pid}, not in the image', { pid: value.ppid }) : null], [t('Children'), value.children.length ? value.children.map(link) : null],
      [t('Started'), value.created && <When stamp={value.created} target={target} />], [t('Ended'), value.exited && <><When stamp={value.exited} target={target} /><TimelineButton target={target} refValue={value.exit.ref} stamp={value.exited} text={value.exit.text} kind="Process ended" /></>], [t('Session'), value.session], [t('Debugger attached'), value.debugged === null ? null : value.debugged ? t('yes') : t('no')],
      [t('Process object'), <Code key="object">{value.offset}{value.physical && ` (${t('offset {offset} of the image file', { offset: value.physical })})`}</Code>], [t('Page table'), <Code key="root">{value.root}</Code>],
    ]} />
    {value.command !== null && <Source commands={[[commands.command]]} note={t('The process can change its own command line in memory. Compare it with process creation logs when you have them.')} />}
    {links && <section aria-label={t('Place on the active list')}><h3 className="text-xs font-bold">{t('Place on the active list')}</h3>
      <div className="mt-1"><Facts items={[[t('Next'), links.next ?? t('nothing readable')], [t('Previous'), links.previous ?? t('nothing readable')]]} /></div>
      <p className="wb-note mt-1">{links.nextPointsBack && links.previousPointsBack ? t('Both neighbours point back to this process, as they should.') : t('The process still points to its former neighbours, but they do not point back. The list goes past it. Windows does this when a process ends; for a running process it is a sign of tampering.')}</p></section>}
    {token && <details className="wb-step"><summary><span className="wb-step-title">{t('Groups and privileges')}</span><span className="wb-step-meta">{token.groups.length + token.privileges.length}</span></summary><div className="wb-step-body">
      <Source commands={[[commands.token, t('Groups')], [commands.privileges, t('Privileges')]]} />
      <Rows head={[t('Name'), t('Kind'), t('State')]} rows={[...token.groups.map(group => [group.sid, group.name ? `${group.sid} ${group.name}` : group.sid, t('Group'), '']), ...token.privileges.map(item => [item.name, item.name, t('Privilege'), item.enabled ? item.byDefault ? t('on') : t('on, switched on by the program') : t('off')])]} render={([key, name, kind, state]) => <tr key={key}><td className="wb-mono">{name}</td><td>{kind}</td><td>{state}</td></tr>} /></div></details>}
    {value.environment.length > 0 && <details className="wb-step"><summary><span className="wb-step-title">{t('Environment variables')}</span><span className="wb-step-meta">{value.environment.length}</span></summary><div className="wb-step-body">
      <Source commands={[[commands.environment]]} /><Rows head={[t('Name'), t('Value')]} rows={value.environment} render={(item, index) => <tr key={`${index}${item.name}`}><td className="wb-mono">{item.name}</td><td className="wb-mono break-all">{item.value}</td></tr>} /></div></details>}
  </div>
}

function Modules({ value, target }) {
  const { t } = useI18n()
  return <div><Source commands={[[value.commands.modules]]} note={t('Programs and libraries of this process. The loader keeps three lists of them; the memory regions show what is really mapped.')} />
    <Rows head={[t('Name'), t('On the loader lists'), t('Base'), t('Size'), t('Path'), t('Loaded')]} rows={value.modules} empty={t('No module can be read for this process.')} render={item => <tr key={item.base}><td>{item.name}</td><td>{item.listed ? t('yes') : <span className="is-danger">{t('no, but it is mapped')}</span>}</td><td className="wb-mono">{item.base}</td><td className="whitespace-nowrap">{formatBytes(item.size)}</td><td className="wb-mono fx-wrap">{item.path}</td><td><When stamp={item.loaded} target={target} /></td></tr>} /></div>
}

function Regions({ value, source, open, onChange, onOffset, onTranslate }) {
  const { t } = useI18n()
  const derive = useLab(state => state.derive)
  const [problem, setProblem] = useState(''), saved = useLab(state => state.derived.some(item => item.id === open.saved?.id)) ? open.saved : null, select = region => onChange({ region })
  const found = useOp('memory.malfind', { ...source, id: value.id }).value?.rows ?? [], region = value.regions.find(item => item.start === open.region)
  async function dump(item) { setProblem(''); onChange({ saved: null }); try { const { id, name, missing } = await derive('memory.dump', { ...source, id: value.id, address: item.start }); onChange({ saved: { id, name, missing } }) } catch (error) { setProblem(error.message) } }
  return <div><Source commands={[[value.commands.regions]]} note={t('Every range of addresses that the process may use, with the protection it got when it was created. Choose a start address to see the bytes.')} />
    <Problem>{problem}</Problem>
    {saved && <p role="status" className="wb-note mb-2">{t('Saved {name} as a derived item:', { name: saved.name })} <RefLink value={saved.id} />{saved.missing > 0 && ` ${t('Pages that are not in the image: {count}. They were filled with zeros.', { count: saved.missing })}`}</p>}
    {region && <Bytes key={region.start} source={source} process={value.id} name={region.file?.split('\\').pop() ?? region.protection} from={region.start} size={region.size} onOffset={onOffset} onTranslate={onTranslate} onStrings={() => onChange({ tab: 'strings', from: region.start })} onClose={() => select(null)} />}
    <Rows head={[t('Start'), t('Size'), t('Protection'), t('Content'), t('Pages in the image'), t('End'), t('Pool tag'), <span key="actions" className="sr-only">{t('Actions')}</span>]} rows={value.regions} empty={t('No region can be read for this process.')} render={item => { const hit = found.find(row => row.start === item.start); return <Fragment key={item.start}>
      <tr className={item.start === open.region ? 'fx-hit' : ''}><td className="whitespace-nowrap"><button type="button" className="fx-ref" aria-label={t('Show bytes at {address}', { address: item.start })} onClick={() => select(item.start)}>{item.start}</button></td><td className="whitespace-nowrap">{formatBytes(item.size)}</td><td className={`wb-mono ${hit ? 'is-danger' : ''}`}>{item.protection}</td><td className={`whitespace-nowrap ${item.file ? 'wb-mono' : ''}`}>{item.file ?? (item.private ? t('private memory') : t('shared memory'))}</td><td className="whitespace-nowrap">{item.pages} / {item.size / 4096}</td>
        <td className="wb-mono">{item.end}</td><td className="wb-mono">{item.tag}</td><td><button type="button" className="wb-button whitespace-nowrap" disabled={!item.pages} onClick={() => dump(item)}>{t('Save region')}</button></td></tr>
      {hit && <tr><td colSpan={8} className="is-warn">{hit.reasons.map(reason => reasonText(t, reason)).join(' ')}</td></tr>}
    </Fragment> }} /></div>
}

function Threads({ value, target }) {
  const { t } = useI18n()
  return <div><Source commands={[[value.commands.threads]]} note={t('A thread normally starts inside a program file or a library. The Volatility scan lists the threads of all processes.')} />
    <Rows head={['TID', t('Start address'), t('File at this address'), t('Started')]} rows={value.threadList} empty={t('No thread can be read for this process.')} render={item => <tr key={item.tid}><td className="wb-mono">{item.tid}</td><td className="wb-mono">{item.start}</td><td className="wb-mono fx-wrap">{item.unbacked ? <span className="is-danger">{t('no file: private memory')}</span> : item.file}</td><td><When stamp={item.created} target={target} /></td></tr>} /></div>
}

function Handles({ value }) {
  const { t } = useI18n()
  return <div><Source commands={[[value.commands.handles]]} note={t('Files, registry keys, mutexes and other objects that the process has open.')} />
    <Rows head={[t('Handle'), t('Type'), t('Name'), t('Access')]} rows={value.handles} empty={t('No handle can be read for this process.')} render={item => <tr key={item.value}><td className="wb-mono">0x{item.value.toString(16)}</td><td>{item.kind}</td><td className="wb-mono fx-wrap">{item.name}</td><td className="wb-mono">0x{(item.access ?? 0).toString(16)}</td></tr>} /></div>
}

function Strings({ value, source, open, onChange }) {
  const { t } = useI18n()
  const { from } = open, [draft, setDraft] = useState({ query: '', min: 6 }), [search, setSearch] = useState({ query: '', min: 6 })
  const { value: result, error } = useOp('memory.strings', { ...source, id: value.id, address: from, ...search })
  return <div>
    <form className="mb-2 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); setSearch({ ...draft, min: Number(draft.min) || 6 }) }}>
      <label className="wb-field min-w-0 flex-1">{t('Contains')}<input type="search" value={draft.query} onChange={event => setDraft({ ...draft, query: event.target.value })} /></label><label className="wb-field">{t('Minimum length')}<input className="w-16" inputMode="numeric" value={draft.min} onChange={event => setDraft({ ...draft, min: event.target.value })} /></label><button type="submit" className="wb-button">{t('Search')}</button>
      {from && <button type="button" className="wb-button" onClick={() => onChange({ from: null })}>{t('Search all private memory')}</button>}
    </form>
    <p className="wb-note mb-2">{from ? t('Only the region at {address} is searched.', { address: from }) : t('The private memory of the process is searched: heap, stack and other regions that belong to it alone.')}</p>
    <Problem>{error}</Problem>
    {!result ? !error && <Loading /> : <>
      <Source commands={[[result.command]]} note={result.command && t('Volatility writes the memory of the process into the folder "out", which must exist. Run a strings program on that file.')} />
      <Warnings items={result.warnings} />
      {result.indicators.length > 0 && <details className="wb-step mb-2"><summary><span className="wb-step-title">{t('Addresses, names and hashes among the strings')}</span><span className="wb-step-meta">{result.indicators.length}</span></summary><div className="wb-step-body"><Rows head={[t('Kind'), t('Value'), t('Virtual address')]} rows={result.indicators} render={item => <tr key={`${item.kind}${item.value}`}><td>{item.kind}</td><td className="wb-mono fx-wrap">{item.value}</td><td className="wb-mono">{item.addresses[0]}{item.addresses.length > 1 && ` +${item.addresses.length - 1}`}</td></tr>} /></div></details>}
      <p className="wb-note" role="status">{t('{count} strings in {size} of memory.', { count: result.total, size: formatBytes(result.searched) })}</p>
      <Rows head={[t('Text'), t('Virtual address'), t('Offset in the image'), t('Encoding')]} rows={result.strings} empty={t('No string matches.')} render={item => <tr key={`${item.address}${item.encoding}`}><td className="wb-mono fx-wrap">{item.value}</td><td className="wb-mono">{item.address}</td><td className="wb-mono">{item.physical}</td><td>{item.encoding}</td></tr>} />
    </>}
  </div>
}

function ProcessDetail({ source, target, open, onChange, onOpen, onClose, onOffset, onTranslate }) {
  const { t } = useI18n()
  const heading = useRef(null), { id, tab } = open
  const { value, error } = useOp('memory.process', { ...source, id })
  const ready = Boolean(value)
  // The row that was chosen is gone, so the keyboard continues at the heading. A viewer tab that was just chosen keeps the focus.
  useEffect(() => { if (ready && !document.activeElement?.closest('[role="tab"]')) heading.current?.focus() }, [ready])
  const back = <button type="button" className="wb-button" onClick={onClose}><ArrowLeft size={13} />{t('All processes')}</button>
  if (error) return <div>{back}<Problem>{error}</Problem></div>
  if (!value) return <div>{back}<Loading /></div>
  const shared = { value, source, target, open, onChange }
  const tabs = [['start', t('Command line')], ['modules', t('Modules'), value.modules.length], ['regions', t('Regions'), value.regions.length], ['connections', t('Connections'), value.connections.length], ['strings', t('Strings')], ['threads', t('Threads'), value.threadList.length], ['handles', t('Handles'), value.handles.length]]
  return <div>
    <div className="flex flex-wrap items-center gap-2">{back}<h2 ref={heading} tabIndex={-1} className="text-sm font-bold outline-none">{value.name} <span className="wb-mono font-normal">PID {value.pid}</span></h2><Flags row={value} /><span className="ml-auto"><Actions target={target} row={value} stamp={value.created} kind="Process started" /></span></div>
    <Warnings items={value.warnings} />
    <div className="wb-panel-tabs mt-2 !px-0" role="tablist" aria-label={t('Details of {name}', { name: value.name })}>{tabs.map(([key, label, count]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className="wb-panel-tab shrink-0" onClick={() => onChange({ tab: key })}>{label}{count !== undefined && <span className="wb-badge">{count}</span>}</button>)}</div>
    <div role="tabpanel" className="mt-3">
      {tab === 'start' && <Start {...shared} onOpen={onOpen} />}
      {tab === 'modules' && <Modules {...shared} />}
      {tab === 'regions' && <Regions {...shared} onOffset={onOffset} onTranslate={onTranslate} />}
      {tab === 'connections' && <><Source commands={[[value.commands.connections]]} note={t('Connections of this process. The Volatility scan lists the connections of all processes.')} /><ConnectionRows rows={value.connections} target={target} /></>}
      {tab === 'strings' && <Strings {...shared} />}
      {tab === 'threads' && <Threads {...shared} />}
      {tab === 'handles' && <Handles {...shared} />}
    </div>
  </div>
}

// -- the whole machine -------------------------------------------------------------------------------
function CodeRegions({ source, onOpen }) {
  const { t } = useI18n()
  const { value, error } = useOp('memory.malfind', source)
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  return <div>
    <Source commands={[[value.command]]} note={t('Memory that can be executed although no program file explains it. Older instructions call the Volatility plugin windows.malfind.')} />
    <p className="wb-banner mb-3">{t('This is a lead and not proof. Browsers, .NET, Java and other runtimes compile code while they run and keep it in the same kind of memory. Look at the content, the threads and the parent before you decide.')}</p>
    <Warnings items={value.warnings} />
    {value.rows.length === 0 && <Empty>{t('No such region was found.')}</Empty>}
    <ul className="space-y-3">{value.rows.map(row => <li key={row.id} className="wb-card">
      <div className="flex flex-wrap items-center gap-2"><strong>{row.name}</strong><span className="wb-mono text-xs">PID {row.pid}</span>{!row.listed && <span className="wb-chip is-danger">{t('process not on the list, so Volatility does not show this region')}</span>}<button type="button" className="wb-button ml-auto" onClick={() => onOpen(row.process, row.start)}>{t('Open region')}</button></div>
      <p className="wb-mono mt-1 break-all text-xs">{row.start} – {row.end} · {row.protection} · {formatBytes(row.size)}</p>
      <ul className="wb-note mt-1 list-disc pl-5">{row.reasons.map(reason => <li key={reason.id}>{reasonText(t, reason)}</li>)}</ul>
      {row.hex.length > 0 && <pre className="wb-pre mt-2" tabIndex={0} aria-label={t('Hexadecimal view')}>{row.hex.map(line => `${line.address}  ${line.hex.join(' ').padEnd(47)}  ${line.ascii}`).join('\n')}</pre>}
    </li>)}</ul>
  </div>
}

const endpoint = (host, port) => `${String(host).includes(':') ? `[${host}]` : host}:${port}`
function ConnectionRows({ rows, target, focus, onOpen }) {
  const { t } = useI18n()
  return <Rows head={[t('Process'), t('Protocol'), t('Local address'), t('Remote address'), t('State'), t('Created'), <span key="actions" className="sr-only">{t('Actions')}</span>]} rows={rows} empty={t('No connection belongs to this process.')} render={row => <tr key={row.id} className={focus && sameRef(focus, row.ref) ? 'fx-hit' : ''}>
    <td className="whitespace-nowrap">{onOpen && row.process ? <button type="button" className="fx-ref" onClick={() => onOpen(row.process)}>{row.owner}</button> : row.owner} <span className="wb-mono">{row.pid}</span>{row.hidden && <span className="is-danger block">{t('not on the process list')}</span>}</td>
    <td>{row.protocol}</td><td className="wb-mono whitespace-nowrap">{endpoint(row.local, row.localPort)}</td><td className="wb-mono whitespace-nowrap">{endpoint(row.remote, row.remotePort)}</td><td>{row.state}</td><td><When stamp={row.created} target={target} /></td><td><Actions target={target} row={row} stamp={row.created} kind="Connection created" /></td></tr>} />
}
function Connections({ source, target, focus, onOpen }) {
  const { t } = useI18n()
  const { value, error } = useOp('memory.connections', source)
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  return <div><Source commands={[[value.command]]} note={t('Connection objects found in kernel memory. Closed connections can still be there, and old ones may be missing.')} /><Warnings items={value.warnings} /><ConnectionRows rows={value.rows} target={target} focus={focus} onOpen={onOpen} /></div>
}

function KernelModules({ source, target, focus, onOffset, onTranslate }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(null)
  const { value, error } = useOp('memory.modules', source)
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  return <div><Source commands={[[value.commands.list, t('Module list')], [value.commands.scan, t('Pool scan')]]} note={t('Drivers and other parts of the kernel. A module that only the scan finds was unloaded or taken off the list. Choose a base address to see the bytes.')} /><Warnings items={value.warnings} />
    {open && <Bytes key={open.base} source={source} name={open.name} from={open.base} size={open.size} onOffset={onOffset} onTranslate={onTranslate} onClose={() => setOpen(null)} />}
    <Rows head={[t('Name'), t('On the list'), t('Base'), t('Size'), t('Path'), <span key="actions" className="sr-only">{t('Actions')}</span>]} rows={value.rows} empty={t('No kernel module was found.')} render={row => <tr key={row.id} className={focus && sameRef(focus, row.ref) ? 'fx-hit' : ''}><td>{row.name}</td><td>{row.listed ? t('yes') : <span className="is-danger">{t('no')}</span>}</td><td className="whitespace-nowrap"><button type="button" className="fx-ref" disabled={!row.size} aria-label={t('Show bytes at {address}', { address: row.base })} onClick={() => setOpen(row)}>{row.base}</button></td><td className="whitespace-nowrap">{formatBytes(row.size)}</td><td className="wb-mono whitespace-nowrap">{row.path}</td>
      <td><Actions target={target} row={row} stamp={row.loaded} kind="Kernel module" /></td></tr>} /></div>
}

/** One virtual address through the four page tables, for the course on memory internals. */
function Translation({ source, asked, onAsk, fallback, onOffset }) {
  const { t } = useI18n()
  const [draft, setDraft] = useState({ address: asked?.address ?? fallback, id: asked?.id ?? '' })
  const processes = useOp('memory.processes', source).value?.rows.filter(row => !row.terminated) ?? [], { value, error } = useOp('memory.translate', { ...source, address: asked?.address, id: asked?.id || undefined }, Boolean(asked))
  return <div>
    <p className="wb-note">{t('A virtual address is split into four table numbers and an offset. Every process has its own first table, so the same address can lead to different places in memory.')}</p>
    <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); onAsk({ ...draft, address: draft.address.trim() }) }}>
      <label className="wb-field !min-w-[13rem] flex-1">{t('Virtual address (hexadecimal)')}<input className="wb-mono" value={draft.address} onChange={event => setDraft({ ...draft, address: event.target.value })} /></label>
      <label className="wb-field min-w-0">{t('Address space')}<select className="max-w-[12rem]" value={draft.id} onChange={event => setDraft({ ...draft, id: event.target.value })}><option value="">{t('Kernel (System)')}</option>{processes.map(row => <option key={row.id} value={row.id}>{`${row.name} (${row.pid})`}</option>)}</select></label>
      <button type="submit" className="wb-button is-primary" disabled={!draft.address.trim()}>{t('Translate')}</button>
    </form>
    <Problem>{error}</Problem>
    {value && <div className="mt-3 space-y-3">
      <p role="status"><Code>{value.address}</Code> → {value.physical ? <><Code>{value.physical}</Code> <button type="button" className="wb-button ml-2" onClick={() => onOffset(Number(value.physical))}>{t('Show in the Hex tab')}</button></> : <span className="is-warn">{t('no place in this image')}</span>}<span className="wb-note block">{t('The page is {state}.', { state: pageState(t, value.state) })}{value.pageSize && ` ${t('Page size: {size}.', { size: formatBytes(value.pageSize) })}`}</span></p>
      <Rows head={[t('Part of the address'), t('Bits'), t('Value')]} rows={value.parts} render={part => <tr key={part.name}><td>{{ sign: t('sign bits'), offset: t('offset in the page') }[part.name] ?? part.name}</td><td className="wb-mono">{part.bits}</td><td className="wb-mono">0x{part.value.toString(16)} ({part.value})</td></tr>} />
      <p className="wb-note">{t('The walk starts at the page table {root} of this address space.', { root: value.root })}</p>
      <Rows head={[t('Table'), t('Number'), t('Entry at'), t('Stored value'), t('Flags'), t('Leads to')]} rows={value.steps} render={step => <tr key={step.level}><td>{step.level}</td><td className="wb-mono">0x{step.index.toString(16)}</td><td className="whitespace-nowrap"><button type="button" className="fx-ref" onClick={() => onOffset(Number(step.entry))}>{step.entry}</button></td><td className="wb-mono">{step.value}</td><td className="whitespace-nowrap">{step.flags.join(', ')}</td><td className="wb-mono">{step.next ?? (step.pageFile !== undefined ? t('page file {file}, offset {offset}', { file: step.pageFile, offset: step.pageFileOffset }) : pageState(t, step.state))}</td></tr>} />
      <Source commands={[[value.command]]} note={t('memmap lists every page of the address space: look for the row that contains the address.')} />
    </div>}
  </div>
}

/** The symbol file is found by its content. When that fails, the learner can name it, for example inside an archive, or go back to the search. */
function SymbolFile({ problem, current, onUse }) {
  const { t } = useI18n()
  const [draft, setDraft] = useState(current)
  return <div><Problem>{problem}</Problem><p className="wb-note">{t('The image does not say where its structures keep their fields. The symbol file of exactly this kernel build does.')}</p>
    <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); onUse(draft.trim()) }}><label className="wb-field min-w-0 flex-1">{t('Reference of the symbol file')}<input className="wb-mono" value={draft} placeholder="EV-002" onChange={event => setDraft(event.target.value)} /></label><button type="submit" className="wb-button">{t('Use this file')}</button>{current && <button type="button" className="wb-button" onClick={() => { setDraft(''); onUse('') }}>{t('Search the evidence again')}</button>}</form></div>
}

export default function MemoryView({ target, focus = null, onOffset }) {
  const { t } = useI18n()
  const [place, change] = usePlace(target), { mode, open, asked, symbols } = place
  const list = useRef(null), left = useRef(null), source = symbols ? { ref: target, symbols } : { ref: target }
  const { value: info, error } = useOp('memory.info', source)
  const show = (id, region = null) => change({ open: { id, region, tab: region ? 'regions' : 'start', from: null, saved: null } })
  // A record that was opened from a bookmark, the timeline or an answer is shown here as well, once.
  useEffect(() => {
    if (focus === place.focus) return
    const [kind, number] = (parseRef(focus)?.record ?? '').split('/')
    change({ focus })
    if (kind === 'process' || kind === 'exit') show(`process/${number}`)
    else if (kind === 'connection' || kind === 'module') change({ open: null, mode: `${kind}s` })
  })
  // Back in the list, the keyboard continues at the process that was open.
  useEffect(() => { if (!open && left.current) { list.current?.querySelector(`[data-process="${left.current}"]`)?.focus(); left.current = null } }, [open])
  const close = () => { left.current = open.id; change({ open: null }) }
  const translate = (id, address) => change({ open: null, mode: 'translate', asked: { id: id ?? '', address } })
  const symbolFile = problem => <SymbolFile problem={problem} current={symbols} onUse={value => change({ symbols: value })} />
  if (error) return symbols ? symbolFile(error) : <Problem>{error}</Problem>
  if (!info) return <Loading />
  const { kernel, system } = info
  const facts = <Facts items={[[t('Windows version'), `${system.version}, build ${system.build}`], [t('Build string'), system.lab && <Code>{system.lab}</Code>], [t('Memory captured'), system.time && <When stamp={system.time} target={target} />], [t('System started'), system.booted && <When stamp={system.booted} target={target} />], [t('Processors'), system.processors], [t('Kernel base'), <Code key="base">{kernel.base}</Code>], [kernel.dtbOwner ? t('Kernel page table') : t('A page table that maps the kernel'), <Code key="table">{kernel.dtb}</Code>], [t('Symbol file'), info.symbols ? <><Code>{info.symbols.name}</Code> ({info.symbols.ref})</> : <Code>{kernel.pdb} {kernel.guid} {kernel.age}</Code>]]} />
  if (info.problem) return <div className="space-y-4">{symbolFile(info.problem)}{facts}<Warnings items={info.warnings} /></div>
  const modes = [['tree', t('Process tree')], ['compare', t('List and scan')], ['code', t('Code without a file')], ['connections', t('Connections')], ['modules', t('Kernel modules')], ['translate', t('Address translation')]]
  return <div>
    <details className="wb-step mb-3"><summary><span className="wb-step-title">{t('Windows {version}, build {build}: {count} processes', { version: system.version, build: system.lab ?? system.build, count: info.counts.processes })}</span></summary><div className="wb-step-body">{facts}<div className="mt-2"><Source commands={[[info.command]]} /></div></div></details>
    {open && <ProcessDetail key={open.id} source={source} target={target} open={open} onChange={patch => change(now => ({ open: now.open && { ...now.open, ...patch } }))} onOpen={show} onClose={close} onOffset={onOffset} onTranslate={translate} />}
    <div ref={list} hidden={Boolean(open)}>
      <div className="wb-switch mb-3 !px-0" role="tablist" aria-label={t('Views of the memory image')}>{modes.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={mode === key} onClick={() => change({ mode: key })}>{label}</button>)}</div>
      <div role="tabpanel">
        {mode === 'tree' && <ProcessTree source={source} target={target} onOpen={show} />}
        {mode === 'compare' && <Comparison source={source} target={target} onOpen={show} />}
        {mode === 'code' && <CodeRegions source={source} onOpen={show} />}
        {mode === 'connections' && <Connections source={source} target={target} focus={focus} onOpen={show} />}
        {mode === 'modules' && <KernelModules source={source} target={target} focus={focus} onOffset={onOffset} onTranslate={translate} />}
        {mode === 'translate' && <Translation key={`${asked?.id} ${asked?.address}`} source={source} asked={asked} onAsk={value => change({ asked: value })} fallback={kernel.base} onOffset={onOffset} />}
      </div>
    </div>
  </div>
}
