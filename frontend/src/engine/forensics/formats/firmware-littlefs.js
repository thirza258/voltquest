/**
 * LittleFS v2 volumes (disk versions 2.0 and 2.1), the file system of many ESP32 and other microcontroller devices.
 *
 * All metadata is a log. A change adds a commit with its own CRC to one block of a pair, and a full block is rewritten into
 * its sister block. Replaying both blocks therefore gives the current files and the versions they replaced. Small files live
 * inside the log; larger ones are chains of data blocks that no checksum covers, so an earlier version of those can be
 * checked against the blocks in use, but it can never be proven intact.
 *
 * LittleFS stores no times. The ESP-IDF port keeps a modification time in user attribute "t", which is what `times` shows.
 * Not supported: LittleFS v1 (another layout) and volumes whose two superblocks are both damaged.
 */
import { FormatError, be32, concat, i64, isAscii, safe, slice, text, u32 } from '../bytes.js'
import { crc32 } from '../checksum.js'
import { LIMITS } from '../limits.js'
import { fromUnix } from '../time.js'

const NONE = 0xffffffff, SUPERBLOCK = 0x0ff, FILE = 0x001, DIR = 0x002, PAIR = 0x200, INLINE = 0x201, CTZ = 0x202, CREATE = 0x401, DELETE = 0x4ff, ERASED = 0x5ff, MOVE = 0x7ff
const TIME = 0x74 // attribute "t"
const EARLY = 978307200000 // 2001-01-01: a device clock that shows less was never set
const MOST = 8 * LIMITS.entries // files and versions; more than this is refused, and tables show LIMITS.entries of them
/** The CRC-32 polynomial without the final inversion. */
const lfsCrc = (bytes, value = NONE) => (crc32(bytes, (value ^ NONE) >>> 0) ^ NONE) >>> 0
const bits = value => { let count = 0; for (let v = value >>> 0; v; v &= v - 1) count++; return count }
const many = (value, one, more = `${one}s`) => `${value} ${value === 1 ? one : more}`
const collect = (map, key, value) => { if (map.has(key)) map.get(key).push(value); else map.set(key, [value]) }
const join = (path, name) => `${path}/${name.replace(/[/#]/g, '_')}`

/** Every valid commit of one metadata block. Tags are XOR-chained and commits end in a CRC, so reading stops at the first break. */
function readLog(b, size, block) {
  const start = block * size, log = { block, revision: u32(b, start), commits: [], cut: null }
  let at = 4, last = NONE, crc = lfsCrc(b.subarray(start, start + 4)), tags = [], end = 4, erased = null, next = null
  while (at + 4 <= size) {
    const tag = (be32(b, start + at) ^ last) >>> 0, type = tag >>> 20, field = tag & 0x3ff, length = field === 0x3ff ? 0 : field
    if (tag >>> 31 || at + 4 + length > size) break
    if ((type & 0x780) === 0x500) {
      if (length < 4 || lfsCrc(b.subarray(start + at, start + at + 4), crc) !== u32(b, start + at + 4)) break
      at += 4 + length
      log.commits.push({ tags, end: at })
      last = (tag ^ ((type & 1) << 31)) >>> 0
      erased = next; next = null; tags = []; crc = NONE; end = at
    } else {
      crc = lfsCrc(b.subarray(start + at, start + at + 4 + length), crc)
      if (type === ERASED && length >= 8) next = { length: u32(b, start + at + 4), crc: u32(b, start + at + 8) }
      tags.push({ type, id: (tag >>> 10) & 0x3ff, at, length, gone: field === 0x3ff })
      last = tag; at += 4 + length
    }
  }
  // Since version 2.1 a commit records the checksum of the erased space behind it. Other bytes there mean a write was cut off.
  if (log.commits.length && erased && end + erased.length <= size && lfsCrc(b.subarray(start + end, start + end + erased.length)) !== erased.crc) log.cut = end
  return log
}

