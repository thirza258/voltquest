/**
 * ext2, ext3 and ext4 volumes. A directory entry holds only a name and an inode number; everything else is in the inode.
 *
 * - A deletion sets the deletion time and clears size and block list of the inode (ext3 and ext4; ext2 keeps them). The content
 *   stays in free blocks, but nothing points to it any more: `recovery` is 'unknown', and the way back is carving or the journal.
 * - The journal keeps copies of metadata blocks. When it holds a copy of an inode from before the deletion, the file is listed a
 *   second time under `/$FromJournal`, with the size, times and blocks of that copy.
 * - Removed names stay in the slack of the entry before them until the slot is used again. Linux 5.13 and later erase them;
 *   an inode without a name is listed as `/$OrphanFiles/OrphanFile-<inode>`.
 * - When the inode of a removed name is in use, it was either renamed or reused. The entry then shows the name only.
 * - Times are UTC. Creation time and fractions of a second exist only in inodes of more than 128 bytes.
 *
 * Not decoded: extended attributes (their block is named in the details of an entry), inline data beyond 60 bytes, encrypted
 * files, bigalloc and meta_bg layouts.
 */
import { FormatError, be16, be32, be64, cstring, i32, isZero, need, slice, text, u16, u32, uuid } from '../bytes.js'
import { LIMITS } from '../limits.js'
import { fromUnix, fromUnixNs } from '../time.js'
import { count, extentsOf, finish, flagText, inVolume, part, readExtents, safeName, tally } from './disk-volume.js'

const KINDS = { 0x1000: 'FIFO', 0x2000: 'Character device', 0x4000: 'Directory', 0x6000: 'Block device', 0x8000: 'File', 0xa000: 'Symbolic link', 0xc000: 'Socket' }
/** Pipes, devices and sockets have no content. An inode with an invalid type is read like a file: only its mode is damaged. */
const EMPTY = new Set([0x1000, 0x2000, 0x6000, 0xc000])
const LETTERS = { 0x1000: 'p', 0x2000: 'c', 0x4000: 'd', 0x6000: 'b', 0x8000: '-', 0xa000: 'l', 0xc000: 's' }
const FLAGS = [[0x4, 'Compressed'], [0x8, 'Synchronous'], [0x10, 'Immutable'], [0x20, 'Append only'], [0x40, 'No dump'], [0x80, 'No access time'], [0x800, 'Encrypted'], [0x1000, 'Hashed directory'], [0x40000, 'Huge file'], [0x80000, 'Extents'], [0x100000, 'Verity'], [0x10000000, 'Inline data']]
const COMPAT = [[0x4, 'has_journal'], [0x8, 'ext_attr'], [0x10, 'resize_inode'], [0x20, 'dir_index'], [0x400, 'fast_commit'], [0x1000, 'orphan_file']]
const INCOMPAT = [[0x2, 'filetype'], [0x4, 'needs_recovery'], [0x10, 'meta_bg'], [0x40, 'extents'], [0x80, '64bit'], [0x100, 'mmp'], [0x200, 'flex_bg'], [0x400, 'ea_inode'], [0x2000, 'metadata_csum_seed'], [0x4000, 'largedir'], [0x8000, 'inline_data'], [0x10000, 'encrypt'], [0x20000, 'casefold']]
const RO_COMPAT = [[0x1, 'sparse_super'], [0x2, 'large_file'], [0x8, 'huge_file'], [0x10, 'gdt_csum'], [0x20, 'dir_nlink'], [0x40, 'extra_isize'], [0x100, 'quota'], [0x200, 'bigalloc'], [0x400, 'metadata_csum'], [0x1000, 'read-only'], [0x2000, 'project'], [0x8000, 'verity']]
const MAGIC = 0xef53, JOURNAL = 0xc03b3998, EXTENTS = 0x80000, INLINE = 0x10000000, DIR = 0x4000, LINK = 0xa000, REGULAR = 0x8000
const ROOT_INODE = 2, ORPHANS = '/$OrphanFiles', FROM_JOURNAL = '/$FromJournal', DEEPEST = 64
const NOTES = {
  cleared: 'The deletion cleared size and block list of this inode, so nothing leads to its former content. Look for a copy under /$FromJournal, or carve the free blocks.',
  number: 'Only the name survives. The entry was the first in its block, so its inode number was cleared.',
  copy: 'Size and blocks come from an older copy of the inode in the journal. The blocks are marked free now. That is necessary but not proof: compare a hash or check the file structure.',
  open: 'No directory lists this inode, but it is still allocated: the file was deleted while a program had it open, or the volume is damaged.',
}

