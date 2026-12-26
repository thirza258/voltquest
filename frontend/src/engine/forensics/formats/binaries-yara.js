/**
 * YARA rules: a documented subset with the same results as YARA 4.5 for the supported syntax.
 *
 * Supported: tags, metadata, global and private rules, references to earlier rules; text strings with ascii, wide, nocase,
 * fullword and xor; hex strings with ??, ?A, A?, ~, jumps and alternatives; regular expressions (see `regex` below);
 * conditions with and/or/not/defined, comparison and integer arithmetic, `at`, `in`, counts, offsets and lengths,
 * `any/all/none/n/n% of`, `for .. of` and `for .. in`, filesize and the uintXX functions.
 * Not supported, with an error that names the line: modules and import, include, external variables, base64, private
 * strings, decimal numbers, text operators and `entrypoint`.
 *
 * Expressions never reach JavaScript's RegExp, whose backtracking can take exponential time. They become a state machine
 * that reads each byte once per start position, and a work budget ends a scan that would still be too slow.
 *
 * Known differences, measured with random rules against yara-python 4.5.4: offsets are the same except for about one rule in
 * a thousand, all of them expressions with `fullword` and quantifiers, where one offset has several possible lengths. YARA tests
 * the lengths that its search happens to find first, here the longest one counts (greedy) or the shortest one (lazy). For
 * the same reason the reported length of an alternative such as (a|ab) can differ. An expression matches at most 1,024 bytes.
 */
import { FormatError, encode, hex, printable } from '../bytes.js'

export const YARA_LIMITS = Object.freeze({ source: 64 * 1024, rules: 200, strings: 500, states: 20000, regexLength: 1024, chain: 200, shown: 100, work: 150000000, loops: 2000000 })

const KEYWORDS = new Set('all and any ascii at base64 base64wide condition contains defined endswith entrypoint false filesize for fullword global icontains iendswith iequals import in include int16 int16be int32 int32be int8 int8be istartswith matches meta nocase none not of or private rule startswith strings them true uint16 uint16be uint32 uint32be uint8 uint8be wide xor'.split(' '))
const READS = /^(u?)int(8|16|32)(be)?$/
const fail = (line, message) => { throw new FormatError(`Line ${line}: ${message}`) }