/** Both logs of a pair. The older block belongs to the same history only if its revision is the one before. */
function readPair(b, size, pair) {
  const logs = pair.map(block => readLog(b, size, block)), newest = logs[1].commits.length && (!logs[0].commits.length || ((logs[1].revision - logs[0].revision) | 0) > 0) ? 1 : 0
  const log = logs[newest].commits.length ? logs[newest] : null, other = logs[1 - newest].commits.length ? logs[1 - newest] : null
  const related = Boolean(log && other) && ((log.revision - other.revision) | 0) === 1
  return { pair, log, older: related ? other : null, stray: related ? null : other }
}

/** Block size and limits from the superblock, which both blocks of the first pair hold. */
function geometry(b) {
  const sizes = isAscii(b, 8, 'littlefs') && b.length >= 32 ? [u32(b, 24)] : []
  for (let size = 128; size + 32 <= b.length && size <= 1 << 20; size *= 2) if (isAscii(b, size + 8, 'littlefs')) sizes.push(size)
  for (const size of sizes) {
    if (size < 128 || size % 4 || size * 2 > b.length) continue
    const { log } = readPair(b, size, [0, 1]), tag = log?.commits[0].tags.find(({ type, length }) => type === INLINE && length >= 24)
    if (!tag) continue
    const [version, stored, count, nameMax, fileMax, attrMax] = [0, 4, 8, 12, 16, 20].map(offset => u32(b, log.block * size + tag.at + 4 + offset))
    if (stored !== size) continue
    if (version >>> 16 !== 2) throw new FormatError(`LittleFS disk version ${version >>> 16}.${version & 0xffff} is not supported`)
    return { size, stored: count, count: Math.min(count, Math.floor(b.length / size)), version: `${version >>> 16}.${version & 0xffff}`, nameMax, fileMax, attrMax }
  }
  throw new FormatError('No LittleFS superblock with a valid checksum was found')
}

const bytesKey = bytes => { let key = ''; for (let i = 0; i < bytes.length; i++) key += String.fromCharCode(bytes[i]); return key }
/** Applies the commits of one log and returns the state after the last. `events` receives file versions and removals in commit order. */
function replay(b, size, log, events) {
  const start = log.block * size, entries = [], blank = () => ({ type: 0, name: '', content: null, attrs: new Map(), version: null })
  let tail = null, split = false, move = null
  log.commits.forEach(({ tags }, commit) => {
    const touched = new Map() // entry -> offset of the tag that gave it its new content or, without one, its new attributes
    for (const { type, id, at, length, gone } of tags) {
      const data = b.subarray(start + at + 4, start + at + 4 + length)
      if (type === CREATE) entries.splice(id, 0, blank())
      else if (type === DELETE) {
        const [entry] = entries.splice(id, 1)
        if (!entry) continue
        touched.delete(entry)
        events.push({ removal: true, name: entry.name, file: entry.type === FILE, pair: entry.content?.pair ?? null, block: log.block, at, commit })
      } else if (type < 0x400 && id !== 0x3ff) {
        while (entries.length <= id) entries.push(blank())
        const entry = entries[id]
        if (!touched.has(entry) || (type & 0x700) === 0x200) touched.set(entry, at)
        if (type < 0x100) { entry.type = type; entry.name = text(data) }
        else if (type >= 0x300) { if (gone) entry.attrs.delete(type & 0xff); else entry.attrs.set(type & 0xff, data) }
        else if (type === INLINE) entry.content = { inline: start + at + 4, length }
        else if (type === CTZ && length >= 8) entry.content = { head: u32(data, 0), length: u32(data, 4) }
        else entry.content = type === PAIR && length >= 8 ? { pair: [u32(data, 0), u32(data, 4)] } : null
      } else if ((type & 0x700) === 0x600 && length >= 8) { tail = [u32(data, 0), u32(data, 4)]; split = Boolean(type & 1) }
      else if (type === MOVE && length >= 12) move = [u32(data, 0), u32(data, 4), u32(data, 8)]
    }
    for (const [entry, at] of touched) {
      if (entry.type !== FILE || !entry.content || entry.content.pair) continue
      const { inline, head, length } = entry.content
      const body = inline !== undefined ? `=${bytesKey(b.subarray(inline, inline + length))}` : `@${head},${length}`, key = `${[...entry.attrs].map(([type, data]) => `${type}=${bytesKey(data)}`).sort().join()}|${body}`
      if (entry.version?.key === key && entry.version.name === entry.name) continue
      entry.version = { name: entry.name, key, body, content: entry.content, attrs: new Map(entry.attrs), block: log.block, at, commit }
      events.push(entry.version)
    }
  })
  return { entries, tail: tail?.some(block => block !== NONE) ? tail : null, split, move }
}

