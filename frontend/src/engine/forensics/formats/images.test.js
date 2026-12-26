import { readFileSync } from 'node:fs'
import { gunzipSync, deflateSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import images from './images.js'
import { concat, encode, equal, indexOf, text, unhex } from '../bytes.js'
import { adler32, crc32c } from '../checksum.js'
import { createState, dispatch } from '../dispatch.js'
import { EvidenceStore } from '../evidence.js'
import { digests, sha256Hex } from '../hash.js'
import { LIMITS } from '../limits.js'
import { records } from '../records.js'
import { createVfs, list, openBytes, resolve, walk } from '../vfs.js'
import { headerDate, readEwf } from './images-ewf.js'
import { readDescriptor, readVmdk } from './images-vmdk.js'
import { readVhdx } from './images-vhdx.js'
import { damageReport } from './robustness.js'

const dir = new URL('../../../../../scripts/forensics_cases/golden/images/', import.meta.url), golden = JSON.parse(readFileSync(new URL('golden.json', dir), 'utf8')), files = new Map()
/** The bytes of a sample, unpacked once. Tests that change bytes work on `copy(name)`. */
function sample(name) {
  if (!files.has(name)) { const { file, sha256 } = golden.samples[name], raw = readFileSync(new URL(file, dir)), bytes = new Uint8Array(file.endsWith('.gz') ? gunzipSync(raw) : raw); expect(sha256Hex(bytes)).toBe(sha256); files.set(name, bytes) }
  return files.get(name)
}
const copy = name => sample(name).slice(), named = pattern => Object.entries(golden.samples).filter(([name]) => pattern.test(name)), media = name => golden.media[golden.samples[name].content]
/** An open case with a working copy of every given item: a sample name, or `[name, bytes]`. */
function lab(...items) {
  const store = new EvidenceStore('test')
  items.forEach((item, i) => { const [name, bytes] = Array.isArray(item) ? item : [item, sample(item)], id = `EV-00${i + 1}`; store.load({ id, name }, bytes); store.makeCopy(id) })
  const state = { ...createState(), store, vfs: createVfs(store) }
  return { state, run: (op, args) => structuredClone(dispatch(state, op, args)) }
}
const patched = (bytes, offset, values) => { const out = bytes.slice(); out.set(values, offset); return out }
const le32 = value => Uint8Array.of(value & 255, (value >>> 8) & 255, (value >>> 16) & 255, value >>> 24), le64 = value => concat([le32(value % 2 ** 32), le32(Math.floor(value / 2 ** 32))])
const summed = body => concat([body, le32(adler32(body))])

/** Rebuilds an E01 from `[type, body]` sections. A body may be a function of the offset where its section starts. */
function ewf(sections, segment = 1) {
  const parts = [Uint8Array.of(0x45, 0x56, 0x46, 9, 13, 10, 255, 0, 1, segment, 0, 0, 0)]
  let at = 13
  for (const [type, content] of sections) {
    const body = typeof content === 'function' ? content(at) : content, last = type === 'done' || type === 'next', head = new Uint8Array(72)
    head.set(encode(type)); head.set(le64(last ? at : at + 76 + body.length), 16); head.set(le64(last ? 0 : 76 + body.length), 24)
    parts.push(summed(head), body); at += 76 + body.length
  }
  return concat(parts)
}
/** Sections of a small image: 8 sectors per chunk, every chunk compressed or stored, one table group per list of chunks. */
function parts(raw, groups, { chunks = Math.ceil(raw.length / 4096), sectors = raw.length / 512 } = {}) {
  const volume = new Uint8Array(1048), out = []
  volume[0] = 1; volume.set(le32(chunks), 4); volume.set(le32(8), 8); volume.set(le32(512), 12); volume.set(le64(sectors), 16); volume[36] = 1
  out.push(['volume', summed(volume)])
  for (const group of groups) {
    const packed = group.map(index => { const data = raw.subarray(index * 4096, index * 4096 + 4096); return index % 2 ? [0, summed(data)] : [0x80000000, new Uint8Array(deflateSync(data))] })
    let start = 0
    out.push(['sectors', at => { start = at; return concat(packed.map(([, data]) => data)) }])
    const table = () => { let offset = 76; const head = new Uint8Array(20); head.set(le32(packed.length)); head.set(le64(start), 8); return concat([summed(head), summed(concat(packed.map(([flag, data]) => { const entry = le32((offset | flag) >>> 0); offset += data.length; return entry })))]) }
    out.push(['table', table], ['table2', table])
  }
  const { md5 } = digests(raw)
  return [...out, ['hash', summed(concat([unhex(md5), new Uint8Array(16)]))], ['done', new Uint8Array(0)]]
}

describe('E01 agrees with libewf', () => {
  const HEADER = { case_number: 'Case number', evidence_number: 'Evidence number', description: 'Description', examiner_name: 'Examiner', notes: 'Notes', model: 'Device model', serial_number: 'Device serial number', acquiry_operating_system: 'Acquisition system', acquiry_software_version: 'Acquisition software' }
  for (const [name, { readings }] of named(/01$/)) it(name, () => {
    const { info, extra: { image }, warnings } = openBytes(sample(name), name).opened, expected = readings.libewf
    for (const [key, label] of Object.entries(HEADER)) expect(info[label]).toBe(expected.header[key])
    for (const [key, label] of [['acquiry_date', 'Acquisition date'], ['system_date', 'System date']]) expect(info[label].replace(/Z$| \(local time, zone not stored\)$/, '')).toBe(new Date(`${expected.header[key].replace(/ UTC$/, '')} UTC`).toISOString().slice(0, 19))
    expect([info['Media size'], info['Sector size'], info['Chunk size']]).toEqual([expected.mediaSize, expected.sectorSize, expected.chunkSize])
    expect([info['Stored MD5'], info['Stored SHA-1']]).toEqual([expected.hashes.MD5 ?? 'none', expected.hashes.SHA1 ?? 'none'])
    if (name === 'own-damaged.E01') return
    expect(sha256Hex(image.media)).toBe(expected.sha256)
    expect(expected.sha256).toBe(media(name).sha256)
    expect(info['Stored hash matches']).toBe(readings.ewfverify.success ? 'yes' : 'no')
    expect(warnings).toEqual(readings.ewfverify.success ? [] : ['The stored media hash does not match the decoded image'])
  })
  it('reports the same damage as ewfverify and keeps the bytes that can be unpacked', () => {
    const { run } = lab('own-damaged.E01'), result = run('image.verify', { ref: 'EV-001' }), { ewfverify } = golden.samples['own-damaged.E01'].readings
    expect(result.calculated).toMatchObject({ md5: ewfverify.calculated.MD5, sha1: ewfverify.calculated.SHA1 })
    expect(result.match).toBe(false)
    const sectors = result.chunks.damaged.map(item => [item.sector, item.sector + item.sectors - 1])
    expect(sectors).toEqual([[0, 63], [64, 127], [192, 199]])
    expect(ewfverify.damagedSectors).toEqual([[0, 127], [192, 199]])
    expect(result.chunks).toMatchObject({ name: 'chunk', size: 32768, total: 4, damagedCount: 3, more: false })
    expect(result.chunks.damaged.map(item => [item.index, item.compressed, item.kept, item.problem.split(' (')[0]])).toEqual([[0, true, true, 'its checksum does not match its content'], [1, false, true, 'its checksum does not match its content'], [3, true, false, 'it cannot be decompressed']])
    for (const item of result.chunks.damaged) expect(item.fileOffset + item.storedBytes).toBeLessThanOrEqual(sample('own-damaged.E01').length)
    expect(result.readErrors).toEqual([{ sector: 130, sectors: 8 }, { sector: 150, sectors: 1 }])
    expect(result.warnings.join(' ')).toMatch(/3 of 4 chunks are damaged.*could not read 9 sectors/s)
  })
})

describe('E01 content and header fields', () => {
  it('shows the files inside, the decoded medium and both header times', () => {
    const { state, run } = lab('own.E01'), view = run('fs.list', { ref: 'EV-001' })
    expect(view.label).toBe('E01 evidence file: tar archive')
    expect(view.entries.map(entry => entry.path)).toEqual(['/readme.txt', '/logs/backup.log', '/$Image', '/logs'])
    expect(text(resolve(state.vfs, 'EV-001:/readme.txt').bytes())).toBe('Decoded from an evidence container.\n')
    expect(run('fs.hash', { ref: 'EV-001:/$Image' })).toMatchObject(media('own.E01'))
    expect(view.info).toMatchObject({ 'Acquisition date': '2026-03-02T03:41:00Z', 'Acquisition date in the old header': '2026-03-02T10:41:00 (local time, zone not stored)', 'UTC offset of the acquisition computer': '+07:00 (difference between the two headers)', 'Media type': 'fixed disk, physical device, write blocker used', Chunks: 4, Compression: 'fast', 'Damaged chunks': 0, 'Stored hash matches': 'yes', Content: 'tar archive' })
    expect(run('fs.stat', { ref: 'EV-001' })).toMatchObject({ kind: { type: 'e01', mismatch: false }, views: ['image', 'layout'], container: { type: 'e01', entries: 3 }, problem: null })
    // The files are listed once: `/$Image` is a plain file for the tree, although its bytes are an archive.
    expect(run('fs.stat', { ref: 'EV-001:/$Image' })).toMatchObject({ kind: { type: 'tar' }, container: null, entry: { completeness: 'complete' } })
    expect(view.entries.find(entry => entry.path === '/$Image').open).toBeUndefined()
  })
  it('hands the decoded bytes on once, under the name without its extension', () => {
    const open = vi.fn(() => null), opened = images.openers.e01(sample('own.E01'), 'case/disk.E01', { open })
    expect(open).toHaveBeenCalledTimes(1)
    expect(sha256Hex(open.mock.calls[0][0])).toBe(media('own.E01').sha256)
    expect(open.mock.calls[0][1]).toBe('disk')
    expect(opened.entries.map(entry => entry.path)).toEqual(['/$Image'])
    opened.entries[0].read().fill(0)
    expect(sha256Hex(opened.entries[0].read())).toBe(media('own.E01').sha256)
  })
  it('reads header dates as UTC seconds or as calendar text without a zone', () => {
    expect(headerDate('1772422860')).toMatchObject({ iso: '2026-03-02T03:41:00Z', zone: 'utc' })
    expect(headerDate('2026 3 2 10 41 0')).toMatchObject({ iso: '2026-03-02T10:41:00', zone: 'local' })
    for (const value of ['', undefined, '2026 13 2 10 41 0', 'yesterday']) expect(headerDate(value)).toBeNull()
  })
  it('separates a wrong stored hash from damaged data', () => {
    const { run } = lab('own-wrong-hash.E01'), result = run('image.verify', { ref: 'EV-001' })
    expect(result).toMatchObject({ match: false, complete: true, calculated: { sha256: media('own-wrong-hash.E01').sha256 }, chunks: { damagedCount: 0 } })
    expect(result.results.map(item => [item.algorithm, item.stored, item.match])).toEqual([['MD5', '0f1e2d3c4b5a69788796a5b4c3d2e1f0', false], ['SHA-1', '00112233445566778899aabbccddeeff01234567', false]])
  })
})

describe('damaged and incomplete E01 files', () => {
  const raw = concat([encode('first chunk'.padEnd(4096, '.')), encode('second chunk'.padEnd(4096, '-')), encode('third chunk'.padEnd(4096, '+')), encode('fourth, short'.padEnd(1536, '*'))])
  it('reads several table groups and a short last chunk', () => {
    const image = readEwf(ewf(parts(raw, [[0, 1], [2, 3]])))
    expect(equal(image.media, raw)).toBe(true)
    expect([image.warnings, image.info['Stored hash matches'], image.info['Stored SHA-1']]).toEqual([[], 'yes', 'none'])
  })
  it('finds the chunks of a cut transfer without their table and never fills the gap', () => {
    const whole = ewf(parts(raw, [[0, 1, 2, 3]])), table = indexOf(whole, encode('table')), cut = readEwf(whole.slice(0, table + 10)), half = readEwf(whole.slice(0, table - 700))
    expect(equal(cut.media, raw)).toBe(true)
    expect(cut.info['Stored hash matches']).toBe('no hash is stored')
    expect(cut.warnings.join(' ')).toMatch(/cut short.*4 chunks of 4 were found by reading the data in order/)
    expect(half.media.length).toBe(12288)
    expect(equal(half.media, raw.subarray(0, 12288))).toBe(true)
    expect(half.complete).toBe(false)
    expect(half.warnings.join(' ')).toMatch(/Only the first 12 KiB of 13,824 bytes are in this file/)
    expect(() => readEwf(whole.slice(0, 60))).toThrow(/no readable volume section/)
  })
  it('checks no hash when chunks are missing', () => {
    const sections = parts(raw, [[0, 1, 2]], { chunks: 4 }), { run } = lab(['cut.E01', ewf(sections)]), result = run('image.verify', { ref: 'EV-001' })
    expect(result).toMatchObject({ complete: false, match: null, size: 12288, declaredSize: raw.length })
    expect(result.warnings.join(' ')).toMatch(/announces 4 chunks, but the tables list 3/)
    expect(result.notes.join(' ')).toMatch(/the stored hash cannot be checked/)
  })
  it('uses table2 when table is damaged, and the data section when volume is damaged', () => {
    const whole = sample('own.E01'), table = indexOf(whole, encode('table\0')), volume = indexOf(whole, encode('volume\0'))
    const noTable = readEwf(patched(whole, table + 76 + 24, [9, 9])), noVolume = readEwf(patched(whole, volume + 76 + 16, [1, 1, 1]))
    for (const image of [noTable, noVolume]) expect(sha256Hex(image.media)).toBe(media('own.E01').sha256)
    expect(noTable.warnings.join(' ')).toMatch(/table section at offset \d+ fails its checksum; table2 was used instead/)
    expect(noVolume.warnings.join(' ')).toMatch(/volume section fails its checksum; its copy was used instead/)
  })
  it('says that a set of segments is incomplete', () => {
    const sections = parts(raw, [[0, 1]], { chunks: 4 }).filter(([type]) => type !== 'hash' && type !== 'done'), first = readEwf(ewf([...sections, ['next', new Uint8Array(0)]])), second = openBytes(ewf(sections, 2), 'disk.E02').opened
    expect(first.media.length).toBe(8192)
    expect(first.info.Segment).toBe('1, more follow')
    expect(first.warnings.join(' ')).toMatch(/continues in the next segment file/)
    expect(second.entries).toEqual([])
    expect(second.warnings.join(' ')).toMatch(/starts in segment 1 and this is segment 2.*not decoded/)
    expect(() => lab(['disk.E02', ewf(sections, 2)]).run('image.verify', { ref: 'EV-001' })).toThrow(/cannot be decoded.*segment 2/)
  })
  it('refuses to decode more than the limit', () => {
    // Five listed chunks of 16 MiB: the file is small, the medium it announces is not.
    const [[, volume], ...rest] = parts(raw, [[0, 1, 2, 3, 3]], { chunks: 5 }), body = volume.slice(0, 1048)
    body.set(le32(32768), 8); body.set(le64(2 ** 30), 16)
    const image = readEwf(ewf([['volume', summed(body)], ...rest]))
    expect(image.media === null).toBe(true)
    expect(image.problem).toBe('The image holds 80 MiB; this workbench decodes at most 64 MiB')
    expect(LIMITS.inflatedBytes).toBe(64 * 2 ** 20)
  })
})

describe('VMDK agrees with libvmdk, dissect and qemu-img', () => {
  const chain = name => golden.samples[name].parent ? [name, ...chain(golden.samples[name].parent)] : [name]
  for (const [name, { readings, parent }] of named(/\.vmdk$/).filter(([, entry]) => entry.readings.libvmdk)) it(name, () => {
    const { state, run } = lab(...chain(name)), { info, warnings } = list(state.vfs, 'EV-001'), expected = readings.libvmdk
    expect(info).toMatchObject({ 'Media size': expected.mediaSize, 'Content ID (CID)': expected.contentId, 'Parent content ID': expected.parentContentId === 'ffffffff' ? 'none' : expected.parentContentId, 'Snapshot delta': parent ? 'yes' : 'no', 'Closed cleanly': 'yes' })
    expect(info['Parent file'] ?? null).toBe(expected.parentFile)
    expect(run('image.map', { ref: 'EV-001' }).runs.map(({ offset, length, source, fileOffset }) => [offset, length, source, fileOffset])).toEqual(readings['qemu-img'].map)
    if (!parent) { expect(warnings).toEqual([]); expect(run('fs.hash', { ref: 'EV-001:/$Image' }).sha256).toBe(media(name).sha256); return }
    // Overlay from the oldest delta to the newest: the merged disk carries the content ID that the next delta asks for.
    let base = `EV-00${chain(name).length}`
    for (let i = chain(name).length - 1; i >= 1; i--) { const merged = run('image.overlay', { refs: [`EV-00${i}`, base] }); expect(merged).toMatchObject({ link: 'match', warnings: [] }); base = merged.id }
    expect(run('fs.hash', { ref: base }).sha256).toBe(media(name).sha256)
    for (const tool of ['libvmdk', 'dissect.hypervisor', 'qemu-img']) if (!readings[tool].difference) expect(readings[tool].sha256).toBe(media(name).sha256)
  })
  it('opens the files of a base disk, but not those of a delta', () => {
    const { state, run } = lab('own-base.vmdk', 'own-delta.vmdk')
    expect(run('fs.text', { ref: 'EV-001:/invoices/8841.txt' }).text).toBe('Invoice 8841: open\n')
    const delta = list(state.vfs, 'EV-002')
    expect(delta.entries.map(entry => entry.path)).toEqual(['/$Image'])
    expect(delta.entries[0].completeness).toMatch(/^3,840 KiB of 4 MiB are not in this file and read as zero: sectors 0-383, 512-1919, 2176-4095, 4224-8191$/)
    expect(delta.warnings.join(' ')).toMatch(/snapshot delta.*only in the parent "own-base.vmdk"/)
    expect(delta.info).toMatchObject({ 'Grain size': 65536, 'Grains in this file': 4, 'Grains only in the parent': 60, 'Parent ranges': 'sectors 0-383, 512-1919, 2176-4095, 4224-8191' })
    const open = vi.fn(() => null)
    images.openers.vmdk(sample('own-delta.vmdk'), 'own-delta.vmdk', { open })
    expect(open).not.toHaveBeenCalled()
  })
})

describe('VMDK options and damage', () => {
  const base = () => copy('own-base.vmdk')
  const swap = (bytes, from, to) => patched(bytes, indexOf(bytes, encode(from)), encode(to.padEnd(from.length, ' ')))
  it('names compressed, encrypted and unknown variants instead of decoding them', () => {
    const cases = [
      [sample('qemu-stream.vmdk'), /compressed grains \(stream-optimized\).*does not support/], [patched(base(), 77, [1, 0]), /compressed grains/], [patched(base(), 4, le32(4)), /Version 4 .* not supported/],
      [swap(base(), 'ddb.uuid = "', 'encryption.keySafe = "v'), /encrypted/], [swap(base(), 'ddb.uuid = "60 00 C2', 'ddb.iofilters = "vmwarevmcrypt"'), /encrypted/], [patched(base(), 20, le64(3)), /grains of 3 sectors/], [patched(base(), 12, le64(2 ** 40)), /decodes at most 64 MiB/],
    ]
    for (const [bytes, reason] of cases) {
      const { state, run } = lab(['disk.vmdk', bytes]), view = list(state.vfs, 'EV-001')
      expect(view.entries).toEqual([])
      expect(view.warnings.join(' ')).toMatch(reason)
      for (const op of ['image.verify', 'image.map']) expect(() => run(op, { ref: 'EV-001' })).toThrow(reason)
    }
  })
  it('warns about an unclean disk, a text-mode copy and a missing descriptor', () => {
    expect(readVmdk(patched(base(), 72, [1])).warnings.join(' ')).toMatch(/not closed cleanly/)
    expect(readVmdk(patched(base(), 73, [13, 10])).warnings.join(' ')).toMatch(/copied in text mode/)
    const extent = readVmdk(patched(base(), 28, new Uint8Array(16)))
    expect(extent.warnings.join(' ')).toMatch(/no descriptor.*nothing says whether missing grains are empty/)
    expect(extent.runs.some(run => run.source === 'unknown')).toBe(true)
  })
  it('uses the second grain directory when the first one is lost, and reports tables that disagree', () => {
    const bytes = base(), gd = new DataView(bytes.buffer).getUint32(56, true) * 512, table = new DataView(bytes.buffer).getUint32(gd, true) * 512
    const lost = readVmdk(patched(bytes, 56, le64(2 ** 30))), differ = readVmdk(patched(bytes, table, le32(0)))
    expect(sha256Hex(lost.media)).toBe(media('own-base.vmdk').sha256)
    expect(lost.warnings).toEqual(['The grain directory lies outside the file'])
    expect(differ.warnings.join(' ')).toMatch(/two copies of the grain tables disagree on 1 grain \(first: grain 0\)/)
    expect(() => readVmdk(patched(patched(bytes, 56, le64(2 ** 30)), 48, le64(2 ** 30)))).toThrow(/no grain can be located/)
  })
  it('marks grains behind the end of a cut file', () => {
    const { run } = lab(['cut.vmdk', sample('own-base.vmdk').slice(0, 65536 * 2 + 1000)]), result = run('image.verify', { ref: 'EV-001' })
    expect(result.chunks.damaged[0]).toMatchObject({ index: 3, sector: 384, sectors: 128, fileOffset: 131072, storedBytes: 1000, kept: true })
    expect(result.chunks.damaged.slice(1).every(item => !item.kept && /beyond the end/.test(item.problem))).toBe(true)
    expect(result).toMatchObject({ match: null, results: [] })
  })
  it('reads descriptors without quotes, with other spacing and in Windows-1252', () => {
    const value = readDescriptor(concat([encode('# Disk DescriptorFile\r\nversion=1\r\ncid = 0a1b2c3d\r\nparentCID=ffffffff\r\ncreateType = twoGbMaxExtentSparse\r\nRW 4192256 SPARSE "B'), Uint8Array.of(0xfc), encode('ro-s001.vmdk"\r\nRW 100 FLAT "x.vmdk" 0\r\n#DDB\r\nddb.adapterType = "ide"\r\n\0rest="1"')]))
    expect([value.get('CID'), value.get('createtype'), value.get('ddb.adapterType'), value.get('rest')]).toEqual(['0a1b2c3d', 'twoGbMaxExtentSparse', 'ide', null])
    expect(value.extents.map(({ sectors, type, name }) => [sectors, type, name])).toEqual([[4192256, 'SPARSE', 'Büro-s001.vmdk'], [100, 'FLAT', 'x.vmdk']])
  })
})

/** Changes one VHDX header and corrects its CRC-32C, as a real program would. */
function header(bytes, place, offset, values) {
  const at = place * 65536, out = patched(bytes, at + offset, values)
  out.set(new Uint8Array(4), at + 4)
  out.set(le32(crc32c(out.subarray(at, at + 4096))), at + 4)
  return out
}
describe('VHDX agrees with libvhdi, dissect and qemu-img', () => {
  for (const [name, { readings, parent }] of named(/vhdx$/)) it(name, () => {
    const { state, run } = lab(name, ...(parent ? [parent] : [])), { info, warnings, entries } = list(state.vfs, 'EV-001'), expected = readings.libvhdi, dissect = readings['dissect.hypervisor']
    expect(info).toMatchObject({ 'Disk type': expected.diskType, 'Media size': expected.mediaSize, 'Sector size': expected.sectorSize, 'Data write ID': expected.dataWriteId, 'Block size': dissect.blockSize, 'Virtual disk ID (page 83)': dissect.diskId, 'Write log': 'empty' })
    expect(info['Parent data write ID'] ?? null).toBe(expected.parentDataWriteId)
    expect([expected.sha256, dissect.sha256]).toEqual([media(name).sha256, media(name).sha256])
    if (!parent) {
      expect(warnings).toEqual([])
      expect(entries.map(entry => entry.path)).toContain('/invoices/8841.txt')
      expect(run('fs.hash', { ref: 'EV-001:/$Image' }).sha256).toBe(media(name).sha256)
      return
    }
    const merged = run('image.overlay', { refs: ['EV-001', 'EV-002'] })
    expect(merged).toMatchObject({ link: 'match', expected: expected.parentDataWriteId, sha256: media(name).sha256, warnings: [] })
    expect(info).toMatchObject({ 'Blocks partly in this file': 3, 'Blocks only in the parent': 1, 'Parent file': '.\\own-dynamic.vhdx' })
    expect(run('image.map', { ref: 'EV-001', source: 'stored' }).runs.every(row => row.sectors % 8 === 0)).toBe(true)
  })
  it('leaves empty blocks out of a dynamic disk', () => {
    const { run } = lab('own-dynamic.vhdx'), map = run('image.map', { ref: 'EV-001' })
    expect(map.totals).toEqual({ stored: { bytes: 3 * 2 ** 20, ranges: 2 }, zero: { bytes: 2 ** 20, ranges: 1 } })
    expect(run('fs.list', { ref: 'EV-001' }).info).toMatchObject({ Creator: 'VoltQuest writer', 'Blocks in this file': 3, 'Blocks never written': 1, 'Header in use': 'header 2, sequence number 7', 'Other header': 'header 1, sequence number 6' })
  })
})

describe('VHDX state and damage', () => {
  const disk = 'own-dynamic.vhdx', META = 2 * 2 ** 20, BAT = 3 * 2 ** 20
  it('warns that a log in use was not applied', () => {
    const id = unhex('00112233445566778899aabbccddeeff'), used = header(sample(disk), 2, 48, id), log = 2 ** 20
    for (const at of [log, log + 4096]) { used.set(encode('loge'), at); used.set(id, at + 32) }
    used.set(encode('loge'), log + 8192) // an older entry with another log ID
    const { state } = lab(['live.vhdx', used]), view = list(state.vfs, 'EV-001')
    expect(view.info['Write log']).toBe('in use, 2 entries not applied')
    expect(view.warnings.join(' ')).toMatch(/write log is not empty.*2 log entries.*does not apply the log/)
    expect(view.entries.find(entry => entry.path === '/$Image').completeness).toBe('complete, but the write log was not applied')
  })
  it('chooses the intact header with the higher sequence number', () => {
    const damaged = readVhdx(patched(sample(disk), 2 * 65536 + 20, [1, 2, 3])), newer = readVhdx(header(sample(disk), 1, 8, le64(9))), both = readVhdx(patched(patched(sample(disk), 2 * 65536 + 20, [1]), 65536 + 20, [1]))
    expect(damaged.info).toMatchObject({ 'Header in use': 'header 1, sequence number 6', 'Other header': 'header 2, sequence number 7 (damaged)' })
    expect(damaged.warnings).toEqual(['Header 2 fails its checksum'])
    expect(newer.info['Header in use']).toBe('header 1, sequence number 9')
    expect(both.warnings.join(' ')).toMatch(/No header is intact/)
    for (const image of [damaged, newer, both]) expect(sha256Hex(image.media)).toBe(media(disk).sha256)
    expect(readVhdx(header(sample(disk), 1, 8, le64(7))).warnings.join(' ')).toMatch(/same sequence number/)
  })
  it('uses the second region table and refuses unknown required features', () => {
    const second = readVhdx(patched(sample(disk), 3 * 65536 + 40, [1])), unknown = readVhdx(patched(sample(disk), META + 32 + 4 * 32, [1, 2, 3]))
    expect(second.warnings).toEqual(['The first region table is damaged; the second one was used'])
    expect(readVhdx(patched(sample(disk), 4 * 65536 + 40, [1])).warnings).toEqual(['The second region table is damaged; the first one was used'])
    expect(sha256Hex(second.media)).toBe(media(disk).sha256)
    expect(unknown.problem).toMatch(/requires a feature that this parser does not know \(cd030201-445d/)
    expect(unknown.media).toBeNull()
    expect(() => readVhdx(patched(patched(sample(disk), 3 * 65536, [0]), 4 * 65536, [0]))).toThrow(/Both region tables/)
  })
  it('reports blocks that are cut off, released or have an impossible state', () => {
    const cut = readVhdx(sample(disk).slice(0, 5 * 2 ** 20 + 5000)), released = readVhdx(patched(sample(disk), BAT, [3])), odd = readVhdx(patched(sample(disk), BAT, [5])), partial = readVhdx(patched(sample(disk), BAT, [7]))
    expect(cut.damaged.map(item => [item.index, item.storedBytes, item.kept])).toEqual([[1, 5000, true], [3, 0, false]])
    expect(released.warnings.join(' ')).toMatch(/1 block was released by the guest/)
    for (const image of [odd, partial]) expect(image.damaged[0].problem).toMatch(/state [57], which is not valid/)
    const delta = readVhdx(patched(sample('own-delta.avhdx'), BAT + 4096 * 8, [0]))
    expect(delta.damaged.map(item => item.problem)).toEqual(Array(3).fill('its sector bitmap is missing'))
    expect(readVhdx(patched(sample(disk), BAT, new Uint8Array(8).fill(0xfe))).damaged[0].problem).toMatch(/beyond the end of the file/)
  })
})

describe('comparing and merging snapshots', () => {
  it('lists changed ranges in bytes and sectors', () => {
    const { run } = lab('own-base.vmdk', 'own-delta.vmdk', 'own-dynamic.vhdx'), merged = run('image.overlay', { refs: ['EV-002', 'EV-001'] })
    expect(merged).toMatchObject({ id: 'DV-001', parent: 'EV-002', name: 'own-delta-merged.raw', method: 'Snapshot delta applied to its parent', size: 4194304, sha256: golden.media.after.sha256, sources: { delta: 262144, zero: 0, parent: 3932160 } })
    const result = run('image.compare', { refs: ['EV-001', merged.id] })
    expect(result.ranges.map(({ sector, sectors, change }) => [sector, sectors, change])).toEqual([[390, 1, 'changed'], [1921, 135, 'cleared'], [4136, 1, 'written']])
    expect(result.ranges[0]).toEqual({ offset: 199680, length: 512, sector: 390, sectors: 1, changedBytes: 7, change: 'changed' })
    expect(result).toMatchObject({ identical: false, changedSectors: 137, total: 3, more: false, unknownBytes: 0, size: 4194304, sectors: 8192, notes: [] })
    expect(run('image.compare', { refs: ['EV-001', merged.id], limit: 1 })).toMatchObject({ total: 3, more: true, ranges: [{ sector: 390 }], notes: ['Only the first 1 of 3 changed ranges are listed'] })
    expect(run('image.compare', { refs: ['EV-001', 'EV-003:/$Image'] })).toMatchObject({ identical: true, changedBytes: 0, ranges: [] })
    expect(run('image.compare', { refs: ['EV-001', merged.id], sectorSize: 4096 }).ranges.map(({ sector, sectors }) => [sector, sectors])).toEqual([[48, 1], [240, 17], [517, 1]])
  })
  it('leaves out what a delta does not hold, also in a raw copy of it', () => {
    const { run } = lab('own-base.vmdk', 'own-delta.vmdk'), copyOf = run('fs.extract', { ref: 'EV-002:/$Image' })
    for (const ref of ['EV-002', 'EV-002:/$Image', copyOf.id]) {
      const result = run('image.compare', { refs: ['EV-001', ref] })
      expect(result).toMatchObject({ identical: false, unknownBytes: 3932160, total: 3, changedSectors: 137 })
      expect(result.notes[0]).toMatch(/3,840 KiB were not compared.*Overlay a snapshot delta on its parent first/)
      expect(run('image.verify', { ref }).notes.join(' ')).toMatch(/3,840 KiB are not in this file and were hashed as zeros/)
    }
    expect(() => run('image.overlay', { refs: ['EV-002', copyOf.id] })).toThrow(/does not hold a whole disk either: 3,840 KiB are missing/)
  })
  it('refuses a parent with another content ID unless it is forced', () => {
    const { run } = lab('own-delta2.vmdk', 'own-base.vmdk', 'own-delta.vmdk', ['before.raw', resolve(lab('own-base.vmdk').state.vfs, 'EV-001:/$Image').bytes()], 'own.E01')
    expect(() => run('image.overlay', { refs: ['EV-001', 'EV-002'] })).toThrow(/made for a parent with the ID 09de1ce0, but EV-002 has 8ac0d8d9.*nothing was written/)
    expect(run('evidence.list', {}).derived).toEqual([])
    const forced = run('image.overlay', { refs: ['EV-001', 'EV-002'], force: true })
    expect(forced).toMatchObject({ link: 'mismatch', method: 'Snapshot delta applied to its parent; content IDs do not match' })
    expect(forced.warnings.join(' ')).toMatch(/may be a disk state that never existed/)
    expect(run('image.map', { ref: forced.id })).toMatchObject({ format: 'raw', id: null, totals: { stored: { bytes: 4194304, ranges: 1 } } })
    expect(run('image.overlay', { refs: ['EV-003', 'EV-004'] })).toMatchObject({ link: 'unknown', sha256: golden.media.after.sha256, warnings: ['EV-004 carries no content ID, so nothing proves that these two belong together'] })
    expect(() => run('image.overlay', { refs: ['EV-002', 'EV-004'] })).toThrow(/not a snapshot delta/)
    expect(() => run('image.overlay', { refs: ['EV-003', 'EV-005'] })).toThrow(/4 MiB, but EV-005 holds 100 KiB/)
    expect(() => run('image.compare', { refs: ['EV-002', 'EV-005'] })).toThrow(/different sizes/)
    expect(() => run('image.compare', { refs: ['EV-002'] })).toThrow(/two references/)
  })
  it('does not compare chunks that cannot be unpacked', () => {
    const { run } = lab('own.E01', 'own-damaged.E01')
    expect(run('image.compare', { refs: ['EV-001', 'EV-002'] })).toMatchObject({ changedBytes: 1, unknownBytes: 4096, ranges: [{ offset: 49152, change: 'changed' }] })
  })
  it('treats raw data as an image without a stored hash', () => {
    const { run } = lab(['disk.dd', encode('raw '.repeat(256))]), result = run('image.verify', { ref: 'EV-001' })
    expect(result).toMatchObject({ format: 'raw', match: null, results: [], chunks: null, sectors: 2 })
    expect(result.notes[0]).toMatch(/stores no hash.*acquisition record/)
  })
  it('decodes a file only once', () => {
    const opener = vi.spyOn(images.openers, 'vmdk'), { run } = lab('own-base.vmdk', 'own-delta.vmdk')
    for (const ref of ['EV-001', 'EV-001:/$Image']) { run('image.verify', { ref }); run('image.map', { ref }); run('fs.list', { ref: 'EV-001' }); run('fs.stat', { ref }) }
    run('image.compare', { refs: ['EV-001', 'EV-002'] }); run('image.overlay', { refs: ['EV-002', 'EV-001'] })
    expect(opener).toHaveBeenCalledTimes(2)
    opener.mockRestore()
  })
  it('opens a virtual disk inside an evidence file', () => {
    const vmdk = sample('own-delta2.vmdk'), { run } = lab(['disk.E01', ewf(parts(vmdk, [Array.from({ length: vmdk.length / 4096 }, (_, i) => i)]))]), view = run('fs.list', { ref: 'EV-001' })
    expect(view.label).toBe('E01 evidence file: VMware snapshot delta (sparse VMDK)')
    expect(view.entries.map(entry => [entry.path, entry.size])).toEqual([['/$Image-content', 4194304], ['/$Image', vmdk.length]])
    expect(view.info).toMatchObject({ 'Media size': vmdk.length, 'Media size (content)': 4194304, 'Parent file': 'own-delta.vmdk' })
    expect(run('fs.hash', { ref: 'EV-001:/$Image' }).sha256).toBe(golden.samples['own-delta2.vmdk'].sha256)
    // The delta inside is still known to be a delta, and so is a raw copy of its medium.
    const direct = lab('own-delta2.vmdk').run('image.map', { ref: 'EV-001' }), copied = run('fs.extract', { ref: 'EV-001:/$Image-content' })
    expect(direct.totals.parent.bytes).toBeGreaterThan(0)
    for (const ref of ['EV-001:/$Image-content', copied.id]) expect(run('image.map', { ref })).toMatchObject({ id: direct.id, parent: direct.parent, totals: direct.totals })
    expect(run('image.verify', { ref: 'EV-001:/$Image-content' }).notes.join(' ')).toMatch(/are not in this file and were hashed as zeros/)
  })
})

describe('references through a wrapper', () => {
  /** A tar archive with one file. */
  const tar = (name, data) => {
    const head = new Uint8Array(512), octal = (value, width) => encode(value.toString(8).padStart(width, '0'))
    head.set(encode(name)); head.set(octal(0o644, 7), 100); head.set(octal(data.length, 11), 124); head.set(octal(0, 11), 136); head.set(encode('        0'), 148); head.set(encode('ustar\x0000'), 257)
    head.set(concat([octal(head.reduce((sum, byte) => sum + byte), 6), Uint8Array.of(0, 32)]), 148)
    return concat([head, data, new Uint8Array((512 - data.length % 512) % 512 + 1024)])
  }
  const raw = tar('inner.tar', tar('notes.txt', encode('Two levels down.\n')))
  /** A disk written by qemu-img, with `raw` in the place of its first stored range. */
  const disk = name => { const { offset, length, fileOffset } = openBytes(sample(name), name).opened.extra.image.runs[0], front = new Uint8Array(length); expect(offset).toBe(0); front.set(raw); return [name, patched(sample(name), fileOffset, front)] }
  const open = () => lab(['disk.raw', raw], ['disk.E01', ewf(parts(raw, [[0]]))], disk('qemu-base.vmdk'), disk('qemu-dynamic.vhdx')), ids = ['EV-001', 'EV-002', 'EV-003', 'EV-004']

  it('lead to the same nested file as in the raw image', () => {
    const { run } = open(), views = ids.map(id => {
      const ref = `${id}:/inner.tar:/notes.txt`, { ref: same, ...stat } = run('fs.stat', { ref }), { ref: again, ...hash } = run('fs.hash', { ref })
      expect([same, again]).toEqual([ref, ref])
      return { stat, hash, text: run('fs.text', { ref }).text, listed: run('fs.list', { ref: `${id}:/inner.tar` }).entries.map(entry => entry.ref.slice(id.length)) }
    })
    expect(views[0]).toMatchObject({ text: 'Two levels down.\n', hash: { size: 17, sha256: sha256Hex(encode('Two levels down.\n')) }, listed: [':/inner.tar:/notes.txt'] })
    for (const view of views.slice(1)) expect(view).toEqual(views[0])
  })
  it('keep the name of a file that is called like the medium', () => {
    const raw = tar('$Image', encode('A file of the evidence.\n')), { run } = lab(['disk.E01', ewf(parts(raw, [[0]]))])
    expect(run('fs.list', { ref: 'EV-001' }).entries.map(entry => entry.path)).toEqual(['/$Image', '/$Image-medium'])
    expect(run('fs.text', { ref: 'EV-001:/$Image' }).text).toBe('A file of the evidence.\n')
    expect(run('image.verify', { ref: 'EV-001:/$Image-medium' })).toMatchObject({ format: 'e01', match: true, size: raw.length })
    expect(run('image.verify', { ref: 'EV-001:/$Image' })).toMatchObject({ format: 'raw', match: null, size: 24 })
  })
  it('visit every file once, and the medium as one file', () => {
    const { state, run } = open()
    for (const id of ids) {
      const seen = [], wrapper = id === 'EV-001' ? [] : ['/$Image']
      walk(state.vfs, id, target => seen.push(target.ref))
      expect(seen).toEqual([`${id}:/inner.tar:/notes.txt`, ...wrapper.map(path => `${id}:${path}`)])
      expect(run('fs.hashAll', { ref: id }).rows.map(row => row.path)).toEqual(['/inner.tar', ...wrapper])
    }
  })
})

describe('VMware snapshot list', () => {
  const bytes = new Uint8Array(readFileSync(new URL('own.vmsd', dir)))
  it('reads names, times and frozen disks', () => {
    const { state } = lab(['reception.vmsd', bytes]), view = records(state.vfs, 'EV-001', { type: 'vmsd' })
    expect(view.rows.map(row => [row.ref, row.cells.Name, row.stamp.iso, row.cells['Frozen disk'], row.cells.Parent, row.cells.Current])).toEqual([
      ['EV-001#snapshot/1', 'Before "update" 4.2', '2026-03-02T01:15:30.250000Z', 'own-base.vmdk', '', ''], ['EV-001#snapshot/2', 'After the invoice run', '2026-03-03T16:05:00.000000Z', 'own-delta.vmdk', '1 (Before "update" 4.2)', 'yes'],
    ])
    expect(view.rows[0].cells.Description).toBe('Clean state | approved')
    // dissect reads the same dictionary syntax, but leaves the |xx escapes in place.
    const { dictionary } = golden.vmsd, field = (n, key) => dictionary[`snapshot${n}.${key}`].replace(/\|(..)/g, (_, code) => String.fromCharCode(parseInt(code, 16)))
    expect(view.rows.map(row => [row.cells.UID, row.cells.Name, row.cells.Description, row.cells['State file'], row.cells['Frozen disk']])).toEqual([0, 1].map(n => ['uid', 'displayname', 'description', 'filename', 'disk0.filename'].map(key => field(n, key))))
    expect([view.info, view.warnings]).toEqual([{ Snapshots: 2, 'Current snapshot': '2 (After the invoice run)', 'Last UID given out': '2' }, []])
  })
  it('notices a list with missing snapshots', () => {
    const cut = encode(text(bytes).split('\n').filter(line => !line.startsWith('snapshot0.')).join('\n'))
    expect(images.readers.vmsd(cut, {}).warnings).toEqual(['The file announces 2 snapshots but describes 1', 'Snapshot 2 names snapshot 1 as its parent, which is not in the list (deleted or consolidated)'])
    expect(() => images.readers.vmsd(encode('hello = "1"\n'), { name: 'x.vmsd' })).toThrow(/x.vmsd holds no VMware snapshot list/)
  })
})

describe('damaged input never breaks a reader', () => {
  const open = name => bytes => openBytes(bytes, name)
  for (const name of ['own.E01', 'ewfacquire-smart.s01', 'ewfacquire-encase7.E01']) it(name, () => expect(damageReport(open(name), sample(name))).toEqual([]))
  for (const name of ['own-base.vmdk', 'own-delta2.vmdk', 'qemu-stream.vmdk']) it(name, () => expect(damageReport(open(name), sample(name))).toEqual([]))
  it('the descriptor and tables of a VMDK', () => { const bytes = copy('own-delta.vmdk'), front = bytes.slice(0, 64 * 512); expect(damageReport(part => { bytes.set(front); bytes.set(part); return openBytes(bytes, 'x.vmdk') }, front, { rounds: 200 })).toEqual([]) })
  it('the vmsd reader', () => expect(damageReport(bytes => images.readers.vmsd(bytes, {}), new Uint8Array(readFileSync(new URL('own.vmsd', dir))))).toEqual([]))
  // Random damage to a VHDX hits empty space nearly always, so only the bytes that carry structure are changed.
  for (const name of ['own-dynamic.vhdx', 'own-delta.avhdx']) it(name, () => {
    const bytes = copy(name), areas = [[0, 64], [65536, 96], [131072, 96], [196608, 96], [262144, 96], [2097152, 256], [2162688, 400], [3145728, 48], [3145728 + 32760, 16]], structure = concat(areas.map(([at, length]) => bytes.slice(at, at + length)))
    const place = part => { let from = 0; for (const [at, length] of areas) { bytes.set(part.subarray(from, from + length), at); from += length } }
    expect(damageReport(part => { place(structure); place(part); return openBytes(bytes, name) }, structure)).toEqual([])
    place(structure)
    expect(damageReport(open(name), bytes, { rounds: 25 })).toEqual([])
  })
})
