/**
 * A program file, taken apart: headers, sections, imports, resources, code, a comparison with another file, and YARA rules.
 * The data comes from formats/binaries.js, which only reads bytes. Nothing here starts a program; the trace is a calculation.
 * The report of a sandbox run has its own view at the end of this file.
 */
import { useEffect, useId, useRef, useState } from 'react'
import { Binary, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, PackageOpen, X } from 'lucide-react'
import { create } from 'zustand'
import { useI18n } from '../../../../i18n/index.jsx'
import { parseRef } from '../../../../engine/forensics/refs.js'
import CodeEditor from '../../../sandbox/ide/CodeEditor.jsx'
import { useLab } from '../store.js'
import { useOp } from '../useOp.js'
import { BookmarkButton, CopyValue, Empty, Loading, Pager, Problem, RefLink, Stamp, Warnings, formatBytes, hexOffset } from '../parts.jsx'

const EXAMPLE = `rule example_address_or_path : example
{
  meta:
    description = "A program file with a host name or a Windows path"
  strings:
    $host = /[a-z0-9-]{2,30}\\.example/ ascii wide
    $path = "C:\\\\" ascii wide
  condition:
    (uint16(0) == 0x5A4D or uint32(0) == 0x464C457F) and any of them
}
`
const PARTS = { section: 'sections', segment: 'sections', library: 'imports', import: 'imports', 'delay-import': 'imports', export: 'imports', resource: 'data', version: 'data', debug: 'data', rich: 'data', note: 'data', comment: 'data', certificate: 'data', overlay: 'data', function: 'code' }
const modeOf = record => PARTS[record?.split('/')[0]] ?? 'summary'
const hexNumber = value => `0x${value.toString(16)}`
const nameOf = item => item.name ?? `#${item.ordinal}`

// -- where the learner is ------------------------------------------------------------------------
/** The workbench unmounts this view when another tab opens or when the list of evidence changes, so the place is kept here. */
const usePlaces = create(() => ({}))
const START = { mode: 'summary', focus: null, hit: null, where: null, view: 'listing', args: {}, trace: null, step: 0, other: '', comparison: null, bytes: null, saved: null }
const START_RULES = { source: EXAMPLE, all: false, inside: false, result: null, scanned: '', problem: '' }
function usePlace(name, start) {
  const key = `${useLab(state => state.manifest.id)} ${name}`, place = usePlaces(state => state[key]) ?? start
  return [place, patch => usePlaces.setState(state => ({ [key]: { ...(state[key] ?? start), ...patch } }))]
}

// -- shared parts --------------------------------------------------------------------------------
const Code = ({ children }) => <span className="wb-mono [overflow-wrap:anywhere]">{children}</span>
function Part({ title, note, children }) { const id = useId(); return <section aria-labelledby={id}><h3 id={id} className="text-xs font-bold">{title}</h3>{note && <p className="wb-note mt-1">{note}</p>}<div className="mt-2">{children}</div></section> }
function Facts({ items }) { return <dl className="fx-facts">{items.filter(([, value]) => value !== null && value !== undefined && value !== '').map(([name, value]) => <div key={name} className="contents"><dt>{name}</dt><dd>{value}</dd></div>)}</dl> }
function Offset({ value, onOffset }) { const { t } = useI18n(); return value === null || value === undefined ? null : <button type="button" className="fx-ref whitespace-nowrap" title={t('Show in the Hex tab')} onClick={() => onOffset(value)}>{hexOffset(value)}</button> }
function Copyable({ value, label }) { return value ? <span className="-my-1 inline-flex max-w-full items-center"><Code>{value}</Code><CopyValue value={value} label={label} /></span> : null }
function Hash({ value }) { return value ? <span className="inline-flex items-center"><span className="wb-mono" title={value}>{value.slice(0, 8)}…</span><CopyValue value={value} label="SHA-256" /></span> : null }
function Entropy({ value }) { return value === null || value === undefined ? null : <span className="flex items-center gap-2"><span aria-hidden="true" className="wb-meter w-16 shrink-0"><span style={{ width: `${value / 8 * 100}%` }} /></span><span className="wb-mono">{value.toFixed(2)}</span></span> }

/**
 * `columns` are `[heading, render, className]`. On a phone every row becomes a list of labelled lines, so that nothing has to be
 * scrolled sideways. `hit` is the record to show and mark.
 */
function Table({ label, columns, rows, hit = null, limit = 100, empty = null }) {
  const at = hit ? rows.findIndex(row => row.record === hit) : -1, page = at < 0 ? null : Math.floor(at / limit) * limit
  const [offset, setOffset] = useState(page ?? 0), marked = useRef(null), from = offset < rows.length ? offset : 0
  useEffect(() => { if (page !== null) setOffset(page) }, [page])
  useEffect(() => { marked.current?.scrollIntoView?.({ block: 'center' }) }, [hit])
  if (!rows.length) return empty && <Empty>{empty}</Empty>
  return <><Pager offset={from} limit={limit} total={rows.length} onChange={setOffset} />
    <div className="relative overflow-x-auto"><table role="table" aria-label={label} className="wb-table sm:[&_td]:!px-1.5 sm:[&_th]:!px-1.5">
      <thead role="rowgroup" className="max-sm:sr-only"><tr role="row">{columns.map(([name], index) => <th key={index} role="columnheader" scope="col">{name}</th>)}</tr></thead>
      <tbody role="rowgroup">{rows.slice(from, from + limit).map((row, index) => { const found = index + from === at; return <tr key={row.record ?? index} ref={found ? marked : null} role="row" className={`max-sm:block max-sm:border-b max-sm:border-[color:var(--wb-border)] max-sm:py-2 ${found ? 'fx-hit' : ''}`}>{columns.map(([name, render, className = ''], n) => {
        const content = render(row)
        return <td key={n} role="cell" className={`max-sm:gap-2 max-sm:!border-0 max-sm:!px-0 max-sm:!py-0.5 ${content === null || content === undefined || content === '' ? 'max-sm:hidden' : 'max-sm:flex'} ${className}`}><span aria-hidden="true" className="wb-note w-28 shrink-0 sm:hidden">{name}</span><span className="min-w-0 max-sm:flex-1">{content}</span></td>
      })}</tr> })}</tbody>
    </table></div></>
}

/** Bookmark a part, read its bytes, or take it out of the file as a derived artifact. */
function Actions({ target, row, label, change }) {
  const { t } = useI18n(), derive = useLab(state => state.derive)
  const inFile = row.offset !== null && row.offset !== undefined && row.size > 0, extractable = inFile && /^(?:section|segment|resource|overlay|certificate)\//.test(row.record)
  async function save() { try { change({ saved: await derive('program.extract', { ref: target, part: row.record }) }) } catch (error) { change({ saved: { problem: error.message } }) } }
  return <span className="inline-flex whitespace-nowrap">
    <BookmarkButton compact refValue={`${target}#${row.record}`} label={label} />
    {inFile && <button type="button" className="wb-icon-button" aria-label={t('Read the bytes of {name}', { name: label })} title={t('Read the bytes')} onClick={() => change({ bytes: { name: label, offset: row.offset, size: Math.min(row.size, 4096), steps: [] } })}><Binary size={14} /></button>}
    {extractable && <button type="button" className="wb-icon-button" aria-label={t('Extract {name} as a derived artifact', { name: label })} title={t('Extract as a derived artifact')} onClick={save}><PackageOpen size={14} /></button>}
  </span>
}

/** Bytes of one place in the file with repeatable steps. This is how an encoded configuration block is read by hand. */
function Bytes({ target, bytes, change, onOffset }) {
  const { t } = useI18n(), { name, offset, size, steps } = bytes, set = patch => change({ bytes: { ...bytes, ...patch } })
  const [draft, setDraft] = useState({ offset: hexNumber(offset), size: String(size), key: '' }), [problem, setProblem] = useState(''), box = useRef(null)
  const { value, error } = useOp('code.decode', { ref: target, offset, length: size, steps })
  const labels = { xor: t('XOR with a key'), base64: t('From Base64'), hex: t('From hexadecimal'), utf16: t('UTF-16LE to text'), zlib: t('Decompress zlib'), gzip: t('Decompress gzip'), reverse: t('Reverse bytes') }
  useEffect(() => { setDraft(now => ({ ...now, offset: hexNumber(offset), size: String(size) })) }, [offset, size])
  useEffect(() => { box.current?.scrollIntoView?.({ block: 'nearest' }) }, [name, offset])
  function move(event) {
    event.preventDefault()
    const from = Number(draft.offset.trim()), length = Number(draft.size.trim()), valid = [from, length].every(item => Number.isSafeInteger(item) && item >= 0) && draft.offset.trim() && length > 0
    setProblem(valid ? '' : t('Write an offset such as 0x5c0 and a length such as 73.'))
    if (valid) set({ offset: from, size: length, name: from === offset ? name : '' })
  }
  const rows = (value?.hex.slice(0, 1024).match(/.{1,32}/g) ?? []).map(line => { const pairs = line.match(/../g); return `${pairs.join(' ').padEnd(47)}  ${pairs.map(pair => { const code = parseInt(pair, 16); return code >= 32 && code < 127 ? String.fromCharCode(code) : '.' }).join('')}` })
  return <section ref={box} className="wb-card mt-4" aria-label={t('Bytes at {offset}', { offset: hexNumber(offset) })}>
    <div className="flex items-start gap-2"><h3 className="min-w-0 flex-1 break-words">{t('Bytes')}{name && ` · ${name}`} · <Offset value={offset} onOffset={onOffset} /></h3><button type="button" className="wb-icon-button" aria-label={t('Close')} onClick={() => change({ bytes: null })}><X size={13} /></button></div>
    <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={move}>
      <label className="wb-field">{t('File offset')}<input className="wb-mono w-28" value={draft.offset} onChange={event => setDraft({ ...draft, offset: event.target.value })} /></label>
      <label className="wb-field">{t('Length in bytes')}<input className="wb-mono w-24" inputMode="numeric" value={draft.size} onChange={event => setDraft({ ...draft, size: event.target.value })} /></label>
      <button type="submit" className="wb-button">{t('Read')}</button>
    </form>
    <Problem>{problem}</Problem>
    <p className="wb-note mt-3">{t('Add steps in the order in which they undo the encoding. Write the steps in your notes, so that the result can be repeated.')}</p>
    <form className="mt-1 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); if (draft.key.trim()) set({ steps: [...steps, { id: 'xor', key: draft.key.trim() }] }) }}>
      <label className="wb-field">{t('Key in hexadecimal')}<input className="wb-mono w-36" placeholder="4b 1e" value={draft.key} onChange={event => setDraft({ ...draft, key: event.target.value })} /></label>
      <button type="submit" className="wb-button" disabled={!draft.key.trim()}>+ {labels.xor}</button>
      {Object.entries(labels).filter(([id]) => id !== 'xor').map(([id, label]) => <button key={id} type="button" className="wb-button" onClick={() => set({ steps: [...steps, id] })}>+ {label}</button>)}
    </form>
    {steps.length > 0 && <ol className="mt-2 flex flex-wrap gap-2">{steps.map((step, index) => <li key={index}><button type="button" className="wb-chip is-accent" title={t('Remove step')} onClick={() => set({ steps: steps.filter((_, at) => at !== index) })}>{index + 1}. {labels[step.id ?? step]} {step.key} ×</button></li>)}</ol>}
    <Problem>{error}</Problem>
    {value && <>
      <p role="status" className="wb-note mt-2">{t('{percent} % of the {size} resulting bytes are readable characters.', { percent: Math.floor(value.readable * 100), size: value.size })}</p>
      <pre className="wb-pre mt-1 !whitespace-pre-wrap break-all" tabIndex={0} aria-label={t('Result as text')}>{value.text}</pre>
      <details className="wb-step mt-2"><summary><span className="wb-step-title">{t('Result in hexadecimal')}</span></summary><pre className="wb-pre m-2" tabIndex={0} aria-label={t('Result in hexadecimal')}>{rows.join('\n')}</pre></details>
    </>}
  </section>
}

