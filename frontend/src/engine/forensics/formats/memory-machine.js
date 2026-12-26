/**
 * What Windows was doing when a memory image was made: processes, their memory, handles and rights, kernel modules and network
 * connections. All offsets come from the symbol file; memory-kernel.js has found the kernel before.
 *
 * Two views of the same thing are kept apart on purpose. The active process list is what Windows itself reports. The pool scan
 * searches kernel memory for the tag of a process object. A process that only the scan finds has ended, or somebody took it
 * off the list (DKOM). The same applies to kernel modules.
 *
 * Every list is bounded and stops at a loop. A structure whose page is not in the image gives null and a note, never a guess.
 */
import { FormatError, isZero, text16 } from '../bytes.js'
import { LIMITS } from '../limits.js'
import { fromFiletime } from '../time.js'
import { KERNEL_HALF, PAGE, Space, canonical, hexed } from './memory-paging.js'
import { Fields } from './memory-symbols.js'

const MAX_PROCESSES = 4096, MAX_MODULES = 2048, MAX_THREADS = 4096, MAX_REGIONS = 20000, MAX_HANDLES = 20000, MAX_SHARED = 0x100000
const tagOf = text => (text.charCodeAt(0) | (text.charCodeAt(1) << 8) | (text.charCodeAt(2) << 16) | (text.charCodeAt(3) << 24)) >>> 0
const TAGS = new Map([['Proc', 'process'], ['Pro\xe3', 'process'], ['MmLd', 'module'], ['TcpL', 'listener'], ['TcpE', 'endpoint'], ['UdpA', 'datagram']].map(([tag, kind]) => [tagOf(tag), kind]))
const [PROC, PROC_PROTECTED, MMLD, TCPL, TCPE, UDPA] = [...TAGS.keys()]
const OPTIONAL_HEADERS = ['CREATOR_INFO', 'NAME_INFO', 'HANDLE_INFO', 'QUOTA_INFO', 'PROCESS_INFO', 'AUDIT_INFO', 'EXTENDED_INFO', 'HANDLE_REVOCATION_INFO', 'PADDING_INFO']

/** Page protection constants of the Windows headers, and the table by which a region's 5-bit field selects one. */
const PROTECTION_NAMES = [[0x01, 'PAGE_NOACCESS'], [0x02, 'PAGE_READONLY'], [0x04, 'PAGE_READWRITE'], [0x08, 'PAGE_WRITECOPY'], [0x10, 'PAGE_EXECUTE'], [0x20, 'PAGE_EXECUTE_READ'], [0x40, 'PAGE_EXECUTE_READWRITE'], [0x80, 'PAGE_EXECUTE_WRITECOPY'], [0x100, 'PAGE_GUARD'], [0x200, 'PAGE_NOCACHE'], [0x400, 'PAGE_WRITECOMBINE']]
const protectionName = value => PROTECTION_NAMES.filter(([bit]) => value & bit).map(([, name]) => name).join(' | ') || hexed(value)

const PRIVILEGES = [null, null, 'SeCreateTokenPrivilege', 'SeAssignPrimaryTokenPrivilege', 'SeLockMemoryPrivilege', 'SeIncreaseQuotaPrivilege', 'SeMachineAccountPrivilege', 'SeTcbPrivilege', 'SeSecurityPrivilege', 'SeTakeOwnershipPrivilege', 'SeLoadDriverPrivilege', 'SeSystemProfilePrivilege',
  'SeSystemtimePrivilege', 'SeProfileSingleProcessPrivilege', 'SeIncreaseBasePriorityPrivilege', 'SeCreatePagefilePrivilege', 'SeCreatePermanentPrivilege', 'SeBackupPrivilege', 'SeRestorePrivilege', 'SeShutdownPrivilege', 'SeDebugPrivilege', 'SeAuditPrivilege', 'SeSystemEnvironmentPrivilege',
  'SeChangeNotifyPrivilege', 'SeRemoteShutdownPrivilege', 'SeUndockPrivilege', 'SeSyncAgentPrivilege', 'SeEnableDelegationPrivilege', 'SeManageVolumePrivilege', 'SeImpersonatePrivilege', 'SeCreateGlobalPrivilege', 'SeTrustedCredManAccessPrivilege', 'SeRelabelPrivilege', 'SeIncreaseWorkingSetPrivilege',
  'SeTimeZonePrivilege', 'SeCreateSymbolicLinkPrivilege', 'SeDelegateSessionUserImpersonatePrivilege']
const ACCOUNTS = { 'S-1-5-18': 'Local System', 'S-1-5-19': 'Local Service', 'S-1-5-20': 'Network Service', 'S-1-1-0': 'Everyone', 'S-1-5-4': 'Interactive', 'S-1-5-11': 'Authenticated Users', 'S-1-5-32-544': 'Administrators', 'S-1-5-32-545': 'Users' }
const accountName = sid => ACCOUNTS[sid] ?? (/^S-1-5-90-0-\d+$/.test(sid) ? 'Window Manager' : null)
/** The integrity level lies between two well-known values on some systems, so the range decides. */
const integrityName = level => (level >= 0x4000 ? 'System' : level >= 0x3000 ? 'High' : level >= 0x2000 ? 'Medium' : level >= 0x1000 ? 'Low' : 'Untrusted')

