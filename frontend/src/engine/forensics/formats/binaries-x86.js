/**
 * x86-64 instruction decoder for the code view. It reads bytes and prints them in Intel syntax with the same text as
 * capstone; it never runs anything.
 *
 * Covered: the general-purpose integer instructions, SSE and SSE2 on xmm registers, and the system instructions a reader
 * should recognise (syscall, cpuid, rdtsc, int, in, out, hlt). Not covered: x87, MMX registers, SSE3 and later, AVX, the
 * address-size prefix, far transfers, moves with a 64-bit absolute address, and prefixes that have no meaning for the
 * instruction. `decode` returns null for everything it does not cover. The caller shows such a byte as `db`, because the
 * length of an unknown instruction is unknown too.
 */

export const REG64 = ['rax', 'rcx', 'rdx', 'rbx', 'rsp', 'rbp', 'rsi', 'rdi', 'r8', 'r9', 'r10', 'r11', 'r12', 'r13', 'r14', 'r15']
const REG32 = ['eax', 'ecx', 'edx', 'ebx', 'esp', 'ebp', 'esi', 'edi', 'r8d', 'r9d', 'r10d', 'r11d', 'r12d', 'r13d', 'r14d', 'r15d']
const REG16 = ['ax', 'cx', 'dx', 'bx', 'sp', 'bp', 'si', 'di', 'r8w', 'r9w', 'r10w', 'r11w', 'r12w', 'r13w', 'r14w', 'r15w']
const REG8 = ['al', 'cl', 'dl', 'bl', 'spl', 'bpl', 'sil', 'dil', 'r8b', 'r9b', 'r10b', 'r11b', 'r12b', 'r13b', 'r14b', 'r15b']
const HIGH8 = ['ah', 'ch', 'dh', 'bh']
const SEGMENT_PREFIX = { 0x2e: 'cs', 0x3e: 'ds', 0x64: 'fs', 0x65: 'gs' }
const NAMES = { 8: REG64, 4: REG32, 2: REG16, 1: REG8 }
const POINTER = { 1: 'byte ptr ', 2: 'word ptr ', 4: 'dword ptr ', 8: 'qword ptr ', 16: 'xmmword ptr ' }
export const CONDITIONS = ['o', 'no', 'b', 'ae', 'e', 'ne', 'be', 'a', 's', 'ns', 'p', 'np', 'l', 'ge', 'le', 'g']


/*
 * Opcode maps. An entry is "mnemonic operands": E is the ModRM register or memory operand, G the ModRM register field, M memory
 * only, I an immediate, J a relative target, Z the register in the opcode's low bits, V and W the xmm counterparts of G and E,
 * U an xmm register that ModRM has to name. Sizes: b 1, w 2, d 4, q 8, x 16 bytes, v by operand size, y 4 or 8,
 * z an immediate of at most 4 bytes, s an immediate byte that is sign-extended. `64` marks instructions that default to 64-bit operands.
 */