export const isExt = (bytes, at = 0) => bytes.length >= at + 1024 + 264 && u16(bytes, at + 1080) === MAGIC && u32(bytes, at + 1048) <= 6
function readSuper(b, at) {
  if (at + 1024 > b.length || u16(b, at + 56) !== MAGIC || u32(b, at + 24) > 6) return null
  const revised = u32(b, at + 76) > 0, incompat = u32(b, at + 96), wide = Boolean(incompat & 0x80), high = where => wide ? u32(b, at + where) * 2 ** 32 : 0
  const sb = {
    inodes: u32(b, at), blocks: u32(b, at + 4) + high(336), freeBlocks: u32(b, at + 12) + high(344), freeInodes: u32(b, at + 16), first: u32(b, at + 20), unit: 1024 << u32(b, at + 24), perGroup: u32(b, at + 32), inodesPerGroup: u32(b, at + 40),
    mounted: fromUnix(u32(b, at + 44)), written: fromUnix(u32(b, at + 48)), mounts: u16(b, at + 52), state: u16(b, at + 58), firstInode: revised ? u32(b, at + 84) : 11, inodeSize: revised ? u16(b, at + 88) : 128, compat: u32(b, at + 92), incompat, roCompat: u32(b, at + 100),
    uuid: uuid(b, at + 104), label: cstring(b, at + 120, 16), mountedAt: cstring(b, at + 136, 64), reserved: u16(b, at + 206), journal: u32(b, at + 224), orphans: u32(b, at + 92) & 0x1000 ? u32(b, at + 640) : 0, descriptor: wide ? Math.max(u16(b, at + 254), 32) : 32, made: fromUnix(u32(b, at + 264)),
  }
  const good = sb.blocks > sb.first && sb.first <= 1 && sb.perGroup > 0 && sb.perGroup <= sb.unit * 8 && sb.inodesPerGroup > 0 && sb.inodes > 0 && sb.inodeSize >= 128 && sb.inodeSize <= sb.unit && !(sb.inodeSize & (sb.inodeSize - 1))
  return good ? sb : null
}

/** Seconds since 1970 and the extra field: two more epoch bits, then nanoseconds. */
const stamp = (seconds, extra) => fromUnixNs((BigInt(seconds) + (BigInt(extra & 3) << 32n)) * 1000000000n + BigInt(extra >>> 2))
/** An inode of 128 bytes has whole seconds only. A fraction of zeros in its place would look like a finding. */
function parseInode(b, number, offset) {
  const mode = u16(b, 0), type = mode & 0xf000, extra = b.length > 128 ? u16(b, 128) : 0, time = (at, more) => extra >= more - 124 ? stamp(i32(b, at), u32(b, more)) : fromUnix(i32(b, at))
  return {
    number, offset, mode, type, size: u32(b, 4) + (type === REGULAR || type === DIR ? u32(b, 108) * 2 ** 32 : 0), uid: u16(b, 2) + u16(b, 120) * 65536, gid: u16(b, 24) + u16(b, 122) * 65536, links: u16(b, 26), sectors: u32(b, 28), flags: u32(b, 32), generation: u32(b, 100), place: b.subarray(40, 100), acl: u32(b, 104) + u16(b, 118) * 2 ** 32,
    times: { created: extra >= 24 ? time(144, 148) : null, modified: time(16, 136), changed: time(12, 132), accessed: time(8, 140) }, dtime: u32(b, 20),
  }
}
const octal = mode => (mode & 0xfff).toString(8).padStart(4, '0')
function permissions(mode) {
  const bits = Array.from('rwxrwxrwx', (letter, i) => mode & (0o400 >> i) ? letter : '-')
  for (const [bit, at, set, plain] of [[0o4000, 2, 's', 'S'], [0o2000, 5, 's', 'S'], [0o1000, 8, 't', 'T']]) if (mode & bit) bits[at] = bits[at] === 'x' ? set : plain
  return (LETTERS[mode & 0xf000] ?? '?') + bits.join('')
}

/**
 * Entries of one directory block. The gap that a removed entry leaves is added to the length of the entry before it, so names in
 * there are found by trying every fourth byte: a hit needs a possible inode number and a length that ends inside the gap.
 */