const number = value => (typeof value === 'bigint' ? Number(value) : value ?? null)
/** 0 means "not set" in a Windows time field; other values that give no date (negative, beyond the year 275760) are null too. */
const moment = value => (typeof value === 'bigint' && value > 0n ? fromFiletime(value) : null)

export function ipText(bytes) {
  if (bytes.length === 4) return Array.from(bytes).join('.')
  const groups = Array.from({ length: 8 }, (_, i) => (bytes[2 * i] << 8) | bytes[2 * i + 1])
  let best = [0, 0]
  for (let i = 0; i < 8; i++) { let end = i; while (end < 8 && groups[end] === 0) end++; if (end - i > best[1] - best[0] && end - i > 1) best = [i, end] }
  const part = (from, to) => groups.slice(from, to).map(group => group.toString(16)).join(':')
  return best[1] ? `${part(0, best[0])}::${part(best[1], 8)}` : part(0, 8)
}

export class Machine {
  #memo = new Map()

  constructor(kernel, symbols) {
    Object.assign(this, { kernel, symbols, memory: kernel.memory, space: kernel.space, base: kernel.base, fields: new Fields(symbols, kernel.space), ownTable: false, warnings: [...kernel.warnings] })
    // Any process table can translate kernel addresses. The one that belongs to the System process is the kernel's own.
    const system = this.fields.pointer(this.global('PsInitialSystemProcess') ?? -1), root = system ? number(this.fields.get(system, '_EPROCESS', 'Pcb.DirectoryTableBase')) : null
    if (root && root < this.memory.size) { const own = new Space(this.memory, root); if (own.physical(this.base) >= 0 && own.physical(this.base) === this.space.physical(this.base)) { this.space = own; this.fields = new Fields(symbols, own); this.ownTable = true } }
  }

