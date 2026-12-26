/**
 * NTFS volumes, read from the master file table (MFT). Every file has an MFT record. A deletion clears its in-use flag and
 * raises its sequence number by one; name, times and data runs stay until the record is reused. That is why deleted files can
 * be listed in full, and why the state of their clusters has to be judged separately.
 *
 * - Entry ids are `record-sequence` from the record header. `fileReference` is the pair that other artifacts (change journal,
 *   shell links) store for the same file: for a deleted file it carries the sequence number from before the deletion.
 * - `times` come from $STANDARD_INFORMATION, which programs can set. `fnCreated`, `fnModified`, `fnChanged` and `fnAccessed`
 *   come from $FILE_NAME, which only the file system driver writes. A difference is a lead for timestomping, not a proof.
 * - Alternate data streams are entries of their own, `/dir/file.txt:Zone.Identifier`. References are split only at `:/`, so
 *   the path works in one unchanged. A stream has no times of its own.
 * - Names left in the slack of a directory index are listed as deleted when no MFT record describes them any more. `disk.istat`
 *   of the directory shows all of them, with the times of the last index update.
 * - Records without a name are listed as `/$OrphanFiles/OrphanFile-<record>`, except 12 to 23, which the system reserves.
 *
 * Not decoded: compressed (LZNT1) and encrypted (EFS) content, transactions in $LogFile, reparse point targets.
 */
import { FormatError, be32, i8, isAscii, isZero, need, slice, text16, u16, u32, u64, u8, be16 } from '../bytes.js'
import { LIMITS } from '../limits.js'
import { fromFiletime } from '../time.js'
import { extentsOf, finish, flagText, part, readExtents, safeName, tally, totalOf } from './disk-volume.js'

const SI = 0x10, LIST = 0x20, FN = 0x30, SD = 0x50, LABEL = 0x60, VERSION = 0x70, DATA = 0x80, ROOT = 0x90, ALLOCATION = 0xa0, BITMAP = 0xb0
const TYPES = {
  0x10: '$STANDARD_INFORMATION', 0x20: '$ATTRIBUTE_LIST', 0x30: '$FILE_NAME', 0x40: '$OBJECT_ID', 0x50: '$SECURITY_DESCRIPTOR', 0x60: '$VOLUME_NAME', 0x70: '$VOLUME_INFORMATION', 0x80: '$DATA',
  0x90: '$INDEX_ROOT', 0xa0: '$INDEX_ALLOCATION', 0xb0: '$BITMAP', 0xc0: '$REPARSE_POINT', 0xd0: '$EA_INFORMATION', 0xe0: '$EA', 0x100: '$LOGGED_UTILITY_STREAM',
}
const FILE_FLAGS = [[0x1, 'Read-only'], [0x2, 'Hidden'], [0x4, 'System'], [0x20, 'Archive'], [0x100, 'Temporary'], [0x200, 'Sparse'], [0x400, 'Reparse point'], [0x800, 'Compressed'], [0x1000, 'Offline'], [0x2000, 'Not indexed'], [0x4000, 'Encrypted']]
const STREAM_FLAGS = [[0xff, 'Compressed'], [0x4000, 'Encrypted'], [0x8000, 'Sparse']]
const NAMESPACES = ['POSIX', 'Win32', 'DOS', 'Win32 and DOS'], TIMES = ['created', 'modified', 'changed', 'accessed']
const ROOT_RECORD = 5, ORPHANS = '/$OrphanFiles', DEEPEST = 255

const big = (b, o) => Number(u64(b, o))
const power2 = value => value > 0 && Number.isInteger(Math.log2(value))
/** File reference: 48-bit record number, 16-bit sequence number. */
const reference = (b, o) => ({ record: u32(b, o) + u16(b, o + 4) * 2 ** 32, sequence: u16(b, o + 6) })
const before = sequence => sequence - 1 || 0xffff
const timesAt = (b, o) => Object.fromEntries(TIMES.map((key, i) => [key, fromFiletime(u64(b, o + i * 8))]))

