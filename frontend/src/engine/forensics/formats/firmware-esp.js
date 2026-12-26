/**
 * ESP32 family: application and bootloader images, and whole flash dumps. The table and the OTA data are read in firmware-table.js.
 *
 * Field layouts follow ESP-IDF 5.3 (esp_app_format.h, esp_app_desc.h, esp_flash_partitions.h) and esptool. Not decoded:
 * flash encryption (contents then look like noise), secure boot signatures (listed as data behind the image) and ESP8266
 * images, which share the first byte but have another header.
 */
import { FormatError, cstring, hex, isAscii, isZero, need, slice, u16, u32 } from '../bytes.js'
import { sha256Hex } from '../hash.js'
import { formatRef, parseRef } from '../refs.js'
import { fromIso, monthIndex } from '../time.js'
import { openContainer } from '../vfs.js'
import { hasNvsPage, isNvs, parseNvs } from './firmware-nvs.js'
import { SECTOR, at0, isErased, parseOtadata, parseTable } from './firmware-table.js'

const APP_MAGIC = 0xabcd5432
export const bytesText = size => (size >= 1048576 && size % 1048576 === 0 ? `${size / 1048576} MB` : size >= 1024 && size % 1024 === 0 ? `${size / 1024} KB` : `${size} bytes`)

const CHIPS = { 0: 'ESP32', 2: 'ESP32-S2', 5: 'ESP32-C3', 9: 'ESP32-S3', 12: 'ESP32-C2', 13: 'ESP32-C6', 16: 'ESP32-H2', 18: 'ESP32-P4', 20: 'ESP32-C61', 23: 'ESP32-C5' }
/** Address ranges from esptool. On the RISC-V chips below code and constants share one flash window and one RAM. */
const RISCV = [[0x42000000, 0x44000000, 'flash'], [0x40800000, 0x40880000, 'RAM'], [0x50000000, 0x50004000, 'RTC RAM']]
const MEMORY = {
  0: [[0x3f400000, 0x3f800000, 'DROM'], [0x3f800000, 0x3fc00000, 'external RAM'], [0x3ff80000, 0x3ff82000, 'RTC RAM'], [0x3ffae000, 0x40000000, 'DRAM'], [0x40070000, 0x40080000, 'cache RAM'], [0x40080000, 0x400bfffc, 'IRAM'], [0x400c0000, 0x400c2000, 'RTC RAM'], [0x400d0000, 0x40400000, 'IROM'], [0x50000000, 0x50002000, 'RTC RAM']],
  2: [[0x3f000000, 0x3f500000, 'DROM'], [0x3f500000, 0x3ff80000, 'external RAM'], [0x3ff9e000, 0x3ffa0000, 'RTC RAM'], [0x3ffb0000, 0x40000000, 'DRAM'], [0x40020000, 0x40070000, 'IRAM'], [0x40070000, 0x40072000, 'RTC RAM'], [0x40080000, 0x40800000, 'IROM'], [0x50000000, 0x50002000, 'RTC RAM']],
  5: [[0x3c000000, 0x3c800000, 'DROM'], [0x3fc80000, 0x3fd00000, 'DRAM'], [0x4037c000, 0x403e0000, 'IRAM'], [0x42000000, 0x42800000, 'IROM'], [0x50000000, 0x50002000, 'RTC RAM']],
  9: [[0x3c000000, 0x3d000000, 'DROM'], [0x3d000000, 0x3e000000, 'external RAM'], [0x3fc88000, 0x3fd00000, 'DRAM'], [0x40370000, 0x403e0000, 'IRAM'], [0x42000000, 0x44000000, 'IROM'], [0x50000000, 0x50002000, 'RTC RAM'], [0x600fe000, 0x60100000, 'RTC RAM']],
  12: [[0x3c000000, 0x3c400000, 'DROM'], [0x3fca0000, 0x3fd00000, 'DRAM'], [0x4037c000, 0x403c0000, 'IRAM'], [0x42000000, 0x42400000, 'IROM']],
  13: RISCV, 20: RISCV, 23: RISCV,
}
const USE = { DROM: 'constants, mapped from flash', IROM: 'code, mapped from flash', DRAM: 'data, copied to RAM', IRAM: 'code, copied to RAM', 'cache RAM': 'code, copied to RAM', RAM: 'code or data, copied to RAM', flash: 'code or constants, mapped from flash', padding: 'fills a gap, not loaded' }
const MODES = ['QIO', 'QOUT', 'DIO', 'DOUT', 'fast read', 'slow read']
const SPEEDS = { 12: { 15: '60 MHz', 0: '30 MHz', 1: '20 MHz', 2: '15 MHz' }, 13: { 0: '80 or 40 MHz', 2: '20 MHz' }, 16: { 15: '48 MHz', 0: '24 MHz', 1: '16 MHz', 2: '12 MHz' } }
const SPEED = { 15: '80 MHz', 0: '40 MHz', 1: '26 MHz', 2: '20 MHz' }