  once(key, make) { if (!this.#memo.has(key)) this.#memo.set(key, make()); return this.#memo.get(key) }
  warn(text) { if (!this.warnings.includes(text)) this.warnings.push(text) }
  /** Address of a kernel global variable, or null if the symbol file does not name it. */
  global(name) { const offset = this.symbols.address(name); return offset === null ? null : this.base + offset }

  info() {
    return this.once('info', () => {
      const { system, base, size, built, pdb, block } = this.kernel, lab = this.global('NtBuildLab'), text = lab === null ? null : this.space.tryRead(lab, 32), processors = this.global('KeNumberProcessors')
      const end = text ? text.indexOf(0) : -1
      return {
        kernel: { base: canonical(base), size, built, dtb: hexed(this.space.root), dtbOwner: this.ownTable ? 'System' : null, pdb: pdb?.name ?? null, guid: pdb?.guid ?? null, age: pdb?.age ?? null, debuggerBlock: block === null ? null : canonical(block) },
        system: { ...system, lab: text ? String.fromCharCode(...text.subarray(0, end < 0 ? 32 : end)) : null, processors: processors === null ? null : number(this.fields.unsigned(processors, 4)) },
      }
    })
  }

  /** Walks a circular list. If the chain breaks, the other direction is followed too, so one bad entry does not hide the rest. */
  walk(fields, head, limit, what) {
    const follow = (offset, stop) => {
      const nodes = [], seen = new Set([head])
      for (let node = fields.pointer(head + offset); node !== head; node = fields.pointer(node + offset)) {
        if (!node || seen.has(node) || stop?.has(node) || nodes.length >= limit) return { nodes, complete: false }
        seen.add(node); nodes.push(node)
      }
      return { nodes, complete: true }
    }
    const forward = follow(0)
    if (forward.complete) return forward.nodes
    const backward = follow(8, new Set(forward.nodes))
    if (what && forward.nodes.length + backward.nodes.length) this.warn(`${what} is damaged: a link leads out of the list. Entries were collected from both ends and some may be missing.`)
    return [...forward.nodes, ...backward.nodes.reverse()]
  }

  /** Tagged allocations in kernel memory by kind. Each physical page is searched once, at the first address that maps it. */
  pool() {
    return this.once('pool', () => {
      const { view, size: end } = this.memory, hits = { process: [], module: [], listener: [], endpoint: [], datagram: [] }, seen = new Set()
      for (const page of this.kernel.pages) {
        for (let offset = 0; offset + PAGE <= page.size; offset += PAGE) {
          const start = page.physical + offset
          if (start + PAGE > end || seen.has(start)) continue
          seen.add(start)
          for (let at = start; at < start + PAGE; at += 16) {
            const tag = view.getUint32(at + 4, true)
            if (tag !== PROC && tag !== TCPE && tag !== MMLD && tag !== UDPA && tag !== TCPL && tag !== PROC_PROTECTED) continue
            // Pool type 0 marks a freed block and odd types are paged pool, where none of these objects lives.
            const word = view.getUint16(at + 2, true), type = word >> 8
            if (type % 2 === 0) hits[TAGS.get(tag)].push({ address: page.virtual + at - page.physical, size: (word & 0xff) * 16, freed: type === 0 })
          }
        }
      }
      return hits
    })
  }

  // -- processes -------------------------------------------------------------------------------
  /** The tests that a real process object passes. They are the ones Volatility uses, with the capture time as "now". */
  #isProcess(address) {
    const get = path => this.fields.get(address, '_EPROCESS', path), name = this.fields.chars(address, '_EPROCESS', 'ImageFileName'), pid = get('UniqueProcessId'), root = get('Pcb.DirectoryTableBase')
    if (!name || !pid || pid % 4 || pid > 0xffffffff || !root || (number(root) ?? 0) < PAGE) return false
    if (!((get('ThreadListHead.Flink') ?? 0) >= KERNEL_HALF) || !((get('ThreadListHead.Blink') ?? 0) >= KERNEL_HALF)) return false
    const created = moment(get('CreateTime.QuadPart')), exited = moment(get('ExitTime.QuadPart')), newest = (this.kernel.system.time?.ms ?? Date.UTC(2100, 0)) + 366 * 86400000, plausible = stamp => stamp.ms > Date.UTC(1999, 0) && stamp.ms < newest
    if (name === 'System' && pid === 4) return true
    return created !== null && plausible(created) && (exited === null || (plausible(exited) && exited.ms >= created.ms))
  }

  /** Process objects in one pool block. Optional headers of varying length stand before the object, so each place is tried. */
  #processIn(hit) {
    const header = this.symbols.size('_OBJECT_HEADER'), body = this.symbols.field('_OBJECT_HEADER', 'Body')?.offset ?? 0x30
    const room = OPTIONAL_HEADERS.reduce((sum, name) => sum + (this.symbols.size(`_OBJECT_HEADER_${name}`) ?? 0), 0)
    if (header === null || hit.size < 600) return null
    for (let skip = 0; skip < Math.min(room || 0x80, hit.size); skip += 16) {
      const at = hit.address + 16 + skip, count = this.fields.get(at, '_OBJECT_HEADER', 'PointerCount')
      if (typeof count === 'bigint' && count >= 0n && count < 0x1000000n && this.#isProcess(at + body)) return at + body
    }
    return null
  }

  #describe(address) {
    const get = path => this.fields.get(address, '_EPROCESS', path), session = get('Session'), wow = this.symbols.pick('_EPROCESS', 'WoW64Process', 'Wow64Process')
    const image = this.fields.follow(address, '_EPROCESS', 'SeAuditProcessCreationInfo.ImageFileName')
    return {
      address, physical: this.space.physical(address), pid: get('UniqueProcessId') ?? null, ppid: get('InheritedFromUniqueProcessId') ?? null, name: this.fields.chars(address, '_EPROCESS', 'ImageFileName') ?? '',
      created: moment(get('CreateTime.QuadPart')), exited: moment(get('ExitTime.QuadPart')), threads: get('ActiveThreads') ?? null, session: session ? this.fields.get(session, '_MM_SESSION_SPACE', 'SessionId') ?? null : null,
      root: number(get('Pcb.DirectoryTableBase')), peb: get('Peb') || null, wow64: wow ? Boolean(get(wow)) : false, file: image ? this.fields.string(image, '_OBJECT_NAME_INFORMATION', 'Name') || null : null,
    }
  }