const ONE = {}, TWO = {}, GROUPS = {
  alu: ['add', 'or', 'adc', 'sbb', 'and', 'sub', 'xor', 'cmp'],
  shift: ['rol', 'ror', 'rcl', 'rcr', 'shl', 'shr', 'sal', 'sar'],
  bit: [null, null, null, null, 'bt', 'bts', 'btr', 'btc'],
}
const define = (map, first, ...entries) => entries.forEach((entry, index) => { if (entry) map[first + index] = entry })
GROUPS.alu.forEach((name, i) => define(ONE, i * 8, `${name} Eb Gb`, `${name} Ev Gv`, `${name} Gb Eb`, `${name} Gv Ev`, `${name} al Ib`, `${name} rax Iz`))
for (let i = 0; i < 8; i++) { ONE[0x50 + i] = 'push Z64'; ONE[0x58 + i] = 'pop Z64'; ONE[0xb0 + i] = 'mov Zb Ib'; ONE[0xb8 + i] = 'mov Zv Iv'; if (i) ONE[0x90 + i] = 'xchg Zv rax'; TWO[0xc8 + i] = 'bswap Zy' }
CONDITIONS.forEach((name, i) => { ONE[0x70 + i] = `j${name} Jb`; TWO[0x40 + i] = `cmov${name} Gv Ev`; TWO[0x80 + i] = `j${name} Jz`; TWO[0x90 + i] = `set${name} Eb` })
define(ONE, 0x63, 'movsxd Gv Ed')
define(ONE, 0x68, 'push I64', 'imul Gv Ev Iz', 'push S64', 'imul Gv Ev Is')
define(ONE, 0x80, '@alu Eb Ib', '@alu Ev Iz', null, '@alu Ev Is', 'test Eb Gb', 'test Ev Gv', 'xchg Eb Gb', 'xchg Ev Gv', 'mov Eb Gb', 'mov Ev Gv', 'mov Gb Eb', 'mov Gv Ev', null, 'lea Gv M', null, ['pop E64'])
define(ONE, 0x98, 'cbw|cwde|cdqe', 'cwd|cdq|cqo', null, 'wait', 'pushf|pushfq|pushfq', 'popf|popfq|popfq', 'sahf', 'lahf')
define(ONE, 0xa4, 'movsb %di %si', 'movs? %di %si', 'cmpsb %si %di', 'cmps? %si %di', 'test al Ib', 'test rax Iz', 'stosb %di al', 'stos? %di rax', 'lodsb al %si', 'lods? rax %si', 'scasb al %di', 'scas? rax %di')
define(ONE, 0xc0, '@shift Eb Iu', '@shift Ev Iu', 'ret Iw', 'ret', null, null, ['mov Eb Ib'], ['mov Ev Iz'], 'enter IW Is', 'leave', null, null, 'int3', 'int Iu')
define(ONE, 0xd0, '@shift Eb 1', '@shift Ev 1', '@shift Eb cl', '@shift Ev cl', null, null, null, 'xlatb')
define(ONE, 0xe0, 'loopne Jb', 'loope Jb', 'loop Jb', 'jrcxz Jb', 'in al Iu', 'in eax Iu', 'out Iu al', 'out Iu eax', 'call Jz', 'jmp Jz', null, 'jmp Jb', 'in al dx', 'in eax dx', 'out dx al', 'out dx eax')
define(ONE, 0xf4, 'hlt', 'cmc', ['test Eb Ib', null, 'not Eb', 'neg Eb', 'mul Eb', 'imul Eb', 'div Eb', 'idiv Eb'], ['test Ev Iz', null, 'not Ev', 'neg Ev', 'mul Ev', 'imul Ev', 'div Ev', 'idiv Ev'], 'clc', 'stc', 'cli', 'sti', 'cld', 'std', ['inc Eb', 'dec Eb'], ['inc Ev', 'dec Ev', 'call E64', null, 'jmp E64', null, 'push E64'])
define(TWO, 0x05, 'syscall', null, null, 'invd', 'wbinvd', null, 'ud2')
define(TWO, 0x30, 'wrmsr', 'rdtsc', 'rdmsr', 'rdpmc')
define(TWO, 0xa2, 'cpuid', 'bt Ev Gv', 'shld Ev Gv Iu', 'shld Ev Gv cl')
define(TWO, 0xab, 'bts Ev Gv', 'shrd Ev Gv Iu', 'shrd Ev Gv cl', null, 'imul Gv Ev', 'cmpxchg Eb Gb', 'cmpxchg Ev Gv', null, 'btr Ev Gv', null, null, 'movzx Gv Eb', 'movzx Gv Ew')
define(TWO, 0xba, '@bit Ev Iu', 'btc Ev Gv', 'bsf Gv Ev', 'bsr Gv Ev', 'movsx Gv Eb', 'movsx Gv Ew', 'xadd Eb Gb', 'xadd Ev Gv')
TWO[0x18] = ['prefetchnta Mb', 'prefetcht0 Mb', 'prefetcht1 Mb', 'prefetcht2 Mb']; TWO[0x1f] = ['nop Ev']; TWO[0xc3] = 'movnti My Gy'
TWO[0xae] = [null, null, 'ldmxcsr Md', 'stmxcsr Md']; TWO[0xc7] = [null, 'cmpxchg8b|cmpxchg8b|cmpxchg16b MX']
/** Instructions whose ModRM byte is part of the opcode. */
const FIXED = { 0x01: { 0xd0: 'xgetbv', 0xf9: 'rdtscp' }, 0xae: { 0xe8: 'lfence', 0xf0: 'mfence', 0xf8: 'sfence' } }

