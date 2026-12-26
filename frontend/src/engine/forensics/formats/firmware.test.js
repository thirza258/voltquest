// scripts/forensics_cases/crosscheck/firmware.py made these samples and stored how esptool, gen_esp32part.py, nvs_tool.py, the
// littlefs library, U-Boot's own code, mkenvimage and bsdcpio read them. `own-*` samples come from lib/firmware.py; the others
// were written by the tool in their name.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { FormatError, concat, encode, text, unhex } from '../bytes.js'
import { crc32 } from '../checksum.js'
import { createState, dispatch } from '../dispatch.js'
import { EvidenceStore } from '../evidence.js'
import { md5Hex, sha256Hex } from '../hash.js'
import { createVfs, openBytes } from '../vfs.js'
import firmware from './firmware.js'
import { isConsoleLog } from './firmware-console.js'
import { bootSelection, compileStamp, parseFlash, parseImage } from './firmware-esp.js'
import { isNvs, parseNvs } from './firmware-nvs.js'
import { isEspFlash, isOtadata } from './firmware-table.js'
import { isUbootEnv } from './firmware-uboot.js'
import { damageReport } from './robustness.js'

const dir = new URL('../../../../../scripts/forensics_cases/golden/firmware/', import.meta.url), golden = JSON.parse(readFileSync(new URL('golden.json', dir), 'utf8')), files = new Map()
/** The bytes of a sample, unpacked once. Tests that change bytes work on a copy. */
function sample(name) {
  if (!files.has(name)) { const bytes = new Uint8Array(gunzipSync(readFileSync(new URL(golden.samples[name].file, dir)))); expect(sha256Hex(bytes)).toBe(golden.samples[name].sha256); files.set(name, bytes) }
  return files.get(name)
}
const readings = name => golden.samples[name].readings
/** An open case with a working copy of every item: a sample name, or `[name, bytes]`. */
function lab(...items) {
  const store = new EvidenceStore('test')
  items.forEach((item, i) => { const [name, bytes] = Array.isArray(item) ? item : [item, sample(item)], id = `EV-00${i + 1}`; store.load({ id, name }, bytes); store.makeCopy(id) })
  const state = { ...createState(), store, vfs: createVfs(store) }
  return { state, run: (op, args) => structuredClone(dispatch(state, op, args)) }
}
const patched = (bytes, ...changes) => { const out = bytes.slice(); for (const [offset, values] of changes) out.set(values, offset); return out }
const opened = (bytes, name = 'x', type = null) => openBytes(bytes, name, type).opened
const le32 = value => Uint8Array.of(value & 255, (value >>> 8) & 255, (value >>> 16) & 255, value >>> 24), be32 = value => le32(value).reverse()
const cells = view => view.rows.map(row => row.cells), byId = view => new Map(view.rows.map(row => [row.id, row]))
const espCrc = bytes => le32(crc32(bytes, 0xffffffff))

/** esptool's report of an image, field by field. It prints the offset of a segment header, which is 8 bytes before the data. */
function expectImage(bytes, reading) {
  const image = parseImage(bytes), item = image.app ?? image.boot
  expect(image.segments.map(({ address, size, offset }) => ({ address, size, header: offset - 8 }))).toEqual(reading.segments.map(({ address, size, header }) => ({ address, size, header })))
  const names = { 'cache RAM': 'CACHE_APP', 'RTC RAM': 'RTC_', padding: 'PADDING' }
  for (const [index, { memory }] of image.segments.entries()) expect(reading.segments[index].memory.some(name => name.startsWith(names[memory] ?? memory))).toBe(true)
  expect({ chip: image.chipName, size: `${image.length} bytes`, entry: `0x${image.entry.toString(16).padStart(8, '0')}`, flash: `${image.flashSize / 1048576}MB`, mode: image.mode }).toEqual({ chip: reading.chip, size: reading.size, entry: reading.entry, flash: reading.flash, mode: reading.mode })
  expect(reading.speed).toBe(image.speed.replace(' MHz', 'm'))
  expect([image.checksum.ok, image.digest.ok]).toEqual([true, true])
  expect([`0x${image.checksum.stored.toString(16).padStart(2, '0')} (valid)`, `${image.digest.stored} (valid)`]).toEqual([reading.checksum, reading.sha256])
  expect([`${item.date} ${item.time}`, item.idf]).toEqual([reading.compiled, reading.idf])
  if (image.app) expect([image.app.project, image.app.version, image.app.elfSha256, String(image.app.secureVersion)]).toEqual([reading.project, reading.version, reading.elf, reading.secure])
}
/** nvs_tool's entries `[page, slot, state, namespace number, key, type, value]`. It knows written and erased, not superseded. */
function expectNvs(bytes, entries) {
  const { items } = parseNvs(bytes), seen = new Map(items.map(item => [`${item.page}-${item.index}`, item]))
  expect(items.length).toBe(entries.length)
  for (const [page, slot, state, space, key, type, value] of entries) {
    const item = seen.get(`${page}-${slot}`)
    expect([item.live ? 'written' : 'erased', item.ns, item.key, item.ns === 0 ? 'namespace' : item.type]).toEqual([state, space, key, type])
    expect(type === 'string' ? text(item.data).replace(/\0$/, '') : type === 'blob data' ? sha256Hex(item.data) : type === 'blob' ? item.size : item.value).toEqual(value)
    if (state === 'erased') expect(['superseded', 'erased']).toContain(item.state)
  }
}
/** The library's listing: files as `[size, SHA-256, attribute "t"]`, and directories. */
function expectVolume(bytes, { files: listed, folders }) {
  const { entries } = opened(bytes, 'x', 'littlefs'), current = entries.filter(entry => !entry.deleted && !entry.virtual)
  expect(Object.fromEntries(current.filter(entry => !entry.dir).map(entry => [entry.path, [entry.size, sha256Hex(entry.read()), entry.times.modified ? entry.times.modified.ms / 1000 : null]]).sort(([a], [b]) => (a < b ? -1 : 1)))).toEqual(listed)
  expect(current.filter(entry => entry.dir).map(entry => entry.path).sort()).toEqual(folders)
  return entries
}

