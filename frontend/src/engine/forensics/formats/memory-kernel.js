/**
 * Finds the Windows kernel in a raw memory image. This part needs no symbol file:
 *
 * 1. The top page table of every process has one entry that points back to the table itself. A page with exactly one such
 *    entry is a candidate. It is accepted if it maps KUSER_SHARED_DATA, a page that every Windows version keeps at the same
 *    address with a layout that Microsoft documents as fixed.
 * 2. The kernel image carries a debug record (RSDS) with the name, GUID and age of its PDB file. We look for that record, turn its
 *    physical address into a virtual one and go back to the program header (MZ) that points to it.
 * 3. If the record is gone, the debugger data block (KDBG) names the kernel's address. Real Windows 10 systems keep that block
 *    encoded unless a debugger is attached, so it is only the second choice.
 *
 * The GUID says which symbol file fits. A file with another GUID would give wrong offsets, so it is refused.
 */
import { FormatError, cstring, encode, guid, indexOf, isAscii, u16, u32 } from '../bytes.js'
import { fromFiletime, fromUnix } from '../time.js'
import { KERNEL_HALF, PAGE, Physical, SPACE, Space, canonical } from './memory-paging.js'

const SHARED_DATA = parseInt('f78000000000', 16)  // KUSER_SHARED_DATA as the kernel sees it
const KERNEL_PDB = /^(?:ntkrnlmp|ntoskrnl|ntkrnlpa|ntkrpamp)\.pdb$/i
const PRODUCTS = { 1: 'Workstation', 2: 'Domain controller', 3: 'Server' }
const MAX_IMAGE = 64 * 1024 * 1024

/** Pages that could be a top page table: exactly one entry in the kernel half points back to the page itself. */
function tableCandidates({ view, size }) {
  const found = []
  for (let page = 0; page + PAGE <= size; page += PAGE) {
    let self = 0
    for (let at = page + PAGE / 2; at < page + PAGE; at += 8) if (((view.getUint32(at, true) & 0xfffff001) >>> 0) === page + 1 && (view.getUint32(at + 4, true) & 0xfffff) === 0) self++
    if (self === 1) found.push(page)
  }
  return found
}

/** KUSER_SHARED_DATA at its fixed offsets, or null when the page does not look like it. */
function sharedData(space) {
  const page = space.tryRead(SHARED_DATA, 0x800)
  if (!page || !/[A-Za-z]/.test(String.fromCharCode(page[0x30])) || page[0x31] !== 0 || page[0x32] !== 0x3a || page[0x34] !== 0x5c) return null
  const major = u32(page, 0x26c), time = offset => (BigInt(u32(page, offset + 4)) << 32n) | BigInt(u32(page, offset))
  if (major < 5 || major > 11) return null
  const now = time(0x14), uptime = time(0x8)
  let root = ''
  for (let at = 0x30; at < 0x238 && u16(page, at); at += 2) root += String.fromCharCode(u16(page, at))
  return { version: `${major}.${u32(page, 0x270)}`, build: u32(page, 0x260) & 0x0fffffff, product: PRODUCTS[u32(page, 0x264)] ?? null, root, time: fromFiletime(now), booted: uptime > 0n && uptime < now ? fromFiletime(now - uptime) : null }
}

/** The program header at an address if it is a 64-bit image: `{ size, built, debug: [{ address }] }`. */
export function imageHeader(space, base) {
  const page = space.tryRead(base, PAGE)
  if (!page || !isAscii(page, 0, 'MZ')) return null
  const at = u32(page, 0x3c)
  if (at < 0x40 || at > PAGE - 0x108 || !isAscii(page, at, 'PE\0\0') || u16(page, at + 4) !== 0x8664 || u16(page, at + 0x18) !== 0x20b) return null
  const table = u32(page, at + 0xb8), length = u32(page, at + 0xbc), debug = []
  const entries = table && length >= 28 && length <= 28 * 16 ? space.tryRead(base + table, length) : null
  for (let i = 0; entries && i + 28 <= entries.length; i += 28) if (u32(entries, i + 12) === 2) debug.push(u32(entries, i + 20))
  return { size: u32(page, at + 0x50), built: fromUnix(u32(page, at + 8)), debug }
}