function parseEntries(block, inodes, typed) {
  const out = []
  let gap = 0, step = 4
  for (let at = 0; at + 12 <= block.length; at += step) {
    const inode = u32(block, at), length = u16(block, at + 4), size = typed ? block[at + 6] : u16(block, at + 6), least = (size + 11) & ~3
    if (inode > inodes || !size || size > 255 || length < least || length % 4 || at + length > block.length || (gap > 0 && gap < least)) { step = 4; if (gap > 0) gap -= 4; continue }
    out.push({ inode, name: text(block.subarray(at + 8, at + 8 + size)), type: typed ? block[at + 7] : 0, removed: gap > 0 || !inode, at })
    step = least
    if (gap > 0) gap -= least
    if (gap <= 0) { if (length - least >= 12) gap = length - least; else step = length }
  }
  return out
}

function attempt(run, otherwise) {
  try { return run() } catch (error) { if (error instanceof FormatError) return otherwise; throw error }
}

export function openExt(bytes) {
  const warnings = [], damage = tally()
  let sb = readSuper(bytes, 1024), at = 1024
  if (!sb) {
    // Backup superblocks sit at the start of block group 1, whose position depends on the block size.
    for (const other of [8193 * 1024, 16384 * 2048, 32768 * 4096]) if (!sb) { sb = readSuper(bytes, other); if (sb) at = other }
    if (!sb) throw new FormatError('This is not a readable ext2, ext3 or ext4 volume: its superblock is damaged')
    warnings.push(`The superblock is damaged. Its backup copy at offset ${at} was used instead. Counters and times in a copy can be out of date.`)
  }
  const { unit, inodeSize } = sb, groups = Math.min(Math.ceil((sb.blocks - sb.first) / sb.perGroup), Math.ceil(bytes.length / unit / sb.perGroup) + 1), typed = Boolean(sb.incompat & 0x2)
  const space = { unit, first: 0, count: Math.min(sb.blocks, Math.ceil(bytes.length / unit)), origin: 0, used: () => true }
  if (sb.blocks * unit > bytes.length) warnings.push(`The volume declares ${sb.blocks * unit} bytes, but only ${bytes.length} are in this image`)
  if (sb.incompat & 0x10) warnings.push('This volume uses the meta_bg layout, which is only partly read')

  const table = (at === 1024 ? sb.first + 1 : Math.floor(at / unit) + 1) * unit, wide = sb.descriptor >= 64
  const group = Array.from({ length: groups }, (_, i) => attempt(() => {
    const b = slice(bytes, table + i * sb.descriptor, sb.descriptor, 'group descriptor'), block = low => u32(b, low) + (wide ? u32(b, low + 32) * 2 ** 32 : 0)
    return { blockMap: block(0), inodeMap: block(4), inodes: block(8), flags: sb.roCompat & 0x410 ? u16(b, 18) : 0 }
  }, null))
  if (!group[0]) throw new FormatError('The group descriptors of this ext volume cannot be read')
  const area = (block, blocks = 1) => attempt(() => slice(bytes, block * unit, blocks * unit), null), backed = i => !(sb.roCompat & 1) || i < 2 || [3, 5, 7].some(base => Number.isInteger(Math.round(Math.log(i) / Math.log(base) * 1e6) / 1e6))
  const busy = new Uint8Array(space.count).fill(1, 0, Math.min(sb.first, space.count)), regions = [], own = (label, block, blocks) => { if (block < space.count) { regions.push({ label, extents: [{ offset: block * unit, length: Math.min(blocks, space.count - block) * unit }] }); busy.fill(1, block, Math.min(block + blocks, space.count)) } }
  const itable = Math.ceil(sb.inodesPerGroup * inodeSize / unit), gdt = Math.ceil(groups * sb.descriptor / unit)
  if (sb.first) regions.push({ label: 'Boot area', extents: [{ offset: 0, length: unit }] })
  group.forEach((item, i) => {
    const start = sb.first + i * sb.perGroup, map = item && !(item.flags & 2) ? area(item.blockMap) : null
    if (map) for (let bit = 0; bit < sb.perGroup && start + bit < space.count; bit++) busy[start + bit] = map[bit >> 3] >> (bit & 7) & 1
    else if (!(item?.flags & 2) && start < space.count) { damage.add('A block bitmap cannot be read, so its group counts as allocated', `group ${i}`); busy.fill(1, start, Math.min(start + sb.perGroup, space.count)) }
  })
  group.forEach((item, i) => {
    const start = sb.first + i * sb.perGroup
    if (backed(i)) { own(i ? 'Superblock copy' : 'Superblock', start, 1); own('Group descriptors', start + 1, gdt); if (sb.reserved) own('Reserved group descriptors', start + 1 + gdt, sb.reserved) }
    if (item) { own('Block bitmap', item.blockMap, 1); own('Inode bitmap', item.inodeMap, 1); own('Inode table', item.inodes, itable); item.live = item.flags & 1 ? null : area(item.inodeMap) }
  })
  if (sb.roCompat & 0x200) warnings.push('This volume allocates clusters of several blocks (bigalloc). Its free space is not listed.')
  else space.used = block => busy[block] !== 0

  const cache = new Map(), placeOf = number => { const item = group[Math.floor((number - 1) / sb.inodesPerGroup)]; return item ? item.inodes * unit + (number - 1) % sb.inodesPerGroup * inodeSize : null }
  const allocated = number => { const map = group[Math.floor((number - 1) / sb.inodesPerGroup)]?.live, bit = (number - 1) % sb.inodesPerGroup; return Boolean(map && map[bit >> 3] >> (bit & 7) & 1) }
  function inodeOf(number) {
    if (!cache.has(number)) { const offset = number > 0 && number <= sb.inodes ? placeOf(number) : null; cache.set(number, offset === null ? null : attempt(() => parseInode(slice(bytes, offset, inodeSize), number, offset), null)) }
    return cache.get(number)
  }

  /** Blocks of an inode in file order, `cluster: null` for a hole, and the blocks that hold the tree itself. */
  function layout(inode) {
    const runs = [], tree = [], wanted = Math.ceil(inode.size / unit), broken = () => new FormatError(`The block list of inode ${inode.number} is damaged`)
    let next = 0, budget = space.count + 1024
    const push = (logical, cluster, amount, unwritten) => {
      if (logical < next || (budget -= 1) < 0) throw broken()
      if (logical > next) runs.push({ cluster: null, count: logical - next })
      const last = runs.at(-1)
      if (last && last.cluster !== null && !unwritten && !last.unwritten && last.cluster + last.count === cluster && logical === next) last.count += amount
      else runs.push(unwritten ? { cluster: null, count: amount, unwritten: cluster } : { cluster, count: amount })
      next = logical + amount
    }
    const node = block => { if (tree.length > space.count || tree.includes(block)) throw broken(); tree.push(block); const raw = area(block); if (!raw) throw broken(); return raw }
    const extents = (b, depth) => {
      const entries = u16(b, 2)
      if (u16(b, 0) !== 0xf30a || u16(b, 6) !== depth || 12 + entries * 12 > b.length) throw broken()
      for (let i = 0, p = 12; i < entries; i++, p += 12) {
        if (depth) { extents(node(u32(b, p + 4) + u16(b, p + 8) * 2 ** 32), depth - 1); continue }
        const length = u16(b, p + 4)
        if (length) push(u32(b, p), u32(b, p + 8) + u16(b, p + 6) * 2 ** 32, length > 32768 ? length - 32768 : length, length > 32768)
      }
    }
    // The older scheme: 12 direct block numbers, then one block full of numbers, then two and three levels of them.
    const pointers = (b, first, many, level, logical) => {
      const span = (unit / 4) ** level
      for (let i = 0; i < many && logical < wanted; i++, logical += span) {
        const block = u32(b, first + i * 4)
        if (!block) continue
        if (level) pointers(node(block), 0, unit / 4, level - 1, logical); else push(logical, block, 1)
      }
    }
    const { place } = inode
    if (inode.flags & INLINE || (inode.type === LINK && !(inode.flags & EXTENTS) && inode.size < 60 && !inode.sectors) || EMPTY.has(inode.type)) return { runs, tree, inline: true }
    if (inode.flags & EXTENTS) { if (u16(place, 6) > 5) throw broken(); extents(place, u16(place, 6)) }
    else { pointers(place, 0, 12, 0, 0); for (let level = 1, logical = 12; level < 4; logical += (unit / 4) ** level, level++) if (u32(place, 44 + level * 4) && logical < wanted) pointers(node(u32(place, 44 + level * 4)), 0, unit / 4, level - 1, logical) }
    if (runs.length && wanted > next) runs.push({ cluster: null, count: wanted - next })
    return { runs, tree }
  }
  /** Runs, extents and reader of an inode or of an older copy of one. */
  function content(inode, shown) {
    const found = attempt(() => layout(inode), null)
    if (!found) damage.add('The block list of an inode is damaged', shown)
    const { runs, tree, inline } = found ?? { runs: [], tree: [] }, extents = extentsOf(space, runs, inode.size), special = EMPTY.has(inode.type)
    const read = () => {
      if (!found) throw new FormatError(`The block list of inode ${inode.number} is damaged, so its content cannot be put together`)
      if (special) return new Uint8Array(0)
      if (inode.flags & 0x800) throw new FormatError('This file is encrypted by the file system (fscrypt)')
      if (inline) return slice(inode.place, 0, inode.size, 'content inside the inode').slice()
      if (!runs.length && inode.size) return readExtents(bytes, [{ offset: null, length: inode.size }], inode.size)
      return readExtents(bytes, extents, inode.size)
    }
    return { runs, tree, extents, read, resident: Boolean(inline && !special && inode.size) }
  }

  // Extended attributes that do not fit into the inode have a block of their own, which several inodes can share.
  const nodes = [], live = new Map(), removed = [], listed = new Set(), lost = new Map(), attributes = new Set()
  const describe = inode => ({
    mode: octal(inode.mode), permissions: permissions(inode.mode), kind: [DIR, REGULAR].includes(inode.type) ? undefined : KINDS[inode.type] ?? 'Unknown type', uid: inode.uid, gid: inode.gid, links: inode.links,
  })
  const target = (inode, read) => inode.type === LINK && inode.size ? attempt(() => text(read()), undefined) : undefined
  const add = (path, inode, fields, body, more = {}) => {
    const size = EMPTY.has(inode.type) ? 0 : inode.size, entry = { path, dir: inode.type === DIR, size, id: String(inode.number), ...fields, ...describe(inode), linkTarget: target(inode, body.read), times: { ...inode.times, ...(fields.deleted && inode.dtime ? { deleted: fromUnix(inode.dtime) } : {}) }, resident: body.resident || undefined, extents: body.extents, read: body.read }
    nodes.push({ entry, runs: body.runs, size, resident: body.resident, inode, tree: body.tree, ...more })
    if (fields.allocated && inode.acl) attributes.add(inode.acl)
  }
  function visit(inode, path, depth) {
    const { runs, extents, tree } = content(inode, path || '/')
    regions.push({ label: 'Directory', extents: extentsOf(space, runs).filter(extent => extent.offset !== null && inVolume(space, { cluster: extent.offset / unit, count: extent.length / unit })) })
    for (const block of tree) regions.push({ label: 'Extent tree', extents: [{ offset: block * unit, length: unit }] })
    const data = attempt(() => readExtents(bytes, extents), null)
    if (!data) { damage.add('A directory cannot be read', path || '/'); return }
    for (let start = 0; start < data.length; start += unit) {
      for (const item of parseEntries(data.subarray(start, start + unit), sb.inodes, typed)) {
        if (item.name === '.' || item.name === '..') continue
        const shown = `${path}/${safeName(item.name)}`
        if (item.removed) { removed.push({ ...item, path: shown, offset: part(extents, start + item.at, 1)[0]?.offset ?? null }); continue }
        const child = inodeOf(item.inode)
        if (!child || !allocated(item.inode)) { damage.add('A directory lists an inode that is not in use', `${shown} (inode ${item.inode})`); if (!child) continue }
        const known = live.has(item.inode)
        if (!known) live.set(item.inode, shown)
        const body = content(child, shown)
        add(shown, child, { allocated: true }, body, { alias: known })
        if (child.type !== DIR && !known) for (const block of body.tree) regions.push({ label: 'Extent tree', extents: [{ offset: block * unit, length: unit }] })
        if (child.type === DIR && !known && depth < DEEPEST && nodes.length < LIMITS.entries) visit(child, shown, depth + 1)
      }
    }
  }
  const root = inodeOf(ROOT_INODE)
  if (!root || root.type !== DIR) warnings.push('The root directory cannot be read, so only inodes without a name are listed')
  else { live.set(ROOT_INODE, '/'); if (root.acl) attributes.add(root.acl); visit(root, '', 0) }

  const dead = (inode, body) => inode.size || body.runs.length ? {} : { verdict: ['unknown', NOTES.cleared] }
  const nameOnly = (item, note) => nodes.push({
    entry: { path: item.path, dir: item.type === 2, size: 0, id: String(item.inode), deleted: true, allocated: false, times: {}, extents: [], read: () => { throw new FormatError(note) } }, runs: [], size: 0, resident: false, verdict: ['unknown', note],
  })
  // Names are judged after the walk, because only then it is known who uses their inode now.
  for (const item of removed) {
    const key = `${item.path}#${item.inode}`, inode = item.inode ? inodeOf(item.inode) : null
    if (listed.has(key)) continue
    listed.add(key)
    if (!lost.has(item.inode)) lost.set(item.inode, item.path)
    if (!inode) nameOnly(item, NOTES.number)
    else if (allocated(item.inode)) nameOnly(item, `Only the name survives. Inode ${item.inode} belongs to ${live.get(item.inode) ?? 'a file without a name'} now: this is an older name of that file, or the inode was reused.`)
    else { const body = content(inode, item.path); add(item.path, inode, { deleted: true, allocated: false }, body, dead(inode, body)) }
  }
  const last = Math.min(sb.inodes, LIMITS.records)
  if (sb.inodes > last) warnings.push(`Only the first ${last} of ${sb.inodes} inodes were searched for deleted files without a name`)
  for (let number = sb.firstInode; number <= last; number++) {
    const inode = inodeOf(number), inUse = allocated(number)
    if (live.has(number) || (lost.has(number) && !inUse) || !inode || !inode.times.changed || !inode.mode) continue
    if (number === sb.orphans) { regions.push({ label: 'Orphan file (kernel)', extents: content(inode, 'orphan file').extents.filter(extent => extent.offset !== null) }); continue }
    const path = `${ORPHANS}/OrphanFile-${number}`, body = content(inode, path)
    add(path, inode, { deleted: true, allocated: inUse }, body, inUse ? { verdict: ['complete', NOTES.open] } : dead(inode, body))
  }

  for (const block of attributes) regions.push({ label: 'Extended attributes', extents: [{ offset: block * unit, length: unit }] })
  // Quota files (inodes 3 and 4) and the block that leads to the space reserved for growing (inode 7) belong to no directory.
  for (const [number, label] of [[3, 'User quota'], [4, 'Group quota'], [7, 'Resize inode']]) {
    const inode = sb.roCompat & 0x100 || number === 7 ? inodeOf(number) : null, found = inode?.size ? attempt(() => layout(inode), null) : null
    if (found) regions.push({ label, extents: [...found.tree.slice(0, number === 7 ? 1 : Infinity).map(block => ({ offset: block * unit, length: unit })), ...(number === 7 ? [] : extentsOf(space, found.runs))].filter(extent => extent.offset !== null) })
  }
  const journal = readJournal()
  function readJournal() {
    const inode = sb.compat & 0x4 && sb.journal ? inodeOf(sb.journal) : null
    if (!inode || inode.type !== REGULAR) return null
    const { extents, tree } = content(inode, 'journal')
    for (const block of tree) regions.push({ label: 'Extent tree', extents: [{ offset: block * unit, length: unit }] })
    const log = attempt(() => readExtents(bytes, extents, inode.size), null)
    if (!log || log.length < 1024 || be32(log, 0) !== JOURNAL) { warnings.push('The journal cannot be read'); return { extents, transactions: [] } }
    return { extents, ...parseJournal(log) }
  }
  /** Copies of inodes: the last one of each file that is deleted now or whose inode has been reused. */
  const copies = new Map()
  for (const { sequence, committed, blocks } of journal?.transactions ?? []) {
    for (const { block, at: from, raw } of blocks) {
      const home = group.findIndex(item => item && block >= item.inodes && block < item.inodes + itable)
      if (home < 0) continue
      for (let i = 0; (i + 1) * inodeSize <= unit; i++) {
        const number = home * sb.inodesPerGroup + (block - group[home].inodes) * (unit / inodeSize) + i + 1, copy = parseInode(raw.subarray(i * inodeSize, (i + 1) * inodeSize), number, part(journal.extents, from + i * inodeSize, 1)[0]?.offset ?? null)
        if (number < sb.firstInode || !copy.mode) continue
        const list = copies.get(number) ?? [], state = JSON.stringify([copy.size, copy.links, copy.times.modified?.raw, copy.times.changed?.raw, copy.generation])
        if (list.at(-1)?.state !== state) list.push({ ...copy, sequence, committed, state })
        list.at(-1).until = sequence
        copies.set(number, list)
      }
    }
  }
  // Copies of directory blocks give names, even when the driver erases removed ones: inode -> names in the order they were logged.
  const names = new Map()
  for (const { sequence, blocks } of journal?.transactions ?? []) {
    for (const { raw } of blocks) {
      if (u16(raw, 4) !== 12 || raw[6] !== 1 || raw[8] !== 0x2e || u32(raw, 0) > sb.inodes) continue
      const self = u32(raw, 0), folder = live.get(self) ?? lost.get(self) ?? names.get(self)?.at(-1).path
      if (!folder) continue
      for (const item of parseEntries(raw, sb.inodes, typed)) if (!item.removed && item.name !== '.' && item.name !== '..') names.set(item.inode, [...names.get(item.inode) ?? [], { sequence, path: `${folder === '/' ? '' : folder}/${safeName(item.name)}` }])
    }
  }
  for (const [number, list] of copies) {
    const now = allocated(number) ? inodeOf(number) : null, files = new Map()
    for (const copy of list) if (copy.links && copy.size && copy.type !== DIR && copy.generation !== now?.generation) files.set(copy.generation, copy)
    for (const copy of files.values()) {
      const name = names.get(number)?.findLast(item => item.sequence <= copy.until)?.path ?? lost.get(number) ?? `/OrphanFile-${number}`, path = `${FROM_JOURNAL}${name}`, body = content(copy, path), key = `${path}#${number}`
      if (listed.has(key)) continue
      listed.add(key)
      add(path, copy, { deleted: true, allocated: false, foundIn: `Journal transaction ${copy.sequence}${copy.committed ? `, written ${copy.committed.iso}` : ''}` }, body, { guess: ['complete', NOTES.copy] })
    }
  }

  if (journal) regions.push({ label: 'Journal', extents: journal.extents.filter(extent => extent.offset !== null) })
  if (sb.incompat & 0x4) warnings.push('The journal has transactions that were not written to their place yet. They are not applied here, so recent changes may be missing.')
  if (at === 1024 && !(sb.state & 1)) warnings.push('The volume is not marked clean: it was not unmounted, or errors were found')
  warnings.push(...damage.lines())
  let free = 0
  for (let block = 0; block < space.count; block++) if (!space.used(block)) free++

  const detail = ({ entry, inode, runs, tree }) => inode ? {
    facts: {
      Inode: inode.number, State: entry.foundIn ? 'Older copy from the journal' : allocated(inode.number) ? 'In use' : 'Not in use (deleted)', Kind: KINDS[inode.type] ?? 'Unknown type', Mode: `${octal(inode.mode)} (${permissions(inode.mode)})`, 'User id': inode.uid, 'Group id': inode.gid, Links: inode.links,
      Size: inode.size, '512-byte sectors': inode.sectors, Flags: flagText(inode.flags, FLAGS), Generation: inode.generation, 'Extended attributes': inode.acl ? `in block ${inode.acl}` : '', 'Link target': entry.linkTarget ?? '',
    },
    times: [{ source: entry.foundIn ?? 'Inode', ...inode.times, ...(allocated(inode.number) && !entry.foundIn ? {} : { deleted: fromUnix(inode.dtime) }) }],
    attributes: [{
      type: inode.flags & INLINE || entry.resident ? 'Inside the inode' : inode.flags & EXTENTS ? 'Extents' : 'Block list', id: 0, name: '', resident: Boolean(entry.resident), flags: '', size: inode.size, allocated: runs.reduce((sum, run) => sum + (run.cluster === null && run.unwritten === undefined ? 0 : run.count), 0) * unit, initialized: inode.size,
      runs: runs.map(run => ({ cluster: run.cluster ?? run.unwritten ?? null, count: run.count, offset: (run.cluster ?? run.unwritten ?? null) === null ? null : (run.cluster ?? run.unwritten) * unit, length: run.count * unit, ...(run.unwritten === undefined ? {} : { unwritten: true }) })),
    }, ...tree.map(block => ({ type: 'Extent tree', id: 0, name: '', resident: false, flags: '', size: unit, allocated: unit, initialized: unit, runs: [{ cluster: block, count: 1, offset: block * unit, length: unit }] }))],
    record: inode.offset === null ? [] : [{ offset: inode.offset, length: inodeSize }],
    versions: (copies.get(inode.number) ?? []).map(copy => ({ source: `Journal transaction ${copy.sequence}`, committed: copy.committed, size: copy.size, links: copy.links, ...copy.times, deleted: copy.dtime ? fromUnix(copy.dtime) : null, offset: copy.offset, runs: attempt(() => layout(copy).runs, []).map(run => ({ cluster: run.cluster, count: run.count })) })),
  } : { facts: { Inode: Number(entry.id), State: 'Only the name is left' }, times: [], attributes: [], record: [] }

  /** Inodes without a listed entry, such as the root directory (2) or the journal (8). */
  const lookup = id => {
    const inode = inodeOf(Number(id))
    return inode?.mode ? { entry: { path: inode.number === ROOT_INODE ? '/' : `Inode ${inode.number}`, dir: inode.type === DIR, id: String(inode.number), size: inode.size, allocated: allocated(inode.number), ...describe(inode) }, ...content(inode, `inode ${inode.number}`), size: inode.size, inode } : null
  }

  const name = sb.incompat & 0x2c0 || sb.roCompat & 0x478 ? 'ext4' : sb.compat & 0x4 ? 'ext3' : 'ext2'
  return finish({
    type: 'ext4', label: `${name} volume`, bytes, space, nodes, warnings, regions: regions.filter(region => region.extents.length), detail, extra: { super: sb, journal, lookup },
    virtual: journal ? [{ path: '/$Journal', extents: journal.extents }] : [],
    info: {
      'File system': name, 'Volume label': sb.label, UUID: sb.uuid, 'Block size': unit, Blocks: sb.blocks, 'Free blocks': free, Inodes: sb.inodes, 'Inode size': inodeSize, 'Block groups': groups, 'Last mounted at': sb.mountedAt, Created: sb.made?.iso ?? '', 'Last mounted': sb.mounted?.iso ?? '', 'Last written': sb.written?.iso ?? '',
      Features: [flagText(sb.compat, COMPAT), flagText(sb.incompat, INCOMPAT), flagText(sb.roCompat, RO_COMPAT)].filter(Boolean).join(', '),
      Journal: !journal ? 'none' : journal.transactions.length ? `${count(journal.transactions.length, 'transaction')} readable, ${sb.incompat & 0x4 ? 'some not replayed yet' : 'all written to their place'}` : 'empty', 'Time zone of stored times': 'UTC',
    },
  })
}