/** Which block of the chain holds byte `at` of a file. Block n > 0 begins with ctz(n) + 1 pointers. */
function blockIndex(at, size) {
  const room = size - 8, index = Math.floor(at / room)
  return index && Math.floor((at - 4 * (bits(index - 1) + 2)) / room)
}
const pointersOf = n => (n ? 32 - Math.clz32(n & -n) : 0)
/** The data blocks of a file in order. They are linked backwards from the last one; the extra pointers must agree with that. */
function chain(b, geo, { head, length }) {
  if (!length || length > geo.count * geo.size) return { blocks: [], problem: 'its size is impossible for this volume' }
  const last = blockIndex(length - 1, geo.size), blocks = new Array(last + 1), seen = new Set()
  for (let n = last, block = head; ; n--) {
    if (block >= geo.count || seen.has(block)) return { blocks: [], problem: `its chain of data blocks breaks at block ${n + 1} of ${last + 1}` }
    seen.add(block); blocks[n] = block
    if (!n) break
    block = u32(b, block * geo.size)
  }
  for (let n = 1; n <= last; n++) for (let x = 1; x < pointersOf(n); x++) if (u32(b, blocks[n] * geo.size + 4 * x) !== blocks[n - 2 ** x]) return { blocks, problem: `the pointers in block ${n + 1} of ${last + 1} do not agree with each other` }
  return { blocks, problem: null }
}
/** Where the bytes of a version are, as `{ offset, length }` pieces of the volume. */
function extentsOf(geo, { inline, length }, blocks) {
  if (inline !== undefined) return [{ offset: inline, length }]
  let left = length
  return blocks.map((block, n) => { const skip = 4 * pointersOf(n), take = Math.min(left, geo.size - skip); left -= take; return { offset: block * geo.size + skip, length: take } })
}
const readExtents = (b, extents) => concat(extents.map(({ offset, length }) => slice(b, offset, length, 'file data')))

const VERDICTS = {
  inline: ['complete', 'The content is inside the metadata log, in a commit whose checksum is correct.'],
  free: ['complete', 'Nothing in this volume wrote to its blocks later. That is necessary but not proof, because LittleFS has no checksum over file data: compare a hash or check the content.'],
  same: ['complete', 'A current file still uses its blocks: this is an old name of that file, or an earlier and shorter state of it.'],
  twin: ['unknown', 'A current file under another name lists exactly the same blocks. That is a rename, or the blocks were reused for a file of the same size.'],
  shared: ['unknown', 'A removed file of another directory lists some of the same blocks, and the order of the two is not known. Only one of them can be intact.'],
  gone: ['overwritten', 'All its blocks were written again later. The bytes shown are the later content of those blocks.'],
}
/**
 * `recovery` and `recoveryNote` for every earlier version. A block belongs to the version that wrote it last. Versions share a
 * block when one continues the other: appending keeps the full blocks of a file and copies the last one, and a rename or a
 * change of attributes keeps them all. Commits have an order inside one directory, but not between directories.
 */
