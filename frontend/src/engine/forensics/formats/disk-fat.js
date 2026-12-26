/**
 * FAT12, FAT16 and FAT32 volumes. A deletion overwrites the first byte of the directory entry with 0xE5 and clears the chain in
 * the file allocation table (FAT); the rest of the entry, with first cluster and size, stays until the slot is reused.
 *
 * - Entry ids count directory slots from the start of the root directory, 16 per sector, beginning at 3. That is the metadata
 *   address Sleuth Kit prints for the same entry.
 * - The clusters behind the first one are lost with the chain. A deleted file is read as Sleuth Kit does it: from its first
 *   cluster on, leaving out clusters that are in use. `recovery` and `recoveryNote` say how far that can be trusted.
 * - A deleted name without a long-name entry has lost its first character and is shown with "_" in its place.
 * - Times are local time of the writing device and the volume does not store its zone. Creation has 10 ms steps, modification
 *   2 s, and the access field is only a date.
 *
 * Not decoded: exFAT, which shares nothing but the name, and extended attributes of OS/2.
 */
import { FormatError, isAscii, isZero, need, text16, u16, u32 } from '../bytes.js'
import { fromDos } from '../time.js'
import { clusterExtents, count, extentsOf, finish, flagText, inVolume, offsetOf, readExtents, safeName, tally } from './disk-volume.js'

const FLAGS = [[0x01, 'Read-only'], [0x02, 'Hidden'], [0x04, 'System'], [0x20, 'Archive']]
const LONG = 0x0f, VOLUME = 0x08, DIRECTORY = 0x10, GONE = 0xe5, ORPHANS = '/$OrphanFiles', DEEPEST = 64
const CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0'
const oem = bytes => Array.from(bytes, byte => byte < 128 ? String.fromCharCode(byte) : CP437[byte - 128]).join('')
const NOTES = {
  joined: 'All clusters it would occupy are free. The FAT chain is gone, so this assumes that the file was stored in one piece.',
  around: 'Clusters after its first one are in use: the file was stored around them, or they were reused later. They are left out here, so the content may have gaps or foreign parts.',
  start: 'Its first cluster belongs to another file now, but later ones are still free. The bytes shown are the clusters it would occupy in one piece, with their current content.',
  taken: 'All clusters it would occupy belong to other files now. The bytes shown are their current content.',
  short: 'There are not enough free clusters behind its first one, so its content cannot be put together.',
  nowhere: 'The entry points outside this volume, so its content cannot be located.',
}

/** Boot sector fields, or null when they do not describe a FAT volume. */
export function readFatBoot(b) {
  if (b.length < 512 || (b[0] !== 0xeb && b[0] !== 0xe9)) return null
  const sector = u16(b, 11), perCluster = b[13], reserved = u16(b, 14), copies = b[16], rootEntries = u16(b, 17), sectors = u16(b, 19) || u32(b, 32), perFat = u16(b, 22) || u32(b, 36)
  if (![512, 1024, 2048, 4096].includes(sector) || !perCluster || perCluster & (perCluster - 1) || !reserved || !copies || copies > 4 || !sectors || !perFat || (b[21] !== 0xf0 && b[21] < 0xf8)) return null
  const rootStart = reserved + copies * perFat, rootSectors = Math.ceil(rootEntries * 32 / sector), dataStart = rootStart + rootSectors, clusters = Math.floor((sectors - dataStart) / perCluster)
  if (clusters < 1) return null
  const bits = clusters < 4085 ? 12 : clusters < 65525 ? 16 : 32, tail = u16(b, 22) ? 36 : 64
  if ((bits === 32) !== !u16(b, 22)) return null
  return {
    bits, sector, unit: sector * perCluster, sectors, clusters, copies, rootEntries, fatStart: reserved * sector, fatSize: perFat * sector, rootStart: rootStart * sector, dataStart: dataStart * sector, rootCluster: bits === 32 ? u32(b, 44) : 0, media: b[21],
    oem: oem(b.subarray(3, 11)).trim(), signed: b[tail + 2] === 0x29, serial: u32(b, tail + 3).toString(16).toUpperCase().padStart(8, '0').replace(/(.{4})(.{4})/, '$1-$2'), label: oem(b.subarray(tail + 7, tail + 18)).trim(),
  }
}

