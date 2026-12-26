/**
 * Symbol files in the Intermediate Symbol Format (ISF), the JSON format of Volatility 3. An ISF file lists the structures of
 * one exact kernel build with the offset of every field, and the distance of global variables from the start of the kernel.
 * Without it a memory image is only bytes: nothing in the image says where a process keeps its name.
 *
 * `Fields` reads structure fields in one address space. A field gives null when its memory is not in the image and
 * undefined when the symbol file does not describe it. Nothing is guessed in either case.
 */
import { FormatError, encode, indexOf, latin1, text, text16 } from '../bytes.js'

const WORD = 2 ** 32
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export const plainGuid = value => String(value ?? '').replace(/[^0-9a-f]/gi, '').toUpperCase()

/** Cheap test before parsing: evidence can hold large JSON files that are something else. */
export const maybeSymbols = bytes => { const start = bytes.subarray(0, 64).find(byte => byte > 32); return start === 0x7b && indexOf(bytes, encode('"user_types"')) >= 0 }

export function parseSymbols(bytes, { ref = null, name = 'symbol file' } = {}) {
  let json
  try { json = JSON.parse(text(bytes)) } catch { throw new FormatError(`${name} is not valid JSON, so it cannot be a symbol file`) }
  if (!isRecord(json) || typeof json.metadata?.format !== 'string' || !isRecord(json.symbols)) throw new FormatError(`${name} is not an ISF symbol file: it has no metadata.format field or no symbols`)
  if (!isRecord(json.user_types) || !isRecord(json.base_types)) throw new FormatError(`${name} is an ISF file without type definitions`)
  return new Symbols(json, { ref, name })
}

export class Symbols {
  #fields = new Map()
  constructor(json, { ref, name }) {
    this.ref = ref; this.name = name; this.types = json.user_types; this.bases = json.base_types; this.enums = isRecord(json.enums) ? json.enums : {}; this.globals = json.symbols
    const pdb = json.metadata.windows?.pdb
    this.format = json.metadata.format
    this.producer = String(json.metadata.producer?.name ?? '')
    this.pdb = isRecord(pdb) ? { name: String(pdb.database ?? ''), guid: plainGuid(pdb.GUID), age: Number(pdb.age) } : null
  }

  /** Distance of a global variable from the start of the kernel image, or null. */
  address(name) { const address = Object.hasOwn(this.globals, name) ? this.globals[name]?.address : null; return Number.isSafeInteger(address) && address >= 0 && address < WORD ? address : null }
  size(type) { const size = Object.hasOwn(this.types, type) ? this.types[type]?.size : null; return Number.isSafeInteger(size) && size >= 0 && size < WORD ? size : null }

  /** `field('_EPROCESS', 'Pcb.DirectoryTableBase')` gives `{ offset, type }`, or null when the file has no such field. */
  field(type, path) {
    const key = `${type}.${path}`
    if (!this.#fields.has(key)) this.#fields.set(key, this.#locate(type, path))
    return this.#fields.get(key)
  }
  #locate(type, path) {
    let offset = 0, current = { kind: 'struct', name: type }
    for (const part of path.split('.')) {
      const owner = isRecord(current) && Object.hasOwn(this.types, current.name ?? '') ? this.types[current.name] : null
      const field = isRecord(owner?.fields) && Object.hasOwn(owner.fields, part) ? owner.fields[part] : null
      if (!isRecord(field?.type) || !Number.isSafeInteger(field.offset) || field.offset < 0 || field.offset >= WORD) return null
      offset += field.offset; current = field.type
    }
    return { offset, type: current }
  }
  has(type, path) { return this.field(type, path) !== null }
  /** The first of several paths that this build has: field names move between Windows versions. */
  pick(type, ...paths) { return paths.find(path => this.has(type, path)) ?? null }
  enumName(name, value) { const constants = this.enums[name]?.constants; return isRecord(constants) ? Object.keys(constants).find(key => constants[key] === value) ?? null : null }
}