/**
 * jbd2 journal: transactions in the order of their numbers, including old ones that the log has not overwritten yet. A descriptor
 * block lists where the blocks behind it belong; a commit block with the same number ends the transaction and has its time.
 */
export function parseJournal(log) {
  const unit = be32(log, 12), length = Math.min(be32(log, 16), Math.floor(log.length / unit)), first = be32(log, 20), incompat = be32(log, 4) === 4 ? be32(log, 40) : 0
  if (unit < 1024 || unit > 65536 || first < 1 || !(length > first)) return { transactions: [] }
  const wide = Boolean(incompat & 0x2), v3 = Boolean(incompat & 0x10), tagSize = v3 ? 16 : 12 + (incompat & 0x8 ? 2 : 0) - (wide ? 0 : 4), end = unit - (incompat & 0x18 ? 4 : 0), transactions = new Map()
  const kind = number => { const at = number * unit; return be32(log, at) === JOURNAL ? be32(log, at + 4) : 0 }, wrap = number => number >= length ? number - length + first : number
  for (let number = first; number < length; number++) {
    const sequence = be32(log, number * unit + 8)
    if (kind(number) === 2) {
      const at = number * unit, item = transactions.get(sequence)
      if (item) item.committed = fromUnixNs(be64(log, at + 48) * 1000000000n + BigInt(be32(log, at + 56)))
      continue
    }
    if (kind(number) !== 1) continue
    const item = transactions.get(sequence) ?? { sequence, committed: null, blocks: [] }
    let at = number * unit + 12, data = number
    for (let guard = 0; guard < unit && at + tagSize <= number * unit + end; guard++) {
      const flags = v3 ? be32(log, at + 4) : be16(log, at + 6), block = be32(log, at) + (wide ? be32(log, at + 8) * 2 ** 32 : 0)
      data = wrap(data + 1)
      const from = data * unit
      need(log, from, unit, 'journal block')
      const raw = log.slice(from, from + unit)
      // A logged block that starts with the journal's own magic number is stored with zeros there.
      if (flags & 1) raw.set([0xc0, 0x3b, 0x39, 0x98])
      if (!isZero(raw)) item.blocks.push({ block, at: from, raw })
      at += tagSize + (flags & 2 ? 0 : 16)
      if (flags & 8) break
    }
    transactions.set(sequence, item)
  }
  return { transactions: [...transactions.values()].sort((a, b) => a.sequence - b.sequence), clean: be32(log, 28) === 0, next: be32(log, 24) }
}