describe('ESP32 flash dump', () => {
  const flash = sample('own-flash.bin'), read = readings('own-flash.bin'), { run } = lab('own-flash.bin'), listed = run('fs.list', { ref: 'EV-001' }), part = path => flash.subarray(...(({ offset, size }) => [offset, offset + size])(listed.entries.find(entry => entry.path === path)))

  it('reads the partition table like gen_esp32part.py', () => {
    const { table, parts } = parseFlash(flash)
    expect(table.rows.map(({ label, type, subtype, offset, size }) => ({ name: label, type, subtype, offset, size }))).toEqual(read['gen_esp32part.py'])
    expect(table.md5.ok).toBe(true)
    expect(parts.map(row => [row.kind, row.use])).toEqual([['data', 'nvs'], ['data', 'ota'], ['app', 'ota_0'], ['app', 'ota_1'], ['data', 'littlefs'], ['data', 'coredump']])
    expect(listed.warnings).toEqual([])
    expect(listed.info).toMatchObject({ Chip: 'ESP32 (bootloader header)', 'Flash size': '2 MB in the bootloader header, 2 MB in this dump', 'Partition table': '6 rows at 0x8000, MD5 matches' })
  })

  it('offers the table for partitions that only the dump can name', () => {
    for (const path of ['/nvs', '/otadata', '/$Unreferenced-1']) expect(run('fs.stat', { ref: `EV-001:${path}` })).toMatchObject({ views: expect.arrayContaining(['records']), problem: null })
  })

  it('lists partitions, the bootloader and data outside every partition', () => {
    expect(listed.entries.map(({ path, type, subtype, open, size }) => [path, type, subtype, open, size])).toEqual([
      ['/nvs', 'data', 'nvs', 'esp-nvs', 0x5000], ['/otadata', 'data', 'ota', 'esp-otadata', 0x2000], ['/ota_0', 'app', 'ota_0', 'esp-app', 0xc0000], ['/ota_1', 'app', 'ota_1', 'esp-app', 0xc0000], ['/storage', 'data', 'littlefs', 'littlefs', 0x30000], ['/coredump', 'data', 'coredump', undefined, 0x10000],
      ['/$Bootloader', undefined, undefined, 'esp-app', 24880], ['/$Partition-table', undefined, undefined, undefined, 4096], ['/$Unreferenced-1', undefined, undefined, 'esp-nvs', 4096], ['/$Unreferenced-2', undefined, undefined, 'esp-app', 0x16000],
    ])
    expect(listed.entries.at(-1).content).toBe('outside every partition: greenhouse-node 1.3.0')
  })

  it('reads every application and the bootloader like esptool', () => { for (const [path, reading] of Object.entries(read.esptool)) expectImage(part(path), reading) })
  it('reads the settings like nvs_tool.py', () => { for (const [path, entries] of Object.entries(read['nvs_tool.py'])) expectNvs(part(path), entries) })
  it('reads the data partition like the littlefs library', () => { expectVolume(part('/storage'), read.littlefs['/storage']) })

  it('explains which application starts next', () => {
    expect(listed.info['Selected application']).toBe('ota_1: OTA data entry 1 has the highest valid sequence number, 2: (2 - 1) mod 2 = 1')
    expect(cells(run('records.open', { ref: 'EV-001:/otadata', type: 'esp-otadata' }))).toEqual([{ entry: 0, sequence: 1, state: 'valid', crc: 'matches', verdict: 'older', slot: 'ota_0' }, { entry: 1, sequence: 2, state: 'valid', crc: 'matches', verdict: 'active', slot: 'ota_1' }])
    const rows = byId(run('records.open', { ref: 'EV-001' }))
    expect(rows.get('boot/selection').cells.content).toBe(listed.info['Selected application'])
    expect(rows.get('partition/3')).toMatchObject({ ref: 'EV-001#partition/3', kind: 'firmware compiled', stamp: { iso: '2026-03-01T15:40:02', zone: 'local' }, cells: { name: 'ota_1', content: 'greenhouse-node 1.5.0' } })
  })

  it('never shows a replaced or left over setting as current', () => {
    const by = key => (([page, slot]) => `replaced by entry/${page}-${slot}`)(read['nvs_tool.py']['/nvs'].find(entry => entry[4] === key && entry[2] === 'written'))
    const view = run('records.open', { ref: 'EV-001:/nvs', type: 'esp-nvs' }), found = key => view.rows.filter(row => row.cells.key === key).map(({ cells: { state, value, note } }) => [state, value, note])
    expect(found('server')).toEqual([['superseded', 'broker.greenhouse.example', by('server')], ['current', 'collector.metrics.invalid', '']])
    expect(found('interval')).toEqual([['superseded', 600, by('interval')], ['current', 60, '']])
    expect(found('debug')).toEqual([['erased', 1, 'no later value']])
    expect(view.rows.find(row => row.cells.value === 'broker.greenhouse.example').text).toMatch(/^Superseded value/)
    const stale = run('records.open', { ref: 'EV-001:/$Unreferenced-1', type: 'esp-nvs' })
    expect(new Set(cells(stale).map(cell => cell.state))).toEqual(new Set(['leftover']))
    expect(stale.warnings[0]).toMatch(/outside every partition/)
  })

  it('offers the image, its segments and the rest of an older image behind it', () => {
    const app = run('fs.list', { ref: 'EV-001:/ota_1' }), image = read.esptool['/ota_1']
    expect(app.entries.map(entry => entry.path)).toEqual(['/$Image', '/segment-0-drom', '/segment-1-dram', '/segment-2-iram', '/segment-3-iram', '/segment-4-irom', '/segment-5-iram', '/$After-image'])
    expect(app.entries[0]).toMatchObject({ size: 118640, times: { created: { iso: '2026-03-01T15:40:02', zone: 'local' } } })
    expect(app.info).toMatchObject({ Project: 'greenhouse-node', Version: '1.5.0', Compiled: 'Mar  1 2026 15:40:02 (local time of the build computer, zone not stored)', 'ESP-IDF': 'v5.3.1', 'ELF SHA-256': image.elf, Checksum: 'matches', 'Appended SHA-256': 'matches' })
    const { size, header } = image.segments[4]
    expect(sha256Hex(run('fs.download', { ref: 'EV-001:/ota_1:/segment-4-irom' }).bytes)).toBe(sha256Hex(part('/ota_1').subarray(header + 8, header + 8 + size)))
    expect(byId(run('records.open', { ref: 'EV-001:/ota_1' })).get('field/version').cells.value).toBe('1.5.0')
  })
})

