// PRD §10.3: original evidence cannot be changed through any operation, and every step leaves a checkable record.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { appendCustody, custodyGaps, verifyCustody } from './custody.js'
import { OPS, createState, dispatch, pick } from './dispatch.js'
import { EvidenceStore } from './evidence.js'
import { sha256Hex } from './hash.js'
import { encode, text } from './bytes.js'
import { findingProblems } from './findings.js'

const root = new URL('../../../../content/digital-forensics/', import.meta.url)
const read = file => fs.readFileSync(fileURLToPath(new URL(file, root)))
const manifest = JSON.parse(read('cases/lab-file-room.json')), pack = new Uint8Array(read('packs/lab-file-room.zip'))
const open = () => { const state = createState(); dispatch(state, 'case.open', { manifest, pack }); return state }

describe('EvidenceStore', () => {
  const item = { id: 'EV-001', name: 'note.txt', recordedSha256: sha256Hex(encode('original')) }
  const filled = () => { const store = new EvidenceStore('case'), source = encode('original'); store.load(item, source); return { store, source } }

  it('keeps its own copy of the original, whatever happens to the bytes it was given', () => {
    const { store, source } = filled()
    source.fill(0)
    expect(store.verify('EV-001')).toMatchObject({ target: 'original', match: true })
    expect(() => store.load(item, encode('replacement'))).toThrow(/cannot be replaced/)
    expect(Object.isFrozen(store.item('EV-001'))).toBe(true)
  })

  it('analyses a working copy only, and a changed copy never reaches the original', () => {
    const { store } = filled()
    expect(() => store.bytes('EV-001')).toThrow(/Make a working copy/)
    store.makeCopy('EV-001')
    expect(store.verifyCopy('EV-001').match).toBe(true)
    expect(store.editCopy('EV-001', 0, encode('O'))).toMatchObject({ target: 'working copy', match: false })
    expect(text(store.bytes('EV-001'))).toBe('Original')
    expect(store.describe('EV-001')).toMatchObject({ hasCopy: true, modified: true })
    expect(store.verify('EV-001').match).toBe(true)
    store.bytes('EV-001').fill(0)
    expect(store.verify('EV-001').match).toBe(true)
    store.makeCopy('EV-001')
    expect(text(store.bytes('EV-001'))).toBe('original')
    expect(() => store.editCopy('EV-001', 6, encode('too long'))).toThrow(/outside the file/)
  })

  it('compares with the hash the examiner recorded, not with the published one', () => {
    const store = new EvidenceStore('case')
    store.load({ id: 'EV-002', name: 'x', sha256: sha256Hex(encode('data')), recordedSha256: 'f'.repeat(64) }, encode('data'))
    expect(store.verify('EV-002')).toMatchObject({ match: false, recorded: 'f'.repeat(64), sha256: sha256Hex(encode('data')) })
  })

  it('records derived artifacts with parent, method and hash, once each', () => {
    const { store } = filled()
    const first = store.addDerived({ parent: 'EV-001:/a.txt', name: 'a.txt', method: 'Logical export', data: encode('a') })
    expect(first).toMatchObject({ id: 'DV-001', parent: 'EV-001:/a.txt', sha256: sha256Hex(encode('a')) })
    expect(store.addDerived({ parent: 'EV-001:/a.txt', name: 'a.txt', method: 'Logical export', data: encode('a') })).toBe(first)
    expect(store.addDerived({ parent: 'EV-001:/a.txt', name: 'a.txt', method: 'Carving', data: encode('a') }).id).toBe('DV-002')
    expect(store.derived()).toHaveLength(2)
    expect(text(store.bytes('DV-001'))).toBe('a')
  })
})

