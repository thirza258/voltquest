import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { concat, encode, hex, indexOf, u32 } from '../bytes.js'
import { crc32 } from '../checksum.js'
import { createState, dispatch } from '../dispatch.js'
import { EvidenceStore } from '../evidence.js'
import { parseRef, sameRef } from '../refs.js'
import { identify } from '../signatures.js'
import { fromFiletime } from '../time.js'
import { createVfs } from '../vfs.js'
import { parseXml } from '../xml.js'
import { damageReport } from './robustness.js'
import windows from './windows.js'
import { parseCompound, parseDestList } from './windows-cfb.js'
import { parseLink } from './windows-lnk.js'
import { expandMam, expandXpress } from './windows-mam.js'
import { parsePrefetch, prefetchHash } from './windows-prefetch.js'
import { Hive } from './windows-regf.js'

const dir = new URL('../../../../../scripts/forensics_cases/golden/windows/', import.meta.url), golden = JSON.parse(readFileSync(new URL('golden.json', dir), 'utf8')), files = new Map()
const digest = (bytes, kind = 'sha1') => createHash(kind).update(bytes).digest('hex')
/** The bytes of a sample. They are shared, so tests that change them take a copy. */
function sample(name) {
  if (!files.has(name)) { const { file, sha256 } = golden.samples[name], raw = readFileSync(new URL(file, dir)), bytes = new Uint8Array(file.endsWith('.gz') ? gunzipSync(raw) : raw); expect(digest(bytes, 'sha256')).toBe(sha256); files.set(name, bytes) }
  return files.get(name)
}
const patched = (bytes, ...patches) => { const out = bytes.slice(); for (const [offset, values] of patches) out.set(values, offset); return out }
const word = value => [value & 255, (value >> 8) & 255, (value >> 16) & 255, value >>> 24]
const read = (name, bytes = sample(name)) => { const { type, name: evidence } = golden.samples[name]; return windows.readers[type](bytes, { name: evidence }) }
const rowOf = (view, id) => view.rows.find(row => row.id === id)
const texts = view => Object.fromEntries(view.rows.map(row => [row.id, row.text]))
/** An open case with working copies of the given `[name, bytes]` items as EV-001, EV-002 and so on. */
function lab(...items) {
  const store = new EvidenceStore('test')
  items.forEach(([name, bytes], i) => { const id = `EV-00${i + 1}`; store.load({ id, name }, bytes); store.makeCopy(id) })
  const state = { ...createState(), store, vfs: createVfs(store) }
  // Results cross the worker boundary as JSON-like data: no BigInt, no functions.
  return { state, run: (op, args) => { const out = dispatch(state, op, args); JSON.stringify(out); return structuredClone(out) } }
}
const evidence = name => [golden.samples[name].name, sample(name)]

// -- The same forms that crosscheck/windows.py writes ------------------------------------------------------------------------
const listing = (rows, limit = 400) => rows.length <= limit ? { rows } : { count: rows.length, sha1: digest(rows.map(row => JSON.stringify(row)).join('\n')) }
const short = data => data.length <= 24 ? hex(data) : `sha1:${digest(data)}`
const plain = value => /^\{[0-9A-F-]{36}\}$/i.test(value) ? value.toLowerCase() : /^0x[0-9a-f]+$/i.test(value) ? `0x${BigInt(value).toString(16)}` : value
/** One event as [place, text] pairs, such as ["EventData/Data[LogonType]", "3"]. */
function eventRows(xml) {
  const rows = [], walk = (node, path) => {
    const label = node.name === 'Data' ? node.attributes.Name : null, place = `${path}${path && '/'}${node.name}${label ? `[${label}]` : ''}`
    for (const name of Object.keys(node.attributes).sort()) if (name !== 'xmlns' && !(label && name === 'Name')) rows.push([`${place}@${name}`, plain(node.attributes[name])])
    for (const child of node.children) walk(child, place)
    if (!node.children.length) rows.push([place, plain(node.text)])
  }
  for (const part of parseXml(xml).children) walk(part, '')
  return rows
}
const byName = (x, y) => x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0
const without = (value, ...names) => Object.fromEntries(Object.entries(value).filter(([name]) => !names.includes(name)))

const READINGS = {
  evtx(name) {
    const view = read(name), live = view.rows.filter(row => !row.recovered), slack = view.rows.filter(row => row.id.startsWith('slack/') && row.cells.Recovered === 'unused chunk space')
    return { ids: live.map(row => Number(row.id.replace('record/', ''))), damaged: view.info['Damaged records'] > 0 || view.warnings.some(text => /checksum/.test(text)), recovered: slack.map(row => Number(row.id.replace('slack/', ''))), ...listing(live.map(row => eventRows(row.raw)), 40) }
  },
  regf(name) {
    const hive = new Hive(sample(name)), rows = [], time = key => key.written?.raw ?? '0', entry = value => [value.name, value.type, hive.data(value).data.length, short(hive.data(value).data)]
    for (const key of hive.keys) { rows.push(['key', key.path, time(key)]); for (const value of hive.values(key)) rows.push(['value', key.path, ...entry(value)]) }
    const { keys, orphans } = hive.recover(), gone = [...hive.keys.flatMap(key => key.removed), ...keys.flatMap(key => key.values), ...orphans]
    return { stored: hive.name, keys: hive.keys.length, values: rows.length - hive.keys.length, deletedKeys: keys.map(key => [key.path, time(key), key.values.map(value => value.name).sort()]).sort(byName), deletedValues: gone.map(entry).sort(byName), ...listing(rows) }
  },
  lnk(name) {
    const link = parseLink(sample(name)), { info, strings, tracker } = link, second = stamp => stamp ? stamp.iso.slice(0, 19) : null
    const number = item => item.reference ? item.reference.sequence * 2 ** 48 + item.reference.entry : 0
    return {
      ...Object.fromEntries(['created', 'modified', 'accessed'].map(key => [key, link[key]?.raw ?? '0'])), size: link.size, attributes: link.attributes, local: info.local ? link.target : null, network: info.network ? link.target : null,
      volume: info.volume ? [info.volume.type, info.volume.serial, info.volume.label] : [0, 0, null], description: strings.description ?? null, relative: strings.relativePath ?? null, working: strings.workingDirectory ?? null, arguments: strings.arguments ?? null, icon: strings.icon ?? null,
      machine: tracker?.machine ?? null, ids: ['volume', 'file', 'birthVolume', 'birthFile'].map(key => tracker?.[key].text ?? null),
      items: link.items.map(item => item.kind === 'root folder' ? ['root_folder', item.folder] : ['file', 'folder'].includes(item.kind) ? ['file_entry', item.name, item.size, second(item.modified), second(item.created), second(item.accessed), number(item)] : [item.kind.replace(' ', '_'), item.name]),
    }
  },
  prefetch(name, bytes = sample(name)) {
    const file = parsePrefetch(bytes)
    return {
      version: file.version, program: file.name, hash: file.hash.toString(16).toUpperCase().padStart(8, '0'), runCount: file.count, runs: file.runs.map(stamp => stamp.raw), volumes: file.volumes.map(volume => [volume.device, volume.serial.toString(16).toUpperCase().padStart(8, '0'), volume.created.raw]),
      ...listing(file.files.map(({ path, reference }) => [path, reference.sequence * 2 ** 48 + reference.entry]), 60),
    }
  },
  'prefetch-mam'(name) { const expanded = expandMam(sample(name)); return { ...READINGS.prefetch(name, expanded), expanded: digest(expanded) } },
  cfb(name) {
    const file = parseCompound(sample(name)), streams = file.nodes.filter(node => node.type === 2), list = streams.find(node => node.name === 'DestList')
    expect(file.warnings).toEqual([])
    const out = { streams: Object.fromEntries(streams.map(node => [node.name, [node.size, digest(file.content(node))]])) }
    if (!list) return out
    const { version, entries } = parseDestList(file.content(list))
    return { ...out, version, entries: entries.map(entry => ({ number: entry.number, path: entry.path, computer: entry.host, used: entry.used.raw, pin: entry.pin, uses: entry.uses, file: entry.file.text })) }
  },
  'jumplist-custom'(name) {
    const view = read(name)
    return { links: Array.from({ length: view.info.Entries }, (_, i) => [rowOf(view, `entry/${i + 1}/time/created`).stamp.raw, rowOf(view, `entry/${i + 1}/time/modified`).stamp.raw, Number(rowOf(view, `entry/${i + 1}/target/size`).cells.Value)]) }
  },
  'recycle-info'(name) { const view = read(name); return { version: view.info['Format version'], size: Number(view.info['Original size']), deleted: rowOf(view, 'deleted').stamp.raw, path: view.info['Original path'] } },
}

