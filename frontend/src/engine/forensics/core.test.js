// The byte-level foundation: reads that never leave the buffer, checksums, DEFLATE, hashes, times, references, file types.
import { describe, expect, it } from 'vitest'
import zlib from 'node:zlib'
import { createHash } from 'node:crypto'
import { FormatError, be16, be32, be64, concat, cstring, cstring16, encode, guid, hex, hexRows, indexOf, n64, safe, slice, text, text16, u16, u24, u32, u64, unhex } from './bytes.js'
import { adler32, crc32, crc32c } from './checksum.js'
import { compareHash, digests, entropy, entropyBlocks, normalizeHash } from './hash.js'
import { gunzip, inflateRaw, inflateZlib } from './inflate.js'
import { LIMITS } from './limits.js'
import { childRef, containerOf, evidenceOf, formatRef, parseRef, sourcesOf, recordRef, sameRef, within } from './refs.js'
import { EvidenceStore } from './evidence.js'
import { extensionOf, identify } from './signatures.js'
import { createVfs, resolve } from './vfs.js'
import { extractStrings, findIndicators } from './strings.js'
import { readCpio, readTar } from './tar.js'
import { fromClf, fromCocoa, fromCocoaNs, fromDos, fromFiletime, fromIso, fromRfc5322, fromSyslog, fromUnix, fromUnixMs, fromUnixNs, fromUnixUs, fromWebkit, inZone, interpretNumber, parseOffset, toUtc } from './time.js'
import { innerText, parseXml } from './xml.js'
import { readZip } from './zip.js'

const bytes = (...values) => Uint8Array.from(values)
const sample = Uint8Array.from({ length: 70000 }, (_, i) => (i * 7 + (i >> 5)) & 255)

describe('bytes', () => {
  it('reads both byte orders and refuses to read past the end', () => {
    const b = bytes(1, 2, 3, 4, 5, 6, 7, 8)
    expect([u16(b, 0), u24(b, 0), u32(b, 0), be16(b, 0), be32(b, 0)]).toEqual([0x0201, 0x030201, 0x04030201, 0x0102, 0x01020304])
    expect([u64(b, 0), be64(b, 0)]).toEqual([0x0807060504030201n, 0x0102030405060708n])
    for (const read of [() => u32(b, 5), () => u16(b, -1), () => u32(b, 1.5), () => slice(b, 4, 5)]) expect(read).toThrow(FormatError)
    expect(() => u32(b, 6)).toThrow(/offset 6 needs 4 bytes; only 8/)
  })

  it('never rounds a 64-bit value', () => {
    const large = bytes(255, 255, 255, 255, 255, 255, 255, 127)
    expect(u64(large, 0)).toBe(0x7fffffffffffffffn)
    expect(() => n64(large, 0, 'cluster count')).toThrow(/cluster count 9223372036854775807/)
    expect(safe(9007199254740991n)).toBe(Number.MAX_SAFE_INTEGER)
  })

  it('shows true file offsets in hex rows', () => {
    const rows = hexRows(bytes(0x41, 0x00, 0x7f, 0x20), 0x1f0, 2)
    expect(rows).toEqual([{ offset: 0x1f0, hex: ['41', '00'], ascii: 'A.' }, { offset: 0x1f2, hex: ['7f', '20'], ascii: '. ' }])
  })

  it('converts hex, text and GUIDs', () => {
    expect(hex(unhex('de:ad be-ef'))).toBe('deadbeef')
    expect(() => unhex('abc')).toThrow(FormatError)
    expect(guid(unhex('01140200 0000 0000 c000 000000000046'), 0)).toBe('00021401-0000-0000-c000-000000000046')
    expect(cstring(encode('name\0rest'), 0)).toBe('name')
    expect(cstring16(bytes(0x41, 0, 0x42, 0, 0, 0, 0x43, 0), 0)).toBe('AB')
    expect(text16(bytes(0xe9, 0))).toBe('é')
    expect(indexOf(encode('aab aab'), encode('aab'), 1)).toBe(4)
    expect(text(concat([encode('a'), encode('b')]))).toBe('ab')
  })
})