/**
 * The long-name slots carry a checksum over the 11 bytes of the short name. Run backwards, it gives the first byte that the
 * deletion has overwritten.
 */
function lostByte(short, checksum) {
  let sum = checksum
  for (let i = 10; i > 0; i--) { sum = (sum - short[i]) & 0xff; sum = ((sum << 1) | (sum >> 7)) & 0xff }
  return sum
}
function checksumOf(short) {
  let sum = 0
  for (const byte of short) sum = (((sum & 1) << 7) + (sum >> 1) + byte) & 0xff
  return sum
}
const longPart = slot => text16(Uint8Array.from([...slot.subarray(1, 11), ...slot.subarray(14, 26), ...slot.subarray(28, 32)]))
/** The 8.3 name with the lower-case flags of Windows NT. `first` replaces the lost first byte of a deleted entry. */
function shortText(slot, first = null) {
  const raw = slot.slice(0, 11), lower = slot[12]
  if (first !== null) raw[0] = first
  else if (raw[0] === 0x05) raw[0] = GONE
  const stem = oem(raw.subarray(0, 8)).trimEnd(), extension = oem(raw.subarray(8)).trimEnd()
  return `${lower & 0x08 ? stem.toLowerCase() : stem}${extension ? `.${lower & 0x10 ? extension.toLowerCase() : extension}` : ''}`
}

/** Files of a directory, from its 32-byte slots in disk order: `[{ raw, offset }]`. */
function parseSlots(slots) {
  const out = []
  let pending = []
  for (const slot of slots) {
    const { raw } = slot
    if (!raw[0]) break
    if ((raw[11] & 0x3f) === LONG) { if (pending.length && (pending[0].raw[13] !== raw[13] || (raw[0] & 0x40 && raw[0] !== GONE))) pending = []; pending.push(slot); continue }
    const long = pending, gone = raw[0] === GONE
    pending = []
    if (raw[11] & 0xc0 || (raw[0] === 0x2e && !gone)) continue
    if (raw.subarray(1, 11).some(byte => byte < 0x20) || (!gone && raw[0] < 0x20 && raw[0] !== 0x05)) { out.push({ damaged: true, offset: slot.offset }); continue }
    let name = null, original = null
    if (long.length) {
      const joined = long.map(item => longPart(item.raw)).reverse().join('').split('\0')[0].replace(/\uffff+$/, ''), sum = long[0].raw[13]
      if (gone) {
        const first = lostByte(raw.subarray(0, 11), sum), letter = oem([first])
        // The recovered letter has to fit the long name; otherwise the slots belong to some other, older entry.
        if (joined && (letter === '_' || letter === joined.replace(/^[. ]+/, '')[0]?.toUpperCase())) { name = joined; original = shortText(raw, first) }
      } else if (checksumOf(raw.subarray(0, 11)) === sum && (long[0].raw[0] & 0x3f) === long.length) name = joined
    }
    out.push({ raw, gone, offset: slot.offset, slots: name === null ? [slot] : [...long, slot], name: name ?? shortText(raw, gone ? 0x5f : null), short: shortText(raw, gone ? 0x5f : null), original, long: name !== null })
  }
  return out
}

