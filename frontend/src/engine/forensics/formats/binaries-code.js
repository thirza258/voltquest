/**
 * Code view for x86-64 programs: the list of functions, a listing, and the blocks with their branches. Everything comes
 * from reading bytes. A listing follows the control flow first, so it does not lose its place when data lies between
 * instructions; bytes that no path reaches are decoded in a straight line and marked as not reached.
 */
import { FormatError, hex, printable } from '../bytes.js'
import { decode } from './binaries-x86.js'

const CAPS = { functions: 5000, instructions: 4000, span: 64 * 1024, scan: 2 * 1024 * 1024, followed: 400000 }
export const hexAddress = value => `0x${value.toString(16)}`
const ENDS = new Set(['ret', 'jmp', 'hlt', 'ud2', 'int3'])

/** This view knows one instruction set. For other processors it says so instead of printing nonsense. */
export function requireCode(file) {
  if (file.dotnet && !file.unwind?.length) throw new FormatError('This is a .NET program. Its code is stored as CIL, which this view does not read')
  if (file.image.machine !== 'x86-64') throw new FormatError(`This view reads x86-64 code only. This file contains ${file.image.machine} code`)
  return file.image
}
const executable = section => Boolean(section && section.flags[2] === 'x')

/** Decodes one instruction at an RVA. Returns null when there are no bytes or the bytes are not in the supported subset. */
function instructionAt(image, rva) {
  const offset = image.offsetOf(rva), found = offset === null ? null : decode(image.bytes, offset, image.base + BigInt(rva))
  // An instruction must not run past the bytes that the loader maps.
  if (!found || image.offsetOf(rva + found.size - 1) !== offset + found.size - 1) return null
  return { ...found, rva, offset, to: found.target === null ? null : Number(BigInt.asIntN(64, found.target - image.base)) }
}