  /**
   * Every process with the two ways in which it was found. `terminated` has an exit time. `hidden` has none and is not on the
   * list: Windows runs it but does not report it. Ids are `process/<pid>`; if a pid occurs again (Windows reuses them), the
   * listed process keeps the plain id and the others get `process/<pid>-2` and so on, in order of creation.
   */
  processes() {
    return this.once('processes', () => {
      const head = this.global('PsActiveProcessHead'), links = this.symbols.field('_EPROCESS', 'ActiveProcessLinks'), found = new Map()
      if (head === null || !links) throw new FormatError('This symbol file does not describe the process list (PsActiveProcessHead, _EPROCESS.ActiveProcessLinks)')
      for (const node of this.walk(this.fields, head, MAX_PROCESSES, 'The active process list')) found.set(node - links.offset, { listed: true, scanned: false, freed: false })
      if (!found.size) this.warn('The active process list is empty or cannot be read. Only the pool scan shows processes.')
      for (const hit of this.pool().process.slice(0, MAX_PROCESSES)) { const address = this.#processIn(hit); if (address !== null) found.set(address, { listed: found.get(address)?.listed ?? false, scanned: true, freed: hit.freed }) }
      const rows = [...found].map(([address, how]) => ({ ...this.#describe(address), ...how })), order = rows.map((row, index) => ({ row, index }))
      order.sort((a, b) => Number(b.row.listed) - Number(a.row.listed) || (a.row.listed ? a.index - b.index : (a.row.created?.ms ?? 0) - (b.row.created?.ms ?? 0) || a.row.address - b.row.address))
      const used = new Map()
      return order.map(({ row }) => {
        const count = (used.get(row.pid) ?? 0) + 1
        used.set(row.pid, count)
        return { ...row, id: count > 1 ? `process/${row.pid}-${count}` : `process/${row.pid}`, terminated: row.exited !== null, hidden: !row.listed && row.exited === null }
      })
    })
  }

  /**
   * The parent of a process: `{ parent, reused }`. Windows stores only a number, and gives the number of an ended process to a new
   * one. A process that started after its supposed child, or ended before it, is not the parent. Only System (4) is exempt: its number
   * is never reused, and Registry carries an earlier start time than its parent System.
   */
  parentOf(child) {
    const same = this.processes().filter(item => item.pid === child.ppid && item !== child)
    if (child.ppid === 4 && same.length) return { parent: same[0], reused: false }
    const possible = same.filter(item => (item.created?.ms ?? -Infinity) <= (child.created?.ms ?? Infinity) && (item.exited?.ms ?? Infinity) >= (child.created?.ms ?? -Infinity))
    return { parent: possible.sort((a, b) => (b.created?.ms ?? 0) - (a.created?.ms ?? 0))[0] ?? null, reused: same.length > 0 && !possible.length }
  }

  /** The address space of a process: its own page table, which also maps the kernel. */
  user(process) { return this.once(`user ${process.address}`, () => (process.pid === 4 ? this.space : new Space(this.memory, process.root ?? 0))) }
  #userFields(process) { return this.once(`fields ${process.address}`, () => new Fields(this.symbols, this.user(process))) }
  /** Pages of the user half that are in the image. */
  resident(process) { return this.once(`pages ${process.address}`, () => this.user(process).pages(0, KERNEL_HALF)) }

  /** What the process knows about itself: PEB and start parameters. Notes say why something is missing. */
  environmentOf(process) {
    return this.once(`peb ${process.address}`, () => {
      const out = { peb: process.peb, base: null, debugged: null, path: null, command: null, directory: null, title: null, desktop: null, variables: [], notes: [] }
      if (process.exited) { out.notes.push('ended'); return out }
      if (!process.peb) { out.notes.push('kernel-only'); return out }
      const fields = this.#userFields(process), parameters = fields.get(process.peb, '_PEB', 'ProcessParameters')
      out.base = fields.get(process.peb, '_PEB', 'ImageBaseAddress') || null
      out.debugged = fields.get(process.peb, '_PEB', 'BeingDebugged') ?? null
      if (!parameters) { out.notes.push('not-resident'); return out }
      const text = path => fields.string(parameters, '_RTL_USER_PROCESS_PARAMETERS', path) ?? null
      Object.assign(out, { path: text('ImagePathName'), command: text('CommandLine'), directory: text('CurrentDirectory.DosPath'), title: text('WindowTitle'), desktop: text('DesktopInfo') })
      if (out.command === null) out.notes.push('not-resident')
      const block = fields.get(parameters, '_RTL_USER_PROCESS_PARAMETERS', 'Environment'), size = number(fields.get(parameters, '_RTL_USER_PROCESS_PARAMETERS', 'EnvironmentSize'))
      if (block && size > 0) {
        const bytes = fields.space.tryRead(block, Math.min(size - size % 2, MAX_SHARED))
        if (!bytes) out.notes.push('environment-missing')
        else for (const line of text16(bytes).split('\0')) { const at = line.indexOf('=', 1); if (at > 0) out.variables.push({ name: line.slice(0, at), value: line.slice(at + 1) }) }
      }
      return out
    })
  }

  /** Owner and rights from the access token. */
  tokenOf(process) {
    return this.once(`token ${process.address}`, () => {
      const word = this.fields.get(process.address, '_EPROCESS', 'Token.Object'), body = word ? word - word % 16 : 0  // the low bits count references
      if (!body) return null
      const count = Math.min(this.fields.get(body, '_TOKEN', 'UserAndGroupCount') ?? 0, 1024), table = this.fields.get(body, '_TOKEN', 'UserAndGroups'), step = this.symbols.size('_SID_AND_ATTRIBUTES') ?? 16, sids = []
      for (let i = 0; table && i < count; i++) { const sid = this.#sid(this.fields.get(table + i * step, '_SID_AND_ATTRIBUTES', 'Sid')); if (sid) sids.push(sid) }
      const level = sids.find(sid => sid.startsWith('S-1-16-')), flags = name => this.fields.get(body, '_TOKEN', `Privileges.${name}`) ?? 0n, present = flags('Present'), enabled = flags('Enabled'), standard = flags('EnabledByDefault')
      return {
        sid: sids[0] ?? null, account: sids[0] ? accountName(sids[0]) : null, groups: sids.slice(1).filter(sid => sid !== level).map(sid => ({ sid, name: accountName(sid) })), integrity: level ? integrityName(Number(level.split('-')[3])) : null, integritySid: level ?? null,
        privileges: PRIVILEGES.flatMap((name, bit) => (name && (present >> BigInt(bit)) & 1n ? [{ name, enabled: Boolean((enabled >> BigInt(bit)) & 1n), byDefault: Boolean((standard >> BigInt(bit)) & 1n) }] : [])),
      }
    })
  }
  #sid(address) {
    const head = address ? this.space.tryRead(address, 8) : null
    if (!head || head[0] !== 1 || head[1] > 15) return null
    const rest = this.space.tryRead(address + 8, head[1] * 4)
    if (!rest) return null
    const parts = Array.from({ length: head[1] }, (_, i) => (rest[4 * i] | (rest[4 * i + 1] << 8) | (rest[4 * i + 2] << 16) | (rest[4 * i + 3] << 24)) >>> 0)
    return ['S', head[0], head.subarray(2, 8).reduce((sum, byte) => sum * 256 + byte, 0), ...parts].join('-')
  }

  /**
   * DLLs from the three lists of the loader, and image regions that no list names. Such a region is a DLL that was taken off
   * the lists, or an image that was mapped without the loader.
   */
  modulesOf(process) {
    return this.once(`dlls ${process.address}`, () => {
      const loader = process.peb && !process.exited ? this.#userFields(process).get(process.peb, '_PEB', 'Ldr') : null, rows = []
      if (loader) {
        const fields = this.#userFields(process), read = (list, links) => {
          const head = this.symbols.field('_PEB_LDR_DATA', `${list}ModuleList`), link = this.symbols.field('_LDR_DATA_TABLE_ENTRY', `${links}Links`)
          return head && link ? this.walk(fields, loader + head.offset, MAX_MODULES, null).map(node => node - link.offset) : []
        }
        const memory = new Set(read('InMemoryOrder', 'InMemoryOrder')), start = new Set(read('InInitializationOrder', 'InInitializationOrder'))
        for (const entry of read('InLoadOrder', 'InLoadOrder')) {
          const row = this.#loaderEntry(fields, entry)
          if (row.base) rows.push({ ...row, listed: true, inMemory: memory.has(entry), inInitialization: start.has(entry) })
        }
      }
      const known = new Set(rows.map(row => row.base))
      for (const region of this.regions(process)) if (region.image && !known.has(region.start)) rows.push({ base: region.start, size: region.end - region.start, name: region.file?.split('\\').pop() ?? null, path: region.file, loaded: null, listed: false, inMemory: false, inInitialization: false })
      return rows
    })
  }
  #loaderEntry(fields, entry) {
    const get = path => fields.get(entry, '_LDR_DATA_TABLE_ENTRY', path), text = path => fields.string(entry, '_LDR_DATA_TABLE_ENTRY', path) ?? null
    return { entry, base: get('DllBase') || null, size: get('SizeOfImage') ?? null, name: text('BaseDllName'), path: text('FullDllName'), loaded: moment(get('LoadTime.QuadPart')) }
  }

  // -- regions ---------------------------------------------------------------------------------
  #protection(index) {
    const table = this.once('protections', () => {
      const at = this.global('MmProtectToValue'), stored = at === null ? null : this.space.tryRead(at, 128)
      return Array.from({ length: 32 }, (_, i) => (stored ? (stored[4 * i] | (stored[4 * i + 1] << 8) | (stored[4 * i + 2] << 16)) >>> 0 : null))
    })
    return table[index] === null || table[index] === undefined ? null : protectionName(table[index])
  }

  /** The memory regions of a process in address order, from the tree of virtual address descriptors (VAD). */
  regions(process) {
    return this.once(`vads ${process.address}`, () => {
      const root = process.exited ? 0 : this.fields.follow(process.address, '_EPROCESS', 'VadRoot.Root')
      if (!root) return []
      const rows = [], stack = [], seen = new Set(), child = (node, side) => this.fields.get(node, '_RTL_BALANCED_NODE', side)
      let broken = false
      const push = node => { while (node && node >= KERNEL_HALF && !seen.has(node) && seen.size < MAX_REGIONS) { seen.add(node); stack.push(node); node = child(node, 'Left') } if (node) broken = true }
      push(root)
      while (stack.length) { const node = stack.pop(), row = this.#region(node); if (row) rows.push(row); else broken = true; push(child(node, 'Right')) }
      if (broken) this.warn(`The region tree of ${process.name} (${process.pid}) is damaged. Some of its regions are missing.`)
      const { pages } = this.resident(process)
      let at = 0
      rows.sort((a, b) => a.start - b.start)
      for (const row of rows) {
        while (at < pages.length && pages[at].virtual < row.start) at++
        for (let i = at; i < pages.length && pages[i].virtual < row.end; i++) { row.pages += pages[i].size / PAGE; if (pages[i].dirty) row.dirty += pages[i].size / PAGE }
      }
      return rows
    })
  }
  #region(node) {
    const flags = this.symbols.pick('_MMVAD_SHORT', 'u.VadFlags', 'u1.VadFlags'), get = path => this.fields.get(node, '_MMVAD_SHORT', path), first = get('StartingVpn'), last = get('EndingVpn')
    if (!flags || typeof first !== 'number' || typeof last !== 'number') return null
    const start = (first + (get('StartingVpnHigh') ?? 0) * 2 ** 32) * PAGE, end = (last + (get('EndingVpnHigh') ?? 0) * 2 ** 32 + 1) * PAGE
    if (!(start < end) || end > KERNEL_HALF) return null
    const tag = this.space.tryRead(node - 12, 4), name = tag ? String.fromCharCode(...tag.map(byte => byte & 0x7f)) : ''  // the pool tag in front of the node says which structure follows
    const commit = this.symbols.pick('_MMVAD_SHORT', 'u1.VadFlags1.CommitCharge', 'u.VadFlags.CommitCharge'), type = get(`${flags}.VadType`) ?? 0
    return { node, start, end, tag: name, protection: this.#protection(get(`${flags}.Protection`)), isPrivate: get(`${flags}.PrivateMemory`) === 1, commit: commit ? get(commit) ?? null : null, image: type === 2, file: /^Vad[lm ]/.test(name) ? this.#mappedFile(node) : null, pages: 0, dirty: 0 }
  }
  #mappedFile(node) {
    const area = this.fields.follow(this.fields.follow(node, '_MMVAD', 'Subsection') || -1, '_SUBSECTION', 'ControlArea'), word = area ? this.fields.get(area, '_CONTROL_AREA', 'FilePointer.Object') : 0
    return word ? this.fields.string(word - word % 16, '_FILE_OBJECT', 'FileName') || null : null
  }
  regionAt(process, address) { return this.regions(process).find(region => address >= region.start && address < region.end) ?? null }

  /**
   * Private memory that can hold code and that no file explains, with the reasons. The rules are those of Volatility's
   * malware.malfind, except that all pages of a region are checked for changes and not only those up to the first gap.
   * Runtimes that compile code while they run (browsers, .NET, Java) use memory in the same way.
   */
  suspicious(process) {
    return this.regions(process).flatMap(region => {
      const executable = region.protection?.includes('EXECUTE') ?? false, writable = region.protection?.includes('WRITE') ?? false
      if (!executable || (!writable && !region.dirty)) return []
      if (!(region.isPrivate ? region.tag === 'VadS' : region.protection !== 'PAGE_EXECUTE_WRITECOPY')) return []
      const space = this.user(process), filled = this.#pagesIn(process, region.start, region.end).some(page => !isZero(space.tryRead(page.virtual, PAGE) ?? new Uint8Array(1)))
      if (!filled) return []
      const start = space.tryRead(region.start, 64), first = start ? (start[0] << 8) | start[1] : 0
      return [{ region, start, reasons: [writable ? 'write-execute' : 'changed-code', region.isPrivate ? 'private' : 'unusual-mapping', ...(first === 0x4d5a ? ['mz'] : []), ...([0x558b, 0x5548, 0x5589].includes(first) ? ['prologue'] : [])] }]
    })
  }
  /** Resident 4 KB pages of a process between two addresses. */
  #pagesIn(process, from, to) {
    return this.resident(process).pages.flatMap(page => (page.virtual + page.size <= from || page.virtual >= to ? [] : page.size === PAGE ? [page] : Array.from({ length: page.size / PAGE }, (_, i) => ({ ...page, virtual: page.virtual + i * PAGE, physical: page.physical + i * PAGE, size: PAGE })).filter(part => part.virtual >= from && part.virtual < to)))
  }
  pagesOf(process, from, to) { return this.#pagesIn(process, from, to) }

  // -- threads and handles ---------------------------------------------------------------------
  threads(process) {
    return this.once(`threads ${process.address}`, () => {
      const head = this.symbols.field('_EPROCESS', 'ThreadListHead'), link = this.symbols.field('_ETHREAD', 'ThreadListEntry')
      if (!head || !link || process.exited) return []
      return this.walk(this.fields, process.address + head.offset, MAX_THREADS, null).map(node => {
        const at = node - link.offset, get = path => this.fields.get(at, '_ETHREAD', path), start = get('Win32StartAddress') || get('StartAddress') || null, region = start && start < KERNEL_HALF ? this.regionAt(process, start) : null
        return { address: at, tid: get('Cid.UniqueThread') ?? null, created: moment(get('CreateTime.QuadPart')), start, file: region?.file ?? null, unbacked: Boolean(region && !region.file) }
      })
    })
  }

  /** Name of the type of a kernel object. Windows 10 hides the index with a cookie and a byte of the object's address. */
  typeOf(header) {
    const index = this.fields.get(header, '_OBJECT_HEADER', 'TypeIndex'), table = this.global('ObTypeIndexTable')
    if (typeof index !== 'number' || table === null) return null
    const cookieAt = this.global('ObHeaderCookie'), cookie = cookieAt === null ? null : this.fields.unsigned(cookieAt, 1), real = cookie === null ? index : index ^ (Math.floor(header / 256) % 256) ^ Number(cookie)
    return this.once(`type ${real}`, () => { const type = this.fields.pointer(table + real * 8); return type && type >= KERNEL_HALF ? this.fields.string(type, '_OBJECT_TYPE', 'Name') || null : null })
  }
  /** Name in the optional name header, which stands at a distance that Windows keeps in a table. */
  #objectName(header) {
    const mask = this.fields.get(header, '_OBJECT_HEADER', 'InfoMask'), table = this.global('ObpInfoMaskToOffset')
    if (typeof mask !== 'number' || !(mask & 2) || table === null) return null
    const distance = this.fields.unsigned(table + (mask & 3), 1)
    return distance ? this.fields.string(header - Number(distance), '_OBJECT_HEADER_NAME_INFO', 'Name') || null : null
  }
  #keyName(body) {
    const parts = [], seen = new Set()
    for (let block = this.fields.follow(body, '_CM_KEY_BODY', 'KeyControlBlock'); block && !seen.has(block) && parts.length < 512; block = this.fields.follow(block, '_CM_KEY_CONTROL_BLOCK', 'ParentKcb')) {
      seen.add(block)
      const name = this.fields.follow(block, '_CM_KEY_CONTROL_BLOCK', 'NameBlock'), text = this.symbols.field('_CM_NAME_CONTROL_BLOCK', 'Name'), length = name ? this.fields.get(name, '_CM_NAME_CONTROL_BLOCK', 'NameLength') : 0
      const bytes = length && length <= 1024 && text ? this.space.tryRead(name + text.offset, length) : null
      if (bytes) parts.unshift(String.fromCharCode(...bytes))
    }
    return parts.slice(1).join('\\') || null  // the first part is the root, REGISTRY
  }
  #fileName(body) {
    const device = this.fields.follow(body, '_FILE_OBJECT', 'DeviceObject'), header = this.symbols.field('_OBJECT_HEADER', 'Body')?.offset ?? 0x30, name = this.fields.string(body, '_FILE_OBJECT', 'FileName') ?? '', on = device ? this.#objectName(device - header) : null
    return on ? `\\Device\\${on}${name}` : name || null
  }

  handles(process) {
    return this.once(`handles ${process.address}`, () => {
      const table = this.fields.follow(process.address, '_EPROCESS', 'ObjectTable'), code = table ? this.fields.get(table, '_HANDLE_TABLE', 'TableCode') : null, size = this.symbols.size('_HANDLE_TABLE_ENTRY'), body = this.symbols.field('_OBJECT_HEADER', 'Body')?.offset ?? 0x30
      if (typeof code !== 'bigint' || code === 0n) return []
      if (size !== 16 || !this.symbols.has('_HANDLE_TABLE_ENTRY', 'ObjectPointerBits')) { this.warn('The handle table of this Windows version has a layout that the reader does not know. Handles are not shown.'); return [] }
      const rows = [], level = Number(code & 7n), start = Number(BigInt.asUintN(48, code & ~7n))
      const leaf = (page, first) => {
        for (let i = 0; i < PAGE / 16 && rows.length < MAX_HANDLES; i++) {
          const bits = this.fields.get(page + i * 16, '_HANDLE_TABLE_ENTRY', 'ObjectPointerBits')
          if (bits === null) return
          const header = bits * 16
          if (!bits || header < KERNEL_HALF) continue
          const kind = this.typeOf(header), access = this.fields.get(page + i * 16, '_HANDLE_TABLE_ENTRY', 'GrantedAccessBits') ?? null
          if (kind) rows.push({ value: (first + i) * 4, object: header + body, kind, access, name: this.#handleName(kind, header, header + body) })
        }
      }
      const branch = (page, depth, first) => {
        if (!depth) { leaf(page, first); return }
        const span = 256 * 512 ** (depth - 1)
        for (let i = 0; i < 512 && rows.length < MAX_HANDLES; i++) { const next = this.fields.pointer(page + i * 8); if (!next) break; branch(next, depth - 1, first + i * span) }
      }
      if (level > 2) this.warn(`The handle table of ${process.name} (${process.pid}) is damaged`)
      else branch(start, level, 0)
      return rows
    })
  }
  #handleName(kind, header, body) {
    if (kind === 'File') return this.#fileName(body)
    if (kind === 'Key') return this.#keyName(body)
    if (kind === 'Process') { const { name, pid } = this.#describe(body); return `${name} Pid ${pid}` }
    if (kind === 'Thread') return `Tid ${this.fields.get(body, '_ETHREAD', 'Cid.UniqueThread')} Pid ${this.fields.get(body, '_ETHREAD', 'Cid.UniqueProcess')}`
    return this.#objectName(header)
  }

  /** The neighbours that the list entry of a process names, and whether they name it back. */
  links(process) {
    const field = this.symbols.field('_EPROCESS', 'ActiveProcessLinks'), node = process.address + (field?.offset ?? 0), next = this.fields.pointer(node), previous = this.fields.pointer(node + 8), head = this.global('PsActiveProcessHead')
    const name = at => { const other = at === head ? null : this.processes().find(item => item.address === at - field.offset); return at === head ? 'PsActiveProcessHead' : other ? `${other.name} (${other.pid})` : null }
    return { next: next ? name(next) : null, previous: previous ? name(previous) : null, nextPointsBack: Boolean(next) && this.fields.pointer(next + 8) === node, previousPointsBack: Boolean(previous) && this.fields.pointer(previous) === node }
  }

  // -- kernel modules and network --------------------------------------------------------------
  /** Kernel modules from the loaded-module list, then those that only the pool scan finds. Ids count from 1 in that order. */
  modules() {
    return this.once('modules', () => {
      const head = this.global('PsLoadedModuleList'), rows = new Map(), describe = entry => ({ ...this.#loaderEntry(this.fields, entry), physical: this.space.physical(entry) })
      if (head === null) this.warn('This symbol file does not name PsLoadedModuleList, so kernel modules come from the pool scan only')
      else for (const entry of this.walk(this.fields, head, MAX_MODULES, 'The list of kernel modules')) rows.set(entry, { ...describe(entry), listed: true, scanned: false })
      for (const hit of this.pool().module.slice(0, MAX_MODULES)) {
        const entry = hit.address + 16, known = rows.get(entry), row = known ?? describe(entry)
        if (known) known.scanned = true
        else if (row.base >= KERNEL_HALF && row.base % PAGE === 0 && row.size > 0 && row.name) rows.set(entry, { ...row, listed: false, scanned: true })
      }
      return [...rows.values()].filter(row => row.base).map((row, index) => ({ ...row, id: `module/${index + 1}` }))
    })
  }

  /** TCP and UDP endpoints from the pool scan: Windows keeps no list that the kernel's symbols describe. Ids count from 1. */
  connections() {
    return this.once('connections', () => {
      const kinds = [['listener', '_TCP_LISTENER'], ['endpoint', '_TCP_ENDPOINT'], ['datagram', '_UDP_ENDPOINT']]
      if (kinds.some(([, type]) => this.symbols.size(type) === null)) { this.warn('This symbol file has no network structures: they belong to tcpip.sys. Connections are not shown.'); return [] }
      const hits = kinds.flatMap(([kind, type]) => this.pool()[kind].filter(hit => hit.size >= this.symbols.size(type)).map(hit => ({ kind, type, address: hit.address + 16 }))).sort((a, b) => a.address - b.address)
      return hits.slice(0, LIMITS.rows).flatMap(hit => this.#endpoint(hit)).map((row, index) => ({ ...row, id: `connection/${index + 1}` }))
    })
  }
  #endpoint({ kind, type, address }) {
    const { fields } = this, family = fields.get(fields.follow(address, type, 'InetAF') || -1, '_INETAF', 'AddressFamily'), size = { 2: 4, 23: 16 }[family], get = path => fields.get(address, type, path)
    if (!size) return []
    const owner = fields.follow(address, type, 'Owner'), pid = owner ? fields.get(owner, '_EPROCESS', 'UniqueProcessId') ?? null : null, name = pid === null ? null : fields.chars(owner, '_EPROCESS', 'ImageFileName') ?? null
    const read = at => { const bytes = at ? this.space.tryRead(at, size) : null; return bytes ? ipText(bytes) : null }, version = size === 4 ? 'v4' : 'v6', any = { v4: '0.0.0.0', v6: '::' }
    const row = { address, physical: this.space.physical(address), pid, owner: name, created: moment(get('CreateTime.QuadPart')) }
    if (kind === 'endpoint') {
      const state = this.symbols.enumName(this.symbols.field(type, 'State')?.type.name, get('State')), info = fields.follow(address, type, 'AddrInfo') || -1, near = fields.follow(info, '_ADDRINFO', 'Local') || -1
      const local = read(fields.follow(near, '_LOCAL_ADDRESS', 'pData')), remote = read(fields.follow(info, '_ADDRINFO', 'Remote'))
      return state && (local || pid) ? [{ ...row, protocol: `TCP${version}`, local, localPort: get('LocalPort') ?? null, remote, remotePort: get('RemotePort') ?? null, state }] : []
    }
    const place = fields.follow(address, type, 'LocalAddr'), local = read(place ? fields.follow(place, kind === 'datagram' ? '_LOCAL_ADDRESS_WIN10_UDP' : '_LOCAL_ADDRESS', 'pData') : 0), datagram = kind === 'datagram'
    // Without a local address the socket accepts every address, and an IPv6 socket of Windows then accepts IPv4 as well.
    return (local ? [version] : version === 'v6' ? ['v4', 'v6'] : ['v4']).map(one => ({ ...row, protocol: `${datagram ? 'UDP' : 'TCP'}${one}`, local: local ?? any[one], localPort: get('Port') ?? null, remote: datagram ? '*' : any[one], remotePort: 0, state: datagram ? '' : 'LISTENING' }))
  }
}