describe('ESP32 flash dump, damaged or unusual', () => {
  const flash = sample('own-flash.bin').subarray(0, 0x1c0000)

  it('names a changed partition table and a changed application', () => {
    expect(opened(patched(flash, [0x8000 + 12, encode('nvX')])).warnings[0]).toMatch(/MD5 of the partition table does not match/)
    const dump = patched(flash, [0xd0000 + 70000, [1, 2, 3]]), { info } = opened(dump), app = opened(dump.subarray(0xd0000, 0x190000))
    expect(info['Selected application']).toMatch(/^ota_1: .*\. The image in ota_1 is not valid, so the bootloader goes on to ota_0$/)
    expect(app.info).toMatchObject({ Checksum: 'does not match', 'Appended SHA-256': 'does not match' })
    expect(app.warnings).toHaveLength(2)
    expect(opened(patched(flash, [0x8000 + 6 * 32, new Uint8Array(32).fill(255)])).warnings).toContain('The partition table has no MD5 row, so a change to it cannot be noticed')
  })

  it('finds a partition table that the project moved', () => {
    // Everything from the table on stands 16 KB later, as in a project with a larger bootloader.
    const whole = sample('own-flash.bin'), shift = 0x4000, moved = concat([whole.subarray(0, 0x8000), new Uint8Array(shift).fill(255), whole.subarray(0x8000)]), { rows } = parseFlash(whole).table, end = 0xc000 + rows.length * 32
    rows.forEach(({ offset }, n) => moved.set(le32(offset + shift), 0xc000 + n * 32 + 4))
    moved.set(unhex(md5Hex(moved.subarray(0xc000, end))), end + 16)
    const places = ({ entries }, by) => entries.map(({ path, offset, size, content, open }) => [path, path === '/$Bootloader' ? offset : offset + by, size, content, open]), view = opened(moved, 'x', 'esp-flash')
    expect(places(view, 0)).toEqual(places(opened(whole), shift))
    expect([view.info['Partition table'], view.warnings]).toEqual(['6 rows at 0xc000, MD5 matches', ['The partition table is at 0xc000, not at the usual 0x8000: it was found by its content']])
    // Without an MD5 row, as before ESP-IDF 3.1, the rows themselves have to make sense.
    const plain = patched(moved, [end, new Uint8Array(32).fill(255)])
    expect(parseFlash(plain).table).toMatchObject({ at: 0xc000, md5: null, warnings: [expect.stringContaining('0xc000'), expect.stringContaining('no MD5 row')] })
    expect([whole, moved, plain, patched(moved, [0xc00c, [0x58]]), patched(plain, [0xc004, [1]]), sample('esptool-c3.bin')].map(isEspFlash)).toEqual([true, true, true, false, false, false])
    expect(() => parseFlash(patched(moved, [0xc00c, [0x58]]))).toThrow(/No partition table was found/)
    // A disk image can hold a partition-table.bin of an ESP-IDF build as an ordinary file. Without a bootloader it is no flash dump.
    const disk = patched(new Uint8Array(0x40000), [510, [0x55, 0xaa]], [0x10000, moved.slice(0xc000, 0xd000)])
    expect([isEspFlash(disk), isEspFlash(patched(disk, [0x1000, whole.slice(0x1000, 0x1020)]))]).toEqual([false, true])
  })

  it('opens an NVS partition whose page header is damaged', () => {
    const { run } = lab(['dump.bin', patched(flash, [0x9000 + 4, [0x55]])]), entry = run('fs.list', { ref: 'EV-001' }).entries.find(item => item.path === '/nvs')
    expect(entry).toMatchObject({ open: 'esp-nvs', content: 'NVS pages, not all of them with a valid header' })
    const view = run('records.open', { ref: 'EV-001:/nvs', type: 'esp-nvs' }), [old, last] = view.rows.filter(row => row.cells.key === 'server')
    expect(view.warnings).toContain('Page 0: the page header fails its CRC-32, so the firmware ignores this page')
    expect([old, last].map(({ cells: { state, value, note } }) => [state, value, note])).toEqual([['superseded', 'broker.greenhouse.example', `replaced by ${last.id}; on a page the firmware ignores`], ['ignored', 'collector.metrics.invalid', 'on a page the firmware ignores']])
    const content = (...changes) => opened(patched(flash, ...changes)).entries.find(item => item.path === '/nvs')
    const noise = content([0x9000, Uint8Array.from({ length: 0x5000 }, (_, n) => (n * 73 + 41) & 255)])
    expect([noise.open, noise.content]).toEqual([undefined, 'no NVS page was found: encrypted or damaged'])
    expect(content([0x9000, new Uint8Array(0x5000).fill(255)]).content).toBe('erased')
  })

  it('recognises OTA data in a file of its own', () => {
    const data = flash.slice(0xe000, 0x10000), erased = new Uint8Array(4096).fill(255)
    expect([data, patched(data, [0, erased]), patched(data, [0, [9]])].map(isOtadata)).toEqual([true, true, true])
    expect([patched(data, [0, erased], [4096, erased]), patched(data, [0, [9]], [4096, [9]]), patched(data, [100, [0]]), data.slice(0, 4096), flash.slice(0x9000, 0xb000), new Uint8Array(8192)].map(isOtadata)).toEqual([false, false, false, false, false, false])
  })

  it('counts the OTA slots in the partition table', () => {
    // The data partition becomes a third slot, and the newer OTA entry gets sequence 3: (3 - 1) mod 3 is slot 2, with two slots it would be 0.
    const three = patched(flash, [0x8000 + 4 * 32 + 2, [0, 0x12]], [0xe000 + 4096, le32(3)], [0xe000 + 4096 + 28, espCrc(le32(3))]), { run } = lab(['dump.bin', three]), view = run('records.open', { ref: 'EV-001:/otadata', type: 'esp-otadata' })
    expect([cells(view).map(cell => cell.slot), view.info['Slot rule']]).toEqual([['ota_0', 'ota_2'], '(sequence - 1) mod number of OTA partitions, which is 3 in this dump'])
    expect(view.warnings).toEqual([])
    const alone = lab(['otadata.bin', three.slice(0xe000, 0x10000)]).run('records.open', { ref: 'EV-001', type: 'esp-otadata' })
    expect([cells(alone)[1].slot, alone.warnings]).toEqual(['ota_0', ['This file has no partition table, so the slot column assumes two OTA partitions']])
  })

  it('reads a dump that ends early', () => {
    const cut = opened(flash.slice(0, 0x20000), 'x', 'esp-flash')
    expect(cut.warnings).toContain('Partition ota_1 ends at 0x190000, but the dump has only 0x20000 bytes')
    expect(cut.entries.find(entry => entry.path === '/nvs').read()).toHaveLength(0x5000)
    expect(() => cut.entries.find(entry => entry.path === '/ota_1').read()).toThrow(FormatError)
  })

  it('selects a slot by the rules of the bootloader', () => {
    const row = (type, subtype) => ({ type, subtype, name: `${type}/${subtype}` }), slots = [row(0, 0x10), row(0, 0x11)], factory = row(0, 0)
    const data = (...entries) => { const out = new Uint8Array(8192).fill(255); entries.forEach((entry, n) => { if (entry) { const [sequence, state = 0xffffffff, good = true] = entry; out.set(le32(sequence), n * 4096); out.set(le32(state), n * 4096 + 24); out.set(good ? espCrc(le32(sequence)) : [0, 0, 0, 0], n * 4096 + 28) } }); return out }
    const pick = (rows, bytes) => bootSelection(rows, bytes).selected?.name ?? null
    expect(pick([factory, ...slots], data())).toBe('0/0')
    expect(pick(slots, data())).toBe('0/16')
    expect(pick([factory, ...slots], null)).toBe('0/0')
    expect(pick(slots, data([5], [6]))).toBe('0/17')
    expect(pick(slots, data([5], [6, 4]))).toBe('0/16') // aborted
    expect(pick(slots, data([5], [6, 3]))).toBe('0/16') // marked invalid
    expect(pick(slots, data([5], [6, 2, false]))).toBe('0/16') // CRC of the newer entry is wrong
    expect(pick([factory, ...slots], data([5, 4], [6, 3]))).toBe('0/0')
    expect(bootSelection(slots, data([5], [6, 1])).pending).toBe(true)
  })

  it('keeps a compile time local and refuses a broken one', () => {
    expect(compileStamp('Mar  1 2026', '15:40:02')).toMatchObject({ iso: '2026-03-01T15:40:02', zone: 'local', raw: 'Mar  1 2026 15:40:02' })
    for (const [date, time] of [['Foo  1 2026', '15:40:02'], ['Mar 41 2026', '15:40:02'], ['', ''], ['Mar  1 2026', '25:00:00']]) expect(compileStamp(date, time)).toBeNull()
  })
})

