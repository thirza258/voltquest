/**
 * Step-by-step trace of one small function. This is an emulation in plain JavaScript: sixteen numbers stand for the
 * registers, and copies of the file's sections stand for memory. Nothing of the program runs on the computer.
 *
 * The trace is made for pure computations such as a decoder or a checksum. It stays inside one function and stops, with
 * a reason, at everything else: calls to other code, system calls, privileged instructions, memory it does not own, and
 * instructions it does not know. Flags that the processor manual leaves undefined are kept as unknown; a branch that
 * depends on one stops the trace, because a real processor could go either way.
 */
import { FormatError, encode, hex, printable, unhex } from '../bytes.js'
import { CONDITIONS, REG64 } from './binaries-x86.js'
import { boundsOf, explore, hexAddress, locate, namer, requireCode } from './binaries-code.js'

export const TRACE_LIMITS = Object.freeze({ steps: 20000, recorded: 5000, scratch: 64 * 1024, shown: 1024 })
const RETURN = 0xfffffffffffff000n, STACK_SIZE = 0x10000
const FLAGS = ['CF', 'PF', 'AF', 'ZF', 'SF', 'OF']
/** Registers of the first arguments, per calling convention. */
export const ARGUMENTS = { windows: ['rcx', 'rdx', 'r8', 'r9'], sysv: ['rdi', 'rsi', 'rdx', 'rcx', 'r8', 'r9'] }
const SYSTEM = new Set(['syscall', 'int', 'int3', 'hlt', 'in', 'out', 'cli', 'sti', 'cpuid', 'rdtsc', 'rdtscp', 'rdpmc', 'rdmsr', 'wrmsr', 'xgetbv', 'invd', 'wbinvd', 'ud2'])
const U = (value, size) => BigInt.asUintN(size * 8, value), S = (value, size) => BigInt.asIntN(size * 8, value)
const top = (value, size) => Boolean(value >> BigInt(size * 8 - 1) & 1n)
const PARITY = Array.from({ length: 256 }, (_, i) => !(i.toString(2).replaceAll('0', '').length % 2))

/** Ends a trace. `kind` selects the sentence that the view shows. */
class Halt extends Error { constructor(kind, values = {}) { super(kind); this.kind = kind; this.values = values } }

/** Memory areas. Reads see the file's bytes and zeros behind them; writes go to a private map, so evidence never changes. */
export class Memory {
  constructor(areas) { this.areas = areas.map(area => ({ ...area, written: new Map() })) }
  find(address, size) {
    const area = this.areas.find(item => address >= item.start && address + BigInt(size) <= item.start + BigInt(item.size))
    if (!area) throw new Halt('memory', { address: hexAddress(address) })
    return area
  }
  read(address, size) {
    const area = this.find(address, size), at = Number(address - area.start)
    let value = 0n
    for (let i = size - 1; i >= 0; i--) value = value << 8n | BigInt(area.written.get(at + i) ?? area.data[at + i] ?? 0)
    return value
  }
  write(address, value, size) {
    const area = this.find(address, size), at = Number(address - area.start)
    if (!area.writable) throw new Halt('readonly', { address: hexAddress(address) })
    for (let i = 0; i < size; i++) area.written.set(at + i, Number(value >> BigInt(8 * i) & 0xffn))
  }
}

/**
 * Runs decoded instructions. `fetch(address)` gives the instruction inside the function, or null outside it. `registers`
 * is an array of sixteen BigInt values and `flags` an object; both are changed in place. Returns why it stopped.
 */
