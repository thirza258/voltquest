import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { FormatError, encode, u32 } from '../bytes.js'
import { crc32 } from '../checksum.js'
import { createState, dispatch } from '../dispatch.js'
import { EvidenceStore } from '../evidence.js'
import { createVfs, list, resolve } from '../vfs.js'
import { CARVERS, carve } from './disk-carve.js'
import { REASONS } from './disk-usn.js'
import disk from './disk.js'
import { damageReport } from './robustness.js'

const dir = new URL('../../../../../scripts/forensics_cases/golden/disk/', import.meta.url), golden = JSON.parse(readFileSync(new URL('golden.json', dir), 'utf8')), files = new Map()
const sha = bytes => createHash('sha256').update(bytes).digest('hex'), zeros = size => new Uint8Array(size)
/** The bytes of a sample, unpacked once. Tests that change bytes work on `copy(name)`. */
function sample(name) {
  if (!files.has(name)) { const { file, sha256 } = golden.samples[name], bytes = new Uint8Array(gunzipSync(readFileSync(new URL(file, dir)))); expect(sha(bytes)).toBe(sha256); files.set(name, bytes) }
  return files.get(name)
}
const patched = (bytes, ...patches) => { const out = bytes.slice(); for (const [offset, values] of patches) out.set(values, offset); return out }
/** The container that the opener returns, without a case around it. */
const open = bytes => disk.openers.disk(bytes)
/** The bytes of one volume of a partitioned sample. */
const volumeOf = (name, index) => { const { start, sectors } = golden.samples[name].partitions[index]; return sample(name).slice(start * 512, (start + sectors) * 512) }
/** An open case with a working copy of one item, or of several when `more` lists `[name, bytes]`. */
function lab(bytes, name = 'disk.dd', more = []) {
  const store = new EvidenceStore('test')
  for (const [i, [label, data]] of [[name, bytes], ...more].entries()) { store.load({ id: `EV-00${i + 1}`, name: label }, data); store.makeCopy(`EV-00${i + 1}`) }
  const state = { ...createState(), store, vfs: createVfs(store) }
  return { state, run: (op, args) => structuredClone(dispatch(state, op, args)), at: ref => resolve(state.vfs, ref), all: ref => list(state.vfs, ref) }
}
const nanoseconds = stamp => !stamp ? null : stamp.source === 'FILETIME' ? String((BigInt(stamp.raw) - 116444736000000000n) * 100n) : stamp.source?.startsWith('FAT') ? String(BigInt(stamp.ms) * 1000000n) : stamp.raw.length > 12 ? stamp.raw : `${stamp.raw}000000000`
const read = entry => { try { return sha(entry.read()) } catch (error) { if (error instanceof FormatError) return error.message; throw error } }

/** Compares one volume with what Sleuth Kit read. The run of crosscheck/disk.py has compared that with the other programs. */
function compare({ name, offset, type, rows }) {
  const family = type.startsWith('EXT') ? 'ext4' : type === 'NTFS' ? 'ntfs' : 'fat', volume = disk.openers[family](sample(name).subarray(offset)), differences = [], used = new Set(), { nodes, detail, lookup } = volume.extra
  const slackNames = path => { const at = volume.entries.find(entry => entry.path === path && !entry.deleted); return detail(at ? nodes.get(at) : lookup('5')).remnants.map(item => item.name) }
  for (const row of rows) {
    const say = (what, mine, theirs) => { if (JSON.stringify(mine) !== JSON.stringify(theirs)) differences.push(`${row.path} ${row.id}: ${what} is ${JSON.stringify(mine)}, not ${JSON.stringify(theirs)}`) }
    const deleted = Boolean(row.deleted), id = family === 'ntfs' ? `${row.id}-${row.sequence}` : String(row.id), orphan = row.path.startsWith('/$OrphanFiles/'), last = row.path.split('/').at(-1), folder = row.path.slice(0, -last.length - 1)
    // Sleuth Kit lists FAT orphans by their short name.
    const same = item => !item.streamOf && Boolean(item.deleted) === deleted && (item.path === row.path || (orphan && family === 'fat' && item.path.startsWith('/$OrphanFiles/') && (item.shortName ?? item.path.split('/').at(-1)) === last))
    if (row.known === 'reserved record') { say('listed', volume.entries.some(same), false); continue }
    if (row.known === 'no reference') { say('found in the index slack', slackNames(folder).includes(last), true); continue }
    if (row.known === 'reused record') {
      const old = volume.entries.find(item => same(item) && item.id.startsWith(`${row.id}-`))
      say('id differs', old?.id !== id, true); say('recovery', old?.recovery, 'overwritten'); used.add(old); continue
    }
    // The root directory has no entry of its own. What `disk.istat` shows for it is compared, and its streams are entries.
    const root = row.path === '/' ? lookup(String(row.id)) : null, [own, first] = root ? detail(root).times : []
    const entry = root ? { ...root.entry, times: own, fnCreated: first?.created, fnModified: first?.modified, fnChanged: first?.changed, fnAccessed: first?.accessed } : volume.entries.find(item => same(item) && (item.id === id || (item.virtual && family === 'fat')))
    if (!entry) { differences.push(`${row.path} ${id}: not listed`); continue }
    used.add(entry)
    say('directory', entry.dir, Boolean(row.dir))
    if (row.known === 'reused inode') { say('recovery', entry.recovery, 'unknown'); say('content', /^Only the name survives/.test(read(entry)), true); continue }
    if (!entry.virtual) {
      if (family !== 'ntfs' || !entry.dir) say('size', entry.size, row.size)     // Sleuth Kit gives the size of $INDEX_ROOT for a directory
      say('times', ['created', 'modified', ...(family === 'fat' ? [] : ['changed']), 'accessed'].map(key => nanoseconds(entry.times[key])), row.times.filter((_, i) => family !== 'fat' || i !== 2))
      say('allocated', entry.allocated, row.allocated ?? !deleted)
    }
    if (family === 'ext4') { say('mode', parseInt(entry.mode, 8), row.mode); say('owner', [entry.uid, entry.gid], [row.uid ?? 0, row.gid ?? 0]); say('links', entry.links, row.links); say('link target', entry.linkTarget ?? null, row.link ?? null); say('deletion time', nanoseconds(entry.times.deleted), row.dtime ?? null) }
    if (family === 'ntfs' && row.names) say('$FILE_NAME times', row.names.some(times => JSON.stringify(times) === JSON.stringify(['fnCreated', 'fnModified', 'fnChanged', 'fnAccessed'].map(key => nanoseconds(entry[key])))), true)
    if (family === 'fat' && !orphan) say('short name', (entry.shortName ?? '').replace(/[^ -~]/g, '^'), row.short ?? '')
    for (const stream of row.streams) {
      const target = family !== 'ntfs' || ['', '$Data', 'N/A'].includes(stream.name) ? entry : volume.entries.find(item => item.path === `${row.path}:${stream.name}` && item.id === entry.id)
      if (!target) { differences.push(`${row.path}:${stream.name}: not listed`); continue }
      used.add(target)
      if (entry.dir) continue
      const expected = row.skip === 'bad clusters' && stream.name === '$Bad' ? sha(zeros(stream.size)) : row.skip === 'short link' ? sha(encode(row.link)) : stream.sha256
      if (row.skip === 'reused cluster') { say('size', target.size, stream.size); say('recovery', ['overwritten', 'partial'].includes(target.recovery), true) } else say(`content of ${stream.name || 'the file'}`, [target.size, read(target)], [stream.size, expected])
      if (family !== 'fat') say(`clusters of ${stream.name || 'the file'}`, nodes.get(target).runs.filter(run => run.cluster !== null).map(run => [run.cluster, run.count]), row.skip === 'short link' ? [] : stream.runs)
    }
  }
  return { differences, extra: volume.entries.filter(entry => !used.has(entry)) }
}