/* -- tokens -- */
const PUNCTUATION = ['<<', '>>', '==', '!=', '<=', '>=', '..', '{', '}', '(', ')', '[', ']', ':', '=', ',', '+', '-', '*', '\\', '%', '&', '|', '^', '~', '<', '>', '.']
/** Splits the text on demand, because `{` and `/` mean something else after the `=` of a string definition. */
class Lexer {
  constructor(source) { this.source = source; this.at = 0; this.line = 1; this.ahead = null }
  skip() {
    const { source } = this
    for (;;) {
      const char = source[this.at]
      if (char === '\n') { this.line++; this.at++ } else if (char === ' ' || char === '\t' || char === '\r') this.at++
      else if (source.startsWith('//', this.at)) { const end = source.indexOf('\n', this.at); this.at = end < 0 ? source.length : end } else if (source.startsWith('/*', this.at)) {
        const end = source.indexOf('*/', this.at + 2)
        if (end < 0) fail(this.line, 'a comment that begins with /* has no end')
        for (let i = this.at; i < end; i++) if (source[i] === '\n') this.line++
        this.at = end + 2
      } else return
    }
  }
  peek() { return this.ahead ??= this.read() }
  next() { const token = this.peek(); this.ahead = null; return token }
  match(pattern) { pattern.lastIndex = this.at; const found = pattern.exec(this.source); if (found) this.at = pattern.lastIndex; return found }
  read() {
    this.skip()
    const { line } = this, start = this.at, token = (type, value) => ({ type, value, line })
    if (start >= this.source.length) return token('end', 'the end of the text')
    let found
    if ((found = this.match(/[A-Za-z_][A-Za-z0-9_]*/y))) return token(KEYWORDS.has(found[0]) ? 'keyword' : 'name', found[0])
    if ((found = this.match(/([$#@!])([A-Za-z0-9_]*)(\*?)/y))) {
      // "!=" is an operator, not a length.
      if (found[1] === '!' && !found[2] && this.source[start + 1] === '=') this.at = start
      else { if (found[3] && found[1] !== '$') this.at--; return token(found[1], found[1] === '$' ? `$${found[2]}${found[3]}` : `$${found[2]}`) }
    }
    if ((found = this.match(/0x[0-9a-fA-F]+|0o[0-7]+|\d+(?:\.\d+)?(?:KB|MB)?/y))) {
      if (/\.\d/.test(found[0])) fail(line, `decimal numbers such as ${found[0]} are not supported`)
      if (/^[A-Za-z0-9_]/.test(this.source[this.at] ?? '')) fail(line, `${found[0]}${this.source[this.at]} is not a number`)
      const unit = found[0].endsWith('KB') ? 1024n : found[0].endsWith('MB') ? 1048576n : 1n, value = BigInt(unit === 1n ? found[0] : found[0].slice(0, -2)) * unit
      if (value > 0x7fffffffffffffffn) fail(line, `the number ${found[0]} is too large`)
      return token('number', value)
    }
    if (this.source[start] === '"') return token('text', this.quoted())
    for (const item of PUNCTUATION) if (this.source.startsWith(item, start)) { this.at += item.length; return token(item, item) }
    return fail(line, `unexpected character ${this.source[start]}`)
  }
  quoted() {
    let out = ''
    for (this.at++; ; this.at++) {
      const char = this.source[this.at]
      if (char === undefined || char === '\n') fail(this.line, 'a text in quotation marks has no end')
      if (char === '"') { this.at++; return out }
      if (char !== '\\') { out += char; continue }
      const next = this.source[++this.at], simple = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\' }[next]
      if (simple) out += simple
      else if (next === 'x' && /^[0-9a-fA-F]{2}$/.test(this.source.slice(this.at + 1, this.at + 3))) { out += `\ue000${this.source.slice(this.at + 1, this.at + 3)}`; this.at += 2 } else fail(this.line, `unknown escape sequence \\${next ?? ''}. Use \\n, \\t, \\r, \\", \\\\ or \\x and two hexadecimal digits`)
    }
  }
  /** The value of a string definition: quoted text, `{ hex }` or `/expression/`. */
  definition() {
    this.skip()
    const { line } = this, char = this.source[this.at]
    if (char === '"') return { kind: 'text', value: this.quoted(), line }
    if (char === '{') {
      const end = this.source.slice(this.at).replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, part => ' '.repeat(part.length)).indexOf('}')
      if (end < 0) fail(line, 'a hex string has no closing }')
      const value = this.source.slice(this.at + 1, this.at + end)
      for (const c of value) if (c === '\n') this.line++
      this.at += end + 1
      return { kind: 'hex', value: value.replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, ' '), line }
    }
    if (char === '/') {
      let i = this.at + 1, inside = false
      for (; ; i++) {
        const c = this.source[i]
        if (c === undefined || c === '\n') fail(line, 'a regular expression has no closing /')
        if (c === '\\') i++
        else if (c === '[') inside = true
        else if (c === ']') inside = false
        else if (c === '/' && !inside) break
        else if (c === '/' && inside) break
      }
      const value = this.source.slice(this.at + 1, i)
      this.at = i + 1
      return { kind: 'regex', value, flags: this.match(/[a-z]*/y)[0], line }
    }
    return fail(line, 'a string is written as "text", { hex bytes } or /regular expression/')
  }
}
/** Bytes of a quoted text. Escapes such as \xff are single bytes; everything else is UTF-8. */
const bytesOf = value => value.split(/(\ue000[0-9a-fA-F]{2})/).flatMap(part => part[0] === '\ue000' ? [parseInt(part.slice(1), 16)] : [...encode(part)])
const plain = value => value.replace(/\ue000([0-9a-fA-F]{2})/g, (_, digits) => String.fromCharCode(parseInt(digits, 16)))

/* -- patterns as trees: byte sets, sequences, alternatives, repeats and position tests -- */
const setOf = test => { const set = new Uint8Array(256); for (let i = 0; i < 256; i++) set[i] = test(i) ? 1 : 0; return set }
const isDigit = c => c >= 48 && c <= 57, isAlnum = c => isDigit(c) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122), isWord = c => isAlnum(c) || c === 95, isSpace = c => c === 32 || (c >= 9 && c <= 13)
const CLASSES = { d: isDigit, w: isWord, s: isSpace }
const other = c => c >= 65 && c <= 90 ? c + 32 : c >= 97 && c <= 122 ? c - 32 : c

/**
 * Regular expressions: literals, ., classes, \d \w \s \D \W \S, \b \B, ^ $, groups, |, and the quantifiers ? * + {n,m} with
 * their lazy forms. As in YARA there are no back references, look-around or named groups, and one expression uses either
 * greedy or lazy quantifiers. `nocase` and the flag i ignore case for ASCII letters; the flag s lets . match a line feed.
 */
function regex({ value, flags, line }, nocase) {
  if (/[^is]/.test(flags)) fail(line, `unknown regular expression flag ${flags.replace(/[is]/g, '')[0]}. Supported flags are i and s`)
  const fold = nocase || flags.includes('i'), bytes = [...encode(value)]
  let at = 0, greedy = false, lazy = false, depth = 0
  const bad = message => fail(line, `invalid regular expression: ${message}`), char = c => c.charCodeAt(0)
  const single = c => ({ type: 'set', set: setOf(i => i === c || (fold && i === other(c))) })
  const escape = () => {
    const c = bytes[at++]
    if (c === undefined) bad('\\ at the end')
    if (c === char('x')) { const digits = String.fromCharCode(...bytes.slice(at, at + 2)); if (!/^[0-9a-fA-F]{2}$/.test(digits)) bad('\\x needs two hexadecimal digits'); at += 2; return parseInt(digits, 16) }
    if (isDigit(c)) bad('back references are not supported')
    return { [char('n')]: 10, [char('t')]: 9, [char('r')]: 13, [char('f')]: 12, [char('a')]: 7 }[c] ?? c
  }
  const shorthand = c => { const name = String.fromCharCode(c), test = CLASSES[name.toLowerCase()]; return test ? name === name.toLowerCase() ? test : i => !test(i) : null }
  const bracket = () => {
    const negate = bytes[at] === char('^')
    if (negate) at++
    const set = new Uint8Array(256), include = c => { set[c] = 1; if (fold) set[other(c)] = 1 }
    for (let first = true; ; first = false) {
      let c = bytes[at++]
      if (c === undefined) bad('a character class has no closing ]')
      if (c === char(']') && !first) break
      if (c === char('\\')) { const test = shorthand(bytes[at] ?? 0); if (test) { at++; for (let i = 0; i < 256; i++) if (test(i)) set[i] = 1; continue } c = escape() }
      if (bytes[at] === char('-') && bytes[at + 1] !== undefined && bytes[at + 1] !== char(']')) {
        at++
        let to = bytes[at++]
        if (to === char('\\')) to = escape()
        if (to < c) bad('a range in a character class runs backwards')
        for (let i = c; i <= to; i++) include(i)
      } else include(c)
    }
    return { type: 'set', set: negate ? set.map(item => 1 - item) : set }
  }
  const alternatives = () => {
    if (++depth > 50) bad('groups are nested too deeply')
    const items = []
    for (;;) {
      const parts = []
      while (at < bytes.length && bytes[at] !== char('|') && bytes[at] !== char(')')) parts.push(quantified())
      if (!parts.length) bad('empty expression or empty alternative')
      items.push(parts.length === 1 ? parts[0] : { type: 'cat', items: parts })
      if (bytes[at] !== char('|')) break
      at++
    }
    depth--
    return items.length === 1 ? items[0] : { type: 'alt', items }
  }
  const atom = () => {
    const c = bytes[at++]
    if (c === char('(')) { if (bytes[at] === char('?')) bad('groups that begin with (? are not supported'); const inner = alternatives(); if (bytes[at++] !== char(')')) bad('a group has no closing )'); return inner }
    if (c === char('[')) return bracket()
    if (c === char('.')) return { type: 'set', set: setOf(i => flags.includes('s') || i !== 10) }
    if (c === char('^') || c === char('$')) return { type: 'test', test: c === char('^') ? 'start' : 'end' }
    if (c === char('*') || c === char('+') || c === char('?')) bad(`nothing to repeat before ${String.fromCharCode(c)}`)
    if (c !== char('\\')) return single(c)
    const next = bytes[at] ?? 0, test = shorthand(next)
    if (test) { at++; return { type: 'set', set: setOf(test) } }
    if (next === char('b') || next === char('B')) { at++; return { type: 'test', test: next === char('b') ? 'word' : 'inside' } }
    return single(escape())
  }
  const quantified = () => {
    const item = atom(), c = bytes[at]
    let min, max
    if (c === char('*')) { min = 0; max = Infinity; at++ } else if (c === char('+')) { min = 1; max = Infinity; at++ } else if (c === char('?')) { min = 0; max = 1; at++ } else {
      const found = c === char('{') && /^\{(\d*)(,?)(\d*)\}/.exec(String.fromCharCode(...bytes.slice(at, at + 16)))
      if (!found || found[0] === '{}') return item
      at += found[0].length; min = Number(found[1] || 0); max = found[2] ? found[3] ? Number(found[3]) : Infinity : min
      if (max < min) bad('a repeat count runs backwards')
      if (min > 32767 || (max !== Infinity && max > 32767)) bad('a repeat count is larger than 32767')
    }
    if (item.type === 'test') bad('a position such as ^ or \\b cannot be repeated')
    if (bytes[at] === char('?')) { at++; lazy = true } else greedy = true
    if (greedy && lazy) bad('greedy and lazy quantifiers cannot be mixed')
    if ([char('*'), char('+'), char('?')].includes(bytes[at]) || /^\{\d*,?\d*\}/.test(String.fromCharCode(...bytes.slice(at, at + 16)))) bad('a quantifier follows another quantifier')
    return { type: 'repeat', item, min, max }
  }
  const tree = alternatives()
  if (at < bytes.length) bad('unexpected )')
  if (nullable(tree)) bad('it can match an empty text, so it would match everywhere')
  return { tree, mode: greedy ? 'longest' : lazy ? 'shortest' : 'any' }
}
const nullable = node => node.type === 'set' ? false : node.type === 'test' ? true : node.type === 'cat' ? node.items.every(nullable) : node.type === 'alt' ? node.items.some(nullable) : node.min === 0 || nullable(node.item)

/** Hex strings become the same trees. A jump longer than 200 bytes splits the string into parts that are searched separately. */
function hexString({ value, line }) {
  const bad = message => fail(line, `invalid hex string: ${message}`), tokens = value.match(/~?[0-9a-fA-F?]+|\[[^\]]*\]|[()|]|\S/g) ?? [], any = { type: 'set', set: setOf(() => true) }
  let at = 0
  const byte = pair => {
    const [high, low] = [pair[0], pair[1]].map(c => c === '?' ? null : parseInt(c, 16))
    return setOf(i => (high === null || i >> 4 === high) && (low === null || (i & 15) === low))
  }
  const sequence = nested => {
    const parts = [[]], gaps = []
    for (; at < tokens.length && tokens[at] !== '|' && tokens[at] !== ')'; at++) {
      const token = tokens[at], items = parts.at(-1)
      if (token === '(') {
        const choices = []
        do { at++; choices.push(sequence(true).parts[0]) } while (tokens[at] === '|')
        if (tokens[at] !== ')') bad('an alternative has no closing )')
        items.push({ type: 'alt', items: choices.map(item => ({ type: 'cat', items: item })) })
      } else if (token[0] === '[') {
        const found = /^\[\s*(?:(\d+)|(\d*)\s*-\s*(\d*))\s*\]$/.exec(token)
        if (!found) bad(`${token} is not a jump. Write [4], [4-6], [4-] or [-]`)
        const min = Number(found[1] ?? (found[2] || 0)), max = found[1] !== undefined ? min : found[3] ? Number(found[3]) : Infinity
        if (!items.length && !gaps.length || !tokens[at + 1] || tokens[at + 1] === ')' || tokens[at + 1] === '|') bad('a jump needs bytes before and after it')
        if (max < min || max === 0) bad(`${token} is not a valid jump length`)
        if (max === Infinity && nested) bad('a jump without an upper limit is not allowed inside an alternative')
        if (max > YARA_LIMITS.chain) { if (nested) bad(`a jump inside an alternative can be at most ${YARA_LIMITS.chain} bytes long`); parts.push([]); gaps.push([min, max]) } else items.push({ type: 'repeat', item: any, min, max })
      } else {
        const digits = token.replace('~', '')
        if (!/^~?[0-9a-fA-F?]+$/.test(token)) bad(`unexpected ${token}`)
        if (digits.length % 2) bad('uneven number of digits')
        if (token[0] === '~' && digits.startsWith('??')) bad('~?? can never match')
        for (let i = 0; i < digits.length; i += 2) { const set = byte(digits.slice(i, i + 2)); items.push({ type: 'set', set: token[0] === '~' && i === 0 ? set.map(item => 1 - item) : set }) }
      }
    }
    if (parts.some(items => !items.length)) bad('no bytes')
    return { parts, gaps }
  }
  const { parts, gaps } = sequence(false)
  if (at < tokens.length) bad(`unexpected ${tokens[at]}`)
  return { parts: parts.map(items => ({ type: 'cat', items })), gaps }
}

