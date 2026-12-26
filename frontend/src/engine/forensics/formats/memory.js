/**
 * Raw memory images of 64-bit Windows, read with an ISF symbol file (the format of Volatility 3).
 *
 * The image has no signature, so its type comes from the name (.mem, .vmem). The symbol file is an evidence item of its own. Operations
 * take its reference in `symbols`; without it they search the working copies for an ISF file whose GUID matches the kernel in the
 * image. A symbol file of another kernel build is refused, because its offsets would give plausible nonsense.
 *
 * memory-kernel.js finds the kernel, memory-paging.js translates addresses, memory-symbols.js reads the symbol file and
 * memory-machine.js reads the Windows structures. Parsed state lives in the cache of the evidence filesystem under the image's
 * reference, so a new or edited working copy is parsed again.
 */
import { FormatError, hexRows } from '../bytes.js'
import { LIMITS } from '../limits.js'
import { containerOf, recordRef } from '../refs.js'
import { extractStrings, findIndicators } from '../strings.js'
import { resolve } from '../vfs.js'
import { locateKernel } from './memory-kernel.js'
import { Machine } from './memory-machine.js'
import { KERNEL_HALF, PAGE, SPACE, canonical, hexed, parseAddress } from './memory-paging.js'
import { maybeSymbols, parseSymbols } from './memory-symbols.js'

const MAX_DUMP = 16 * 1024 * 1024, MAX_SEARCH = 32 * 1024 * 1024, MAX_REGIONS = 200000
const readableGuid = guid => guid.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
const describePdb = pdb => `${pdb.name}, GUID ${readableGuid(pdb.guid)}, age ${pdb.age}`
const cached = (vfs, key, make) => { if (!vfs.cache.has(key)) vfs.cache.set(key, make()); return vfs.cache.get(key) }

// -- the image and its symbol file -------------------------------------------------------------
function imageAt(vfs, ref) {
  const target = resolve(vfs, containerOf(ref) ?? ref)
  return cached(vfs, `${target.ref}:$memory`, () => ({ ref: target.ref, file: target.name.split('/').pop(), size: target.bytes().length, kernel: locateKernel(target.bytes()), machine: null }))
}

/** Parsed symbol file at a reference; null (also cached) when `strict` is off and the file is something else. */
function symbolsAt(vfs, ref, strict = true) {
  const target = resolve(vfs, ref), key = `${target.ref}:$isf`, known = vfs.cache.get(key)
  if (known || (known === null && !strict)) return known
  const bytes = target.bytes(), symbols = strict || maybeSymbols(bytes) ? parseSymbols(bytes, { ref: target.ref, name: target.name.split('/').pop() }) : null
  vfs.cache.set(key, symbols)
  return symbols
}
const fits = (symbols, pdb) => Boolean(symbols.pdb) && symbols.pdb.guid === pdb.guid.replaceAll('-', '') && symbols.pdb.age === pdb.age

/** The symbol file for an image. The errors say what is missing, because this is the step that people get stuck on. */
function symbolsFor(vfs, image, wanted) {
  const { pdb } = image.kernel, need = pdb ? `the symbol file for ${describePdb(pdb)}` : 'the symbol file of its kernel'
  if (wanted) {
    const symbols = symbolsAt(vfs, wanted)
    if (pdb && !symbols.pdb) throw new FormatError(`${symbols.name} does not say which kernel it describes. This image needs ${need}`)
    if (pdb && !fits(symbols, pdb)) throw new FormatError(`${symbols.name} describes ${describePdb({ ...symbols.pdb })}, but this image needs ${need}. The offsets would be wrong, so nothing was decoded`)
    return symbols
  }
  const others = [], locked = [], { store } = vfs
  for (const id of [...store.ids(), ...store.derived().map(item => item.id)]) {
    if (id === image.ref) continue
    if (!store.isDerived(id) && !store.hasCopy(id)) { if (/\.json$/i.test(store.item(id).name)) locked.push(`${id} (${store.item(id).name})`); continue }
    let symbols = null
    try { symbols = symbolsAt(vfs, id, false) } catch { /* a damaged JSON file is not the one we look for */ }
    if (symbols && (!pdb || fits(symbols, pdb))) return symbols
    if (symbols) others.push(`${id} (${symbols.name})`)
  }
  throw new FormatError(`This image needs ${need}. ${locked.length ? `Make a working copy of ${locked.join(' or ')} first: it may be that file` : others.length ? `${others.join(' and ')} belongs to another kernel build` : 'No symbol file (ISF, JSON) is among the evidence'}`)
}

