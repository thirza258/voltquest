/**
 * x64 paging over a raw memory image. The image is flat: a file offset is a physical address. Supported are four-level page
 * tables with 4 KB, 2 MB and 1 GB pages. A page in transition (Windows took it from the process but has not reused it) is
 * still in memory and is read. A page in the page file or behind a prototype entry is not in the image and is never guessed.
 * Not supported: five-level paging and 32-bit (PAE) tables.
 *
 * Virtual addresses are 48-bit Numbers, which JavaScript holds exactly. `canonical` writes them with the upper 16 bits that
 * a 64-bit address has. Volatility leaves those bits out in most columns, so `parseAddress` accepts both forms.
 */
import { FormatError } from '../bytes.js'

export const PAGE = 0x1000, SPACE = 2 ** 48, KERNEL_HALF = 2 ** 47
const WORD = 2 ** 32, PRESENT = 0x1, DIRTY = 0x40, LARGE = 0x80, PROTOTYPE = 0x400, TRANSITION = 0x800
export const LEVELS = [{ name: 'PML4', shift: 39 }, { name: 'PDPT', shift: 30 }, { name: 'PD', shift: 21 }, { name: 'PT', shift: 12 }]
const MAX_PAGES = 2 ** 18, MAX_TABLES = 4096

export const hexed = value => `0x${value.toString(16)}`
export const canonical = address => (address >= KERNEL_HALF ? `0xffff${address.toString(16).padStart(12, '0')}` : hexed(address))