const memoryOf = (chip, address) => (address < 0x10000 ? 'padding' : MEMORY[chip]?.find(([from, to]) => address >= from && address < to)?.[2] ?? 'unknown')
export const revision = value => (value === 0xffff ? 'no limit' : `v${Math.floor(value / 100)}.${value % 100}`)

/** The compiler's date and time strings. They are local time on the build computer; the zone is not stored. */
export function compileStamp(date, time) {
  const match = /^([A-Z][a-z]{2}) ([ \d]\d) (\d{4})$/.exec(date), month = match ? monthIndex(match[1]) + 1 : 0
  if (!month || !/^\d{2}:\d{2}:\d{2}$/.test(time)) return null
  const stamp = fromIso(`${match[3]}-${String(month).padStart(2, '0')}-${match[2].trim().padStart(2, '0')} ${time}`)
  return stamp && { ...stamp, raw: `${date} ${time}`, source: 'compile date and time, zone not stored' }
}

/** The 256-byte application description (esp_app_desc_t), or null. It is always the start of the first segment. */
function appDescription(b, at) {
  if (at + 256 > b.length || u32(b, at) !== APP_MAGIC) return null
  const date = cstring(b, at + 96, 16), time = cstring(b, at + 80, 16)
  return {
    project: cstring(b, at + 48, 32), version: cstring(b, at + 16, 32), idf: cstring(b, at + 112, 32), date, time, compiled: compileStamp(date, time),
    secureVersion: u32(b, at + 4), elfSha256: hex(b.subarray(at + 144, at + 176)),
  }
}
/** The 80-byte bootloader description of ESP-IDF 5.x (esp_bootloader_desc_t), or null for older bootloaders. */
function bootDescription(b, at) {
  if (at + 80 > b.length || b[at] !== 0x50 || !isZero(b.subarray(at + 1, at + 4)) || !/^v?\d+\.\d+/.test(cstring(b, at + 8, 32))) return null
  const when = cstring(b, at + 40, 24)
  return { idf: cstring(b, at + 8, 32), version: u32(b, at + 4), date: when.slice(0, 11), time: when.slice(12), compiled: compileStamp(when.slice(0, 11), when.slice(12)) }
}

