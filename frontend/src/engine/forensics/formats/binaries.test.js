// pefile, pyelftools, capstone, Unicorn, yara-python and capa read the same files (scripts/forensics_cases/crosscheck/binaries.py).
// The golden file holds what these tools report. The samples are data here: nothing in this test starts a program.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FormatError, encode } from '../bytes.js'
import { createState, dispatch } from '../dispatch.js'
import { EvidenceStore } from '../evidence.js'
import { sha256Hex } from '../hash.js'
import { parseRef } from '../refs.js'
import { createVfs } from '../vfs.js'
import binaries, { parseProgram, partsOf, xorBytes } from './binaries.js'
import { auditSample } from './binaries-audit.js'
import { functionsOf } from './binaries-code.js'
import { CONDITION_NAMES, RUN_NOTES, readReport, summarizeReport } from './binaries-behaviour.js'
import { REG64, decode } from './binaries-x86.js'
import { Memory, STOPS, emulate } from './binaries-emulate.js'
import { OBSERVATIONS } from './binaries-observe.js'
import { YARA_LIMITS, parseRules, scanBytes } from './binaries-yara.js'
import { damageReport } from './robustness.js'

const dir = new URL('../../../../../scripts/forensics_cases/golden/binaries/', import.meta.url)
const golden = JSON.parse(readFileSync(new URL('golden.json', dir), 'utf8')), names = Object.keys(golden.files)
const files = Object.fromEntries(names.map(name => [name, new Uint8Array(readFileSync(new URL(name, dir)))]))
const unhex = text => Uint8Array.from(text.match(/../g) ?? [], pair => parseInt(pair, 16))
/** The tools report whole numbers without a size, and entropy is compared with six digits. */
const numbers = value => JSON.parse(JSON.stringify(value, (key, item) => key === 'image' ? undefined : typeof item === 'bigint' ? Number(item) : typeof item === 'number' && !Number.isInteger(item) ? Number(item.toFixed(6)) : item))

/** A case with working copies, as a learner would have it. */
function open(items, acquiredAt = '2026-03-01T08:00:00Z') {
  const store = new EvidenceStore('test')
  for (const [index, [name, bytes]] of Object.entries(items).entries()) { const id = `EV-00${index + 1}`; store.load({ id, name, acquisition: { acquiredAt } }, bytes); store.makeCopy(id) }
  return { ...createState(), store, vfs: createVfs(store) }
}
const state = open(files), refOf = Object.fromEntries(names.map((name, i) => [name, `EV-00${i + 1}`]))
/** Results have to survive the way out of the worker, so every call also makes a structured clone. */
const run = (op, args, where = state) => structuredClone(dispatch(where, op, args))
const rva = (file, name) => golden.files[file].symbols[name][0]
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (match, key) => key in values ? values[key] : match)

describe('the samples', () => {
  it('are the files that the tools read', () => {
    expect(Object.keys(golden.tools)).toEqual(['pefile', 'capstone', 'unicorn', 'yara-python', 'lief', 'pyelftools', 'flare-capa'])
    for (const name of names) expect([name, files[name].length, sha256Hex(files[name])]).toEqual([name, golden.files[name].size, golden.files[name].sha256])
    expect(names.every(name => name.endsWith('.bin'))).toBe(true)
  })

  it('end at once and contain no code with an effect', () => {
    for (const name of names) expect([name, auditSample(files[name])]).toEqual([name, []])
  })

  it('would fail the audit with any other code', () => {
    const change = (name, at, code) => { const copy = files[name].slice(); copy.set(unhex(code), at); return auditSample(copy).join('; ') }
    const [, checksum] = golden.files['sync-agent.bin'].symbols.checksum, [, entry] = golden.files['sync-agent.bin'].symbols.entry
    expect(change('sync-agent.bin', entry, 'ebfe')).toMatch(/entry point is not one of the allowed stubs/)
    expect(change('sync-agent.bin', checksum, '0f05c3')).toMatch(/checksum|contains syscall/)
    expect(change('sync-agent.bin', checksum, 'ffd0c3')).toMatch(/indirect call/)
    expect(change('sync-agent.bin', checksum, 'e800200000c3')).toMatch(/not a listed function/)
    const slot = parseProgram(files['sync-agent.bin']).imports[0].thunk, distance = slot - rva('sync-agent.bin', 'checksum') - 7
    expect(change('sync-agent.bin', checksum, `488b05${[0, 8, 16, 24].map(bit => (distance >> bit & 255).toString(16).padStart(2, '0')).join('')}c3`)).toMatch(/reads an imported address/)
  })
})

describe('the readers agree with pefile and pyelftools', () => {
  for (const name of names) it(name, () => {
    const { overlayStart, ...facts } = golden.files[name].facts, ours = numbers(parseProgram(files[name]))
    expect(ours).toMatchObject(facts)
    if (facts.checksum) expect((ours.overlay[0] ?? ours.certificates[0] ?? { offset: null }).offset).toBe(overlayStart)
    expect(ours.warnings).toEqual([])
  })

  it('reads what the tools do not show: long section names, permissions, certificates, reproducible builds', () => {
    const found = parseProgram(files['sync-agent-found.bin']), setup = parseProgram(files['setup32.bin'])
    expect(found.sections.map(item => [item.name, item.flags])).toEqual([['.text', 'r-x'], ['.rdata', 'r--'], ['.pdata', 'r--'], ['.data0', 'rwx'], ['.bss0', 'rw-'], ['.rsrc', 'r--']])
    expect(found.certificates).toMatchObject([{ type: 'PKCS #7 signed data', plausible: false, complete: true }])
    expect(found.rich).toMatchObject({ valid: true, entries: [{ product: 0x105, build: 33140, count: 12 }, { product: 0x103, build: 33140, count: 3 }] })
    expect([setup.reproducible, setup.bits, setup.machine, setup.debug[0].hash.length]).toEqual([true, 32, 'x86', 64])
    // Names behind the symbol table, as GNU and Go linkers write them.
    const copy = files['kanal.bin'].slice(), table = found.sections[0].header, view = new DataView(copy.buffer), pe = view.getUint32(0x3c, true)
    const long = new Uint8Array(copy.length + 24); long.set(copy); new DataView(long.buffer).setUint32(pe + 12, copy.length, true); long.set(encode('/4\0\0\0\0\0\0'), parseProgram(copy).sections[0].header); long.set([24, 0, 0, 0, ...encode('.debug_abbreviations')], copy.length)
    expect(table).toBeGreaterThan(0)
    expect(parseProgram(long).sections[0].name).toBe('.debug_abbreviations')
  })
})