function machineAt(vfs, { ref, symbols }) {
  const image = imageAt(vfs, ref), table = symbolsFor(vfs, image, symbols)
  if (image.machine?.symbols !== table) image.machine = new Machine(image.kernel, table)
  return { image, machine: image.machine }
}

// -- plain results -----------------------------------------------------------------------------
/** The command that gives the same answer with Volatility 3, for people who repeat the work on their own computer. */
const volatility = (image, plugin, { before = '', after = '' } = {}) => `vol -f ${image.file} -s symbols ${before}${plugin}${after && ` ${after}`}`
const address = value => (value === null || value === undefined ? null : canonical(value))
const place = value => (value < 0 ? null : hexed(value))
const page = (rows, warnings, what) => { if (rows.length > LIMITS.rows) warnings.push(`Only the first ${LIMITS.rows} of ${rows.length} ${what} are shown`); return rows.slice(0, LIMITS.rows) }

const processRow = (image, item) => ({
  id: item.id, ref: recordRef(image.ref, item.id), pid: item.pid, ppid: item.ppid, name: item.name, file: item.file, offset: address(item.address), physical: place(item.physical), threads: item.threads, session: item.session, created: item.created, exited: item.exited,
  listed: item.listed, scanned: item.scanned, terminated: item.terminated, hidden: item.hidden, freed: item.freed, wow64: item.wow64,
})
const regionRow = region => ({ start: address(region.start), end: address(region.end - 1), size: region.end - region.start, tag: region.tag, protection: region.protection, private: region.isPrivate, commit: region.commit, image: region.image, file: region.file, pages: region.pages, changed: region.dirty })
const moduleRow = item => ({ base: address(item.base), size: item.size, name: item.name, path: item.path, loaded: item.loaded, listed: item.listed })
const connectionRow = (image, item) => ({ id: item.id, ref: recordRef(image.ref, item.id), protocol: item.protocol, local: item.local, localPort: item.localPort, remote: item.remote, remotePort: item.remotePort, state: item.state, pid: item.pid, owner: item.owner, created: item.created, offset: address(item.address), physical: place(item.physical), text: connectionText(item) })

// The same sentence wherever an event is put on the case timeline: from the record table or from the Memory tab.
const endpoint = (host, port) => `${String(host).includes(':') ? `[${host}]` : host}:${port}`
const endpoints = item => `${item.protocol} ${endpoint(item.local, item.localPort)} → ${endpoint(item.remote, item.remotePort)}`
function startText(machine, item) {
  const { parent } = machine.parentOf(item), { command } = machine.environmentOf(item)
  return `${item.name} (PID ${item.pid}) was started by ${parent ? `${parent.name} (PID ${parent.pid})` : `PID ${item.ppid}`}${command ? `: ${command}` : ''}`
}
const exitId = item => item.id.replace('process/', 'exit/'), exitText = item => `${item.name} (PID ${item.pid}) ended`
const connectionText = item => `${item.owner ?? 'Unknown process'} (PID ${item.pid ?? '?'}) ${endpoints(item)}${item.state ? ` ${item.state}` : ''}`
const moduleText = item => `Kernel module ${item.name} at ${canonical(item.base)}${item.listed ? '' : ', found by the pool scan only'}`