// -- summary -------------------------------------------------------------------------------------
/** The sentences of formats/binaries-observe.js. They stand here as literals, so that every language has them. */
const observationText = (t, { id, text, values: v }) => ({
  'section-entropy': () => t('Section {name} has an entropy of {entropy} out of 8. Compressed or encrypted data looks like this. Images and other compressed resources do too.', v),
  'section-writable-code': () => t('Section {name} can be written and executed. Compilers normally keep these two permissions apart.', v),
  'section-empty-code': () => t('Section {name} can be executed but has no bytes in the file. Its content can appear only while the program runs.', v),
  'section-names': () => t('These section names are not common: {names}. Compilers, installers and packers can all choose their own names.', v),
  'entry-none': () => t('The file names no entry point. This is normal for libraries that only hold resources and for object files.'),
  'entry-outside': () => t('The entry point {address} is not inside any section.', v),
  'entry-section': () => t('The entry point is in section {name}. Most compilers put it in {usual}.', v),
  'imports-none': () => t('The program lists no imported functions.'),
  'imports-few': () => t('The import table lists only {count} functions. A program can be this small, or it can look up more functions while it runs.', v),
  'imports-lookup': () => t('The program imports {names}. With them it can find functions by name while it runs, so the import table may not show everything. Many ordinary programs do this.', v),
  'checksum-zero': () => t('The header checksum is zero. Windows needs it only for drivers and some system files, and many linkers leave it empty.'),
  'checksum-different': () => t('The stored checksum {stored} is not the calculated checksum {calculated}. The file changed after linking, or its linker stored a wrong value.', v),
  'time-later': () => t('The header time {time} is later than the acquisition of the evidence at {acquired}. So it does not show when the program was linked.', v),
  'time-zero': () => t('The header time is zero. The file does not say when it was linked.'),
  'time-hash': () => t('The file is marked as a reproducible build. Its header time field {value} holds a hash, not a time.', v),
  'time-spread': () => t('The times inside the file do not agree. The earliest is {first} ({firstPlace}), the latest is {last} ({lastPlace}).', v),
  overlay: () => t('{size} bytes follow the last section. Windows and Linux do not load them. Installers and self-extracting archives keep their data there.', v),
  certificate: () => t('The file has a certificate table. This lab does not verify signatures, so the table alone says nothing about the publisher.'),
  'certificate-format': () => t('The certificate table does not contain a signature in the usual format.'),
  'name-different': () => t('The version information gives the original file name {original}, but this file is called {name}. Files are often renamed, for example by an installer.', v),
  'version-none': () => t('The file has no version information. Many small tools have none.'),
  'rich-different': () => t('The checksum of the Rich header does not match. The first bytes of the file changed after linking, or the header was copied from another file.'),
  tls: () => t('The file names {count} TLS callbacks. Windows runs them before the entry point.', v),
  dotnet: () => t('This is a .NET program. Its logic is stored as CIL, which the code view does not read.'),
  'elf-time': () => t('ELF files have no field for a build time. Use file system times and logs to date this file.'),
  'elf-stripped': () => t('The full symbol table was removed, so function names are missing. Release builds often do this.'),
  'elf-static': () => t('The program is statically linked. Library code is part of the file, and there is no list of imported functions.'),
  'elf-stack': () => t('The file asks for an executable stack.'),
  'elf-path': () => t('The program looks for libraries in {path} before the system folders.', v),
  'elf-sections': () => t('The file has no section table. The segments still show what is loaded.'),
})[id]?.() ?? text