describe('the decoder agrees with capstone', () => {
  const read = (code, address = 0x140001000n) => { const line = decode(unhex(code), 0, address); return line && [line.size, line.mnemonic, line.operands] }

  it(`${golden.encodings.length} instruction forms`, () => {
    expect(golden.encodings.length).toBeGreaterThan(1500)
    expect(golden.encodings.map(([code]) => [code, ...read(code) ?? []])).toEqual(golden.encodings.map(([code, mnemonic, operands]) => [code, code.length / 2, mnemonic, operands]))
  })

  it('differs in two known cases, where capstone does not follow the processor manual', () => {
    for (const [code, theirs, ours, reason] of golden.exceptions) { const [, mnemonic, operands] = read(code); expect([`${mnemonic} ${operands}`, reason.length > 5, theirs === ours]).toEqual([ours, true, false]) }
  })

  it('never guesses outside its subset', () => {
    for (const [code, reason] of Object.entries(golden.outside)) expect([reason, read(code)]).toEqual([reason, null])
  })

  for (const name of names.filter(item => Object.keys(golden.files[item].listings).length)) it(`every function of ${name}`, () => {
    for (const [title, rows] of Object.entries(golden.files[name].listings)) {
      const listing = run('code.disassemble', { ref: refOf[name], rva: rva(name, title) })
      expect([title, ...listing.lines.map(line => [line.address, line.bytes, line.mnemonic, line.operands])]).toEqual([title, ...rows])
      expect(listing.lines.every(line => line.reached && !line.unknown)).toBe(true)
    }
  })
})

describe('the trace agrees with Unicorn', () => {
  it(`${golden.runs.length} runs of whole functions: registers, defined flags, memory and path`, () => {
    for (const item of golden.runs) {
      const result = run('code.trace', { ref: refOf[item.file], rva: rva(item.file, item.name), args: item.args, limit: 20000 }), label = `${item.file} ${item.name} ${JSON.stringify(item.args)}`
      expect([label, result.emulated, result.stop.kind, result.executed]).toEqual([label, true, 'returned', item.steps])
      expect([label, result.start]).toEqual([label, item.start])
      expect([label, result.registers]).toEqual([label, item.registers])
      for (const [flag, value] of Object.entries(result.flags)) if (value !== null) expect([label, flag, value]).toEqual([label, flag, item.flags[flag]])
      expect(sha256Hex(encode(result.steps.map(step => step.address).join(',')))).toBe(item.path)
      for (const area of result.memory.filter(part => part.area.startsWith('argument'))) {
        const [start, bytes] = item.memory.find(([from, content]) => BigInt(area.address) >= BigInt(from) && BigInt(area.address) < BigInt(from) + BigInt(content.length / 2)), at = Number(BigInt(area.address) - BigInt(start)) * 2
        expect([label, area.hex]).toEqual([label, bytes.slice(at, at + area.hex.length)])
      }
    }
  })

  it(`${golden.steps.length} single instructions with random registers and flags`, () => {
    const START = 0x140001000n, DATA = 0x20000000n, bits = { CF: 1, PF: 4, AF: 16, ZF: 64, SF: 128, OF: 2048 }, area = Uint8Array.from({ length: 0x4000 }, (_, i) => i * 73 + (i >> 8) * 29)
    let compared = 0
    for (const item of golden.steps) {
      const line = decode(unhex(item.code), 0, START), registers = REG64.map((name, i) => BigInt(item.before[name] ?? 0x0101010101010101n * BigInt(i))), before = registers.slice()
      const flags = Object.fromEntries(Object.entries(bits).map(([name, bit]) => [name, Boolean(item.flags & bit)])), memory = new Memory([{ start: DATA, size: area.length, data: area, writable: true, area: 'data' }])
      let next = null
      const outcome = emulate({ fetch: address => address === START ? line : null, memory, registers, flags, address: START, limit: 1, onStep: () => {} })
      next = outcome.kind === 'outside' ? outcome.values.address : outcome.address
      if (item.stop) { expect([item.text, outcome.kind]).toEqual([item.text, item.stop]); continue }
      if (outcome.kind === 'outside') { expect([item.text, BigInt(next)]).toEqual([item.text, BigInt(item.next)]); continue }
      expect([item.text, outcome.kind, BigInt(next)]).toEqual([item.text, 'limit', BigInt(item.next)])
      expect([item.text, ...registers.map(value => `0x${value.toString(16)}`)]).toEqual([item.text, ...REG64.map((name, i) => item.after[name] ?? `0x${before[i].toString(16)}`)])
      for (const [name, bit] of Object.entries(bits)) if (flags[name] !== null) expect([item.text, name, flags[name]]).toEqual([item.text, name, Boolean(item.flagsAfter & bit)])
      const written = [...memory.areas[0].written].filter(([at, value]) => value !== area[at]).sort((a, b) => a[0] - b[0]).map(([at, value]) => [`0x${(DATA + BigInt(at)).toString(16)}`, value])
      expect([item.text, written]).toEqual([item.text, item.memory])
      compared++
    }
    expect(compared).toBeGreaterThan(300)
  })
})