function choose(machine, { id, pid }) {
  const rows = machine.processes(), wanted = id ? String(id).split('#').pop() : null, found = rows.find(row => (wanted ? row.id === wanted : row.pid === Number(pid)))
  if (!found) throw new FormatError(`No process ${wanted ?? pid} was found in this image`)
  return found
}
/** The address space that an operation asks for: a process, or the kernel when none is named. */
function spaceOf(machine, args) {
  const process = args.id || (args.pid !== undefined && args.pid !== null && args.pid !== '') ? choose(machine, args) : null
  return { process, space: process ? machine.user(process) : machine.space }
}

/** Processes in tree order. `rails` tells for every ancestor level whether its line continues below this row. */
function treeRows(machine, items) {
  const children = new Map(), roots = [], seen = new Set(), rows = [], order = (a, b) => (a.created?.ms ?? 0) - (b.created?.ms ?? 0) || a.pid - b.pid
  for (const item of items) {
    const { parent, reused } = machine.parentOf(item)
    if (parent && items.includes(parent)) children.set(parent, [...(children.get(parent) ?? []), item])
    else roots.push({ item, orphan: reused ? 'reused' : item.ppid ? 'gone' : null })
  }
  const visit = (item, rails, last, orphan) => {
    if (seen.has(item) || rails.length > 200) return
    seen.add(item)
    rows.push({ item, depth: rails.length, rails, last, orphan })
    const below = (children.get(item) ?? []).sort(order)
    below.forEach((child, index) => visit(child, [...rails, !last], index === below.length - 1, null))
  }
  roots.sort((a, b) => order(a.item, b.item)).forEach(({ item, orphan }, index) => visit(item, [], index === roots.length - 1, orphan))
  for (const item of items) if (!seen.has(item)) visit(item, [], true, 'gone')  // two processes that name each other as parent
  return rows
}

const REASONS = {
  'write-execute': 'The region can be written and executed', 'changed-code': 'The region may only be read and executed, but its pages were changed after they were mapped', private: 'It is private memory: no file on disk explains the code', 'unusual-mapping': 'It is mapped with a protection that the loader does not use for program files',
  mz: 'It starts with the letters MZ, like a program file', prologue: 'It starts with bytes that many x86 functions start with',
}
const CAVEAT = 'This is a lead and not proof. Browsers, .NET, Java and other runtimes compile code while they run and keep it in the same kind of memory.'

// -- records for tables, bookmarks and the timeline ----------------------------------------------
function memoryRecords(bytes, { ref, vfs, symbols }) {
  if (!vfs) throw new FormatError('Processes can only be listed together with the symbol file. Open the Memory tab')
  const { machine } = machineAt(vfs, { ref, symbols }), { kernel, system } = machine.info(), processes = machine.processes(), modules = machine.modules(), connections = machine.connections(), rows = []
  const status = item => (item.hidden ? 'hidden' : item.terminated ? (item.listed ? 'ended, still listed' : 'ended') : 'running'), warnings = [...machine.warnings]
  for (const item of processes) {
    rows.push({ id: item.id, cells: { type: 'process', pid: item.pid, ppid: item.ppid, name: item.name, status: status(item), detail: machine.environmentOf(item).command || item.file || '' }, stamp: item.created, kind: 'Process started', text: startText(machine, item) })
    if (item.exited) rows.push({ id: exitId(item), cells: { type: 'exit', pid: item.pid, ppid: item.ppid, name: item.name, status: 'ended', detail: item.exited.iso }, stamp: item.exited, kind: 'Process ended', text: exitText(item) })
  }
  for (const item of connections) rows.push({ id: item.id, cells: { type: 'connection', pid: item.pid ?? '', ppid: '', name: item.owner ?? '', status: item.state || 'open', detail: endpoints(item) }, stamp: item.created, kind: 'Connection created', text: connectionText(item) })
  for (const item of modules) rows.push({ id: item.id, cells: { type: 'module', pid: '', ppid: '', name: item.name ?? '', status: item.listed ? 'loaded' : 'not listed', detail: `${item.path ?? ''} at ${canonical(item.base)}` }, stamp: item.loaded, kind: 'Kernel module', text: moduleText(item) })
  return {
    title: 'Memory image', columns: ['type', 'pid', 'ppid', 'name', 'status', 'detail'], rows: page(rows, warnings, 'records'), warnings,
    info: { 'Windows version': `${system.version}.${system.build}`, 'Build string': system.lab ?? '', 'Memory captured': system.time?.iso ?? '', 'System started': system.booted?.iso ?? '', 'Kernel base': kernel.base, 'Kernel page table': kernel.dtb, 'Symbol file': machine.symbols.name },
  }
}