describe('case operations', () => {
  it('has no operation that writes to an original', () => {
    const state = open(), hashes = manifest.evidence.map(item => dispatch(state, 'evidence.verify', { ref: item.id }).sha256)
    for (const item of manifest.evidence) { dispatch(state, 'evidence.copy', { ref: item.id }); dispatch(state, 'evidence.editCopy', { ref: item.id, offset: 0, bytes: [1, 2, 3] }) }
    const { bytes } = dispatch(state, 'fs.download', { ref: 'EV-005' })
    bytes.fill(0)
    expect(manifest.evidence.map(item => dispatch(state, 'evidence.verify', { ref: item.id }).sha256)).toEqual(hashes)
    expect(Object.keys(OPS).filter(name => /write|delete|save|edit/i.test(name))).toEqual(['evidence.editCopy'])
  })

  it('refuses a pack that does not match the published manifest', () => {
    const damaged = structuredClone(manifest)
    damaged.evidence[4].sha256 = '0'.repeat(64)
    expect(() => dispatch(createState(), 'case.open', { manifest: damaged, pack })).toThrow(/damaged: EV-005/)
    damaged.evidence[4].path = 'evidence/EV-005/other.txt'
    expect(() => dispatch(createState(), 'case.open', { manifest: damaged, pack })).toThrow(/has no evidence\/EV-005\/other.txt/)
    expect(() => dispatch(createState(), 'case.open', { manifest, pack: pack.subarray(0, 200) })).toThrow()
  })

  it('needs an open case and a known operation', () => {
    expect(() => dispatch(createState(), 'fs.list', { ref: 'EV-001' })).toThrow('Open a case first')
    expect(() => dispatch(open(), 'constructor', {})).toThrow('Unknown operation')
    expect(dispatch(createState(), 'time.interpret', { value: '1772460309' })).toHaveLength(1)
  })

  it('reads through a container, extracts a file and keeps its origin', () => {
    const state = open()
    expect(() => dispatch(state, 'fs.list', { ref: 'EV-001' })).toThrow(/Make a working copy/)
    dispatch(state, 'evidence.copy', { ref: 'EV-001' })
    const listing = dispatch(state, 'fs.list', { ref: 'EV-001' }), file = listing.entries.find(entry => entry.path.endsWith('order-1182.txt'))
    expect(listing.entries.some(entry => entry.implied && entry.dir)).toBe(true)
    const derived = dispatch(state, 'fs.extract', { ref: file.ref })
    expect(derived).toMatchObject({ id: 'DV-001', parent: file.ref, sha256: dispatch(state, 'fs.hash', { ref: file.ref }).sha256 })
    expect(dispatch(state, 'fs.text', { ref: 'DV-001' }).text).toBe(dispatch(state, 'fs.text', { ref: file.ref }).text)
    expect(() => dispatch(state, 'fs.stat', { ref: 'EV-001:/missing.txt' })).toThrow(/does not exist/)
    expect(() => dispatch(state, 'fs.stat', { ref: 'EV-009' })).toThrow(/No evidence item/)
  })

  it('shows an edited working copy, not a cached view of it', () => {
    const state = open()
    dispatch(state, 'evidence.copy', { ref: 'EV-005' })
    const before = dispatch(state, 'fs.text', { ref: 'EV-005' }).text
    dispatch(state, 'evidence.editCopy', { ref: 'EV-005', offset: 0, bytes: [...encode('#')] })
    expect(dispatch(state, 'fs.text', { ref: 'EV-005' }).text).toBe(`#${before.slice(1)}`)
    expect(dispatch(state, 'evidence.verifyCopy', { ref: 'EV-005' }).match).toBe(false)
  })

  it('finds text and hex patterns at their offsets', () => {
    const state = open()
    dispatch(state, 'evidence.copy', { ref: 'EV-001' })
    expect(dispatch(state, 'fs.find', { ref: 'EV-001', query: '50 4b 03 04', mode: 'hex' }).offsets[0]).toBe(0)
    expect(dispatch(state, 'fs.find', { ref: 'EV-001', query: 'no such text' })).toEqual({ offsets: [], more: false })
    expect(dispatch(state, 'fs.read', { ref: 'EV-001', offset: 16, length: 16 })).toMatchObject({ offset: 16, rows: [{ offset: 16 }] })
  })
})

describe('chain of custody', () => {
  const entry = (time, action, extra) => ({ time, action, item: 'EV-001', by: 'A. Rivera', ...extra })
  const log = [entry('2026-05-18T08:00:00Z', 'collected', { to: 'A. Rivera' }), entry('2026-05-18T09:00:00Z', 'transferred', { from: 'A. Rivera', to: 'Evidence store' }), entry('2026-05-19T08:00:00Z', 'examined', { from: 'Evidence store' })].reduce(appendCustody, [])

  it('chains every entry to the one before it', () => {
    expect(verifyCustody(log)).toEqual({ ok: true, entries: 3 })
    expect(verifyCustody([])).toEqual({ ok: true, entries: 0 })
    const edited = structuredClone(log); edited[1].to = 'Somebody else'
    expect(verifyCustody(edited)).toMatchObject({ ok: false, brokenAt: 2 })
    expect(verifyCustody([log[0], log[2]])).toMatchObject({ ok: false, brokenAt: 2 })
    expect(verifyCustody([log[1], log[0], log[2]])).toMatchObject({ ok: false, brokenAt: 1 })
  })
  it('notices an entry that is dated before the previous one', () => {
    expect(verifyCustody(appendCustody(log, entry('2026-05-18T10:00:00Z', 'stored')))).toMatchObject({ ok: false, brokenAt: 4, reason: expect.stringContaining('before the previous') })
  })
  it('refuses incomplete entries and finds a gap in possession', () => {
    expect(() => appendCustody([], { action: 'collected', item: 'EV-001' })).toThrow('time, by')
    expect(() => appendCustody([], entry('2026-05-18T08:00:00Z', 'lost'))).toThrow(/Unknown custody action/)
    expect(custodyGaps(log, 'EV-001')).toEqual([])
    const gap = appendCustody(log, entry('2026-05-20T08:00:00Z', 'transferred', { from: 'Front desk', to: 'Laboratory' }))
    expect(custodyGaps(gap, 'EV-001')).toEqual([{ seq: 4, expected: 'Evidence store', found: 'Front desk' }])
  })
})

describe('findings', () => {
  const finding = { title: 'File was replaced', description: 'The hash of the file differs from the backup of 15 May.', classification: 'supported', confidence: 'medium', evidenceReferences: ['EV-001:/a.txt'], methodology: 'Hashed both containers.', limitations: ['The backup itself was not verified.'] }
  it('needs evidence, a method and, unless certain, a limitation', () => {
    expect(findingProblems(finding)).toEqual([])
    expect(findingProblems({ ...finding, limitations: [' '] })).toEqual(['State a limitation or an alternative explanation'])
    expect(findingProblems({ ...finding, classification: 'confirmed', confidence: 'high', limitations: [] })).toEqual([])
    expect(findingProblems({ ...finding, evidenceReferences: ['the log'] })).toEqual(['A reference is not valid'])
    expect(findingProblems({})).toHaveLength(6)
  })
})

describe('pick', () => {
  it('follows keys, row selectors and the last item', () => {
    const value = { rows: [{ id: 'L1', cells: { 'a.b': 1 } }, { id: 'L2', cells: { 'a.b': 2 } }] }
    expect(pick(value, ['rows', 'id=L2', 'cells', 'a.b'])).toBe(2)
    expect(pick(value, ['rows', -1, 'id'])).toBe('L2')
    expect(pick(value, ['rows', 'id=L9', 'cells'])).toBeUndefined()
  })
})