export function emulate({ fetch, memory, registers, flags, address, limit, onStep = () => {}, stopAt = null }) {
  let reads = [], writes = [], executed = 0, branch = null
  const readMemory = (at, size) => { const value = memory.read(at, size); reads.push({ address: at, size, value }); return value }
  const writeMemory = (at, value, size) => { const before = memory.read(at, size); memory.write(at, value, size); writes.push({ address: at, size, before, value: U(value, size) }) }
  const place = op => {
    if (op.segment) throw new Halt('segment', { name: op.segment })
    return op.rip ? op.address : U((op.base === null ? 0n : registers[op.base]) + (op.index === null ? 0n : registers[op.index] * BigInt(op.scale)) + op.disp, 8)
  }
  const get = (op, size = op.size) => {
    if (op.kind === 'imm') return U(op.value, size)
    if (op.kind === 'mem') return readMemory(place(op), op.size)
    if (op.vector) throw new Halt('unsupported')
    return op.high ? registers[op.number] >> 8n & 0xffn : U(registers[op.number], op.size)
  }
  const set = (op, value) => {
    if (op.kind === 'mem') return writeMemory(place(op), value, op.size)
    if (op.vector) throw new Halt('unsupported')
    const old = registers[op.number]
    // A 32-bit result clears the upper half of the register; 8-bit and 16-bit results keep the rest.
    registers[op.number] = op.high ? old & ~0xff00n | U(value, 1) << 8n : op.size >= 4 ? U(value, op.size) : old & ~U(-1n, op.size) | U(value, op.size)
  }
  const flag = name => { if (flags[name] === null) throw new Halt('flag', { flag: name }); return flags[name] }
  const either = (a, b) => { if (flags[a] || flags[b]) return true; return flag(a) || flag(b) }
  const test = name => {
    const index = CONDITIONS.indexOf(name), base = CONDITIONS[index & ~1]
    const value = { o: () => flag('OF'), b: () => flag('CF'), e: () => flag('ZF'), be: () => either('CF', 'ZF'), s: () => flag('SF'), p: () => flag('PF'), l: () => flag('SF') !== flag('OF'), le: () => flags.ZF || (flag('ZF'), flag('SF') !== flag('OF')) }[base]()
    return index & 1 ? !value : value
  }
  const results = (value, size) => { flags.ZF = value === 0n; flags.SF = top(value, size); flags.PF = PARITY[Number(value & 0xffn)] }
  const undefine = (...names) => { for (const name of names) flags[name] = null }
  const add = (a, b, carry, size) => { const sum = a + b + carry, value = U(sum, size); flags.CF = sum !== value; flags.OF = top(~(a ^ b) & (a ^ value) & U(-1n, size), size); flags.AF = Boolean((a ^ b ^ value) & 16n); results(value, size); return value }
  const subtract = (a, b, borrow, size) => { const value = U(a - b - borrow, size); flags.CF = a < b + borrow; flags.OF = top((a ^ b) & (a ^ value), size); flags.AF = Boolean((a ^ b ^ value) & 16n); results(value, size); return value }
  const logic = (value, size) => { flags.CF = false; flags.OF = false; undefine('AF'); results(value, size); return value }
  const push = (value, size = 8) => { registers[4] = U(registers[4] - BigInt(size), 8); writeMemory(registers[4], value, size) }
  const pop = (size = 8) => { const value = readMemory(registers[4], size); registers[4] = U(registers[4] + BigInt(size), 8); return value }

  const shift = (name, ops) => {
    const [target, by] = ops, size = target.size, bits = BigInt(size * 8), count = get(by) & (size === 8 ? 63n : 31n), value = get(target)
    if (!count) return set(target, value)
    let out
    if (name === 'rol' || name === 'ror') {
      const turn = count % bits, left = name === 'rol' ? turn : (bits - turn) % bits
      out = U(value << left | value >> (bits - left), size)
      flags.CF = name === 'rol' ? Boolean(out & 1n) : top(out, size)
      flags.OF = count === 1n ? name === 'rol' ? top(out, size) !== flags.CF : top(out, size) !== Boolean(out >> (bits - 2n) & 1n) : null
      return set(target, out)
    }
    if (name === 'shl' || name === 'sal') { out = U(value << count, size); flags.CF = count < bits ? Boolean(value >> (bits - count) & 1n) : null; flags.OF = count === 1n ? top(out, size) !== flags.CF : null }
    else if (name === 'shr') { out = value >> count; flags.CF = count < bits ? Boolean(value >> (count - 1n) & 1n) : null; flags.OF = count === 1n ? top(value, size) : null }
    else { const signed = S(value, size); out = U(signed >> count, size); flags.CF = Boolean(signed >> (count - 1n) & 1n); flags.OF = count === 1n ? false : null }
    undefine('AF'); results(out, size); set(target, out)
  }
  const accumulator = (size, high = false) => size === 1 && high ? { kind: 'reg', number: 0, size: 1, high: true } : { kind: 'reg', number: high ? 2 : 0, size }
  const multiply = (op, signed) => {
    const size = op.size, view = signed ? S : U, product = view(get(accumulator(size)), size) * view(get(op), size), low = U(product, size), fits = view(low, size) === product
    set(accumulator(size), low); set(accumulator(size, true), U(product >> BigInt(size * 8), size))
    flags.CF = flags.OF = !fits; undefine('SF', 'ZF', 'AF', 'PF')
  }
  const divide = (op, signed) => {
    const size = op.size, view = signed ? S : U, divisor = view(get(op), size), dividend = view(get(accumulator(size, true)) << BigInt(size * 8) | get(accumulator(size)), size * 2)
    if (!divisor) throw new Halt('divide')
    const quotient = dividend / divisor
    if (view(quotient, size) !== quotient) throw new Halt('divide')
    set(accumulator(size), quotient); set(accumulator(size, true), dividend % divisor); undefine(...FLAGS)
  }
  const bit = (name, [target, index]) => {
    // With a register as index, the bit may lie far away from the memory operand.
    if (target.kind === 'mem' && index.kind === 'reg') throw new Halt('unsupported')
    const at = get(index, target.size) % BigInt(target.size * 8), value = get(target), one = 1n << at
    flags.CF = Boolean(value & one); undefine('OF', 'SF', 'AF', 'PF')
    if (name !== 'bt') set(target, name === 'bts' ? value | one : name === 'btr' ? value & ~one : value ^ one)
  }
  const width = value => value === 0n ? 0 : value.toString(2).length
  const count = (name, [target, source]) => {
    const value = get(source), bits = source.size * 8, low = value ? width(value & -value) - 1 : bits
    if (name === 'popcnt') { set(target, BigInt(value.toString(2).replaceAll('0', '').length)); Object.assign(flags, { CF: false, PF: false, AF: false, SF: false, OF: false, ZF: value === 0n }); return }
    if (name === 'tzcnt' || name === 'lzcnt') { const out = BigInt(name === 'tzcnt' ? low : bits - width(value)); set(target, out); flags.CF = value === 0n; flags.ZF = out === 0n; undefine('OF', 'SF', 'PF', 'AF'); return }
    // For a source of zero the target keeps its old value, as AMD documents and Intel processors do.
    flags.ZF = value === 0n; undefine('CF', 'OF', 'SF', 'AF', 'PF')
    set(target, value ? BigInt(name === 'bsf' ? low : width(value) - 1) : get(target))
  }

  const extend = { cbw: [1, 2], cwde: [2, 4], cdqe: [4, 8] }, spread = { cwd: 2, cdq: 4, cqo: 8 }
  /** Executes one instruction. Returns the next address. */
  const step = (line, here, next) => {
    const { name, ops } = line, [a, b, c] = ops
    const go = to => { if (to !== stopAt && to !== RETURN && !fetch(to)) throw new Halt('outside', { address: to }); return to }
    if (line.prefix && line.prefix !== 'bnd' && line.prefix !== 'notrack' && line.prefix !== 'repz') throw new Halt('unsupported')
    if (SYSTEM.has(name)) throw new Halt('system')
    switch (name) {
      case 'nop': case 'endbr64': case 'pause': break
      case 'mov': case 'movabs': set(a, get(b, a.size)); break
      case 'movzx': set(a, get(b)); break
      case 'movsx': case 'movsxd': set(a, S(get(b), b.size)); break
      case 'lea': { if (b.segment) throw new Halt('unsupported'); set(a, place(b)); break }
      case 'xchg': { const left = get(a), right = get(b); set(a, right); set(b, left); break }
      case 'bswap': { const value = get(a); let out = 0n; for (let i = 0; i < a.size; i++) out = out << 8n | value >> BigInt(8 * i) & 0xffn; set(a, out); break }
      case 'add': set(a, add(get(a), get(b, a.size), 0n, a.size)); break
      case 'adc': set(a, add(get(a), get(b, a.size), flag('CF') ? 1n : 0n, a.size)); break
      case 'sub': set(a, subtract(get(a), get(b, a.size), 0n, a.size)); break
      case 'sbb': set(a, subtract(get(a), get(b, a.size), flag('CF') ? 1n : 0n, a.size)); break
      case 'cmp': subtract(get(a), get(b, a.size), 0n, a.size); break
      case 'and': set(a, logic(get(a) & get(b, a.size), a.size)); break
      case 'or': set(a, logic(get(a) | get(b, a.size), a.size)); break
      case 'xor': set(a, logic(get(a) ^ get(b, a.size), a.size)); break
      case 'test': logic(get(a) & get(b, a.size), a.size); break
      case 'inc': case 'dec': { const carry = flags.CF; set(a, name === 'inc' ? add(get(a), 1n, 0n, a.size) : subtract(get(a), 1n, 0n, a.size)); flags.CF = carry; break }
      case 'neg': set(a, subtract(0n, get(a), 0n, a.size)); break
      case 'not': set(a, U(~get(a), a.size)); break
      case 'shl': case 'sal': case 'shr': case 'sar': case 'rol': case 'ror': shift(name, ops); break
      case 'mul': multiply(a, false); break
      case 'imul': {
        if (ops.length === 1) { multiply(a, true); break }
        const product = S(get(c ? b : a), a.size) * S(get(c ?? b, a.size), a.size)
        set(a, U(product, a.size)); flags.CF = flags.OF = S(product, a.size) !== product; undefine('SF', 'ZF', 'AF', 'PF'); break
      }
      case 'div': divide(a, false); break
      case 'idiv': divide(a, true); break
      case 'cbw': case 'cwde': case 'cdqe': set(accumulator(extend[name][1]), S(get(accumulator(extend[name][0])), extend[name][0])); break
      case 'cwd': case 'cdq': case 'cqo': set(accumulator(spread[name], true), top(get(accumulator(spread[name])), spread[name]) ? -1n : 0n); break
      case 'bt': case 'bts': case 'btr': case 'btc': bit(name, ops); break
      case 'bsf': case 'bsr': case 'tzcnt': case 'lzcnt': case 'popcnt': count(name, ops); break
      case 'clc': flags.CF = false; break
      case 'stc': flags.CF = true; break
      case 'cmc': flags.CF = !flag('CF'); break
      case 'push': push(a.kind === 'imm' ? a.value : get(a), a.width ?? a.size); break
      case 'pop': set(a, pop(a.size)); break
      case 'leave': registers[4] = registers[5]; registers[5] = pop(); break
      case 'jmp': return go(line.target ?? get(a))
      case 'call': { const to = go(line.target ?? get(a)); push(next); return to }
      case 'ret': { const to = pop(); if (a) registers[4] = U(registers[4] + a.value, 8); return go(to) }
      default: {
        if (name === 'jrcxz') { branch = registers[1] === 0n; return branch ? go(line.target) : next }
        if (name[0] === 'j') { branch = test(name.slice(1)); return branch ? go(line.target) : next }
        if (name.startsWith('set')) set(a, test(name.slice(3)) ? 1n : 0n)
        else if (name.startsWith('cmov')) { const value = get(b), taken = test(name.slice(4)); set(a, taken ? value : get(a)) }
        else throw new Halt('unsupported')
      }
    }
    return next
  }

  while (executed < limit) {
    const line = fetch(address)
    if (!line) return { kind: 'bytes', values: { address: hexAddress(address) }, executed, address }
    const before = registers.slice(), flagsBefore = { ...flags }
    reads = []; writes = []; branch = null
    try {
      const next = step(line, address, address + BigInt(line.size))
      executed++
      onStep({ line, address, before, flagsBefore, reads, writes, branch })
      if (next === stopAt || next === RETURN) return { kind: 'returned', values: {}, executed, address: next }
      address = next
    } catch (error) {
      if (!(error instanceof Halt)) throw error
      // An instruction that cannot finish changes nothing.
      for (let i = 0; i < 16; i++) registers[i] = before[i]
      Object.assign(flags, flagsBefore)
      return { kind: error.kind, values: { name: line.name, ...error.values }, executed, address }
    }
  }
  return { kind: 'limit', values: { count: limit }, executed, address }
}