/** Header, segments, checks and description of the image that starts at `at`. `length` is the image without anything behind it. */
export function parseImage(b, at = 0) {
  need(b, at, 24, 'ESP image header')
  if (b[at] !== 0xe9) throw new FormatError(`No ESP image at offset ${at0(at)}: the first byte is 0x${hex(b.subarray(at, at + 1))}, not 0xe9`)
  const count = b[at + 1], chip = u16(b, at + 12), warnings = [], segments = []
  if (!count || count > 16) throw new FormatError(`An ESP image has 1 to 16 segments, this header says ${count}`)
  const image = {
    count, chip, chipName: CHIPS[chip] ?? `unknown chip ${chip}`, entry: u32(b, at + 4), mode: MODES[b[at + 2]] ?? `mode ${b[at + 2]}`,
    speed: (SPEEDS[chip] ?? SPEED)[b[at + 3] & 15] ?? `code ${b[at + 3] & 15}`, flashSize: (b[at + 3] >> 4) < 8 ? 1048576 * 2 ** (b[at + 3] >> 4) : null,
    minRevision: u16(b, at + 15), maxRevision: u16(b, at + 17), hashAppended: b[at + 23] === 1, segments, warnings, complete: false, length: 0,
  }
  let position = at + 24, checksum = 0xef
  for (let index = 0; index < count; index++) {
    if (position + 8 > b.length) { warnings.push(`The header names ${count} segments; the data ends after ${index}`); break }
    const address = u32(b, position), size = u32(b, position + 4), offset = position + 8 - at
    if (size % 4 || size >= 0x1000000) { warnings.push(`Segment ${index} has the impossible length ${size}, so the rest was not read`); break }
    const data = b.subarray(position + 8, position + 8 + size), memory = memoryOf(chip, address)
    segments.push({ index, address, size: data.length, offset, memory, use: USE[memory] ?? '' })
    if (data.length < size) { warnings.push(`Segment ${index} needs ${size} bytes; the data ends after ${data.length}`); break }
    for (let i = 0; i < size; i++) checksum ^= data[i]
    position += 8 + size
    image.complete = index === count - 1
  }
  if (!segments.length) throw new FormatError('The ESP image has no readable segment')
  image.length = Math.min(position, b.length) - at
  if (image.complete) {
    const end = position - at + 15 - ((position - at) % 16)
    if (at + end >= b.length) { image.complete = false; warnings.push('The data ends before the checksum byte') }
    else {
      image.checksum = { stored: b[at + end], computed: checksum, ok: b[at + end] === checksum }
      image.length = end + 1
      if (!image.checksum.ok) warnings.push(`The segment checksum is 0x${hex(Uint8Array.of(checksum))}, the image stores 0x${hex(Uint8Array.of(b[at + end]))}: the segments were changed or damaged`)
      if (image.hashAppended && at + end + 33 > b.length) warnings.push('The data ends before the appended SHA-256')
      else if (image.hashAppended) {
        const stored = hex(b.subarray(at + end + 1, at + end + 33)), computed = sha256Hex(b.subarray(at, at + end + 1))
        image.digest = { stored, computed, ok: stored === computed }
        image.length = end + 33
        if (!image.digest.ok) warnings.push('The appended SHA-256 does not match the image: the bootloader would refuse it')
      }
    }
  }
  image.app = appDescription(b, at + 32)
  image.boot = image.app ? null : bootDescription(b, at + 32)
  image.valid = image.complete && image.checksum.ok && (!image.hashAppended || Boolean(image.digest?.ok))
  return image
}
export const tryImage = (b, at = 0) => { try { return b[at] === 0xe9 ? parseImage(b, at) : null } catch { return null } }

const OFFSETS = 'File offsets name the first data byte of a segment. esptool prints the offset of the 8-byte segment header before it.'
const imageKind = image => (image.app ? 'ESP32 application image' : image.boot ? 'ESP32 bootloader image' : 'ESP32 image without a description block')
const compiledText = item => (item.compiled ? `${item.date} ${item.time} (local time of the build computer, zone not stored)` : `${item.date} ${item.time}`.trim() || 'not stored')
const checkText = check => (!check ? 'not present' : check.ok ? 'matches' : 'does not match')
function imageInfo(image) {
  const item = image.app ?? image.boot
  return {
    ...(image.app ? { Project: image.app.project, Version: image.app.version } : {}),
    ...(item ? { Compiled: compiledText(item), 'ESP-IDF': item.idf } : {}), ...(image.app ? { 'ELF SHA-256': image.app.elfSha256 } : {}),
    Chip: image.chipName, 'Chip revisions': `${revision(image.minRevision)} to ${revision(image.maxRevision)}`, 'Flash settings': `${image.flashSize ? bytesText(image.flashSize) : 'unknown size'}, ${image.mode}, ${image.speed}`,
    'Entry point': at0(image.entry), Segments: image.segments.length, 'Image length': image.length, Checksum: checkText(image.checksum), 'Appended SHA-256': checkText(image.digest),
  }
}

/** First and last position of data behind an image, without the erased bytes around it, or null. */
export function behind(b, image) {
  let start = image.length, end = b.length
  while (end > start && b[end - 1] === 0xff) end--
  while (start < end && b[start] === 0xff) start++
  return start < end ? { start, end, size: end - start } : null
}