/* -- state machine -- */
const SET = 0, SPLIT = 1, TEST = 2, ACCEPT = 3
/** Translates a tree into states, from the end to the beginning, so every state knows the next one. */
function compile(tree, line) {
  const kind = [ACCEPT], one = [0], two = [0], sets = []
  const state = (type, a, b = 0) => { if (kind.length >= YARA_LIMITS.states) fail(line, 'this pattern is too large. Use smaller repeat counts'); kind.push(type); one.push(a); two.push(b); return kind.length - 1 }
  const build = (node, next) => {
    if (node.type === 'set') { let index = sets.indexOf(node.set); if (index < 0) index = sets.push(node.set) - 1; return state(SET, next, index) }
    if (node.type === 'test') return state(TEST, next, ['start', 'end', 'word', 'inside'].indexOf(node.test))
    if (node.type === 'cat') return node.items.reduceRight((after, item) => build(item, after), next)
    if (node.type === 'alt') return node.items.map(item => build(item, next)).reduceRight((rest, item) => state(SPLIT, item, rest))
    let entry = next
    if (node.max === Infinity) { entry = state(SPLIT, 0, next); one[entry] = build(node.item, entry) } else for (let i = node.min; i < node.max; i++) entry = state(SPLIT, build(node.item, entry), next)
    for (let i = 0; i < node.min; i++) entry = build(node.item, entry)
    return entry
  }
  const start = build(tree, 0), first = new Uint8Array(256), seen = new Set(), queue = [start]
  while (queue.length) { const s = queue.pop(); if (seen.has(s)) continue; seen.add(s); if (kind[s] === SET) sets[two[s]].forEach((value, i) => { if (value) first[i] = 1 }); else if (kind[s] === SPLIT) queue.push(one[s], two[s]); else if (kind[s] === TEST) queue.push(one[s]) }
  return { kind: Uint8Array.from(kind), one: Int32Array.from(one), two: Int32Array.from(two), sets, start, first, mark: new Int32Array(kind.length).fill(-1), lists: [new Int32Array(kind.length), new Int32Array(kind.length)], stack: new Int32Array(kind.length * 2 + 2), turn: 0 }
}