function judge(b, geo, items, used) {
  const parent = [], owner = new Map(), latest = new Map(), twins = new Map(), nodes = [], claims = new Map()
  const root = id => { while (parent[id] !== id) id = parent[id] = parent[parent[id]]; return id }
  const time = item => { const data = item.attrs.get(TIME); return data ? bytesKey(data) : null }
  const last = item => item.blocks.length - 1, full = item => blockIndex(item.content.length, geo.size) > last(item)
  const unite = (x, y, upTo) => { for (let n = 0; n <= upTo; n++) if (x.blocks[n] === y.blocks[n]) parent[root(x.ids[n])] = root(y.ids[n]) }
  items.forEach((item, order) => {
    if (item.removal) { latest.delete(item.path); return }
    item.ids = item.blocks.map((block, n) => { const id = parent.length; parent.push(id); nodes.push({ item, block, n, order }); return id })
    const before = latest.get(item.path)
    if (before) unite(before, item, before.body === item.body ? last(before) : Math.min(last(before) - (full(before) ? 0 : 1), last(item)))
    latest.set(item.path, item)
    if (item.blocks.length) collect(twins, item.body, item)
  })
  // The same blocks under another name: a rename when the time is the same too, or when one commit did both.
  const moves = new Set(items.filter(item => item.removal).map(item => `${item.block}|${item.commit}`))
  for (const [first, ...rest] of twins.values()) for (const item of rest) {
    const sameTime = time(item) !== null && time(item) === time(first), sameCommit = item.block === first.block && moves.has(`${item.block}|${Math.max(item.commit, first.commit)}`)
    if (item.path !== first.path && (sameTime || sameCommit)) unite(first, item, last(item))
  }
  nodes.forEach(({ item, block, order }, id) => {
    const key = root(id)
    if (!owner.has(key)) owner.set(key, { live: false, first: order, folders: new Set() })
    const group = owner.get(key)
    group.live ||= item.state === 'current'; group.first = Math.min(group.first, order); group.folders.add(item.folder)
    if (!claims.has(block)) claims.set(block, new Set())
    claims.get(block).add(key)
  })
  for (const item of items) {
    if (item.removal || item.state === 'current') continue
    if (item.content.inline !== undefined) { [item.recovery, item.recoveryNote] = VERDICTS.inline; continue }
    if (!item.blocks.length) { [item.recovery, item.recoveryNote] = ['overwritten', `The content cannot be collected: ${item.problem}. That block was written again later.`]; continue }
    let gone = 0, unclear = 0, live = 0
    item.blocks.forEach((block, n) => {
      const key = root(item.ids[n]), mine = owner.get(key), others = [...claims.get(block)].filter(other => other !== key).map(other => owner.get(other))
      if (mine.live) live++
      else if (used.get(block) === 'metadata' || others.some(other => other.live || ([...mine.folders].join() === [...other.folders].join() && other.first > mine.first))) gone++
      else if (others.some(other => [...mine.folders].join() !== [...other.folders].join())) unclear++
    })
    const twin = gone && twins.get(item.body).some(other => other.state === 'current' && other.path !== item.path && time(other) === null && time(item) === null)
    if (twin) [item.recovery, item.recoveryNote] = VERDICTS.twin
    else if (gone === item.blocks.length) [item.recovery, item.recoveryNote] = VERDICTS.gone
    else if (gone) [item.recovery, item.recoveryNote] = ['partial', `${gone} of its ${item.blocks.length} blocks were written again later, so part of the content is gone.`]
    else if (item.problem) [item.recovery, item.recoveryNote] = ['partial', `At least one of its blocks was written again later: ${item.problem}.`]
    else [item.recovery, item.recoveryNote] = unclear ? VERDICTS.shared : live ? VERDICTS.same : VERDICTS.free
  }
}

/**
 * Everything the opener and the table need: `tree` (current entries), `history` (versions and removals in commit order, per
 * directory) and `used` (blocks of current data).
 */