/** Opener for one image. A partition is longer than its image, so anything behind it is offered as its own entry. */
export function openEspApp(b) {
  const image = parseImage(b), item = image.app ?? image.boot, read = (offset, size) => () => slice(b, offset, size, 'image data').slice()
  const entries = [{ path: '/$Image', dir: false, size: image.length, times: item?.compiled ? { created: item.compiled } : {}, content: 'the image as it was built, without what follows it', read: read(0, image.length) }]
  for (const { index, address, size, offset, memory, use } of image.segments) entries.push({ path: `/segment-${index}-${memory.toLowerCase().replace(/\W+/g, '-')}`, dir: false, size, times: {}, address: at0(address), offset, fileOffset: at0(offset), memory, use, read: read(offset, size) })
  const rest = behind(b, image)
  if (rest) entries.push({ path: '/$After-image', dir: false, size: rest.size, times: {}, offset: rest.start, fileOffset: at0(rest.start), content: 'not part of this image: a signature, or the rest of an older and longer image', read: read(rest.start, rest.size) })
  return { label: imageKind(image), info: { ...imageInfo(image), 'Segment offsets': OFFSETS, ...(rest ? { 'Data behind the image': `${rest.size} bytes from offset ${at0(rest.start)}` } : {}) }, entries, warnings: image.warnings, extra: { image } }
}

/** The same image as rows, so that single facts (a version, a checksum) can be bookmarked and cited. */
export function espAppReader(b) {
  const image = parseImage(b), item = image.app ?? image.boot, rows = []
  const add = (id, name, value, detail = '', stamp = null) => rows.push({ id, stamp, kind: `image ${id.split('/')[0]}`, text: `${name}: ${value}${detail ? ` (${detail})` : ''}`, cells: { item: name, value, detail } })
  if (image.app) { add('field/project', 'Project', image.app.project); add('field/version', 'Version', image.app.version); add('field/secure-version', 'Secure version', image.app.secureVersion, 'counter for anti-rollback') }
  if (item) { add('field/compiled', 'Compiled', `${item.date} ${item.time}`.trim() || 'not stored', 'local time of the build computer, zone not stored', item.compiled); add('field/idf', 'ESP-IDF', item.idf) }
  if (image.app) add('field/elf-sha256', 'ELF SHA-256', image.app.elfSha256, 'identifies the build; crash reports and boot logs name the same value')
  add('field/chip', 'Chip', image.chipName, `revisions ${revision(image.minRevision)} to ${revision(image.maxRevision)}`)
  add('field/flash', 'Flash settings', `${image.flashSize ? bytesText(image.flashSize) : 'unknown size'}, ${image.mode}, ${image.speed}`, 'from the image header')
  add('field/entry', 'Entry point', at0(image.entry))
  for (const { index, address, size, offset, memory, use } of image.segments) add(`segment/${index}`, `Segment ${index}`, `${memory} ${at0(address)}`, `${size} bytes at file offset ${at0(offset)}; ${use}; SHA-256 ${sha256Hex(b.subarray(offset, offset + size))}`)
  add('check/checksum', 'Segment checksum', checkText(image.checksum), image.checksum ? `stored 0x${hex(Uint8Array.of(image.checksum.stored))}, computed 0x${hex(Uint8Array.of(image.checksum.computed))}` : '')
  add('check/sha256', 'Appended SHA-256', checkText(image.digest), image.digest ? `stored ${image.digest.stored}, computed ${image.digest.computed}` : '')
  return { title: imageKind(image), info: { 'Image length': image.length, 'Segment offsets': OFFSETS }, columns: ['item', 'value', 'detail'], rows, warnings: image.warnings }
}

/**
 * The application the bootloader selects at its next start, by the rules of bootloader_utility.c. The dump does not show
 * what was running when it was made, and a bootloader built with rollback support can change an entry before it uses it.
 */