function Summary({ target, file, place, change, onOffset }) {
  const { t } = useI18n(), pe = file.format === 'pe', { header, checksum, entry } = file, hit = place.hit
  const kind = pe ? file.dll ? t('library (DLL)') : t('program') : { EXEC: t('program at a fixed address'), DYN: t('program or library that can be loaded anywhere'), REL: t('object file'), CORE: t('memory dump of a process') }[file.type] ?? file.type
  const facts = [
    [t('Format'), pe ? `PE${file.bits === 64 ? '32+' : '32'} · ${file.bits}-bit` : `ELF · ${file.bits}-bit · ${file.order === 'little' ? t('little-endian') : t('big-endian')}`], [t('Kind'), kind], [t('Processor'), file.machine], [t('Subsystem'), file.subsystem], ['ABI', file.abi],
    [t('Entry point'), entry && <span className="flex flex-wrap items-center gap-x-3"><Code>{entry.address}</Code>{entry.section && <span>{entry.section}</span>}<Offset value={entry.offset} onOffset={onOffset} /><button type="button" className="fx-ref" onClick={() => change({ mode: 'code', where: { rva: entry.rva }, trace: null })}>{t('Open the code')}</button></span>],
    [t('Image base'), <Code key="base">{file.imageBase}</Code>],
    [t('Header time'), pe && (file.reproducible ? t('{value}, the hash of a reproducible build', { value: hexNumber(header.TimeDateStamp) }) : file.stamp ? <><Stamp ms={file.stamp.ms} /> <span className="wb-note">{t('written by the linker, can be set to any value')}</span></> : t('zero'))],
    [t('Checksum'), pe && (checksum.stored === checksum.calculated ? t('{value}, matches the calculated value', { value: hexNumber(checksum.stored) }) : t('stored {stored}, calculated {calculated}', { stored: hexNumber(checksum.stored), calculated: hexNumber(checksum.calculated) }))],
    [t('Import hash'), file.imphash && <Copyable value={file.imphash} label={t('Import hash')} />],
    [t('Rich header hash'), file.rich && <Copyable value={file.rich.hash} label={t('Rich header hash')} />],
    [t('Linker version'), pe && `${header.MajorLinkerVersion}.${header.MinorLinkerVersion}`], [t('Header flags'), pe && <Code key="flags">{[...file.fileFlags, ...file.dllFlags].join(' ')}</Code>],
    [t('Build ID'), file.buildId && <Copyable value={file.buildId} label={t('Build ID')} />], [t('Compiler comment'), file.comment?.join(' · ')], [t('Symbols'), !pe && (file.stripped ? t('removed') : file.symbolCount)],
  ].filter(([, value]) => value)
  return <div className="space-y-5">
    <Part title={t('Header')}><Facts items={facts} /></Part>
    <Part title={t('Observations')} note={t('Each line says what the file contains and what that can mean. None of them decides whether the program is harmful.')}>
      {file.observations.length ? <ul className="space-y-2">{file.observations.map(item => <li key={`${item.id}${item.part ?? ''}`} className="fx-event flex items-start gap-2 text-xs leading-relaxed"><p className="min-w-0 flex-1 break-words">{observationText(t, item)}</p>{item.part && <span className="flex shrink-0 items-center gap-1"><button type="button" className="fx-ref" onClick={() => change({ mode: modeOf(item.part), hit: item.part })}>{t('Show')}</button><BookmarkButton compact refValue={`${target}#${item.part}`} label={`${file.name} ${item.part}`} /></span>}</li>)}</ul> : <Empty>{t('No observation. That does not prove that the file is harmless.')}</Empty>}
    </Part>
    <details className="wb-step" open={/^(?:header|time)\//.test(hit ?? '')}><summary><span className="wb-step-title">{t('All header fields')}</span><span className="wb-step-meta">{file.fields.length}</span></summary><div className="wb-step-body">
      <Table label={t('All header fields')} rows={file.fields} hit={hit?.startsWith('time/') ? 'header/TimeDateStamp' : hit} columns={[[t('Field'), row => <Code>{row.name}</Code>], [t('Value'), row => <Code>{String(row.value)}</Code>], [t('Hexadecimal'), row => typeof row.value === 'number' ? <Code>{hexNumber(row.value)}</Code> : null], [t('Offset'), row => <Offset value={row.offset} onOffset={onOffset} />], [t('Header'), row => row.group], [t('Actions'), row => <Actions target={target} row={{ ...row, size: 0 }} label={row.name} change={change} />]]} />
    </div></details>
  </div>
}

// -- sections, imports, resources ----------------------------------------------------------------
function Sections({ target, file, place, change, onOffset }) {
  const { t } = useI18n(), pe = file.format === 'pe', rows = pe ? file.sections : file.sections.filter(item => item.type !== 'NULL')
  const kinds = { code: t('code'), 'initialized data': t('initialized data'), 'uninitialized data': t('uninitialized data'), discardable: t('discardable'), 'not cached': t('not cached'), 'not paged': t('not paged'), shared: t('shared') }
  const hash = row => row.size ? <Hash value={row.sha256} /> : null, actions = row => <Actions target={target} row={row} label={row.name || row.record} change={change} />
  return <div className="space-y-5">
    <Part title={t('Sections')} note={t('Entropy measures how evenly byte values are spread, from 0 to 8. Text and code are often between 4 and 6.5. Compressed and encrypted data comes close to 8.')}>
      <Table label={t('Sections')} rows={rows} hit={place.hit} empty={t('The file has no section table.')} columns={[
        [t('Name'), row => <><strong className="wb-mono">{row.name}</strong><span className="wb-note block !text-[11px]">{pe ? row.kinds.map(item => kinds[item] ?? item).join(', ') : row.type}</span></>], [t('Rights'), row => <Code>{row.flags}</Code>], [t('Entropy'), row => row.size ? <Entropy value={row.entropy} /> : null], [t('Size in the file'), row => formatBytes(row.size)], [t('Size in memory'), row => formatBytes(Number(row.virtualSize))],
        [t('Address'), row => row.rva === null ? null : <Code>{pe ? hexNumber(row.rva) : row.address}</Code>], [t('Offset'), row => row.size ? <Offset value={row.offset} onOffset={onOffset} /> : null], ['SHA-256', hash], [t('Actions'), actions],
      ]} />
      <p className="wb-note mt-2">{pe ? t('Rights: r is read, w is write, x is execute. Addresses are relative to the image base {base}.', { base: file.imageBase }) : t('Rights: r is read, w is write, x is execute.')}</p>
    </Part>
    {!pe && <Part title={t('Segments')} note={t('The system loads segments. Sections are for the linker and for analysis tools.')}>
      <Table label={t('Segments')} rows={file.segments} hit={place.hit} columns={[[t('Type'), row => <Code>{row.type}</Code>], [t('Rights'), row => <Code>{row.flags}</Code>], [t('Address'), row => <Code>{row.address}</Code>], [t('Size in the file'), row => formatBytes(row.fileSize)], [t('Size in memory'), row => formatBytes(Number(row.size))], [t('Offset'), row => <Offset value={row.offset} onOffset={onOffset} />], [t('Actions'), row => <Actions target={target} row={{ ...row, size: row.fileSize }} label={`${row.type} ${row.index}`} change={change} />]]} />
    </Part>}
  </div>
}

function Imports({ target, file, place, change, onOffset }) {
  const { t } = useI18n(), [filter, setFilter] = useState(''), pe = file.format === 'pe', wanted = filter.trim().toLowerCase()
  const exports = pe ? file.exports?.functions ?? [] : file.exports, imports = file.imports.filter(item => !wanted || `${item.dll ?? ''}!${nameOf(item)} ${item.known ?? ''}`.toLowerCase().includes(wanted))
  const calls = new Map(); for (const item of file.imports) if (item.dll) calls.set(item.dll, (calls.get(item.dll) ?? 0) + 1)
  return <div className="space-y-5">
    <Part title={t('Libraries')}>{file.libraries.length ? <ul className="flex flex-wrap gap-2">{file.libraries.map(item => <li key={item.record}><button type="button" aria-pressed={filter === item.name} className={`wb-chip ${filter === item.name ? 'is-accent' : ''}`} onClick={() => setFilter(filter === item.name ? '' : item.name)}>{item.name}{calls.has(item.name) && ` · ${calls.get(item.name)}`}{item.delay && ` · ${t('delay-loaded')}`}{item.bound && ` · ${t('bound')}`}</button></li>)}</ul> : <Empty>{t('The file names no libraries.')}</Empty>}</Part>
    <Part title={t('Imported functions')} note={t('An import shows what a program can call. It does not show that the program calls it.')}>
      {file.imports.length > 8 && <label className="wb-field mb-2 max-w-xs">{t('Filter by name or library')}<input value={filter} onChange={event => setFilter(event.target.value)} placeholder="CreateFile" /></label>}
      <Table label={t('Imported functions')} rows={imports} hit={place.hit} empty={file.imports.length ? t('No function matches the filter.') : t('The file lists no imported functions.')} columns={[[t('Function'), row => <Code>{nameOf(row)}{row.known && ` (${row.known})`}</Code>], [t('Library'), row => row.dll ?? ''], [t('Loading'), row => row.delay ? t('delay-loaded') : ''], [t('Slot'), row => row.thunk === undefined || row.thunk === null ? null : <Code>{hexNumber(row.thunk)}</Code>], [t('Offset'), row => <Offset value={row.offset} onOffset={onOffset} />], [t('Actions'), row => <Actions target={target} row={{ ...row, size: 0 }} label={`${row.dll ? `${row.dll}!` : ''}${nameOf(row)}`} change={change} />]]} />
    </Part>
    <Part title={t('Exported functions')}>
      {pe && file.exports && <p className="wb-note mb-2">{t('The library calls itself {name}.', { name: file.exports.name })}</p>}
      <Table label={t('Exported functions')} rows={exports} hit={place.hit} empty={t('The file exports no functions.')} columns={[[t('Function'), row => <Code>{nameOf(row)}</Code>], ...pe ? [[t('Ordinal'), row => row.ordinal], [t('Forwarded to'), row => row.forwarder ? <Code>{row.forwarder}</Code> : '']] : [[t('Type'), row => row.type]], [t('Address'), row => row.rva === null ? null : <Code>{hexNumber(row.rva)}</Code>], ['', row => file.machine === 'x86-64' && !row.forwarder && row.rva !== null && (pe || row.type === 'FUNC') ? <button type="button" className="fx-ref" onClick={() => change({ mode: 'code', where: { rva: row.rva }, trace: null })}>{t('Open the code')}</button> : null], [t('Actions'), row => <Actions target={target} row={{ ...row, size: 0 }} label={nameOf(row)} change={change} />]]} />
    </Part>
  </div>
}

function Resources({ target, file, place, change, onOffset }) {
  const { t } = useI18n(), pe = file.format === 'pe', { version, rich, pdb } = file, act = (row, label) => <Actions target={target} row={row} label={label} change={change} />
  const overlay = <Part title={t('Data after the last section')} note={t('The system does not load these bytes with the program. The program can still read them from its own file.')}><Table label={t('Data after the last section')} rows={file.overlay} hit={place.hit} empty={t('Nothing follows the last section.')} columns={[[t('Offset'), row => <Offset value={row.offset} onOffset={onOffset} />], [t('Size'), row => formatBytes(row.size)], [t('Entropy'), row => <Entropy value={row.entropy} />], ['SHA-256', row => <Hash value={row.sha256} />], [t('Actions'), row => act(row, t('Data after the last section'))]]} /></Part>
  if (!pe) return <div className="space-y-5">
    <Part title={t('Build notes')}><Facts items={[[t('Build ID'), file.buildId && <Code>{file.buildId}</Code>], [t('Go build ID'), file.goBuildId && <Code>{file.goBuildId}</Code>], [t('Compiler comment'), file.comment.join(' · ')], [t('Kernel version'), file.kernel], [t('Loader'), file.interpreter && <Code>{file.interpreter}</Code>], [t('Library name'), file.soname], [t('Library folders'), file.paths.length ? <Code>{file.paths.join(', ')}</Code> : null]]} />{!file.buildId && !file.comment.length && <Empty>{t('The file has no build notes.')}</Empty>}</Part>
    {overlay}
  </div>
  return <div className="space-y-5">
    <Part title={t('Version information')} note={t('The author of a program can write anything here. A company name is a claim and not a signature.')}>
      <Table label={t('Version information')} rows={version?.strings ?? []} hit={place.hit} empty={t('The file has no version information.')} columns={[[t('Name'), row => <Code>{row.name}</Code>], [t('Value'), row => <span className="break-words">{row.value}</span>], [t('Actions'), row => act({ ...row, size: 0 }, `${row.name}: ${row.value}`)]]} />
      {version?.fixed && <p className="wb-note mt-2">{t('Numeric file version {file}, product version {product}.', { file: version.fixed.fileVersion, product: version.fixed.productVersion })}</p>}
    </Part>
    <Part title={t('Resources')}><Table label={t('Resources')} rows={file.resources} hit={place.hit} empty={t('The file has no resources.')} columns={[[t('Type'), row => <Code>{row.type}</Code>], [t('Name'), row => <Code>{row.name}</Code>], [t('Language'), row => row.locale ? `${row.locale} (${row.language})` : row.language], [t('Size'), row => formatBytes(row.size)], [t('Entropy'), row => <Entropy value={row.entropy} />], [t('Offset'), row => <Offset value={row.offset} onOffset={onOffset} />], ['SHA-256', row => <Hash value={row.sha256} />], [t('Actions'), row => act(row, `${row.type} ${row.name}`)]]} />
      {file.manifest && <details className="wb-step mt-2"><summary><span className="wb-step-title">{t('Manifest')}</span></summary><pre className="wb-pre m-2 !whitespace-pre-wrap" tabIndex={0} aria-label={t('Manifest')}>{file.manifest}</pre></details>}</Part>
    <Part title={t('Debug data')} note={pdb ? t('The path was valid on the computer that built the program. It can name a user, a project or a folder.') : null}>
      {pdb && <Facts items={[[t('Symbol file path'), <span key="path" className="flex flex-wrap items-center gap-x-2"><Code>{pdb.path}</Code>{act({ ...pdb, size: 0 }, pdb.path)}</span>], ['GUID', pdb.guid && <Code>{pdb.guid}</Code>], [t('Age'), pdb.age]]} />}
      <Table label={t('Debug data')} rows={file.debug} empty={t('The file has no debug data.')} columns={[[t('Type'), row => <Code>{row.type}</Code>], [t('Time'), row => file.reproducible || !row.time ? null : <Stamp ms={row.time.ms} />], [t('Size'), row => formatBytes(row.size)], [t('Offset'), row => <Offset value={row.offset} onOffset={onOffset} />]]} />
    </Part>
    {rich && <Part title={t('Rich header')} note={t('Microsoft linkers list the tools that made the object files. Product and build numbers point to a Visual Studio version.')}>
      <p className="mb-2 flex flex-wrap items-center gap-2 text-xs">{rich.valid ? <span className="is-ok">{t('The checksum matches.')}</span> : <span className="is-warn">{t('The checksum does not match.')}</span>}{act({ ...rich, size: 0 }, t('Rich header'))}</p>
      <Table label={t('Rich header')} rows={rich.entries} columns={[[t('Product'), row => <Code>{hexNumber(row.product)}</Code>], [t('Build'), row => row.build], [t('Count'), row => row.count]]} />
    </Part>}
    <Part title={t('Certificate table')} note={file.certificates.length ? t('This lab lists the table and does not verify the signature. Use signtool or osslsigncode on a copy for that.') : null}><Table label={t('Certificate table')} rows={file.certificates} hit={place.hit} empty={t('The file has no certificate table.')} columns={[[t('Type'), row => row.type], [t('Format'), row => row.plausible ? t('looks like a signature') : t('does not look like a signature')], [t('Size'), row => formatBytes(row.size)], [t('Offset'), row => <Offset value={row.offset} onOffset={onOffset} />], [t('Actions'), row => act(row, t('Certificate table'))]]} /></Part>
    {overlay}
  </div>
}

// -- code ----------------------------------------------------------------------------------------
const sameWhere = (a, b) => JSON.stringify(a) === JSON.stringify(b)

function FunctionList({ list, current, onPick }) {
  const { t } = useI18n(), [filter, setFilter] = useState(''), [address, setAddress] = useState(''), wanted = filter.trim().toLowerCase(), marked = useRef(null)
  const sources = { export: t('export'), symbol: t('symbol'), 'unwind table': t('unwind table'), 'TLS callback': t('TLS callback'), 'entry point': t('entry point'), call: t('called by other code'), guess: t('guess') }
  const found = list.functions.filter(item => !wanted || item.name.toLowerCase().includes(wanted) || item.address.includes(wanted))
  useEffect(() => { marked.current?.scrollIntoView?.({ block: 'nearest' }) }, [current])
  return <div className="min-w-0">
    <h3 className="text-xs font-bold">{t('Functions')} <span className="wb-note font-normal">{list.functions.length}</span></h3>
    {list.functions.length > 12 && <label className="wb-field mt-2">{t('Filter by name or address')}<input value={filter} onChange={event => setFilter(event.target.value)} /></label>}
    <ul className="mt-2 max-h-52 overflow-auto rounded-lg border border-[color:var(--wb-border)] lg:max-h-[26rem]">{found.slice(0, 300).map(item => <li key={item.rva}><button ref={item.rva === current ? marked : null} type="button" className="wb-tree-row !flex-wrap !gap-y-0 !px-2" aria-current={item.rva === current ? 'true' : undefined} onClick={() => onPick({ rva: item.rva })}><span className="wb-mono w-full break-all">{item.name}</span><span className="wb-note !text-[11px]"><span className="wb-mono">{item.address}</span>{item.size ? ` · ${item.size} B` : ''} · {item.sources.map(id => sources[id] ?? id).join(', ')}</span></button></li>)}</ul>
    {found.length > 300 && <p className="wb-note mt-1">{t('The first {count} of {total} are shown. Use the filter to find the others.', { count: 300, total: found.length })}</p>}
    {!list.functions.length && <Empty>{t('No function was found.')}</Empty>}
    {list.functions.some(item => item.sources.includes('guess')) && <p className="wb-note mt-1">{t('A guess is code at an aligned address behind the end of another function. No table and no call confirms it.')}</p>}
    <form className="mt-2 flex items-end gap-2" onSubmit={event => { event.preventDefault(); if (address.trim()) onPick({ address: address.trim() }) }}><label className="wb-field min-w-0 flex-1">{t('Go to address')}<input className="wb-mono" placeholder={list.base} value={address} onChange={event => setAddress(event.target.value)} /></label><button type="submit" className="wb-button" disabled={!address.trim()}>{t('Go')}</button></form>
    <Warnings items={list.warnings} />
  </div>
}

/** What an operand points to: a function, an imported function, or data with a preview of its text. */
function Pointer({ line, functions, onPick, change, onOffset }) {
  const { t } = useI18n(), { target, reference } = line
  if (target?.name) return functions.has(target.rva) ? <button type="button" className="fx-ref" onClick={() => onPick({ rva: target.rva })}>{target.name}</button> : <Code>{target.name}</Code>
  if (!reference) return null
  return <span className="inline-flex flex-wrap items-center gap-x-2"><Code>{reference.name ?? reference.section}</Code>{reference.text && <Code>&quot;{reference.text}&quot;</Code>}<Offset value={reference.offset} onOffset={onOffset} />{reference.offset !== null && !reference.name && <button type="button" className="wb-icon-button !h-5" aria-label={t('Read the bytes at {address}', { address: reference.address })} title={t('Read the bytes')} onClick={() => change({ bytes: { name: reference.address, offset: reference.offset, size: 64, steps: [] } })}><Binary size={13} /></button>}</span>
}

function Listing({ target, where, functions, onPick, change, onOffset }) {
  const { t } = useI18n(), { value, error } = useOp('code.disassemble', { ref: target, ...where }), [offset, setOffset] = useState(0)
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  const rows = value.lines.slice(offset, offset + 400)
  return <>
    <Warnings items={value.warnings} />
    <Pager offset={offset} limit={400} total={value.lines.length} onChange={setOffset} />
    <table className="wb-table" aria-label={t('Instructions of {name}', { name: value.name })}><thead><tr><th>{t('Address')}</th><th className="max-sm:hidden">{t('Bytes')}</th><th>{t('Instruction')}</th><th className="max-sm:hidden">{t('Refers to')}</th></tr></thead><tbody>{rows.map(line => {
      const pointer = <Pointer line={line} functions={functions} onPick={onPick} change={change} onOffset={onOffset} />
      return <tr key={line.rva} className={line.reached ? '' : 'opacity-70'}><td className="align-top"><button type="button" className="fx-ref whitespace-nowrap" title={t('Show in the Hex tab')} onClick={() => onOffset(line.offset)}>{line.address}</button></td><td className="wb-mono max-w-40 break-all align-top text-[color:var(--wb-muted)] max-sm:hidden">{line.bytes}</td>
        <td className="wb-mono align-top"><span className={line.unknown ? 'is-warn' : 'text-[color:var(--wb-accent)]'}>{line.mnemonic}</span> {line.operands}{!line.reached && <span className="wb-note ml-2">{line.uncertain ? t('not reached, start uncertain') : t('not reached')}</span>}<span className="wb-note block break-all sm:hidden">{line.bytes}</span><span className="block sm:hidden">{pointer}</span></td><td className="align-top max-sm:hidden">{pointer}</td></tr>
    })}</tbody></table>
    <p className="wb-note mt-2">{t('Intel syntax: the destination comes first. The listing follows every branch from the first instruction. Bytes that no path reaches are marked, because they can be data.')}</p>
  </>
}

/** Blocks as a column. Jumps forward are drawn on the right, jumps back on the left. */
function Flow({ blocks }) {
  const { t } = useI18n(), id = useId().replace(/:/g, ''), STEP = 26, LEFT = 52, WIDTH = 158, y = index => index * STEP + 13
  const edges = blocks.flatMap(block => block.next.map(edge => ({ ...edge, from: block.id })))
  return <svg role="img" aria-label={t('Control flow. Blocks: {blocks}. Connections: {edges}. Jumps back: {loops}.', { blocks: blocks.length, edges: edges.length, loops: edges.filter(edge => edge.back).length })} width={LEFT * 2 + WIDTH} height={blocks.length * STEP} className="max-w-full shrink-0">
    <defs>{[['next', 'var(--wb-muted)'], ['jump', 'var(--wb-accent)'], ['back', 'var(--wb-warning)']].map(([name, color]) => <marker key={name} id={`${id}${name}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" fill={color} /></marker>)}</defs>
    {edges.map((edge, index) => {
      const near = !edge.back && edge.to === edge.from + 1 && edge.kind !== 'taken', self = edge.to === edge.from, reach = self ? 34 : Math.min(LEFT - 6, 14 + 7 * Math.abs(edge.to - edge.from)), gap = self ? 6 : 3, side = edge.back ? LEFT : LEFT + WIDTH, bend = edge.back ? side - reach : side + reach, kind = near ? 'next' : edge.back ? 'back' : 'jump'
      return <path key={index} fill="none" strokeWidth="1.5" stroke={{ next: 'var(--wb-muted)', back: 'var(--wb-warning)', jump: 'var(--wb-accent)' }[kind]} markerEnd={`url(#${id}${kind})`} d={near ? `M${LEFT + WIDTH / 2} ${y(edge.from) + 9}V${y(edge.to) - 9}` : `M${side} ${y(edge.from) + gap}C${bend} ${y(edge.from) + gap * 2} ${bend} ${y(edge.to) - gap * 2} ${side} ${y(edge.to) - gap}`} />
    })}
    {blocks.map(block => <g key={block.id}><rect x={LEFT} y={y(block.id) - 9} width={WIDTH} height="18" rx="5" fill="var(--wb-elevated)" stroke="var(--wb-border-strong)" /><text x={LEFT + WIDTH / 2} y={y(block.id) + 4} textAnchor="middle" className="fx-label wb-mono">{block.id} · {block.address}</text></g>)}
  </svg>
}

function Blocks({ target, where }) {
  const { t } = useI18n(), { value, error } = useOp('code.graph', { ref: target, ...where }), list = useRef(null), [offset, setOffset] = useState(0), [wanted, setWanted] = useState(null)
  // A successor can be on another page of the list, so the jump happens after that page is on the screen.
  useEffect(() => { if (wanted === null) return; const block = list.current?.querySelector(`[data-block="${wanted}"]`); if (block) { block.scrollIntoView?.({ block: 'center' }); block.focus(); setWanted(null) } }, [wanted, offset])
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  const LIMIT = 60, shown = value.blocks.slice(offset, offset + LIMIT), go = id => { setOffset(Math.floor(id / LIMIT) * LIMIT); setWanted(id) }
  const edge = item => item.back ? t('back to block {id}', { id: item.to }) : { taken: t('if the condition holds: block {id}', { id: item.to }), 'not taken': t('otherwise: block {id}', { id: item.to }), jump: t('jump to block {id}', { id: item.to }), next: t('continues in block {id}', { id: item.to }) }[item.kind]
  const exit = item => ({ return: t('returns to the caller'), indirect: t('jumps to an address that is known only at run time'), tail: t('continues in {name}', { name: item.name }), stop: t('ends at {name}', { name: item.name }), unknown: t('continues in bytes that are not decoded') })[item.kind]
  return <>
    <Warnings items={value.warnings} />
    <p className="wb-note" role="status">{t('Blocks: {blocks}. Connections: {edges}. Jumps back: {loops}. A block runs from its first to its last line without a branch. A jump back makes a loop.', { blocks: value.blocks.length, edges: value.edges, loops: value.loops })}</p>
    <Pager offset={offset} limit={LIMIT} total={value.blocks.length} onChange={setOffset} />
    <div className="mt-3 space-y-3">
      {value.blocks.length > 1 && value.blocks.length <= LIMIT && <div><div className="max-h-96 overflow-auto"><Flow blocks={value.blocks} /></div><p className="wb-note mt-1">{t('Right side: jumps forward. Left side: jumps back.')}</p></div>}
      <ol ref={list} className="space-y-2">{shown.map(block => <li key={block.id} data-block={block.id} tabIndex={-1} className="fx-event">
        <p className="text-xs font-bold">{t('Block {id}', { id: block.id })} · <span className="wb-mono font-normal">{block.address}</span></p>
        <pre className="wb-pre mt-1 !max-h-none">{block.lines.map(line => `${line.address}  ${line.text}`).join('\n')}</pre>
        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">{block.next.map(item => <button key={`${item.kind}${item.to}`} type="button" className="fx-ref" onClick={() => go(item.to)}>{edge(item)}</button>)}{block.exit && <span className="wb-note">{exit(block.exit)}</span>}</p>
      </li>)}</ol>
    </div>
  </>
}

/** The sentences of formats/binaries-emulate.js. */
const stopText = (t, { kind, text, values: v }) => ({
  returned: () => t('The function returned to its caller.'),
  limit: () => t('Stopped after {count} steps. The function may contain a longer loop.', v),
  outside: () => t('Stopped before a call or jump to {target}. The trace stays inside one function.', v),
  system: () => t('Stopped at {name}. System calls, interrupts, port access and processor queries are not emulated.', v),
  unsupported: () => t('Stopped at {name}. The trace does not support this instruction.', v),
  bytes: () => t('Stopped at {address}. The bytes there are not in the supported instruction set.', v),
  memory: () => t('Stopped: the instruction uses address {address}, which is outside the memory of this trace.', v),
  readonly: () => t('Stopped: the instruction writes to {address}, which is read-only.', v),
  segment: () => t('Stopped: the instruction uses the {name} segment, which holds thread data that this trace does not have.', v),
  flag: () => t('Stopped: the instruction needs the {flag} flag, which the instructions before it left undefined.', v),
  divide: () => t('Stopped: the division has no valid result. The divisor is zero or the result is too large.'),
})[kind]?.() ?? text

/** Registers and flags after `count` steps: the start values and every recorded change. */
function stateAt(trace, count) {
  const registers = { ...trace.start }, flags = Object.fromEntries(Object.keys(trace.flags).map(name => [name, false]))
  for (const step of trace.steps.slice(0, count)) for (const item of step.changes) { if (item.kind === 'register') registers[item.name] = item.value; else if (item.kind === 'flag') flags[item.name] = item.value }
  return { registers, flags }
}

function Trace({ target, where, code, registers, place, change }) {
  const { t } = useI18n(), call = useLab(state => state.call), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false)
  const key = JSON.stringify(where), saved = place.args[key] ?? [], args = registers.map((_, index) => saved[index] ?? { kind: 'none', value: '' }), trace = place.trace?.key === key ? place.trace.result : null
  const kinds = { none: t('nothing'), number: t('number'), text: t('text'), hex: t('bytes in hexadecimal'), buffer: t('empty buffer of a size'), address: t('address in the file') }, hint = { number: '12', text: 'example', hex: '4b 1e', buffer: '64', address: code?.address ?? '0x140002000' }
  const set = (index, patch) => change({ args: { ...place.args, [key]: args.map((item, at) => at === index ? { ...item, ...patch } : item) } })
  async function run(event) {
    event.preventDefault()
    const last = args.findLastIndex(item => item.kind !== 'none')
    // Arguments are passed in order, so an empty place before a filled one is a zero.
    const values = args.slice(0, last + 1).map(item => item.kind === 'none' ? { number: 0 } : item.kind === 'hex' ? { hex: item.value.replace(/0x|[\s,]/gi, '') } : { [item.kind]: item.value })
    setBusy(true); setProblem('')
    try { change({ trace: { key, result: await call('code.trace', { ref: target, ...where, args: values }) }, step: 0 }) } catch (error) { setProblem(error.message); change({ trace: null }) }
    setBusy(false)
  }
  return <>
    <p className="wb-note"><span className="wb-chip is-accent mr-2">{t('Emulated')}</span>{t('VoltQuest calculates each instruction in this browser tab with its own registers and a small memory. The program is not started. Calls to other functions, system calls and foreign addresses end the trace.')}</p>
    <form className="mt-3 space-y-2" onSubmit={run}>
      <fieldset className="space-y-2"><legend className="text-xs font-bold">{t('Arguments')}</legend>{registers.map((register, index) => <div key={register} className="flex flex-wrap items-center gap-2 text-xs">
        <span className="w-24 shrink-0">{index + 1}. <Code>{register}</Code></span>
        <select className="wb-select" aria-label={t('Kind of argument {number}', { number: index + 1 })} value={args[index].kind} onChange={event => set(index, { kind: event.target.value })}>{Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        {args[index].kind !== 'none' && <input className="wb-input wb-mono min-w-0 flex-1 sm:max-w-xs" aria-label={t('Value of argument {number}', { number: index + 1 })} placeholder={hint[args[index].kind]} value={args[index].value} onChange={event => set(index, { value: event.target.value })} />}
      </div>)}</fieldset>
      <p className="wb-note">{t('Text, bytes and buffers get their own place in a scratch memory, and the register receives the address. The sections of the file can be read.')}</p>
      <button type="submit" className="wb-button is-primary" disabled={busy}>{t('Trace the function')}</button>
    </form>
    <Problem>{problem}</Problem>
    {trace && <Steps trace={trace} at={Math.min(place.step, trace.steps.length)} onChange={step => change({ step })} />}
  </>
}

function Steps({ trace, at, onChange }) {
  const { t } = useI18n(), total = trace.steps.length, { registers, flags } = stateAt(trace, at), step = at ? trace.steps[at - 1] : null, changed = new Set(step?.changes.map(item => item.name)), LIMIT = 50, from = Math.floor(Math.max(0, at - 1) / LIMIT) * LIMIT
  const flag = value => value === null ? '?' : value ? '1' : '0', show = item => item.kind === 'flag' ? `${item.name} ${flag(item.before)} → ${flag(item.value)}` : `${item.kind === 'memory' ? `[${item.name}]` : item.name} ${item.before} → ${item.value}`
  const area = name => { const number = /^argument (\d)$/.exec(name)?.[1]; return number ? t('argument {number}', { number }) : name === 'stack' ? t('stack') : name }
  const button = (Icon, label, to) => <button type="button" className="wb-icon-button" aria-label={label} title={label} disabled={to === at || to < 0 || to > total} onClick={() => onChange(to)}><Icon size={15} /></button>
  return <div className="mt-4 space-y-4">
    <p role="status" className={`wb-banner ${trace.stop.kind === 'returned' ? '!bg-[color:var(--wb-success-soft)] !text-[color:var(--wb-success)]' : ''}`}>{stopText(t, trace.stop)} {t('Steps: {count}.', { count: trace.executed })} {trace.stop.kind === 'returned' && t('Result in rax: {hex}, decimal {number}.', { hex: trace.result, number: BigInt(trace.result).toString() })}</p>
    <Warnings items={trace.warnings} />
    <div className="wb-card">
      <div className="flex flex-wrap items-center gap-1">{button(ChevronFirst, t('First step'), 0)}{button(ChevronLeft, t('Previous step'), at - 1)}<input type="range" className="min-w-0 flex-1" min={0} max={total} value={at} aria-label={t('Step')} aria-valuetext={t('Step {step} of {total}', { step: at, total })} onChange={event => onChange(Number(event.target.value))} />{button(ChevronRight, t('Next step'), at + 1)}{button(ChevronLast, t('Last step'), total)}<span className="wb-note ml-1 whitespace-nowrap">{t('Step {step} of {total}', { step: at, total })}</span></div>
      <p className="mt-2 min-h-10 text-xs" aria-live="polite">{step ? <><Code>{step.address}  <strong>{step.text}</strong></Code><span className="wb-note block break-all">{[...step.changes.map(show), ...step.branch === null ? [] : [step.branch ? t('branch taken') : t('branch not taken')], ...step.reads.map(item => t('read {value} from {address}', { value: item.value, address: item.address }))].join(' · ') || t('no change')}</span></> : t('Before the first instruction. The arguments are already in their registers.')}</p>
      <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-0.5 min-[380px]:grid-cols-2 sm:grid-cols-3">{Object.entries(registers).map(([name, value]) => <div key={name} className={`wb-mono flex gap-2 rounded px-1 text-[11.5px] ${changed.has(name) ? 'bg-[color:var(--wb-accent-soft)]' : ''}`}><dt className="w-7 shrink-0 text-[color:var(--wb-muted)]">{name}</dt><dd className="min-w-0 break-all">{value}</dd></div>)}</dl>
      <dl className="mt-2 flex flex-wrap gap-x-3 gap-y-1">{Object.entries(flags).map(([name, value]) => <div key={name} className={`wb-mono flex gap-1 rounded px-1 text-[11.5px] ${changed.has(name) ? 'bg-[color:var(--wb-accent-soft)]' : ''}`}><dt className="text-[color:var(--wb-muted)]">{name}</dt><dd title={value === null ? t('undefined after the last instructions') : undefined}>{flag(value)}</dd></div>)}</dl>
    </div>
    {trace.memory.length > 0 && <Part title={t('Memory that the function wrote')}><Table label={t('Memory that the function wrote')} rows={trace.memory} columns={[[t('Place'), row => area(row.area)], [t('Address'), row => <Code>{row.address}</Code>], [t('Size'), row => formatBytes(row.size)], [t('Text'), row => <Code>{row.text}</Code>], [t('Bytes'), row => <Code>{row.hex}</Code>]]} /></Part>}
    {total > 0 && <Part title={t('Steps')}><Pager offset={from} limit={LIMIT} total={total} onChange={offset => onChange(offset + 1)} />
      <ol className="rounded-lg border border-[color:var(--wb-border)]">{trace.steps.slice(from, from + LIMIT).map(item => <li key={item.n}><button type="button" className="wb-tree-row !flex-wrap !gap-y-0 !px-2" aria-current={item.n === at ? 'true' : undefined} onClick={() => onChange(item.n)}><span className="wb-note w-9 text-right">{item.n}</span><span className="wb-mono text-xs">{item.address}</span><span className="wb-mono text-xs font-semibold">{item.text}</span><span className="wb-note wb-mono min-w-0 break-all !text-[11px]">{item.changes.filter(row => row.kind !== 'flag').map(show).join(' · ')}</span></button></li>)}</ol></Part>}
  </div>
}

function CodeTab({ target, file, place, change, onOffset }) {
  const { t } = useI18n(), { value: list, error } = useOp('code.functions', { ref: target })
  if (error) return <Problem>{error}</Problem>
  if (!list) return <Loading />
  const first = list.functions.find(item => item.sources.includes('entry point')) ?? list.functions[0], where = place.where ?? (first ? { rva: first.rva } : null), readable = list.machine === 'x86-64' && !(file.dotnet && !file.unwindEntries)
  const code = where && list.functions.find(item => item.rva === where.rva || item.address === where.address), pick = next => { if (!sameWhere(next, where)) change({ where: next, step: 0 }) }
  const views = [['listing', t('Listing')], ['blocks', t('Blocks')], ['trace', t('Trace')]], shared = { target, where, change }
  if (!readable) return <div className="space-y-4"><p className="wb-banner">{file.dotnet ? t('This is a .NET program. Its logic is stored as CIL, which the code view does not read.') : t('The code view reads x86-64 instructions. This file contains {machine} code, so you see only the list of its functions.', { machine: list.machine })}</p><FunctionList list={list} current={where?.rva} onPick={pick} /></div>
  return <div className="grid gap-5 lg:grid-cols-[14rem_minmax(0,1fr)]">
    <FunctionList list={list} current={code?.rva} onPick={pick} />
    {where && <section className="min-w-0" aria-label={code?.name ?? where.address}>
      <div className="flex flex-wrap items-center gap-2"><h3 className="wb-mono min-w-0 break-all text-sm font-bold">{code?.name ?? where.address}</h3>{code && <BookmarkButton compact refValue={`${target}#function/${hexNumber(code.rva)}`} label={code.name} />}
        <div className="wb-views ml-auto" role="tablist" aria-label={t('Views of the function')}>{views.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={place.view === id} onClick={() => change({ view: id })}>{label}</button>)}</div></div>
      <div key={JSON.stringify(where)} className="mt-3" role="tabpanel">
        {place.view === 'listing' && <Listing {...shared} functions={new Set(list.functions.map(item => item.rva))} onPick={pick} onOffset={onOffset} />}
        {place.view === 'blocks' && <Blocks {...shared} />}
        {place.view === 'trace' && <Trace {...shared} code={code} registers={list.registers} place={place} />}
      </div>
    </section>}
  </div>
}

// -- comparison ----------------------------------------------------------------------------------
/** Other files that can be examined: evidence with a working copy, derived artifacts, and files that are open in a tab. */
function useOthers(target) {
  const evidence = useLab(state => state.evidence), derived = useLab(state => state.derived), tabs = useLab(state => state.tabs)
  const items = [...evidence.filter(item => item.hasCopy), ...derived].map(item => [item.id, `${item.id} · ${item.name}`])
  return [...items, ...tabs.filter(ref => parseRef(ref)?.steps.length).map(ref => [ref, ref])].filter(([ref]) => ref !== target)
}

function Compare({ target, file, place, change }) {
  const { t } = useI18n(), call = useLab(state => state.call), others = useOthers(target), [problem, setProblem] = useState(''), value = place.comparison
  async function run(event) { event.preventDefault(); setProblem(''); try { change({ comparison: await call(`${file.format}.compare`, { refs: [place.other, target] }) }) } catch (error) { setProblem(error.message); change({ comparison: null }) } }
  const names = { 'Header time': t('Header time'), 'Import hash': t('Import hash'), 'Rich header hash': t('Rich header hash'), 'Symbol file path': t('Symbol file path'), 'Certificate table': t('Certificate table'), 'Build ID': t('Build ID'), 'Compiler comment': t('Compiler comment'), 'Symbol table': t('Symbol table'), 'Data after the last section (bytes)': t('Data after the last section (bytes)') }
  const words = { present: t('present'), absent: t('absent'), removed: t('removed') }, text = item => item === null ? <span className="wb-note">{t('nothing')}</span> : <Code>{words[item] ?? String(item)}</Code>, same = row => row.same ? <span className="is-ok">{t('equal')}</span> : <span className="is-warn">{row.a === null ? t('only in B') : row.b === null ? t('only in A') : t('different')}</span>
  const A = value && `A · ${value.a.name}`, B = value && `B · ${value.b.name}`, pair = [[A, row => text(row.a)], [B, row => text(row.b)], [t('Result'), same]]
  const states = { same: t('equal'), changed: t('changed'), 'only-a': t('only in A'), 'only-b': t('only in B') }, side = item => item && <span className="wb-mono">{item.flags} · {formatBytes(item.size)} · {item.entropy.toFixed(2)}</span>
  const lists = value ? [[t('Imported functions'), value.imports], [t('Libraries'), value.libraries], [t('Exported functions'), value.exports]].filter(([, item]) => item.onlyA.length || item.onlyB.length) : []
  return <div className="space-y-5">
    <form onSubmit={run}><p className="wb-note">{t('Compare this file with a copy that you trust, for example the installed version from another computer. A is the other file, B is this file.')}</p>
      <div className="mt-2 flex flex-wrap items-end gap-2"><label className="wb-field">{t('File to compare with')}<select className="wb-select" value={place.other} onChange={event => change({ other: event.target.value, comparison: null })}><option value="">{others.length ? t('Choose a file') : t('No other file has a working copy')}</option>{others.map(([ref, label]) => <option key={ref} value={ref}>{label}</option>)}</select></label><button type="submit" className="wb-button is-primary" disabled={!others.some(([ref]) => ref === place.other)}>{t('Compare')}</button></div></form>
    <Problem>{problem}</Problem>
    {value && <>
      <p role="status" className="text-xs">{value.identical ? <span className="is-ok">{t('The files are identical.')}</span> : value.differentBytes === null ? t('The files have different sizes: A has {a} bytes, B has {b} bytes. The first different byte is at {offset}.', { a: value.a.size, b: value.b.size, offset: hexOffset(value.firstDifference) }) : t('{count} bytes differ. The first one is at {offset}.', { count: value.differentBytes, offset: hexOffset(value.firstDifference) })}</p>
      <Warnings items={value.warnings} />
      <Part title={t('Identity')}><Table label={t('Identity')} rows={[{ name: 'SHA-256', a: value.a.sha256, b: value.b.sha256, same: value.a.sha256 === value.b.sha256 }, ...value.values]} columns={[[t('Property'), row => names[row.name] ?? row.name], ...pair]} /></Part>
      <Part title={t('Sections')} note={t('Rights, size in the file and entropy. Equal sections have the same SHA-256.')}><Table label={t('Sections')} rows={value.sections} columns={[[t('Name'), row => <strong className="wb-mono">{row.name}</strong>], [t('Result'), row => <><span className={row.state === 'same' ? 'is-ok' : 'is-warn'}>{states[row.state]}</span>{row.twin && <span className="wb-note block">{t('same content as {name}', { name: row.twin })}</span>}</>], [A, row => side(row.a)], [B, row => side(row.b)]]} /></Part>
      {lists.length > 0 && <Part title={t('Imports and exports')} note={t('{count} imported functions are in both files.', { count: value.imports.both })}><div className="space-y-3">{lists.map(([title, item]) => <div key={title} className="grid gap-3 sm:grid-cols-2">{[[t('only in A'), item.onlyA], [t('only in B'), item.onlyB]].map(([label, entries]) => <div key={label} className="fx-event min-w-0"><p className="text-xs font-semibold">{title}, {label} <span className="wb-note">{entries.length}</span></p><ul className="wb-mono mt-1 max-h-56 overflow-auto text-xs">{entries.slice(0, 500).map(entry => <li key={entry} className="break-all">{entry}</li>)}</ul></div>)}</div>)}</div></Part>}
      {value.version.length > 0 && <Part title={t('Version information')}><Table label={t('Version information')} rows={value.version} columns={[[t('Name'), row => <Code>{row.name}</Code>], ...pair]} /></Part>}
      {value.resources.length > 0 && <Part title={t('Resources')}><Table label={t('Resources')} rows={value.resources} columns={[[t('Name'), row => <Code>{row.name}</Code>], [A, row => formatBytes(row.sizeA)], [B, row => formatBytes(row.sizeB)], [t('Result'), same]]} /></Part>}
      <Part title={t('Different header fields')} note={t('{count} fields are equal.', { count: value.sameFields })}><Table label={t('Different header fields')} rows={value.fields} empty={t('All header fields are equal.')} columns={[[t('Field'), row => <Code>{row.name}</Code>], ...[[A, 'a'], [B, 'b']].map(([label, key]) => [label, row => row[key] === null ? text(null) : <Code>{typeof row[key] === 'number' ? `${row[key]} (${hexNumber(row[key])})` : row[key]}</Code>])]} /></Part>
    </>}
  </div>
}

// -- YARA ----------------------------------------------------------------------------------------
const YARA_WORDS = /^(?:rule|meta|strings|condition|private|global|and|or|not|any|all|none|of|them|for|in|at|true|false|filesize|ascii|wide|nocase|fullword|xor|defined|u?int(?:8|16|32)(?:be)?)$/
/** Colours only. The engine decides what is valid. */
function tokenize(source) {
  const runs = [], add = (text, type = '') => { const last = runs.at(-1); if (last?.type === type) last.text += text; else if (text) runs.push({ text, type }) }
  let at = 0
  for (const match of source.matchAll(/(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|("(?:[^"\\\n]|\\.)*"?)|(=\s*)(\/(?:[^/\\\n]|\\.)+\/[is]*|\{[^}"=]*\})|([$#@!][A-Za-z0-9_]*\*?)|(\b(?:0x[0-9a-fA-F]+|\d+(?:KB|MB)?)\b)|([A-Za-z_]\w*)/g)) {
    add(source.slice(at, match.index)); at = match.index + match[0].length
    const [whole, comment, string, equals, pattern, name, number, word] = match
    if (pattern) { add(equals); add(pattern, 'string') } else add(whole, comment ? 'comment' : string ? 'string' : name ? 'key' : number ? 'number' : YARA_WORDS.test(word) ? 'keyword' : '')
  }
  add(source.slice(at))
  return runs
}

function Rules({ target, onOffset }) {
  const { t } = useI18n(), call = useLab(state => state.call), evidence = useLab(state => state.evidence), derived = useLab(state => state.derived), [place, change] = usePlace('yara', START_RULES), [busy, setBusy] = useState(false)
  const { source, all, inside, result, scanned, problem } = place, line = Number(/^Line (\d+)/.exec(problem)?.[1]) || null, refs = all ? [...evidence.filter(item => item.hasCopy), ...derived].map(item => item.id) : [target]
  async function scan(event) { event.preventDefault(); setBusy(true); try { change({ result: await call('yara.scan', { rules: source, refs, inside }), scanned: source, problem: '' }) } catch (error) { change({ result: null, problem: error.message }) } setBusy(false) }
  return <div className="space-y-4">
    <form onSubmit={scan}>
      <p className="wb-note">{t('A YARA rule names byte patterns and a condition. A match says that the file contains the patterns. It does not say what the program does.')}</p>
      <div className="mt-2 h-72 overflow-hidden rounded-lg border border-[color:var(--wb-border-strong)]"><CodeEditor label={t('YARA rules')} value={source} tokenize={tokenize} markers={line ? [{ line, severity: 'error' }] : []} onChange={next => change({ source: next })} /></div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        <button type="submit" className="wb-button is-primary" disabled={busy || !source.trim()}>{busy ? t('Working…') : t('Scan')}</button>
        <label className="flex items-center gap-2"><input type="checkbox" checked={all} onChange={event => change({ all: event.target.checked })} />{t('All items with a working copy')}</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={inside} onChange={event => change({ inside: event.target.checked })} />{t('Also look inside archives and images')}</label>
        {source !== EXAMPLE && <button type="button" className="wb-button" onClick={() => change({ source: EXAMPLE, problem: '' })}>{t('Restore the example')}</button>}
      </div>
    </form>
    <Problem>{problem}</Problem>
    <details className="wb-step"><summary><span className="wb-step-title">{t('Supported parts of the YARA language')}</span></summary><div className="wb-step-body"><pre className="wb-pre !whitespace-pre-wrap">{'"text" nocase wide ascii fullword xor(1-255)\n{ 4D 5A ?? [2-8] ( 50 45 | 4E 45 ) }\n/user-[0-9]{1,8}/ nocase\nall of them, any of ($a*), 2 of ($a, $b)\n#a > 3, @a[1] < 100, !a[1], $a at 0, $a in (0..1024)\nuint16(0) == 0x5A4D, filesize < 200KB\nfor all i in (1..#a) : ( @a[i] < 4096 )'}</pre><p className="wb-note mt-2">{t('Modules such as pe and math, include, base64 strings and external variables are not supported. The scan names the line with the problem. Use yara on your own computer for those rules.')}</p></div></details>
    {result && <div className="space-y-3">
      <p role="status" className="text-xs">{t('Matches: {matched}. Scanned files: {scanned}.', result)}</p>
      {source !== scanned && <p className="is-warn text-xs">{t('The rules changed after this scan. Scan again to update the matches.')}</p>}
      <Warnings items={result.warnings} />
      {result.files.map(item => <section key={item.ref} className="fx-event" aria-label={item.name}>
        <p className="flex flex-wrap items-baseline gap-x-3 text-xs">{item.ref === target ? <strong className="break-all">{item.name}</strong> : <RefLink value={item.ref}>{item.name}</RefLink>}<span className="wb-note wb-mono break-all">{item.ref}</span><span className="wb-note">{formatBytes(item.size)}</span></p>
        <Problem>{item.problem}</Problem>
        <ul className="mt-2 space-y-2">{item.results.map(row => <li key={row.rule}><details className="wb-step" open={row.matched}><summary><span className="wb-step-title wb-mono">{row.rule}{row.tags.length > 0 && <span className="wb-note"> : {row.tags.join(' ')}</span>}</span><span className={`wb-chip ${row.matched ? 'is-accent' : ''}`}>{row.matched ? t('match') : t('no match')}</span></summary><div className="wb-step-body">
          {row.meta.length > 0 && <Facts items={row.meta.map(meta => [meta.name, String(meta.value)])} />}
          <ul className="mt-2 space-y-2">{row.strings.map((string, index) => <li key={index} className="text-xs"><p><Code>{string.id}</Code> <span className="wb-note">{string.count ? t('{count} matches', { count: string.count }) : t('not found')}</span></p>
            {string.instances.length > 0 && <ul className="mt-1">{string.instances.map(place => <li key={place.offset} className="flex flex-wrap items-baseline gap-x-3">{item.ref === target ? <Offset value={place.offset} onOffset={onOffset} /> : <Code>{hexOffset(place.offset)}</Code>}<span className="wb-note">{t('{count} bytes', { count: place.length })}</span><Code>{place.text}</Code>{place.key ? <span className="wb-note">{t('XOR key {key}', { key: hexNumber(place.key) })}</span> : null}</li>)}</ul>}
            {string.count > string.instances.length && string.instances.length > 0 && <p className="wb-note">{t('The first {count} are shown.', { count: string.instances.length })}</p>}</li>)}</ul>
        </div></details></li>)}</ul>
      </section>)}
      {!result.files.length && <Empty>{t('No file matches.')}</Empty>}
    </div>}
  </div>
}

// -- sandbox report ------------------------------------------------------------------------------
const START_RUN = { mode: 'conditions', focus: null, hit: null, pid: '', other: '', comparison: null }
const RUN_PARTS = { process: 'processes', call: 'events', dns: 'traces', flow: 'traces', http: 'traces', dropped: 'traces', signature: 'signatures', score: 'signatures' }
/** The sentences of RUN_NOTES in formats/binaries-behaviour.js, as literals for the translation. */
const noteText = (t, { id, text, values: v }) => ({
  simulated: () => t('The network was simulated ({route}). Addresses in the answers come from the sandbox. Only the requested names come from the program.', v),
  offline: () => t('The virtual machine had no network. The report cannot show with whom the program would have connected.'),
  short: () => t('The last call of the sample and its children came {seconds} s after the start, and the run lasted {duration} s. A missing argument, file or right can explain that, and so can a wait.', v),
  waits: () => t('The sample and its children asked to wait for {seconds} s in total. A sandbox can shorten such waits.', v),
  others: () => t('{count} recorded processes have no parent link to the sample. A run without the sample shows whether they are the usual background.', v),
  copy: () => t('The dropped file {name} has the same SHA-256 as the submitted file.', v),
  limit: () => t('The time limit ended the recording. The report does not show what the program does later.'),
  clock: () => t('The first process was recorded at {guest}, and the server names {server} as the start of the run. The clocks or the time zones of the two systems differ.', v),
  empty: () => t('The report contains no function calls, so the statements about files and the registry cannot be checked against events.'),
})[id]?.() ?? text

function Origin({ value }) { const { t } = useI18n(); return value === 'sample' ? <strong>{t('sample')}</strong> : value === 'child' ? t('child of the sample') : <span className="wb-note">{t('no link to the sample')}</span> }
const Seconds = ({ value }) => value === null ? null : <span className="wb-mono whitespace-nowrap">{value.toFixed(3)} s</span>

function Conditions({ run, mark }) {
  const { t } = useI18n()
  const names = { file: t('SHA-256 of the submitted file'), command: t('Command line'), windows: t('Windows version (ProductName in the registry)'), account: t('Account'), rights: t('Rights of the account'), network: t('Network'), start: t('Start (server time, zone not named)'), duration: t('Duration'), limit: t('Time limit'), machine: t('Virtual machine'), package: t('Analysis package'), sandbox: t('Sandbox'), note: t('Note in the report') }
  const words = { 'no network': t('no network'), internet: t('internet'), reached: t('reached'), 'not reached': t('not reached') }
  return <div className="space-y-5">
    <Part title={t('Conditions of the run')} note={t('A result holds for these conditions. Read them before the events, and write down what the report leaves out.')}>
      <Table label={t('Conditions of the run')} rows={run.conditions} hit={mark.hit} columns={[[t('Condition'), row => names[row.id]], [t('Value'), row => row.value === null ? <span className="is-warn">{t('not stated in the report')}</span> : <Code>{words[row.value] ?? row.value}</Code>], [t('Actions'), row => mark.button(row, names[row.id])]]} />
    </Part>
    {run.notes.length > 0 && <Part title={t('Observations')}><ul className="space-y-2">{run.notes.map((item, index) => <li key={index} className="fx-event flex items-start gap-2 text-xs leading-relaxed"><p className="min-w-0 flex-1 break-words">{noteText(t, item)}</p>{item.part && <button type="button" className="fx-ref shrink-0" onClick={() => mark.show(item.part)}>{t('Show')}</button>}</li>)}</ul></Part>}
  </div>
}

function Events({ run, place, change, mark }) {
  const { t } = useI18n(), rows = place.pid ? run.events.filter(item => String(item.pid) === place.pid) : run.events
  const kinds = {
    'file-write': t('file written'), 'file-copy': t('file copied'), 'file-move': t('file moved'), 'file-delete': t('file deleted'), 'folder-create': t('folder created'), 'file-open': t('file opened'), 'file-open-write': t('file opened with the right to write'), 'registry-set': t('registry value set'), 'registry-delete': t('registry entry deleted'),
    'registry-key': t('registry key created or opened'), 'process-start': t('process started'), 'process-end': t('process ended with exit code'), 'process-terminate': t('other process ended, handle'), 'service-create': t('service created'), 'service-start': t('service started'), 'name-query': t('name looked up'), connection: t('connection requested'), mutex: t('mutex created'), wait: t('wait requested, milliseconds'),
  }
  return <Part title={t('Events')} note={t('Calls that changed or requested something, in seconds after the first recorded process. The Records tab lists all {count} calls with their arguments.', { count: run.callCount })}>
    <label className="wb-field mb-2 max-w-xs">{t('Process')}<select className="wb-select" value={place.pid} onChange={event => change({ pid: event.target.value, hit: null })}><option value="">{t('All processes')}</option>{run.processes.map(item => <option key={item.record} value={item.pid}>{item.name} ({item.pid})</option>)}</select></label>
    <Table label={t('Events')} rows={rows} hit={mark.hit} empty={t('The report has no such calls.')} columns={[
      [t('Time'), row => <Seconds value={row.seconds} />], [t('Process'), row => <><Code>{row.process}</Code> <span className="wb-meta">{row.pid}</span>{row.origin === 'other' && <span className="wb-note block !text-[11px]">{t('no link to the sample')}</span>}</>, 'sm:min-w-44'],
      [t('Event'), row => <>{kinds[row.kind]}{!row.ok && <span className="is-warn"> · {t('failed')} {row.result}</span>}{row.repeated > 0 && <span className="wb-note"> · {t('repeated {count} times', { count: row.repeated })}</span>}</>], [t('Object'), row => <Code>{row.object}</Code>], [t('Actions'), row => mark.button(row, `${row.process} ${row.object}`)],
    ]} />
  </Part>
}

function Traces({ run, mark }) {
  const { t } = useI18n(), time = [t('Time'), row => <Code>{row.time?.replace('T', ' ')}</Code>], act = [t('Actions'), row => mark.button(row, row.name || row.url || row.target)]
  return <div className="space-y-5">
    <Part title={t('Network')} note={t('These entries come from the traffic of the virtual machine and not from the calls. The capture does not name the process.')}><div className="space-y-4">
      <Table label={t('DNS queries')} rows={run.dns} hit={mark.hit} columns={[[t('Requested name'), row => <Code>{row.name}</Code>], [t('Type'), row => row.type], [t('Answers'), row => <Code>{row.answers.join(', ')}</Code>], time, act]} />
      <Table label={t('Connections')} rows={run.flows} hit={mark.hit} empty={t('The report lists no connections.')} columns={[[t('Protocol'), row => row.protocol.toUpperCase()], [t('Source'), row => <Code>{row.source}</Code>], [t('Destination'), row => <Code>{row.target}</Code>], [t('After the start of the capture'), row => <Seconds value={row.seconds} />], act]} />
      <Table label={t('HTTP requests')} rows={run.http} hit={mark.hit} columns={[[t('Method'), row => row.method], [t('Address'), row => <Code>{row.url}</Code>], [t('User agent'), row => <Code>{row.agent}</Code>], time, act]} />
    </div></Part>
    <Part title={t('Dropped files')} note={t('Files that the sandbox kept. Compare the hashes with the files on the examined computer.')}><Table label={t('Dropped files')} rows={run.dropped} hit={mark.hit} empty={t('The report lists no dropped files.')} columns={[[t('Path'), row => <Code>{row.path || row.name}</Code>], [t('Type'), row => row.type], [t('Size'), row => formatBytes(row.size)], ['SHA-256', row => <Hash value={row.sha256} />], [t('Process'), row => <Code>{row.pids}</Code>], act]} /></Part>
  </div>
}

function Capability({ target, place, change }) {
  const { t } = useI18n(), call = useLab(state => state.call), others = useOthers(target), [problem, setProblem] = useState(''), value = place.comparison
  async function run(event) { event.preventDefault(); setProblem(''); try { change({ comparison: await call('behaviour.compare', { refs: [target, place.other] }) }) } catch (error) { setProblem(error.message); change({ comparison: null }) } }
  const calls = items => <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs">{items.map(item => <span key={item.api}><Code>{item.api}</Code> × {item.count}</span>)}</span>
  return <div className="space-y-5">
    <form onSubmit={run}><p className="wb-note">{t('Imports show what a program can do. Calls show what it did in this run. Choose the program to put both next to each other.')}</p>
      <div className="mt-2 flex flex-wrap items-end gap-2"><label className="wb-field">{t('Program file')}<select className="wb-select" value={place.other} onChange={event => change({ other: event.target.value, comparison: null })}><option value="">{others.length ? t('Choose a file') : t('No other file has a working copy')}</option>{others.map(([ref, label]) => <option key={ref} value={ref}>{label}</option>)}</select></label><button type="submit" className="wb-button is-primary" disabled={!place.other}>{t('Compare')}</button></div></form>
    <Problem>{problem}</Problem>
    {value && <>
      <p role="status" className={`text-xs ${value.sameFile ? 'is-ok' : 'is-warn'}`}>{value.sameFile ? t('The report is about this file: the SHA-256 is equal.') : value.droppedAs ? t('The report is about another file. This program is a file that the run dropped: {path}', { path: value.droppedAs }) : t('The report is about another file: the SHA-256 is different. Its events say nothing about this program.')}</p>
      {!value.complete && <p className="wb-banner">{t('Only a part of the calls was read. A missing call shows nothing here.')}</p>}
      <Part title={t('Imported functions')} note={t('Functions with a recorded call: {recorded}. No recorded call means: not used in this run, or not recorded by the sandbox. Sandboxes often record a function one layer deeper, for example NtCreateFile for CreateFileW.', { recorded: value.recorded })}><Table label={t('Imported functions')} rows={value.imports} empty={t('The file lists no imported functions.')} columns={[[t('Function'), row => <Code>{row.name}</Code>], [t('Library'), row => row.dll], [t('Recorded calls'), row => row.calls.length ? calls(row.calls) : <span className="wb-note">{t('no call recorded')}</span>]]} /></Part>
      <Part title={t('Calls without such an import')} note={t('The program found these functions while it ran, or a library called them for it.')}>{value.others.length ? calls(value.others) : <Empty>{t('Every recorded function is in the import table.')}</Empty>}</Part>
    </>}
  </div>
}

function RunReport({ target, focus }) {
  const { t } = useI18n(), [place, change] = usePlace(`report ${target}`, START_RUN), { value: run, error } = useOp('behaviour.summary', { ref: target }), show = record => change({ hit: record, pid: '', mode: RUN_PARTS[record.split('/')[0]] ?? 'conditions' })
  useEffect(() => { if (focus === place.focus) return; change({ focus }); const record = parseRef(focus)?.record; if (record) show(record) })
  if (error) return <Problem>{error}</Problem>
  if (!run) return <Loading />
  const mark = { hit: place.hit, show, button: (row, label) => <BookmarkButton compact refValue={`${target}#${row.record}`} label={label} /> }
  const modes = [['conditions', t('Conditions')], ['processes', t('Processes')], ['events', t('Events')], ['traces', t('Network and files')], ['signatures', t('Signatures')], ['compare', t('Compare with a program')]]
  return <div>
    <div className="wb-switch mb-3 !px-0" role="tablist" aria-label={t('Views of the report')}>{modes.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={place.mode === id} onClick={() => change({ mode: id, hit: null })}>{label}</button>)}</div>
    <div role="tabpanel">
      <Warnings items={run.warnings} />
      {place.mode === 'conditions' && <Conditions run={run} mark={mark} />}
      {place.mode === 'processes' && <Part title={t('Processes')} note={t('The sandbox starts the sample. Children follow by their parent process ID. Other processes belong to the sample only if something else links them, for example a service that it created.')}><Table label={t('Processes')} rows={run.processes} hit={place.hit} empty={t('The report lists no processes.')} columns={[
        [t('Process'), row => <span className="block" style={{ paddingLeft: row.depth * 14 }}><strong className="wb-mono break-all">{row.name}</strong> <span className="wb-meta">{row.pid}</span></span>, 'sm:min-w-44'], [t('Relation'), row => <Origin value={row.origin} />], [t('Parent'), row => <Code>{row.parent}</Code>], [t('First recorded'), row => <><Seconds value={row.seconds} /><span className="wb-note block !text-[11px]">{row.time?.replace('T', ' ')}</span></>],
        [t('Command line'), row => <Code>{row.command || row.path}</Code>], [t('Account'), row => row.user], [t('Calls'), row => <button type="button" className="fx-ref" onClick={() => change({ mode: 'events', pid: String(row.pid), hit: null })}>{row.callCount}</button>], [t('Actions'), row => mark.button(row, row.name)],
      ]} /></Part>}
      {place.mode === 'events' && <Events run={run} place={place} change={change} mark={mark} />}
      {place.mode === 'traces' && <Traces run={run} mark={mark} />}
      {place.mode === 'signatures' && <Part title={t('Signatures')} note={t('A signature is a rule that matched. Use it as an index of the events, and report the event itself.')}>
        <Table label={t('Signatures')} rows={run.signatures} hit={place.hit} empty={t('No signature matched.')} columns={[[t('Name'), row => <><Code>{row.name}</Code><span className="wb-note block">{row.description}</span>{row.details.map((text, index) => <span key={index} className="wb-mono block break-all text-[11px]">{text}</span>)}</>], [t('Severity'), row => row.severity], [t('Confidence'), row => row.confidence === null ? null : `${row.confidence} %`],
          [t('Events'), row => row.calls.length ? row.calls.map(item => item.found ? <span key={item.record} className="mr-2"><RefLink value={`${target}#${item.record}`}>{item.record}</RefLink></span> : item.found === null ? <span key={item.record} className="wb-note mr-2">{t('{record} was not read', { record: item.record })}</span> : <span key={item.record} className="is-warn mr-2">{t('{record} is not in the report', { record: item.record })}</span>) : <span className="wb-note">{t('names no event')}</span>], [t('Actions'), row => mark.button(row, row.name)]]} />
        {run.score !== null && <p className="mt-3 text-xs">{t('Score of the sandbox: {score}. The makers of the sandbox chose its weights, so a score cannot be checked like an event.', { score: run.score })}</p>}
      </Part>}
      {place.mode === 'compare' && <Capability target={target} place={place} change={change} />}
    </div>
  </div>
}

