/**
 * `firmware.compare`: two application images, or two flash dumps, side by side. It answers which build each one is, which
 * segments or partitions differ, where the changed bytes are, and which readable strings only one of them has.
 *
 * Two builds of the same project differ almost everywhere, because addresses move. That is why segments are compared one by
 * one and why strings are listed: they show a changed server name even when every address around it changed too.
 */
import { FormatError, equal } from '../bytes.js'
import { sha256Hex } from '../hash.js'
import { identify } from '../signatures.js'
import { extractStrings } from '../strings.js'
import { resolve } from '../vfs.js'
import { behind, bytesText, parseFlash, parseImage } from './firmware-esp.js'

const RANGES = 200, STRINGS = 300, GAP = 16, SEARCHED = 50000
const at0 = value => `0x${value.toString(16)}`

/** Runs of differing bytes. Runs with fewer than 16 equal bytes between them count as one. */
function changes(a, b, place) {
  const out = [], length = Math.max(a.length, b.length)
  let run = null, bytes = 0
  for (let i = 0; i < length; i++) {
    if (a[i] === b[i]) continue
    bytes++
    if (run && i - run.end < GAP) { run.end = i + 1; continue }
    run = { start: i, end: i + 1 }
    if (out.length <= RANGES) out.push(run)
  }
  return { bytes, ranges: out.map(({ start, end }) => ({ ...place(start), length: end - start })) }
}

/** Readable text of one file with the first place where it occurs. `areas` are `{ name, offset, size }`. */
function stringsOf(bytes, areas) {
  const { strings, warnings } = extractStrings(bytes, { min: 6, wide: false, limit: SEARCHED }), found = new Map()
  for (const { value, offset } of strings) if (!found.has(value)) found.set(value, { value: value.length > 400 ? `${value.slice(0, 400)}…` : value, where: areas.find(area => offset >= area.offset && offset < area.offset + area.size)?.name ?? '', offset })
  return { found, cut: warnings.length > 0 }
}
function onlyIn(mine, other) {
  const list = [...mine.found].filter(([value]) => !other.found.has(value)).map(([, item]) => item)
  return { list: list.slice(0, STRINGS), more: Math.max(0, list.length - STRINGS) }
}

const compiled = item => (item ? `${item.date} ${item.time}`.trim() : '')
const check = item => (item ? (item.ok ? 'matches' : 'does not match') : 'not present')
const fieldRows = (x, y) => Object.keys(x).map(name => ({ name, a: x[name], b: y[name], same: x[name] === y[name] }))

function imageFacts(b, image) {
  const { app } = image, item = app ?? image.boot, rest = behind(b, image)
  return {
    Project: app?.project ?? '', Version: app?.version ?? '', Compiled: compiled(item), 'ESP-IDF': item?.idf ?? '', 'ELF SHA-256': app?.elfSha256 ?? '', 'Secure version': app?.secureVersion ?? '',
    Chip: image.chipName, 'Flash size': image.flashSize ? bytesText(image.flashSize) : 'unknown', 'Entry point': at0(image.entry), Segments: image.segments.length, 'Image length': image.length,
    Checksum: check(image.checksum), 'Appended SHA-256': check(image.digest), 'Data behind the image': rest ? `${rest.size} bytes from ${at0(rest.start)}` : 'none',
  }
}

/** Segments of two images as pairs: the same load address first, then the next one in the same kind of memory. */
function pairs(a, b) {
  const left = [...b], take = test => { const at = left.findIndex(test); return at < 0 ? null : left.splice(at, 1)[0] }
  const out = a.map(segment => [segment, take(other => other.address === segment.address && other.memory === segment.memory)])
  for (const pair of out) pair[1] ??= take(other => other.memory === pair[0].memory)
  return [...out, ...left.map(segment => [null, segment])]
}

function compareImages(a, b) {
  const x = parseImage(a), y = parseImage(b), ranges = [], cut = (bytes, { offset, size }) => bytes.subarray(offset, offset + size)
  let changedBytes = 0
  const about = (bytes, segment) => segment && { index: segment.index, address: at0(segment.address), offset: segment.offset, size: segment.size, sha256: sha256Hex(cut(bytes, segment)) }
  const segments = pairs(x.segments, y.segments).map(([one, two]) => {
    const row = { memory: (one ?? two).memory, a: about(a, one), b: about(b, two), change: !one ? 'only in B' : !two ? 'only in A' : 'same', changedBytes: 0 }
    if (!one || !two) return row
    if (row.a.sha256 !== row.b.sha256) {
      const { bytes, ranges: found } = changes(cut(a, one), cut(b, two), start => ({ where: `segment ${one.index} (${one.memory})`, a: one.offset + start, b: two.offset + start }))
      row.change = 'content'; row.changedBytes = bytes; changedBytes += bytes; ranges.push(...found)
    } else if (one.address !== two.address) row.change = 'address only'
    return row
  })
  const named = image => image.segments.map(({ index, memory, offset, size }) => ({ name: `segment ${index} (${memory})`, offset, size }))
  return { sides: [[a.subarray(0, x.length), named(x)], [b.subarray(0, y.length), named(y)]], fields: fieldRows(imageFacts(a, x), imageFacts(b, y)), segments, partitions: [], ranges, changedBytes, warnings: [x, y].map(image => image.warnings) }
}