/* SSE instructions by mandatory prefix: none, 66, F3, F2. */
const SSE = {
  0x10: ['movups Vx Wx', 'movupd Vx Wx', 'movss Vx Wd', 'movsd Vx Wq'], 0x11: ['movups Wx Vx', 'movupd Wx Vx', 'movss Wd Vx', 'movsd Wq Vx'],
  0x12: ['movlps Vx Mq', 'movlpd Vx Mq'], 0x13: ['movlps Mq Vx', 'movlpd Mq Vx'], 0x14: ['unpcklps Vx Wx', 'unpcklpd Vx Wx'], 0x15: ['unpckhps Vx Wx', 'unpckhpd Vx Wx'],
  0x16: ['movhps Vx Mq', 'movhpd Vx Mq'], 0x17: ['movhps Mq Vx', 'movhpd Mq Vx'], 0x28: ['movaps Vx Wx', 'movapd Vx Wx'], 0x29: ['movaps Wx Vx', 'movapd Wx Vx'],
  0x2a: [null, null, 'cvtsi2ss Vx Ey', 'cvtsi2sd Vx Ey'], 0x2b: ['movntps Mx Vx', 'movntpd Mx Vx'], 0x2c: [null, null, 'cvttss2si Gy Wd', 'cvttsd2si Gy Wq'], 0x2d: [null, null, 'cvtss2si Gy Wd', 'cvtsd2si Gy Wq'],
  0x2e: ['ucomiss Vx Wd', 'ucomisd Vx Wq'], 0x2f: ['comiss Vx Wd', 'comisd Vx Wq'], 0x50: ['movmskps Gd Ux', 'movmskpd Gd Ux'],
  0x5a: ['cvtps2pd Vx Wq', 'cvtpd2ps Vx Wx', 'cvtss2sd Vx Wd', 'cvtsd2ss Vx Wq'], 0x5b: ['cvtdq2ps Vx Wx', 'cvtps2dq Vx Wx', 'cvttps2dq Vx Wx'],
  0x6e: [null, 'mov# Vx Ey'], 0x6f: [null, 'movdqa Vx Wx', 'movdqu Vx Wx'], 0x70: [null, 'pshufd Vx Wx Iu', 'pshufhw Vx Wx Iu', 'pshuflw Vx Wx Iu'],
  0x7e: [null, 'mov# Ey Vx', 'movq Vx Wq'], 0x7f: [null, 'movdqa Wx Vx', 'movdqu Wx Vx'], 0xb8: [null, null, 'popcnt Gv Ev'],
  0xc2: ['cmpps Vx Wx Iu', 'cmppd Vx Wx Iu', 'cmpss Vx Wd Iu', 'cmpsd Vx Wq Iu'], 0xc6: ['shufps Vx Wx Iu', 'shufpd Vx Wx Iu'], 0xd6: [null, 'movq Wq Vx'], 0xd7: [null, 'pmovmskb Gd Ux'], 0xe6: [null, 'cvttpd2dq Vx Wx', 'cvtdq2pd Vx Wq', 'cvtpd2dq Vx Wx'], 0xe7: [null, 'movntdq Mx Vx'],
}
for (const [opcode, name] of [[0x51, 'sqrt'], [0x58, 'add'], [0x59, 'mul'], [0x5c, 'sub'], [0x5d, 'min'], [0x5e, 'div'], [0x5f, 'max']]) SSE[opcode] = [`${name}ps Vx Wx`, `${name}pd Vx Wx`, `${name}ss Vx Wd`, `${name}sd Vx Wq`]
for (const [opcode, name] of [[0x54, 'and'], [0x55, 'andn'], [0x56, 'or'], [0x57, 'xor']]) SSE[opcode] = [`${name}ps Vx Wx`, `${name}pd Vx Wx`]
const PACKED = (first, names) => names.split(' ').forEach((name, i) => { if (name !== '-') SSE[first + i] = [null, `${name} Vx Wx`] })
PACKED(0x60, 'punpcklbw punpcklwd punpckldq packsswb pcmpgtb pcmpgtw pcmpgtd packuswb punpckhbw punpckhwd punpckhdq packssdw punpcklqdq punpckhqdq')
PACKED(0x74, 'pcmpeqb pcmpeqw pcmpeqd')
PACKED(0xd1, 'psrlw psrld psrlq paddq pmullw - - psubusb psubusw pminub pand paddusb paddusw pmaxub pandn pavgb psraw psrad pavgw pmulhuw pmulhw - - psubsb psubsw pminsw por paddsb paddsw pmaxsw pxor - psllw pslld psllq pmuludq pmaddwd psadbw - psubb psubw psubd psubq paddb paddw paddd')
/** Tools write the comparison of cmpps and its relatives into the name: cmpltsd instead of cmpsd with the constant 1. */
const COMPARISONS = ['eq', 'lt', 'le', 'unord', 'neq', 'nlt', 'nle', 'ord']
const VECTOR_SHIFTS = { 0x71: [null, null, 'psrlw', null, 'psraw', null, 'psllw'], 0x72: [null, null, 'psrld', null, 'psrad', null, 'pslld'], 0x73: [null, null, 'psrlq', 'psrldq', null, null, 'psllq', 'pslldq'] }