describe('readings of other tools', () => {
  it.each(Object.keys(golden.samples))('%s is identified by content and read the same way', name => {
    const { type, name: evidenceName, reading } = golden.samples[name]
    const found = identify(sample(name), evidenceName)
    expect(found.type).toBe(type)
    // A $I record keeps the extension of the deleted file, so its extension says nothing about its own format.
    if (type !== 'recycle-info') expect(found.mismatch).toBe(false)
    expect(READINGS[type](name)).toEqual(reading)
  })
  it('names the tools and the reasons for every accepted difference', () => {
    for (const { type } of Object.values(golden.samples)) if (type !== 'prefetch-mam') expect(Object.values(golden.tools[type]).every(version => /^\d/.test(version))).toBe(true)
    for (const { reason, values } of Object.values(golden.known)) { expect(reason).toMatch(/\w/); expect(values).toBeGreaterThan(0) }
  })
})

describe('meaning of registry data', () => {
  const at = text => `${text.replace(' ', 'T').slice(0, 19)}${/\.\d+/.test(text) ? `${/\.\d+/.exec(text)[0]}0` : ''}Z`, said = golden.artifacts
  const find = (view, pattern) => view.rows.filter(row => pattern.test(row.id)), one = (view, pattern) => { const found = find(view, pattern); expect(found).toHaveLength(1); return found[0] }

  it('agrees with regipy on the activity of a user', () => {
    const view = read('NTUSER.DAT'), started = find(view, /\\Count\//).filter(row => row.stamp)
    expect(started).toHaveLength(said.userAssist.length)
    for (const [path, runs, focus, shown, last] of said.userAssist) {
      const row = started.find(item => item.text.includes(path.split('%').at(-1)))
      expect(row).toMatchObject({ kind: 'Program last started (UserAssist)', stamp: { iso: at(last), source: 'FILETIME' } })
      expect(row.cells.Decoded).toMatch(new RegExp(`: program started ${runs} times, in focus ${focus} times for ${(shown / 1000).toFixed(1)} s, last ${at(last)}$`))
    }
    expect(started.map(row => row.cells.Decoded.split(':')[0])).toEqual(['{System32}\\cmd.exe', '{Program Files}\\Fabrikam\\Sync\\sync.exe', 'Microsoft.Windows.Explorer'])
    expect(one(view, /RunMRU\/MRUList$/).cells.Decoded).toBe(`Newest first: ${said.runMru.map(([letter, command]) => `${letter} (${command.replace(/\\1$/, '')})`).join(', ')}`)
    expect([...one(view, /RecentDocs\/MRUListEx$/).cells.Decoded.matchAll(/\(([^)]+)\)/g)].map(match => match[1])).toEqual(said.recentDocs)
    expect(one(view, /\\Run\/Sync$/).cells.Decoded).toBe('Starts at every logon of this user')
  })
  it('agrees with regipy on the computer', () => {
    const view = read('SYSTEM'), usb = said.usbStorage, key = one(view, /USBSTOR\\[^\\]+\\[^\\/]+$/)
    const bam = view.rows.filter(row => row.kind === 'Program last run (BAM)')
    expect(bam.map(row => [/(S-1-5-21[\d-]+)\//.exec(row.id)[1], row.cells.Value, row.stamp.iso])).toEqual(said.bam.map(([sid, path, last]) => [sid, path, at(last)]))
    expect(key.cells.Decoded).toBe('USB storage device: vendor Fabrikam, product Data Stick, revision 1.00, serial number FB0042001987')
    expect([usb.manufacturer, usb.title, usb.version, usb.serial_number]).toEqual(['Ven_Fabrikam', 'Prod_Data_Stick', 'Rev_1.00', 'FB0042001987&0'])
    for (const [kind, time] of [['Device first installed', usb.first_installed], ['Device last connected', usb.last_connected], ['Device last removed', usb.last_removed]]) {
      const row = view.rows.find(item => item.kind === kind && item.id.includes('USBSTOR'))
      expect(row.stamp.iso).toBe(at(time)); expect(row.text).toContain('serial number FB0042001987')
    }
    expect(one(view, /ShutdownTime$/)).toMatchObject({ kind: 'Last clean shutdown' }); expect(one(view, /ShutdownTime$/).stamp.iso.slice(0, 19)).toBe(at(said.shutdown).slice(0, 19))
    expect(one(view, /ComputerName\\ComputerName\/ComputerName$/).cells.Data).toBe(said.computer)
    expect([one(view, /Parameters\/NV%20Hostname$|Parameters\/NV Hostname$/).cells.Data, one(view, /Parameters\/NV Domain$/).cells.Data]).toEqual(said.host)
    expect(one(view, /TimeZoneKeyName$/).cells.Data).toBe(said.timeZone[0]); expect(said.timeZone[1]).toBe(-420)
    expect(one(view, /ActiveTimeBias$/).cells.Decoded).toBe('Offset in force: UTC+07:00')
    expect(find(view, /MountedDevices\//).map(row => row.cells.Decoded).sort()).toEqual(expect.arrayContaining(['GPT partition {0b1c2d3e-0001-4000-8000-000000000001}', 'Partition of an MBR disk: disk signature 1A2B3C4D, starts at byte 1048576']))
    expect(one(view, /FabrikamSync\/Start$/).cells.Decoded).toBe('Starts automatically')
  })
  it('agrees with regipy on Windows, networks, users and programs', () => {
    const view = read('SOFTWARE'), profile = Object.fromEntries(find(view, /Profiles\\\{[^/]+\//).map(row => [row.cells.Value, row]))
    expect([profile.ProfileName.cells.Data, profile.NameType.cells.Decoded]).toEqual([said.network.name, `${said.network.type} network`])
    // These two values are SYSTEMTIME structures in local time, so they get no UTC time before the clock of the computer is set.
    for (const [name, time] of [['DateCreated', said.network.created], ['DateLastConnected', said.network.connected]]) { expect(profile[name].stamp.zone).toBe('local'); expect(profile[name].stamp.iso.slice(0, 19)).toBe(time) }
    expect(one(view, /InstallDate$/)).toMatchObject({ kind: 'Windows installed', stamp: { iso: at(said.installed) } })
    expect([/(S-1-5-21[\d-]+)\//.exec(one(view, /ProfileImagePath$/).id)[1], one(view, /ProfileImagePath$/).cells.Data]).toEqual(said.profile)
    const programs = read('Amcache.hve'), [[path, sha1, size, linked, written]] = said.amcache, value = name => one(programs, new RegExp(`/${name}$`))
    expect([value('LowerCaseLongPath').cells.Data, value('FileId').cells.Decoded, value('Size').cells.Data, value('LinkDate').cells.Data]).toEqual([path, `SHA-1 ${sha1}`, String(size), linked])
    expect(value('LinkDate').stamp).toMatchObject({ iso: '2024-06-01T10:00:00Z', zone: 'utc' })
    expect(one(programs, /tool\.exe\|[0-9a-f]+$/).stamp.iso).toBe(at(written))
  })
  it('recognises which hive a file is', () => {
    expect(['NTUSER.DAT', 'SYSTEM', 'SOFTWARE', 'Amcache.hve', 'list-lh.hve'].map(name => read(name).info.Hive)).toEqual(['NTUSER.DAT', 'SYSTEM', 'SOFTWARE', 'Amcache.hve', 'unknown'])
  })
})

describe('event logs', () => {
  it('describes known events in one sentence', () => {
    expect(texts(read('Security.evtx'))).toEqual({
      'record/4100': 'Logon succeeded: ana from 192.0.2.14 (type 3)', 'record/4101': 'Logon failed: ana from 192.0.2.14 (type 3), wrong password', 'record/4102': 'Logoff: ana (type 2)',
      'record/4105': 'Logon with explicit credentials: user used the account svc for localhost', 'record/4106': 'Special privileges assigned to the new logon of user', 'record/4107': 'Process started by user: cmd /c "echo <a> & bü" (parent C:\\Windows\\explorer.exe)',
      'record/4108': 'Service installed by user: Upd (C:\\ProgramData\\upd.exe)', 'record/4109': 'Scheduled task created: \\Upd by user', 'record/4110': 'Account created: helpdesk2 by user',
      'record/4111': 'Member added to the local group Administrators: S-1-5-21-1004336348-1177238915-682003330-1002 by user', 'record/4112': 'Account deleted: helpdesk2 by user',
      'record/4113': 'System time changed from 2026-03-02T10:11:57.3102500Z to 2026-03-02T09:52:57.3102500Z by user (C:\\Windows\\System32\\SystemSettingsAdminFlows.exe)', 'record/4114': 'Security log cleared by ana',
    })
    expect(texts(read('System.evtx'))).toEqual({
      'record/1': 'The event log service started; this happens at system start', 'record/2': 'System time changed from 2026-03-02T11:11:57.3102500Z to 2026-03-02T09:42:57.3102500Z (\\Device\\HarddiskVolume3\\Windows\\System32\\svchost.exe)',
      'record/3': 'Service installed: Upd (C:\\ProgramData\\upd.exe), auto start, runs as LocalSystem', 'record/4': 'Service Upd entered the state running', 'record/5': 'Log Windows PowerShell cleared by ana', 'record/6': 'The event log service stopped; this happens at a clean shutdown',
    })
    expect(Object.values(texts(read('ForwardedEvents.evtx'))).slice(2)).toEqual([
      'Scheduled task registered: \\Upd by WS-01\\user', 'Task \\Upd started the action C:\\ProgramData\\upd.exe', 'Remote Desktop logon: WS-01\\ana from 198.51.100.7 (session 2)', 'Remote Desktop disconnected: WS-01\\ana from 198.51.100.7 (session 2)',
      'Disk connected: Fabrikam Stick, serial number FB0042001987, 8004304896 bytes', 'Disk removed: Fabrikam Stick, serial number FB0042001987',
      'Drivers were loaded for a newly found device: SWD\\WPDBUSENUM\\_??_USBSTOR#DISK&VEN_FABRIKAM&PROD_STICK&REV_1.00#FB0042001987&0#{53F56307-B6BF-11D0-94F2-00A0C91EFB8B}',
      'Process started by WS-01\\user: tool.exe -q (parent C:\\Windows\\explorer.exe)', 'Network connection: C:\\Users\\ana\\Downloads\\tool.exe to 203.0.113.9:443 (tcp)', 'File created: C:\\Users\\ana\\AppData\\Local\\Temp\\a.bin by C:\\Users\\ana\\Downloads\\tool.exe',
      'Registry value set: HKU\\S-1-5-21\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\\Upd = C:\\ProgramData\\upd.exe by C:\\Users\\ana\\Downloads\\tool.exe', 'DNS query: cdn.files.example by C:\\Users\\ana\\Downloads\\tool.exe, answer 203.0.113.9;',
    ])
  })
  it('puts the system fields first and keeps the names of the event data', () => {
    const view = read('Security.evtx'), logon = rowOf(view, 'record/4100')
    expect(view.columns.slice(0, 9)).toEqual(['TimeCreated', 'EventID', 'Provider', 'Level', 'Computer', 'Channel', 'TargetUserName', 'IpAddress', 'LogonType'])
    expect(logon.cells).toMatchObject({ TimeCreated: '2026-03-02T09:41:57.3102500Z', EventID: '4624', Provider: 'Microsoft-Windows-Security-Auditing', Level: 'Information', Computer: 'WS-01.lab.example', Channel: 'Security', EventRecordID: '4100', Keywords: 'Audit Success', 'Execution.ProcessID': '688', LogonType: '3', TargetLogonId: '0x2f1c5' })
    expect(rowOf(view, 'record/4101').cells.Keywords).toBe('Audit Failure')
    expect(logon.stamp).toMatchObject({ iso: '2026-03-02T09:41:57.3102500Z', source: 'FILETIME', zone: 'utc' })
    // Event 104 has a field named Channel of its own; the system column must keep the channel of the event.
    expect(rowOf(read('System.evtx'), 'record/5').cells).toMatchObject({ Channel: 'System', 'EventData.Channel': 'Windows PowerShell' })
    expect(Object.values(logon.cells).every(value => typeof value === 'string')).toBe(true)
    expect(rowOf(read('ForwardedEvents.evtx'), 'record/1').cells.ScriptBlockText).toBe('Get-ChildItem C:\\Users | Export-Csv out.csv\r\n# ünï © 😀')
  })
  it('reports gaps in the record ids', () => {
    const { info, warnings } = read('Security.evtx')
    expect(info).toEqual({ Format: 'EVTX 3.1', Channel: 'Security', Computer: 'WS-01.lab.example', Chunks: 1, Records: 13, 'First record id': 4100, 'Last record id': 4114, 'Missing record ids': 2, 'Damaged records': 0, 'Recovered records': 0, 'Old copies left out': 0, 'Closed cleanly': 'yes', 'Exported or forwarded': 'no' })
    expect(warnings).toEqual([expect.stringMatching(/^Record ids are not continuous: 2 ids are missing \(4103 to 4104\)\./)])
    expect(read('System.evtx').warnings).toEqual([])
  })
  it('finds records that were hidden or left behind', () => {
    const view = read('tampered.evtx'), extra = view.rows.filter(row => row.recovered)
    expect(view.info).toMatchObject({ Records: 129, 'Recovered records': 3, 'Missing record ids': 1, 'Closed cleanly': 'no' })
    expect(extra.map(row => [row.id, row.kind, row.text])).toEqual([
      ['slack/41', 'Failed logon (recovered)', 'Logon failed: user40 from 198.51.100.7 (type 3), wrong password [recovered from unused space inside record 40]'],
      ['slack/17', 'Logon (recovered)', 'Logon succeeded: ghost from 127.0.0.1 (type 2) [recovered from unused chunk space]'], ['slack/18', 'Logoff (recovered)', 'Logoff: ghost (type 2) [recovered from unused chunk space]'],
    ])
    // The live records 17 and 18 are other events. The old ones must not take their ids.
    expect(rowOf(view, 'record/17').text).toContain('user16')
    expect(view.columns.at(-1)).toBe('Recovered')
    expect(view.warnings).toEqual([expect.stringMatching(/not closed cleanly/), expect.stringMatching(/^3 records were found outside the list of live records/), expect.stringMatching(/1 id is missing \(41\)/)])
  })
  it('notices changed bytes', () => {
    const log = sample('Security.evtx'), name = indexOf(log, encode('a\0n\0a\0'), 4096 + 512), changed = patched(log, [name, encode('b\0o\0b\0')])
    expect(rowOf(read('Security.evtx', changed), 'record/4100').text).toBe('Logon succeeded: bob from 192.0.2.14 (type 3)')
    expect(read('Security.evtx', changed).warnings[0]).toMatch(/^Chunk 0: the checksum of the event records does not match/)
    expect(read('Security.evtx', patched(log, [24, [99]])).warnings.slice(0, 1)).toEqual([expect.stringMatching(/checksum of the file header does not match/)])
    expect(read('Security.evtx', patched(log, [4096 + 200, [9]])).warnings[0]).toMatch(/^Chunk 0: the checksum of the chunk header does not match/)
    const again = patched(log, [24, word(9000)]); again.set(word(crc32(again.subarray(0, 120))), 124)
    expect(read('Security.evtx', again).warnings.at(-1)).toBe('The file header expects record 9000 next, but the last record present is 4114.')
  })
  it('reads what is left of a damaged log', () => {
    const log = sample('tampered.evtx'), whole = read('tampered.evtx'), second = 4096 + 65536, start = 4096 + 512
    const lost = read('tampered.evtx', patched(log, [second, [0, 0, 0, 0]])), kept = whole.rows.filter(row => row.recovered || Number(row.cells.EventRecordID) > 41)
    expect(lost.warnings.join('\n')).toMatch(/Chunk 1 has no valid header; \d+ records in it were found by signature/)
    expect(lost.rows.filter(row => row.cells.Recovered === 'a chunk without a valid header').length).toBeGreaterThan(10)
    expect(lost.rows.length).toBe(whole.rows.length); expect(kept.length).toBeGreaterThan(0)
    // Without its signature a record is lost, but the ones behind it stay what they are: live records.
    const one = start + u32(log, start + 4), third = one + u32(log, one + 4), headless = read('tampered.evtx', patched(log, [third, [0]]))
    expect(headless.warnings.join('\n')).toMatch(new RegExp(`Chunk 0: the record at chunk offset ${third - 4096} is damaged\\. The reader went on with the next complete record`))
    expect(headless.warnings.join('\n')).toMatch(/2 ids are missing \(3, 41\)/)
    expect(headless.rows.filter(row => !row.recovered).map(row => row.id)).toEqual(whole.rows.filter(row => !row.recovered && row.id !== 'record/3').map(row => row.id))
    const cut = read('tampered.evtx', log.subarray(0, second + 1000))
    expect(cut.warnings.join('\n')).toMatch(/The file ends inside a chunk: 1000 bytes/); expect(cut.info.Chunks).toBe(1)
    // Two copies of one chunk: every id stays unique, and only the second copy gets the offset.
    const chunk = sample('System.evtx').subarray(4096), twice = read('System.evtx', concat([sample('System.evtx'), chunk]))
    expect(twice.rows.map(row => row.id).slice(5, 8)).toEqual(['record/6', expect.stringMatching(/^record\/1@0x11[0-9a-f]{3}$/), expect.stringMatching(/^record\/2@0x/)])
    expect(new Set(twice.rows.map(row => row.id)).size).toBe(12)
    // A record with an impossible template stays in the table as a damaged one.
    const broken = patched(sample('System.evtx'), [4096 + 512 + 24, [0x7f]]), view = read('System.evtx', broken)
    expect(rowOf(view, 'record/1')).toMatchObject({ kind: 'Damaged record', stamp: { iso: '2026-03-02T09:41:57.3102500Z' } }); expect(view.info['Damaged records']).toBe(1)
  })
  it('lists a record that was only half written', () => {
    // A record ends with a copy of its size. In a copy of a log that was in use, the end of the last record can still be empty.
    const log = sample('System.evtx'), end = 4096 + u32(log, 4096 + 48), half = patched(log, [end - 40, new Uint8Array(40)]), view = read('System.evtx', half)
    expect(view.rows.map(row => row.id)).toEqual(['record/1', 'record/2', 'record/3', 'record/4', 'record/5', 'record/6']); expect(view.info['Damaged records']).toBe(1)
    expect(view.rows[5]).toMatchObject({ kind: 'Damaged record', text: expect.stringMatching(/^Record 6 could not be decoded: its end is missing or was changed\./), cells: { EventRecordID: '6' }, stamp: rowOf(read('System.evtx'), 'record/6').stamp })
    // Other data that starts with two asterisks does not pass for a record: its number is not the next one.
    const start = 4096 + u32(log, 4096 + 44); expect(read('System.evtx', patched(half, [start + 8, word(77)])).rows).toHaveLength(5)
  })
  it('compares the number in the header of a record with the one inside', () => {
    const log = sample('System.evtx'), start = 4096 + 512, second = start + u32(log, start + 4), text = view => view.warnings.filter(item => /another number/.test(item))
    expect(text(read('System.evtx'))).toEqual([]); expect(text(read('System.evtx', patched(log, [second + 8, word(900)])))).toEqual([expect.stringMatching(/^1 record has another number in the header than in the event \(2\)\./)])
    // The events of a collector keep the numbers of their own computers, so all of them differ.
    let at = start; const own = log.slice(); for (let id = 71; at < 4096 + u32(log, 4096 + 48); id++) { own.set(word(id), at + 8); at += u32(log, at + 4) }
    const view = read('System.evtx', own); expect(text(view)).toEqual([]); expect(view.info['Exported or forwarded']).toBe('yes'); expect(view.rows[0].id).toBe('record/1')
  })
})

describe('registry hives', () => {
  const hive = name => new Hive(sample(name))
  it('gives rows for keys, values and deleted cells', () => {
    const view = read('NTUSER.DAT'), folder = 'Software\\Fabrikam\\Test ünï'
    expect(view.columns).toEqual(['Key', 'Value', 'Type', 'Data', 'Decoded', 'Recovered'])
    expect(rowOf(view, `key/${folder}`)).toMatchObject({ kind: 'Key last written', stamp: { iso: '2026-03-02T09:55:57.3102500Z' }, cells: { Key: folder, Value: '' } })
    const cells = name => { const { Type, Data } = rowOf(view, `key/${folder}/${name}`).cells; return [Type, Data] }
    expect(['(default)', 'Zero', 'Three', 'Text', 'Number', 'Big', 'List', 'Path', '名前'].map(cells)).toEqual([['REG_SZ', 'default text'], ['REG_BINARY', ''], ['REG_BINARY', '01 02 03'], ['REG_SZ', 'ünï €'], ['REG_DWORD', '4294967295'], ['REG_QWORD', '9223372036854775813'], ['REG_MULTI_SZ', 'a | b | ünï'], ['REG_EXPAND_SZ', '%SystemRoot%\\x'], ['REG_SZ', 'wide name']])
    expect(cells('Large')[1]).toMatch(/ … \(51200 bytes\)$/)
    expect(view.rows.filter(row => row.recovered).map(row => [row.id, row.kind, row.cells.Recovered])).toEqual([
      [`deleted/${folder}/Secret`, 'Registry value (deleted)', 'deleted value of a key that still exists'], [`deleted/${folder}/Blob`, 'Registry value (deleted)', 'deleted value of a key that still exists'],
      ['deleted/Software\\Wiper', 'Deleted key last written', 'deleted key'], ['deleted/Software\\Wiper/LastTarget', 'Registry value (deleted)', 'value of a deleted key'], ['deleted/Software\\Wiper/Count', 'Registry value (deleted)', 'value of a deleted key'],
      ['deleted/Software\\Wiper\\Jobs', 'Deleted key last written', 'deleted key'], ['deleted/Software\\Wiper\\Jobs/1', 'Registry value (deleted)', 'value of a deleted key'],
    ])
    expect(view.warnings).toEqual([expect.stringMatching(/^2 deleted keys and 5 deleted values were found in free cells/)])
    expect(new Set(view.rows.map(row => row.id)).size).toBe(view.rows.length)
    // Every record id must survive the reference syntax.
    for (const row of view.rows) expect(parseRef(`EV-001#${row.id}`)?.record).toBe(row.id)
  })
  it('warns about unfinished changes and a wrong header', () => {
    expect(read('SYSTEM').info['Unfinished changes']).toBe('yes'); expect(read('SYSTEM').warnings[0]).toMatch(/^The two sequence numbers differ \(\d+ and \d+\): the last changes are still in the transaction logs/)
    const bytes = sample('SOFTWARE'), changed = read('SOFTWARE', patched(bytes, [12, [1]]))
    expect(changed.warnings[0]).toMatch(/header checksum is wrong/); expect(changed.rows).toHaveLength(read('SOFTWARE').rows.length)
    expect(read('SOFTWARE', bytes.subarray(0, 4096 + 4096)).warnings.join('\n')).toMatch(/The header announces \d+ bytes of data, but the file holds only 4096/)
    expect(() => read('SOFTWARE', patched(bytes, [28, [1]]))).toThrow(/transaction log, not a hive/)
    expect(() => read('SOFTWARE', patched(bytes, [24, [1]]))).toThrow('Registry format 1.1 is not supported')
    expect(() => read('SOFTWARE', patched(bytes, [36, [0xff, 0xff, 0xff, 0x0f]]))).toThrow('The root key of this hive is missing or damaged')
  })
  it('does not follow a loop in the key lists', () => {
    const bytes = sample('list-lf.hve').slice(), tree = hive('list-lf.hve'), few = tree.byPath.get('few'), list = 4096 + few.childList + 4
    bytes.set(word(few.offset), list + 4)
    const view = read('list-lf.hve', bytes)
    expect(view.info.Keys).toBe(tree.keys.length - 1); expect(view.warnings.join('\n')).toMatch(/1 subkey could not be read/)
  })
  it('reads big data and says what is missing', () => {
    const tree = hive('NTUSER.DAT'), large = tree.values(tree.byPath.get('software\\fabrikam\\test ünï')).find(value => value.name === 'Large'), at = 4096 + large.dataOffset + 4
    expect(tree.data(large).data).toHaveLength(51200)
    const broken = new Hive(patched(sample('NTUSER.DAT'), [4096 + u32(sample('NTUSER.DAT'), at + 4) + 4 + 8, [0xff, 0xff, 0xff, 0x7f]])), value = broken.values(broken.byPath.get('software\\fabrikam\\test ünï')).find(item => item.name === 'Large')
    expect(broken.data(value).note).toBe(`${51200 - 2 * 16344} of 51200 bytes are missing`)
  })
})

describe('shortcuts, jump lists, prefetch and the Recycle Bin', () => {
  it('explains a shortcut', () => {
    const view = read('local.lnk'), target = 'C:\\Users\\ana\\Documents\\Quarterly figures.xlsx'
    expect(view.info).toEqual({ Target: target, Arguments: '', Computer: 'ws-01', 'Volume serial number': '1A2B-3C4D', 'Size of the link': sample('local.lnk').length })
    expect(rowOf(view, 'time/accessed')).toMatchObject({ kind: 'Target accessed', stamp: { iso: '2026-03-02T09:41:57.3102500Z' }, text: `Target accessed (stored in shortcut): ${target}` })
    expect(rowOf(view, 'tracker/file')).toMatchObject({ stamp: { iso: '2026-03-02T01:21:57.3102500Z', source: 'UUID version 1 time' }, text: `File id of ${target}: given at this time or later, on the computer with network address 02:00:5e:10:00:07` })
    expect(rowOf(view, 'item/6').cells).toEqual({ Field: 'Item 6', Value: 'Quarterly figures.xlsx', Note: expect.stringMatching(/^file, short name QUARTE~1\.XLS, 48213 bytes, MFT record 88112, sequence 4$/) })
    expect(rowOf(read('usb.lnk'), 'volume/type').cells.Value).toBe('removable drive'); expect(rowOf(read('share.lnk'), 'hot-key').cells.Value).toBe('Ctrl+A')
    expect(read('wide.lnk').warnings.join()).toMatch(/stores no size and no times/)
    expect(read('local.lnk', concat([sample('local.lnk'), encode('hidden')])).warnings).toEqual(['6 bytes follow the end of the link. Windows ignores them, and hidden data can be stored there.'])
    expect(() => read('local.lnk', patched(sample('local.lnk'), [4, [2]]))).toThrow('This is not a Windows shell link')
  })
  it('joins the DestList with the links of an automatic jump list', () => {
    const view = read('list-v4.automaticDestinations-ms')
    expect(view.info).toEqual({ Application: 'Windows Explorer', 'DestList version': 4, Entries: 3, 'Pinned entries': 1, 'Last entry number': 7 })
    expect(rowOf(view, 'entry/2').cells).toMatchObject({ Path: 'C:\\Users\\ana\\Documents\\Quarterly figures.xlsx', Target: 'C:\\Users\\ana\\Documents\\Quarterly figures.xlsx', Computer: 'ws-01', Uses: '4', Pinned: 'no', FileIdTime: '2026-03-02T01:21:57.3102500Z', NetworkAddress: '02:00:5e:10:00:07' })
    expect(rowOf(view, 'entry/1').text).toBe('C:\\Users\\ana was last used with Windows Explorer on ws-01 (pinned)')
    expect(rowOf(view, 'stream/7')).toMatchObject({ recovered: true, stamp: null, text: 'Stream 7 still holds a link to C:\\Windows\\System32\\cmd.exe, but the DestList no longer lists it' })
    expect(rowOf(read('list-v1.automaticDestinations-ms'), 'entry/2').cells.Uses).toBe('')
  })
  it('lists the entries of a custom jump list', () => {
    const view = read('tasks.customDestinations-ms')
    expect(view.info).toEqual({ 'Format version': 2, Categories: 3, Entries: 3 }); expect(view.warnings).toEqual([])
    expect(['category/1', 'entry/1', 'entry/2', 'entry/3'].map(id => rowOf(view, id).text)).toEqual(['Jump list category Recent', 'Jump list entry in Projects: C:\\Users\\ana\\Documents\\Quarterly figures.xlsx', 'Jump list entry in Projects: E:\\export\\ünïcode 名前.zip', 'Jump list entry in Tasks: C:\\Windows\\System32\\cmd.exe /c echo hello'])
    const half = read('tasks.customDestinations-ms', sample('tasks.customDestinations-ms').subarray(0, 1000))
    expect(half.info.Entries).toBe(1); expect(half.warnings).toEqual([expect.stringMatching(/^Entry 2 of the category Projects is damaged, and nothing behind it can be found/)])
  })
  it('lists the streams of a compound file', () => {
    const view = read('streams.cfb')
    expect(view).toMatchObject({ title: 'OLE compound file', info: { 'Format version': 3, Streams: 34 } })
    expect(rowOf(view, 'entry/0/modified')).toMatchObject({ kind: 'Root storage modified', stamp: { iso: '2026-03-02T09:42:57.3102500Z' } })
    const bytes = sample('streams.cfb'), file = parseCompound(bytes), large = file.nodes.find(node => node.name === 'Large'), looped = bytes.slice(), fat = 512 * (u32(bytes, 76) + 1)
    looped.set(word(large.start), fat + large.start * 4)
    const damaged = parseCompound(looped)
    expect(() => damaged.content(damaged.nodes.find(node => node.name === 'Large'))).toThrow('The sector chain of the stream Large is damaged')
  })
  it('explains a prefetch file and checks its name', () => {
    const view = read('v26.pf'), path = '\\DEVICE\\HARDDISKVOLUME3\\WINDOWS\\SYSTEM32\\CMD.EXE'
    expect(view.info).toEqual({ Program: 'CMD.EXE', Path: path, 'Format version': 26, 'Written by': 'Windows 8 or 8.1', 'Path hash': '0BD30981', 'Run count': 37, 'Last run': '2026-03-02T09:41:57.3102500Z', 'Files used': 4 }); expect(view.warnings).toEqual([])
    expect(rowOf(view, 'run/2')).toMatchObject({ kind: 'Earlier run 2', stamp: { iso: '2026-03-02T08:41:57.3102500Z' }, text: `${path} was started (run count 37, stored time 2 of 8)` })
    expect(rowOf(view, 'volume/1')).toMatchObject({ kind: 'Volume formatted', stamp: { iso: '2025-11-03T08:30:00.0000000Z' } })
    expect(prefetchHash(path)).toBe(0x0bd30981)
    expect(windows.readers.prefetch(sample('v26.pf'), { name: 'NOTEPAD.EXE-11111111.pf' }).warnings).toEqual(['The file name contains the hash 11111111, but the file stores 0BD30981: the file was renamed.'])
    expect(read('v30.pf').info).toMatchObject({ 'Format version': 30, 'Written by': 'Windows 10', Compressed: `615 bytes, ${expandMam(sample('v30.pf')).length} after decompression`, Path: '\\VOLUME{01dc4c9c0b273400-1a2b3c4d}\\WINDOWS\\SYSTEM32\\CMD.EXE' })
    expect(() => read('v30.pf', patched(sample('v30.pf'), [3, [0x84]]))).toThrow('This MAM file uses a compression this reader does not know')
    expect(() => read('v26.pf', patched(sample('v26.pf'), [0, [99]]))).toThrow('Prefetch version 99 is not supported')
    expect(() => expandXpress(new Uint8Array(300), 0, 10)).toThrow('The compressed data of this MAM file is damaged')
  })
  it('explains a Recycle Bin record', () => {
    const sid = 'S-1-5-21-1004336348-1177238915-682003330-1001', view = windows.readers['recycle-info'](sample('recycle-v2.bin'), { name: `$Recycle.Bin/${sid}/$IABCDEF.docx` })
    expect(texts(view)).toEqual({
      path: 'Recycle Bin: original path C:\\Users\\ana\\Documents\\ünï 名前.docx', size: 'Recycle Bin: original size 48213', deleted: 'C:\\Users\\ana\\Documents\\ünï 名前.docx (48213 bytes) was moved to the Recycle Bin',
      content: 'Recycle Bin: content file $RABCDEF.docx', owner: `Recycle Bin: user ${sid}`,
    })
    expect(read('recycle-v2.bin', sample('recycle-v2.bin').subarray(0, 60)).warnings).toEqual([expect.stringMatching(/^The record states a path of 35 characters, but only 16 are left/)])
    expect(() => read('recycle-v1.bin', patched(sample('recycle-v1.bin'), [0, [3]]))).toThrow('This is not a Recycle Bin record this reader knows')
  })
})

describe('in the workbench', () => {
  it('opens records and filters them', () => {
    const { run } = lab(evidence('Security.evtx'))
    expect(run('fs.stat', { ref: 'EV-001' })).toMatchObject({ kind: { type: 'evtx' }, views: ['records'], problem: null })
    expect(run('records.open', { ref: 'EV-001', query: 'EventID=4625' })).toMatchObject({ title: 'Windows event log', total: 13, matched: 1, rows: [{ ref: 'EV-001#record/4101', utc: '2026-03-02T09:42:57.310Z' }] })
    expect(run('records.open', { ref: 'EV-001', query: 'IpAddress:192.0.2.14' }).matched).toBe(2)
    expect(run('records.locate', { ref: 'EV-001', record: 'EV-001#record/4105' })).toEqual({ index: 3 })
    expect(run('records.count', { ref: 'EV-001', field: 'LogonType' })).toEqual(expect.arrayContaining([expect.objectContaining({ count: 2 })]))
  })
  it('puts every stored time on the timeline', () => {
    const names = ['System.evtx', 'local.lnk', 'v30.pf', 'recycle-v2.bin', 'list-v4.automaticDestinations-ms', 'Amcache.hve'], { run } = lab(...names.map(evidence)), refs = names.map((_, i) => `EV-00${i + 1}`)
    const { events, skipped } = run('timeline.collect', { refs, clocks: {} }), from = ref => events.filter(event => event.ref.startsWith(ref))
    expect(skipped).toEqual([]); expect(refs.map(ref => from(ref).length)).toEqual(names.map(name => read(name).rows.filter(row => row.stamp).length))
    expect(from('EV-003').filter(event => /was started/.test(event.text))).toHaveLength(8)
    expect(from('EV-005').map(event => event.kind)).toEqual(['Jump list item last used', 'Jump list item last used', 'Jump list item last used'])
  })
  it('needs a clock setting for times that Windows stores as local time', () => {
    const { run } = lab(evidence('SOFTWARE')), kinds = clocks => run('timeline.collect', { refs: ['EV-001'], clocks }).events.filter(event => event.kind === 'Network last connected').map(event => event.iso ?? null)
    expect(kinds({})).toEqual([null]); expect(kinds({ 'EV-001': { offsetMinutes: 420 } })).toEqual(['2026-03-02T09:44:57.310Z'])
  })
  it('opens the links inside a jump list as files of their own', () => {
    const { run } = lab(evidence('list-v4.automaticDestinations-ms')), listed = run('fs.list', { ref: 'EV-001' })
    expect(JSON.stringify(listed)).toContain('DestList')
    const link = run('records.open', { ref: 'EV-001:/2' })
    expect(link).toMatchObject({ type: 'lnk', info: { Target: 'C:\\Users\\ana\\Documents\\Quarterly figures.xlsx' } }); expect(link.rows[0].ref).toBe('EV-001:/2#target')
    expect(run('fs.stat', { ref: 'EV-001' }).container).toMatchObject({ type: 'cfb', label: 'Automatic jump list (OLE compound file)', entries: 5 })
  })
  it('browses, reads and searches a registry hive', () => {
    const { run } = lab(evidence('NTUSER.DAT')), ref = 'EV-001', top = run('registry.keys', { ref }), folder = 'Software\\Fabrikam\\Test ünï'
    expect(run('fs.stat', { ref }).views).toEqual(['records', 'registry'])
    expect(top).toMatchObject({ hive: 'NTUSER.DAT', storedName: '\\??\\C:\\Users\\ana\\ntuser.dat', format: '1.5', key: { id: 'key/', name: 'CMI-CreateHive{D43B12B8-09B5-40DB-B4F6-F6DFEB78DAEC}', children: 1 }, total: 1 })
    const software = run('registry.keys', { ref, path: 'software' })
    expect(software.keys.map(key => [key.name, key.children, key.deleted])).toEqual([['Fabrikam', 2, false], ['Microsoft', 1, false], ['Wiper', 1, true]])
    const values = run('registry.values', { ref, path: folder.toUpperCase() })
    expect(values).toMatchObject({ key: { id: `key/${folder}`, written: { iso: '2026-03-02T09:55:57.3102500Z' } }, total: 15 })
    expect(values.values.find(value => value.name === 'Text')).toEqual({ ref: `EV-001#key/${folder}/Text`, id: `key/${folder}/Text`, name: 'Text', type: 'REG_SZ', text: 'ünï €', decoded: '', note: '', stamp: null, size: 12, statedSize: 12, deleted: false, kind: 'Registry value', summary: `${folder}\\Text = ünï €` })
    expect(values.values.filter(value => value.deleted).map(value => value.name)).toEqual(['Secret', 'Blob'])
    expect(run('registry.values', { ref, record: 'deleted/Software\\Wiper' }).values.map(value => value.name)).toEqual(['LastTarget', 'Count'])
    expect(run('registry.search', { ref, query: 'cmd.exe' }).matches).toEqual([expect.objectContaining({ type: 'value', name: '{1NP14R77-02R7-4R5Q-O744-2RO1NR5198O7}\\pzq.rkr', text: expect.stringMatching(/^\{System32\}\\cmd\.exe/) })])
    expect(run('registry.search', { ref, query: 'wiper' }).matches.map(match => [match.type, match.path, match.deleted])).toEqual([['key', 'Software\\Wiper', true]])
    expect(run('registry.search', { ref, query: 'fabrikam', limit: 2 })).toMatchObject({ matches: [{ type: 'key', path: 'Software\\Fabrikam' }, { type: 'value' }], more: true }); expect(run('registry.search', { ref, query: ' ' })).toEqual({ matches: [], more: false })
    expect(run('registry.locate', { ref, record: `EV-001#key/${folder}/Text` })).toEqual({ key: `key/${folder}`, value: `key/${folder}/Text`, index: values.values.findIndex(value => value.name === 'Text'), trail: [{ id: 'key/', index: 0 }, { id: 'key/Software', index: 0 }, { id: 'key/Software\\Fabrikam', index: 0 }, { id: `key/${folder}`, index: 0 }] })
    expect(run('registry.locate', { ref, record: 'deleted/Software\\Wiper\\Jobs/1' }).trail).toEqual([{ id: 'key/', index: 0 }, { id: 'key/Software', index: 0 }, { id: 'deleted/Software\\Wiper', index: 2 }, { id: 'deleted/Software\\Wiper\\Jobs', index: 0 }])
    expect(() => run('registry.values', { ref, path: 'Software\\None' })).toThrow('The key Software\\None does not exist in this hive')
    // The table and the viewer use the same references.
    const table = run('records.open', { ref, limit: 1000 }).rows
    for (const value of values.values) { const row = table.find(item => sameRef(item.ref, value.ref)); expect([row.text, row.kind, row.stamp]).toEqual([value.summary, value.kind, value.stamp]) }
    expect(table.find(row => row.id === 'key/Software')).toMatchObject({ text: software.key.summary, kind: software.key.kind, stamp: software.key.written })
  })
  it('shows the bytes of a value and where they lie in the file', () => {
    const { run } = lab(evidence('NTUSER.DAT')), ref = 'EV-001', bytes = sample('NTUSER.DAT'), path = 'Software\\Fabrikam\\Test ünï', data = (name, more = {}) => run('registry.data', { ref, record: `key/${path}/${name}`, ...more })
    const text = data('Text'), number = data('Number'), large = data('Large', { offset: 51200 - 16, length: 64 })
    expect(text).toMatchObject({ ref: `EV-001#key/${path}/Text`, size: 12, parts: 1, note: '', rows: [{ offset: 0, hex: ['fc', '00', '6e', '00', 'ef', '00', '20', '00', 'ac', '20', '00', '00'] }] })
    // Up to four bytes lie in the value cell itself, longer data in a cell of its own, and big data in several cells.
    for (const item of [text, number]) expect(hex(bytes.subarray(item.at, item.at + item.size), ' ')).toBe(item.rows[0].hex.join(' '))
    expect(hex(bytes.subarray(number.at - 4, number.at))).toBe('04000080'); expect(large).toMatchObject({ size: 51200, parts: 4, rows: [{ offset: 51184 }] }); expect(large.rows).toHaveLength(1)
    expect(data('Large', { length: 1e9 }).rows).toHaveLength(3200); expect(() => run('registry.data', { ref, record: `key/${path}` })).toThrow('is a key, and only values have data')
  })
  it('pages through many subkeys', () => {
    const { run } = lab(evidence('list-lh.hve')), ref = 'EV-001', path = 'Many', all = run('registry.keys', { ref, path }), part = run('registry.keys', { ref, path, offset: 600, limit: 3 })
    expect(all.total).toBe(1100); expect(part.total).toBe(1100); expect(part.keys.map(key => key.id)).toEqual(all.keys.slice(600, 603).map(key => key.id))
    expect(run('registry.locate', { ref, record: part.keys[2].id }).trail.at(-1)).toEqual({ id: part.keys[2].id, index: 602 })
  })
  it('forgets a parsed hive when the working copy changes', () => {
    const { run } = lab(evidence('NTUSER.DAT')), ref = 'EV-001', bytes = sample('NTUSER.DAT'), at = indexOf(bytes, encode('Fabrikam'), 4096)
    expect(run('registry.keys', { ref, path: 'Software' }).keys[0].name).toBe('Fabrikam')
    run('evidence.editCopy', { ref, offset: at, bytes: [...encode('Xabrikam')] })
    expect(run('registry.keys', { ref, path: 'Software' }).keys.map(key => key.name)).toContain('Xabrikam')
  })
})

describe('damaged input', () => {
  // Small samples keep every attempt far below the time limit of the damage test.
  const cut = (name, size) => sample(name).slice(0, size)
  it.each([
    ['evtx', 'System.evtx'], ['regf', 'Amcache.hve'], ['regf', 'list-lf.hve'], ['lnk', 'local.lnk'], ['lnk', 'share.lnk'], ['prefetch', 'v26.pf'], ['prefetch', 'v30-plain.pf'], ['prefetch-mam', 'v31.pf'], ['recycle-info', 'recycle-v1.bin'], ['recycle-info', 'recycle-v2.bin'],
    ['jumplist-custom', 'tasks.customDestinations-ms'], ['cfb', 'list-v4.automaticDestinations-ms'], ['cfb', 'streams.cfb'],
  ])('the %s reader survives damage to %s', (type, name) => {
    expect(damageReport(bytes => windows.readers[type](bytes, { name: golden.samples[name].name }), sample(name), { rounds: 80 })).toEqual([])
  })
  it('the event reader survives damage inside a full chunk', () => {
    expect(damageReport(bytes => windows.readers.evtx(bytes, {}), cut('tampered.evtx', 4096 + 65536), { rounds: 25, seed: 3 })).toEqual([])
  })
  it('the hive reader survives damage to deleted cells and big data', () => {
    expect(damageReport(bytes => { const view = windows.readers.regf(bytes); return view.rows.length }, sample('NTUSER.DAT'), { rounds: 40, seed: 5 })).toEqual([])
  })
  it('the compound file opener survives damage, also while reading streams', () => {
    for (const name of ['list-v4.automaticDestinations-ms', 'streams.cfb']) expect(damageReport(bytes => { for (const entry of windows.openers.cfb(bytes).entries) entry.read() }, sample(name), { rounds: 60 })).toEqual([])
  })
  it('the registry operations survive a damaged hive', () => {
    const problems = damageReport(bytes => {
      const { run } = lab(['NTUSER.DAT', bytes]), { keys } = run('registry.keys', { ref: 'EV-001' })
      for (const key of keys) run('registry.values', { ref: 'EV-001', record: key.id })
      run('registry.search', { ref: 'EV-001', query: 'tool' })
    }, sample('Amcache.hve'), { rounds: 30 })
    expect(problems).toEqual([])
  })
})

describe('time values', () => {
  it('keeps the resolution of the source', () => {
    expect(fromFiletime(134169181173102500n).iso).toBe('2026-03-02T09:41:57.3102500Z')
    expect(rowOf(read('local.lnk'), 'item/6').stamp).toMatchObject({ iso: '2026-03-02T09:21:56Z', source: 'FAT time in a shell item, 2 s steps', zone: 'utc' })
    expect(without(read('SOFTWARE').rows.find(row => row.kind === 'Network first connected').stamp, 'ms', 'raw')).toEqual({ iso: '2026-02-24T10:41:57.310', source: 'SYSTEMTIME', zone: 'local' })
  })
})