// ------------------------------------------------------------------------------------------------
export default function BinaryView(props) { return props.type === 'sandbox-report' ? <RunReport {...props} /> : <ProgramFile {...props} /> }

function ProgramFile({ target, type, focus = null, onOffset }) {
  const { t } = useI18n(), [place, change] = usePlace(target, START), { value: file, error } = useOp(`${type}.summary`, { ref: target })
  // A record that was opened from a bookmark, the timeline or an answer is shown here as well, once.
  useEffect(() => {
    if (focus === place.focus) return
    const record = parseRef(focus)?.record ?? null, rva = /^function\/(0x[0-9a-f]+)$/.exec(record ?? '')?.[1]
    change({ focus, ...(record ? { hit: record, mode: modeOf(record), ...(rva ? { where: { rva: Number(rva) }, step: 0 } : {}) } : {}) })
  })
  if (error) return <Problem>{error}</Problem>
  if (!file) return <Loading />
  const modes = [['summary', t('Summary')], ['sections', t('Sections')], ['imports', t('Imports and exports')], ['data', file.format === 'pe' ? t('Resources and version') : t('Build notes')], ['code', t('Code')], ['compare', t('Compare')], ['yara', 'YARA']]
  const shared = { target, file, place, change, onOffset }, { saved } = place
  return <div>
    <div className="wb-switch mb-3 !px-0" role="tablist" aria-label={t('Views of the program')}>{modes.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={place.mode === id} onClick={() => change({ mode: id, hit: null })}>{label}</button>)}</div>
    {saved && <p role="status" className={`wb-banner mb-3 ${saved.problem ? 'is-danger' : ''}`}>{saved.problem ?? <>{t('Saved as')} <RefLink value={saved.id}>{`${saved.id} · ${saved.name}`}</RefLink></>}</p>}
    <div role="tabpanel">
      {place.mode === 'summary' && <><Warnings items={file.warnings} /><Summary {...shared} /></>}
      {place.mode === 'sections' && <Sections {...shared} />}
      {place.mode === 'imports' && <Imports {...shared} />}
      {place.mode === 'data' && <Resources {...shared} />}
      {place.mode === 'code' && <CodeTab {...shared} />}
      {place.mode === 'compare' && <Compare {...shared} />}
      {place.mode === 'yara' && <Rules target={target} onOffset={onOffset} />}
    </div>
    {place.bytes && ['sections', 'data', 'code'].includes(place.mode) && <Bytes target={target} bytes={place.bytes} change={change} onOffset={onOffset} />}
  </div>
}