/** All lengths of matches that begin at `from`, shortest first. `stop` ends the search after the first one. */
function lengthsAt(machine, data, from, { step = 1, limit = Infinity, stop = false }, budget) {
  const { kind, one, two, sets, mark, stack } = machine, found = []
  let [current, next] = machine.lists, count = 0
  // Outside the data there is no word character.
  const word = at => at >= 0 && at < data.length && isWord(data[at]) && (step === 1 || data[at + 1] === 0)
  const add = (state, at, list, size) => {
    let top = 0
    stack[top++] = state
    while (top) {
      const s = stack[--top]
      if (mark[s] === machine.turn) continue
      mark[s] = machine.turn; budget.work--
      if (kind[s] === SET) list[size++] = s
      else if (kind[s] === SPLIT) { stack[top++] = two[s]; stack[top++] = one[s] } else if (kind[s] === ACCEPT) found.push(at - from)
      else {
        const test = two[s]
        if (test === 0 ? at === 0 : test === 1 ? at >= data.length : (word(at - step) !== word(at)) === (test === 2)) stack[top++] = one[s]
      }
    }
    return size
  }
  machine.turn++
  count = add(machine.start, from, current, 0)
  for (let at = from; count && !(stop && found.length); at += step) {
    if (at + step > data.length || at + step - from > limit || (step === 2 && data[at + 1] !== 0)) break
    if (budget.work < 0) throw new FormatError(`Line ${budget.line}: the pattern ${budget.name} needs too much work on this file. Begin it with fixed bytes and avoid .* at the start`)
    const byte = data[at]
    let size = 0
    machine.turn++
    for (let i = 0; i < count; i++) { const s = current[i]; budget.work--; if (sets[two[s]][byte]) size = add(one[s], at + step, next, size) }
    [current, next] = [next, current]; count = size
  }
  return found
}

/* -- searching one string -- */
const boundary = (data, at, length, wide) => wide
  ? !(at >= 2 && data[at - 1] === 0 && isAlnum(data[at - 2])) && !(at + length + 1 < data.length && data[at + length + 1] === 0 && isAlnum(data[at + length]))
  : !(at >= 1 && isAlnum(data[at - 1])) && !(at + length < data.length && isAlnum(data[at + length]))

function findText(string, data) {
  const { modifiers } = string, forms = [], out = new Map()
  if (modifiers.ascii || !modifiers.wide) forms.push([string.bytes, false])
  if (modifiers.wide) forms.push([Uint8Array.from([...string.bytes].flatMap(byte => [byte, 0])), true])
  for (const [needle, wide] of forms) {
    const { xor, nocase } = modifiers, folded = nocase ? needle.map(byte => byte >= 65 && byte <= 90 ? byte + 32 : byte) : needle, first = folded[0], size = needle.length
    for (let at = 0; at + size <= data.length; at++) {
      const key = xor ? data[at] ^ first : 0
      if (xor ? key < xor[0] || key > xor[1] : (nocase && data[at] >= 65 && data[at] <= 90 ? data[at] + 32 : data[at]) !== first) continue
      let i = 1
      if (nocase) while (i < size && (data[at + i] >= 65 && data[at + i] <= 90 ? data[at + i] + 32 : data[at + i]) === folded[i]) i++
      else while (i < size && (data[at + i] ^ key) === needle[i]) i++
      if (i === size && !out.has(at) && (!modifiers.fullword || boundary(data, at, size, wide))) out.set(at, { offset: at, length: size, key: xor ? key : null })
    }
  }
  return [...out.values()].sort((a, b) => a.offset - b.offset)
}

function findRegex(string, data, budget) {
  const { modifiers, machine, mode } = string, out = new Map()
  for (const step of [...(modifiers.ascii || !modifiers.wide ? [1] : []), ...(modifiers.wide ? [2] : [])]) {
    for (let at = 0; at < data.length; at++) {
      if (!machine.first[data[at]] || out.has(at)) continue
      const lengths = lengthsAt(machine, data, at, { step, limit: YARA_LIMITS.regexLength, stop: mode === 'shortest' }, budget)
      const length = (mode === 'longest' ? lengths.slice(-1) : lengths).find(item => !modifiers.fullword || boundary(data, at, item, step === 2))
      if (length !== undefined) out.set(at, { offset: at, length, key: null })
    }
  }
  return [...out.values()].sort((a, b) => a.offset - b.offset)
}