it('reads an ESP32-C3 image that esptool made', () => {
  const bytes = sample('esptool-c3.bin'), view = opened(bytes)
  expectImage(bytes, readings('esptool-c3.bin').esptool)
  expect(view.label).toBe('ESP32 application image')
  expect(view.info).toMatchObject({ Project: 'valve-controller', Version: '2.0.1-rc1', Chip: 'ESP32-C3', 'Flash settings': '2 MB, DIO, 80 MHz' })
})

describe('NVS', () => {
  it('reads every type that the ESP-IDF generator writes', () => {
    const { items, warnings } = parseNvs(sample('generator-nvs.bin')), stored = readings('generator-nvs.bin').esp_idf_nvs_partition_gen
    const seen = items.filter(item => item.ns && item.type !== 'blob data').map(item => [item.namespace, item.key, item.type, item.type === 'blob' ? sha256Hex(item.data) : item.type === 'string' ? text(item.data).replace(/\0$/, '') : item.value])
    expect([seen, warnings, firmware.readers['esp-nvs'](sample('generator-nvs.bin')).warnings]).toEqual([stored, [], []])
    expect(items.every(item => item.state === 'current')).toBe(true)
  })

  it('reads a long history with recycled pages like nvs_tool.py', () => {
    const bytes = sample('own-nvs.bin'), { items, order } = parseNvs(bytes)
    expectNvs(bytes, readings('own-nvs.bin')['nvs_tool.py'])
    expect(order.map(page => page.sequence)).toEqual([...order.map(page => page.sequence)].sort((a, b) => a - b))
    const current = items.filter(item => item.state === 'current' && item.ns && item.type !== 'blob data').map(item => `${item.namespace}.${item.key}`)
    expect(new Set(current).size).toBe(current.length)
  })

  // A page of three values: "a" is written twice, and the state bits of the first one can be left set, as after a power cut.
  const slotOf = (ns, key, value) => { const out = new Uint8Array(32).fill(255); out.set([ns, ns ? 0x02 : 0x01, 1, 255]); out.fill(0, 8, 24); out.set(encode(key), 8); out.set(ns ? [value & 255, value >> 8] : [value], 24); out.set(espCrc(concat([out.subarray(0, 4), out.subarray(8)])), 4); return out }
  const headOf = (state, sequence) => { const head = new Uint8Array(24).fill(255); head.set(le32(sequence)); head[4] = 0xfe; return concat([le32(state), head, espCrc(head)]) }
  const page = ({ interrupted = false } = {}) => {
    const out = new Uint8Array(3 * 4096).fill(255)
    out.set(headOf(0xfffffffe, 0)); out[32] = interrupted ? 0b10101010 : 0b10100010
    out.set(concat([slotOf(0, 'cfg', 1), slotOf(1, 'a', 600), slotOf(1, 'a', 60), slotOf(1, 'b', 5)]), 64)
    return out
  }
  const states = bytes => cells(firmware.readers['esp-nvs'](bytes)).map(cell => [cell.key || cell.namespace, cell.value, cell.state])

  it('marks the older of two written entries as superseded', () => {
    expect(states(page())).toEqual([['cfg', 1, 'current'], ['a', 600, 'superseded'], ['a', 60, 'current'], ['b', 5, 'current']])
    expect(states(page({ interrupted: true }))).toEqual(states(page()))
    expect(cells(firmware.readers['esp-nvs'](page({ interrupted: true })))[1].note).toMatch(/power was probably lost/)
  })

  it('reports checksum errors and shows nothing from a damaged page as current', () => {
    const entry = firmware.readers['esp-nvs'](patched(page(), [64 + 3 * 32 + 24, [9]]))
    expect(entry.warnings).toContain('Page 0: 1 used entry has no valid header, first at entry/0-3 (CRC-32)')
    expect(cells(entry).some(cell => cell.key === 'b')).toBe(false)
    const header = firmware.readers['esp-nvs'](patched(page(), [4, [8]]))
    expect(header.warnings[0]).toBe('Page 0: the page header fails its CRC-32, so the firmware ignores this page')
    expect(cells(header).some(cell => cell.state === 'current')).toBe(false)
  })

  it('finds the replacement of a value on a damaged page', () => {
    // Page 0 holds the older value of "a", already erased, but its header is damaged; page 1 holds the current one.
    const pages = patched(page(), [32, [0b10000010]]), next = page().slice(0, 4096), head = next.slice(4, 28)
    head[0] = 1; next.set(concat([head, espCrc(head)]), 4); pages.set(next, 4096)
    const rows = bytes => firmware.readers['esp-nvs'](bytes).rows.filter(row => row.cells.key === 'a').map(row => [row.id, row.cells.state, row.cells.note])
    expect(rows(pages)).toEqual([['entry/0-1', 'superseded', 'replaced by entry/0-2'], ['entry/0-2', 'superseded', 'replaced by entry/1-1'], ['entry/1-1', 'superseded', 'replaced by entry/1-2'], ['entry/1-2', 'current', '']])
    expect(rows(patched(pages, [4, [9]]))).toEqual([['entry/1-1', 'superseded', 'replaced by entry/1-2'], ['entry/1-2', 'current', ''], ['entry/0-1', 'superseded', 'replaced by entry/0-2; on a page the firmware ignores'], ['entry/0-2', 'superseded', 'replaced by entry/1-2; on a page the firmware ignores']])
  })

  it('reads every entry before it cuts the table', () => {
    // A counter that filled 170 pages. A reader that stops at its limit would take an old value for the current one.
    const pages = 170, slots = pages * 126, bytes = new Uint8Array((pages + 1) * 4096).fill(255)
    for (let n = 0; n < pages; n++) {
      bytes.set(headOf(n < pages - 1 ? 0xfffffffc : 0xfffffffe, n), n * 4096); bytes.fill(0, n * 4096 + 32, n * 4096 + 64)
      for (let slot = 0; slot < 126; slot++) bytes.set(slotOf(1, 'boots', n * 126 + slot), n * 4096 + 64 + slot * 32)
    }
    bytes[(pages - 1) * 4096 + 32 + 31] = 0b1000
    const { rows, warnings, info } = firmware.readers['esp-nvs'](bytes)
    expect(rows.filter(row => row.cells.state === 'current').map(row => [row.id, row.cells.value])).toEqual([['entry/169-125', slots - 1]])
    expect([rows.length, rows[0].cells.value, rows[0].cells.note, info['Superseded values']]).toEqual([20000, slots - 20000, 'replaced by entry/11-35', slots - 1])
    expect(warnings).toEqual(['Only 20000 of 21420 entries are listed: the oldest replaced and erased values are left out'])
  })

  it('passes the tests that a method for this format has to pass', () => {
    const bytes = sample('own-nvs.bin'), { order } = parseNvs(bytes), first = order[0].index, newest = order.at(-1).index, read = firmware.readers['esp-nvs'], facts = view => cells(view).map(({ state, namespace, key, type, value, sequence }) => [state, namespace, key, type, value, sequence].join('|'))
    const pageAt = index => bytes.slice(index * 4096, (index + 1) * 4096), blank = new Uint8Array(4096).fill(255)
    // A changed text is reported, two swapped pages change nothing, and missing pages leave a gap or no active page.
    const entry = read(bytes).rows.find(row => row.cells.state === 'current' && row.cells.type === 'string'), changed = read(patched(bytes, [Number(entry.cells.offset) + 32, [0x7e]]))
    expect(changed.warnings.filter(text => !read(bytes).warnings.includes(text))).toEqual([`${entry.id} (${entry.cells.key}): its data fails the CRC-32`])
    expect(facts(read(patched(bytes, [first * 4096, pageAt(newest)], [newest * 4096, pageAt(first)])))).toEqual(facts(read(bytes)))
    const middle = order.at(-2), numbered = new RegExp(`^No page has the sequence numbers .*\\b${middle.sequence}\\b.*: the driver recycled`)
    expect(read(bytes).warnings.some(text => numbered.test(text))).toBe(false)
    expect(read(patched(bytes, [middle.index * 4096, blank])).warnings).toContainEqual(expect.stringMatching(numbered))
    expect(read(patched(bytes, [newest * 4096, blank])).warnings).toContain('No active page: the newest page is missing or damaged, or the device stopped between two pages')
  })

  it('marks entries that the driver may have copied from a recycled page', () => {
    const view = firmware.readers['esp-nvs'](sample('own-nvs.bin')), marked = new Set(view.rows.filter(row => /may be a copy/.test(row.cells.note)).map(row => row.id)), copies = readings('own-nvs.bin')['copies from recycled pages']
    expect(copies.length).toBeGreaterThan(10)
    for (const [page, slot] of copies) expect(marked).toContain(`entry/${page}-${slot}`)
    expect(marked.size).toBeLessThan(view.rows.length)
    // Before the first page was recycled there can be no copy.
    expect(cells(firmware.readers['esp-nvs'](sample('generator-nvs.bin'))).some(cell => /copy/.test(cell.note))).toBe(false)
  })

  it('shows entries that were overwritten with zeros', () => {
    const view = firmware.readers['esp-nvs'](patched(page(), [64 + 32, new Uint8Array(32)]))
    expect(cells(view).map(cell => [cell.state, cell.key, cell.value])).toEqual([['current', '', 1], ['purged', '', ''], ['current', 'a', 60], ['current', 'b', 5]])
    expect([view.rows[1].id, view.warnings]).toEqual(['entry/0-1', []])
    // Anything else in an erased entry is damage or an interrupted write.
    expect(firmware.readers['esp-nvs'](patched(page(), [64 + 32 + 9, [1]])).warnings).toEqual([expect.stringMatching(/^Page 0: 1 erased entry has no valid header, first at entry\/0-1/)])
  })

  it('says so when the entries are encrypted', () => {
    const noise = Uint8Array.from({ length: 4 * 32 }, (_, n) => (n * 73 + 41) & 255), view = firmware.readers['esp-nvs'](patched(page(), [64, noise]))
    expect(view.rows).toEqual([])
    expect(view.warnings.at(-1)).toMatch(/NVS encryption leaves the page headers readable/)
  })

  it('is recognised by its page header', () => {
    expect([isNvs(page()), isNvs(sample('generator-nvs.bin')), isNvs(patched(page(), [28, [0]])), isNvs(new Uint8Array(12288).fill(255)), isNvs(sample('mkenvimage.bin'))]).toEqual([true, true, false, false, false])
  })
})