export class Fields {
  constructor(symbols, space) { this.symbols = symbols; this.space = space }

  unsigned(address, size, big = false) {
    const bytes = this.space.tryRead(address, size)
    if (!bytes) return null
    let value = 0n
    for (let i = 0; i < size; i++) value |= BigInt(bytes[big ? size - 1 - i : i]) << BigInt(8 * i)
    return value
  }
  /** A pointer as a 48-bit Number (0 is the null pointer). Null when it is not in the image or no canonical address. */
  pointer(address) {
    const bytes = this.space.tryRead(address, 8)
    if (!bytes) return null
    const low = (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0, high = bytes[4] | (bytes[5] << 8), sign = bytes[6] | (bytes[7] << 8)
    return sign === (high & 0x8000 ? 0xffff : 0) ? high * WORD + low : null
  }

  /** Structures and arrays give their address, 64-bit integers a BigInt, everything else a Number. */
  decode(address, type) {
    const { symbols } = this
    switch (type?.kind) {
      case 'struct': case 'union': case 'class': case 'array': return address
      case 'pointer': return this.pointer(address)
      case 'enum': { const item = symbols.enums[type.name]; return this.#integer(address, { size: item?.size, signed: false }) }
      case 'bitfield': {
        const size = symbols.bases[type.type?.name]?.size ?? symbols.enums[type.type?.name]?.size, { bit_position: from, bit_length: length } = type
        if (!Number.isInteger(size) || size < 1 || size > 8 || !Number.isInteger(from) || !Number.isInteger(length) || from < 0 || length < 1 || length > 53 || from + length > size * 8) return undefined
        const word = this.unsigned(address, size)
        return word === null ? null : Number((word >> BigInt(from)) & ((1n << BigInt(length)) - 1n))
      }
      case 'base': return this.#integer(address, symbols.bases[type.name])
      default: return undefined
    }
  }
  #integer(address, base) {
    if (![1, 2, 4, 8].includes(base?.size)) return undefined
    const raw = this.unsigned(address, base.size, base.endian === 'big')
    if (raw === null) return null
    const value = base.signed ? BigInt.asIntN(base.size * 8, raw) : raw
    return base.size === 8 ? value : Number(value)
  }

  get(address, type, path) {
    const field = this.symbols.field(type, path)
    return field ? this.decode(address + field.offset, field.type) : undefined
  }
  /** Follows a pointer field, and pointers to pointers, to the structure at the end. 0 for a null pointer on the way. */
  follow(address, type, path) {
    const field = this.symbols.field(type, path)
    if (!field) return undefined
    let at = address + field.offset, kind = field.type
    for (let depth = 0; kind?.kind === 'pointer' && depth < 4; depth++) { at = this.pointer(at); if (!at) return at; kind = kind.subtype }
    return at
  }
  /** A counted UTF-16 string (_UNICODE_STRING) whose text is in this address space. */
  string(address, type, path) {
    const field = this.symbols.field(type, path), at = field ? address + field.offset : null
    if (at === null) return undefined
    const length = this.get(at, '_UNICODE_STRING', 'Length'), buffer = this.get(at, '_UNICODE_STRING', 'Buffer')
    if (length === 0) return ''
    if (!length || !buffer || length % 2) return null
    const bytes = this.space.tryRead(buffer, length)
    return bytes ? text16(bytes) : null
  }
  /** Text in a fixed array of characters, up to the first zero. */
  chars(address, type, path) {
    const field = this.symbols.field(type, path), count = field?.type.count
    if (!Number.isInteger(count) || count < 1 || count > 4096) return undefined
    const bytes = this.space.tryRead(address + field.offset, count)
    if (!bytes) return null
    const end = bytes.indexOf(0)
    return latin1(end < 0 ? bytes : bytes.subarray(0, end))
  }
}