function flashFacts(b, { bootloader, boot, table }) {
  const build = bootloader?.image.boot
  return {
    Chip: bootloader?.image.chipName ?? 'unknown', 'Dump size': bytesText(b.length), Bootloader: !bootloader ? 'not found' : build ? `ESP-IDF ${build.idf}, compiled ${compiled(build)}` : 'no description block', 'Partition table': `${table.rows.length} rows at ${at0(table.at)}`,
    'Partition table MD5': table.md5 ? `${table.md5.stored}, ${check(table.md5)}` : 'not present', 'Selected application': boot.selected?.name ?? 'none', 'OTA sequence': boot.active?.sequence ?? '',
  }
}
/** Partitions pair by name, data outside of them by its place. */
const areasOf = ({ parts, bootloader, loose }) => [
  ...(bootloader ? [{ key: 'bootloader', name: '$Bootloader', type: '', use: 'bootloader', offset: bootloader.at, size: bootloader.image.length, content: '', image: bootloader.image, inside: true }] : []),
  ...parts.map(({ name, kind, use, offset, size, content, image, inside }) => ({ key: `partition ${name}`, name, type: kind, use, offset, size, content, image, inside })),
  ...loose.map(({ start, end, content, image }, n) => ({ key: `loose ${start}`, name: `$Unreferenced-${n + 1}`, type: '', use: '', offset: start, size: end - start, content, image, inside: true })),
]

function compareFlash(a, b) {
  const [x, y] = [parseFlash(a), parseFlash(b)], [left, right] = [areasOf(x), areasOf(y)], ranges = [], cut = (bytes, { offset, size }) => bytes.subarray(offset, offset + size)
  let changedBytes = 0
  const about = area => area && { name: area.name, type: area.type, use: area.use, offset: area.offset, size: area.size, content: area.content, compiled: compiled(area.image?.app ?? area.image?.boot), elfSha256: area.image?.app?.elfSha256 ?? '' }
  const partitions = [...new Set([...left, ...right].map(area => area.key))].map(key => {
    const one = left.find(area => area.key === key), two = right.find(area => area.key === key), row = { name: (one ?? two).name, a: about(one) ?? null, b: about(two) ?? null, moved: false, change: !one ? 'only in B' : !two ? 'only in A' : 'same', changedBytes: 0 }
    if (!one || !two) return row
    row.moved = one.offset !== two.offset || one.size !== two.size || one.type !== two.type || one.use !== two.use
    if (!one.inside || !two.inside) row.change = 'not compared: outside of a dump'
    else if (!equal(cut(a, one), cut(b, two))) {
      const { bytes, ranges: found } = changes(cut(a, one), cut(b, two), start => ({ where: row.name, a: one.offset + start, b: two.offset + start }))
      row.change = 'content'; row.changedBytes = bytes; changedBytes += bytes; ranges.push(...found)
    } else if (row.moved) row.change = 'place, size or type only'
    return row
  })
  return { sides: [[a, left], [b, right]], fields: fieldRows(flashFacts(a, x), flashFacts(b, y)), segments: [], partitions, ranges, changedBytes, warnings: [x.warnings, y.warnings] }
}

/**
 * `{ a, b }`: two references of the same kind. For application images only the image itself counts, not the erased rest of its
 * partition, so an image in a flash dump can be compared with a released file. Offsets count from the start of each input.
 */
export function compareFirmware(state, { a, b }) {
  const [x, y] = [a, b].map(ref => { const target = resolve(state.vfs, ref), bytes = target.bytes(); return { ref: target.ref, bytes, type: target.type ?? identify(bytes, target.name).type } })
  if (x.type !== y.type || !['esp-app', 'esp-flash'].includes(x.type)) throw new FormatError(`Two ESP32 application images or two ESP32 flash dumps can be compared; these are ${x.type} and ${y.type}`)
  const { sides, ranges, warnings, ...result } = (x.type === 'esp-app' ? compareImages : compareFlash)(x.bytes, y.bytes), [one, two] = sides.map(([bytes, areas]) => stringsOf(bytes, areas))
  const about = (item, [bytes]) => ({ ref: item.ref, size: bytes.length, sha256: sha256Hex(bytes) })
  return {
    kind: x.type, a: about(x, sides[0]), b: about(y, sides[1]), identical: equal(sides[0][0], sides[1][0]), ...result, ranges: ranges.slice(0, RANGES), moreRanges: ranges.length > RANGES, onlyA: onlyIn(one, two), onlyB: onlyIn(two, one),
    warnings: [...warnings.flatMap((list, n) => list.map(text => `${'AB'[n]}: ${text}`)), ...(one.cut || two.cut ? [`Only the first ${SEARCHED} strings of a file were compared, so a listed string may occur in both`] : [])],
  }
}