function findHex(string, data, budget) {
  const { machines, gaps } = string
  let later = null
  for (let part = machines.length - 1; part >= 0; part--) {
    const machine = machines[part], found = []
    let from = 0
    for (let at = 0; at < data.length; at++) {
      if (!machine.first[data[at]]) continue
      const lengths = lengthsAt(machine, data, at, { stop: !later }, budget)
      if (!later) { if (lengths.length) found.push({ offset: at, length: lengths[0], key: null }); continue }
      const [min, max] = gaps[part]
      let best = null
      while (from < later.length && later[from].offset < at) from++
      for (const length of lengths) {
        // Binary search for the first later part that is far enough away.
        let low = from, high = later.length
        while (low < high) { const middle = (low + high) >> 1; if (later[middle].offset < at + length + min) low = middle + 1; else high = middle }
        const next = later[low]
        if (next && next.offset <= at + length + max) { const total = next.offset + next.length - at; if (best === null || total < best) best = total }
      }
      if (best !== null) found.push({ offset: at, length: best, key: null })
    }
    later = found
  }
  return later
}

/* -- rules -- */
class Parser {
  constructor(source) { this.lexer = new Lexer(source); this.rules = []; this.names = new Map() }
  error(token, expected) { return fail(token.line, `unexpected ${token.type === 'text' ? 'text' : String(token.value)}, expected ${expected}`) }
  is(type, value = type) { const token = this.lexer.peek(); return (token.type === type || token.type === 'keyword') && token.value === value ? token : null }
  accept(type, value = type) { return this.is(type, value) ? this.lexer.next() : null }
  expect(type, expected = type) { const token = this.lexer.next(); if (token.type !== type && !(token.type === 'keyword' && token.value === type)) this.error(token, expected); return token }

  parse() {
    while (this.lexer.peek().type !== 'end') {
      const token = this.lexer.peek()
      if (this.accept('keyword', 'import')) fail(token.line, 'modules such as "pe" are not supported. The other tabs show header fields and imports')
      if (this.accept('keyword', 'include')) fail(token.line, 'include is not supported. Put all rules in this text')
      this.rule()
      if (this.rules.length > YARA_LIMITS.rules) fail(token.line, `more than ${YARA_LIMITS.rules} rules`)
    }
    return this.rules
  }
  rule() {
    const flags = { global: false, private: false }
    for (;;) { if (this.accept('keyword', 'global')) flags.global = true; else if (this.accept('keyword', 'private')) flags.private = true; else break }
    this.expect('rule', '"rule"')
    const name = this.lexer.next()
    if (name.type !== 'name') this.error(name, 'a rule name')
    if (this.names.has(name.value)) fail(name.line, `the rule name ${name.value} is used twice`)
    const rule = { name: name.value, line: name.line, tags: [], meta: [], strings: [], ...flags }
    if (this.accept(':')) { while (this.lexer.peek().type === 'name') { const tag = this.lexer.next(); if (rule.tags.includes(tag.value)) fail(tag.line, `the tag ${tag.value} is used twice`); rule.tags.push(tag.value) } if (!rule.tags.length) this.error(this.lexer.peek(), 'a tag') }
    this.expect('{', '{')
    if (this.accept('keyword', 'meta')) { this.expect(':'); this.meta(rule) }
    if (this.accept('keyword', 'strings')) { this.expect(':'); this.strings(rule) }
    this.expect('condition', '"condition"'); this.expect(':')
    this.current = rule; this.used = new Set(); this.variables = []; this.anonymous = 0
    rule.condition = this.expression()
    this.expect('}', '} or an operator')
    const unused = rule.strings.find(item => !this.used.has(item) && !item.id.startsWith('$_'))
    if (unused) fail(unused.line, `the string ${unused.id} is never used in the condition`)
    this.names.set(rule.name, this.rules.push(rule) - 1)
  }
  meta(rule) {
    while (this.lexer.peek().type === 'name') {
      const name = this.lexer.next().value
      this.expect('=')
      const minus = this.accept('-'), token = this.lexer.next()
      if (token.type === 'number') rule.meta.push({ name, value: String(minus ? -token.value : token.value) })
      else if (!minus && token.type === 'text') rule.meta.push({ name, value: plain(token.value) })
      else if (!minus && (token.value === 'true' || token.value === 'false')) rule.meta.push({ name, value: token.value })
      else this.error(token, 'a text, a number, true or false')
    }
    if (!rule.meta.length) this.error(this.lexer.peek(), 'a metadata name')
  }
  strings(rule) {
    while (this.lexer.peek().type === '$') {
      const { value: id, line } = this.lexer.next()
      if (id.endsWith('*')) fail(line, `${id} is not a valid name for a string`)
      if (id !== '$' && rule.strings.some(item => item.id === id)) fail(line, `the string name ${id} is used twice`)
      this.expect('=')
      const definition = this.lexer.definition(), modifiers = this.modifiers(definition), string = { id, line, kind: definition.kind, modifiers }
      if (definition.kind === 'text') { string.bytes = Uint8Array.from(bytesOf(definition.value)); if (!string.bytes.length) fail(line, `the string ${id} is empty`) } else if (definition.kind === 'regex') { const { tree, mode } = regex(definition, modifiers.nocase); string.machine = compile(tree, line); string.mode = mode } else { const { parts, gaps } = hexString(definition); string.machines = parts.map(part => compile(part, line)); string.gaps = gaps }
      rule.strings.push(string)
      if (rule.strings.length > YARA_LIMITS.strings) fail(line, `more than ${YARA_LIMITS.strings} strings in one rule`)
    }
    if (!rule.strings.length) this.error(this.lexer.peek(), 'a string such as $a')
  }
  modifiers({ kind }) {
    const out = { ascii: false, wide: false, nocase: false, fullword: false, xor: null }
    for (;;) {
      const token = this.lexer.peek(), name = token.type === 'keyword' ? token.value : null
      if (['base64', 'base64wide', 'private'].includes(name)) fail(token.line, `the modifier ${name} is not supported`)
      if (!['ascii', 'wide', 'nocase', 'fullword', 'xor'].includes(name)) break
      this.lexer.next()
      if (kind === 'hex') fail(token.line, `a hex string cannot have the modifier ${name}`)
      if (out[name]) fail(token.line, `the modifier ${name} is written twice`)
      if ((name === 'xor' && out.nocase) || (name === 'nocase' && out.xor)) fail(token.line, 'xor and nocase cannot be combined')
      if (name !== 'xor') { out[name] = true; continue }
      if (kind === 'regex') fail(token.line, 'a regular expression cannot have the modifier xor')
      out.xor = [0, 255]
      if (this.accept('(')) { const low = Number(this.expect('number', 'a key from 0 to 255').value), high = this.accept('-') ? Number(this.expect('number', 'a key from 0 to 255').value) : low; this.expect(')'); if (high > 255 || low > high) fail(token.line, 'an xor range goes from a smaller to a larger key, between 0 and 255'); out.xor = [low, high] }
    }
    return out
  }