describe('checksums and compression', () => {
  it('matches published check values', () => {
    const digits = encode('123456789')
    expect([crc32(digits), crc32c(digits), adler32(digits)]).toEqual([0xcbf43926, 0xe3069283, 0x091e01de])
    expect(crc32(digits.subarray(4), crc32(digits.subarray(0, 4)))).toBe(0xcbf43926)
    expect(adler32(sample)).toBe(Number(BigInt.asUintN(32, BigInt(zlib.deflateSync(sample).readUInt32BE(zlib.deflateSync(sample).length - 4)))))
  })

  it.each([['stored', { level: 0 }], ['fixed codes', { strategy: zlib.constants.Z_FIXED }], ['dynamic codes', { level: 9 }]])('inflates %s blocks written by zlib', (_, options) => {
    expect(inflateRaw(zlib.deflateRawSync(sample, options)).data).toEqual(sample)
  })

  it('checks the gzip and zlib checksums and stops at its limit', () => {
    expect(inflateZlib(zlib.deflateSync(sample)).data).toEqual(sample)
    const packed = Uint8Array.from(zlib.gzipSync(sample))
    expect(gunzip(packed)).toMatchObject({ checksumOk: true })
    packed[packed.length - 6] ^= 1
    expect(gunzip(packed).checksumOk).toBe(false)
    expect(() => inflateRaw(zlib.deflateRawSync(sample), { max: 1000 })).toThrow(FormatError)
    expect(() => inflateRaw(zlib.deflateRawSync(sample).subarray(0, 40))).toThrow(FormatError)
  })
})

describe('hashes', () => {
  it('agrees with OpenSSL', () => {
    const expected = Object.fromEntries(['md5', 'sha1', 'sha256'].map(name => [name, createHash(name).update(sample).digest('hex')]))
    expect(digests(sample)).toEqual(expected)
  })
  it('compares only full values of the same algorithm', () => {
    const { md5, sha256 } = digests(encode('evidence'))
    expect(compareHash(`SHA256: ${sha256.toUpperCase()}`, sha256)).toEqual({ comparable: true, match: true, algorithm: 'SHA-256' })
    expect(compareHash(sha256, md5)).toMatchObject({ comparable: false, reason: 'SHA-256 cannot be compared with MD5' })
    expect(compareHash(sha256.slice(0, 16), sha256).comparable).toBe(false)
    expect(normalizeHash('not a hash')).toBeNull()
  })
  it('measures entropy from 0 to 8 bits', () => {
    expect(entropy(new Uint8Array(100))).toBe(0)
    expect(entropy(Uint8Array.from({ length: 256 }, (_, i) => i))).toBe(8)
    expect(entropyBlocks(new Uint8Array(2500), 1024).map(item => item.offset)).toEqual([0, 1024, 2048])
  })
})