// -- operations ------------------------------------------------------------------------------
const OPS = {
  /**
   * The machine and the kernel. Works without a symbol file and then says in `problem` which file is needed. Every process has a page
   * table that maps the kernel; only the symbols tell which one belongs to System, so `dtbOwner` is null without them.
   */
  'memory.info'({ vfs }, { ref, symbols }) {
    const image = imageAt(vfs, ref), { kernel } = image
    let machine = null, problem = null
    try { machine = machineAt(vfs, { ref, symbols }).machine } catch (error) { if (!(error instanceof FormatError)) throw error; problem = error.message }
    const pages = kernel.pages.reduce((sum, item) => sum + item.size / PAGE, 0)
    if (!machine) {
      return { ref: image.ref, size: image.size, symbols: null, problem, kernel: { base: canonical(kernel.base), size: kernel.size, built: kernel.built, dtb: hexed(kernel.space.root), dtbOwner: null, pdb: kernel.pdb?.name ?? null, guid: kernel.pdb?.guid ?? null, age: kernel.pdb?.age ?? null, debuggerBlock: address(kernel.block) }, system: { ...kernel.system, lab: null, processors: null }, kernelPages: pages, counts: null, command: volatility(image, 'windows.info'), warnings: kernel.warnings }
    }
    const processes = machine.processes(), modules = machine.modules(), count = test => processes.filter(test).length
    return {
      ref: image.ref, size: image.size, symbols: { ref: machine.symbols.ref, name: machine.symbols.name, format: machine.symbols.format, producer: machine.symbols.producer, ...machine.symbols.pdb && { pdb: machine.symbols.pdb.name, guid: readableGuid(machine.symbols.pdb.guid), age: machine.symbols.pdb.age } }, problem, ...machine.info(), kernelPages: pages,
      counts: { processes: processes.length, listed: count(item => item.listed), scanned: count(item => item.scanned), hidden: count(item => item.hidden), terminated: count(item => item.terminated), modules: modules.length, unlistedModules: modules.filter(item => !item.listed).length, connections: machine.connections().length },
      command: volatility(image, 'windows.info'), warnings: machine.warnings,
    }
  },

  /** Every process with how it was found: on the active list, by the pool scan, or both. */
  'memory.processes'({ vfs }, args) {
    const { image, machine } = machineAt(vfs, args), rows = machine.processes().map(item => ({ ...processRow(image, item), parent: machine.parentOf(item).parent?.name ?? null, text: startText(machine, item) })), count = test => rows.filter(test).length
    return { rows, counts: { listed: count(row => row.listed), scanned: count(row => row.scanned), hidden: count(row => row.hidden), terminated: count(row => row.terminated) }, commands: { list: volatility(image, 'windows.pslist'), scan: volatility(image, 'windows.psscan') }, warnings: machine.warnings }
  },

  /** Rows in tree order. `scope: 'list'` uses the active list alone, which is what windows.pstree does. */
  'memory.tree'({ vfs }, { scope = 'all', ...args }) {
    const { image, machine } = machineAt(vfs, args), items = machine.processes().filter(item => scope !== 'list' || item.listed)
    const rows = treeRows(machine, items).map(({ item, depth, rails, last, orphan }) => ({ ...processRow(image, item), depth, rails, last, orphan, command: machine.environmentOf(item).command, text: startText(machine, item) }))
    return { rows, command: volatility(image, 'windows.pstree'), warnings: machine.warnings }
  },

  'memory.process'({ vfs }, args) {
    const { image, machine } = machineAt(vfs, args), item = choose(machine, args), start = machine.environmentOf(item), { parent, reused } = machine.parentOf(item), brief = other => ({ id: other.id, pid: other.pid, name: other.name })
    const warnings = [], modules = page(machine.modulesOf(item), warnings, 'modules'), regions = page(machine.regions(item), warnings, 'regions'), handles = page(machine.handles(item), warnings, 'handles')
    return {
      ...processRow(image, item), text: startText(machine, item), exit: item.exited && { ref: recordRef(image.ref, exitId(item)), text: exitText(item) }, parent: parent && brief(parent), orphan: parent || !item.ppid ? null : reused ? 'reused' : 'gone', children: machine.processes().filter(other => machine.parentOf(other).parent === item).map(brief),
      root: hexed(item.root ?? 0), peb: address(item.peb), base: address(start.base), debugged: start.debugged === null ? null : Boolean(start.debugged), path: start.path, command: start.command, directory: start.directory, title: start.title, desktop: start.desktop, notes: start.notes,
      token: machine.tokenOf(item), links: machine.links(item), environment: page(start.variables, warnings, 'environment variables'), modules: modules.map(row => ({ ...moduleRow(row), inMemory: row.inMemory, inInitialization: row.inInitialization })), regions: regions.map(regionRow),
      threadList: page(machine.threads(item), warnings, 'threads').map(row => ({ tid: row.tid, created: row.created, start: address(row.start), file: row.file, unbacked: row.unbacked })), handles: handles.map(row => ({ value: row.value, kind: row.kind, name: row.name, access: row.access, object: address(row.object) })),
      connections: machine.connections().filter(row => row.pid === item.pid).map(row => connectionRow(image, row)), warnings: [...warnings, ...machine.warnings],
      // Volatility walks the active list to find a process. For one that is not on it, two plugins accept the physical offset
      // of the process object instead; the others have no way to reach it, so there is no command to show. The two scans
      // have no filter: they list threads and connections of all processes.
      commands: Object.fromEntries([['command', 'windows.cmdline'], ['modules', 'windows.dlllist', true], ['regions', 'windows.vadinfo'], ['handles', 'windows.handles', true], ['environment', 'windows.envars'], ['token', 'windows.getsids'], ['privileges', 'windows.privileges']]
        .map(([key, plugin, byOffset]) => [key, item.listed ? volatility(image, plugin, { after: `--pid ${item.pid}` }) : byOffset && item.physical >= 0 ? volatility(image, plugin, { after: `--offset ${hexed(item.physical)}` }) : null])
        .concat([['threads', volatility(image, 'windows.thrdscan')], ['connections', volatility(image, 'windows.netscan')]])),
    }
  },

  /** Hex rows of a range of one process, or of the kernel when no process is named. Pages that the image does not hold are `gaps`. */
  'memory.region'({ vfs }, { length = 4096, ...args }) {
    const { image, machine } = machineAt(vfs, args), { process, space } = spaceOf(machine, args), at = parseAddress(args.address), start = at - at % 16, end = Math.min(start + Math.max(16, Math.min(Number(length) || 0, LIMITS.sliceBytes)), SPACE), rows = [], gaps = []
    for (let from = start; from < end;) {
      const to = Math.min(from - from % PAGE + PAGE, end), bytes = space.tryRead(from, to - from)
      if (bytes) { const physical = space.physical(from); for (const row of hexRows(bytes, 0)) rows.push({ address: canonical(from + row.offset), physical: hexed(physical + row.offset), hex: row.hex, ascii: row.ascii }) }
      else { const { state } = space.explain(from), last = gaps.at(-1); if (last && last.state === state && last.next === from) { last.next = to; last.end = canonical(to - 1) } else gaps.push({ start: canonical(from), end: canonical(to - 1), state, next: to }) }
      from = to
    }
    const region = process && start < KERNEL_HALF ? machine.regionAt(process, at) : null
    return { start: canonical(start), end: canonical(end - 1), region: region && regionRow(region), rows, gaps: gaps.map(gap => ({ start: gap.start, end: gap.end, state: gap.state })), command: process?.listed && region ? volatility(image, 'windows.vadinfo', { before: '-o out ', after: `--pid ${process.pid} --address ${canonical(region.start)} --dump` }) : null }
  },

  /**
   * Strings in the memory of a process with virtual and physical addresses. Without `address`, all private regions are searched (heap,
   * stack and other memory that belongs to the process alone); with it, the region or range at that address.
   */
  'memory.strings'({ vfs }, { min = 6, query = '', length, ...args }) {
    const { image, machine } = machineAt(vfs, args), process = choose(machine, args), space = machine.user(process), warnings = [], runs = [], regions = machine.regions(process)
    let ranges
    if (args.address === undefined || args.address === null || args.address === '') ranges = regions.filter(region => region.isPrivate && region.pages).map(region => [region.start, region.end])
    else { const at = parseAddress(args.address), region = machine.regionAt(process, at), size = Number(length) || 0; if (!region && !size) throw new FormatError(`${canonical(at)} is in no region of ${process.name} (${process.pid}). Give a length to search it anyway`); ranges = [size ? [at, Math.min(at + size, SPACE)] : [region.start, region.end]] }
    let budget = MAX_SEARCH
    for (const [from, to] of ranges) {
      for (const { virtual } of machine.pagesOf(process, from - from % PAGE, to)) {
        if ((budget -= PAGE) < 0) break
        const start = Math.max(virtual, from), end = Math.min(virtual + PAGE, to), last = runs.at(-1)
        if (last && last.end === start) last.end = end
        else runs.push({ start, end })
      }
    }
    if (budget < 0) warnings.push(`Only the first ${MAX_SEARCH / 1024 / 1024} MB of this memory were searched`)
    const found = [], needle = String(query).toLowerCase()
    for (const run of runs) {
      const result = extractStrings(space.tryRead(run.start, run.end - run.start), { min: Math.max(3, Number(min) || 6), base: run.start })
      for (const warning of result.warnings) if (!warnings.includes(warning)) warnings.push(warning)
      found.push(...result.strings)
    }
    const matched = found.filter(item => !needle || item.value.toLowerCase().includes(needle))
    if (matched.length > LIMITS.strings) warnings.push(`Only the first ${LIMITS.strings} of ${matched.length} strings are listed`)
    return {
      strings: matched.slice(0, LIMITS.strings).map(item => ({ address: canonical(item.offset), physical: hexed(space.physical(item.offset)), value: item.value.slice(0, 2000), encoding: item.encoding })), total: matched.length, searched: runs.reduce((sum, run) => sum + run.end - run.start, 0),
      indicators: findIndicators(found.slice(0, LIMITS.strings)).map(item => ({ kind: item.kind, value: item.value, addresses: item.offsets.slice(0, 20).map(offset => canonical(offset)) })), command: process.listed ? volatility(image, 'windows.memmap', { before: '-o out ', after: `--pid ${process.pid} --dump` }) : null, warnings,
    }
  },

  /** Private executable memory of all running processes. Volatility walks the active list, so `listed: false` rows are ours alone. */
  'memory.malfind'({ vfs }, args) {
    const { image, machine } = machineAt(vfs, args), wanted = args.id || args.pid ? [choose(machine, args)] : machine.processes().filter(item => !item.terminated)
    const rows = [], warnings = [...machine.warnings]
    let budget = MAX_REGIONS
    for (const item of wanted) {
      if ((budget -= machine.regions(item).length) < 0) { warnings.push(`The search stopped at ${item.name} (${item.pid}), because this image describes more than ${MAX_REGIONS} memory regions`); break }
      for (const { region, start, reasons } of machine.suspicious(item)) {
        rows.push({
          id: `${item.id}/${hexed(region.start)}`, process: item.id, ref: recordRef(image.ref, item.id), pid: item.pid, name: item.name, listed: item.listed, ...regionRow(region),
          reasons: reasons.map(id => ({ id, text: REASONS[id] })), hex: start ? hexRows(start, 0).map((row, index) => ({ address: canonical(region.start + index * 16), hex: row.hex, ascii: row.ascii })) : [],
        })
      }
    }
    return { rows, caveat: CAVEAT, command: volatility(image, 'windows.malware.malfind'), warnings }
  },

  /** Kernel modules and drivers: the list that Windows keeps, and what the pool scan finds besides it. */
  'memory.modules'({ vfs }, args) {
    const { image, machine } = machineAt(vfs, args), rows = machine.modules().map(item => ({ id: item.id, ref: recordRef(image.ref, item.id), name: item.name, path: item.path, base: address(item.base), size: item.size, listed: item.listed, loaded: item.loaded, text: moduleText(item) }))
    return { rows, commands: { list: volatility(image, 'windows.modules'), scan: volatility(image, 'windows.modscan') }, warnings: machine.warnings }
  },

  'memory.connections'({ vfs }, args) {
    const { image, machine } = machineAt(vfs, args), rows = machine.connections().map(item => { const owner = machine.processes().find(other => other.pid === item.pid); return { ...connectionRow(image, item), process: owner?.id ?? null, hidden: owner?.hidden ?? false } })
    return { rows, command: volatility(image, 'windows.netscan'), warnings: machine.warnings }
  },

  /** One virtual address through all page tables. */
  'memory.translate'({ vfs }, args) {
    const { image, machine } = machineAt(vfs, args), { process, space } = spaceOf(machine, args), at = parseAddress(args.address), result = space.explain(at)
    return { address: canonical(at), process: process && { id: process.id, pid: process.pid, name: process.name }, root: hexed(space.root), ...result, physical: result.physical === null ? null : hexed(result.physical), command: !process || process.listed ? volatility(image, 'windows.memmap', { after: `--pid ${process?.pid ?? 4}` }) : null }
  },

  /** Takes a region out of the image as a derived artifact. Pages that the image does not hold become zeros and are counted. */
  'memory.dump'({ vfs, store }, { length, ...args }) {
    const { image, machine } = machineAt(vfs, args), process = choose(machine, args), space = machine.user(process), at = parseAddress(args.address), region = machine.regionAt(process, at), size = Number(length) || 0
    if (!region && !size) throw new FormatError(`${canonical(at)} is in no region of ${process.name} (${process.pid})`)
    const start = size ? at : region.start, end = size ? at + size : region.end
    if (end - start > MAX_DUMP) throw new FormatError(`This region has ${end - start} bytes. Give a length of at most ${MAX_DUMP} bytes`)
    const data = new Uint8Array(end - start)
    let missing = 0
    for (let from = start; from < end;) { const to = Math.min(from - from % PAGE + PAGE, end), bytes = space.tryRead(from, to - from); if (bytes) data.set(bytes, from - start); else missing++; from = to }
    if (missing * PAGE >= end - start) throw new FormatError('No page of this range is in the image, so there is nothing to take out')
    return { ...store.addDerived({ parent: image.ref, name: `pid.${process.pid}.vad.${hexed(start)}-${hexed(end - 1)}.dmp`, method: 'Dumped from process memory', data }), start: canonical(start), end: canonical(end - 1), missing }
  },
}

export default { openers: {}, readers: { memory: memoryRecords }, views: { memory: ['processes'] }, ops: OPS }