export function bootSelection(rows, otaBytes) {
  const app = subtype => rows.find(row => row.type === 0 && row.subtype === subtype) ?? null, slot = n => app(0x10 + n)
  const slots = rows.filter(row => row.type === 0 && row.subtype >= 0x10 && row.subtype < 0x20), factory = app(0), fallback = factory ?? slot(0)
  // The order in which the bootloader tries images: from the chosen slot down to the factory application, then the higher slots.
  const rest = start => [...Array.from({ length: start + 1 }, (_, n) => slot(start - n)), factory, ...slots.filter(row => row.subtype - 16 > start), app(0x20)].filter(Boolean)
  if (!otaBytes) return { selected: fallback, order: rest(-1), reason: factory ? 'there is no OTA data partition, so the factory application starts' : 'there is no OTA data partition and no factory application' }
  let data
  try { data = parseOtadata(otaBytes) } catch (error) { return { selected: null, order: rest(-1), reason: error.message } }
  if (!slots.length || data.entries.every(entry => !entry.usable)) {
    const why = !slots.length ? 'the table has no OTA slot' : data.entries.every(entry => entry.erased) ? 'both OTA data entries are erased' : 'no OTA data entry is usable'
    return { ...data, selected: fallback, order: factory ? rest(-1) : rest(0), reason: `${why}, so ${factory ? 'the factory application' : 'ota_0'} starts` }
  }
  if (!data.active) return { ...data, selected: fallback, order: rest(-1), reason: `the OTA data entries fail their CRC, so ${factory ? 'the factory application starts' : 'the bootloader tries every slot in turn'}` }
  const { sequence, index, state } = data.active, n = (sequence - 1) % slots.length
  return {
    ...data, selected: slot(n), order: rest(n), pending: state === 0 || state === 1,
    reason: `OTA data entry ${index} has the highest valid sequence number, ${sequence}: (${sequence} - 1) mod ${slots.length} = ${n}`,
  }
}

const LITTLEFS = b => isAscii(b, 8, 'littlefs') || isAscii(b, SECTOR + 8, 'littlefs')
const readsAsNvs = b => { try { return parseNvs(b).order.length > 0 } catch { return false } }
/** What an area holds, judged by its content; the partition type is only a promise. */
function contentOf(area, row = null) {
  if (row?.type === 1 && row.subtype === 0) return { open: 'esp-otadata', content: isErased(area) ? 'OTA data, erased' : 'OTA data' }
  if (isErased(area)) return { content: 'erased' }
  if (row?.encrypted) return { content: 'flagged as encrypted, so it is not decoded' }
  const image = tryImage(area)
  if (image) return { open: 'esp-app', image, content: image.app ? `${image.app.project} ${image.app.version}` : imageKind(image) }
  if (isNvs(area)) return { open: 'esp-nvs', content: 'NVS key-value storage' }
  if (LITTLEFS(area)) return { open: 'littlefs', content: 'LittleFS volume' }
  // A damaged page header must not hide the other pages, nor the entries of the page itself. The reader names the damage.
  const promised = row?.type === 1 && row.subtype === 2
  if (row ? promised && readsAsNvs(area) : hasNvsPage(area)) return { open: 'esp-nvs', content: 'NVS pages, not all of them with a valid header' }
  if (promised) return { content: 'no NVS page was found: encrypted or damaged' }
  if (row?.type === 0) return { content: 'no application image was found' }
  if (row?.type === 1 && row.subtype === 0x82) return { content: 'probably SPIFFS, which this workbench does not open' }
  if (row?.type === 1 && row.subtype === 0x81) return { content: 'FAT volume, usually with wear levelling, which this workbench does not undo' }
  if (row?.type === 1 && row.subtype === 4) return { content: 'NVS encryption keys' }
  if (row?.type === 1 && row.subtype === 3) return { content: 'core dump, not decoded' }
  return { content: 'not recognised' }
}

/** Sector runs with data that no known area covers. An image keeps its erased sectors, so that it stays in one piece. */
function unreferenced(b, areas) {
  const out = [], sorted = [...areas].sort((x, y) => x[0] - y[0])
  let from = 0
  for (const [start, end] of [...sorted, [b.length, b.length]]) {
    for (let at = from; at < Math.min(start, b.length);) {
      const limit = Math.min(start, b.length), sectorEnd = Math.min(limit, at - (at % SECTOR) + SECTOR)
      if (isErased(b.subarray(at, sectorEnd))) { at = sectorEnd; continue }
      let stop = sectorEnd
      const image = tryImage(b.subarray(at, limit))
      if (image) stop = Math.max(stop, Math.min(limit, at + image.length + (-image.length & (SECTOR - 1))))
      while (stop < limit && !isErased(b.subarray(stop, Math.min(limit, stop + SECTOR)))) stop = Math.min(limit, stop + SECTOR)
      out.push([at, stop]); at = stop
    }
    from = Math.max(from, end)
  }
  return out
}