describe('volumes as Sleuth Kit, libfsntfs, libfsext, libfsfat and dissect read them', () => {
  for (const [name, { volumes }] of Object.entries(golden.samples)) for (const volume of volumes) {
    it(`${name}${volumes.length > 1 ? ` at ${volume.offset}` : ''}: ${volume.type}, ${volume.rows.length} names`, () => {
      const { differences, extra } = compare({ name, ...volume })
      expect(differences).toEqual([])
      expect(extra.filter(entry => !entry.virtual && !entry.foundIn)).toEqual([])     // what only this reader lists says where it was found
    })
  }
  it('names a reason for every tool that reads something differently', () => {
    const used = Object.values(golden.samples).flatMap(({ volumes }) => volumes.flatMap(({ rows }) => rows.flatMap(row => [row.known, row.skip]))).filter(Boolean)
    expect(used.every(reason => golden.known[reason]?.length > 40)).toBe(true)
  })
})

const deletedIn = view => view.entries.filter(entry => entry.deleted)
const states = view => Object.fromEntries(deletedIn(view).map(entry => [`${entry.path}#${entry.id}`, entry.recovery]))
const original = name => Object.fromEntries(golden.samples[name].written.map(item => [item.ref, item.sha256]))

describe('volumes written by lib/disk.py', () => {
  it('shows every deleted entry, also when its content is gone', () => {
    const gone = Object.keys(golden.samples).flatMap(name => {
      const { run } = lab(sample(name))
      return deletedIn(open(sample(name))).filter(entry => !entry.dir).map(entry => run('fs.stat', { ref: `EV-001:${entry.path}${entry.id === undefined ? '' : `#${entry.id}`}` })).filter(stat => stat.problem)
    })
    expect(gone.length).toBeGreaterThan(0)
    for (const stat of gone) expect(stat).toMatchObject({ kind: { type: 'data', label: 'Content not available' }, dir: false, views: [] })
  })
  for (const name of ['own-ntfs', 'own-fat12', 'own-fat16', 'own-ext4', 'own-ext4-4k']) it(`${name}: the references of the writer resolve, and a deleted file is called complete only when it is`, () => {
    const { at } = lab(sample(name))
    for (const item of golden.samples[name].written) {
      const { entry } = at(`EV-001:${item.ref}`), content = read(entry)
      expect(Boolean(entry.deleted), item.ref).toBe(Boolean(item.deleted))
      // A FAT file in two pieces with free clusters between them looks like one in a single piece; its note says what is assumed.
      if (item.ref.startsWith('/scattered.bin')) expect([entry.recovery, /assumes that the file was stored in one piece/.test(entry.recoveryNote), content === item.sha256]).toEqual(['complete', true, false])
      else if (!item.dir && (!item.deleted || entry.recovery === 'complete')) expect(content, item.ref).toBe(item.sha256)
      else if (['partial', 'overwritten'].includes(entry.recovery)) expect(content, item.ref).not.toBe(item.sha256)
    }
  })
  it('judges deleted files by who uses their clusters and records now', () => {
    expect(states(open(sample('own-ntfs')))).toEqual({
      '/Users/ana/plan.txt#75-2': 'complete', '/Users/ana/photo.jpg#76-2': 'partial', '/Users/ana/gone.xls#78-2': 'overwritten', '/Old/Projects#81-2': 'complete', '/Old/Projects/letter.txt#82-2': 'complete',
      '/$OrphanFiles/stranded.txt#84-2': 'complete', '/Many/zz removed second.txt#132-2': 'complete', '/Scratch#83-1': 'overwritten', '/Many/zz removed first.txt#131-1': 'overwritten',
    })
    expect(states(open(sample('own-fat12')))).toEqual({
      '/Reports/_lan.doc#585': 'complete', '/Reports/Budget draft with a long name.xlsx#589': 'partial', '/_hoto.jpg#8': 'overwritten', '/scattered.bin#13': 'complete', '/empty and gone.txt#17': 'complete', '/Old stuff#19': 'complete',
      '/Old stuff/inside one.txt#2151': 'complete', '/A very long file name that#26': 'complete', '/$OrphanFiles/orphaned letter.txt#2311': 'complete',
    })
    const cleared = { '/home/ana/plan.txt#15': 'unknown', '/home/ana/photo.jpg#16': 'unknown', '/tmp/work/inside.txt#23': 'unknown' }
    expect(states(open(sample('own-ext4-4k')))).toEqual(cleared)
    expect(states(open(sample('own-ext4')))).toEqual({ ...cleared, '/$FromJournal/home/ana/plan.txt#15': 'partial', '/$FromJournal/home/ana/photo.jpg#16': 'complete', '/$FromJournal/tmp/work/inside.txt#23': 'complete' })
    for (const name of Object.keys(golden.samples)) for (const entry of deletedIn(open(sample(name)))) expect([['complete', 'partial', 'overwritten', 'unknown'].includes(entry.recovery), entry.recoveryNote.length > 20, entry.id.length > 0], entry.path).toEqual([true, true, true])
  })
  it('finds deleted ext4 files again through older inodes in the journal', () => {
    const { at } = lab(sample('own-ext4')), truth = original('own-ext4')
    for (const [path, id, same] of [['/home/ana/photo.jpg', 16, true], ['/tmp/work/inside.txt', 23, true], ['/home/ana/plan.txt', 15, false]]) {
      const { entry } = at(`EV-001:/$FromJournal${path}#${id}`)
      expect(read(entry) === truth[`${path}#${id}`], path).toBe(same)
      expect(entry.foundIn).toMatch(/^Journal transaction \d+, written 2026-02-/)
    }
    expect(() => at('EV-001:/home/ana/plan.txt#15').bytes().length).not.toThrow()
    expect(at('EV-001:/home/ana/plan.txt#15').size).toBe(0)
    expect(at('EV-001:/home/ana/plan.txt#15').entry.times.deleted.iso).toBe('2026-02-20T10:00:00Z')      // seconds: the inode has no fraction for it
  })
  it('keeps both sets of NTFS times apart, owners, streams and slack names', () => {
    const { at, all, run } = lab(sample('own-ntfs')), stomped = at('EV-001:/Windows/Temp/svc.dll').entry, view = all('EV-001')
    expect([stomped.times.created.iso, stomped.fnCreated.iso, stomped.times.changed.iso]).toEqual(['2009-07-14T01:14:24.0000000Z', '2019-02-19T21:05:06.7890120Z', '2019-02-19T21:07:00.5000000Z'])
    const mark = at('EV-001:/Users/ana/Downloads/setup.exe:Zone.Identifier')
    expect([mark.entry.streamOf, new TextDecoder().decode(mark.bytes())]).toEqual(['/Users/ana/Downloads/setup.exe', '[ZoneTransfer]\r\nZoneId=3\r\nReferrerUrl=https://files.example/\r\nHostUrl=https://files.example/setup.exe\r\n'])
    expect(view.entries.find(entry => entry.path === mark.entry.path).ref).toBe('EV-001:/Users/ana/Downloads/setup.exe:Zone.Identifier')
    expect(at('EV-001:/Users/ana/Documents/notes.txt').entry).toMatchObject({ owner: 'S-1-5-21-1004336348-1177238915-682003330-1001', attributes: 'Read-only, Archive', resident: true })
    expect(at('EV-001:/Many/zz removed first.txt#131-1').entry).toMatchObject({ foundIn: 'Index slack of /Many', times: { created: { iso: '2019-02-12T01:00:00.0000000Z' } } })
    expect(run('disk.istat', { ref: 'EV-001:/Many' }).remnants.map(item => [item.name, item.file])).toEqual([['zz removed first.txt', '131-1'], ['zz removed second.txt', '132-1']])
  })
  it('lists streams that hang on a directory, the root included, and describes the root itself', () => {
    const { at, run } = lab(sample('own-ntfs')), text = ref => new TextDecoder().decode(at(ref).bytes()), root = run('disk.istat', { ref: 'EV-001', id: '5' })
    expect([text('EV-001:/:note'), text('EV-001:/Shared:note'), at('EV-001:/:backup.zip').entry.streamOf, at('EV-001:/:note').entry.id]).toEqual(['stream of the root directory', 'short', '/', '5-5'])
    expect(root.attributes.filter(item => item.type === '$DATA').map(item => [item.name, item.resident, item.size])).toEqual([['backup.zip', false, 895], ['note', true, 28]])
    expect([root.path, root.times.map(item => item.accessed.iso)]).toEqual(['/', ['2019-02-25T01:00:00.0000000Z', '2019-01-05T01:00:00.0000000Z']])
    const linux = lab(sample('own-ext4')).run('disk.istat', { ref: 'EV-001', id: '2' })
    expect([linux.path, linux.facts.find(fact => fact.name === 'Mode').value, linux.facts.find(fact => fact.name === 'Group id').value, linux.times[0].accessed.iso]).toEqual(['/', '0711 (drwx--x--x)', 50, '2026-02-25T08:00:00.125000000Z'])
  })
  it('gives FAT times as local time without a zone', () => {
    const { entry } = lab(sample('own-fat12')).at('EV-001:/README.TXT')
    expect([entry.times.created, entry.times.modified, entry.times.accessed].map(time => [time.iso, time.zone])).toEqual([['2019-02-01T09:00:01.250', 'local'], ['2019-02-01T09:00:02', 'local'], ['2019-02-01T00:00:00', 'local']])
    // The files that macOS copied carry the time that crosscheck/disk.py had set, in the zone of that computer (UTC+7).
    for (const bytes of [volumeOf('foreign-macos-gpt', 0), sample('foreign-macos-fat32')]) expect(open(bytes).entries.find(item => item.path === '/Photos/Harbour at sunrise.jpg').times.modified.iso).toBe('2026-03-02T21:05:08')
  })
})

/** Gives a GPT copy checksums that fit its bytes again. */
function sealed(bytes, sector, unit = 512) {
  const at = sector * unit, set = (offset, value) => bytes.set([value & 255, (value >>> 8) & 255, (value >>> 16) & 255, value >>> 24], offset)
  set(at + 88, crc32(bytes.subarray(u32(bytes, at + 72) * unit, u32(bytes, at + 72) * unit + 16384))); set(at + 16, 0); set(at + 16, crc32(bytes.subarray(at, at + 92)))
  return bytes
}
const partitionsOf = view => view.entries.filter(entry => /^\/p\d+$/.test(entry.path))

describe('references', () => {
  it('lead to one entry each, also when a damaged directory holds a name twice', () => {
    const volume = volumeOf('own-gpt', 0), { rootStart } = open(volume).extra.boot, slot = volume.slice(rootStart + 32, rootStart + 64), box = lab(patched(volume, [rootStart + 64, slot])), view = box.all('EV-001')
    expect(view.entries.filter(entry => !entry.virtual).map(entry => [entry.path, entry.id])).toEqual([['/a.txt', '4'], ['/a.txt (5)', '5']])
    expect(view.warnings).toEqual(['Two files share a cluster (cross-linked): /a.txt and /a.txt', '1 entry has the same path as another one. The metadata address is added to the name.'])
    expect(box.at('EV-001:/a.txt (5)').entry.id).toBe('5')
  })
  it('stay in one piece when a directory name ends in a colon, which Linux allows', () => {
    const bytes = sample('own-ext4-4k'), block = open(bytes).extra.lookup('2').extents[0].offset, name = Buffer.from(bytes).indexOf('home', block), box = lab(patched(bytes, [name + 3, encode(':')]))
    expect([name - block < 4096, new TextDecoder().decode(box.at('EV-001:/hom_/ana/.bash_history').bytes())]).toEqual([true, 'ls -la\nrm plan.txt\n'])
  })
  it('do not let a file hide behind the name of a virtual entry', () => {
    const volume = volumeOf('own-gpt', 0), { rootStart } = open(volume).extra.boot, box = lab(patched(volume, [rootStart + 32, encode('$MBR       ')], [rootStart + 32 + 12, [0]]))
    expect(new TextDecoder().decode(box.at('EV-001:/$MBR').bytes())).toBe('on FAT')
    expect([box.at('EV-001:/$MBR-area').size, box.at('EV-001:/$MBR-area').entry.virtual]).toEqual([512, true])
  })
})

describe('partition tables', () => {
  for (const name of ['own-gpt', 'own-mbr', 'foreign-macos-gpt']) it(`${name}: the partitions that Sleuth Kit and dissect.volume list`, () => {
    const view = lab(sample(name)).all('EV-001'), found = partitionsOf(view), { partitions } = golden.samples[name], logical = new Set(found.filter(entry => entry.logical).map(entry => entry.path))
    expect(found.filter(entry => !/^Extended/.test(entry.partitionType)).map(entry => [entry.startSector, entry.sectors, entry.partitionGuid ?? parseInt(entry.typeCode, 16)]).sort((a, b) => a[0] - b[0])).toEqual(partitions.map(item => [item.start, item.sectors, item.guid ?? item.type]))
    if (partitions[0].guid) expect(found.map(entry => [entry.partitionName, entry.typeCode])).toEqual(partitions.map(item => [item.label, item.type]))
    else expect([...logical]).toEqual(['/p5', '/p6', '/p7'])
    expect(view.warnings.filter(line => !/found in unpartitioned space/.test(line))).toEqual([])
    // Everything on the disk is a table, a partition or an unpartitioned area.
    const areas = [...found.filter(entry => !/^Extended/.test(entry.partitionType)), ...view.entries.filter(entry => entry.path.startsWith('/$Unpartitioned'))].flatMap(entry => entry.extents), tables = lab(sample(name)).run('disk.layout', { ref: 'EV-001' }).segments.filter(segment => segment.kind === 'metadata')
    expect([...areas, ...tables].reduce((sum, { length }) => sum + length, 0)).toBe(sample(name).length)
  })
  it('opens volumes inside partitions, and a bare volume directly', () => {
    const gpt = lab(sample('own-gpt')), mbr = lab(sample('own-mbr')), text = (box, ref) => new TextDecoder().decode(box.at(ref).bytes())
    expect([text(gpt, 'EV-001:/p1:/a.txt'), text(gpt, 'EV-001:/p2:/a.txt'), text(gpt, 'EV-001:/p3:/a.txt')]).toEqual(['on FAT', 'on NTFS', 'on ext4'])
    expect([text(mbr, 'EV-001:/p1:/a.txt'), text(mbr, 'EV-001:/p5:/a.txt'), text(mbr, 'EV-001:/p6:/a.txt'), text(mbr, 'EV-001:/p7:/a.txt')]).toEqual(['on NTFS', 'on ext4', 'on FAT', 'on NTFS'])
    expect(text(lab(sample('own-ntfs')), 'EV-001:/latest.txt')).toBe('took the record of a deleted file')
    expect(partitionsOf(gpt.all('EV-001')).map(entry => entry.attributes)).toEqual(['', 'Hidden', ''])
    expect(partitionsOf(mbr.all('EV-001')).map(entry => [entry.path, entry.active, entry.fileSystem])).toEqual([['/p1', true, 'NTFS'], ['/p2', undefined, 'FAT'], ['/p3', undefined, undefined], ['/p5', undefined, 'ext2, ext3 or ext4'], ['/p6', undefined, 'FAT'], ['/p7', undefined, 'NTFS']])
  })
  it('finds a volume that is missing from the table', () => {
    const gpt = lab(sample('own-gpt')), entry = gpt.at('EV-001:/$LostVolume-1').entry
    expect(entry).toMatchObject({ startSector: 2304, sectors: 512, fileSystem: 'FAT', open: 'fat' })
    expect(new TextDecoder().decode(gpt.at('EV-001:/$LostVolume-1:/a.txt').bytes())).toBe('on FAT')
    const wiped = lab(patched(sample('own-mbr'), [446, zeros(16)])).all('EV-001')
    expect(wiped.entries.filter(item => item.path.startsWith('/$LostVolume')).map(item => [item.startSector, item.open])).toEqual([[128, 'ntfs']])
    expect(wiped.warnings).toEqual(['1 volume found in unpartitioned space: see /$LostVolume-1'])
  })
  it('reports GPT damage and falls back to the other copy', () => {
    const bytes = sample('own-gpt'), last = bytes.length / 512 - 1, whole = partitionsOf(open(bytes)).map(entry => entry.path + entry.startSector)
    const check = (changed, primary, backup, warnings) => { const view = open(changed); expect([view.info['Primary GPT'], view.info['Backup GPT'], partitionsOf(view).map(entry => entry.path + entry.startSector)]).toEqual([primary, backup, whole]); for (const line of warnings) expect(view.warnings.some(item => line.test(item)), String(line)).toBe(true) }
    check(patched(bytes, [512 + 40, [35]]), 'header checksum does not match', 'valid', [/^Primary GPT: header checksum does not match\. The backup at the end of the disk was used/])
    check(patched(bytes, [1024 + 60, [0x41]]), 'table checksum does not match', 'valid', [/The backup at the end/])
    check(patched(bytes, [512, zeros(512)]), 'missing', 'valid', [/^Primary GPT: missing/])
    check(patched(bytes, [0, zeros(512)]), 'valid', 'valid', [/^Sector 0 has no valid MBR/])
    check(patched(bytes, [last * 512, zeros(512)]), 'valid', 'missing', [/^Backup GPT: missing/])
    check(patched(bytes, [1024 + 60, [0x41]], [(last - 32) * 512 + 60, [0x41]]), 'table checksum does not match', 'table checksum does not match', [/The backup is not usable either/])
    expect(() => open(patched(bytes, [512, zeros(512)], [last * 512, zeros(512)]))).toThrow('neither the primary nor the backup GPT header exists')
    // One copy edited by a tool that also corrected its checksums.
    const edited = open(sealed(patched(bytes, [1024 + 32, [0, 3]]), 1))
    expect([edited.info['Primary GPT'], edited.info['Backup GPT'], edited.warnings.some(line => /list different partitions/.test(line))]).toEqual(['valid', 'valid', true])
    const longer = new Uint8Array(bytes.length + 5120); longer.set(bytes)
    expect(open(longer).warnings).toEqual([expect.stringContaining(`The backup GPT is at sector ${last}, not in the last sector ${last + 10}`), expect.stringContaining('/$LostVolume-1')])
  })
  it('reads a GPT with sectors of 4096 bytes', () => {
    // Sleuth Kit 4.15.0 and dissect.volume 3.18 read this layout with the same sector size, partition and usable range.
    const unit = 4096, total = 100, bytes = zeros(total * unit), volume = volumeOf('own-gpt', 0), own = sample('own-gpt'), number = (at, value) => bytes.set([value, 0, 0, 0, 0, 0, 0, 0], at)
    bytes.set(own.subarray(0, 512)); bytes.set(volume, 16 * unit)
    for (const [sector, other, table] of [[1, total - 1, 2], [total - 1, 1, total - 5]]) {
      bytes.set(own.subarray(1024, 1024 + 128), table * unit); number(table * unit + 32, 16); number(table * unit + 40, 79); bytes.set(own.subarray(512, 604), sector * unit)
      for (const [offset, value] of [[24, sector], [32, other], [40, 6], [48, total - 6], [72, table]]) number(sector * unit + offset, value)
      sealed(bytes, sector, unit)
    }
    const { info, warnings, entries } = open(bytes)
    expect([info['Sector size'], info.Sectors, info['Primary GPT'], info['Backup GPT'], warnings]).toEqual([4096, 100, 'valid', 'valid', []])
    expect(entries.map(entry => [entry.path, entry.startSector, entry.sectors, entry.extents[0].offset, entry.open])).toEqual([['/p1', 16, 64, 65536, 'fat'], ['/$Unpartitioned-1', 6, 10, 24576, undefined], ['/$Unpartitioned-2', 80, 15, 327680, undefined]])
    expect(new TextDecoder().decode(lab(bytes).at('EV-001:/p1:/a.txt').bytes())).toBe('on FAT')
  })
  it('reports a damaged MBR chain, partitions outside the image, and a type that does not fit the content', () => {
    const bytes = sample('own-mbr'), first = u32(bytes, 446 + 32 + 8), next = u32(bytes, first * 512 + 462 + 8), warningsOf = changed => open(changed).warnings.join('\n')
    expect(warningsOf(patched(bytes, [first * 512 + 462 + 8, zeros(4)]))).toContain('The chain of logical partitions runs in a circle')
    expect(warningsOf(patched(bytes, [(first + next) * 512 + 510, [0, 0]]))).toMatch(/The extended boot record at sector \d+ is damaged, so later logical partitions are not listed/)
    expect(open(patched(bytes, [446 + 4, [0x83]])).entries[0]).toMatchObject({ partitionType: 'Linux', fileSystem: 'NTFS', note: 'The partition table says Linux, but the content is NTFS' })
    expect(warningsOf(patched(bytes, [446 + 16 + 8, [200, 0, 0, 0]]))).toContain('Partitions 1 and 2 overlap')
    const cut = open(bytes.slice(0, 900 << 10))
    expect(cut.warnings.join('\n')).toMatch(/Partition 2 \(sectors 1536 to 2047\) extends beyond this image, which has 1800 sectors/)
    expect(cut.entries.find(entry => entry.path === '/p2')).toMatchObject({ size: 264 * 512, sectors: 512 })
    expect(() => open(encode('just a text file, no disk at all'.repeat(40)))).toThrow('No partition table and no FAT, NTFS or ext file system was found')
  })
  it('opens volumes whose first sector is lost', () => {
    const [ntfs, ext] = [['own-ntfs', 0, 512], ['foreign-ext4', 0, 2048]].map(([name, at, size]) => [open(patched(sample(name), [at, zeros(size)])), open(sample(name))])
    expect(ntfs[0].warnings).toEqual(['The boot sector is damaged. Its backup copy in the last sector of the volume was used instead.'])
    expect(ext[0].warnings).toEqual(['The superblock is damaged. Its backup copy at offset 8389632 was used instead. Counters and times in a copy can be out of date.'])
    for (const [damaged, whole] of [ntfs, ext]) expect(damaged.entries.filter(entry => !entry.virtual).map(entry => entry.path)).toEqual(whole.entries.filter(entry => !entry.virtual).map(entry => entry.path))
  })
})

describe('operations', () => {
  it('maps a volume without gaps and names what lies where', () => {
    for (const [name, ref, base] of [['own-ntfs', 'EV-001', 0], ['own-fat16', 'EV-001', 0], ['own-ext4', 'EV-001', 0], ['foreign-ext4', 'EV-001', 0], ['foreign-ntfs', 'EV-001', 0], ['own-gpt', 'EV-001:/p2', 524288], ['own-mbr', 'EV-001:/p6', 1441792]]) {
      const { run, at, all } = lab(sample(name)), map = run('disk.layout', { ref }), { info } = all(ref), unit = info['Cluster size'] ?? info['Block size']
      map.segments.reduce((end, segment) => { expect(segment.offset, name).toBe(end); return end + segment.length }, 0)
      expect([map.level, map.unit, map.segments.at(-1).offset + map.segments.at(-1).length, Object.values(map.totals).reduce((sum, value) => sum + value, 0)]).toEqual(['volume', unit, map.size, map.size])
      expect(map.segments.every(segment => segment.imageOffset === segment.offset + base)).toBe(true)
      expect(map.totals.unallocated + map.totals.deleted, name).toBe((info['Free clusters'] ?? info['Free blocks']) * unit)
      expect(map.totals.unowned, `${name}: clusters that nobody owns`).toBe(0)
      expect(at(`${ref}:/$Unallocated`).size).toBe(map.totals.unallocated + map.totals.deleted)
      expect(map.areas.map(area => area.ref)).toEqual([`${ref}:/$Unallocated`, ref])
    }
  })
  it('maps a disk: tables, partitions and the space between them', () => {
    const { run } = lab(sample('own-gpt')), map = run('disk.layout', { ref: 'EV-001' })
    expect(map.segments.map(segment => [segment.kind, segment.label, segment.ref])).toEqual([
      ['metadata', 'Protective MBR', null], ['metadata', 'Primary GPT header', null], ['metadata', 'Primary GPT table', null], ['unpartitioned', 'Unpartitioned', 'EV-001:/$Unpartitioned-1'], ['partition', 'Partition 1', 'EV-001:/p1'], ['partition', 'Partition 2', 'EV-001:/p2'],
      ['unpartitioned', 'Unpartitioned', 'EV-001:/$Unpartitioned-2'], ['partition', 'Partition 3', 'EV-001:/p3'], ['unpartitioned', 'Unpartitioned', 'EV-001:/$Unpartitioned-3'], ['metadata', 'Backup GPT table', null], ['metadata', 'Backup GPT header', null],
    ])
    expect(map.segments.filter(segment => segment.kind === 'partition').map(segment => segment.detail)).toEqual(['EFI system · EFI system partition · FAT', 'Basic data (Windows) · Basic data partition · NTFS', 'Linux file system · linux · ext2, ext3 or ext4'])
    expect(map.areas.map(area => area.ref)).toEqual(['EV-001:/$Unpartitioned-2', 'EV-001:/$Unpartitioned-3', 'EV-001'])
    expect(() => run('disk.layout', { ref: 'EV-001:/p1:/a.txt' })).toThrow('is not a disk or volume image')
  })
  it('shows all metadata of an entry, by reference or by address', () => {
    const { run, state } = lab(sample('own-ntfs')), stomped = run('disk.istat', { ref: 'EV-001:/Windows/Temp/svc.dll' }), bytes = state.store.bytes('EV-001'), names = item => item.attributes.map(attribute => attribute.type)
    expect(stomped.times.map(set => [set.source, set.created.iso.slice(0, 10)])).toEqual([['$STANDARD_INFORMATION', '2009-07-14'], ['$FILE_NAME (Win32 and DOS)', '2019-02-19']])
    expect(names(stomped)).toEqual(['$STANDARD_INFORMATION', '$FILE_NAME', '$DATA'])
    const [run0] = stomped.attributes[2].runs
    expect([run0.offset, run0.imageOffset, run0.count, new TextDecoder().decode(bytes.subarray(run0.offset, run0.offset + 2))]).toEqual([run0.cluster * 4096, run0.offset, 1, 'MZ'])
    expect(new TextDecoder().decode(bytes.subarray(stomped.record[0].offset, stomped.record[0].offset + 4))).toBe('FILE')
    for (const id of [stomped.id, stomped.id.split('-')[0]]) expect(run('disk.istat', { ref: 'EV-001', id }).path).toBe('/Windows/Temp/svc.dll')
    const root = run('disk.istat', { ref: 'EV-001', id: '5' })
    expect([root.path, root.ref, root.times[0].created.iso]).toEqual(['/', 'EV-001', '2019-01-05T01:00:00.0000000Z'])
    expect(run('disk.istat', { ref: 'EV-001:/Users/ana/plan.txt#75-2' })).toMatchObject({ deleted: true, allocated: false, recovery: 'complete', facts: expect.arrayContaining([{ name: 'File reference', value: '75-1' }, { name: 'State', value: 'Not in use (deleted)' }]) })
    expect(() => run('disk.istat', { ref: 'EV-001', id: '99999' })).toThrow('There is no entry with the address 99999')
    const fat = lab(sample('own-fat12')).run('disk.istat', { ref: 'EV-001', id: '8' })
    expect(fat).toMatchObject({ path: '/_hoto.jpg', facts: expect.arrayContaining([{ name: 'State', value: 'Deleted (first byte 0xE5)' }, { name: 'FAT chain', value: 'cleared' }]) })
    const ext = lab(sample('own-gpt')).run('disk.istat', { ref: 'EV-001:/p3:/a.txt' })
    expect([ext.id, ext.volume, ext.attributes[0].type, ext.attributes[0].runs[0].imageOffset - ext.attributes[0].runs[0].offset, ext.record[0].length]).toEqual(['12', 'EV-001:/p3', 'Extents', 3072 * 512, 256])
    const versions = lab(sample('own-ext4')).run('disk.istat', { ref: 'EV-001:/home/ana/plan.txt#15' }).versions
    expect(versions.map(item => [item.size, item.links, item.modified.iso.slice(11, 22), item.deleted?.iso ?? null])).toEqual([[4500, 1, '09:00:00.00', null], [4500, 1, '09:30:00.25', null], [0, 0, '10:00:00.75', '2026-02-20T10:00:00Z']])
    expect(versions.map(item => u32(sample('own-ext4'), item.imageOffset + 4))).toEqual([4500, 4500, 0])      // the size field of each copy
  })
  it('reads the slack of a file and lists the files whose slack holds something', () => {
    const { run } = lab(sample('own-ntfs')), file = run('disk.slack', { ref: 'EV-001:/Users/ana/Documents/report.docx' }), all = run('disk.slack', { ref: 'EV-001' })
    expect(file).toMatchObject({ level: 'file', inside: false, used: true, paddingUsed: false, preview: 'earlier draft: budget 48,000', size: 3204, allocated: 4096, length: 892, padding: 380 })
    expect(file.rows[0].offset).toBe(0)
    // new.bin took a cluster of the deleted photo.jpg. Behind its end are still the 0xEE bytes of the photo, which are no text.
    expect(all.files.map(item => [item.path, item.preview])).toEqual([['/Users/ana/Documents/report.docx', 'earlier draft: budget 48,000'], ['/Users/ana/new.bin', '']])
    expect(run('disk.slack', { ref: 'EV-001:/Users/ana/new.bin' })).toMatchObject({ paddingUsed: false, used: true, preview: '', length: 3192, padding: 120 })
    expect(run('disk.slack', { ref: 'EV-001:/Users/ana/Documents/notes.txt' })).toMatchObject({ inside: true, used: false, allocated: null })
    expect(lab(sample('own-fat12')).run('disk.slack', { ref: 'EV-001' }).files.map(item => [item.path, item.preview])).toEqual([['/Reports/Quarterly report 2019 final.docx', 'old bytes in the slack']])
    expect(lab(sample('own-ext4-4k')).run('disk.slack', { ref: 'EV-001' }).files.map(item => [item.path, item.preview.slice(0, 13)])).toEqual([['/tmp/over.bin', 'AN PLAN PLAN ']])      // it took the block of the deleted plan.txt
    expect(() => lab(sample('own-gpt')).run('disk.slack', { ref: 'EV-001' })).toThrow('Choose one of its volumes')
  })
  it('lists the change journal as dissect.ntfs reads it', () => {
    const { run, state } = lab(sample('own-ntfs')), view = run('records.open', { ref: 'EV-001:/$Extend/$UsnJrnl:$J', type: 'usnjrnl' }), { journal } = golden.samples['own-ntfs'].volumes[0]
    expect(view.rows.map(row => [Number(row.cells.usn), row.cells.name, nanoseconds(row.stamp), row.cells.file, row.cells.parent])).toEqual(journal.map(item => [item.usn, item.name, item.time, item.file, item.parent]))
    expect(view.rows.map(row => row.cells.reason)).toEqual(journal.map(item => REASONS.filter(([bit]) => (item.reason & bit) !== 0).map(([, name]) => name).join(', ')))
    expect(view.rows.map(row => row.kind)).toEqual(['File created', 'File created', 'Times or attributes changed', 'File renamed (old name)', 'File renamed (new name)', 'File deleted', 'File deleted'])
    expect(view.rows[0].id ?? view.rows[0].ref).toContain('usn/8192')
    // A journal record names the file with the sequence number from before the deletion.
    const plan = resolve(state.vfs, 'EV-001:/Users/ana/plan.txt#75-2').entry
    expect(plan.fileReference).toBe(view.rows[0].cells.file)
  })
})

/** The stray content that the writer put into free space, as `[bytes, offset]`. */
const strays = name => golden.samples[name].stray.map(({ offset, length }) => [sample(name).slice(offset, offset + length), offset])
const wrapped = name => { const item = golden.wrapped.find(({ file }) => file === `wrapped-${name}.gz`), bytes = new Uint8Array(gunzipSync(readFileSync(new URL(item.file, dir)))); expect(sha(bytes)).toBe(item.sha256); return { ...item, bytes } }

describe('disks inside E01, VMDK and VHDX files', () => {
  /** What every operation says about every volume and entry of an image. Only the label and the reference of the decoded disk may differ. */
  function everything({ run, all }) {
    const out = {}, note = (op, args) => { const result = run(op, args); delete result.label; delete result.decoded; out[`${op} ${JSON.stringify(args)}`] = result }
    const { entries } = all('EV-001'), volumes = entries.filter(entry => entry.open).map(entry => entry.ref)
    note('disk.layout', { ref: 'EV-001' }); note('disk.carve', { ref: 'EV-001' })
    for (const volume of volumes.length ? volumes : ['EV-001']) {
      note('disk.layout', { ref: volume }); note('disk.slack', { ref: volume }); note('disk.carve', { ref: `${volume}:/$Unallocated` })
      for (const entry of all(volume).entries) if (!entry.virtual && !entry.implied) { note('disk.istat', { ref: entry.ref }); note('disk.istat', { ref: volume, id: entry.id }); if (!entry.dir) note('disk.slack', { ref: entry.ref }) }
    }
    return out
  }
  for (const name of ['own-gpt.E01', 'foreign-macos-gpt.vmdk', 'own-fat12.vhdx']) it(`${name}: every operation gives the same result as on the raw image`, () => {
    const { of, bytes } = wrapped(name), raw = lab(sample(of)), packed = lab(bytes, name), expected = everything(raw), found = everything(packed)
    expect(Object.keys(expected).length).toBeGreaterThan(60)
    expect(found).toEqual(expected)
    expect(packed.all('EV-001').entries.map(entry => entry.ref).sort()).toEqual([...raw.all('EV-001').entries.map(entry => entry.ref), 'EV-001:/$Image'].sort())
    // Positions count on the decoded disk, which is an entry of its own. That entry means the same disk, not a second one inside.
    expect([raw, packed].map(({ run }) => run('disk.layout', { ref: 'EV-001' }).decoded)).toEqual([null, 'EV-001:/$Image'])
    expect(packed.run('disk.layout', { ref: 'EV-001:/$Image' })).toEqual(packed.run('disk.layout', { ref: 'EV-001' }))
    expect(packed.run('disk.carve', { ref: 'EV-001:/$Image' }).hits).toEqual(packed.run('disk.carve', { ref: 'EV-001' }).hits)
  })
  it('recovers a carved file from an E01 with the hash it has on the raw image', () => {
    const { bytes, of } = wrapped('own-gpt.E01'), [raw, packed] = [lab(sample(of)), lab(bytes, 'disk.E01')].map(({ run }) => { const [hit] = run('disk.carve', { ref: 'EV-001' }).hits; return run('disk.carveExtract', { ref: 'EV-001', ...hit }) })
    expect(packed).toEqual(raw)
    expect(raw).toEqual({ id: 'DV-001', parent: 'EV-001', name: 'carved-001c0000.zip', method: 'Carved by signature', size: 895, sha256: golden.samples[of].stray[1].sha256 })
  })
  it('carves what a snapshot delta holds, and maps the disk after it was merged with its parent', () => {
    const { bytes, of, media } = wrapped('own-fat12-delta.vmdk'), { run, all } = lab(bytes, 'delta.vmdk', [['before.dd', sample(of)]])
    expect(() => run('disk.layout', { ref: 'EV-001' })).toThrow(/^EV-001 does not hold a whole disk: \d+ KiB are not in this file\. It is a snapshot delta\. Merge it with its parent disk first/)
    const found = run('disk.carve', { ref: 'EV-001' })
    expect([found.size, found.hits.at(-1).type, found.hits.at(-1).valid]).toEqual([sample(of).length, 'zip', true])
    expect(found.notes).toEqual([expect.stringMatching(/^\d+ KiB of this disk are not in the file and were searched as zeros, because its parent disk has them\./)])
    const merged = run('image.overlay', { refs: ['EV-001', 'EV-002'] })
    expect(merged.sha256).toBe(media)
    expect(run('disk.layout', { ref: merged.id }).totals).toEqual(run('disk.layout', { ref: 'EV-002' }).totals)
    expect(run('disk.carve', { ref: `${merged.id}:/$Unallocated` }).hits.map(hit => hit.type)).toEqual(['png', 'pdf', 'zip'])
    expect(all(merged.id).entries.map(entry => entry.path)).toEqual(all('EV-002').entries.map(entry => entry.path))
  })
  it('gives no image offset where a position in the evidence item does not exist', () => {
    const { run } = lab(new Uint8Array(gzipSync(sample('own-fat12'))), 'disk.dd.gz'), map = run('disk.layout', { ref: 'EV-001:/disk.dd' }), [hit] = run('disk.carve', { ref: 'EV-001:/disk.dd:/$Unallocated' }).hits
    expect([map.segments.length > 10, map.segments.every(segment => segment.imageOffset === null), hit.type, hit.imageOffset]).toEqual([true, true, 'png', null])
    const box = lab(new Uint8Array(gzipSync(wrapped('own-fat12.vhdx').bytes)), 'disk.vhdx.gz'), other = box.run('disk.layout', { ref: 'EV-001:/disk.vhdx' })
    expect(other.segments).toEqual(map.segments)
    expect(box.run('disk.istat', { ref: 'EV-001:/disk.vhdx:/README.TXT' }).record[0]).toMatchObject({ length: 32, imageOffset: null })
  })
  it('says why a file is no disk', () => {
    const { run } = lab(encode('a plain text file\n'.repeat(200)), 'notes.txt')
    expect(() => run('disk.layout', { ref: 'EV-001' })).toThrow('EV-001 is not a disk or volume image')
    expect(() => run('disk.layout', { ref: 'EV-009' })).toThrow('No evidence item EV-009')
    expect(() => run('disk.istat', { ref: 'nonsense', id: '5' })).toThrow('"nonsense" is not an evidence reference')
    const disk = lab(sample('own-gpt'))
    expect(() => disk.run('disk.istat', { ref: 'EV-001', id: '5' })).toThrow('EV-001 is a partitioned disk. Metadata addresses belong to its volumes')
    expect(() => disk.run('disk.carve', { ref: 'EV-001:/p2:/$Extend' })).toThrow('is a directory')
  })
})

/** A ZIP archive without compression. */
function stored(files) {
  const parts = [], directory = [], le = (...pairs) => pairs.flatMap(([value, size]) => Array.from({ length: size }, (_, i) => Math.floor(value / 256 ** i) % 256)), size = list => list.reduce((sum, part) => sum + part.length, 0)
  for (const [name, data] of Object.entries(files)) {
    const label = encode(name), common = le([20, 2], [0, 4], [0, 4], [crc32(data), 4], [data.length, 4], [data.length, 4], [label.length, 2], [0, 2])
    directory.push(Uint8Array.from([0x50, 0x4b, 1, 2, 20, 0, ...common, ...le([0, 2], [0, 2], [0, 2], [0, 4], [size(parts), 4])]), label)
    parts.push(Uint8Array.from([0x50, 0x4b, 3, 4, ...common]), label, data)
  }
  const end = Uint8Array.from([0x50, 0x4b, 5, 6, ...le([0, 4], [directory.length / 2, 2], [directory.length / 2, 2], [size(directory), 4], [size(parts), 4], [0, 2])]), out = new Uint8Array(size(parts) + size(directory) + end.length)
  let at = 0
  for (const part of [...parts, ...directory, end]) { out.set(part, at); at += part.length }
  return out
}

describe('carving', () => {
  const [PNG, PDF, ZIP, GIF, SQLITE, GZIP] = strays('own-ntfs').map(([bytes]) => bytes), JPEG = new Uint8Array(readFileSync(new URL('sips.jpg', dir)))
  const DOCX = sample('own-ntfs').slice(376832, 376832 + 267)
  /** Hits in `bytes` when they lie in the middle of other data. */
  const around = (bytes, options) => { const box = new Uint8Array(3000 + bytes.length).fill(0xb7); box.set(bytes, 1000); return carve(box, options).hits.map(hit => ({ ...hit, offset: hit.offset - 1000 })) }
  const one = bytes => { const hits = around(bytes); expect(hits.length).toBe(1); return hits[0] }

  for (const name of ['own-ntfs', 'own-fat12', 'own-fat16', 'own-ext4', 'own-gpt', 'own-mbr']) it(`${name}: finds the files in free space with their place, length and content`, () => {
    const box = lab(sample(name)), ref = golden.samples[name].partitions ? 'EV-001' : 'EV-001:/$Unallocated', { hits, more, size, notes } = box.run('disk.carve', { ref }), bytes = box.at(ref).bytes()
    expect([more, size, notes, hits.every(hit => hit.endFound && hit.valid !== false && hit.pieces === 1)]).toEqual([false, bytes.length, [], true])
    const files = golden.samples[name].stray.filter(({ length }) => ![18, 262144].includes(length))      // a text note and a whole volume are no carving targets
    for (const { offset, length, sha256 } of files) {
      const lead = length === GIF.length ? 100 : 0, hit = hits.find(item => item.imageOffset === offset + lead)
      expect([hit?.length, sha(bytes.subarray(hit.offset - lead, hit.offset + hit.length))], `${name} ${offset}`).toEqual([length - lead, sha256])
    }
    // What else comes up in free space is the start of the deleted photo.jpg.
    expect(hits.filter(hit => !files.some(({ offset, length }) => hit.imageOffset >= offset && hit.imageOffset < offset + length)).map(hit => [hit.type, hit.length])).toEqual(/ntfs|ext4$/.test(name) ? [['jpeg', JPEG.length]] : [])
  })
  it('checks the content where the format has a checksum, and says when it has none', () => {
    const result = bytes => { const { type, extension, length, endFound, valid } = one(bytes); return [type, extension, length === bytes.length, endFound, valid] }
    expect([JPEG, PNG, GIF.subarray(100), PDF, ZIP, DOCX, GZIP, SQLITE].map(result)).toEqual([
      ['jpeg', 'jpg', true, true, null], ['png', 'png', true, true, true], ['gif', 'gif', true, true, null], ['pdf', 'pdf', true, true, null], ['zip', 'zip', true, true, true], ['zip', 'docx', true, true, true], ['gzip', 'gz', true, true, true], ['sqlite', 'sqlite', true, true, null],
    ])
    expect([one(JPEG).detail, one(PNG).detail, one(GIF.subarray(100)).detail, one(ZIP).detail, one(GZIP).detail, one(SQLITE).detail]).toEqual(['24 x 16 pixels', '12 x 8 pixels', '24 x 16 pixels', '2 members', 'backup.log, 1120 bytes unpacked', '2 pages of 1024 bytes'])
  })
  it('reports changed bytes', () => {
    const changed = (bytes, at) => { const { endFound, valid, check } = one(patched(bytes, [at, [bytes[at] ^ 1]])); return [endFound, valid, check] }
    expect(changed(PNG, 60)).toEqual([true, false, 'The CRC-32 of chunk 2 (IDAT) does not match'])
    expect(changed(ZIP, 60)).toEqual([true, false, expect.stringMatching(/CRC-32/)])
    expect(changed(GZIP, 60)).toEqual([true, false, 'The CRC-32 of the unpacked data does not match'])
    expect(changed(PDF, PDF.length - 9)).toEqual([true, false, expect.stringContaining('does not lead to a cross-reference table')])
    expect(changed(SQLITE, 1024)).toEqual([true, false, 'The page at byte 1024 does not look like a database page'])
  })
  it('gives the first part of a file whose end is gone', () => {
    // The end of the data, as in a truncated image. Nothing after the cut may be counted as part of the file.
    const cut = bytes => { const { hits: [hit] } = carve(bytes.slice(0, bytes.length - 40)); return [hit.type, hit.length <= bytes.length - 40, hit.endFound, hit.valid] }
    for (const [type, bytes] of [['jpeg', JPEG], ['png', PNG], ['gif', GIF.slice(100)], ['pdf', PDF], ['zip', ZIP], ['gzip', GZIP], ['sqlite', SQLITE]]) expect(cut(bytes), type).toEqual([type, true, false, false])
    // Other data after the cut, as in a cluster that was reused.
    const torn = around(new Uint8Array([...PNG.subarray(0, 200), ...zeros(300)]))[0]
    expect([torn.endFound, torn.valid, torn.check]).toEqual([false, false, expect.stringMatching(/^The structure ends at byte \d+: /)])
  })
  it('gives the last revision of a PDF, and names an archive whose start is lost', () => {
    const change = '4 0 obj\n<< /Length 0 >>\nendobj\n', table = 'xref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 5 /Root 1 0 R /Prev 0 >>\nstartxref\n', twice = new Uint8Array([...PDF, ...encode(`${change}${table}${PDF.length + change.length}\n%%EOF\n`)])
    expect(one(twice)).toMatchObject({ length: twice.length, endFound: true, valid: null })
    const second = ZIP.slice(new TextDecoder('latin1').decode(ZIP).indexOf('PK\u0003\u0004', 4))
    expect(one(second)).toMatchObject({ endFound: true, valid: false, check: expect.stringMatching(/^The directory at the end belongs to an archive that began \d+ bytes earlier\. Its first part is lost\.$/) })
  })
  it('takes an archive that contains another one as a whole, also when a second archive follows', () => {
    const outer = stored({ 'word/embeddings/list.xlsx': ZIP, 'word/document.xml': encode('<w:document/>') }), hits = around(new Uint8Array([...outer, ...ZIP]))
    expect(hits.map(hit => [hit.extension, hit.offset, hit.length, hit.valid])).toEqual([['docx', 0, outer.length, true], ['zip', outer.length, ZIP.length, true]])
    // Without its end only the members are left, and each of them is what a search by signature can still offer.
    expect(around(new Uint8Array([...outer.slice(0, outer.length - 60), ...ZIP]))[0]).toMatchObject({ endFound: false, valid: false, check: 'No central directory follows' })
  })
  it('survives a signature in the last bytes, and does not slow down on many broken starts', () => {
    for (const [type, { first }] of Object.entries(CARVERS)) for (let tail = 0; tail < 40; tail++) { const bytes = new Uint8Array(100 + first.length + tail); bytes.set(first, 100); expect(() => carve(bytes), `${type} ${tail}`).not.toThrow() }
    const starts = [[0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xda, 0, 2], [0x50, 0x4b, 3, 4, 20, ...zeros(21), 1, 0, 0, 0, 65], [...encode('%PDF-1.4\n')], [0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3, 1, 0]]
    for (const start of starts) {
      const bytes = zeros(6 << 20)
      for (let at = 0; at + 4096 <= bytes.length; at += 4096) bytes.set(start, at)
      const begin = performance.now(), { hits, more } = carve(bytes)
      expect([hits.length, more, hits.some(hit => hit.valid), performance.now() - begin < 2500]).toEqual([200, true, false, true])       // about 50 ms; one pass per start took 100 times longer
    }
  })
  it('stops checking after a limit in one search and says so', () => {
    const box = stored({ 'a.bin': zeros(1200), 'b.bin': zeros(1200) }), bytes = new Uint8Array(3 * box.length)
    for (let i = 0; i < 3; i++) bytes.set(box, i * box.length)
    expect(carve(bytes, { checked: 6000 }).hits.map(hit => [hit.length, hit.endFound, hit.valid, hit.check])).toEqual([[box.length, true, true, 'The CRC-32 of 2 of 2 members matches'], [box.length, true, true, 'The CRC-32 of 2 of 2 members matches'], [box.length, true, null, 'The CRC-32 of 1 of 2 members matches']])
    const pictures = new Uint8Array([...PNG, ...PNG, ...GZIP])
    expect(carve(pictures, { checked: 400 }).hits.map(hit => [hit.type, hit.valid, /^Not checked: this search has reached its limit/.test(hit.check)])).toEqual([['png', true, false], ['png', null, true], ['gzip', null, true]])
  })
  it('limits, aligns and selects the search', () => {
    const box = lab(sample('own-ntfs')), search = args => box.run('disk.carve', { ref: 'EV-001:/$Unallocated', ...args }), types = args => search(args).hits.map(hit => hit.type)
    expect(types()).toEqual(['jpeg', 'png', 'pdf', 'zip', 'gif', 'sqlite', 'gzip'])
    expect(types({ align: 512 })).toEqual(['jpeg', 'png', 'pdf', 'zip', 'sqlite', 'gzip'])       // the GIF starts 100 bytes into its cluster
    expect(types({ types: ['gif', 'pdf'] })).toEqual(['pdf', 'gif'])
    expect([search({ limit: 3 }).more, types({ limit: 3 })]).toEqual([true, ['jpeg', 'png', 'pdf']])
    expect(() => search({ types: ['exe'] })).toThrow('Unknown file type for carving: exe')
  })
  it('marks a hit that runs over separate free areas', () => {
    const { extents } = lab(sample('own-fat16')).at('EV-001:/$Unallocated').entry, [first, second] = extents, split = 100
    const { run } = lab(patched(sample('own-fat16'), [first.offset + first.length - split, PNG.subarray(0, split)], [second.offset, PNG.subarray(split)])), [hit] = run('disk.carve', { ref: 'EV-001:/$Unallocated' }).hits
    expect(hit).toMatchObject({ type: 'png', valid: true, pieces: 2, offset: first.length - split, imageOffset: first.offset + first.length - split })
    expect(run('disk.carve', { ref: 'EV-001' }).hits.find(item => item.type === 'png')).toMatchObject({ endFound: false, valid: false })      // on the volume itself, used clusters lie between the two halves
  })
  it('keeps a recovered file as derived artifact that can be opened', () => {
    const { run, state } = lab(sample('own-ntfs')), ref = 'EV-001:/$Unallocated', hit = run('disk.carve', { ref, types: ['zip'] }).hits[0], record = run('disk.carveExtract', { ref, offset: hit.offset, length: hit.length, type: hit.type })
    expect(record).toEqual({ id: 'DV-001', parent: ref, name: hit.name, method: 'Carved by signature', size: ZIP.length, sha256: sha(ZIP) })
    expect(run('fs.list', { ref: 'DV-001' }).entries.map(entry => entry.path)).toEqual(['/list.csv', '/notes/readme.txt', '/notes'])
    expect(run('disk.carveExtract', { ref, offset: hit.offset, length: hit.length })).toEqual(record)       // the same content is not added twice
    expect(run('disk.carveExtract', { ref, offset: hit.offset + 1, length: 10 })).toMatchObject({ id: 'DV-002', name: `carved-${(hit.offset + 1).toString(16).padStart(8, '0')}.bin` })
    for (const [offset, length] of [[-1, 10], [0, 0], [0.5, 10], [state.store.bytes('EV-001').length, 1], ['0', 5]]) expect(() => run('disk.carveExtract', { ref, offset, length })).toThrow('is outside the')
  })
})

describe('damaged input', () => {
  /** Uses all that the workbench can ask of an image. A FormatError is a clear answer; any other error is a defect. */
  function exercise(bytes) {
    const store = { isDerived: () => false, item: () => ({ name: 'disk.dd', size: bytes.length }), bytes: () => bytes }, state = { store, vfs: createVfs(store) }
    const attempt = step => { try { return step() } catch (error) { if (error instanceof FormatError) return null; throw error } }
    const run = (op, args) => JSON.stringify(attempt(() => structuredClone(dispatch(state, op, args)))), entriesOf = ref => attempt(() => list(state.vfs, ref))?.entries ?? []
    const top = entriesOf('EV-001'), volumes = top.filter(entry => entry.open).map(entry => entry.ref)
    run('disk.layout', { ref: 'EV-001' })
    for (const volume of volumes.length ? volumes : ['EV-001']) {
      run('disk.layout', { ref: volume }); run('disk.slack', { ref: volume })
      for (const { ref, size, dir, virtual, implied } of entriesOf(volume)) {
        const data = attempt(() => resolve(state.vfs, ref).bytes())
        if (data && !dir && data.length !== size) throw new Error(`${ref} declares ${size} bytes and gives ${data.length}`)
        if (!virtual && !implied) { run('disk.istat', { ref }); run('disk.slack', { ref }) }
      }
    }
  }
  /** Damage in the metadata only. The shared helper hits mostly free space and file content, where nothing is parsed. */
  function metadataDamage(bytes, rounds) {
    let seed = 5
    const next = limit => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor(seed / 2 ** 32 * limit) }, problems = [], used = []
    for (const { kind, label, extents } of open(bytes).extra.regions) if (kind !== 'bad' && !/UpCase|LogFile|AttrDef|Journal$/.test(label)) for (const { offset, length } of extents) for (let at = offset; at < Math.min(offset + length, bytes.length); at++) if (bytes[at]) used.push(at)
    for (let i = 0; i < rounds; i++) {
      const patches = Array.from({ length: 1 + next(3) }, () => [used[next(used.length)], Array(1 << next(4)).fill([0, 0xff, next(256)][next(3)])]).map(([at, values]) => [Math.min(at, bytes.length - values.length), values]), begin = performance.now()
      try { exercise(patched(bytes, ...patches)) } catch (error) { problems.push(`${JSON.stringify(patches)}: ${error.name}: ${error.message}`) }
      if (performance.now() - begin > 1000) problems.push(`${JSON.stringify(patches)}: slow`)
    }
    return problems
  }
  for (const [type, index, rounds] of [['FAT', 0, 100], ['NTFS', 1, 20], ['ext4', 2, 100]]) it(`${type}: a truncated or changed volume gives a result or a clear error`, () => {
    expect(damageReport(exercise, volumeOf('own-gpt', index), { rounds })).toEqual([])
  })
  it('partition tables: the same', () => { for (const name of ['own-gpt', 'own-mbr']) expect(damageReport(exercise, sample(name), { rounds: 5 })).toEqual([]) })
  for (const [name, rounds] of [['own-fat12', 20], ['own-ext4', 16], ['foreign-ntfs', 4]]) it(`${name}: changed metadata`, () => expect(metadataDamage(sample(name), rounds)).toEqual([]))
  it('NTFS in a partition: changed metadata', () => expect(metadataDamage(volumeOf('own-gpt', 1), 25)).toEqual([]))
  it('change journal and carving', () => {
    const journal = open(sample('own-ntfs')).entries.find(entry => entry.path === '/$Extend/$UsnJrnl:$J').read()
    expect(damageReport(disk.readers.usnjrnl, journal.slice(8192))).toEqual([])
    for (const [bytes] of strays('own-ntfs')) expect(damageReport(carve, bytes)).toEqual([])
  })
})