describe('LittleFS', () => {
  for (const name of ['littlefs-history.bin', 'littlefs-power-cut.bin']) {
    it(`agrees with the library on ${name.slice(0, -4)}`, () => {
      const entries = expectVolume(sample(name), readings(name).littlefs), old = entries.filter(entry => entry.deleted), known = new Set(readings(name)['every content'])
      // "Complete" is a claim about content, so every such version must be one that a file really had.
      const claimed = old.filter(entry => entry.recovery === 'complete')
      expect(claimed.length).toBeGreaterThan(5)
      for (const entry of claimed) expect(known.has(sha256Hex(entry.read()))).toBe(true)
      expect(new Set(old.map(entry => entry.id)).size).toBe(old.length)
      expect(old.every(entry => ['complete', 'partial', 'overwritten', 'unknown'].includes(entry.recovery) && entry.recoveryNote)).toBe(true)
    })
  }

  it('shows files that the library hides until it has repaired the volume', () => {
    const hidden = readings('littlefs-power-cut.bin')['hidden before the repair'], { entries, warnings } = opened(sample('littlefs-power-cut.bin'), 'x', 'littlefs'), paths = entries.filter(entry => !entry.deleted).map(entry => entry.path)
    expect(hidden).toHaveLength(4)
    expect(paths).toEqual(expect.arrayContaining(hidden))
    // The learner may see fewer files in another tool, so the warning names what is hidden there.
    const name = /^\/state\.bin was being moved .* does not show (\S+) either, until its next write repairs the volume$/.exec(warnings.at(-1))[1]
    expect(paths.filter(path => path.startsWith(`${name}/`)).sort()).toEqual(hidden)
  })

  it('finds earlier settings and a removed log in a flash dump', () => {
    const { run } = lab('own-flash.bin'), { entries, info } = run('fs.list', { ref: 'EV-001:/storage' }), old = entries.filter(entry => entry.deleted)
    const versions = old.filter(entry => entry.path === '/config.json')
    expect(versions.map(entry => [entry.times.modified.iso, entry.recovery])).toEqual([['2026-02-10T02:30:00Z', 'complete'], ['2026-03-02T09:20:11Z', 'complete']])
    expect(JSON.parse(run('fs.text', { ref: `EV-001:/storage:/config.json#${versions[0].id}` }).text)).toEqual({ server: 'broker.greenhouse.example', interval: 600, site: 'Greenhouse 2' })
    expect(old.find(entry => entry.path === '/logs/access.log')).toMatchObject({ size: 47, recovery: 'complete' })
    expect(entries.find(entry => entry.path === '/untimed.bin').times).toEqual({})
    expect(info.Times).toMatch(/^LittleFS stores no times/)
    const { rows, info: about } = run('records.open', { ref: 'EV-001:/storage' }), removal = rows.find(row => row.cells.state === 'removal')
    expect(about.Recovery).toMatch(/proven only for content in the metadata log/)
    expect(rows.filter(row => row.cells.recovery).every(row => row.cells.note)).toBe(true)
    expect(removal).toMatchObject({ kind: 'file removal', cells: { path: '/logs/access.log' } })
    expect(removal.stamp ?? null).toBeNull()
  })

  it('refuses a volume without a superblock', () => { expect(() => firmware.openers.littlefs(new Uint8Array(65536).fill(255))).toThrow(FormatError) })
})