/** Why a trace ended. The view translates these sentences; `{...}` parts are filled in from `values`. */
export const STOPS = {
  returned: 'The function returned to its caller.',
  limit: 'Stopped after {count} steps. The function may contain a longer loop.',
  outside: 'Stopped before a call or jump to {target}. The trace stays inside one function.',
  system: 'Stopped at {name}. System calls, interrupts, port access and processor queries are not emulated.',
  unsupported: 'Stopped at {name}. The trace does not support this instruction.',
  bytes: 'Stopped at {address}. The bytes there are not in the supported instruction set.',
  memory: 'Stopped: the instruction uses address {address}, which is outside the memory of this trace.',
  readonly: 'Stopped: the instruction writes to {address}, which is read-only.',
  segment: 'Stopped: the instruction uses the {name} segment, which holds thread data that this trace does not have.',
  flag: 'Stopped: the instruction needs the {flag} flag, which the instructions before it left undefined.',
  divide: 'Stopped: the division has no valid result. The divisor is zero or the result is too large.',
}

const integer = (value, what) => { try { return BigInt(typeof value === 'string' ? value.trim() : value) } catch { throw new FormatError(`${what} is not a number: ${value}`) } }

/**
 * Traces a function of a parsed file. `args` are its arguments in order: `{ number }`, `{ text }`, `{ hex }`,
 * `{ buffer: size }`, or a place in the file as `{ rva }`, `{ address }`, `{ offset }` or `{ name }`. Text, hex and buffers get their
 * own scratch memory and are passed as pointers. `registers` sets further start values.
 */
