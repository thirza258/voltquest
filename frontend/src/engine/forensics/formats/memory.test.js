// Volatility 3 read the same image with the same symbol file (scripts/forensics_cases/crosscheck/memory.py). Every comparison below
// is exact in both directions: what our reader finds and Volatility does not is an error here, and the other way round.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FormatError, encode, isZero } from '../bytes.js'
import { dispatch } from '../dispatch.js'
import { EvidenceStore } from '../evidence.js'
import { gunzip } from '../inflate.js'
import { sha256Hex } from '../hash.js'
import { createVfs, invalidate } from '../vfs.js'
import { damageReport } from './robustness.js'
import memory from './memory.js'
import { ipText } from './memory-machine.js'
import { PAGE, Physical, SPACE, Space, canonical, parseAddress } from './memory-paging.js'

const dir = new URL('../../../../../scripts/forensics_cases/golden/memory/', import.meta.url)
const golden = JSON.parse(readFileSync(new URL('golden.json', dir), 'utf8')), { results } = golden
const unpack = name => gunzip(new Uint8Array(readFileSync(new URL(`${name}.gz`, dir)))).data
const image = unpack(golden.image.name), symbols = new Uint8Array(readFileSync(new URL(golden.symbols.name, dir)))

/** A case with working copies, as a learner would have it. */
function open(files, { copies = true } = {}) {
  const store = new EvidenceStore('test')
  for (const [index, [name, bytes]] of Object.entries(files).entries()) { const id = `EV-00${index + 1}`; store.load({ id, name }, bytes); if (copies) store.makeCopy(id) }
  return { store, vfs: createVfs(store) }
}
/** The same without hashing 8 MB each time, for tests that read many variants of an image. */
const quick = (bytes, isf = symbols) => {
  const files = { 'EV-001': { name: 'x.mem', bytes }, 'EV-002': { name: 's.json', bytes: isf } }
  const store = { ids: () => Object.keys(files), item: id => files[id], bytes: id => files[id].bytes, hasCopy: () => true, isDerived: () => false, derived: () => [], addDerived: ({ data, ...rest }) => ({ id: 'DV-001', ...rest, size: data.length }) }
  return { store, vfs: createVfs(store) }
}

const state = open({ 'ltg-ws07.mem': image, 'voltquest-ntkrnlmp.json': symbols })
const run = (op, args = {}, where = state) => dispatch(where, op, { ref: 'EV-001', ...args })
const list = run('memory.processes').rows, details = new Map(list.map(row => [row.id, run('memory.process', { id: row.id })])), listed = [...details.values()].filter(item => item.listed)
const at48 = address => (address === null ? null : Number(BigInt(address) & 0xffffffffffffn))  // Volatility prints most addresses without the upper 16 bits
const seconds = stamp => (stamp ? `${stamp.iso.slice(0, 19)}+00:00` : null)  // and drops fractions of a second
const same = (ours, theirs) => { const order = rows => rows.map(row => JSON.stringify(row)).sort(); expect(theirs.length).toBeGreaterThan(0); expect(order(ours)).toEqual(order(theirs)) }
const perProcess = (items, pick) => items.flatMap(item => pick(item).map(row => [item.pid, ...row]))