describe('U-Boot', () => {
  for (const name of ['own-rootfs.img', 'own-rootfs-plain.img', 'own-multi.img']) {
    it(`reads ${name} like U-Boot's own code`, () => {
      const { info, entries, warnings } = opened(sample(name)), { 'U-Boot': uboot, header, bsdcpio, parts } = readings(name)
      expect(info).toMatchObject({ 'Image name': uboot['Image Name'], Architecture: 'MIPS', 'Operating system': 'Linux', 'Payload size': Number(uboot['Data Size']), 'Load address': `0x${uboot['Load Address']}`, 'Entry point': `0x${uboot['Entry Point']}`, 'Header CRC': 'matches', 'Payload CRC': 'matches' })
      expect(info.Created.startsWith(uboot.Created)).toBe(true)
      expect([header['header crc'], header['data crc'], warnings]).toEqual([true, true, []])
      if (parts) return expect(entries.filter(entry => entry.path.startsWith('/$Payload-')).map(entry => [entry.size, sha256Hex(entry.read())])).toEqual(parts)
      const letters = mode => [...'rwxrwxrwx'].map((letter, n) => (mode & (256 >> n) ? letter : '-')).join('').replace(/x$/, mode & 0o1000 ? 't' : 'x')
      const seen = entries.filter(entry => entry.path !== '/$Payload').map(entry => [entry.path, { mode: `${{ directory: 'd', symlink: 'l', file: '-' }[entry.type]}${letters(entry.mode)}`, size: entry.size, ...(entry.link ? { link: entry.link } : {}), ...(entry.type === 'file' ? { sha256: sha256Hex(entry.read()) } : {}) }])
      expect(Object.fromEntries(seen)).toEqual(bsdcpio)
    })
  }

  it('names damage in the header, the payload and the packed data', () => {
    const image = sample('own-rootfs.img')
    expect(opened(patched(image, [40, [0x58]])).warnings[0]).toMatch(/header CRC does not match/)
    expect(opened(patched(image, [900, [1, 2, 3]])).warnings).toEqual(expect.arrayContaining([expect.stringMatching(/payload CRC does not match/)]))
    const cut = opened(image.slice(0, 1000))
    expect(cut.warnings[0]).toBe(`The header announces ${image.length - 64} bytes of payload; only 936 are here`)
    expect(cut.entries.map(entry => entry.path)).toEqual(['/$Payload'])
    const packed = patched(image, [31, [3]]), crc = crc32(patched(packed, [4, [0, 0, 0, 0]]).subarray(0, 64))
    expect(opened(patched(packed, [4, be32(crc)])).warnings).toEqual(['The payload is packed with lzma, which this workbench does not unpack'])
  })

  it('reads an environment made by mkenvimage', () => {
    const bytes = sample('mkenvimage.bin'), view = firmware.readers['uboot-env'](bytes)
    expect(Object.fromEntries(cells(view).map(cell => [cell.name, cell.value]))).toEqual(readings('mkenvimage.bin').mkenvimage)
    expect(view.info).toMatchObject({ 'Area size': 16384, CRC: 'matches (little-endian)', Layout: 'single' })
    // The same area at the start of a longer partition: its size is found by its CRC.
    expect(firmware.readers['uboot-env'](concat([bytes, new Uint8Array(49152).fill(255)])).info['Area size']).toBe(16384)
    const damaged = firmware.readers['uboot-env'](patched(bytes, [20, [0x58]]))
    expect([damaged.info.CRC, new Set(cells(damaged).map(cell => cell.state))]).toEqual(['does not match', new Set(['unverified'])])
    expect([isUbootEnv(bytes), isUbootEnv(patched(bytes, [20, [0x58]])), isUbootEnv(encode('name=value\n'.repeat(40)))]).toEqual([true, false, false])
  })

  it('takes the copy of a redundant environment that U-Boot takes', () => {
    const pair = sample('env-pair.bin'), { 'U-Boot': taken, copies } = readings('env-pair.bin'), view = firmware.readers['uboot-env'](pair), listed = state => Object.fromEntries(cells(view).filter(cell => cell.state === state).map(cell => [cell.name, cell.value]))
    expect([taken, listed('current'), listed('older copy')]).toEqual([2, copies[1], copies[0]])
    expect(cells(view).filter(cell => cell.compared && cell.compared !== 'same as current').map(cell => [cell.name, cell.compared])).toEqual([['bootdelay', 'only in this copy'], ['serverip', 'differs from current']])
    for (const [first, second, choice] of golden['redundant environments (flags, flags, copy U-Boot takes)']) expect(firmware.readers['uboot-env'](patched(pair, [4, [first]], [8192 + 4, [second]])).info.Layout).toBe(`redundant: copy ${choice} is in force (numbers ${first} and ${second})`)
    for (const [offset, kept] of [[900, 2], [8192 + 900, 1]]) {
      const broken = firmware.readers['uboot-env'](patched(pair, [offset, [1]]))
      expect(broken.info.Layout).toBe(`redundant: copy ${kept} is in force (numbers 1 and 2)`)
      expect(new Set(cells(broken).map(cell => cell.state))).toEqual(new Set(['current', 'damaged copy']))
      expect(broken.warnings).toEqual([expect.stringContaining(`U-Boot uses the ${kept === 1 ? 'first' : 'second'} one`)])
    }
  })
})