const lists = new WeakMap()
/** `{ name, rva, size, sources }` per function, sorted by address. `size` is null when the file does not record it. */
export function functionsOf(file) {
  // The listing, the graph and the trace all ask for this list, so it is made once per parsed file.
  if (!lists.has(file)) lists.set(file, findFunctions(file))
  return lists.get(file)
}
function findFunctions(file) {
  const { image } = file, found = new Map(), warnings = []
  const add = (rva, source, name = null, size = null) => {
    if (rva === null || rva === undefined || !executable(image.sectionAt(rva))) return
    const row = found.get(rva) ?? { name: null, rva, size: null, sources: [] }
    row.name ??= name || null; row.size ??= size || null
    if (!row.sources.includes(source)) row.sources.push(source)
    found.set(rva, row)
  }
  if (file.format === 'pe') {
    for (const item of file.exports?.functions ?? []) add(item.rva, 'export', item.name ?? `ordinal ${item.ordinal}`)
    for (const item of file.symbols) add(item.rva, 'symbol', item.name)
    for (const item of file.unwind) add(item.rva, 'unwind table', null, item.end - item.rva)
    for (const item of file.tls) add(item.rva, 'TLS callback')
  } else for (const item of file.symbols) if (item.defined && (item.type === 'FUNC' || item.type === 'GNU_IFUNC')) add(item.rva, item.table === '.dynsym' ? 'export' : 'symbol', item.name, item.size)
  add(image.entry, 'entry point', 'entry')
  if (image.machine === 'x86-64' && !(file.dotnet && !file.unwind.length)) {
    // A call in code that a path from a known function reaches shows another function, also without a name or an entry
    // in a table. `covered` keeps all addresses on these paths. Damaged tables can describe thousands of functions that
    // overlap, so every decoded instruction counts, also when it is decoded again.
    const covered = new Set(), followed = new Set()
    let work = 0, complete = true
    const follow = (start, starts) => {
      if (work >= CAPS.followed) { complete = false; return [] }
      const { lines } = explore(image, start, limitOf(image, start, found.get(start).size, starts))
      work += lines.size
      for (const rva of lines.keys()) covered.add(rva)
      return lines.values()
    }
    for (let fresh = [...found.keys()]; fresh.length && complete && found.size < CAPS.functions;) {
      const starts = [...found.keys()].sort((a, b) => a - b)
      for (const start of fresh) {
        followed.add(start)
        for (const line of follow(start, starts)) if (line.name === 'call' && line.to !== null && !found.has(line.to) && found.size < CAPS.functions) add(line.to, 'call')
      }
      fresh = [...found.keys()].filter(rva => !followed.has(rva))
    }
    // Compilers align functions and fill the gap with int3 or nop. An aligned address after such a gap, or after an
    // instruction that ends a path, is probably a function, unless a jump of the function before it leads there.
    // It is a guess, and the list says so. For a test, the names and the function table of two Go programs were ignored:
    // 2,708 of 2,914 functions were found, and 43 entries were wrong. Compressed or encrypted data gives only false hits,
    // so sections with a very high entropy are left out.
    let scanned = 0
    const starts = [...found.keys()].sort((a, b) => a - b)
    for (const section of image.sections.filter(executable)) {
      if (section.rva === null || section.entropy > 7 || (scanned += section.size) > CAPS.scan) continue
      const known = [...found.values()].filter(item => item.size).map(item => [item.rva, item.rva + item.size]).sort((a, b) => a[0] - b[0])
      let next = 0, boundary = true, called = false
      for (let rva = section.rva; rva < section.rva + section.size && found.size < CAPS.functions;) {
        while (next < known.length && known[next][1] <= rva) next++
        if (next < known.length && known[next][0] <= rva) { rva = known[next][1]; boundary = true; continue }
        const line = instructionAt(image, rva)
        if (!line) { rva++; boundary = false; continue }
        const filler = line.name === 'int3' || line.name === 'nop'
        if (boundary && !filler && rva % 16 === 0 && !found.has(rva) && !covered.has(rva)) {
          add(rva, 'guess')
          follow(rva, starts)
        }
        // A small static program ends with a system call. Padding behind it also shows that the function is over.
        boundary = filler ? boundary || called : ENDS.has(line.name)
        called = line.name === 'syscall'
        rva += line.size
      }
    }
    if (!complete) warnings.push('Not all calls and jumps were followed. The list can miss functions or contain parts of them')
  }
  const rows = [...found.values()].sort((a, b) => a.rva - b.rva)
  if (rows.length > CAPS.functions) warnings.push(`Only the first ${CAPS.functions} of ${rows.length} functions are listed`)
  return { functions: rows.slice(0, CAPS.functions).map(item => ({ ...item, name: item.name ?? `sub_${(image.base + BigInt(item.rva)).toString(16)}`, address: hexAddress(image.base + BigInt(item.rva)), offset: image.offsetOf(item.rva) })), warnings }
}

/** The first address behind a function: its recorded size, else the next known start, else the end of the section. */
function limitOf(image, start, size, starts) {
  const section = image.sectionAt(start), end = section ? section.rva + section.size : start + CAPS.span
  if (size) return start + Math.min(size, CAPS.span)
  let low = 0, high = starts.length
  while (low < high) { const middle = low + high >> 1; if (starts[middle] > start) high = middle; else low = middle + 1 }
  return Math.min(end, starts[low] ?? end, start + CAPS.span)
}