export function parseLittlefs(b) {
  const geo = geometry(b), { size, count } = geo, warnings = [], parts = new Map(), used = new Map()
  const inside = pair => pair.every(block => block < count) && pair[0] !== pair[1], keyOf = pair => `${Math.min(...pair)}-${Math.max(...pair)}`
  const load = pair => {
    const key = keyOf(pair)
    if (!parts.has(key)) {
      const part = { ...readPair(b, size, pair), events: [], state: null }
      if (part.older) replay(b, size, part.older, part.events)
      if (part.log) part.state = replay(b, size, part.log, part.events)
      parts.set(key, part)
    }
    return parts.get(key)
  }
  if (geo.stored > count) warnings.push(`The volume has ${geo.stored} blocks of ${size} bytes; this data ends after ${count}`)

  // Tails thread all directories. The last pair with a superblock is the root; a pending move is spread over all pairs.
  const move = [0, 0, 0]
  let root = [0, 1]
  for (let pair = [0, 1]; pair;) {
    if (!inside(pair) || used.has(pair[0]) || used.has(pair[1])) { warnings.push(`The directory list is damaged: it goes on at blocks ${pair.join(' and ')}, which are outside the volume or already part of it`); break }
    for (const block of pair) used.set(block, 'metadata')
    const { state, log } = load(pair)
    if (!state) { warnings.push(`Metadata blocks ${pair.join(' and ')} hold no valid commit: a directory, or a part of one, is missing`); break }
    if (log.cut !== null) warnings.push(`Metadata block ${log.block} has unexpected bytes behind its last complete commit (offset ${log.cut}): a write that was cut off, for example by a power loss, or damage`)
    if (state.entries.some(entry => entry.type === SUPERBLOCK)) root = pair
    state.move?.forEach((value, n) => { move[n] = (move[n] ^ value) >>> 0 })
    pair = state.tail
  }
  const moving = (move[0] >>> 28) & 7 ? { id: (move[0] >>> 10) & 0x3ff, pair: move.slice(1) } : null

  const tree = [], history = [], listed = new Set(), visited = new Set(), queue = [{ path: '', pair: root, removed: false }]
  // Every directory counts: the blocks of an unread file would look free, and an old version would then be judged wrongly.
  const checkSize = () => { if (tree.length + history.length > MOST) throw new FormatError(`This volume has more than ${MOST} files and versions, too many for this reader`) }
  while (queue.length) {
    checkSize()
    const { path, pair: head, removed } = queue.shift(), live = new Map(), events = [], latest = new Map(), versions = new Map()
    for (let pair = head; pair;) {
      // Blocks of a removed directory may have been reused since; then they say nothing about it.
      const usable = inside(pair) && !visited.has(keyOf(pair)) && (removed ? !pair.some(block => used.has(block)) : used.has(pair[0]))
      if (!usable) { if (!removed) warnings.push(`The metadata of ${path || 'the root directory'} at blocks ${pair.join(' and ')} is outside the directory list or listed twice`); break }
      visited.add(keyOf(pair))
      const { state, events: found } = load(pair)
      for (const event of found) events.push(event)
      if (!state) break
      if (!removed) state.entries.forEach((entry, id) => {
        if (entry.type === SUPERBLOCK || !entry.name) return
        if (moving?.id !== id || !moving.pair.some(block => pair.includes(block))) { live.set(entry.name, entry); return }
        // lfs_dir_getslice skips the moved entry and renumbers the rest, and with that it also misses the entry behind it.
        const next = state.entries[id + 1]?.name
        warnings.push(`${join(path, entry.name)} was being moved when the device stopped. The copy at the old place is not listed${next ? `. The LittleFS library does not show ${join(path, next)} either, until its next write repairs the volume` : ''}`)
      })
      pair = state.split ? state.tail : null
    }
    for (const event of events) {
      const at = join(path, event.name)
      if (event.removal) {
        if (event.file) history.push({ ...event, path: at, folder: path })
        if (event.pair && live.get(event.name)?.type !== DIR) queue.push({ path: at, pair: event.pair, removed: true })
        for (const item of versions.get(event.name) ?? []) item.state = 'removed'
        latest.delete(event.name)
      } else if (latest.get(event.name)?.key !== event.key) { // a rewritten block lists its files again; that is no new version
        const item = { ...event, path: at, folder: path, state: live.has(event.name) ? 'earlier' : 'removed' }, before = latest.get(event.name)
        // Some tools store the content first and its time with the next commit. The stage between the two is no version.
        if (before && !before.attrs.size && event.attrs.size && before.body === event.body) before.stage = true
        history.push(item); listed.add(`${event.name}|${event.key}`); latest.set(event.name, item); collect(versions, event.name, item)
      }
    }
    for (const [name, entry] of live) {
      const at = join(path, name)
      if (entry.type === DIR) { tree.push({ path: at, dir: true, attrs: entry.attrs }); if (entry.content?.pair) queue.push({ path: at, pair: entry.content.pair, removed: false }) }
      else if (latest.has(name)) { latest.get(name).state = 'current'; tree.push({ path: at, dir: false, version: latest.get(name) }) }
      else warnings.push(`${at} has no readable content record`)
    }
  }

  // A free metadata block keeps its log until it is reused. Its directory is not known any more.
  const paired = new Set([...parts.values()].flatMap(({ log, older }) => [log?.block, older?.block]))
  for (let block = 0; block < count; block++) {
    if (paired.has(block)) continue
    checkSize()
    const log = readLog(b, size, block), events = []
    if (log.commits.length) replay(b, size, log, events)
    for (const event of events) if (!event.removal && !listed.has(`${event.name}|${event.key}`)) { listed.add(`${event.name}|${event.key}`); history.push({ ...event, path: join(`/$Old-metadata/block-${block}`, event.name), folder: `/$Old-metadata/block-${block}`, state: 'removed' }) }
  }

  // LittleFS creates a file as an empty entry and writes the content with the next commit. The empty stage is no version.
  const kept = history.filter(item => item.removal || item.state === 'current' || (!item.stage && (item.content.length || item.attrs.size)))
  let budget = 2e6 // data blocks to follow in all, so that a hostile volume cannot keep the reader busy
  for (const item of kept) {
    if (item.removal) continue
    Object.assign(item, { blocks: [], problem: null }, item.content.inline !== undefined ? {} : budget > 0 ? chain(b, geo, item.content) : { problem: 'the volume lists too many blocks to follow them all' })
    budget -= item.blocks.length
    item.extents = extentsOf(geo, item.content, item.blocks)
    if (item.state === 'current') {
      if (item.problem) warnings.push(`${item.path} is damaged: ${item.problem}`)
      const double = item.blocks.filter((block, n) => { const other = used.has(block); used.set(block, `${item.path}|${n}`); return other })
      if (double.length) warnings.push(`${item.path} uses blocks that also belong to other data: ${double.slice(0, 5).join(', ')}`)
    }
  }
  judge(b, geo, kept, used)
  if (warnings.length > 50) warnings.splice(50, warnings.length, `${warnings.length - 50} more problems are not listed`)
  return { geo, warnings, tree, history: kept, used }
}