  /*
   * Conditions. Each parsed part is `{ type: 'boolean' | 'number', run(context) }`. A value that does not exist, such as
   * uint32 behind the end of the file, is `undefined`: comparisons and `not` keep it undefined, `and` and `or` treat it as false.
   */
  number(node, line) { if (node.type !== 'number') fail(line, 'a number is needed here, not a yes-or-no value'); return node }
  /** Values that are known while reading the rule. Mistakes in them are reported at once instead of giving a rule that never matches. */
  constant(value) { return { type: 'number', constant: value, run: () => value } }
  expression() {
    let left = this.conjunction()
    while (this.accept('keyword', 'or')) { const a = left.run, b = this.conjunction().run; left = { type: 'boolean', run: context => truth(a(context)) || truth(b(context)) } }
    return left
  }
  conjunction() {
    let left = this.negation()
    while (this.accept('keyword', 'and')) { const a = left.run, b = this.negation().run; left = { type: 'boolean', run: context => truth(a(context)) && truth(b(context)) } }
    return left
  }
  negation() {
    if (this.accept('keyword', 'not')) { const { run } = this.negation(); return { type: 'boolean', run: context => { const value = run(context); return value === undefined ? undefined : !truth(value) } } }
    if (this.accept('keyword', 'defined')) { const { run } = this.negation(); return { type: 'boolean', run: context => run(context) !== undefined } }
    return this.comparison()
  }
  comparison() {
    const { line } = this.lexer.peek(), left = this.arithmetic(0)
    // A number in front of "of" is a quantifier: 2 of them.
    if (left.type === 'number' && this.accept('keyword', 'of')) { if (left.constant < 0n) fail(line, 'the number in front of "of" cannot be negative'); return this.of({ kind: 'number', run: left.run }, line, true) }
    const token = this.lexer.peek(), compare = { '==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b }[token.type]
    if (token.type === 'keyword' && ['contains', 'icontains', 'startswith', 'istartswith', 'endswith', 'iendswith', 'iequals', 'matches'].includes(token.value)) fail(token.line, `the operator ${token.value} is not supported`)
    if (!compare) return left
    this.lexer.next()
    const a = this.number(left, line).run, b = this.number(this.arithmetic(0), token.line).run
    return { type: 'boolean', run: context => { const x = a(context), y = b(context); return x === undefined || y === undefined ? undefined : compare(x, y) } }
  }
  arithmetic(level) {
    const LEVELS = [['|'], ['^'], ['&'], ['<<', '>>'], ['+', '-'], ['*', '\\', '%']]
    if (level === LEVELS.length) return this.unary()
    const { line } = this.lexer.peek()
    let left = this.arithmetic(level + 1)
    for (;;) {
      const token = this.lexer.peek()
      if (!LEVELS[level].includes(token.type)) return left
      this.lexer.next()
      if (token.type === '%' && this.is('keyword', 'of')) {
        const share = this.number(left, line)
        if (share.constant < 1n || share.constant > 100n) fail(token.line, 'a percentage is between 1 and 100')
        return this.of({ kind: 'percent', run: share.run }, token.line)
      }
      const first = this.number(left, line), second = this.number(this.arithmetic(level + 1), token.line), a = first.run, b = second.run, apply = OPERATORS[token.type]
      if ((token.type === '\\' || token.type === '%') && second.constant === 0n) fail(token.line, 'division by zero')
      if (token.type[1] && second.constant < 0n) fail(token.line, 'a shift needs a positive number of bits')
      const known = first.constant !== undefined && second.constant !== undefined ? apply(first.constant, second.constant) : token.type[1] && second.constant > 63n ? 0n : undefined
      if (known !== undefined && '+-*'.includes(token.type) && BigInt.asIntN(64, known) !== known) fail(token.line, 'the result is too large')
      left = known !== undefined ? this.constant(BigInt.asIntN(64, known)) : { type: 'number', run: context => { const x = a(context), y = b(context), value = x === undefined || y === undefined ? undefined : apply(x, y); return value === undefined ? undefined : BigInt.asIntN(64, value) } }
    }
  }
  unary() {
    const token = this.lexer.peek()
    if (token.type !== '-' && token.type !== '~') return this.primary()
    this.lexer.next()
    const { run, constant } = this.number(this.unary(), token.line)
    if (constant !== undefined) return this.constant(BigInt.asIntN(64, token.type === '-' ? -constant : ~constant))
    return { type: 'number', run: context => { const value = run(context); return value === undefined ? undefined : BigInt.asIntN(64, token.type === '-' ? -value : ~value) } }
  }
  primary() {
    const token = this.lexer.next(), { line, value } = token
    if (token.type === 'number') return this.constant(value)
    if (token.type === '(') { const inner = this.expression(); this.expect(')', ')'); return inner }
    if (token.type === '$') return this.string(token)
    if (token.type === '#') {
      const find = this.lookup(token), range = this.accept('keyword', 'in') ? this.range() : null
      return { type: 'number', run: context => { if (!range) return BigInt(find(context).length); const limits = range(context); return limits ? BigInt(find(context).filter(item => inside(item, limits)).length) : undefined } }
    }
    if (token.type === '@' || token.type === '!') {
      const find = this.lookup(token), index = this.accept('[') ? this.number(this.arithmetic(0), line).run : () => 1n, field = token.type === '@' ? 'offset' : 'length'
      if (this.lexer.peek().type === ']') this.lexer.next(); else if (index() !== 1n) this.error(this.lexer.peek(), ']')
      return { type: 'number', run: context => { const n = index(context), item = n === undefined || n < 1n ? undefined : find(context)[Number(n) - 1]; return item ? BigInt(item[field]) : undefined } }
    }
    if (token.type === 'keyword') {
      if (value === 'true' || value === 'false') return { type: 'boolean', run: () => value === 'true' }
      if (value === 'filesize') return { type: 'number', run: context => BigInt(context.data.length) }
      if (value === 'entrypoint') fail(line, 'entrypoint is not supported. YARA itself recommends the pe and elf modules instead')
      if (value === 'any' || value === 'all' || value === 'none') return this.of({ kind: value }, line)
      if (value === 'for') return this.loop(line)
      const read = READS.exec(value)
      if (read) {
        this.expect('(')
        const at = this.number(this.arithmetic(0), line).run, size = Number(read[2]) / 8
        this.expect(')')
        return { type: 'number', run: ({ data, ...context }) => {
          const offset = at({ data, ...context })
          if (offset === undefined || offset < 0n || offset + BigInt(size) > BigInt(data.length)) return undefined
          let out = 0n
          for (let i = 0; i < size; i++) out = out << 8n | BigInt(data[Number(offset) + (read[3] ? i : size - 1 - i)])
          return read[1] ? out : BigInt.asIntN(size * 8, out)
        } }
      }
    }
    if (token.type === 'name') {
      const depth = this.variables.lastIndexOf(value)
      if (depth >= 0) return { type: 'number', run: context => context.variables[depth] }
      if (this.names.has(value)) return { type: 'boolean', run: context => context.results.get(value) }
      if (this.lexer.peek().type === '.') fail(line, `${value}.… belongs to a module, and modules are not supported`)
      fail(line, `${value} is not defined. A rule can refer only to rules above it`)
    }
    if (token.type === 'text') fail(line, 'text values in a condition are not supported. Define a string in the strings section')
    return this.error(token, 'a value or a string name')
  }
  /** The matches of `$a`, or of the current string inside `for .. of`. */
  lookup({ value: id, line }) {
    if (id === '$') { if (!this.anonymous) fail(line, 'a name such as $a is missing. $ alone is only valid inside "for .. of"'); return context => context.current }
    const string = this.current.strings.find(item => item.id === id)
    if (!string) fail(line, `the string ${id} is not defined`)
    this.used.add(string)
    return context => context.find(string)
  }
  string(token) {
    if (token.value.endsWith('*')) fail(token.line, `${token.value} is only valid in a list, for example: any of (${token.value})`)
    const find = this.lookup(token)
    if (this.accept('keyword', 'at')) { const at = this.number(this.arithmetic(0), token.line).run; return { type: 'boolean', run: context => { const offset = at(context); return offset === undefined ? undefined : find(context).some(item => BigInt(item.offset) === offset) } } }
    if (this.accept('keyword', 'in')) { const range = this.range(); return { type: 'boolean', run: context => { const limits = range(context); return limits ? find(context).some(item => inside(item, limits)) : undefined } } }
    return { type: 'boolean', run: context => find(context).length > 0 }
  }
  range() {
    const { line } = this.expect('('), low = this.number(this.arithmetic(0), line)
    this.expect('..', '..')
    const high = this.number(this.arithmetic(0), line)
    this.expect(')')
    this.ordered(low, high, line)
    return context => { const from = low.run(context), to = high.run(context); return from === undefined || to === undefined ? null : [from, to] }
  }
  ordered(low, high, line) {
    if (low.constant < 0n) fail(line, 'a range cannot begin below zero')
    if (low.constant > high.constant) fail(line, 'a range goes from a smaller to a larger number')
  }
  /** `them`, or a list of string names, or a list of rule names. */
  set() {
    const { current } = this, noted = items => { for (const item of items) this.used.add(item); return items }
    const first = this.lexer.next()
    if (first.type === 'keyword' && first.value === 'them') { if (!current.strings.length) fail(first.line, 'this rule has no strings, so "them" means nothing'); return { strings: noted(current.strings) } }
    if (first.type !== '(') this.error(first, '"them" or a list in brackets')
    const strings = [], rules = []
    do {
      const token = this.lexer.next()
      if (token.type === '$') {
        const prefix = token.value.endsWith('*') ? token.value.slice(0, -1) : null, found = current.strings.filter(item => prefix === null ? item.id === token.value : item.id.startsWith(prefix))
        if (!found.length) fail(token.line, `the string ${token.value} is not defined`)
        strings.push(...noted(found))
      } else if (token.type === 'name') {
        const many = this.accept('*'), found = this.rules.filter(item => many ? item.name.startsWith(token.value) : item.name === token.value)
        if (!found.length) fail(token.line, `there is no rule ${token.value}${many ? '*' : ''} above this one`)
        rules.push(...found.map(item => item.name))
      } else this.error(token, 'a string name such as $a or a rule name')
    } while (this.accept(','))
    this.expect(')')
    if (strings.length && rules.length) fail(first.line, 'a list contains either strings or rules, not both')
    return strings.length ? { strings } : { rules }
  }
  of(quantifier, line, read = false) {
    if (!read) this.expect('of', '"of"')
    const { strings, rules } = this.set(), total = (strings ?? rules).length
    if (rules) return { type: 'boolean', run: context => enough(quantifier, context, rules.filter(name => truth(context.results.get(name))).length, total) }
    let test = null
    if (this.accept('keyword', 'at')) { const at = this.number(this.arithmetic(0), line).run; test = context => { const offset = at(context); return offset === undefined ? () => false : item => BigInt(item.offset) === offset } } else if (this.accept('keyword', 'in')) { const range = this.range(); test = context => { const limits = range(context); return limits ? item => inside(item, limits) : () => false } }
    return { type: 'boolean', run: context => { const accept = test?.(context) ?? (() => true); return enough(quantifier, context, strings.filter(item => context.find(item).some(accept)).length, total) } }
  }
  loop(line) {
    const word = this.lexer.peek()
    let quantifier
    if (word.type === 'keyword' && ['any', 'all', 'none'].includes(word.value)) { this.lexer.next(); quantifier = { kind: word.value } } else quantifier = { kind: 'number', run: this.number(this.amount(), line).run }
    const body = () => { this.expect(':'); this.expect('(', '('); const { run } = this.expression(); this.expect(')', ')'); return run }
    if (this.accept('keyword', 'of')) {
      const { strings } = this.set()
      if (!strings) fail(line, '"for .. of" needs strings, not rules')
      this.anonymous++
      const run = body()
      this.anonymous--
      return { type: 'boolean', run: context => { let hits = 0; for (const item of strings) { context.tick(); if (truth(run({ ...context, current: context.find(item) }))) hits++ } return enough(quantifier, context, hits, strings.length) } }
    }
    const name = this.lexer.next()
    if (name.type !== 'name') this.error(name, '"of" or a variable name')
    if (this.variables.includes(name.value)) fail(name.line, `the loop variable ${name.value} is already in use`)
    this.expect('in', '"in"'); this.expect('(', '(')
    const item = () => this.number(this.arithmetic(0), name.line), values = [item()]
    let range = false
    if (this.accept('..')) { range = true; values.push(item()); this.ordered(...values, name.line) } else while (this.accept(',')) values.push(item())
    this.expect(')', ')')
    this.variables.push(name.value)
    const depth = this.variables.length - 1, run = body()
    this.variables.pop()
    return { type: 'boolean', run: context => {
      const list = values.map(({ run: value }) => value(context))
      if (list.includes(undefined)) return false
      let hits = 0, total = 0
      const visit = value => { context.tick(); total++; const variables = context.variables.slice(0, depth); variables[depth] = value; if (truth(run({ ...context, variables }))) hits++ }
      if (range) for (let value = list[0]; value <= list[1]; value++) visit(value); else list.forEach(visit)
      return enough(quantifier, context, hits, total)
    } }
  }
  /** The number in `for 2 i in ..`. It must not swallow a following `of`. */
  amount() { const token = this.lexer.next(); if (token.type === 'number') return this.constant(token.value); if (token.type !== '(') this.error(token, 'any, all, none or a number'); const inner = this.expression(); this.expect(')', ')'); return inner }
}
const OPERATORS = { '|': (a, b) => a | b, '^': (a, b) => a ^ b, '&': (a, b) => a & b, '<<': (a, b) => b < 0n ? undefined : b > 63n ? 0n : a << b, '>>': (a, b) => b < 0n ? undefined : b > 63n ? 0n : a >> b, '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '\\': (a, b) => b === 0n ? undefined : a / b, '%': (a, b) => b === 0n ? undefined : a % b }
const truth = value => typeof value === 'bigint' ? value !== 0n : Boolean(value)
const inside = (item, [from, to]) => { const offset = BigInt(item.offset); return offset >= from && offset <= to }
function enough(quantifier, context, hits, total) {
  if (quantifier.kind === 'any') return hits > 0
  if (quantifier.kind === 'all') return hits === total
  if (quantifier.kind === 'none') return hits === 0
  const wanted = quantifier.run(context)
  if (wanted === undefined) return undefined
  if (quantifier.kind === 'percent') return hits * 100 >= Number(wanted) * total
  return wanted === 0n ? hits === 0 : BigInt(hits) >= wanted
}

/** Reads rules. Throws a FormatError that begins with "Line n:" for everything the subset does not support. */
export function parseRules(source) {
  if (String(source).length > YARA_LIMITS.source) throw new FormatError(`The rules are longer than ${YARA_LIMITS.source} characters`)
  const rules = new Parser(String(source)).parse()
  if (!rules.length) throw new FormatError('Line 1: there is no rule in this text')
  return rules
}

/**
 * Scans bytes with parsed rules. Returns one row per rule that is not private: `{ rule, tags, meta, matched, strings }`, where
 * `strings` has the number of matches and the first ones with offset, length, bytes and, for xor, the key.
 */
export function scanBytes(rules, data, budget = { work: YARA_LIMITS.work }) {
  const results = new Map(), rows = [], ticks = { left: YARA_LIMITS.loops }
  for (const rule of rules) {
    const cache = new Map()
    const find = string => {
      let found = cache.get(string)
      if (!found) {
        budget.line = string.line; budget.name = string.id
        found = string.kind === 'text' ? findText(string, data) : string.kind === 'regex' ? findRegex(string, data, budget) : findHex(string, data, budget)
        budget.work -= data.length >> 2
        cache.set(string, found)
      }
      return found
    }
    const tick = () => { if (--ticks.left < 0) throw new FormatError(`Line ${rule.line}: the loops in the condition of ${rule.name} run too often`) }
    results.set(rule.name, truth(rule.condition.run({ data, results, find, tick, variables: [], current: null })))
    rows.push({ rule: rule.name, tags: rule.tags, meta: rule.meta, line: rule.line, global: rule.global, private: rule.private, matched: results.get(rule.name), strings: rule.strings.map(string => {
      const found = find(string)
      return { id: string.id, kind: string.kind, count: found.length, instances: found.slice(0, YARA_LIMITS.shown).map(item => { const bytes = data.subarray(item.offset, item.offset + Math.min(item.length, 64)); return { offset: item.offset, length: item.length, key: item.key, hex: hex(bytes), text: Array.from(bytes, printable).join('') } }) }
    }) })
  }
  // A global rule is a condition for all others.
  if (rows.some(row => row.global && !row.matched)) for (const row of rows) row.matched = false
  return rows.filter(row => !row.private).map(({ private: _, ...row }) => row)
}