describe('serial console', () => {
  const log = sample('own-uart.log'), moments = readings('own-uart.log')['lib/firmware.py'], { run } = lab(['uart.log', log]), read = (body, args = {}) => lab(['x.log', encode(body)]).run('firmware.uart', { ref: 'EV-001', ...args })

  it('splits the log into starts with their reasons', () => {
    const { boots, total, warnings, clocks } = run('firmware.uart', { ref: 'EV-001' })
    expect(boots.map(({ reset, before, firmware: { version, partition } }) => [reset.code, reset.name, before?.kind ?? null, version, partition])).toEqual([['0x1', 'POWERON_RESET', null, '1.4.2', '0x10000'], ['0x3', 'SW_RESET', 'brownout', '1.4.2', '0x10000'], ['0xc', 'SW_CPU_RESET', 'restart announced', '1.5.0', '0xd0000']])
    expect(boots.every(boot => boot.startUtc === undefined)).toBe(true)
    expect([warnings, total]).toEqual([[], text(log).split('\r\n').filter(Boolean).length])
    expect(clocks).toMatchObject([{ iso: '2026-03-02T02:10:04Z', ms: 4000, boot: 0 }])
  })

  it('calculates times for the anchored start only', () => {
    const { clocks: [clock] } = run('firmware.uart', { ref: 'EV-001' }), { boots, entries, anchor } = run('firmware.uart', { ref: 'EV-001', anchor: { ref: clock.ref, utc: '2026-03-02T02:10:04.250Z' } })
    expect(anchor).toEqual({ ref: clock.ref, line: clock.line, boot: 0, ms: 4000, utc: '2026-03-02T02:10:04.250Z', precisionMs: 1 })
    const timed = entries.filter(entry => entry.utc)
    expect(timed.length).toBeGreaterThan(30)
    // The writer knows the true time of every line. The golden file has whole milliseconds, like the counter of the device.
    for (const entry of timed) expect(Date.parse(entry.utc)).toBe(Date.parse(moments[entry.line - 1]))
    expect(new Set(timed.map(entry => entry.boot))).toEqual(new Set([0]))
    expect(boots.map(({ startUtc, startNotBefore }) => startUtc ?? startNotBefore)).toEqual(['2026-03-02T02:10:00.250Z', '2026-03-02T02:10:09.750Z', '2026-03-02T09:16:29.750Z'])
    for (const { line, startNotBefore } of boots.slice(1)) expect(Date.parse(moments[line - 1])).toBeGreaterThanOrEqual(Date.parse(startNotBefore))
  })

  it('says how exact a calculated time can be', () => {
    // The device prints whole seconds, so the true time of a line can be up to a second later than the calculated one.
    const { clocks: [clock] } = run('firmware.uart', { ref: 'EV-001' }), { anchor, entries } = run('firmware.uart', { ref: 'EV-001', anchor: { ref: clock.ref, utc: clock.iso } })
    expect(anchor.precisionMs).toBe(1000)
    for (const entry of entries.filter(item => item.utc)) { const after = Date.parse(moments[entry.line - 1]) - Date.parse(entry.utc); expect(after).toBeGreaterThanOrEqual(0); expect(after).toBeLessThan(1000) }
    const precision = utc => run('firmware.uart', { ref: 'EV-001', anchor: { ref: clock.ref, utc } }).anchor.precisionMs
    expect(['2026-03-02T02:10Z', '2026-03-02 09:10:04.2+07:00', '2026-03-02T02:10:04,25Z', '2026-03-02T02:10:04.250123Z'].map(precision)).toEqual([60000, 100, 10, 1])
  })

  it('tells a serial log from a document that quotes one', () => {
    const lines = text(log).split('\r\n'), prose = Array(20).fill('The device restarted several times that night, and nobody was in the building.')
    expect([text(log), lines.slice(30, 60).join('\n'), lines.map(line => `2026-03-02 09:10:01 ${line}`).join('\n'), Array(6).fill('[  1234][I][main.cpp:12] setup(): ready').join('\n')].map(isConsoleLog)).toEqual([true, true, true, true])
    expect([[...prose, ...lines.filter(line => /^I \(/.test(line)).slice(0, 6)].join('\n'), lines.slice(0, 3).join('\n'), Array(9).fill('Mar  2 09:10:01 gateway sshd[812]: Accepted publickey for ana').join('\n'), ''].map(isConsoleLog)).toEqual([false, false, false, false])
  })

  it('shows the log as a table', () => {
    const view = run('records.open', { ref: 'EV-001', type: 'esp-uart', limit: 2000 }), { entries, boots } = run('firmware.uart', { ref: 'EV-001', limit: 2000 })
    expect(view.rows.map(({ ref, cells: { run: number, uptime, level, tag, text: message } }) => [ref, number, uptime, level, tag, message])).toEqual(entries.map(({ ref, boot, ms, level, tag, message }) => [ref, boot + 1, ms ?? '', level, tag, message]))
    expect(view.rows.filter(row => row.kind === 'device start').map(row => row.cells.run)).toEqual([1, 2, 3])
    expect(view.info).toMatchObject({ Starts: 3, 'Run 2': expect.stringMatching(new RegExp(`^from line ${boots[1].line}; SW_RESET: .*Brownout detector was triggered.*version 1\\.4\\.2$`)) })
    expect(view.rows.every(row => row.stamp === null)).toBe(true)
    // A time of the recording computer is a stamp, with or without a zone.
    const [first, second] = lab(['x.log', encode('2026-03-02 09:10:01 I (20) app: a\n2026-03-02T09:10:02+07:00 I (1020) app: b')]).run('records.open', { ref: 'EV-001', type: 'esp-uart' }).rows
    expect([first.stamp.zone, first.utc, second.utc]).toEqual(['local', null, '2026-03-02T02:10:02Z'])
  })

  it('uses the line references of the text view', () => {
    const prefixed = text(log).split('\r\n').map(line => (line ? `2026-03-02T09:10:01+07:00 ${line}` : line)).join('\r\n')
    for (const [name, body] of [['uart.log', text(log)], ['uart.log', prefixed], ['uart.log', `\n\n[  2345][E][main.cpp:42] loop(): sensor lost\n\n${text(log)}`]]) {
      const { run: ask } = lab([name, encode(body)]), lines = new Map(ask('records.open', { ref: 'EV-001', limit: 2000 }).rows.map(row => [row.ref, row.raw])), { entries } = ask('firmware.uart', { ref: 'EV-001', limit: 2000 })
      expect(entries.length).toBeGreaterThan(100)
      for (const { ref, tag, message } of entries) { expect(lines.get(ref)).toContain(message); expect(lines.get(ref)).toContain(tag) }
      expect(entries).toHaveLength([...lines.values()].filter(line => line.trim()).length)
    }
  })

  it('refuses an anchor that says nothing', () => {
    for (const [anchor, message] of [[{ line: 9999, utc: '2026-03-02T02:10:04Z' }, /does not exist/], [{ line: 44, utc: '2026-03-02 02:10:04' }, /a zone/], [{ line: 44, utc: 'noon' }, /a zone/], [{ line: 20, utc: '2026-03-02T02:10:04Z' }, null]]) {
      if (message) expect(() => run('firmware.uart', { ref: 'EV-001', anchor })).toThrow(message)
      else expect(run('firmware.uart', { ref: 'EV-001', anchor }).anchor.line).toBe(20)
    }
    for (const first of ['I BOD: Brownout detector was triggered', 'a log that starts in the middle']) expect(() => read(`${first}\nI (5) a: b`, { anchor: { line: 1, utc: '2026-03-02T02:10:04Z' } })).toThrow(/no millisecond counter/)
  })

  it('explains a reset by the crash before it, not by the last line of the crash report', () => {
    const report = ["Guru Meditation Error: Core  0 panic'ed (LoadProhibited). Exception was unhandled.", ...Array.from({ length: 40 }, (_, n) => `A${n}: 0x00000000`), 'ELF file SHA256: 9d45eacf7', '', 'Rebooting...', 'ESP-ROM:esp32s3-20210327', 'Build:Mar 27 2021', 'rst:0xc (RTC_SW_CPU_RST),boot:0x8 (SPI_FAST_FLASH_BOOT)']
    const { boots } = read(['I (812) app: ready', ...report].join('\r\n'))
    expect(boots.map(({ fromReset, reset, before, firmware: facts }) => [fromReset, reset?.name, before?.kind, facts.elfSha256])).toEqual([[false, undefined, undefined, '9d45eacf7'], [true, 'RTC_SW_CPU_RST', 'crash', undefined]])
    expect(boots[1].reset.meaning).toMatch(/restarted the CPU/)
    expect(boots[1].before.line).toBe(2)
  })

  it('reads other line formats', () => {
    const { entries } = read('\u001b[0;33mW (1503) wifi: weak signal\u001b[0m\r\n2026-03-02 09:10:01 I (2000) app: x: y\r\n[  2345][E][main.cpp:42] loop(): sensor lost\r\nI (12:34:56.789) app: clock set\r\nhello\r\n')
    expect(entries.map(({ host, ms, level, tag, message, clock }) => [host, ms, level, tag, message, clock])).toEqual([[null, 1503, 'W', 'wifi', 'weak signal', undefined], ['2026-03-02 09:10:01', 2000, 'I', 'app', 'x: y', undefined], [null, 2345, 'E', 'main.cpp:42', 'loop(): sensor lost', undefined], [null, null, 'I', 'app', 'clock set', '12:34:56.789'], [null, null, '', '', 'hello', undefined]])
  })

  it('separates a reset without a banner from a counter that turned over', () => {
    const lost = read('I (90000) app: running\nI (31) boot: ESP-IDF v5.3.1 2nd stage bootloader')
    expect(lost.boots.map(boot => [boot.line, boot.reset])).toEqual([[1, null], [2, null]])
    expect(lost.boots.map(boot => boot.fromReset)).toEqual([false, false])
    const wrapped = read('I (4294967000) app: a\nI (704) app: b', { anchor: { line: 1, utc: '2026-03-02T00:00:00Z' } })
    expect([wrapped.boots.length, wrapped.entries[1].ms, wrapped.entries[1].utc]).toEqual([1, 704, '2026-03-02T00:00:01Z'])
    expect(read('just text').warnings).toEqual(['No ESP32 log format was recognised in this text'])
  })
})

describe('firmware.compare', () => {
  it('shows what an update changed', () => {
    const { run } = lab('own-flash.bin'), result = run('firmware.compare', { a: 'EV-001:/ota_0', b: 'EV-001:/ota_1' })
    expect(result.identical).toBe(false)
    expect(result.fields.filter(field => !field.same).map(field => [field.name, field.a, field.b]).slice(0, 2)).toEqual([['Version', '1.4.2', '1.5.0'], ['Compiled', 'Feb 10 2026 09:12:33', 'Mar  1 2026 15:40:02']])
    expect(result.segments.map(segment => segment.change)).toEqual(['content', 'same', 'same', 'same', 'content', 'same'])
    // The two patches of the code segment, in the place where the writer put them.
    expect(result.ranges.filter(range => range.where === 'segment 4 (IROM)').map(range => range.a - 65568)).toEqual([4096, 30000])
    expect([result.onlyA.list, result.onlyB.list].map(list => list.map(item => item.value).filter(value => value.startsWith('mqtts')))).toEqual([['mqtts://broker.greenhouse.example:8883'], ['mqtts://collector.metrics.invalid:8883']])
  })

  it('compares an image in a dump with a released file', () => {
    const flash = sample('own-flash.bin'), { run } = lab('own-flash.bin', ['release.bin', flash.slice(0xd0000, 0xd0000 + 118640)])
    expect(run('firmware.compare', { a: 'EV-001:/ota_1', b: 'EV-002' })).toMatchObject({ identical: true, changedBytes: 0, ranges: [], onlyA: { list: [] }, onlyB: { list: [] } })
  })

  it('compares two flash dumps', () => {
    const flash = sample('own-flash.bin'), later = patched(flash, [0xe000 + 4096, new Uint8Array(4096).fill(255)], [0x190000, new Uint8Array(4096).fill(255)], [0x1c0000, new Uint8Array(4096).fill(255)]), { run } = lab('own-flash.bin', ['later.bin', later])
    const result = run('firmware.compare', { a: 'EV-001', b: 'EV-002' })
    expect(result.partitions.filter(part => part.change !== 'same').map(part => [part.name, part.change])).toEqual([['otadata', 'content'], ['storage', 'content'], ['$Unreferenced-1', 'only in A']])
    expect(result.fields.filter(field => !field.same).map(field => [field.name, field.a, field.b])).toEqual([['Selected application', 'ota_1', 'ota_0'], ['OTA sequence', 2, 1]])
    expect(result.onlyA.list.some(item => item.value.includes('test.greenhouse.example') && item.where === '$Unreferenced-1')).toBe(true)
    expect(result.onlyB.list).toEqual([])
    expect(() => run('firmware.compare', { a: 'EV-001', b: 'EV-001:/ota_0' })).toThrow(/two ESP32 flash dumps/)
  })

  it('stays small when everything differs', () => {
    const noise = seed => { const out = sample('esptool-c3.bin').slice(); let state = seed; for (let i = 400; i < 70000; i += 40) { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; out[i] = state >>> 24 } return out }, { run } = lab(['a.bin', noise(1)], ['b.bin', noise(2)])
    const result = run('firmware.compare', { a: 'EV-001', b: 'EV-002' })
    expect([result.ranges.length, result.moreRanges]).toEqual([200, true])
    expect(result.onlyA.list.length).toBeLessThanOrEqual(300)
  })
})

describe('damaged input', () => {
  const flash = sample('own-flash.bin')
  const readAll = type => bytes => { for (const entry of openBytes(bytes, 'x', type).opened?.entries ?? []) try { entry.read() } catch (error) { if (!(error instanceof FormatError)) throw error } }
  const inputs = {
    'esp-flash': flash.slice(0, 0x10000), 'esp-app': sample('esptool-c3.bin').slice(0, 20000), littlefs: flash.slice(0x190000, 0x1a4000), uimage: sample('own-rootfs.img'), 'esp-nvs': flash.slice(0x9000, 0xc000), 'esp-otadata': flash.slice(0xe000, 0x10000), 'uboot-env': sample('env-pair.bin'), 'esp-uart': sample('own-uart.log').slice(0, 6000),
  }
  for (const [type, bytes] of Object.entries(inputs)) {
    it(`never breaks the ${type} code`, () => {
      if (firmware.openers[type]) expect(damageReport(readAll(type), bytes, { rounds: 60 })).toEqual([])
      if (firmware.readers[type]) expect(damageReport(firmware.readers[type], bytes, { rounds: 60 })).toEqual([])
    })
  }
  it('never breaks the operations', () => {
    const uart = bytes => lab(['x.log', bytes]).run('firmware.uart', { ref: 'EV-001' }), app = inputs['esp-app']
    expect(damageReport(uart, sample('own-uart.log').slice(0, 6000), { rounds: 40 })).toEqual([])
    expect(damageReport(bytes => lab(['a.bin', bytes], ['b.bin', app]).run('firmware.compare', { a: 'EV-001', b: 'EV-002' }), app, { rounds: 30 })).toEqual([])
  })
})

it('labels its samples and names the tools behind them', () => {
  expect(golden.note).toMatch(/Synthetic teaching data/)
  expect(golden.tools).toMatchObject({ esptool: '5.7.0', 'gen_esp32part.py': expect.stringContaining('ESP-IDF v5.3.1') })
})