export const isNtfs = (bytes, at = 0) => isAscii(bytes, at + 3, 'NTFS    ')
function readBoot(bytes, at) {
  if (at < 0 || at + 512 > bytes.length || !isNtfs(bytes, at)) return null
  const sector = u16(bytes, at + 11), code = bytes[at + 13], perCluster = code > 128 ? 2 ** (256 - code) : code, unit = sector * perCluster
  const sized = value => value < 0 ? 2 ** -value : value * unit
  const boot = { sector, unit, sectors: big(bytes, at + 40), mft: big(bytes, at + 48), mirror: big(bytes, at + 56), record: sized(i8(bytes, at + 64)), index: sized(i8(bytes, at + 68)), serial: u64(bytes, at + 72).toString(16).toUpperCase().padStart(16, '0') }
  return power2(sector) && sector >= 256 && sector <= 4096 && power2(perCluster) && unit <= 2 ** 21 && power2(boot.record) && boot.record >= 512 && boot.record <= 65536 && boot.sectors > 0 ? boot : null
}

/**
 * Update sequence array: on disk, the last two bytes of each 512-byte stride hold a counter and the real bytes sit in the
 * header. Puts them back; false when a stride does not carry the counter, so the block is torn or damaged.
 */
function mend(block) {
  const at = u16(block, 4), words = u16(block, 6)
  if (words < 2 || at + words * 2 > block.length) return false
  let whole = true
  for (let i = 1; i < words && i * 512 <= block.length; i++) {
    const end = i * 512 - 2
    if (block[end] !== block[at] || block[end + 1] !== block[at + 1]) { whole = false; continue }
    block[end] = block[at + i * 2]; block[end + 1] = block[at + i * 2 + 1]
  }
  return whole
}

function signed(b, at, size) {
  let value = 0
  for (let i = size - 1; i >= 0; i--) value = value * 256 + b[at + i]
  return b[at + size - 1] & 0x80 ? value - 2 ** (size * 8) : value
}
/** Data runs: pairs of length and signed distance from the previous run. A run without a distance is sparse. */
function dataRuns(b, at, end) {
  const runs = []
  let cluster = 0
  while (at < end && b[at]) {
    const lengthSize = b[at] & 15, stepSize = b[at] >> 4, count = lengthSize && lengthSize <= 8 ? signed(b, at + 1, lengthSize) : 0
    if (count <= 0 || stepSize > 8 || at + 1 + lengthSize + stepSize > end) throw new FormatError('An attribute has damaged data runs')
    if (stepSize) cluster += signed(b, at + 1 + lengthSize, stepSize)
    runs.push({ cluster: stepSize ? cluster : null, count })
    at += 1 + lengthSize + stepSize
  }
  return runs
}

/** One MFT record. `raw` is a private copy, because the fixups are applied in place. */
function parseRecord(raw, number) {
  if (!isAscii(raw, 0, 'FILE')) return null
  const whole = mend(raw), base = reference(raw, 32), flags = u16(raw, 22)
  const record = { number, lsn: u64(raw, 8), sequence: u16(raw, 16), links: u16(raw, 18), live: Boolean(flags & 1), dir: Boolean(flags & 2), flags, used: Math.min(u32(raw, 24), raw.length), base: base.record ? base : null, attributes: [], damaged: !whole }
  try {
    for (let at = u16(raw, 20); at + 16 <= record.used && u32(raw, at) !== 0xffffffff;) {
      const length = u32(raw, at + 4), type = u32(raw, at)
      if (length < 24 || at + length > raw.length) throw new FormatError('An attribute is longer than its record')
      const item = { type, id: u16(raw, at + 14), flags: u16(raw, at + 12), name: raw[at + 9] ? text16(slice(raw, at + u16(raw, at + 10), raw[at + 9] * 2)) : '' }
      if (raw[at + 8]) Object.assign(item, { start: big(raw, at + 16), allocated: big(raw, at + 40), size: big(raw, at + 48), valid: big(raw, at + 56), runs: dataRuns(raw, at + u16(raw, at + 32), at + length) })
      else item.value = slice(raw, at + u16(raw, at + 20), u32(raw, at + 16), 'resident attribute')
      record.attributes.push(item)
      at += length
    }
  } catch (error) {
    if (!(error instanceof FormatError)) throw error
    record.damaged = true
  }
  return record
}