/** A virtual address as a 48-bit Number. Text is hexadecimal, with or without 0x and with WinDbg's backtick. */
export function parseAddress(value) {
  let big = null
  if (typeof value === 'bigint') big = value
  else if (typeof value === 'number') big = Number.isSafeInteger(value) ? BigInt(value) : null
  else { const digits = String(value ?? '').trim().replace(/`/g, '').replace(/^0x/i, ''); if (/^[0-9a-f]{1,16}$/i.test(digits)) big = BigInt(`0x${digits}`) }
  if (big === null || big < 0n) throw new FormatError(`"${value}" is not a hexadecimal address`)
  if (big >> 48n === 0xffffn && (big >> 47n) & 1n) big &= 0xffffffffffffn
  if (big >> 48n) throw new FormatError(`${hexed(big)} is not a canonical x64 address: bits 48 to 63 must repeat bit 47`)
  return Number(big)
}

/** Physical memory. Every access is checked, because the tables of a damaged image point anywhere. */
export class Physical {
  constructor(bytes) { this.bytes = bytes; this.size = bytes.length; this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length) }
  has(address, length) { return address >= 0 && address + length <= this.size }
}

const readable = low => (low & PRESENT) !== 0 || (low & (PROTOTYPE | TRANSITION)) === TRANSITION
const isLarge = (low, level) => (low & PRESENT) !== 0 && (low & LARGE) !== 0 && (level === 1 || level === 2)
/** Start of the table or page that an entry names; a page of `1 << shift` bytes ignores the bits below its size. */
const frameOf = (low, high, shift) => (high & 0xfffff) * WORD + ((low & -(2 ** shift)) >>> 0)
const indexAt = (address, shift) => Math.floor(address / 2 ** shift) % 512

/** What an entry says about its page: `valid`, `transition`, `prototype`, `paged-out` or `empty`. */
export function entryState(low, high) {
  if (low & PRESENT) return 'valid'
  if (low & PROTOTYPE) return 'prototype'
  if (low & TRANSITION) return 'transition'
  return low === 0 && high === 0 ? 'empty' : 'paged-out'
}

/** One address space: the page tables below `root`, which is the DirectoryTableBase of a process or of the kernel. */
export class Space {
  constructor(memory, root) { this.memory = memory; this.root = root - root % PAGE; this.known = new Map() }

  #page(address) {
    const { view, size } = this.memory
    let table = this.root
    for (let level = 0; level < 4; level++) {
      const { shift } = LEVELS[level], at = table + indexAt(address, shift) * 8
      if (at + 8 > size) return -1
      const low = view.getUint32(at, true), high = view.getUint32(at + 4, true)
      if (!readable(low)) return -1
      if (level === 3 || isLarge(low, level)) {
        const physical = frameOf(low, high, shift) + address % 2 ** shift, start = physical - physical % PAGE
        return start + PAGE <= size ? start : -1
      }
      table = frameOf(low, high, 12)
    }
    return -1
  }

  /** Physical address behind a virtual address, or -1 when the image does not hold it. */
  physical(address) {
    if (!(address >= 0 && address < SPACE)) return -1
    const inside = address % PAGE, start = address - inside
    let page = this.known.get(start)
    if (page === undefined) { page = this.#page(start); this.known.set(start, page) }
    return page < 0 ? -1 : page + inside
  }

  /** The bytes of a range, or null when a part of it is not in the image. Callers must not change them. */
  tryRead(address, length) {
    const { bytes } = this.memory, first = this.physical(address), room = PAGE - address % PAGE
    if (first < 0) return null
    if (length <= room) return bytes.subarray(first, first + length)
    const out = new Uint8Array(length)
    for (let done = 0; done < length;) {
      const at = address + done, physical = this.physical(at), size = Math.min(PAGE - at % PAGE, length - done)
      if (physical < 0) return null
      out.set(bytes.subarray(physical, physical + size), done)
      done += size
    }
    return out
  }

  /**
   * Pages between two addresses that are in the image: `{ pages: [{ virtual, physical, size, dirty, transition }], truncated }`.
   * The entry in which a table points to itself (Windows uses it to edit page tables) is left out: behind it are the tables
   * again, not memory. A table of 512 equal entries is no table. The number of tables read is limited.
   */
  pages(from = 0, to = SPACE) {
    const { memory: { view, size }, root } = this, pages = []
    let tables = 0, truncated = false
    const uniform = table => { for (let at = table + 8; at < table + PAGE; at += 8) if (view.getUint32(at, true) !== view.getUint32(table, true) || view.getUint32(at + 4, true) !== view.getUint32(table + 4, true)) return false; return true }
    const descend = (table, level, base) => {
      if (++tables > MAX_TABLES) truncated = true
      if (truncated || table + PAGE > size || uniform(table)) return
      const { shift } = LEVELS[level], span = 2 ** shift
      const last = Math.min(511, Math.floor((to - 1 - base) / span))
      for (let index = Math.max(0, Math.floor((from - base) / span)); index <= last; index++) {
        if (truncated || pages.length >= MAX_PAGES) { truncated = true; return }
        const at = table + index * 8, low = view.getUint32(at, true)
        if (!readable(low)) continue
        const high = view.getUint32(at + 4, true), virtual = base + index * span
        if (level === 3 || isLarge(low, level)) {
          const physical = frameOf(low, high, shift)
          if (physical < size) pages.push({ virtual, physical, size: Math.min(span, size - physical), dirty: (low & (PRESENT | DIRTY)) === (PRESENT | DIRTY), transition: (low & PRESENT) === 0 })
          continue
        }
        const next = frameOf(low, high, 12)
        if (level === 0 && next === root) continue
        descend(next, level + 1, virtual)
      }
    }
    descend(root, 0, 0)
    return { pages, truncated }
  }

  /** Every step from an address to its page, for people who want to see how it works. */
  explain(address) {
    const { view } = this.memory, steps = []
    const parts = [{ name: 'sign', bits: '63–48', value: address >= KERNEL_HALF ? 0xffff : 0 }]
    let table = this.root, state = 'valid', physical = null, pageSize = null
    for (let level = 0; level < 4; level++) {
      const { name, shift } = LEVELS[level], index = indexAt(address, shift), at = table + index * 8
      parts.push({ name, bits: `${shift + 8}–${shift}`, value: index })
      if (!this.memory.has(at, 8)) { steps.push({ level: name, index, table: hexed(table), entry: hexed(at), value: null, flags: [], state: 'outside', next: null }); state = 'outside'; break }
      const low = view.getUint32(at, true), high = view.getUint32(at + 4, true), last = level === 3 || isLarge(low, level), next = readable(low) ? frameOf(low, high, last ? shift : 12) : null
      state = entryState(low, high)
      const flags = low & PRESENT ? ['Present', ...[[0x2, 'Write'], [0x4, 'User'], [0x20, 'Accessed'], [DIRTY, 'Dirty'], ...(last && level < 3 ? [[LARGE, 'Large page']] : []), ...(last ? [[0x100, 'Global']] : [])].flatMap(([bit, label]) => (low & bit ? [label] : [])), ...(high >>> 31 ? ['No execute'] : [])] : []
      steps.push({ level: name, index, table: hexed(table), entry: hexed(at), value: `0x${high.toString(16).padStart(8, '0')}${low.toString(16).padStart(8, '0')}`, flags, state, next: next === null ? null : hexed(next), ...(state === 'paged-out' ? { pageFile: (low >>> 12) & 15, pageFileOffset: hexed(high * PAGE) } : {}) })
      if (next === null) break
      if (last) {
        pageSize = 2 ** shift
        parts.push({ name: 'offset', bits: `${shift - 1}–0`, value: address % pageSize })
        physical = next + address % pageSize
        if (!this.memory.has(physical, 1)) { state = 'outside'; physical = null }
        break
      }
      table = next
    }
    return { state, physical, pageSize, parts, steps }
  }
}