/** Attribute "t" as a time stamp: 8 bytes, or 4 bytes before ESP-IDF 5. */
function modifiedOf(attrs) {
  const data = attrs.get(TIME)
  if (data?.length !== 4 && data?.length !== 8) return null
  try { const stamp = fromUnix(data.length === 4 ? u32(data, 0) : safe(i64(data, 0))); return stamp && { ...stamp, source: 'LittleFS attribute "t", Unix seconds' } } catch { return null }
}
/** `times`, a remark about an unset clock, and attributes with an unknown meaning. */
function attributesOf(attrs) {
  const modified = modifiedOf(attrs), others = [...attrs].filter(([type]) => type !== TIME || !modified).map(([type, data]) => `0x${type.toString(16).padStart(2, '0')} (${many(data.length, 'byte')})`)
  return { times: modified ? { modified } : {}, ...(modified && modified.ms < EARLY ? { clock: 'before 2001: the clock of the device was not set, or the port stores a counter' } : {}), ...(others.length ? { attributes: others.join(', ') } : {}) }
}
const storedText = item => (item.content.inline !== undefined ? 'in the metadata log' : many(item.blocks.length, 'data block'))
const STATES = { earlier: 'earlier version of a file that still exists', removed: 'the file was removed or renamed later' }

export function openLittlefs(b) {
  const volume = parseLittlefs(b), { geo, tree, history, used, warnings } = volume, versions = history.filter(item => !item.removal)
  const file = item => ({
    path: item.path, dir: false, size: item.content.length, ...attributesOf(item.attrs), stored: storedText(item), log: `metadata block ${item.block}, offset ${item.at}`, extents: item.extents,
    read: () => { if (item.content.length && !item.extents.length) throw new FormatError(`${item.path}: ${item.problem}`); return readExtents(b, item.extents) },
  })
  const entries = tree.map(item => (item.dir ? { path: item.path, dir: true, size: 0, ...attributesOf(item.attrs), read: () => new Uint8Array(0) } : file(item.version)))
  const old = versions.filter(item => item.state !== 'current')
  for (const item of old) entries.push({ ...file(item), id: `${item.block}-${item.at}`, deleted: true, state: STATES[item.state], recovery: item.recovery, recoveryNote: item.recoveryNote })
  const free = []
  for (let block = 0; block < geo.count; block++) {
    const from = block * geo.size
    if (used.has(block) || b.subarray(from, from + geo.size).every(byte => byte === 0xff)) continue
    if (free.length && free.at(-1).offset + free.at(-1).length === from) free.at(-1).length += geo.size
    else free.push({ offset: from, length: geo.size })
  }
  const loose = free.reduce((sum, { length }) => sum + length, 0)
  if (loose) entries.push({ path: '/$Unallocated', dir: false, size: loose, times: {}, virtual: true, extents: free, content: `${many(loose / geo.size, 'free block')} with data from earlier use`, read: () => readExtents(b, free) })
  if (entries.length > LIMITS.entries) { warnings.push(`Only the first ${LIMITS.entries} of ${entries.length} entries are listed`); entries.length = LIMITS.entries }
  const files = tree.filter(item => !item.dir).length
  return {
    label: 'LittleFS volume', entries, warnings, extra: { littlefs: volume },
    info: {
      'Disk version': geo.version, 'Block size': geo.size, Blocks: `${geo.stored}, ${used.size} in use`, 'Current entries': `${many(files, 'file')}, ${many(tree.length - files, 'directory', 'directories')}`, 'Earlier versions': old.length,
      Limits: `names ${geo.nameMax} bytes, files ${geo.fileMax} bytes, attributes ${geo.attrMax} bytes`,
      Times: versions.some(item => modifiedOf(item.attrs)) ? 'LittleFS stores no times. These come from user attribute "t", where the ESP-IDF port keeps the modification time by the clock of the device. The port can also be built to keep a counter there.' : 'none: LittleFS stores no times, and no file has the time attribute of the ESP-IDF port',
      ...(b.length > geo.stored * geo.size ? { 'Data behind the volume': b.length - geo.stored * geo.size } : {}),
    },
  }
}