describe('agrees with Volatility 3', () => {
  it('uses the files that Volatility read', () => {
    expect(golden).toMatchObject({ tool: 'Volatility 3', version: '2.28.2', image: { sha256: sha256Hex(image), size: image.length }, symbols: { sha256: sha256Hex(symbols) } })
    expect(golden.note).toContain('not a capture of a real system')
  })

  it('windows.info: kernel, page table, version and times', () => {
    const { kernel, system, symbols: used, problem } = run('memory.info'), theirs = results.info
    expect(problem).toBeNull()
    expect([at48(kernel.base), kernel.dtb, at48(kernel.debuggerBlock)]).toEqual([Number(theirs['Kernel Base']), theirs.DTB, Number(theirs.KdDebuggerDataBlock)])
    expect([system.lab, String(system.processors), system.root, system.version, String(system.build), seconds(system.time).replace('T', ' ')]).toEqual([theirs.NTBuildLab, theirs.KeNumberProcessors, theirs.NtSystemRoot, `${theirs.NtMajorVersion}.${theirs.NtMinorVersion}`, theirs['Major/Minor'].split('.')[1], theirs.SystemTime])
    expect(system.booted.iso).toBe('2026-03-09T00:41:12.2500000Z')
    expect(used).toMatchObject({ ref: 'EV-002', guid: kernel.guid, age: kernel.age, pdb: 'ntkrnlmp.pdb' })
  })

  const row = item => [item.pid, item.ppid, item.name, at48(item.offset), item.threads, item.session, seconds(item.created), seconds(item.exited)]
  it('windows.pslist and windows.psscan: the two ways to find processes', () => {
    same(list.filter(item => item.listed).map(row), results.pslist)
    same(list.filter(item => item.scanned).map(row), results.psscan)
  })

  it('tells an ended process from one that was taken off the list', () => {
    const extra = list.filter(item => !item.listed)
    expect(extra.map(item => [item.pid, item.hidden, item.terminated, item.freed])).toEqual([[6120, false, true, true], [6388, true, false, false]])
    expect(list.find(item => item.pid === 5004)).toMatchObject({ listed: true, scanned: true, terminated: true, hidden: false, freed: false })
    expect(details.get('process/6388').links).toEqual({ next: 'SearchProtocol (5004)', previous: 'conhost.exe (6044)', nextPointsBack: false, previousPointsBack: false })
    expect(details.get('process/6044').links).toMatchObject({ next: 'SearchProtocol (5004)', nextPointsBack: true, previousPointsBack: true })
    // A freed or ended process has no user memory left, but its full path survives in kernel memory.
    expect(details.get('process/6120')).toMatchObject({ command: null, notes: ['ended'], modules: [], regions: [], file: '\\Device\\HarddiskVolume3\\Windows\\System32\\setup-helper.exe' })
  })

  it('windows.pstree: depth, start file, command line and path', () => {
    same(run('memory.tree', { scope: 'list' }).rows.map(item => [item.depth, item.pid, item.ppid, item.file, item.command, details.get(item.id).path]), results.pstree)
    const all = run('memory.tree').rows, depth = pid => all.find(item => item.pid === pid).depth
    expect(all).toHaveLength(list.length)
    expect([4716, 5240, 5812, 6120, 6388].map(depth)).toEqual([0, 1, 2, 3, 4])  // the hidden process hangs below the ended one
    expect(all.find(item => item.pid === 4716).orphan).toBe('gone')
  })

  it('windows.cmdline, windows.envars, windows.getsids, windows.privileges, windows.sessions', () => {
    same(listed.map(item => [item.pid, item.name, item.command]), results.cmdline)
    same(perProcess(listed, item => item.environment.map(one => [one.name, one.value])), results.envars)
    same(perProcess(listed, item => (item.token ? [item.token.sid, ...item.token.groups.map(group => group.sid), item.token.integritySid].map(sid => [sid]) : [])), results.getsids.filter(([, sid]) => sid.startsWith('S-')))
    expect(results.getsids.filter(([, sid]) => !sid.startsWith('S-'))).toEqual([[5004, 'Token unreadable']])  // Volatility's words for "no token": the process has ended
    expect(details.get('process/5004').token).toBeNull()
    same(perProcess(listed, item => (item.token?.privileges ?? []).map(one => [one.name, ['Present', ...(one.enabled ? ['Enabled'] : []), ...(one.byDefault ? ['Default'] : [])].join(',')])), results.privileges)
    same(listed.map(item => [item.pid, item.session]), results.sessions.map(([pid, session]) => [pid, session]))
    expect(details.get('process/6388').token).toMatchObject({ integrity: 'High', groups: expect.arrayContaining([{ sid: 'S-1-5-32-544', name: 'Administrators' }]) })
    expect(details.get('process/5812').token.integrity).toBe('Medium')
  })

  it('windows.dlllist and windows.malware.ldrmodules: loaded and unlisted modules', () => {
    const loaded = item => item.modules.filter(one => one.listed).map(one => [at48(one.base), one.size, one.name, one.path, seconds(one.loaded)])
    same(perProcess(listed, loaded), results.dlllist)
    // ldrmodules also names regions that start with MZ and belong to no file; those are the subject of malfind.
    same(perProcess(listed, item => item.modules.map(one => [at48(one.base), one.listed, one.inInitialization, one.inMemory, item.regions.find(region => region.start === one.base).file])), results.ldrmodules.filter(one => one[5] !== null))
    const hidden = details.get('process/6388')
    expect(results.unlinked).toMatchObject({ pid: 6388, physical: Number(hidden.physical) })
    same(perProcess([hidden], loaded), results.unlinked.dlllist)
    expect(hidden.modules.filter(one => !one.listed).map(one => one.name)).toEqual(['sync-hook.dll'])
  })

  it('windows.vadinfo: regions with protection, tag and file', () => {
    same(perProcess(listed, item => item.regions.map(one => [Number(one.start), Number(one.end), one.tag, one.protection, one.commit, Number(one.private), one.file])), results.vadinfo)
  })

  it('windows.malware.malfind: executable memory without a file', () => {
    const { rows, caveat } = run('memory.malfind'), bytes = one => one.hex.flatMap(line => line.hex).join(' '), mz = one => (one.reasons.some(reason => reason.id === 'mz') ? 'MZ header' : null)
    expect(rows.every(one => one.listed)).toBe(true)
    same(rows.map(one => [one.pid, one.name, Number(one.start), Number(one.end), one.tag, one.protection, mz(one), bytes(one)]), results.malfind)
    expect(rows.find(one => one.pid === 6740).reasons.map(reason => reason.id)).toEqual(['changed-code', 'private'])
    expect(caveat).toMatch(/not proof.*compile code while they run/)
  })

  it('windows.handles: values, types, access rights and names', () => {
    const handles = item => item.handles.map(one => [one.value, one.kind, one.access, one.name])
    same(perProcess(listed, handles), results.handles)
    same(perProcess([details.get('process/6388')], handles), results.unlinked.handles)
  })

  it('windows.thrdscan: threads with their start address', () => {
    same(perProcess([...details.values()], item => item.threadList.map(one => [one.tid, at48(one.start), one.file, seconds(one.created)])), results.threads.map(([pid, tid, , start, file, created]) => [pid, tid, start, file, created]))
    expect(details.get('process/6512').threadList.filter(one => one.unbacked).map(one => one.start)).toEqual(['0x2b4c0000010'])
  })

  it('windows.modules, windows.modscan and windows.netscan', () => {
    const modules = run('memory.modules').rows, module = one => [at48(one.base), one.size, one.name, one.path]
    same(modules.filter(one => one.listed).map(module), results.modules)
    same(modules.map(module), results.modscan)
    expect(modules.filter(one => !one.listed).map(one => one.name)).toEqual(['ltgflt.sys'])
    const { rows } = run('memory.connections')
    same(rows.map(one => [one.protocol, one.local, one.localPort, one.remote, one.remotePort, one.state, one.pid, one.owner, seconds(one.created)]), results.netscan)
    expect(rows.filter(one => one.hidden).map(one => [one.process, one.remote])).toEqual([['process/6388', '203.0.113.77']])
  })

  it('windows.memmap: every page of two address spaces, translated the same way', () => {
    const own = Math.floor(at48(run('memory.translate', { address: '0xfffff78000000000' }).address) / 2 ** 39)
    expect(own).toBe(0x1ef)
    for (const [pid, theirs] of Object.entries(results.memmap)) {
      const selfMap = virtual => run('memory.translate', { pid, address: virtual }).steps[0].next === details.get(`process/${pid}`).root
      const ours = new Space(new Physical(image), Number(details.get(`process/${pid}`).root)).pages(0, SPACE)
      expect(ours.truncated).toBe(false)
      same(ours.pages.map(one => [one.virtual, one.physical, one.size]), theirs.filter(([virtual]) => !selfMap(virtual)))
      for (const [virtual, physical] of theirs.slice(0, 40)) expect(Number(run('memory.translate', { pid, address: virtual }).physical)).toBe(physical)
    }
  })

  it('windows.vadinfo --dump: the same bytes, with zeros for pages that are not in memory', () => {
    expect(results.dumps).toHaveLength(2)
    for (const [pid, start, name, size, sha256] of results.dumps) expect(run('memory.dump', { pid, address: start })).toMatchObject({ parent: 'EV-001', method: 'Dumped from process memory', name, size, sha256, id: expect.stringMatching(/^DV-/) })
    expect(run('memory.dump', { pid: 6512, address: '2b4d0000000' }).missing).toBe(1)
  })

  it('reads a second snapshot of the machine', () => {
    const later = unpack(golden.later.name)
    expect(sha256Hex(later)).toBe(golden.later.sha256)
    const where = quick(later), rows = run('memory.processes', {}, where).rows
    same(rows.filter(item => item.listed).map(row), golden.later.pslist)
    same(rows.filter(item => item.scanned).map(row), golden.later.psscan)
    same(run('memory.connections', {}, where).rows.map(one => [one.protocol, one.local, one.localPort, one.remote, one.remotePort, one.state, one.pid, one.owner, seconds(one.created)]), golden.later.netscan)
    expect(rows.find(item => item.pid === 5240)).toMatchObject({ terminated: true, listed: false })
    expect(rows.find(item => item.pid === 6388).offset).toBe(list.find(item => item.pid === 6388).offset)
  })
})