export function openFat(bytes) {
  const boot = readFatBoot(bytes)
  if (!boot) throw new FormatError('This is not a readable FAT volume: its boot sector does not describe one')
  const warnings = [], damage = tally(), { bits, unit, clusters, rootStart, dataStart } = boot, last = clusters + 2
  if (boot.sectors * boot.sector > bytes.length) warnings.push(`The volume declares ${boot.sectors * boot.sector} bytes, but only ${bytes.length} are in this image`)
  const present = Math.min(clusters, Math.max(0, Math.ceil((bytes.length - dataStart) / unit)))
  need(bytes, boot.fatStart, Math.min(boot.fatSize, Math.ceil(last * bits / 8)), 'file allocation table')

  // One table entry per cluster: 0 is free, a small number is the next cluster, the highest values end a chain.
  const entryAt = (base, cluster) => {
    if (bits === 12) { const at = base + (cluster * 3 >> 1), pair = u16(bytes, at); return cluster & 1 ? pair >> 4 : pair & 0xfff }
    return bits === 16 ? u16(bytes, base + cluster * 2) : u32(bytes, base + cluster * 4) & 0x0fffffff
  }
  const end = bits === 12 ? 0xff8 : bits === 16 ? 0xfff8 : 0x0ffffff8, bad = end - 1, table = new Uint32Array(present + 2), differs = []
  let source = 0
  if ((entryAt(boot.fatStart, 0) & 0xff) !== boot.media && boot.copies > 1 && boot.fatStart + boot.fatSize * 2 <= bytes.length && (entryAt(boot.fatStart + boot.fatSize, 0) & 0xff) === boot.media) { source = 1; warnings.push('The first FAT is damaged. The second copy was used instead.') }
  for (let cluster = 2; cluster < table.length; cluster++) table[cluster] = entryAt(boot.fatStart + source * boot.fatSize, cluster)
  if (!source && boot.copies > 1 && boot.fatStart + boot.fatSize * 2 <= bytes.length) for (let cluster = 2; cluster < table.length; cluster++) if (entryAt(boot.fatStart + boot.fatSize, cluster) !== table[cluster]) differs.push(cluster)
  if (differs.length) warnings.push(`The two copies of the FAT differ for ${count(differs.length, 'cluster')}, first cluster ${differs[0]}`)
  const space = { unit, first: 2, count: present, origin: dataStart, used: cluster => table[cluster] !== 0 }

  const runsOf = list => list.reduce((runs, cluster) => { const run = runs.at(-1); if (run && run.cluster + run.count === cluster) run.count++; else runs.push({ cluster, count: 1 }); return runs }, [])
  const valid = cluster => cluster >= 2 && cluster < table.length
  /** Clusters of a live file or directory. A damaged chain is followed as far as it makes sense. */
  function chain(first, path) {
    const list = [], seen = new Set()
    for (let cluster = first; cluster < end; cluster = table[cluster]) {
      if (!valid(cluster) || seen.has(cluster)) { damage.add(seen.has(cluster) ? 'A FAT chain runs in a circle' : cluster === 0 ? 'A FAT chain ends in a free cluster' : cluster === bad ? 'A FAT chain runs into a cluster marked as bad' : 'A FAT chain leaves the volume', path); break }
      seen.add(cluster); list.push(cluster)
    }
    return list
  }
  const slotsOf = extents => extents.flatMap(({ offset, length }) => Array.from({ length: Math.floor(Math.min(length, bytes.length - offset) / 32) }, (_, i) => ({ offset: offset + i * 32, raw: bytes.subarray(offset + i * 32, offset + i * 32 + 32) })))
  const clusterSlots = cluster => slotsOf([{ offset: offsetOf(space, cluster), length: unit }])
  const plausible = slots => {
    let used = 0
    for (const { raw } of slots) {
      if (!raw[0]) { if (!isZero(raw)) return false; continue }
      if (raw[11] & 0xc0 || ((raw[11] & 0x3f) !== LONG && raw.subarray(1, 11).some(byte => byte < 0x20)) || ((raw[11] & 0x3f) === LONG && u16(raw, 26))) return false
      used++
    }
    return used > 0
  }
  const startsDirectory = cluster => { const at = offsetOf(space, cluster); return isAscii(bytes, at, '.          ') && isAscii(bytes, at + 32, '..         ') && Boolean(bytes[at + 11] & DIRECTORY) }
  /** Clusters of a directory whose chain is gone: the next free cluster belongs to it while it is full and looks like slots. */
  function looseDirectory(first) {
    const list = [first]
    while (clusterSlots(list.at(-1)).every(({ raw }) => raw[0]) && valid(list.at(-1) + 1) && !space.used(list.at(-1) + 1) && plausible(clusterSlots(list.at(-1) + 1)) && !startsDirectory(list.at(-1) + 1)) list.push(list.at(-1) + 1)
    return list
  }

  /** Where the content of a deleted file would be, now that its chain is gone. */
  function recover(first, size) {
    const wanted = Math.ceil(size / unit)
    if (!wanted) return { runs: [] }
    if (!valid(first) || first + 1 > table.length) return { runs: [], verdict: ['unknown', NOTES.nowhere], problem: NOTES.nowhere }
    const joined = { cluster: first, count: wanted }, inUse = clusterExtents({ ...space, first: 0, origin: 0, unit: 1, count: wanted }, index => valid(first + index) && space.used(first + index)).reduce((sum, item) => sum + item.length, 0)
    if (space.used(first)) return inVolume(space, joined) ? { runs: [joined], verdict: inUse === wanted ? ['overwritten', NOTES.taken] : ['partial', NOTES.start] } : { runs: [], verdict: ['overwritten', NOTES.taken], problem: NOTES.short }
    if (!inUse && inVolume(space, joined)) return { runs: [joined], guess: ['complete', NOTES.joined] }
    const list = []
    for (let cluster = first; list.length < wanted && valid(cluster); cluster++) if (!space.used(cluster)) list.push(cluster)
    return list.length === wanted ? { runs: runsOf(list), claims: [joined], verdict: ['partial', NOTES.around] } : { runs: [], verdict: ['unknown', NOTES.short], problem: NOTES.short }
  }

  const nodes = [], regions = [], visited = new Set()
  let label = null
  function visit(slots, path, depth, lost) {
    for (const item of parseSlots(slots)) {
      if (item.damaged) { damage.add('A directory slot holds no valid entry', `offset ${item.offset}`); continue }
      const { raw } = item, attributes = raw[11], deleted = item.gone || lost, first = u16(raw, 26) + (bits === 32 ? u16(raw, 20) * 65536 : 0)
      if (attributes & VOLUME) { if (!deleted && path === '' && !label) label = { text: oem(raw.subarray(0, 11)).trim(), written: fromDos(u16(raw, 24), u16(raw, 22)) }; continue }
      const dir = Boolean(attributes & DIRECTORY), id = String((item.offset - rootStart) / 32 + 3), shown = `${path || ''}/${safeName(item.name)}`, accessed = fromDos(u16(raw, 18))
      const open = dir && valid(first) && (deleted ? !space.used(first) && startsDirectory(first) : true) && !visited.has(first)
      const list = !dir && !deleted ? first ? chain(first, shown) : [] : open ? deleted ? looseDirectory(first) : chain(first, shown) : []
      const found = !dir && deleted ? recover(first, u32(raw, 28)) : { runs: runsOf(list) }, size = dir ? list.length * unit : u32(raw, 28)
      if (dir && deleted && !open) found.verdict = !valid(first) ? ['unknown', NOTES.nowhere] : ['overwritten', 'The cluster that held this directory no longer contains it, so the names inside are lost.']
      if (!deleted && !dir && size > list.length * unit) damage.add('A file is longer than its FAT chain', shown)
      const extents = extentsOf(space, found.runs, size)
      const entry = {
        path: shown, dir, size, id, ...(deleted ? { deleted: true } : {}), allocated: !deleted, attributes: flagText(attributes, FLAGS), shortName: item.long ? item.short : undefined, firstCluster: first,
        times: { created: fromDos(u16(raw, 16), u16(raw, 14), raw[13]), modified: fromDos(u16(raw, 24), u16(raw, 22)), accessed: accessed && { ...accessed, source: 'FAT local date, no time of day' } }, extents,
        read: () => { if (found.problem) throw new FormatError(found.problem); return readExtents(bytes, extents, size) },
      }
      nodes.push({ entry, size, resident: false, ...found, item })
      if (!open) continue
      for (const cluster of list) visited.add(cluster)
      if (!deleted) regions.push({ label: 'Directory', extents })
      if (depth < DEEPEST) visit(slotsOf(extentsOf(space, found.runs)), shown, depth + 1, deleted)
    }
  }
  const rootExtents = bits === 32 ? extentsOf(space, runsOf(chain(boot.rootCluster, 'root directory'))) : [{ offset: rootStart, length: boot.rootEntries * 32 }]
  if (bits === 32) for (const cluster of chain(boot.rootCluster, 'root directory')) visited.add(cluster)
  visit(slotsOf(rootExtents), '', 0, false)
  // A directory whose own entry was reused is found by its first two slots, "." and "..". Its name is lost, its files are not.
  for (let cluster = 2; cluster < table.length; cluster++) {
    if (space.used(cluster) || visited.has(cluster) || !startsDirectory(cluster)) continue
    const list = looseDirectory(cluster)
    for (const item of list) visited.add(item)
    visit(slotsOf(extentsOf(space, runsOf(list))), ORPHANS, 1, true)
  }

  const owner = new Map()
  for (const { entry, runs } of nodes) if (!entry.deleted) for (const run of runs) for (let cluster = run.cluster; cluster < run.cluster + run.count; cluster++) { if (owner.has(cluster)) { damage.add('Two files share a cluster (cross-linked)', `${owner.get(cluster)} and ${entry.path}`); break } owner.set(cluster, entry.path) }
  warnings.push(...damage.lines())
  const marked = clusterExtents(space, cluster => table[cluster] === bad), fats = Array.from({ length: boot.copies }, (_, i) => ({ offset: boot.fatStart + i * boot.fatSize, length: boot.fatSize })).filter(extent => extent.offset + extent.length <= bytes.length)
  regions.push({ label: 'Boot sector', extents: [{ offset: 0, length: boot.sector }] }, ...(boot.fatStart > boot.sector ? [{ label: 'Reserved sectors', extents: [{ offset: boot.sector, length: boot.fatStart - boot.sector }] }] : []), ...fats.map((extent, i) => ({ label: `File allocation table ${i + 1}`, extents: [extent] })), { label: 'Root directory', extents: rootExtents }, ...(marked.length ? [{ label: 'Clusters marked as bad', kind: 'bad', extents: marked }] : []))
  let free = 0
  for (let cluster = 2; cluster < table.length; cluster++) if (!table[cluster]) free++

  const detail = ({ entry, item, runs }) => ({
    facts: {
      'Directory slot': Number(entry.id), State: entry.deleted ? item.gone ? 'Deleted (first byte 0xE5)' : 'Its directory was deleted' : 'In use', Kind: entry.dir ? 'Directory' : 'File', 'Short name': item.short, 'Short name before the deletion': item.original ?? '', 'Long name': item.long ? item.name : '',
      Attributes: entry.attributes, 'First cluster': entry.firstCluster, Size: u32(item.raw, 28), 'FAT chain': entry.deleted ? 'cleared' : count(runs.reduce((sum, run) => sum + run.count, 0), 'cluster'),
    },
    times: [{ source: 'Directory entry (local time)', ...entry.times }],
    attributes: [{ type: entry.dir ? 'Directory slots' : 'Content', id: 0, name: '', resident: false, flags: '', size: entry.size, allocated: runs.reduce((sum, run) => sum + run.count, 0) * unit, initialized: entry.size, runs: runs.map(run => ({ cluster: run.cluster, count: run.count, offset: offsetOf(space, run.cluster), length: run.count * unit })) }],
    record: [{ offset: item.slots[0].offset, length: item.slots.length * 32 }],
  })
  return finish({
    type: 'fat', label: `FAT${bits} volume`, bytes, space, nodes, warnings, regions, detail, extra: { boot, table },
    // Sleuth Kit calls the boot sector $MBR. FAT32 has more reserved sectors behind it: FSInfo, a copy of the boot sector, and room to hide data.
    virtual: [{ path: '/$MBR', extents: [{ offset: 0, length: boot.sector }] }, ...(boot.fatStart > boot.sector ? [{ path: '/$Reserved', extents: [{ offset: boot.sector, length: boot.fatStart - boot.sector }] }] : []), ...fats.map((extent, i) => ({ path: `/$FAT${i + 1}`, extents: [extent] }))],
    info: {
      'File system': `FAT${bits}`, 'Volume label': label?.text ?? boot.label, 'Label written': label?.written ? `${label.written.iso.replace('T', ' ')} local time` : '', 'Serial number': boot.signed ? boot.serial : 'not stored', 'Cluster size': unit, Clusters: clusters, 'Free clusters': free, 'Formatted by (OEM name)': boot.oem,
      'Time zone of stored times': 'not stored: local time of the device that wrote them', 'Access times': 'date only',
    },
  })
}