function fileName(b) {
  need(b, 0, 66, '$FILE_NAME')
  return { parent: reference(b, 0), times: timesAt(b, 8), size: big(b, 48), flags: u32(b, 56), space: b[65], name: text16(slice(b, 66, b[64] * 2, 'file name')) }
}
function attributeList(b) {
  const items = []
  for (let at = 0; at + 26 <= b.length && u16(b, at + 4) >= 26; at += u16(b, at + 4)) items.push({ type: u32(b, at), named: b[at + 6] > 0, start: big(b, at + 8), ...reference(b, at + 16) })
  return items
}

function sidText(b, at) {
  const parts = u8(b, at + 1)
  need(b, at, 8 + parts * 4, 'SID')
  return ['S', b[at], be16(b, at + 2) * 2 ** 32 + be32(b, at + 4), ...Array.from({ length: parts }, (_, i) => u32(b, at + 8 + i * 4))].join('-')
}
const ownerOf = descriptor => u32(descriptor, 4) ? sidText(descriptor, u32(descriptor, 4)) : null
/** $Secure:$SDS holds each security descriptor once; files refer to it by id. Every 256 KB block is followed by its copy. */
function securityOwners(stream) {
  const owners = new Map()
  for (let block = 0; block < stream.length; block += 0x80000) {
    for (let at = block; at + 20 < Math.min(stream.length, block + 0x40000);) {
      const size = u32(stream, at + 16)
      if (size <= 20 || at + size > stream.length) break
      owners.set(u32(stream, at + 4), ownerOf(stream.subarray(at + 20, at + size)))
      at += Math.ceil(size / 16) * 16
    }
  }
  return owners
}

/** Attempts something optional; damage there must not hide the rest of the volume. */
function attempt(run, otherwise) {
  try { return run() } catch (error) { if (error instanceof FormatError) return otherwise; throw error }
}