describe('memory contents', () => {
  it('shows bytes with virtual and physical addresses, and says why a page is missing', () => {
    const { rows, gaps, region } = run('memory.region', { pid: 6512, address: '0x2b4d0000000', length: 5 * PAGE })
    expect(region).toMatchObject({ protection: 'PAGE_READWRITE', pages: 4 })
    expect(rows).toHaveLength(4 * 256)
    expect(rows[0]).toMatchObject({ address: '0x2b4d0000000', ascii: 'page 0 of the no' })
    expect(rows.find(line => line.address === '0x2b4d0002000').ascii).toBe('page 2 of the no')  // in transition: still there
    expect(gaps).toEqual([{ start: '0x2b4d0003000', end: '0x2b4d0003fff', state: 'paged-out' }])
    for (const line of [rows[0], rows[700]]) expect(line.hex.map(pair => parseInt(pair, 16))).toEqual([...image.subarray(Number(line.physical), Number(line.physical) + 16)])
    expect(run('memory.region', { pid: 6512, address: '0x2b4c0001000', length: 64 }).gaps[0].state).toBe('empty')
    expect(run('memory.region', { address: '0xfffff80224a00000', length: 16 }).rows[0].ascii.slice(0, 2)).toBe('MZ')  // kernel memory needs no process
    expect(run('memory.region', { pid: 6512, address: '0x2b4d0000000', length: 10 ** 9 }).rows.length).toBeLessThanOrEqual(4096)
  })

  it('finds strings of a process in both encodings', () => {
    const { strings, indicators, warnings, total } = run('memory.strings', { pid: 6388 }), find = text => strings.find(item => item.value.includes(text))
    expect(warnings).toEqual([])
    expect(total).toBe(strings.length)
    expect(find('GET /v1/tasks?host=LTG-WS07')).toMatchObject({ encoding: 'utf-16le' })
    const request = find('POST /v1/files HTTP/1.1')
    expect(request.encoding).toBe('ascii')
    expect(new TextDecoder().decode(image.subarray(Number(request.physical), Number(request.physical) + 14))).toBe('POST /v1/files')
    expect(indicators.map(item => item.value)).toContain('sync.lintang-update.example')
    expect(run('memory.strings', { pid: 6388, query: 'price-list' }).strings.map(item => item.value)).toEqual(['queued: C:\\Users\\mira\\Documents\\price-list.xlsx'])
    expect(run('memory.strings', { pid: 6512, address: '0x2b4c0000000' }).strings.map(item => item.value).join()).toMatch(/^VoltQuest teaching bytes\. This region starts with the letters MZ/)
    expect(() => run('memory.strings', { pid: 6512, address: '0x10000' })).toThrow(/is in no region of notepad\.exe/)
  })

  it('is recognised by its name, because the image has no signature', () => {
    expect(run('fs.stat')).toMatchObject({ kind: { type: 'memory' }, views: expect.arrayContaining(['processes', 'records']) })
  })

  it('gives the matching Volatility command, or none where Volatility cannot follow', () => {
    expect(run('memory.processes').commands).toEqual({ list: 'vol -f ltg-ws07.mem -s symbols windows.pslist', scan: 'vol -f ltg-ws07.mem -s symbols windows.psscan' })
    expect(details.get('process/6512').commands.regions).toBe('vol -f ltg-ws07.mem -s symbols windows.vadinfo --pid 6512')
    expect(details.get('process/6388').commands).toMatchObject({ command: null, regions: null, modules: 'vol -f ltg-ws07.mem -s symbols windows.dlllist --offset 0x660060' })
  })

  it('has stable records for tables, bookmarks and the timeline', () => {
    const view = memory.readers.memory(image, { ref: 'EV-001', vfs: state.vfs }), ids = view.rows.map(one => one.id), find = id => view.rows.find(one => one.id === id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(view.warnings).toEqual([])
    expect(find('process/6388')).toMatchObject({ kind: 'Process started', cells: { status: 'hidden', ppid: 6120 }, stamp: { iso: '2026-03-09T07:02:57.4800000Z', zone: 'utc' } })
    expect(find('exit/6120')).toMatchObject({ kind: 'Process ended', stamp: { iso: '2026-03-09T07:02:58.9300000Z' } })
    expect(ids.filter(id => id.startsWith('connection/'))).toHaveLength(results.netscan.length)
    expect(view.rows.filter(one => one.cells.status === 'not listed').map(one => one.cells.name)).toEqual(['ltgflt.sys'])
    // The Memory tab puts the same sentences on the timeline as the record table.
    for (const one of [...run('memory.tree').rows, ...run('memory.processes').rows, ...run('memory.connections').rows, ...run('memory.modules').rows]) expect(find(one.id).text).toBe(one.text)
    expect(details.get('process/6120').exit).toEqual({ ref: 'EV-001#exit/6120', text: find('exit/6120').text })
    expect(() => structuredClone([view, run('memory.info'), run('memory.tree'), [...details.values()]])).not.toThrow()
    expect(() => memory.readers.memory(image, { ref: 'EV-001' })).toThrow(/symbol file/)
  })
})

describe('symbol files', () => {
  it('finds the file by content and explains what is missing', () => {
    const none = open({ 'a.mem': image, 'notes.json': encode('{"user_types": 1}') })
    expect(() => run('memory.processes', {}, none)).toThrow('This image needs the symbol file for ntkrnlmp.pdb, GUID 564F4C54-5155-4553-944D-454D00000001, age 1. No symbol file (ISF, JSON) is among the evidence')
    expect(run('memory.info', {}, none)).toMatchObject({ symbols: null, counts: null, problem: expect.stringContaining('GUID 564F4C54'), kernel: { base: '0xfffff80224a00000', dtbOwner: null }, system: { build: 19041 } })
    expect(run('memory.info').kernel).toMatchObject({ dtb: '0x1ad000', dtbOwner: 'System' })
    expect(() => run('memory.processes', { symbols: 'EV-002' }, none)).toThrow(/notes\.json is not an ISF symbol file/)
    const locked = open({ 'a.mem': image, 'kernel.json': symbols }, { copies: false })
    locked.store.makeCopy('EV-001')
    expect(() => run('memory.processes', {}, locked)).toThrow(/Make a working copy of EV-002 \(kernel\.json\) first/)
    locked.store.makeCopy('EV-002')
    expect(run('memory.processes', {}, locked).rows).toHaveLength(list.length)
  })

  it('refuses the symbols of another kernel build', () => {
    const other = JSON.parse(new TextDecoder().decode(symbols))
    other.metadata.windows.pdb.GUID = 'A'.repeat(32)
    const where = open({ 'a.mem': image, 'other.json': encode(JSON.stringify(other)) })
    expect(() => run('memory.tree', { symbols: 'EV-002' }, where)).toThrow(/other\.json describes ntkrnlmp\.pdb, GUID AAAAAAAA-.*The offsets would be wrong/)
    expect(() => run('memory.tree', {}, where)).toThrow(/EV-002 \(other\.json\) belongs to another kernel build/)
  })

  it('survives a symbol file with missing or senseless parts', () => {
    const base = JSON.parse(new TextDecoder().decode(symbols)), ops = [['memory.info'], ['memory.tree'], ['memory.malfind'], ['memory.connections'], ['memory.process', { pid: 6512 }], ['memory.strings', { pid: 6388 }]], where = quick(image)
    const attempt = change => {
      const copy = structuredClone(base)
      change(copy)
      where.store.item('EV-002').bytes = encode(JSON.stringify(copy)); invalidate(where.vfs, 'EV-002')
      for (const [op, args] of ops) { try { run(op, args, where) } catch (error) { expect(error, `${op}: ${error.stack}`).toBeInstanceOf(FormatError) } }
    }
    for (const type of Object.keys(base.user_types)) { attempt(isf => { delete isf.user_types[type] }); attempt(isf => { isf.user_types[type].fields = {} }) }
    for (const name of Object.keys(base.symbols)) attempt(isf => { delete isf.symbols[name] })
    attempt(isf => { isf.user_types._EPROCESS.fields.ImageFileName.type = null })
    attempt(isf => { isf.user_types._EPROCESS.fields.Pcb.offset = -5 })
    attempt(isf => { isf.base_types = { pointer: null } })
    attempt(isf => { isf.enums = null })
    const without = structuredClone(base)
    delete without.user_types._TCP_ENDPOINT
    expect(run('memory.connections', {}, quick(image, encode(JSON.stringify(without)))).warnings.join()).toMatch(/no network structures/)
  })
})

describe('working copies', () => {
  it('parses again after a copy was changed or replaced', () => {
    const where = open({ 'a.mem': image, 's.json': symbols }), name = () => run('memory.processes', {}, where).rows.find(item => item.pid === 6512).name
    const place = Number(list.find(item => item.pid === 6512).physical) + 0x5a8
    expect(name()).toBe('notepad.exe')
    dispatch(where, 'evidence.editCopy', { ref: 'EV-001', offset: place, bytes: [...encode('changed')] })
    expect(name()).toBe('changed.exe')
    dispatch(where, 'evidence.copy', { ref: 'EV-001' })
    expect(name()).toBe('notepad.exe')
    dispatch(where, 'evidence.editCopy', { ref: 'EV-002', offset: 0, bytes: [...encode('x')] })
    expect(() => name()).toThrow(/No symbol file/)
  })
})

/** Page tables made by hand: one entry per level, so that every case is visible in the test. */
function tables(entries, pages = 16) {
  const bytes = new Uint8Array(pages * PAGE), view = new DataView(bytes.buffer)
  for (const [table, index, value] of entries) view.setBigUint64(table + index * 8, BigInt(value), true)
  return { bytes, space: new Space(new Physical(bytes), 0x1000) }
}

describe('x64 paging', () => {
  it('translates 4 KB, 2 MB and 1 GB pages and shows every level', () => {
    const { space } = tables([[0x1000, 0, 0x2003], [0x2000, 0, 0x3003], [0x3000, 0, 0x4003], [0x4000, 5, 0x5003], [0x3000, 1, 0x83], [0x2000, 1, 0x83]])
    expect(space.physical(0x5abc)).toBe(0x5abc)
    expect(space.physical(0x200000 + 0x7123)).toBe(0x7123)
    expect(space.physical(2 ** 30 + 0x9fff)).toBe(0x9fff)
    expect(space.physical(2 ** 30 + 0x10000)).toBe(-1)  // the 1 GB page goes on after the end of the image
    expect(space.explain(0x5abc)).toMatchObject({ state: 'valid', physical: 0x5abc, pageSize: PAGE, steps: [{ level: 'PML4', index: 0 }, { level: 'PDPT' }, { level: 'PD' }, { level: 'PT', index: 5, entry: '0x4028', value: '0x0000000000005003', flags: ['Present', 'Write'], next: '0x5000' }] })
    expect(space.explain(0x207123)).toMatchObject({ pageSize: 2 ** 21, physical: 0x7123, parts: expect.arrayContaining([{ name: 'offset', bits: '20–0', value: 0x7123 }]) })
    expect(space.explain(2 ** 30 + 0x9fff)).toMatchObject({ pageSize: 2 ** 30, physical: 0x9fff, steps: [{}, { flags: ['Present', 'Write', 'Large page'] }] })
    expect(space.pages(0, 2 ** 31).pages.map(page => [page.virtual, page.physical, page.size])).toEqual([[0x5000, 0x5000, PAGE], [0x200000, 0, 0x10000], [2 ** 30, 0, 0x10000]])
  })

  it('names the reason when there is no page', () => {
    const { space } = tables([[0x1000, 0, 0x2003], [0x1000, 1, 0xfffff000003n], [0x2000, 0, 0x3003], [0x3000, 0, 0x4003], [0x4000, 1, 0x5880], [0x4000, 2, 0x480], [0x4000, 3, 0x1200002084n], [0x4000, 4, 0x8000000000006003n]])
    const state = address => space.explain(address).state
    expect([0x0, 0x1000, 0x2000, 0x3000, 0x4000, 2 ** 39].map(state)).toEqual(['empty', 'transition', 'prototype', 'paged-out', 'valid', 'outside'])
    expect(space.explain(0x3000).steps.at(-1)).toMatchObject({ pageFile: 2, pageFileOffset: '0x12000' })
    expect(space.explain(0x4000).steps.at(-1).flags).toContain('No execute')
    expect(space.physical(0x1010)).toBe(0x5010)
    expect([0x0, 0x2000, 0x3000, 2 ** 39].map(address => space.physical(address))).toEqual([-1, -1, -1, -1])
    expect(space.tryRead(0x1ff0, 32)).toBeNull()  // runs into a page that is not there
  })

  it('stops at tables that point to themselves or to each other', () => {
    const loop = tables([[0x1000, 0, 0x1003], [0x1000, 1, 0x2003], ...Array.from({ length: 511 }, (_, i) => [0x2000, i, 0x2003]), [0x2000, 511, 0x3003], ...Array.from({ length: 512 }, (_, i) => [0x3000, i, 0x2003])])
    const start = performance.now(), { pages, truncated } = loop.space.pages()
    expect(performance.now() - start).toBeLessThan(1500)
    expect(truncated).toBe(true)
    expect(pages.length).toBeLessThanOrEqual(2 ** 18)
  })

  it('reads addresses the way tools print them', () => {
    expect(parseAddress('0xfffff80224a00000')).toBe(0xf80224a00000)
    expect(parseAddress('fffff802`24a00000')).toBe(0xf80224a00000)
    expect(parseAddress('0xf80224a00000')).toBe(0xf80224a00000)  // Volatility leaves out the upper bits
    expect(parseAddress('7ffe0000')).toBe(0x7ffe0000)
    expect(canonical(parseAddress('0xffff800000000000'))).toBe('0xffff800000000000')
    for (const bad of ['', 'xyz', '0x', '-5', '0x1234000000000000', '0xffff000000000000', '0x00018000000000000', null, 1.5]) expect(() => parseAddress(bad), String(bad)).toThrow(FormatError)
  })

  it('writes IPv6 addresses in the short form', () => {
    const v6 = text => Uint8Array.from(text.match(/../g), pair => parseInt(pair, 16))
    expect(ipText(v6('20010db8000000000000000000000001'))).toBe('2001:db8::1')
    expect(ipText(v6('00000000000000000000000000000000'))).toBe('::')
    expect(ipText(v6('20010db8000000010001000100010001'))).toBe('2001:db8:0:1:1:1:1:1')
    expect(ipText(v6('fe800000000000000000000000000000'))).toBe('fe80::')
  })
})

describe('damaged images', () => {
  // Most of an image is empty. Only the pages with content are damaged, so that the changes hit real structures.
  const used = Array.from({ length: image.length / PAGE }, (_, i) => i * PAGE).filter(start => !isZero(image.subarray(start, start + PAGE)))
  const compact = new Uint8Array(used.length * PAGE)
  used.forEach((start, index) => compact.set(image.subarray(start, start + PAGE), index * PAGE))
  const read = bytes => {
    const full = new Uint8Array(image.length)
    used.forEach((start, index) => full.set(bytes.subarray(index * PAGE, Math.min((index + 1) * PAGE, bytes.length)), start))
    const where = quick(full), { rows } = run('memory.processes', {}, where)
    for (const op of ['memory.info', 'memory.tree', 'memory.malfind', 'memory.connections']) run(op, {}, where)
    for (const item of rows.slice(-4)) { run('memory.process', { id: item.id }, where); run('memory.strings', { id: item.id }, where) }
    memory.readers.memory(full, { ref: 'EV-001', vfs: where.vfs })
  }

  it('ends in a clear error or a partial result', () => { expect(damageReport(read, compact, { rounds: 20 })).toEqual([]) })

  it('reports files that are no memory image of 64-bit Windows', () => {
    for (const bytes of [new Uint8Array(0), new Uint8Array(100), new Uint8Array(PAGE * 64), encode('text '.repeat(9000)), image.subarray(0, 0x1ad000)]) expect(() => run('memory.processes', {}, quick(bytes))).toThrow(FormatError)
  })

  it('shows what is left when the process list is cut', () => {
    const cut = image.slice(), entry = Number(list.find(item => item.pid === 4716).physical) + 0x448
    cut.fill(0, entry, entry + 8)  // explorer.exe no longer leads to the next process
    const { rows, warnings } = run('memory.processes', {}, quick(cut))
    expect(rows.filter(item => item.listed)).toHaveLength(results.pslist.length)  // the other direction still works
    expect(warnings.join()).toMatch(/active process list is damaged/)
  })
})