/** Finds the start RVA for `{ rva }`, `{ offset }`, `{ address }` or `{ name }`. */
export function locate(file, { rva = null, offset = null, address = null, name = null }) {
  const { image } = file
  const number = (value, what) => { try { return BigInt(value) } catch { throw new FormatError(`${value} is not a valid ${what}`) } }
  let at = null
  if (name !== null) {
    at = functionsOf(file).functions.find(item => item.name === name)?.rva ?? null
    if (at === null) throw new FormatError(`This file has no function named ${name}`)
  } else if (rva !== null) at = Number(number(rva, 'RVA'))
  else if (offset !== null) { at = image.rvaOf(Number(number(offset, 'file offset'))); if (at === null) throw new FormatError(`File offset ${offset} is not part of the loaded image`) }
  else if (address !== null) at = Number(number(address, 'address') - image.base)
  else throw new FormatError('Give a function name, an address, an RVA or a file offset')
  if (at < 0 || image.offsetOf(at) === null) throw new FormatError(`${hexAddress(image.base + BigInt(at))} is not in the file`)
  return at
}

/** Follows every path from `start`. `end` is the first address that belongs to something else. */
export function explore(image, start, end) {
  const lines = new Map(), queue = [start], leaders = new Set([start]), problems = []
  const inside = rva => rva >= start && rva < end
  while (queue.length) {
    for (let rva = queue.pop(); inside(rva) && !lines.has(rva);) {
      if (lines.size >= CAPS.instructions) { problems.push(`The listing stops after ${CAPS.instructions} instructions`); queue.length = 0; break }
      const line = instructionAt(image, rva)
      if (!line || rva + line.size > end) { problems.push(`The bytes at ${hexAddress(image.base + BigInt(rva))} are not in the supported instruction set`); break }
      lines.set(rva, line)
      const branch = line.to !== null && line.name !== 'call'
      if (branch && inside(line.to)) { leaders.add(line.to); queue.push(line.to) }
      if (ENDS.has(line.name)) break
      rva += line.size
      if (branch) leaders.add(rva)
    }
  }
  return { lines, leaders, problems }
}

/** Where a function can end at most: its recorded size, else the next known function, else the end of the section. */
export function boundsOf(file, start) {
  const { image } = file, list = functionsOf(file).functions, index = list.findIndex(item => item.rva === start), own = index >= 0 ? list[index] : null
  return { own, end: limitOf(image, start, own?.size, list.map(item => item.rva)), exact: Boolean(own?.size) && own.size <= CAPS.span }
}