describe('time', () => {
  it('decodes every stored unit to the same moment', () => {
    const iso = '2026-03-02T14:05:09Z', ms = Date.UTC(2026, 2, 2, 14, 5, 9), us = BigInt(ms) * 1000n
    const stamps = [fromUnix(ms / 1000), fromUnixMs(ms), fromUnixUs(us), fromUnixNs(us * 1000n), fromFiletime(us * 10n + 116444736000000000n), fromWebkit(us + 11644473600000000n), fromCocoa(ms / 1000 - 978307200), fromCocoaNs((us - 978307200000000n) * 1000n)]
    for (const stamp of stamps) { expect(stamp.ms, stamp.source).toBe(ms); expect(stamp.iso.replace(/\.0+Z$/, 'Z'), stamp.source).toBe(iso) }
    expect(fromFiletime(us * 10n + 116444736000000007n).iso).toBe('2026-03-02T14:05:09.0000007Z')
    for (const empty of [fromUnix(0), fromFiletime(0n), fromWebkit(0), fromCocoa(0), fromDos(0)]) expect(empty).toBeNull()
  })

  it('keeps local time local until a clock setting is known', () => {
    const dos = fromDos(((2026 - 1980) << 9) | (3 << 5) | 2, (21 << 11) | (5 << 5) | 4)
    expect(dos).toMatchObject({ iso: '2026-03-02T21:05:08', zone: 'local' })
    expect(toUtc(dos, {})).toBeNull()
    expect(toUtc(dos, { offsetMinutes: 420 }).iso).toBe('2026-03-02T14:05:08Z')
    // A device clock that runs 90 seconds ahead shows a later time than the true one.
    expect(toUtc(dos, { offsetMinutes: 420, skewSeconds: 90 })).toMatchObject({ iso: '2026-03-02T14:03:38Z', adjusted: true })
    expect(toUtc(fromUnix(1772460309), { offsetMinutes: 420 })).toMatchObject({ iso: '2026-03-02T14:05:09Z', adjusted: false })
  })

  it('reads log and mail dates with their offsets', () => {
    expect(fromClf('02/Mar/2026:21:05:09 +0700').iso).toBe('2026-03-02T14:05:09Z')
    expect(fromRfc5322('Mon, 2 Mar 2026 09:05:09 -0500 (EST)').iso).toBe('2026-03-02T14:05:09Z')
    expect(fromIso('2026-03-02 21:05:09.250 +07:00').ms).toBe(Date.UTC(2026, 2, 2, 14, 5, 9, 250))
    expect(fromIso('2026-03-02T21:05:09').zone).toBe('local')
    expect(fromSyslog('Mar  2 21:05:09', 2026)).toMatchObject({ iso: '2026-03-02T21:05:09', zone: 'local' })
    for (const wrong of ['2026-13-02T00:00:00Z', '2026-03-02', 'yesterday']) expect(fromIso(wrong)).toBeNull()
    expect(parseOffset('+25:00')).toBeNaN()
    expect(inZone(Date.UTC(2026, 2, 2, 20, 0, 0), 330)).toBe('2026-03-03 01:30:00 +05:30')
  })

  it('lists only plausible readings of a number', () => {
    expect(interpretNumber('1772460309').map(item => item.label)).toEqual(['Unix seconds'])
    expect(interpretNumber('134168907090000000').map(item => item.label)).toContain('Windows FILETIME')
    expect(interpretNumber('12')).toEqual([])
    expect(interpretNumber('0x10')).toEqual([])
  })
})

describe('references', () => {
  it('follows a derived file back to its evidence, also through a chain, and ends on a loop', () => {
    const origins = { 'DV-001': { parent: 'EV-001:/p2' }, 'DV-002': { parent: 'DV-001:/a.zip' }, 'DV-003': { parent: 'DV-003' } }
    expect(sourcesOf('DV-002:/b.log#L5', origins)).toEqual(['DV-002:/b.log#L5', 'DV-001:/a.zip:/b.log#L5', 'DV-001:/a.zip', 'EV-001:/p2:/a.zip:/b.log#L5', 'EV-001:/p2', 'EV-001:/p2:/a.zip'])
    expect([sourcesOf('EV-001#L1', origins), sourcesOf('DV-003', origins), sourcesOf('DV-009', origins), sourcesOf('DV-001', undefined)]).toEqual([['EV-001#L1'], ['DV-003'], ['DV-009'], ['DV-001']])
  })
  it('round-trips nested containers, records and metadata addresses', () => {
    for (const ref of ['EV-001', 'DV-002', 'EV-001:/p2:/Users/ana/notes.txt', 'EV-005#frame/12', 'EV-001:/a.zip:/b.log#L5', 'EV-003:/deleted.txt#41-2', 'EV-001:/folder/file#name.txt#L2']) expect(formatRef(parseRef(ref)), ref).toBe(ref)
    expect(parseRef('EV-003:/deleted.txt#41-2')).toMatchObject({ entry: '41-2', record: null })
    expect(parseRef('EV-003:/log.txt#L41')).toMatchObject({ entry: null, record: 'L41' })
    for (const wrong of ['EV-1', 'evidence', 'EV-001/x', 'EV-001#', '', null]) expect(parseRef(wrong), String(wrong)).toBeNull()
  })
  it('knows containment without confusing similar names', () => {
    expect(within('EV-001:/a/b.txt', 'EV-001:/a')).toBe(true)
    expect(within('EV-001:/ab.txt', 'EV-001:/a')).toBe(false)
    expect(within('EV-001:/a.zip:/x', 'EV-001:/a.zip')).toBe(true)
    expect(within('EV-001#L5', 'EV-001')).toBe(true)
    expect(within('EV-001', 'EV-001#L5')).toBe(false)
    expect(within('EV-0011', 'EV-001')).toBe(false)
    expect([containerOf('EV-005#frame/3'), evidenceOf('EV-005:/x'), childRef('EV-001', '/x', 7), recordRef('EV-001', 'L1')]).toEqual(['EV-005', 'EV-005', 'EV-001:/x#7', 'EV-001#L1'])
    expect(sameRef(' EV-001#L1', 'EV-001#L1')).toBe(true)
  })
})