const LOCKABLE = new Set(['add', 'or', 'adc', 'sbb', 'and', 'sub', 'xor', 'inc', 'dec', 'not', 'neg', 'bts', 'btr', 'btc', 'xchg', 'xadd', 'cmpxchg', 'cmpxchg8b', 'cmpxchg16b'])
const REPEAT = /^(?:movs|stos|lods)[bwdq]$/, REPEAT_WHILE = /^(?:cmps|scas)[bwdq]$/
const split = new Map()
const parts = entry => { let value = split.get(entry); if (!value) split.set(entry, value = entry.split(' ')); return value }

/* -- text, following capstone's rules for numbers -- */
export const number = value => value > 9n ? `0x${value.toString(16)}` : String(value)
const signed = value => value < 0n ? `-${number(-value)}` : number(value)
const mask = size => (1n << BigInt(size * 8)) - 1n

function memoryText(op, bare) {
  const index = op.index === null ? op.none ? 'riz' : null : REG64[op.index]
  const terms = [op.rip ? 'rip' : op.base === null ? null : REG64[op.base], index && `${index}${op.scale > 1 ? `*${op.scale}` : ''}`].filter(Boolean)
  const place = terms.length ? `${terms.join(' + ')}${op.disp === 0n ? '' : op.disp < 0n ? ` - ${number(-op.disp)}` : ` + ${number(op.disp)}`}` : op.disp < 0n ? `0x${BigInt.asUintN(64, op.disp).toString(16)}` : op.disp === 0n ? '0' : `0x${op.disp.toString(16)}`
  return `${bare ? '' : POINTER[op.size]}${op.segment ? `${op.segment}:` : ''}[${place}]`
}
/** A constant as wide as the operation prints unsigned, and so do moves and bit operations. A shorter one is sign-extended by the processor and prints as a negative number. */
function immediateText(name, op, size) {
  if (op.unsigned) return number(op.value)
  return op.size === size && name !== 'enter' || /^(?:mov|movabs|and|or|xor)$/.test(name) ? number(op.value & mask(size)) : signed(op.value)
}