/** Names for addresses that an instruction mentions: functions, imported functions and sections. */
export function namer(file) {
  const { image } = file, functions = new Map(functionsOf(file).functions.map(item => [item.rva, item.name])), slots = new Map(file.format === 'pe' ? file.imports.map(item => [item.thunk, `${item.dll}!${item.name ?? item.known ?? `#${item.ordinal}`}`]) : [])
  const preview = offset => { let end = offset; while (end < image.bytes.length && end - offset < 48 && printable(image.bytes[end]) === String.fromCharCode(image.bytes[end])) end++; return end - offset >= 4 ? String.fromCharCode(...image.bytes.subarray(offset, end)) : null }
  return rva => {
    if (rva < 0) return null
    const section = image.sectionAt(rva), offset = image.offsetOf(rva), name = functions.get(rva) ?? slots.get(rva) ?? null
    return { address: hexAddress(image.base + BigInt(rva)), rva, offset, name, section: section?.name ?? null, text: !name && offset !== null && !executable(section) ? preview(offset) : null }
  }
}

/** The listing of one function: `{ name, address, lines, warnings }`. */
export function disassemble(file, where) {
  const image = requireCode(file), start = locate(file, where), { own, end, exact } = boundsOf(file, start), { lines: reached, problems } = explore(image, start, end), describe = namer(file)
  const last = Math.max(start, ...[...reached.values()].map(line => line.rva + line.size)), stop = exact ? end : last === start ? Math.min(end, start + 16) : last
  const starts = [...reached.keys()].sort((a, b) => a - b), lines = []
  let index = 0, lost = false, cut = false
  for (let rva = start; rva < stop;) {
    if (lines.length >= CAPS.instructions) { cut = true; break }
    while (index < starts.length && starts[index] < rva) index++
    let line = reached.get(rva) ?? null
    const known = Boolean(line)
    if (known) lost = false
    else { line = instructionAt(image, rva); if (line && rva + line.size > Math.min(stop, starts[index] ?? stop)) line = null }
    const offset = image.offsetOf(rva), size = line?.size ?? 1, memory = line?.ops.find(op => op.kind === 'mem' && op.rip)
    if (offset === null) break
    lines.push({
      address: hexAddress(image.base + BigInt(rva)), rva, offset, bytes: hex(image.bytes.subarray(offset, offset + size)), mnemonic: line?.mnemonic ?? 'db', operands: line?.operands ?? `0x${hex(image.bytes.subarray(offset, offset + 1))}`,
      target: line && line.to !== null ? describe(line.to) : null, reference: memory ? describe(Number(BigInt.asIntN(64, memory.address - image.base))) : null, reached: known, unknown: !line, uncertain: !known && lost,
    })
    if (!line) lost = true
    rva += size
  }
  const warnings = [...problems]
  if (cut) warnings.push(`Only the first ${CAPS.instructions} lines are shown`)
  if (lines.some(line => line.unknown)) warnings.push('Lines marked db are bytes outside the supported instruction set, or data. Lines after them may start in the middle of an instruction')
  return { name: own?.name ?? `sub_${(image.base + BigInt(start)).toString(16)}`, sources: own?.sources ?? [], address: hexAddress(image.base + BigInt(start)), rva: start, offset: image.offsetOf(start), size: stop - start, exact, lines, warnings }
}

/** Basic blocks and edges. A block starts at a branch target or after a branch, and it ends with a branch or a return. */
export function graph(file, where) {
  const image = requireCode(file), start = locate(file, where), { own, end } = boundsOf(file, start), { lines, leaders, problems } = explore(image, start, end), describe = namer(file)
  const order = [...lines.keys()].sort((a, b) => a - b), blocks = [], address = rva => hexAddress(image.base + BigInt(rva))
  let block = null
  for (const [index, rva] of order.entries()) {
    const line = lines.get(rva), previous = index ? lines.get(order[index - 1]) : null
    if (!block || leaders.has(rva) || !previous || previous.rva + previous.size !== rva) blocks.push(block = { id: blocks.length, rva, address: address(rva), end: rva, lines: [], next: [], exit: null })
    block.lines.push({ address: address(rva), rva, text: `${line.mnemonic} ${line.operands}`.trim() }); block.end = rva + line.size
  }
  const byStart = new Map(blocks.map(item => [item.rva, item.id]))
  for (const item of blocks) {
    const line = lines.get(item.lines.at(-1).rva), after = line.rva + line.size, link = (rva, kind) => { if (byStart.has(rva)) item.next.push({ to: byStart.get(rva), kind, back: rva <= line.rva }) }
    if (line.name === 'ret') item.exit = { kind: 'return', name: null }
    else if (line.name === 'jmp') { if (line.to === null) item.exit = { kind: 'indirect', name: null }; else if (lines.has(line.to)) link(line.to, 'jump'); else item.exit = { kind: 'tail', name: describe(line.to)?.name ?? address(line.to) } }
    else if (ENDS.has(line.name)) item.exit = { kind: 'stop', name: line.name }
    else if (line.to !== null && line.name !== 'call') { if (lines.has(line.to)) link(line.to, 'taken'); else item.exit = { kind: 'tail', name: describe(line.to)?.name ?? address(line.to) }; link(after, 'not taken') }
    else if (byStart.has(after)) link(after, 'next')
    else item.exit = { kind: 'unknown', name: null }
  }
  return { name: own?.name ?? `sub_${(image.base + BigInt(start)).toString(16)}`, address: address(start), rva: start, blocks, edges: blocks.reduce((sum, item) => sum + item.next.length, 0), loops: blocks.reduce((sum, item) => sum + item.next.filter(edge => edge.back).length, 0), warnings: problems }
}