const KINDS = { current: 'Current version', earlier: 'Earlier version', removed: 'Version of a removed file' }
/** Every version of every file in commit order, with the removals between them. */
export function littlefsReader(b) {
  const { geo, history, warnings } = parseLittlefs(b)
  if (history.length > LIMITS.records) warnings.push(`Only the first ${LIMITS.records} of ${history.length} versions and removals are listed`)
  const rows = history.slice(0, LIMITS.records).map(item => {
    const place = { block: item.block, offset: item.at, commit: item.commit + 1 }
    if (item.removal) return { id: `removal/${item.block}-${item.at}`, stamp: null, kind: 'file removal', text: `${item.path} was removed or renamed`, cells: { state: 'removal', path: item.path, size: '', stored: '', ...place, recovery: '' } }
    return {
      id: `version/${item.block}-${item.at}`, stamp: modifiedOf(item.attrs), kind: `file version (${item.state})`, text: `${KINDS[item.state]}: ${item.path}, ${many(item.content.length, 'byte')}${item.recovery ? `, recovery: ${item.recovery}` : ''}`,
      cells: { state: item.state, path: item.path, size: item.content.length, stored: storedText(item), ...place, recovery: item.recovery ?? '', ...(item.recoveryNote ? { note: item.recoveryNote } : {}) },
    }
  })
  return {
    title: 'LittleFS file versions', columns: ['state', 'path', 'size', 'stored', 'block', 'offset', 'commit', 'recovery'], rows, warnings,
    info: {
      'Block size': geo.size, Order: 'Rows of one directory are in the order in which the device committed them. A removal stores no time: it lies between the times of its neighbours.',
      Recovery: '"complete" is proven only for content in the metadata log, which has a checksum. For data blocks it means that nothing in this volume wrote to them later; the note of each row says more.',
    },
  }
}