/**
 * Decodes the instruction at `at`. `address` (BigInt) is where it would be loaded, for branch targets. Returns
 * `{ size, mnemonic, name, operands, ops, prefix, target }` or null. `name` is the mnemonic without a prefix such as `rep`,
 * and `ops` holds the operands as data: `reg`, `mem`, `imm` or `target`.
 */
export function decode(b, at, address = 0n) {
  const start = at, limit = Math.min(b.length, at + 15)
  let narrow = false, repeat = 0, lock = false, segment = null, rex = 0
  // Compilers write at most one prefix of each kind, except for 66, which they repeat to make long nops. Other prefix
  // sequences are left to `db`.
  for (;; at++) {
    if (at >= limit) return null
    const byte = b[at]
    if (byte === 0x66) narrow = true
    else if ((byte === 0xf2 || byte === 0xf3) && !repeat) repeat = byte
    else if (byte === 0xf0 && !lock) lock = true
    else if (byte in SEGMENT_PREFIX && !segment) segment = SEGMENT_PREFIX[byte]
    else break
  }
  if ((b[at] & 0xf0) === 0x40) rex = b[at++]
  if (at >= limit) return null
  let opcode = b[at++], entry, vector = false, prefixUsed = false
  const wide = Boolean(rex & 8)
  if (opcode === 0x0f) {
    if (at >= limit) return null
    opcode = b[at++]
    if (repeat === 0xf3 && opcode === 0x1e && b[at] === 0xfa && !narrow && !rex && !segment && !lock) return { size: at + 1 - start, mnemonic: 'endbr64', name: 'endbr64', operands: '', ops: [], prefix: '', target: null }
    if (FIXED[opcode]?.[b[at]] && !narrow && !repeat && !segment && !lock && !rex) { const name = FIXED[opcode][b[at]]; return { size: at + 1 - start, mnemonic: name, name, operands: '', ops: [], prefix: '', target: null } }
    const row = SSE[opcode], form = repeat === 0xf3 ? 2 : repeat === 0xf2 ? 3 : narrow ? 1 : 0
    if (row && (row[form] || !TWO[opcode])) {
      // popcnt is the one general-register instruction here, so 66 still selects its size.
      if (!row[form] || (narrow && repeat && opcode !== 0xb8)) return null
      entry = row[form]; vector = opcode !== 0xb8; prefixUsed = true
    } else if (repeat === 0xf3 && (opcode === 0xbc || opcode === 0xbd)) { entry = opcode === 0xbc ? 'tzcnt Gv Ev' : 'lzcnt Gv Ev'; prefixUsed = true } else if (VECTOR_SHIFTS[opcode] && narrow && !repeat) {
      const name = at < limit && b[at] >= 0xc0 ? VECTOR_SHIFTS[opcode][(b[at] >> 3) & 7] : null
      if (!name) return null
      entry = `${name} Ux Iu`; vector = true
    } else entry = TWO[opcode]
  } else entry = ONE[opcode]
  if (!entry) {
    if (opcode !== 0x90 || rex & 1) { if (opcode !== 0x90) return null; entry = 'xchg Zv rax' } else if (repeat === 0xf3 && !narrow) { if (rex) return null; entry = 'pause'; prefixUsed = true } else entry = 'nop'
  }

  // Operand size: 66 selects 2 bytes and REX.W 8 bytes; SSE uses 66 as part of the opcode instead. Both together, or 66 on
  // a branch, a return or a stack frame instruction, is something no compiler writes and tools do not agree about.
  if (narrow && !vector && (wide || opcode >= 0xc2 && opcode <= 0xc3 && entry.startsWith('ret') || opcode === 0xc8 && entry.startsWith('enter') || entry === 'leave' || opcode === 0xff && ((b[at] >> 3) & 7) >= 2 && ((b[at] >> 3) & 7) < 6)) return null
  const size = wide ? 8 : narrow && !vector ? 2 : 4
  let modrm = -1, memory = null
  const readModrm = () => {
    if (modrm >= 0) return true
    if (at >= limit) return false
    modrm = b[at++]
    const mode = modrm >> 6, rm = modrm & 7
    if (mode === 3) return true
    let base = rm | (rex & 1) << 3, index = null, scale = 1, rip = false, disp = 0n
    if (rm === 4) {
      if (at >= limit) return false
      const sib = b[at++]
      index = ((sib >> 3) & 7) | (rex & 2) << 2; scale = 1 << (sib >> 6); base = (sib & 7) | (rex & 1) << 3
      if (index === 4) index = null
      if ((sib & 7) === 5 && mode === 0) base = null
    } else if (rm === 5 && mode === 0) { base = null; rip = true }
    const width = mode === 1 ? 1 : mode === 2 || base === null ? 4 : 0
    if (at + width > limit) return false
    if (width === 1) disp = BigInt((b[at] << 24) >> 24)
    else if (width === 4) disp = BigInt(b[at] | b[at + 1] << 8 | b[at + 2] << 16 | b[at + 3] << 24)
    at += width
    // "No index" is only needed for rsp and r12. Elsewhere it is padding, which tools show as the zero register riz.
    memory = { kind: 'mem', base, index, scale, disp, rip, segment, none: rm === 4 && index === null && (scale > 1 || (base !== null && (base & 7) !== 4)) }
    return true
  }
  if (Array.isArray(entry)) {
    if (!readModrm()) return null
    entry = entry[(modrm >> 3) & 7]
    if (!entry) return null
  }
  let [name, ...codes] = parts(entry)
  if (name[0] === '@') {
    if (!readModrm()) return null
    name = GROUPS[name.slice(1)][(modrm >> 3) & 7]
    if (!name) return null
  }
  if (name.includes('|')) name = name.split('|')[size === 2 ? 0 : size === 4 ? 1 : 2]
  if (name.endsWith('?')) name = `${name.slice(0, -1)}${{ 2: 'w', 4: 'd', 8: 'q' }[size]}`
  if (name === 'mov#') name = wide ? 'movq' : 'movd'

  const register = (index, bytes) => bytes === 1 && !rex && index >= 4 && index < 8 ? { kind: 'reg', name: HIGH8[index - 4], number: index - 4, size: 1, high: true } : { kind: 'reg', name: NAMES[bytes][index], number: index, size: bytes }
  const xmm = index => ({ kind: 'reg', name: `xmm${index}`, number: index, size: 16, vector: true })
  const width = code => ({ b: 1, w: 2, d: 4, q: 8, x: 16, v: size, y: wide ? 8 : 4, X: wide ? 16 : 8, 6: narrow ? 2 : 8 })[code]
  const immediate = (bytes, extend, unsigned = false) => {
    if (at + bytes > limit) return null
    let value = 0n
    for (let i = 0; i < bytes; i++) value |= BigInt(b[at + i]) << BigInt(8 * i)
    at += bytes
    return { kind: 'imm', value: extend ? BigInt.asIntN(8 * bytes, value) : value, size: bytes, unsigned }
  }
  const ops = []
  let target = null
  for (const code of codes) {
    let op = null
    const kind = code[0]
    if (code === 'al') op = register(0, 1)
    else if (code === 'cl') op = register(1, 1)
    else if (code === 'dx') op = register(2, 2)
    else if (code === 'eax') op = register(0, narrow ? 2 : 4)
    else if (code === 'rax') op = register(0, size)
    else if (code === '1') op = { kind: 'imm', value: 1n, size: 1, unsigned: true }
    else if (kind === '%') op = { kind: 'mem', base: code === '%di' ? 7 : 6, index: null, scale: 1, disp: 0n, rip: false, segment: code === '%si' ? segment : null, size: name.endsWith('b') ? 1 : size }
    else if (kind === 'Z') op = register((opcode & 7) | (rex & 1) << 3, width(code[1]))
    else if (kind === 'I') op = code === 'Iv' ? immediate(size, true) : code === 'Iz' ? immediate(Math.min(size, 4), true) : code === 'I64' ? immediate(narrow ? 2 : 4, true) : code === 'Iw' ? immediate(2, false, true) : code === 'IW' ? immediate(2, true) : code === 'Iu' ? immediate(1, false, true) : immediate(1, true)
    else if (kind === 'S') op = immediate(1, true)
    else if (kind === 'J') {
      // With a 66 prefix the length of a branch differs between processors, so it is not decoded.
      if (narrow) return null
      const distance = immediate(code === 'Jb' ? 1 : 4, true)
      if (distance) { target = BigInt.asUintN(64, address + BigInt(at - start) + distance.value); op = { kind: 'target', value: target } }
    } else {
      if (!readModrm()) return null
      const field = ((modrm >> 3) & 7) | (rex & 4) << 1, rm = (modrm & 7) | (rex & 1) << 3
      if (kind === 'G') op = register(field, width(code[1]))
      else if (kind === 'V') op = xmm(field)
      else if (memory) { if (kind === 'U') return null; op = memory; op.size = code === 'M' ? size : width(code[1]) } else if (kind === 'M') return null
      else op = kind === 'E' ? register(rm, width(code[1])) : xmm(rm)
    }
    if (!op) return null
    ops.push(op)
  }
  if (vector && opcode === 0xc2 && ops[2].value < 8n) name = `cmp${COMPARISONS[Number(ops.pop().value)]}${name.slice(3)}`
  if (name === 'push' && ops[0].kind === 'imm') ops[0].width = narrow ? 2 : 8
  if (memory?.rip) memory.address = BigInt.asUintN(64, address + BigInt(at - start) + memory.disp)
  const done = (mnemonic, prefix = '') => ({ size: at - start, mnemonic: prefix ? `${prefix} ${mnemonic}` : mnemonic, name: mnemonic, operands: text(mnemonic, ops, name === 'push' && !narrow ? 8 : size), ops, prefix, target })
  const string = REPEAT.test(name) && !vector ? 'rep' : REPEAT_WHILE.test(name) && !vector ? (repeat === 0xf2 ? 'repne' : 'repe') : null
  // cs and ds have no effect in 64-bit code. They appear in long nops, and ds marks a jump that control-flow protection should not check.
  if (segment === 'ds' && opcode === 0xff && name === 'jmp' && !lock && !repeat) return done('jmp', 'notrack')
  if ((segment === 'cs' && name !== 'nop') || segment === 'ds') return null
  if (segment && !ops.some(op => op.kind === 'mem' && op.segment)) return null
  if (lock) return !repeat && LOCKABLE.has(name) && ops[0].kind === 'mem' ? done(name, 'lock') : null
  if (repeat && !prefixUsed) {
    if (string && !(string === 'rep' && repeat === 0xf2)) return done(name, string)
    if (name === 'ret' && repeat === 0xf3 && !narrow && !rex) return done(name, 'repz')
    // F2 before a branch is the "bnd" prefix of the retired MPX extension. Many Linux programs still have it in their call stubs.
    return repeat === 0xf2 && !narrow && !rex && (name === 'ret' || name === 'call' || name[0] === 'j' && name !== 'jrcxz') ? done(name, 'bnd') : null
  }
  if (name === 'mov' && opcode >= 0xb8 && size === 8 && opcode < 0xc0) name = 'movabs'
  if ((name === 'bswap' || name === 'movnti') && size === 2) return null
  return done(name)
}

function text(name, ops, size) {
  return ops.map(op => op.kind === 'reg' ? op.name : op.kind === 'mem' ? memoryText(op, name === 'lea') : op.kind === 'target' ? `0x${op.value.toString(16)}` : immediateText(name, op, ops[0].kind === 'imm' ? size : ops[0].size)).join(', ')
}