/** Virtual addresses in the kernel half for physical ones. */
function reverseMap(pages) {
  const small = new Map(), large = []
  for (const page of pages) if (page.size === PAGE) { if (!small.has(page.physical)) small.set(page.physical, page.virtual) } else large.push(page)
  return physical => {
    const start = physical - physical % PAGE, found = small.get(start)
    if (found !== undefined) return found + physical % PAGE
    const page = large.find(item => physical >= item.physical && physical < item.physical + item.size)
    return page ? page.virtual + physical - page.physical : null
  }
}

/** RSDS records of a kernel PDB: `{ physical, name, guid, age }`. */
function debugRecords(bytes) {
  const found = [], tag = encode('RSDS')
  for (let at = indexOf(bytes, tag); at >= 0 && found.length < 32; at = indexOf(bytes, tag, at + 4)) {
    if (at + 32 > bytes.length) break
    const name = cstring(bytes, at + 24, 64)
    if (KERNEL_PDB.test(name)) found.push({ physical: at, name, guid: guid(bytes, at + 4).toUpperCase(), age: u32(bytes, at + 20) })
  }
  return found
}

/** The image that contains `address`: goes back page by page to a program header that covers it. */
function imageAround(space, address) {
  for (let base = address - address % PAGE; base >= Math.max(KERNEL_HALF, address - MAX_IMAGE); base -= PAGE) {
    const start = space.tryRead(base, 2)
    if (start?.[0] !== 0x4d || start[1] !== 0x5a) continue
    const header = imageHeader(space, base)
    if (header && header.size > address - base && (!header.debug.length || header.debug.includes(address - base))) return { base, ...header }
  }
  return null
}

function debuggerBlock(memory, space, toVirtual) {
  const tag = encode('KDBG')
  for (let at = indexOf(memory.bytes, tag), tries = 0; at >= 0 && tries < 64; at = indexOf(memory.bytes, tag, at + 4), tries++) {
    if (at < 0x10 || at + 0x10 > memory.size) continue
    const low = memory.view.getUint32(at + 8, true), high = memory.view.getUint32(at + 12, true)
    if (high >>> 15 !== 0x1ffff) continue
    const base = (high & 0xffff) * 2 ** 32 + low
    if (base % PAGE === 0 && imageHeader(space, base)) return { address: toVirtual(at - 0x10), base }
  }
  return null
}

/**
 * `{ memory, space, base, size, built, pdb, block, system, pages, toVirtual, warnings }`. Throws a FormatError that says what is
 * missing when the image holds no 64-bit Windows kernel.
 */
export function locateKernel(bytes) {
  const memory = new Physical(bytes), warnings = []
  if (bytes.length < PAGE * 4) throw new FormatError('This file is too small to be a memory image')
  const candidates = tableCandidates(memory)
  let space = null, system = null
  for (const root of candidates) { const attempt = new Space(memory, root), shared = sharedData(attempt); if (shared) { space = attempt; system = shared; break } }
  if (!space) throw new FormatError(`No page table of a 64-bit Windows kernel was found${candidates.length ? ` (${candidates.length} candidates do not map the shared data page of Windows)` : ''}. The reader needs a raw image in which the file offset is the physical address`)
  const { pages, truncated } = space.pages(KERNEL_HALF, SPACE), toVirtual = reverseMap(pages)
  if (truncated) warnings.push('The kernel maps more pages than the reader follows. Scans cover only a part of kernel memory.')
  let image = null, pdb = null
  for (const record of debugRecords(bytes)) {
    const address = toVirtual(record.physical), found = address === null ? null : imageAround(space, address)
    pdb ??= { name: record.name, guid: record.guid, age: record.age }
    if (found) { image = found; pdb = { name: record.name, guid: record.guid, age: record.age }; break }
  }
  const block = debuggerBlock(memory, space, toVirtual)
  if (!image && block) { image = { base: block.base, ...imageHeader(space, block.base) }; warnings.push('The debug record of the kernel image is damaged or missing. The kernel was found through its debugger data block.') }
  if (!image) throw new FormatError(`The kernel image was not found: page table ${canonical(space.root)} is valid, but no program header with a kernel debug record is mapped`)
  return { memory, space, base: image.base, size: image.size, built: image.built, pdb, block: block?.address ?? null, system, pages, toVirtual, warnings }
}