/** Everything about a flash dump that the opener, the reader and the comparison need. */
export function parseFlash(b) {
  const table = parseTable(b), warnings = [...table.warnings], areas = [[table.at, table.at + SECTOR]], names = new Set()
  const parts = table.rows.map(row => {
    const clean = row.label.replace(/[^\x21-\x7e]|[/:#]/g, '_') || `partition-${row.index}`
    let name = clean
    for (let n = 2; names.has(name); n++) name = `${clean}-${n}`
    names.add(name)
    const inside = row.offset <= b.length && row.offset + row.size <= b.length
    if (!inside) warnings.push(`Partition ${name} ends at ${at0(row.offset + row.size)}, but the dump has only ${at0(b.length)} bytes`)
    areas.push([row.offset, row.offset + row.size])
    return { ...row, name, inside, ...(inside ? contentOf(b.subarray(row.offset, row.offset + row.size), row) : { content: 'outside this dump' }) }
  })
  const starts = [0x1000, 0, 0x2000].filter(at => at < table.at && tryImage(b.subarray(at, table.at)))
  const bootloader = starts.length ? { at: starts[0], image: parseImage(b.subarray(starts[0], table.at)) } : null
  if (bootloader) areas.push([bootloader.at, bootloader.at + bootloader.image.length])
  else warnings.push('No bootloader image was found at 0x0, 0x1000 or 0x2000')
  const ota = parts.find(part => part.type === 1 && part.subtype === 0 && part.inside)
  const boot = bootSelection(parts, ota ? b.subarray(ota.offset, ota.offset + ota.size) : null)
  const loose = unreferenced(b, areas).map(([start, end]) => ({ start, end, ...contentOf(b.subarray(start, end)) }))
  const starting = boot.order.find(part => part.image?.valid) ?? null
  return { table, parts, bootloader, boot, starting, loose, warnings }
}
const bootText = ({ boot, starting }) => `${boot.selected ? boot.selected.name : 'none'}: ${boot.reason}${boot.selected && starting !== boot.selected ? `. The image in ${boot.selected.name} is not valid, so the bootloader goes on to ${starting ? starting.name : 'no other image'}` : ''}${boot.pending ? '. The entry is not confirmed yet: a bootloader with rollback support would mark it aborted at the next start and take the other slot' : ''}`

export function openEspFlash(b) {
  const flash = parseFlash(b), { table, parts, bootloader, boot, loose, warnings } = flash
  const area = (path, offset, size, fields) => ({ path, dir: false, size, times: {}, offset, address: at0(offset), read: () => slice(b, offset, size, 'flash area').slice(), ...fields })
  const entries = parts.map(part => area(`/${part.name}`, part.offset, part.size, { type: part.kind, subtype: part.use, content: part.content, ...(part === boot.selected ? { boot: 'selected for the next start' } : {}), ...(part.encrypted ? { flags: 'encrypted' } : part.readonly ? { flags: 'read-only' } : {}), ...(part.open ? { open: part.open } : {}) }))
  if (bootloader) entries.push(area('/$Bootloader', bootloader.at, bootloader.image.length, { content: bootloader.image.boot ? `second-stage bootloader, ESP-IDF ${bootloader.image.boot.idf}` : 'second-stage bootloader', open: 'esp-app' }))
  entries.push(area('/$Partition-table', table.at, Math.min(SECTOR, b.length - table.at), { content: `${table.rows.length} rows` }))
  loose.forEach(({ start, end, content, open }, n) => entries.push(area(`/$Unreferenced-${n + 1}`, start, end - start, { content: `outside every partition: ${content}`, ...(open ? { open } : {}) })))
  const head = bootloader?.image, build = head?.boot
  return {
    label: 'ESP32 flash dump', entries, warnings, extra: { flash },
    info: {
      Chip: head ? `${head.chipName} (bootloader header)` : 'unknown', 'Flash size': head?.flashSize ? `${bytesText(head.flashSize)} in the bootloader header, ${bytesText(b.length)} in this dump` : `${bytesText(b.length)} in this dump`,
      ...(head ? { 'Flash settings': `${head.mode}, ${head.speed}`, Bootloader: build ? `ESP-IDF ${build.idf}, compiled ${compiledText(build)}` : 'no description block (before ESP-IDF 5)' } : {}),
      'Partition table': `${table.rows.length} rows at ${at0(table.at)}, MD5 ${checkText(table.md5)}`, 'Selected application': bootText(flash),
      'Data outside partitions': loose.length ? loose.map(({ start, end, content }) => `${at0(start)} to ${at0(end)}: ${content}`).join('; ') : 'none', Times: 'Flash stores no write times. The compile times of the images are local times of the build computer.',
    },
  }
}

/** The partition table as rows: `partition/<n>`, `area/<n>` for loose data, `check/md5` and `boot/selection`. */
export function espFlashReader(b) {
  const flash = parseFlash(b), { table, parts, bootloader, loose, warnings } = flash
  // The only times in a flash dump are the compile times of its images, so those rows carry them to the timeline.
  const row = (id, name, cells, text, image = null) => {
    const item = image?.app ?? image?.boot, stamp = item?.compiled ?? null
    return { id, stamp, kind: stamp ? 'firmware compiled' : `flash ${id.split('/')[0]}`, text: stamp ? `${text}, compiled ${item.date} ${item.time} (build computer time)` : text, cells: { name, type: '', use: '', offset: '', size: '', content: '', ...cells } }
  }
  const rows = parts.map(part => row(`partition/${part.index}`, part.name, { type: part.kind, use: part.use, offset: at0(part.offset), size: part.size, content: part.content }, `Partition ${part.name} (${part.kind}, ${part.use}) at ${at0(part.offset)}, ${bytesText(part.size)}: ${part.content}`, part.image))
  if (bootloader) rows.push(row('area/bootloader', 'bootloader', { offset: at0(bootloader.at), size: bootloader.image.length, content: imageKind(bootloader.image) }, `Bootloader image at ${at0(bootloader.at)}`, bootloader.image))
  loose.forEach(({ start, end, content, image }, n) => rows.push(row(`area/${n + 1}`, `$Unreferenced-${n + 1}`, { offset: at0(start), size: end - start, content }, `Data outside every partition at ${at0(start)}, ${bytesText(end - start)}: ${content}`, image)))
  rows.push(row('check/md5', 'table MD5', { content: checkText(table.md5) }, `The MD5 of the partition table ${table.md5 ? checkText(table.md5) : 'is not present'}`), row('boot/selection', 'selected application', { content: bootText(flash) }, `Selected application ${bootText(flash)}`))
  return { title: 'ESP32 flash layout', info: { 'Dump size': bytesText(b.length) }, columns: ['name', 'type', 'use', 'offset', 'size', 'content'], rows, warnings }
}

/** The number of OTA partitions in the dump that this area comes from, or null for a file on its own. */
function slotCount({ vfs, ref } = {}) {
  const parsed = vfs ? parseRef(ref) : null
  if (!parsed?.steps.length) return null
  const parts = openContainer(vfs, formatRef({ evidence: parsed.evidence, steps: parsed.steps.slice(0, -1) }))?.extra.flash?.parts ?? []
  return parts.filter(part => part.type === 0 && part.subtype >= 0x10 && part.subtype < 0x20).length || null
}

export function otadataReader(b, context) {
  const { entries, active } = parseOtadata(b), slots = slotCount(context)
  const rows = entries.map(entry => {
    const verdict = entry.erased ? 'erased' : !entry.usable ? 'not usable' : !entry.crcOk ? 'CRC does not match' : entry === active ? 'active' : 'older'
    return {
      id: `entry/${entry.index}`, stamp: null, kind: 'ota entry', text: `OTA data entry ${entry.index}: ${entry.erased ? 'erased' : `sequence ${entry.sequence}, state ${entry.stateName}, ${verdict}`}`,
      cells: { entry: entry.index, sequence: entry.erased ? '' : entry.sequence, state: entry.erased ? '' : entry.stateName, crc: entry.erased ? '' : entry.crcOk ? 'matches' : 'does not match', verdict, slot: entry.erased || !entry.usable ? '' : `ota_${(entry.sequence - 1) % (slots ?? 2)}` },
    }
  })
  return {
    title: 'ESP32 OTA data', columns: ['entry', 'sequence', 'state', 'crc', 'verdict', 'slot'], rows,
    warnings: slots ? [] : ['This file has no partition table, so the slot column assumes two OTA partitions'],
    info: { 'Slot rule': `(sequence - 1) mod number of OTA partitions${slots ? `, which is ${slots} in this dump` : ''}`, States: 'Only a bootloader with rollback support uses the state; others leave it undefined.' },
  }
}