describe('file identification', () => {
  it('decides by content and reports a name that claims something else', () => {
    const png = concat([bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), new Uint8Array(20)])
    expect(identify(png, 'invoice.pdf')).toMatchObject({ type: 'png', mismatch: true, expected: 'PDF document' })
    expect(identify(png, 'photo.png')).toMatchObject({ type: 'png', mismatch: false })
    expect(identify(png, 'photo.unknownext')).toMatchObject({ mismatch: false, expected: null })
    expect(identify(new Uint8Array(0), 'empty.txt').type).toBe('empty')
    // A Recycle Bin record keeps the extension of the deleted file, so the extension says nothing about it.
    expect(identify(concat([new Uint8Array([2]), new Uint8Array(27)]), '$Recycle.Bin/S-1-5-21/$I7QK2P9.docx')).toMatchObject({ type: 'recycle-info', mismatch: false })
    expect(identify(new Uint8Array(4096), '$Extend/$UsnJrnl:$J').type).toBe('usnjrnl')
    expect(identify(encode('SQLite format 3\0'), 'History').type).toBe('sqlite')
    expect(identify(encode('{"a":1}\n{"a":2}\n'), 'events.log').type).toBe('jsonl')
    expect(identify(encode('{"a":[1,2]}'), 'a.json').type).toBe('json')
    expect(identify(encode('From: a@x.test\nTo: b@x.test\nSubject: hi\n\ntext'), 'm.eml').type).toBe('eml')
    expect(identify(bytes(0, 1, 2, 3, 255, 254), 'x.bin').type).toBe('data')
    expect([extensionOf('/a/b.tar.GZ'), extensionOf('.bashrc'), extensionOf('noext')]).toEqual(['gz', '', ''])
  })
})

describe('strings', () => {
  it('finds ASCII and UTF-16 text at its offset', () => {
    const data = concat([bytes(1, 2), encode('hello'), bytes(0, 0), Uint8Array.from([...'wide'].flatMap(c => [c.charCodeAt(0), 0])), bytes(9, 200)])
    const { strings } = extractStrings(data, { min: 4, base: 0x100 })
    expect(strings).toContainEqual({ offset: 0x102, value: 'hello', encoding: 'ascii' })
    expect(strings.find(item => item.encoding === 'utf-16le')).toMatchObject({ offset: 0x109 })
  })
  it('groups indicators and keeps every place they occur', () => {
    const found = findIndicators([{ value: 'GET http://updates.example/a and 192.0.2.7', offset: 10 }, { value: '192.0.2.7', offset: 90 }])
    expect(found.find(item => item.kind === 'ip')).toMatchObject({ value: '192.0.2.7', offsets: [43, 90] })
    expect(found.find(item => item.kind === 'url').value).toBe('http://updates.example/a')
  })
  it('says when the list is cut', () => {
    const many = encode(Array.from({ length: LIMITS.strings + 5 }, (_, i) => `text${i}`).join('\0'))
    expect(extractStrings(many, { wide: false }).warnings[0]).toContain(String(LIMITS.strings))
  })
})

describe('XML', () => {
  it('reads elements, entities and CDATA and refuses broken input', () => {
    const root = parseXml('<?xml version="1.0"?><a x="1 &amp; 2"><b>t&#233;xt</b><c/><![CDATA[<raw>]]></a>')
    expect(root).toMatchObject({ name: 'a', attributes: { x: '1 & 2' } })
    expect(innerText(root)).toBe('<raw>téxt')
    for (const wrong of ['<a><b></a>', '<a>', 'text', '<a/><b/>', '<a x=1/>']) expect(() => parseXml(wrong), wrong).toThrow(FormatError)
  })
})