describe('the trace refuses everything but a pure computation', () => {
  const [, place] = golden.files['sync-agent.bin'].symbols.checksum
  /** Test bytes in a copy in memory, in the place of a teaching function. */
  const attempt = (code, args = {}) => { const copy = files['sync-agent.bin'].slice(); copy.set(unhex(code), place); return run('code.trace', { ref: 'EV-001', rva: rva('sync-agent.bin', 'checksum'), ...args }, open({ 'x.bin': copy })) }
  for (const [title, code, kind] of [['system calls', '0f05c3', 'system'], ['interrupts', 'cd80c3', 'system'], ['processor queries', '0fa2c3', 'system'], ['port access', 'ecc3', 'system'], ['privileged instructions', 'f4', 'system'], ['calls through a register', 'ffd0c3', 'outside'], ['calls to other code', 'e800010000c3', 'outside'], ['jumps through memory', 'ff25f00f0000', 'outside'],
    ['address zero', '31c08b00c3', 'memory'], ['writing to code', '488d05f9ffffffc60000c3', 'readonly'], ['thread data', '65488b042530000000c3', 'segment'], ['a flag nobody defined', 'b8020000006bc003740190c3', 'flag'], ['division by zero', '31c931d2f7f1c3', 'divide'], ['vector instructions', '0f57c0c3', 'unsupported'], ['unknown bytes', 'c5f857c0c3', 'bytes'], ['a loop without an end', 'ebfe', 'limit']]) it(title, () => {
    const result = attempt(code, { limit: 50 })
    expect(result.stop.kind).toBe(kind)
    expect(result.stop.text).toBe(STOPS[kind])
    expect(fill(result.stop.text, result.stop.values)).not.toMatch(/\{/)
    expect(Object.values(result.stop.values)).not.toContain(undefined)
    expect(result.executed).toBeLessThanOrEqual(50)
  })

  it('stays inside one function', () => {
    const result = run('code.trace', { ref: 'EV-001', rva: rva('sync-agent.bin', 'check_tag'), args: [{ text: 'abc' }, { number: 3 }] }), target = result.stop
    expect(target.kind).toBe('outside')
    expect(fill(target.text, target.values)).toContain(target.values.target)
  })

  it('checks its arguments', () => {
    const call = args => () => run('code.trace', { ref: 'EV-001', rva: rva('sync-agent.bin', 'checksum'), ...args })
    expect(call({ args: [{ number: 'x' }] })).toThrow(FormatError)
    expect(call({ args: [{ buffer: 1e9 }] })).toThrow(FormatError)
    expect(call({ args: Array(5).fill({ number: 1 }) })).toThrow(/at most 4/)
    expect(call({ abi: 'other' })).toThrow(/calling convention/)
    expect(call({ registers: { rsp: 1 } })).toThrow(/cannot be set/)
    expect(() => run('code.trace', { ref: 'EV-004', rva: 0x1000 })).toThrow(/x86-64 code only/)
  })
})

describe('the YARA subset agrees with yara-python', () => {
  const answer = item => scanBytes(parseRules(item.rule), item.file ? files[item.file] : unhex(item.data)).filter(row => row.matched)
  const theirs = item => item.matches.map(match => [match.rule, match.tags, match.meta, match.strings.filter(([, places]) => places.length).map(([id, places]) => [id, ...places.slice(0, YARA_LIMITS.shown).map(([offset, , key]) => [offset, key])])])
  const ours = item => answer(item).map(row => [row.rule, row.tags, Object.fromEntries(row.meta.map(meta => [meta.name, meta.value])), row.strings.filter(string => string.count).map(string => [string.id, ...string.instances.map(place => [place.offset, place.key ?? 0])])])
  const valid = golden.yara.filter(item => item.matches), wrong = golden.yara.filter(item => item.error)

  it(`${valid.length} scans: rules, tags, metadata, strings, offsets and keys`, () => {
    expect(valid.filter(item => !item.matches.length).length).toBeGreaterThan(40)
    for (const item of valid) expect([item.rule, ours(item)]).toEqual([item.rule, theirs(item)])
  })

  it('lengths of matches, where the first match is not a matter of search order', () => {
    // Alternatives of different length are the known exception; see binaries-yara.js.
    for (const item of valid.filter(one => !/\|/.test(one.rule))) expect([item.rule, answer(item).map(row => row.strings.filter(one => one.count).map(one => one.instances.map(place => place.length)))]).toEqual([item.rule, item.matches.map(match => match.strings.filter(([, places]) => places.length).map(([, places]) => places.slice(0, YARA_LIMITS.shown).map(([, length]) => length)))])
  })

  it(`${wrong.length} rules with a mistake: the same line`, () => {
    for (const item of wrong) {
      let message = ''
      try { answer(item) } catch (error) { expect(error).toBeInstanceOf(FormatError); message = error.message }
      const line = Number(/^Line (\d+): /.exec(message)?.[1])
      // YARA reports these when it has read further, so it names a later line. Ours is the line with the string.
      if (/never used|is not defined|has no end/.test(message)) expect([item.rule, line <= item.error, item.rule.split('\n')[line - 1]]).toEqual([item.rule, true, expect.stringMatching(/\$[ab]|unknown|later/)])
      else expect([item.rule, line]).toEqual([item.rule, item.error])
    }
  })

  it('names what it does not support, with the line', () => {
    const rule = (strings, condition = 'any of them') => `rule r {\n strings:\n  $a = ${strings}\n condition:\n  ${condition}\n}`
    for (const [text, expected] of [['import "pe"\nrule r { condition: true }', /^Line 1: modules/], ['\ninclude "x.yar"', /^Line 2: include/], [rule('"x" base64'), /^Line 3: .*base64 is not supported/], [rule('"x" private'), /^Line 3: .*private is not supported/], [rule('"x"', '$a and pe.is_pe'), /^Line 5: pe\.… belongs to a module/],
      [rule('"x"', '1.5 > 1 and $a'), /^Line 5: decimal numbers/], [rule('"x"', '$a at entrypoint'), /^Line 5: entrypoint/], [rule('"x"', '$a and "abc" contains "b"'), /^Line 5: text values/], [rule('/a*/'), /^Line 3: .*empty text/], [rule('/(a)\\1/'), /^Line 3: .*back references/], [rule('/a{30000}/'), /^Line 3: .*too large/], ['', /^Line 1: there is no rule/]]) expect(() => parseRules(text)).toThrow(expected)
  })

  it('ends patterns that would take forever in a backtracking engine', () => {
    const data = new Uint8Array(100000).fill(97), start = performance.now()
    for (const pattern of ['/(a+)+$/', '/(a|aa)+b/', '/(a*a*)*b/', '/((a?){20}){20}b/', '/a.*a.*a.*b/', '{ 61 [0-200] 61 [0-200] 61 [0-200] 62 }']) {
      try { scanBytes(parseRules(`rule r { strings: $a = ${pattern} condition: $a }`), data, { work: 5000000 }) } catch (error) { expect(error.message).toMatch(/^Line 1: .*(needs too much work|empty text)/) }
    }
    expect(() => scanBytes(parseRules('rule r { condition: for all i in (0..100000000) : ( uint8(0) == 97 ) }'), data)).toThrow(/run too often/)
    expect(performance.now() - start).toBeLessThan(4000)
  })
})

describe('records', () => {
  const view = name => run('records.open', { ref: refOf[name], limit: 5000 })
  it('gives every part of a program its own reference', () => {
    for (const name of names) {
      const { rows, warnings, total } = view(name), refs = rows.map(row => row.ref)
      expect(warnings).toEqual([])
      expect(rows).toHaveLength(total)
      expect(new Set(refs).size).toBe(refs.length)
      for (const row of rows) expect(parseRef(row.ref)).toMatchObject({ evidence: refOf[name], steps: [], record: row.id })
    }
    const ids = view('sync-agent.bin').rows.map(row => row.id)
    expect(ids).toEqual(expect.arrayContaining(['time/coff', 'header/AddressOfEntryPoint', 'section/.text', 'library/KERNEL32.dll', 'import/KERNEL32.dll!CreateFileW', 'import/WS2_32.dll!ord115', 'delay-import/WINHTTP.dll!WinHttpOpen', 'resource/RCDATA/SETTINGS/1033', 'version/CompanyName', 'debug/pdb', 'rich/0', 'function/0x1000']))
    expect(view('kanal.bin').rows.map(row => row.id)).toEqual(expect.arrayContaining(['export/KanalChecksum', 'export/ord11', 'export/KanalWait', 'resource/KANAL/TABLE/1033']))
    expect(view('sensord.bin').rows.map(row => row.id)).toEqual(expect.arrayContaining(['section/.site', 'segment/0', 'symbol/config', 'note/build-id', 'comment/0']))
  })

  it('filters and finds records', () => {
    expect(run('records.open', { ref: 'EV-001', query: 'group=import' }).rows.map(row => row.cells.name)).toEqual(['CreateFileW', 'ReadFile', 'WriteFile', 'CloseHandle', 'GetLastError', 'GetSystemTimeAsFileTime', 'Sleep', 'RegOpenKeyExW', 'RegQueryValueExW', 'RegCloseKey', 'ord115', 'ord116', 'getaddrinfo', 'WinHttpOpen', 'WinHttpConnect', 'WinHttpCloseHandle'])
    expect(run('records.locate', { ref: 'EV-001', record: 'EV-001#section/.text' }).index).toBeGreaterThan(0)
  })

  it('puts link times on the timeline, but not the hash of a reproducible build', () => {
    const { events } = run('timeline.collect', { refs: names.map(name => refOf[name]), clocks: {} }), at = ref => events.filter(event => event.ref.startsWith(ref)).map(event => [event.ref.split('#')[1], event.kind])
    expect(at('EV-001')).toEqual([['time/bound/KERNEL32.dll', 'Bound to KERNEL32.dll'], ['time/bound/ADVAPI32.dll', 'Bound to ADVAPI32.dll'], ['time/coff', 'Program linked']])
    expect(at('EV-002')).toEqual([['time/debug', 'Debug entry written (CODEVIEW)'], ['time/coff', 'Program linked']])
    expect(at('EV-003')).toEqual([['time/resource', 'Resources written'], ['time/coff', 'Program linked']])
    expect([...at('EV-004'), ...at('EV-005'), ...at('EV-006')]).toEqual([])
    expect(events.find(event => event.ref === 'EV-001#time/coff').text).toContain('can be set to any value')
  })

  it('keeps references valid for unusual names', () => {
    const file = parseProgram(files['sync-agent.bin']), [text] = file.sections
    const odd = { ...file, sections: ['a#b', 'a:/b', 'a b', 'x', 'x', 'x~2', '', '%'].map(name => ({ ...text, name })) }, ids = partsOf(odd).filter(row => row.group === 'section').map(row => row.id)
    expect(ids).toEqual(['section/a%23b', 'section/a%3A/b', 'section/a%20b', 'section/x', 'section/x~2', 'section/x~2~2', 'section/0', 'section/%25'])
    for (const id of ids) expect(parseRef(`EV-001#${id}`)?.record).toBe(id)
  })
})

describe('summary', () => {
  it('describes a PE file', () => {
    const result = run('pe.summary', { ref: 'EV-002' })
    expect(result).toMatchObject({ format: 'pe', name: 'sync-agent-found.bin', bits: 64, machine: 'x86-64', subsystem: 'Windows GUI', dll: false, imageBase: '0x140000000', entry: { rva: 0x1000, address: '0x140001000', section: '.text' }, checksum: { stored: result.checksum.calculated }, stamp: { iso: '2031-06-02T03:04:05Z' }, pdb: { path: 'C:\\w\\helper\\x64\\helper.pdb' }, sha256: sha256Hex(files['sync-agent-found.bin']) })
    expect(result.image).toBeUndefined()
    expect(() => run('pe.summary', { ref: 'EV-005' })).toThrow(/is not a PE file/)
    expect(() => run('elf.summary', { ref: 'EV-001' })).toThrow(/is not an ELF file/)
  })

  it('observes without a verdict', () => {
    const seen = ref => Object.fromEntries(run(ref < 'EV-005' ? 'pe.summary' : 'elf.summary', { ref }).observations.map(item => [item.id, fill(item.text, item.values)]))
    expect(Object.keys(seen('EV-001'))).toEqual([])
    const found = seen('EV-002')
    expect(Object.keys(found)).toEqual(['section-entropy', 'section-writable-code', 'section-names', 'imports-few', 'imports-lookup', 'time-later', 'time-spread', 'name-different', 'certificate-format', 'overlay'])
    expect(found['section-entropy']).toMatch(/^Section \.data0 has an entropy of 7\.9\d out of 8/)
    expect(found['time-later']).toContain('2031-06-02T03:04:05Z is later than the acquisition of the evidence at 2026-03-01T08:00:00.000Z')
    expect(found['name-different']).toContain('helper.exe')
    expect(Object.keys(seen('EV-004'))).toEqual(['imports-few', 'time-hash'])
    expect(Object.keys(seen('EV-005'))).toEqual(['elf-time', 'elf-static'])
    expect(Object.keys(seen('EV-006'))).toEqual(['section-entropy', 'section-writable-code', 'elf-time', 'elf-stripped', 'elf-static', 'overlay'])
    for (const text of [...Object.values(OBSERVATIONS), ...Object.values(STOPS)]) expect(text).not.toMatch(/malicious|malware|suspicious|virus|infected|attacker|dangerous|benign|harmless/i)
    for (const ref of Object.values(refOf)) for (const text of Object.values(seen(ref))) expect(text).not.toMatch(/\{|undefined|null|NaN/)
  })

  it('points observations at records that exist', () => {
    for (const name of names) {
      const ids = new Set(run('records.open', { ref: refOf[name], limit: 5000 }).rows.map(row => row.id))
      for (const item of run(`${golden.files[name].format}.summary`, { ref: refOf[name] }).observations) if (item.part) expect([item.id, ids.has(item.part)]).toEqual([item.id, true])
    }
  })

  it('knows the acquisition time of a derived artifact', () => {
    const local = open({ 'found.bin': files['sync-agent-found.bin'] }), { id } = local.store.addDerived({ parent: 'EV-001', name: 'copy.bin', method: 'Logical export', data: files['sync-agent-found.bin'] })
    expect(run('pe.summary', { ref: id }, local).observations.map(item => item.id)).toContain('time-later')
  })
})

describe('compare and extract', () => {
  it('shows what differs between two programs', () => {
    const result = run('pe.compare', { refs: ['EV-001', 'EV-002'] })
    expect(result).toMatchObject({ identical: false, imports: { onlyB: ['KERNEL32.dll!GetProcAddress', 'KERNEL32.dll!LoadLibraryW', 'KERNEL32.dll!ExitProcess'], both: 0 } })
    expect(result.sections.map(item => [item.name, item.state])).toEqual([['.text', 'changed'], ['.rdata', 'changed'], ['.data', 'only-a'], ['.pdata', 'changed'], ['.rsrc', 'changed'], ['.reloc', 'only-a'], ['.data0', 'only-b'], ['.bss0', 'only-b']])
    expect(result.version.filter(item => !item.same)).toEqual([{ name: 'FileVersion', a: '4.2.1.0', b: '4.2.1.7', same: false }, { name: 'OriginalFilename', a: 'sync-agent.exe', b: 'helper.exe', same: false }])
    expect(result.fields.map(item => item.name)).toEqual(expect.arrayContaining(['TimeDateStamp', 'CheckSum', 'Subsystem']))
    expect(result.values.find(item => item.name === 'Import hash').same).toBe(false)
  })

  it('finds identical files, single changes and renamed sections', () => {
    const base = files['sync-agent-found.bin'], changed = base.slice(), { offset, header } = parseProgram(base).sections[3]
    changed[offset + 9] ^= 1
    const renamed = base.slice(); renamed.set(encode('.other\0\0'), header)
    const local = open({ a: base, b: base, c: changed, d: renamed })
    expect(run('pe.compare', { refs: ['EV-001', 'EV-002'] }, local)).toMatchObject({ identical: true, firstDifference: null, differentBytes: 0, fields: [] })
    expect(run('pe.compare', { refs: ['EV-001', 'EV-003'] }, local)).toMatchObject({ identical: false, firstDifference: offset + 9, differentBytes: 1 })
    expect(run('pe.compare', { refs: ['EV-001', 'EV-004'] }, local).sections.filter(item => item.state !== 'same').map(item => [item.name, item.state, item.twin])).toEqual([['.data0', 'only-a', '.other'], ['.other', 'only-b', '.data0']])
    expect(run('elf.compare', { refs: ['EV-005', 'EV-006'] }).values.find(item => item.name === 'Symbol table')).toMatchObject({ a: 'present', b: 'removed' })
    expect(() => run('pe.compare', { refs: ['EV-001'] })).toThrow(/two files/)
  })

  it('extracts parts as derived artifacts and decodes a configuration block', () => {
    const local = open(files), part = name => run('program.extract', { ref: 'EV-002', part: name }, local), { symbols } = golden.files['sync-agent-found.bin']
    const setting = 'host=updates.kanigara.example\naddress=203.0.113.45\nport=8443\ninterval=900\n'
    expect(part('section/.data0')).toMatchObject({ id: 'DV-001', parent: 'EV-002#section/.data0', name: 'sync-agent-found.bin-section-.data0.bin', method: 'Program part', size: 6144 })
    expect(part('resource/VERSION/1/1033').size).toBeGreaterThan(400)
    expect(() => part('import/KERNEL32.dll!ExitProcess')).toThrow(/cannot|not a part/)
    expect(() => part('section/.bss0')).toThrow(/no bytes/)
    const [at, , length] = symbols.config, preview = run('code.decode', { ref: 'EV-002', rva: at, length, steps: [{ id: 'xor', key: '4b 1e 92 07' }] })
    expect(preview).toMatchObject({ text: setting, readable: 1, size: length })
    expect(xorBytes(xorBytes(encode('abc'), [1, 2]), [1, 2])).toEqual(encode('abc'))
    const [, tail, size] = symbols.overlay
    expect(run('code.decode', { ref: 'EV-002', offset: tail, length: size, steps: ['base64', { id: 'xor', key: '5a' }] }).text).toBe(setting)
    expect(() => run('code.decode', { ref: 'EV-002', offset: 1e9 })).toThrow(FormatError)
    expect(() => run('code.decode', { ref: 'EV-002', offset: 0, steps: [{ id: 'xor', key: '' }] })).toThrow(/key is empty/)
  })
})

describe('code view', () => {
  it('lists functions with the reason for each', () => {
    const list = ref => run('code.functions', { ref }).functions.map(item => [item.name, item.address, item.sources.join('+')])
    // The library has no function table. A block inside KanalClass begins at a multiple of 16 and must not become a function.
    expect(list('EV-003')).toEqual([['entry', '0x180001000', 'entry point'], ['KanalChecksum', '0x180001010', 'export'], ['ordinal 11', '0x180001040', 'export'], ['KanalClass', '0x180001050', 'export']])
    expect(list('EV-002').map(([, , source]) => source)).toEqual(['unwind table+entry point', ...Array(5).fill('unwind table')])
    expect(list('EV-001').map(([, address, source]) => [Number(address) - 0x140000000, source])).toEqual([['entry', 'entry point'], ['checksum', 'call'], ['check_tag', 'unwind table'], ['classify', 'guess'], ['sum_to', 'guess'], ['check_block', 'guess']].map(([name, source]) => [rva('sync-agent.bin', name), source]))
    expect(list('EV-005').map(([name, , source]) => [name, source])).toEqual([['_start', 'symbol+entry point'], ...['decode_bytes', 'read_name', 'read_config', 'checksum', 'same_key', 'sum_to', 'classify', 'check_tag', 'check_block'].map(name => [name, 'symbol'])])
    expect(list('EV-006').map(([, , source]) => source)).toEqual(['entry point', 'guess', 'guess'])
    expect(() => run('code.disassemble', { ref: 'EV-004', rva: 0x1000 })).toThrow(/x86-64 code only/)
  })

  it('names what an instruction refers to', () => {
    const lines = run('code.disassemble', { ref: 'EV-005', name: 'check_tag' }).lines, call = lines.find(line => line.mnemonic === 'call')
    expect(call.target).toMatchObject({ name: 'checksum' })
    expect(run('code.disassemble', { ref: 'EV-002', rva: rva('sync-agent-found.bin', 'read_config') }).lines[0].reference).toMatchObject({ rva: rva('sync-agent-found.bin', 'config'), section: '.rdata' })
    expect(() => run('code.disassemble', { ref: 'EV-005', name: 'nothing' })).toThrow(/no function named nothing/)
    expect(() => run('code.disassemble', { ref: 'EV-005', rva: 0x900000 })).toThrow(/not in the file/)
    expect(() => run('code.disassemble', { ref: 'EV-005' })).toThrow(/Give a function name/)
  })

  it('splits a function into blocks', () => {
    const view = name => run('code.graph', { ref: 'EV-005', name }), shape = ({ blocks }) => blocks.map(block => [block.lines.length, block.exit?.kind ?? null, ...block.next.map(edge => `${edge.kind} ${edge.to}${edge.back ? ' back' : ''}`)])
    expect(shape(view('sum_to'))).toEqual([[1, null, 'next 1'], [2, null, 'taken 3', 'not taken 2'], [3, null, 'jump 1 back'], [1, 'return']])
    expect(shape(view('classify'))).toEqual([[2, null, 'taken 3', 'not taken 1'], [2, null, 'taken 4', 'not taken 2'], [2, 'return'], [2, 'return'], [2, 'return']])
    expect(view('checksum')).toMatchObject({ loops: 1, edges: 5 })
  })

  it('gives the blocks and values that course DF-305 prints for this function', () => {
    const place = { ref: 'EV-001', rva: rva('sync-agent.bin', 'check_block') }, { blocks } = run('code.graph', place), at = address => Number(BigInt(address) - 0x140000000n) - place.rva
    expect(blocks.map(block => [at(block.address), block.next.map(edge => at(blocks[edge.to].address)), block.exit?.kind ?? null])).toEqual([[0, [0x2c, 4], null], [4, [0x10], null], [0x10, [0x10, 0x2a], null], [0x2a, [0x31], null], [0x2c, [0x31], null], [0x31, [], 'return']])
    const { steps, start, result } = run('code.trace', { ...place, args: [{ hex: '4446' }, { number: 2 }, { number: 0x22c9 }] }), registers = { ...start }, seen = []
    for (const step of steps) {
      if (step.rva - place.rva === 0x25) seen.push(['rax', 'r9', 'rdx', 'r10'].map(name => Number(registers[name])))
      for (const change of step.changes) if (change.kind === 'register') registers[change.name] = change.after ?? change.value
    }
    expect([seen, result]).toEqual([[[2, 1, 0x11d, 0xd9], [2, 2, 0x22c9, 0x2283]], '0x1'])
  })

  it('shows data between instructions as db and says so', () => {
    const copy = files['sync-agent.bin'].slice(), [start, place] = golden.files['sync-agent.bin'].symbols.checksum
    copy.set(unhex('eb02c5f8'), place)
    const { lines, warnings } = run('code.disassemble', { ref: 'EV-001', rva: start }, open({ x: copy }))
    expect(lines.slice(0, 4).map(line => [`${line.mnemonic} ${line.operands}`, line.unknown, line.reached])).toEqual([[lines[0].mnemonic + ' ' + lines[0].operands, false, true], ['db 0xc5', true, false], [expect.any(String), expect.any(Boolean), false], [expect.any(String), false, true]])
    expect(warnings.join(' ')).toMatch(/Lines marked db/)
  })
})

describe('yara.scan', () => {
  const rules = 'rule pe_file { condition: uint16(0) == 0x5A4D }\nrule host { strings: $a = "updates.kanigara.example" xor(1-255) condition: $a }'
  it('scans several references and says why a rule did not match', () => {
    const result = run('yara.scan', { rules, refs: ['EV-001', 'EV-002', 'EV-005'] })
    expect(result).toMatchObject({ rules: ['pe_file', 'host'], scanned: 3, matched: 2, warnings: [] })
    expect(result.files.map(file => file.results.map(row => row.matched))).toEqual([[true, false], [true, false], [false, false]])
    expect(result.files[0].results[1].strings).toEqual([{ id: '$a', kind: 'text', count: 0, instances: [] }])
  })

  it('can look inside containers and reports only files with a match', () => {
    const name = encode('tool.bin'), data = files['sync-agent.bin'], archive = new Uint8Array(30 + name.length + data.length + 46 + name.length + 22), view = new DataView(archive.buffer), central = 30 + name.length + data.length
    // A ZIP archive with one stored file.
    let crc = -1; for (const byte of data) { crc ^= byte; for (let i = 0; i < 8; i++) crc = crc >>> 1 ^ (crc & 1 ? 0xedb88320 : 0) }
    for (const [at, value] of [[0, 0x04034b50], [14, ~crc >>> 0], [18, data.length], [22, data.length], [central, 0x02014b50], [central + 16, ~crc >>> 0], [central + 20, data.length], [central + 24, data.length], [central + 46 + name.length, 0x06054b50], [central + 46 + name.length + 12, 46 + name.length], [central + 46 + name.length + 16, central]]) view.setUint32(at, value, true)
    for (const [at, value] of [[4, 20], [26, name.length], [central + 6, 20], [central + 28, name.length], [central + 46 + name.length + 8, 1], [central + 46 + name.length + 10, 1]]) view.setUint16(at, value, true)
    archive.set(name, 30); archive.set(data, 30 + name.length); archive.set(name, central + 46)
    const local = open({ 'x.zip': archive })
    expect(run('yara.scan', { rules, refs: ['EV-001'] }, local).matched).toBe(0)
    const result = run('yara.scan', { rules, refs: ['EV-001'], inside: true }, local)
    expect(result.files.filter(file => file.results.some(row => row.matched)).map(file => file.ref)).toEqual(['EV-001:/tool.bin'])
    expect(run('pe.summary', { ref: 'EV-001:/tool.bin' }, local).name).toBe('tool.bin')
  })
})

describe('sandbox report', () => {
  const source = new Uint8Array(readFileSync(new URL('sync-agent-run.json', dir))), report = JSON.parse(new TextDecoder().decode(source)), { report: known } = golden
  /** The same run with one thing changed. */
  const variant = change => { const copy = structuredClone(report); change(copy); return encode(JSON.stringify(copy)) }
  const notes = bytes => summarizeReport(bytes).notes.map(item => item.id)
  const local = open({ 'report.json': source, 'found.bin': files['sync-agent-found.bin'], 'sync-agent.bin': files['sync-agent.bin'] })

  it('reads processes and calls like the CAPE reader of capa', () => {
    expect([source.length, sha256Hex(source)]).toEqual([known.size, known.sha256])
    const value = item => /^(?:0x[0-9a-f]+|\d+)$/i.test(item) ? Number(item) : item, { rows } = readReport(source), summary = summarizeReport(source)
    expect(summary.processes.map(item => [item.pid, item.parent, item.name, item.command, item.callCount])).toEqual(known.processes.map(item => [item.pid, item.parent, item.name, item.command, item.calls.length]))
    for (const item of known.processes) for (const [thread, id, api, args, result] of item.calls) {
      const row = rows.find(entry => entry.id === `call/${item.pid}/${id}`), call = report.behavior.processes.find(entry => entry.process_id === item.pid).calls[id]
      expect([row.cells.name, Number(call.thread_id), Number(call.return), call.arguments.map(entry => [entry.name, value(entry.value)])]).toEqual([api, thread, result, args])
      expect(row.cells.detail).toBe(`${call.arguments.map(entry => `${entry.name}=${entry.value}`).join(', ')}${call.repeated ? ` (repeated ${call.repeated} times)` : ''}${call.status ? '' : ` (failed, ${call.return})`}`)
    }
  })

  it('names the conditions, also the missing ones', () => {
    const value = (bytes, id) => summarizeReport(bytes).conditions.find(item => item.id === id).value
    expect(summarizeReport(source).conditions.map(item => item.id)).toEqual(Object.keys(CONDITION_NAMES))
    expect(['command', 'windows', 'account', 'rights', 'network', 'duration', 'limit'].map(id => value(source, id))).toEqual(['"C:\\Users\\analyst\\AppData\\Local\\Temp\\sync-agent-found.exe"', 'Windows 10 Pro', 'analyst', null, 'simulated (inetsim)', '120 s', 'reached'])
    const bare = variant(copy => { delete copy.info.route; delete copy.info.timeout; copy.behavior.processes[0].environ = {} })
    expect(['command', 'windows', 'account', 'network', 'limit'].map(id => value(bare, id))).toEqual([null, null, null, null, null])
    expect(readReport(bare).rows.find(row => row.id === 'condition/network').cells.detail).toBe('not stated in the report')
  })

  it('separates the sample and its children from other processes', () => {
    const origins = bytes => summarizeReport(bytes).processes.map(item => [item.pid, item.origin, item.depth])
    expect(origins(source)).toEqual([[2104, 'sample', 0], [3388, 'child', 1], [912, 'other', 0]])
    // The process ID of the parent was used again: a parent that starts after its child is another process.
    expect(origins(variant(copy => { copy.behavior.processes[0].first_seen = '2026-02-23 09:15:09,000' }))).toEqual([[2104, 'sample', 0], [3388, 'other', 0], [912, 'other', 0]])
    // A script is opened by another program. Its name in the command line is the link.
    const script = summarizeReport(variant(copy => { copy.target.file.name = 'invoice.js'; copy.behavior.processes[1].environ.CommandLine = 'wscript.exe "C:\\\\Temp\\\\Invoice.js"' }))
    expect([script.warnings, script.processes.map(item => [item.pid, item.origin])]).toEqual([[], [[3388, 'sample'], [2104, 'other'], [912, 'other']]])
    const renamed = summarizeReport(variant(copy => { copy.target.file.name = 'invoice.js' }))
    expect(renamed.warnings.join()).toMatch(/No process has the name of the submitted file/)
    expect(renamed.processes[0]).toMatchObject({ pid: 2104, origin: 'sample' })
    // Two processes that name each other as parent must not hang the reader.
    expect(origins(variant(copy => { const [a, b] = copy.behavior.processes; a.parent_id = b.process_id; b.first_seen = a.first_seen }))).toHaveLength(3)
  })

  it('describes the run without a verdict', () => {
    expect(notes(source)).toEqual(['simulated', 'waits', 'others', 'copy', 'clock', 'limit'])
    const early = variant(copy => { copy.info.route = 'none'; copy.info.timeout = false; copy.info.started = '2026-02-23 09:15:00'; copy.behavior.processes.length = 1; copy.dropped = [] })
    expect(notes(early)).toEqual(['offline', 'short'])
    expect(fill(summarizeReport(early).notes[1].text, summarizeReport(early).notes[1].values)).toMatch(/came 2\.4 s after the start, and the run lasted 120 s/)
    expect(notes(variant(copy => { for (const item of copy.behavior.processes) item.calls = [] }))).toContain('empty')
    expect(Object.values(RUN_NOTES).join(' ')).not.toMatch(/malicious|malware|suspicious|infected|dangerous/i)
  })

  it('lists events with their source and checks what signatures point at', () => {
    const { events, signatures } = summarizeReport(source), of = kind => events.filter(item => item.kind === kind).map(item => [item.record, item.object, item.ok])
    expect(of('file-open-write')).toEqual([['call/2104/3', 'C:\\ProgramData\\KanigaraSync\\synchelper.exe', true]])
    expect(of('file-open')).toEqual([['call/3388/1', 'C:\\ProgramData\\KanigaraSync\\settings.ini', false]])
    expect(of('registry-set')[0][1]).toBe('HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\\SyncHelper · C:\\ProgramData\\KanigaraSync\\synchelper.exe /svc 17')
    expect(of('connection')).toEqual([['call/3388/4', '203.0.113.45:8443', true], ['call/912/0', '198.51.100.123:123', true]])
    // Windows first ends the other threads of the process with the handle 0. Only the second call ends the process.
    expect(of('process-end')).toEqual([['call/2104/9', '0x00000000', true]])
    expect(summarizeReport(variant(copy => { copy.behavior.processes[0].calls[9].arguments[0].value = '0x000001f4' })).events.find(item => item.kind === 'process-terminate')).toMatchObject({ record: 'call/2104/9', object: '0x000001f4' })
    expect(signatures.map(item => item.details)).toEqual([['key: HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\\SyncHelper'], []])
    expect(signatures[0].calls).toEqual([{ record: 'call/2104/6', found: true }])
    expect(summarizeReport(variant(copy => { copy.signatures[0].data[1].cid = 99 })).signatures[0].calls).toEqual([{ record: 'call/2104/99', found: false }])
  })

  it('keeps guest times local and capture times in UTC', () => {
    const view = run('records.open', { ref: 'EV-001', type: 'sandbox-report' }, local), row = id => view.rows.find(item => item.id === id)
    expect(row('process/2104').stamp).toMatchObject({ iso: '2026-02-23T09:15:00.400', zone: 'local' })
    expect(row('dns/0').stamp).toMatchObject({ iso: '2026-03-11T08:00:04.100000Z', zone: 'utc', raw: '1773216004.1' })
    expect(row('flow/0')).toMatchObject({ stamp: null, ref: 'EV-001#flow/0' })
  })

  it('puts imports next to recorded calls, and checks first whether the report is about the file', () => {
    const found = run('behaviour.compare', { refs: ['EV-001', 'EV-002'] }, local), other = run('behaviour.compare', { refs: ['EV-001', 'EV-003'] }, local)
    expect([found.sameFile, other.sameFile, other.droppedAs]).toEqual([true, false, null])
    expect(found.imports).toEqual([{ name: 'GetProcAddress', dll: 'KERNEL32.dll', calls: [{ api: 'LdrGetProcedureAddress', count: 1 }] }, { name: 'LoadLibraryW', dll: 'KERNEL32.dll', calls: [] }, { name: 'ExitProcess', dll: 'KERNEL32.dll', calls: [{ api: 'NtTerminateProcess', count: 2 }] }])
    expect(found.others.map(item => item.api)).toContain('RegSetValueExW')
    // The connection of the bystander is not a call of the sample.
    expect(found.others.find(item => item.api === 'connect').count).toBe(1)
    expect(other.imports.find(item => item.name === 'CreateFileW').calls).toEqual([{ api: 'NtCreateFile', count: 2 }])
    expect(() => run('behaviour.compare', { refs: ['EV-002', 'EV-001'] }, local)).toThrow(FormatError)
  })

  it('says nothing about calls that it did not read', () => {
    const long = variant(copy => { const [first] = copy.behavior.processes; first.calls = Array.from({ length: 20100 }, (_, id) => ({ ...first.calls[2], id })); copy.info.duration = 900; copy.signatures[0].data[1].cid = 20050 }), summary = summarizeReport(long)
    expect(summary.warnings.join()).toMatch(/The report has 20108 calls\. The first 20000 are read/)
    // The other notes stay. Those about the last call and about the sum of all waits would be guesses.
    expect(notes(long)).toEqual(['simulated', 'others', 'copy', 'clock', 'limit'])
    expect(summary.signatures.map(item => item.calls[0].found)).toEqual([null, null])
    // Everything else keeps its place in the records. Only calls are missing there.
    expect(readReport(long).rows.map(row => row.id)).toEqual(expect.arrayContaining(['dns/0', 'dropped/1', 'signature/1', 'score']))
  })

  it('accepts reports of other shapes and refuses other files', () => {
    const odd = summarizeReport(variant(copy => {
      copy.target.file.name = ['a.exe', 'b.exe']; copy.dropped[0].guest_paths = 'C:\\x'; copy.behavior.processes[1].calls[0].arguments[0].value = []; copy.behavior.processes[2].process_id = null; copy.behavior.processes[0].calls.push(null, 7, {}); copy.network = []; copy.signatures = {}; copy.malscore = 'x'; copy.info.version = '2.0-dev'
    }))
    expect(odd.warnings.join(' ')).toMatch(/does not name CAPE.*1 processes without an ID/)
    expect(odd).toMatchObject({ dns: [], signatures: [], score: null })
    for (const bad of ['', '[]', '{}', '{"info":{}}', '{"info":', 'null']) expect(() => readReport(encode(bad))).toThrow(FormatError)
    const exact = encode(JSON.stringify(report).replace('"value":"0x00000120"', '"value":18446744073709551615'))
    expect(readReport(exact).rows.find(row => row.id === 'call/2104/1').cells.detail).toMatch(/Handle=18446744073709551615/)
    expect(damageReport(bytes => { readReport(bytes); structuredClone(summarizeReport(bytes)) }, source, { rounds: 80 })).toEqual([])
  })
})

describe('the viewer', () => {
  it('has every sentence of the engine as a literal, so that it can be translated', () => {
    const view = readFileSync(new URL('../../../features/forensics/lab/viewers/BinaryView.jsx', import.meta.url), 'utf8')
    const missing = Object.values({ ...OBSERVATIONS, ...STOPS, ...RUN_NOTES, ...CONDITION_NAMES }).filter(sentence => !view.includes(`t('${sentence}'`))
    expect(missing).toEqual([])
  })
})

describe('damaged files', () => {
  const quick = bytes => { const store = { item: id => ({ id, name: 'x.bin', size: bytes.length }), bytes: () => bytes, isDerived: () => false, derived: () => [], addDerived: () => ({}) }; return { store, vfs: createVfs(store) } }
  for (const name of names) it(`${name}: a clear error or a warning`, () => {
    const { format } = golden.files[name]
    expect(damageReport(bytes => binaries.readers[format](bytes, { ref: 'EV-001', name }), files[name])).toEqual([])
    expect(damageReport(bytes => {
      const where = quick(bytes)
      structuredClone(dispatch(where, `${format}.summary`, { ref: 'EV-001' }))
      for (const item of dispatch(where, 'code.functions', { ref: 'EV-001' }).functions.slice(0, 6)) for (const op of ['code.disassemble', 'code.graph', 'code.trace']) { try { dispatch(where, op, { ref: 'EV-001', rva: item.rva, limit: 200, args: [{ text: 'abc' }, { number: 3 }] }) } catch (error) { if (!(error instanceof FormatError)) throw error } }
    }, files[name], { rounds: 60 })).toEqual([])
  })

  it('damaged rules give a FormatError', () => {
    const source = encode(golden.yara.filter(item => item.file).at(-1).rule)
    expect(damageReport(bytes => scanBytes(parseRules(new TextDecoder().decode(bytes)), files['sensord.bin']), source, { rounds: 300 })).toEqual([])
  })

  it('counts and offsets from hostile headers stay bounded', () => {
    const copy = files['sync-agent.bin'].slice(), view = new DataView(copy.buffer), pe = view.getUint32(0x3c, true)
    view.setUint16(pe + 6, 0xffff, true); view.setUint32(pe + 8 + 4, 1, true); view.setUint32(pe + 8 + 8, 0xffffffff, true)
    const start = performance.now(), file = parseProgram(copy)
    expect(file.sections.length).toBeLessThanOrEqual(96)
    expect(file.warnings.length).toBeGreaterThan(0)
    expect(performance.now() - start).toBeLessThan(500)
    // 4,900 functions that all overlap, each with a size of 64 KB. Without a limit this would decode 20 million instructions.
    const code = parseProgram(files['sensord.bin']), size = 80000, nops = new Uint8Array(size).fill(0x90), image = { ...code.image, bytes: nops, entry: 0, offsetOf: at => at >= 0 && at < size ? at : null, sectionAt: at => at >= 0 && at < size ? section : null }
    const section = { name: '.text', rva: 0, size, offset: 0, flags: 'r-x', entropy: 0 }, symbols = Array.from({ length: 4900 }, (_, i) => ({ name: `f${i}`, rva: i * 3, size: 65536, type: 'FUNC', defined: true, table: '.symtab' })), again = performance.now()
    const list = functionsOf({ ...code, symbols, image: { ...image, sections: [section] } })
    expect([list.functions.length, list.warnings]).toEqual([4900, ['Not all calls and jumps were followed. The list can miss functions or contain parts of them']])
    expect(performance.now() - again).toBeLessThan(2000)
  })
})