export function openNtfs(bytes) {
  const warnings = [], damage = tally()
  let boot = readBoot(bytes, 0)
  if (!boot) {
    boot = [512, 4096].map(size => readBoot(bytes, bytes.length - size)).find(copy => copy && Math.abs((copy.sectors + 1) * copy.sector - bytes.length) < copy.unit)
    if (!boot) throw new FormatError('This is not a readable NTFS volume: no usable boot sector, and no copy of it in the last sector')
    warnings.push('The boot sector is damaged. Its backup copy in the last sector of the volume was used instead.')
  }
  const { unit } = boot, declared = boot.sectors * boot.sector
  const space = { unit, first: 0, count: Math.min(Math.floor(declared / unit), Math.ceil(bytes.length / unit)), origin: 0, used: () => true }
  if (declared > bytes.length) warnings.push(`The volume declares ${declared} bytes, but only ${bytes.length} are in this image`)

  const content = item => {
    if (item.value) return item.value.slice()
    if (item.flags & 0xff) throw new FormatError('This stream is compressed by NTFS (LZNT1), which this workbench does not decode')
    return readExtents(bytes, extentsOf(space, item.runs, item.size), item.size, item.valid)
  }

  // The MFT describes itself in record 0. A fragmented one continues in further records, found through the runs known so far.
  const first = cluster => attempt(() => parseRecord(slice(bytes, cluster * unit, boot.record).slice(), 0), null)
  const isData = item => item.type === DATA && !item.name && item.runs
  let zero = first(boot.mft)
  if (!zero?.attributes.some(isData)) {
    zero = first(boot.mirror)
    if (!zero?.attributes.some(isData)) throw new FormatError('The master file table cannot be read: neither $MFT nor $MFTMirr has a valid first record')
    warnings.push('The first MFT record is damaged. The copy in $MFTMirr was used instead.')
  }
  const table = { ...zero.attributes.find(isData) }, more = zero.attributes.find(item => item.type === LIST)
  for (const item of more ? attempt(() => attributeList(content(more)), []) : []) {
    if (item.type !== DATA || item.named || !item.start || !item.record) continue
    const next = attempt(() => parseRecord(readExtents(bytes, part(extentsOf(space, table.runs), item.record * boot.record, boot.record)), item.record), null)
    table.runs = [...table.runs, ...next?.attributes.find(other => isData(other) && other.start === item.start)?.runs ?? []]
  }
  const tableExtents = extentsOf(space, table.runs), recordAt = number => part(tableExtents, number * boot.record, boot.record)
  const wanted = Math.floor(Math.min(table.size, totalOf(tableExtents), bytes.length) / boot.record), records = []
  if (wanted > LIMITS.records) warnings.push(`Only the first ${LIMITS.records} of ${wanted} MFT records were read`)
  for (let number = 0; number < Math.min(wanted, LIMITS.records); number++) {
    const raw = attempt(() => { const at = recordAt(number); return totalOf(at) === boot.record ? readExtents(bytes, at) : null }, null)
    if (!raw) { damage.add('MFT records lie outside this image', `record ${number}`); records.push(null); continue }
    const record = parseRecord(raw, number)
    if (record ? record.damaged : !isZero(raw)) damage.add('An MFT record is damaged or was only partly written', `record ${number}`)
    records.push(record)
  }

  /** Attributes of a file, including those that moved to extension records because the first record was full. */
  function attributesOf(record) {
    const list = record.attributes.find(item => item.type === LIST), all = record.attributes.filter(item => item !== list), out = list ? [list] : []
    if (list) for (const number of new Set(attempt(() => attributeList(content(list)), []).map(item => item.record))) if (number !== record.number && records[number]?.base?.record === record.number) all.push(...records[number].attributes)
    for (const item of all.sort((a, b) => (a.start ?? 0) - (b.start ?? 0))) {
      const head = item.start ? out.find(other => other.runs && other.type === item.type && other.name === item.name) : null
      if (head) head.runs = [...head.runs, ...item.runs]
      else out.push({ ...item })
    }
    return out.sort((a, b) => a.type - b.type)
  }
  for (const record of records) {
    if (!record || record.base) continue
    record.all = attributesOf(record)
    const names = record.all.filter(item => item.type === FN && item.value).map(item => attempt(() => fileName(item.value), null)).filter(Boolean)
    // The DOS name is an alias of the Win32 name in the same directory, not another link.
    record.names = names.some(name => name.space !== 2) ? names.filter(name => name.space !== 2) : names
    record.aliases = names.filter(name => !record.names.includes(name))
  }
  const matches = (record, sequence) => !sequence || record.sequence === sequence || (!record.live && before(record.sequence) === sequence)
  /** Path of the directory behind a parent reference: '' for the root, null when its record is gone or belongs to a later file. */
  function folder({ record: number, sequence }, depth = 0) {
    if (number === ROOT_RECORD) return ''
    const parent = records[number]
    if (!parent?.names?.length || !parent.dir || !matches(parent, sequence) || depth > DEEPEST) return null
    if (parent.path === undefined) {
      parent.path = null    // ends the search when damaged records contain each other
      parent.path = `${folder(parent.names[0].parent, depth + 1) ?? ORPHANS}/${safeName(parent.names[0].name)}`
    }
    return parent.path
  }

  const find = (number, type, name = '') => records[number]?.all?.find(item => item.type === type && item.name === name)
  const map = find(6, DATA) ? attempt(() => content(find(6, DATA)), null) : null
  if (map && map.length * 8 >= space.count) space.used = cluster => Boolean(map[cluster >> 3] & (1 << (cluster & 7)))
  else warnings.push('$Bitmap cannot be read, so every cluster counts as allocated and no free space is listed')
  const owners = find(9, DATA, '$SDS') ? attempt(() => securityOwners(content(find(9, DATA, '$SDS'))), new Map()) : new Map()

  const nodes = [], regions = [], listed = new Set()
  /** Unused bytes of a record, without the two at the end of each 512-byte stride that belong to the fixups. */
  const spare = record => Array.from({ length: boot.record / 512 }, (_, i) => [Math.max(record.used, i * 512), i * 512 + 510]).filter(([from, to]) => from < to).flatMap(([from, to]) => part(recordAt(record.number), from, to - from))
  /** A stream as a node: clusters, size and reader. Content inside the record leaves the rest of the record as slack. */
  const stream = (item, record) => {
    if (!item) return { runs: [], size: 0, resident: false, read: () => new Uint8Array(0) }
    if (item.value) return { runs: [], size: item.value.length, resident: true, tail: spare(record), read: () => content(item) }
    const size = item.size ?? 0, lead = size > LIMITS.inflatedBytes && item.runs[0]?.cluster === null ? item.runs[0].count * unit : 0
    // A journal that has been in use for years starts with gigabytes of sparse space. Only what follows is read then.
    return lead ? { runs: item.runs, size, lead, resident: false, read: () => readExtents(bytes, part(extentsOf(space, item.runs, size), lead)) } : { runs: item.runs, size, resident: false, read: () => content(item) }
  }
  const add = (fields, { read, runs, size, resident, lead, tail }, more = {}) => {
    const entry = { ...fields, size, resident: resident || undefined, note: lead ? `The first ${lead} bytes are sparse and left out of the content` : undefined, extents: extentsOf(space, runs, size), read }
    nodes.push({ entry, runs, size, resident, tail, ...more })
  }

  for (const record of records) {
    if (!record?.all) continue
    const { all, live, dir, number } = record, value = all.find(item => item.type === SI)?.value
    const info = value ? attempt(() => { need(value, 0, 48); return { times: timesAt(value, 0), flags: u32(value, 32), security: value.length >= 72 ? u32(value, 52) : 0, usn: value.length >= 72 ? String(u64(value, 64)) : '0' } }, null) : null
    record.info = info
    const descriptor = all.find(item => item.type === SD), main = all.find(item => item.name === (dir ? '$I30' : '') && item.type === (dir ? ALLOCATION : DATA))
    record.owner = descriptor ? attempt(() => ownerOf(content(descriptor)), null) : owners.get(info?.security) ?? null
    // The root directory has no entry of its own, but its attributes take clusters, and a data stream can hang on it as on any other directory.
    const root = number === ROOT_RECORD, names = root ? [] : record.names.length ? record.names : live || number < 24 || !(info || main) ? [] : [{ name: `OrphanFile-${number}`, parent: { record: -1 }, times: {} }]
    const system = !root && (number < 24 || folder(names[0]?.parent ?? { record: -1 }) === '/$Extend')
    const id = `${number}-${record.sequence}`, address = { id, ...(live ? {} : { deleted: true }), allocated: live, fileReference: live ? id : `${number}-${before(record.sequence)}` }
    const streams = path => { for (const item of all) if (item.type === DATA && item.name) add({ path: `${path}:${safeName(item.name)}`, dir: false, times: {}, ...address, streamOf: path }, stream(item, record), { record, system }) }
    if (root) streams('/')
    names.forEach((name, index) => {
      const path = `${folder(name.parent) ?? ORPHANS}/${safeName(name.name)}`
      const seen = { attributes: flagText(info?.flags ?? 0, FILE_FLAGS), links: names.length > 1 ? names.length : undefined, owner: record.owner ?? undefined }
      add({ path, dir, times: info?.times ?? {}, ...address, ...seen, fnCreated: name.times.created, fnModified: name.times.modified, fnChanged: name.times.changed, fnAccessed: name.times.accessed }, stream(main, record), { record, alias: index > 0, system })
      listed.add(`${path}#${address.fileReference}`)
      if (!index) streams(path)
    })
    if (live) for (const item of all) if (item.runs && (system ? names[0]?.name !== '$BadClus' : item.type !== DATA)) regions.push({ label: system ? names[0]?.name ?? `Record ${number}` : item.type === ALLOCATION ? 'Directory index' : TYPES[item.type] ?? 'File attribute', extents: extentsOf(space, item.runs).filter(extent => extent.offset !== null) })
  }

  /**
   * Names of removed entries in the unused part of a directory index. The marker that ends the used part usually covers the start
   * of the first one, and with it the file reference: `target` is null then. In a block with children the marker is 8 bytes
   * longer and covers the parent reference too, so that name is taken only when its times make sense.
   */
  function remnants(record, path) {
    const out = [], index = type => record.all.find(item => item.type === type && item.name === '$I30'), root = index(ROOT)?.value, blocks = index(ALLOCATION), inUse = index(BITMAP)
    if (!root || root.length < 32) return out
    const scan = (block, from, extents, branch) => {
      const start = Math.ceil(from / 8) * 8 - (branch ? 24 : 16)
      for (let at = Math.max(0, start); at + 82 <= block.length; at += 8) {
        const key = at + 16, length = block[key + 64], parent = reference(block, key), covered = branch && at === start
        if ((!covered && (parent.record !== record.number || !matches(record, parent.sequence))) || !length || block[key + 65] > 3 || key + 66 + length * 2 > block.length) continue
        const name = fileName(block.subarray(key)), target = reference(block, at)
        // eslint-disable-next-line no-control-regex
        if (/[\0-\x1f]/.test(name.name) || !name.times.created || (covered && TIMES.some(time => !(name.times[time]?.ms > 0 && name.times[time].ms < 4102444800000)))) continue
        out.push({ ...name, target: target.record && target.sequence ? target : null, offset: part(extents, at, 1)[0]?.offset ?? null })
        at += Math.ceil((82 + length * 2) / 8) * 8 - 8
      }
    }
    if (root.length >= 16 + u32(root, 24)) scan(root, 16 + u32(root, 20), [], Boolean(root[28] & 1))
    const step = u32(root, 8)
    if (!blocks || !power2(step) || step < 512 || step > 65536) return out
    const data = attempt(() => content(blocks), null), used = inUse ? attempt(() => content(inUse), null) : null
    if (!data) { damage.add('A directory index cannot be read', path || '/'); return out }
    for (let i = 0; (i + 1) * step <= data.length; i++) {
      const block = data.subarray(i * step, (i + 1) * step)
      if (!isAscii(block, 0, 'INDX')) { if (!isZero(block)) damage.add('A block of a directory index is damaged', path || '/'); continue }
      if (!mend(block)) damage.add('A block of a directory index is damaged', path || '/')
      const unused = used && !(used[i >> 3] & (1 << (i & 7)))
      scan(block, 24 + u32(block, unused ? 24 : 28), part(extentsOf(space, blocks.runs), i * step, step), Boolean(block[36] & 1))
    }
    return out
  }
  for (const record of records) {
    const path = !record?.all || !record.dir ? null : record.number === ROOT_RECORD ? '' : folder({ record: record.number, sequence: 0 })
    if (path === null) continue
    record.remnants = remnants(record, path)
    for (const { target, ...name } of record.remnants) {
      if (!target || name.space === 2) continue
      const file = records[target.record], id = `${target.record}-${target.sequence}`, shown = `${path}/${safeName(name.name)}`
      if (listed.has(`${shown}#${id}`)) continue
      listed.add(`${shown}#${id}`)
      const still = file?.all && file.names.length && matches(file, target.sequence) ? file : null, now = still && `${folder(still.names[0].parent) ?? ORPHANS}/${safeName(still.names[0].name)}`
      const main = still && !still.dir ? stream(still.all.find(item => item.type === DATA && !item.name), still) : { runs: [], size: name.size, resident: false, read: () => { throw new FormatError(`Only the directory entry of this file survives. MFT record ${target.record} belongs to another file now, so its content cannot be located.`) } }
      add({ path: shown, dir: Boolean(name.flags & 0x10000000), times: name.times, id, deleted: true, allocated: false, fileReference: id, foundIn: `Index slack of ${path || '/'}` }, main, {
        record: still, alias: true,
        verdict: still ? ['complete', `Only this name was removed from the directory. The file is listed as ${now}.`] : ['overwritten', `Only name, size and times survive, in the slack of the directory index. MFT record ${target.record} was reused.`],
      })
    }
  }

  const label = find(3, LABEL)?.value ? text16(find(3, LABEL).value) : '', version = find(3, VERSION)?.value, log = find(2, DATA) ? attempt(() => content(find(2, DATA)), null) : null
  const state = version?.length >= 12 ? u16(version, 10) : 0
  if (state & 1) warnings.push('The volume is marked dirty: it was not unmounted cleanly, so recent changes may be missing from the MFT')
  const backup = declared < bytes.length ? declared : null
  if (backup !== null) {
    regions.push({ label: 'Backup boot sector', extents: [{ offset: backup, length: Math.min(boot.sector, bytes.length - backup) }] })
    if (!readBoot(bytes, backup)) warnings.push('The backup boot sector in the last sector is damaged')
  }
  warnings.push(...damage.lines())
  let freeClusters = 0
  for (let cluster = 0; cluster < space.count; cluster++) if (!space.used(cluster)) freeClusters++

  const describe = item => ({
    type: TYPES[item.type] ?? `0x${item.type.toString(16)}`, id: item.id, name: item.name, resident: !item.runs, flags: flagText(item.flags, STREAM_FLAGS),
    size: item.value ? item.value.length : item.size ?? 0, allocated: item.value ? item.value.length : item.allocated ?? 0, initialized: item.value ? item.value.length : item.valid ?? 0,
    runs: (item.runs ?? []).map(run => ({ cluster: run.cluster, count: run.count, offset: run.cluster === null ? null : run.cluster * unit, length: run.count * unit })),
  })
  const detail = ({ entry, record }) => record ? {
    facts: {
      'MFT record': record.number, 'Sequence number': record.sequence, 'File reference': entry.fileReference, State: record.live ? 'In use' : 'Not in use (deleted)', Kind: record.dir ? 'Directory' : 'File', 'Link count': record.links,
      Attributes: flagText(record.info?.flags ?? 0, FILE_FLAGS), Owner: record.owner ?? '', 'Security id': record.info?.security ?? 0, 'Last change journal entry (USN)': record.info?.usn ?? '0', '$LogFile sequence number': String(record.lsn), 'Bytes used in the record': record.used,
    },
    times: [{ source: '$STANDARD_INFORMATION', ...record.info?.times }, ...[...record.names, ...record.aliases].map(name => ({ source: `$FILE_NAME (${NAMESPACES[name.space] ?? name.space})`, name: name.name, ...name.times }))],
    attributes: record.all.map(describe), record: recordAt(record.number),
    remnants: (record.remnants ?? []).map(({ name, target, size, times, offset }) => ({ name, file: target ? `${target.record}-${target.sequence}` : '', size, offset, ...times })),
  } : { facts: { 'File reference': entry.fileReference, State: 'Only a directory index entry is left', 'Found in': entry.foundIn }, times: [{ source: '$FILE_NAME in the directory index', ...entry.times }], attributes: [], record: [] }

  /** Records without a listed entry, such as the root directory: `5` or `5-5`. */
  const lookup = id => {
    const record = records[Number(id.split('-')[0])]
    return record?.all ? { entry: { path: folder({ record: record.number, sequence: 0 }) || '/', dir: record.dir, size: 0, id: `${record.number}-${record.sequence}`, deleted: !record.live, allocated: record.live, fileReference: `${record.number}-${record.sequence}` }, record, runs: [], size: 0, resident: false } : null
  }

  return finish({
    type: 'ntfs', label: 'NTFS volume', bytes, space, nodes, warnings, regions, detail, extra: { boot, lookup },
    info: {
      'File system': version?.length >= 12 ? `NTFS ${version[8]}.${version[9]}` : 'NTFS', 'Volume label': label, 'Serial number': boot.serial, 'Cluster size': unit, Clusters: space.count, 'Free clusters': freeClusters,
      'MFT records': wanted, 'MFT record size': boot.record, 'MFT starts at cluster': boot.mft, 'Volume state': state & 1 ? 'dirty' : 'clean',
      $LogFile: !log ? 'not readable' : log.every(byte => byte === 0xff) ? 'empty (filled with 0xFF): no transactions are recorded' : isAscii(log, 0, 'RSTR') ? 'has restart pages; transactions are not decoded' : 'not recognised', 'Time zone of stored times': 'UTC',
    },
  })
}