export function trace(file, { args = [], abi = null, limit = 2000, registers: preset = {}, ...where }) {
  const image = requireCode(file), start = locate(file, where), { own, end } = boundsOf(file, start), { lines } = explore(image, start, end), describe = namer(file)
  const convention = abi ?? (file.format === 'pe' ? 'windows' : 'sysv'), order = ARGUMENTS[convention]
  if (!order) throw new FormatError(`Unknown calling convention ${convention}`)
  if (args.length > order.length) throw new FormatError(`The trace passes arguments in registers only: at most ${order.length}`)
  const steps = Math.max(1, Math.min(Number(limit) || 1, TRACE_LIMITS.steps))

  const parts = image.regions.map(item => ({ start: image.base + BigInt(item.rva), size: item.size, data: image.bytes.subarray(item.offset, item.offset + item.fileSize), writable: item.writable, area: null }))
  const free = (candidates, size) => candidates.find(from => parts.every(item => from + BigInt(size) <= item.start || from >= item.start + BigInt(item.size)))
  const scratchBase = free([0x20000n, 0x7a0000000000n, 0x50000000n], TRACE_LIMITS.scratch), stackBase = free([0x7ffdf0000000n, 0x60000000n, 0x7b0000000000n], STACK_SIZE)
  const values = Array.from({ length: 16 }, () => 0n), described = []
  let used = 0
  const give = (bytes, size, label) => {
    if (used + size > TRACE_LIMITS.scratch) throw new FormatError(`The arguments need more than ${TRACE_LIMITS.scratch} bytes of scratch memory`)
    const from = scratchBase + BigInt(used)
    parts.push({ start: from, size, data: bytes, writable: true, area: label }); used += size + 15 & ~15
    return from
  }
  for (const [index, arg] of args.entries()) {
    const register = order[index], label = `argument ${index + 1}`
    let value, kind
    if (arg.number !== undefined) { value = U(integer(arg.number, label), 8); kind = 'number' }
    else if (arg.text !== undefined) { const bytes = encode(`${arg.text}\0`); value = give(bytes, bytes.length, label); kind = 'text' }
    else if (arg.hex !== undefined) { const bytes = unhex(String(arg.hex)); value = give(bytes, Math.max(1, bytes.length), label); kind = 'bytes' }
    else if (arg.buffer !== undefined) { const size = Number(integer(arg.buffer, label)); if (!(size > 0 && size <= TRACE_LIMITS.scratch)) throw new FormatError(`${label}: a buffer has 1 to ${TRACE_LIMITS.scratch} bytes`); value = give(new Uint8Array(0), size, label); kind = 'buffer' }
    else { value = image.base + BigInt(locate(file, arg)); kind = 'address' }
    values[REG64.indexOf(register)] = value; described.push({ register, kind, value: hexAddress(value) })
  }
  for (const [name, value] of Object.entries(preset)) { const index = REG64.indexOf(name); if (index < 0 || index === 4) throw new FormatError(`${name} cannot be set`); values[index] = U(integer(value, name), 8) }

  // As after a real call: the return address is on the stack, and Windows reserves 32 bytes above it.
  const stack = new Uint8Array(STACK_SIZE), returnAt = STACK_SIZE - 0x100 - 8
  for (let i = 0; i < 8; i++) stack[returnAt + i] = Number(RETURN >> BigInt(8 * i) & 0xffn)
  values[4] = stackBase + BigInt(returnAt)
  const memory = new Memory([...parts, { start: stackBase, size: STACK_SIZE, data: stack, writable: true, area: 'stack' }]), flags = Object.fromEntries(FLAGS.map(name => [name, false]))
  const show = registers => Object.fromEntries(REG64.map((name, i) => [name, hexAddress(registers[i])])), first = show(values)

  const recorded = [], fetch = address => { const rva = address - image.base; return rva >= 0n && rva < 0x100000000n ? lines.get(Number(rva)) ?? null : null }
  const outcome = emulate({
    fetch, memory, registers: values, flags, address: image.base + BigInt(start), limit: steps,
    onStep({ line, address, before, flagsBefore, reads, writes, branch }) {
      if (recorded.length >= TRACE_LIMITS.recorded) return
      const changes = []
      for (let i = 0; i < 16; i++) if (values[i] !== before[i]) changes.push({ kind: 'register', name: REG64[i], before: hexAddress(before[i]), value: hexAddress(values[i]) })
      for (const name of FLAGS) if (flags[name] !== flagsBefore[name]) changes.push({ kind: 'flag', name, before: flagsBefore[name], value: flags[name] })
      for (const item of writes) changes.push({ kind: 'memory', name: hexAddress(item.address), size: item.size, before: hexAddress(item.before), value: hexAddress(item.value) })
      recorded.push({ n: recorded.length + 1, address: hexAddress(address), rva: line.rva, text: `${line.mnemonic} ${line.operands}`.trim(), reads: reads.map(item => ({ address: hexAddress(item.address), size: item.size, value: hexAddress(item.value) })), changes, branch })
    },
  })
  const stopAddress = outcome.values.address, target = outcome.kind === 'outside' ? describe(Number(BigInt.asIntN(64, stopAddress - image.base))) : null
  const stopValues = { ...outcome.values, ...(target ? { address: target.address, target: target.name ?? target.address } : outcome.kind === 'outside' ? { address: hexAddress(stopAddress), target: hexAddress(stopAddress) } : {}) }

  /* What the function left behind in memory: runs of written bytes per area. */
  const written = []
  for (const area of memory.areas) {
    const places = [...area.written.keys()].sort((a, b) => a - b)
    for (let i = 0; i < places.length && written.length < 64;) {
      let j = i
      while (j + 1 < places.length && places[j + 1] === places[j] + 1) j++
      const from = area.start + BigInt(places[i]), size = j - i + 1, bytes = Uint8Array.from(places.slice(i, Math.min(j + 1, i + TRACE_LIMITS.shown)), at => area.written.get(at)), rva = area.area ? null : Number(from - image.base)
      written.push({ area: area.area ?? image.sectionAt(rva)?.name ?? '', address: hexAddress(from), size, hex: hex(bytes), text: Array.from(bytes, printable).join('') })
      i = j + 1
    }
  }
  const warnings = []
  if (outcome.executed > recorded.length) warnings.push(`${outcome.executed} steps ran; the first ${recorded.length} are listed`)
  return {
    emulated: true, name: own?.name ?? `sub_${(image.base + BigInt(start)).toString(16)}`, address: hexAddress(image.base + BigInt(start)), rva: start, convention, args: described, start: first, steps: recorded, executed: outcome.executed,
    stop: { kind: outcome.kind, text: STOPS[outcome.kind], values: stopValues, address: outcome.kind === 'returned' ? null : hexAddress(outcome.address) }, registers: show(values), flags, result: hexAddress(values[0]), memory: written, warnings,
  }
}