/** Minimal archives built by hand, so that one field at a time can be damaged. */
function tarMember(name, content, { type = '0', mtime = 1772460309 } = {}) {
  const head = new Uint8Array(512), put = (value, at) => head.set(encode(value), at)
  put(name, 0); put('0000644\0', 100); put('0001750\0', 108); put('0001750\0', 116); put(`${content.length.toString(8).padStart(11, '0')}\0`, 124); put(`${mtime.toString(8).padStart(11, '0')}\0`, 136); put('        ', 148); put(type, 156); put('ustar\0', 257); put('00', 263); put('ana', 265)
  put(`${head.reduce((sum, value) => sum + value, 0).toString(8).padStart(6, '0')}\0 `, 148)
  return concat([head, encode(content), new Uint8Array((512 - content.length % 512) % 512)])
}
describe('archives', () => {
  it('lists tar members with owner and time, and refuses a wrong checksum', () => {
    const data = concat([tarMember('etc/', '', { type: '5' }), tarMember('etc/hosts', '192.0.2.1 a\n'), new Uint8Array(1024)])
    const { entries } = readTar(data)
    expect(entries.map(entry => [entry.path, entry.dir, entry.size])).toEqual([['/etc', true, 0], ['/etc/hosts', false, 12]])
    expect(entries[1]).toMatchObject({ mode: 0o644, uid: 1000, owner: 'ana', times: { modified: { iso: '2026-03-02T14:05:09Z' } } })
    expect(text(entries[1].read())).toBe('192.0.2.1 a\n')
    data[513] ^= 1
    expect(() => readTar(data)).toThrow(/checksum/)
  })

  it('opens a member whose name contains a number sign', () => {
    const store = new EvidenceStore('test')
    store.load({ id: 'EV-001', name: 'notes.tar' }, concat([tarMember('draft#2.txt', 'second'), tarMember('plan', 'first'), new Uint8Array(1024)])); store.makeCopy('EV-001')
    const read = ref => { const target = resolve(createVfs(store), ref); return [target.name, text(target.bytes())] }
    expect(read('EV-001:/draft#2.txt')).toEqual(['draft#2.txt', 'second'])
    expect(read('EV-001:/plan')).toEqual(['plan', 'first'])
  })

  it('reads a cpio newc archive', () => {
    const member = (name, content, mode) => {
      const pad = part => concat([part, new Uint8Array((4 - part.length % 4) % 4)])
      const fields = [1, mode, 0, 0, 1, 1772460309, content.length, 0, 0, 0, 0, name.length + 1, 0]
      return concat([pad(encode(`070701${fields.map(value => value.toString(16).padStart(8, '0')).join('')}${name}\0`)), pad(encode(content))])
    }
    const { entries } = readCpio(concat([member('init', '#!/bin/sh\n', 0o100755), member('bin/sh', 'busybox', 0o120777), member('TRAILER!!!', '', 0)]))
    expect(entries).toMatchObject([{ path: '/init', type: 'file', mode: 0o755 }, { path: '/bin/sh', type: 'symlink', link: 'busybox' }])
  })

  it('checks the CRC-32 of a ZIP member before handing it out', () => {
    const content = encode('evidence evidence evidence'), packed = Uint8Array.from(zlib.deflateRawSync(content)), name = encode('a.txt')
    const le = (value, size) => Uint8Array.from({ length: size }, (_, i) => (value >>> (8 * i)) & 255)
    const shared = [le(0, 2), le(8, 2), le(0, 2), le(0x5c62, 2), le(crc32(content), 4), le(packed.length, 4), le(content.length, 4), le(name.length, 2), le(0, 2)]
    const local = concat([le(0x04034b50, 4), le(20, 2), ...shared, name, packed])
    const directory = concat([le(0x02014b50, 4), le(20, 2), le(20, 2), ...shared, le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(0, 4), name])
    const zip = concat([local, directory, le(0x06054b50, 4), le(0, 4), le(1, 2), le(1, 2), le(directory.length, 4), le(local.length, 4), le(0, 2)])
    const [entry] = readZip(zip).entries
    expect(entry).toMatchObject({ path: '/a.txt', size: content.length, encrypted: false })
    expect(entry.read()).toEqual(content)
    const damaged = zip.slice(); damaged[14] ^= 1; damaged[local.length + 16] ^= 1
    expect(() => readZip(damaged).entries[0].read()).toThrow(/CRC-32/)
    expect(() => readZip(zip.subarray(0, zip.length - 30))).toThrow(FormatError)
  })
})
