/**
 * PE reader: Windows programs, libraries and drivers, 32-bit and 64-bit. It only reads headers, tables and resources.
 *
 * Addresses: an RVA is a position in the loaded image, an offset is a position in the file. The section table connects the
 * two, so every table that holds RVAs goes through `offsetOf`. Counts in headers can be wrong or hostile. Each loop
 * therefore has its own cap, and a table that cannot be read becomes a warning, not an error for the whole file.
 */
import { FormatError, cstring, cstring16, guid, hex, isAscii, latin1, need, slice, text, text16, u16, u32, u64, u8 } from '../bytes.js'
import { entropy, md5Hex, sha256Hex } from '../hash.js'
import { fromUnix } from '../time.js'
import { ordinalName } from './binaries-ordinals.js'

const CAPS = { sections: 96, libraries: 1024, functions: 5000, exports: 5000, resources: 2000, debug: 64, unwind: 20000, symbols: 50000, certificates: 16, hashed: 64 * 1024 * 1024 }

export const MACHINES = { 0x14c: 'x86', 0x8664: 'x86-64', 0x1c0: 'ARM', 0x1c4: 'ARM Thumb-2', 0xaa64: 'ARM64', 0x200: 'Itanium', 0xebc: 'EFI byte code', 0x5064: 'RISC-V 64', 0x6264: 'LoongArch 64' }
const SUBSYSTEMS = { 1: 'native (driver)', 2: 'Windows GUI', 3: 'Windows console', 5: 'OS/2 console', 7: 'POSIX console', 9: 'Windows CE GUI', 10: 'EFI application', 11: 'EFI boot service driver', 12: 'EFI runtime driver', 13: 'EFI ROM', 14: 'Xbox', 16: 'Windows boot application' }
const FILE_FLAGS = [[0x1, 'RELOCS_STRIPPED'], [0x2, 'EXECUTABLE_IMAGE'], [0x4, 'LINE_NUMS_STRIPPED'], [0x8, 'LOCAL_SYMS_STRIPPED'], [0x20, 'LARGE_ADDRESS_AWARE'], [0x100, '32BIT_MACHINE'], [0x200, 'DEBUG_STRIPPED'], [0x400, 'REMOVABLE_RUN_FROM_SWAP'], [0x800, 'NET_RUN_FROM_SWAP'], [0x1000, 'SYSTEM'], [0x2000, 'DLL'], [0x4000, 'UP_SYSTEM_ONLY']]
const DLL_FLAGS = [[0x20, 'HIGH_ENTROPY_VA'], [0x40, 'DYNAMIC_BASE'], [0x80, 'FORCE_INTEGRITY'], [0x100, 'NX_COMPAT'], [0x200, 'NO_ISOLATION'], [0x400, 'NO_SEH'], [0x800, 'NO_BIND'], [0x1000, 'APPCONTAINER'], [0x2000, 'WDM_DRIVER'], [0x4000, 'GUARD_CF'], [0x8000, 'TERMINAL_SERVER_AWARE']]
const SECTION_FLAGS = [[0x20, 'code'], [0x40, 'initialized data'], [0x80, 'uninitialized data'], [0x2000000, 'discardable'], [0x4000000, 'not cached'], [0x8000000, 'not paged'], [0x10000000, 'shared']]
const DIRECTORIES = ['EXPORT', 'IMPORT', 'RESOURCE', 'EXCEPTION', 'SECURITY', 'BASERELOC', 'DEBUG', 'ARCHITECTURE', 'GLOBALPTR', 'TLS', 'LOAD_CONFIG', 'BOUND_IMPORT', 'IAT', 'DELAY_IMPORT', 'COM_DESCRIPTOR', 'RESERVED']
const RESOURCE_TYPES = { 1: 'CURSOR', 2: 'BITMAP', 3: 'ICON', 4: 'MENU', 5: 'DIALOG', 6: 'STRING', 7: 'FONTDIR', 8: 'FONT', 9: 'ACCELERATOR', 10: 'RCDATA', 11: 'MESSAGETABLE', 12: 'GROUP_CURSOR', 14: 'GROUP_ICON', 16: 'VERSION', 17: 'DLGINCLUDE', 19: 'PLUGPLAY', 20: 'VXD', 21: 'ANICURSOR', 22: 'ANIICON', 23: 'HTML', 24: 'MANIFEST' }
/** Windows language numbers (MS-LCID) that are common in resources. Others are shown as a number only. */
const LOCALES = { 0: 'neutral', 1024: 'neutral', 1025: 'ar-SA', 1028: 'zh-TW', 1031: 'de-DE', 1033: 'en-US', 1034: 'es-ES', 1036: 'fr-FR', 1040: 'it-IT', 1041: 'ja-JP', 1042: 'ko-KR', 1043: 'nl-NL', 1045: 'pl-PL', 1046: 'pt-BR', 1049: 'ru-RU', 1055: 'tr-TR', 1057: 'id-ID', 1058: 'uk-UA', 1066: 'vi-VN', 1081: 'hi-IN', 2052: 'zh-CN', 2057: 'en-GB', 3082: 'es-ES' }
const DEBUG_TYPES = { 1: 'COFF', 2: 'CODEVIEW', 3: 'FPO', 4: 'MISC', 5: 'EXCEPTION', 6: 'FIXUP', 9: 'BORLAND', 11: 'CLSID', 12: 'VC_FEATURE', 13: 'POGO', 14: 'ILTCG', 15: 'MPX', 16: 'REPRO', 17: 'EMBEDDED_PDB', 19: 'PDB_CHECKSUM', 20: 'EX_DLLCHARACTERISTICS' }

/* Header fields: name, position, bytes. The names are Microsoft's, so a learner finds them in the documentation and in other tools. */
const COFF = [['Machine', 0, 2], ['NumberOfSections', 2, 2], ['TimeDateStamp', 4, 4], ['PointerToSymbolTable', 8, 4], ['NumberOfSymbols', 12, 4], ['SizeOfOptionalHeader', 16, 2], ['Characteristics', 18, 2]]
const COMMON = [['Magic', 0, 2], ['MajorLinkerVersion', 2, 1], ['MinorLinkerVersion', 3, 1], ['SizeOfCode', 4, 4], ['SizeOfInitializedData', 8, 4], ['SizeOfUninitializedData', 12, 4], ['AddressOfEntryPoint', 16, 4], ['BaseOfCode', 20, 4]]
const WINDOWS = [['SectionAlignment', 32, 4], ['FileAlignment', 36, 4], ['MajorOperatingSystemVersion', 40, 2], ['MinorOperatingSystemVersion', 42, 2], ['MajorImageVersion', 44, 2], ['MinorImageVersion', 46, 2], ['MajorSubsystemVersion', 48, 2], ['MinorSubsystemVersion', 50, 2], ['Reserved1', 52, 4], ['SizeOfImage', 56, 4], ['SizeOfHeaders', 60, 4], ['CheckSum', 64, 4], ['Subsystem', 68, 2], ['DllCharacteristics', 70, 2]]
const OPTIONAL = {
  32: [...COMMON, ['BaseOfData', 24, 4], ['ImageBase', 28, 4], ...WINDOWS, ['SizeOfStackReserve', 72, 4], ['SizeOfStackCommit', 76, 4], ['SizeOfHeapReserve', 80, 4], ['SizeOfHeapCommit', 84, 4], ['LoaderFlags', 88, 4], ['NumberOfRvaAndSizes', 92, 4]],
  64: [...COMMON, ['ImageBase', 24, 8], ...WINDOWS, ['SizeOfStackReserve', 72, 8], ['SizeOfStackCommit', 80, 8], ['SizeOfHeapReserve', 88, 8], ['SizeOfHeapCommit', 96, 8], ['LoaderFlags', 104, 4], ['NumberOfRvaAndSizes', 108, 4]],
}
const number = (b, at, size) => size === 1 ? u8(b, at) : size === 2 ? u16(b, at) : size === 4 ? u32(b, at) : u64(b, at)
const flagsOf = (value, table) => table.filter(([bit]) => value & bit).map(([, name]) => name)
export const hexNumber = value => `0x${value.toString(16)}`

/** The checksum Windows uses for drivers: 16-bit words added with carry, the field itself counted as zero, plus the file size. */
export function peChecksum(b, field) {
  let sum = 0
  const word = i => i >= field && i < field + 4 ? 0 : b[i] ?? 0
  for (let i = 0; i < b.length; i += 2) { sum += word(i) | word(i + 1) << 8; sum = (sum & 0xffff) + (sum >>> 16) }
  return (sum & 0xffff) + (sum >>> 16) + b.length >>> 0
}

const rotate = (value, bits) => (value << bits | value >>> (32 - bits)) >>> 0
/**
 * The Rich header: tool identifiers that Microsoft's linker leaves between the DOS stub and the PE header, hidden with a
 * XOR key. The key is also a checksum over the DOS header and the entries, so it shows whether either was changed.
 */
function richHeader(b, peOffset) {
  let end = -1
  for (let at = peOffset - 8; at >= 0x40 && end < 0; at -= 4) if (isAscii(b, at, 'Rich')) end = at
  if (end < 0) return null
  const key = u32(b, end + 4), DANS = 0x536e6144
  let start = end - 4
  while (start >= 0x40 && (u32(b, start) ^ key) >>> 0 !== DANS) start -= 4
  if (start < 0x40 || end - start < 16) return null
  const clear = new Uint8Array(end - start), entries = []
  for (let i = 0; i < clear.length; i++) clear[i] = b[start + i] ^ (key >>> (8 * (i % 4)) & 0xff)
  let sum = start
  for (let i = 0; i < start; i++) if (i < 0x3c || i > 0x3f) sum = (sum + rotate(b[i], i % 32)) >>> 0
  for (let at = 16; at + 8 <= clear.length; at += 8) {
    const id = u32(clear, at), count = u32(clear, at + 4)
    entries.push({ product: id >>> 16, build: id & 0xffff, count })
    sum = (sum + rotate(id, count % 32)) >>> 0
  }
  return { offset: start, key: hexNumber(key), valid: sum === key, hash: md5Hex(clear), entries }
}

/** MD5 over "library.function" names in import order, with the same rules as pefile. */
export function importHash(imports) {
  const names = imports.filter(item => item.name || item.ordinal).map(item => {
    const dll = item.dll.toLowerCase(), dot = dll.lastIndexOf('.')
    const library = dot > 0 && ['ocx', 'sys', 'dll'].includes(dll.slice(dot + 1)) ? dll.slice(0, dot) : dll
    return `${library}.${(item.name || ordinalName(dll, item.ordinal) || `ord${item.ordinal}`).toLowerCase()}`
  })
  return names.length ? md5Hex(Uint8Array.from(names.join(','), char => char.charCodeAt(0))) : null
}

const align4 = value => (value + 3) & ~3
/** Version resource: nested blocks of length, value length, type, UTF-16 key, value and children. */
export function readVersion(data, base = 0) {
  const block = (at, end) => {
    const length = u16(data, at)
    if (length < 6 || at + length > end) throw new FormatError(`version block at ${at} has the impossible length ${length}`)
    const key = cstring16(data, at + 6, length - 6), value = Math.min(align4(at + 6 + key.length * 2 + 2), at + length)
    return { key, value, valueLength: u16(data, at + 2), end: at + length }
  }
  const children = (from, end, visit) => { for (let at = align4(from), n = 0; at + 6 <= end && u16(data, at) && n < 500; n++) { const child = block(at, end); visit(child); at = align4(child.end) } }
  const root = block(0, data.length), out = { key: root.key, fixed: null, strings: [], translations: [] }
  const quad = at => [u16(data, at + 2), u16(data, at), u16(data, at + 6), u16(data, at + 4)].join('.')
  if (root.valueLength >= 52 && u32(data, root.value) === 0xfeef04bd) out.fixed = { fileVersion: quad(root.value + 8), productVersion: quad(root.value + 16), flags: u32(data, root.value + 28) & u32(data, root.value + 24), os: u32(data, root.value + 32), type: u32(data, root.value + 36) }
  children(root.value + root.valueLength, root.end, info => {
    if (info.key === 'StringFileInfo') children(info.value, info.end, table => children(table.value, table.end, item => out.strings.push({ table: table.key, name: item.key, value: cstring16(data, item.value, item.end - item.value), offset: base + item.value })))
    else if (info.key === 'VarFileInfo') children(info.value, info.end, item => { for (let at = item.value; at + 4 <= item.value + item.valueLength && at + 4 <= item.end; at += 4) out.translations.push({ language: u16(data, at), codepage: u16(data, at + 2) }) })
  })
  return out
}

/** Reads a PE file. The result has plain fields for display, and `image` with the address functions the code view needs. */
export function parsePe(b) {
  if (!isAscii(b, 0, 'MZ')) throw new FormatError('This is not a PE file: it does not begin with MZ')
  const pe = u32(b, 0x3c), warnings = []
  if (!isAscii(b, pe, 'PE\0\0')) throw new FormatError(`There is no PE signature at offset ${pe}. The file may be a DOS program, or it is damaged`)
  const coff = pe + 4, optional = coff + 20, header = {}, fields = []
  const read = (group, list, base) => { for (const [name, at, size] of list) { header[name] = number(b, base + at, size); fields.push({ group, name, offset: base + at, size, value: header[name] }) } }
  read('COFF header', COFF, coff)
  const magic = u16(b, optional), bits = magic === 0x20b ? 64 : magic === 0x10b ? 32 : 0
  if (!bits) throw new FormatError(`The optional header has the unknown type ${hexNumber(magic)}`)
  read('Optional header', OPTIONAL[bits], optional)
  const wide = bits === 64, base = BigInt(header.ImageBase), stamp = fromUnix(header.TimeDateStamp)
  // A damaged table must not hide the rest of the file.
  const attempt = (what, run, fallback) => { try { return run() } catch (error) { if (!(error instanceof FormatError)) throw error; warnings.push(`The ${what} could not be read completely: ${error.message}`); return fallback } }

  let budget = CAPS.hashed
  const measure = data => { budget -= data.length; return budget < 0 ? { entropy: null, md5: null, sha256: null } : { entropy: entropy(data), md5: md5Hex(data), sha256: sha256Hex(data) } }

  const directories = []
  const directoryBase = optional + (wide ? 112 : 96), directoryCount = Math.min(header.NumberOfRvaAndSizes, 16)
  for (let i = 0; i < directoryCount && directoryBase + i * 8 + 8 <= b.length; i++) directories.push({ name: DIRECTORIES[i], rva: u32(b, directoryBase + i * 8), size: u32(b, directoryBase + i * 8 + 4) })
  const directory = name => { const found = directories.find(item => item.name === name); return found && found.rva ? found : null }

  /* Sections. Names longer than eight bytes are kept in the COFF string table and written as "/offset". */
  const strings = header.PointerToSymbolTable ? header.PointerToSymbolTable + header.NumberOfSymbols * 18 : 0
  const longName = at => strings && at < 0x1000000 && strings + at < b.length ? cstring(b, strings + at, 256) : null
  const sections = [], sectionTable = optional + header.SizeOfOptionalHeader
  if (header.NumberOfSections > CAPS.sections) warnings.push(`The header claims ${header.NumberOfSections} sections; only the first ${CAPS.sections} are read`)
  for (let i = 0; i < Math.min(header.NumberOfSections, CAPS.sections); i++) {
    const at = sectionTable + i * 40
    if (at + 40 > b.length) { warnings.push(`The section table ends after ${i} of ${header.NumberOfSections} sections`); break }
    const raw = cstring(b, at, 8, latin1), pointer = u32(b, at + 20), characteristics = u32(b, at + 36)
    // The Windows loader rounds the file position down to a sector.
    const offset = header.FileAlignment >= 0x200 ? pointer - pointer % 0x200 : pointer
    const size = Math.max(0, Math.min(u32(b, at + 16), b.length - offset))
    if (size < u32(b, at + 16)) warnings.push(`Section ${raw} should have ${u32(b, at + 16)} bytes in the file, but only ${size} are present`)
    sections.push({
      index: i, name: /^\/\d+$/.test(raw) ? longName(Number(raw.slice(1))) || raw : raw, rva: u32(b, at + 12), virtualSize: u32(b, at + 8), offset: size ? offset : pointer, size, header: at, characteristics,
      flags: `${characteristics & 0x40000000 ? 'r' : '-'}${characteristics & 0x80000000 ? 'w' : '-'}${characteristics & 0x20000000 ? 'x' : '-'}`, kinds: flagsOf(characteristics, SECTION_FLAGS), ...measure(b.subarray(offset, offset + size)),
    })
  }

  const sectionAt = rva => sections.find(item => rva >= item.rva && rva < item.rva + Math.max(item.virtualSize, item.size)) ?? null
  /** File offset of an RVA, or null when the address has no bytes in the file. */
  const offsetOf = rva => {
    const section = sectionAt(rva)
    if (section) return rva - section.rva < section.size ? section.offset + rva - section.rva : null
    return rva < header.SizeOfHeaders && rva < b.length ? rva : null
  }
  const rvaOf = offset => { const section = sections.find(item => offset >= item.offset && offset < item.offset + item.size); return section ? section.rva + offset - section.offset : offset < header.SizeOfHeaders ? offset : null }
  const at = (rva, what) => { const offset = offsetOf(rva); if (offset === null) throw new FormatError(`${what} points to ${hexNumber(rva)}, which is not in the file`); return offset }
  const name = (rva, what) => { const start = at(rva, what); return cstring(b, start, 512, latin1) }
  /** Addresses in a few tables include the image base. */
  const fromVa = va => { const rva = BigInt(va) - base; return rva > 0n && rva < 0x100000000n ? Number(rva) : null }

  /* Imports, normal and delay-loaded: per library a table of names or ordinals, ending with zero. */
  const imports = []
  let importLimit = false
  const functions = (dll, lookup, address, delay) => {
    for (let i = 0; ; i++) {
      if (imports.length >= CAPS.functions) { importLimit = true; return }
      const slot = at(lookup + i * (wide ? 8 : 4), `the import list of ${dll}`), value = wide ? u64(b, slot) : BigInt(u32(b, slot))
      if (!value) return
      const row = { dll, name: null, ordinal: null, known: null, hint: null, thunk: address + i * (wide ? 8 : 4), offset: slot, delay }
      if (value >> BigInt(bits - 1)) { row.ordinal = Number(value & 0xffffn); row.known = ordinalName(dll, row.ordinal) }
      else { const hint = at(Number(value & 0x7fffffffn), `an import of ${dll}`); row.hint = u16(b, hint); row.name = cstring(b, hint + 2, 512, latin1); row.offset = hint + 2 }
      imports.push(row)
    }
  }
  const libraries = []
  const importTable = directory('IMPORT')
  if (importTable) attempt('import table', () => {
    for (let i = 0; i < CAPS.libraries; i++) {
      const entry = at(importTable.rva + i * 20, 'the import directory')
      need(b, entry, 20, 'import descriptor')
      const lookup = u32(b, entry), nameRva = u32(b, entry + 12), address = u32(b, entry + 16)
      if (!nameRva || !address) break
      const dll = name(nameRva, 'a library name')
      libraries.push({ name: dll, delay: false, bound: u32(b, entry + 4) !== 0, offset: at(nameRva) })
      functions(dll, lookup && offsetOf(lookup) !== null ? lookup : address, address, false)
    }
  })
  const delayTable = directory('DELAY_IMPORT')
  if (delayTable) attempt('delay-load import table', () => {
    for (let i = 0; i < CAPS.libraries; i++) {
      const entry = at(delayTable.rva + i * 32, 'the delay-load directory')
      need(b, entry, 32, 'delay-load descriptor')
      // Before Visual C++ 7 the fields held full addresses; bit 0 of the attributes says that they are RVAs.
      const relative = u32(b, entry) & 1, field = n => { const value = u32(b, entry + n); return relative || !value ? value : fromVa(value) ?? 0 }
      if (!field(4)) break
      const dll = name(field(4), 'a library name')
      libraries.push({ name: dll, delay: true, bound: false, offset: at(field(4)) })
      functions(dll, field(16), field(12), true)
    }
  })
  if (importLimit) warnings.push(`Only the first ${CAPS.functions} imported functions are listed`)
  const boundTable = directory('BOUND_IMPORT'), bound = []
  if (boundTable) attempt('bound import table', () => {
    for (let entry = boundTable.rva, i = 0; i < CAPS.libraries; i++) {
      const time = u32(b, entry), nameAt = u16(b, entry + 4)
      if (!time && !nameAt) break
      bound.push({ dll: cstring(b, boundTable.rva + nameAt, 512, latin1), time: fromUnix(time), offset: entry })
      entry += 8 + 8 * Math.min(u16(b, entry + 6), 256)
    }
  })

  /* Exports. A function address inside the export directory itself is text that names a function of another library. */
  const exportTable = directory('EXPORT')
  const exported = exportTable ? attempt('export table', () => {
    const dir = at(exportTable.rva, 'the export directory')
    need(b, dir, 40, 'export directory')
    const ordinalBase = u32(b, dir + 16), count = u32(b, dir + 20), names = u32(b, dir + 24), addresses = u32(b, dir + 28), nameTable = u32(b, dir + 32), ordinals = u32(b, dir + 36), byIndex = new Map(), rows = []
    for (let i = 0; i < Math.min(names, CAPS.exports); i++) {
      const index = u16(b, at(ordinals + i * 2, 'the export ordinal table')), text = u32(b, at(nameTable + i * 4, 'the export name table'))
      byIndex.set(index, [...byIndex.get(index) ?? [], { name: name(text, 'an export name'), offset: at(text) }])
    }
    for (let i = 0; i < Math.min(count, CAPS.exports) && rows.length < CAPS.exports; i++) {
      const rva = u32(b, at(addresses + i * 4, 'the export address table'))
      if (!rva && !byIndex.has(i)) continue
      const forwarder = rva >= exportTable.rva && rva < exportTable.rva + exportTable.size ? name(rva, 'a forwarder') : null
      for (const item of byIndex.get(i) ?? [{ name: null, offset: at(addresses + i * 4) }]) rows.push({ name: item.name, ordinal: ordinalBase + i, rva: forwarder ? null : rva, offset: item.offset, forwarder })
    }
    if (count > CAPS.exports) warnings.push(`Only the first ${CAPS.exports} of ${count} exported functions are listed`)
    const nameRva = u32(b, dir + 12)
    return { name: nameRva ? name(nameRva, 'the library name') : null, time: fromUnix(u32(b, dir + 4)), offset: dir, functions: rows }
  }, null) : null

  /* Resources: a tree of type, name and language. A depth of three and a total cap also stop loops in the tree. */
  const resourceTable = directory('RESOURCE'), resources = []
  let version = null, manifest = null, resourceTime = null
  if (resourceTable) attempt('resource tree', () => {
    const root = at(resourceTable.rva, 'the resource directory')
    let seen = 0
    resourceTime = fromUnix(u32(b, root + 4))
    const visit = (offset, path) => {
      const count = u16(b, root + offset + 12) + u16(b, root + offset + 14)
      for (let i = 0; i < count; i++) {
        if (++seen > CAPS.resources) throw new FormatError(`there are more than ${CAPS.resources} entries`)
        const entry = root + offset + 16 + i * 8, id = u32(b, entry), target = u32(b, entry + 4), label = root + (id & 0x7fffffff)
        const here = [...path, id >>> 31 ? text16(slice(b, label + 2, u16(b, label) * 2, 'resource name')) : id]
        if (target >>> 31) { if (here.length < 3) visit(target & 0x7fffffff, here); else throw new FormatError('the tree has more than three levels'); continue }
        const leaf = root + target, rva = u32(b, leaf), size = u32(b, leaf + 4), start = offsetOf(rva), present = start === null ? 0 : Math.max(0, Math.min(size, b.length - start))
        const [type, item = 0, language = 0] = here
        resources.push({ type: RESOURCE_TYPES[type] ?? String(type), typeId: typeof type === 'number' ? type : null, name: String(item), language, locale: LOCALES[language] ?? null, codepage: u32(b, leaf + 8), rva, offset: start, size, complete: present === size, ...measure(b.subarray(start ?? 0, (start ?? 0) + present)) })
      }
    }
    visit(0, [])
  })
  for (const item of resources) {
    if (item.offset === null || !item.complete) { warnings.push(`Resource ${item.type}/${item.name} points outside the file`); continue }
    const data = b.subarray(item.offset, item.offset + item.size)
    if (item.type === 'VERSION' && !version) version = attempt('version resource', () => readVersion(data, item.offset), null)
    if (item.type === 'MANIFEST' && manifest === null) manifest = text(data.subarray(0, 65536)).replace(/^\ufeff/, '')
  }

  /* Debug entries: the path of the symbol file, and the marker of a reproducible build. */
  const debugTable = directory('DEBUG'), debug = []
  if (debugTable) attempt('debug directory', () => {
    const start = at(debugTable.rva, 'the debug directory')
    for (let i = 0; i < Math.min(Math.floor(debugTable.size / 28), CAPS.debug); i++) {
      const entry = start + i * 28, type = u32(b, entry + 12), size = u32(b, entry + 16), offset = u32(b, entry + 24), row = { type: DEBUG_TYPES[type] ?? String(type), time: fromUnix(u32(b, entry + 4)), size, offset }
      if (type === 2 && isAscii(b, offset, 'RSDS')) Object.assign(row, { guid: guid(b, offset + 4), age: u32(b, offset + 20), path: cstring(b, offset + 24, Math.min(1024, Math.max(0, size - 24))) })
      else if (type === 2 && isAscii(b, offset, 'NB10')) Object.assign(row, { signature: hexNumber(u32(b, offset + 8)), age: u32(b, offset + 12), path: cstring(b, offset + 16, Math.min(1024, Math.max(0, size - 16))) })
      else if (type === 16 && size >= 4) row.hash = hex(slice(b, offset + 4, Math.min(u32(b, offset), size - 4, 64), 'build hash'))
      debug.push(row)
    }
  })
  const reproducible = debug.some(item => item.type === 'REPRO'), pdb = debug.find(item => item.path) ?? null

  /* Callbacks that run before the entry point. */
  const tlsTable = directory('TLS'), tls = []
  if (tlsTable) attempt('TLS directory', () => {
    const start = at(tlsTable.rva, 'the TLS directory'), list = fromVa(wide ? u64(b, start + 24) : u32(b, start + 12))
    for (let i = 0; list !== null && i < 64; i++) { const slot = at(list + i * (wide ? 8 : 4), 'the TLS callback list'), callback = wide ? u64(b, slot) : u32(b, slot); if (!callback) break; tls.push({ rva: fromVa(callback), offset: slot }) }
  })

  /* Function ranges that 64-bit Windows needs to unwind the stack. Follow-up parts of a split function are left out. */
  const unwindTable = header.Machine === 0x8664 ? directory('EXCEPTION') : null, unwind = []
  if (unwindTable) attempt('exception table', () => {
    const count = Math.floor(unwindTable.size / 12)
    if (count > CAPS.unwind) warnings.push(`Only the first ${CAPS.unwind} entries of the exception table are read`)
    for (let i = 0; i < Math.min(count, CAPS.unwind); i++) {
      const entry = at(unwindTable.rva + i * 12, 'the exception table'), begin = u32(b, entry), end = u32(b, entry + 4), info = offsetOf(u32(b, entry + 8))
      if (!begin || end <= begin) continue
      if (info !== null && b[info] >> 3 & 4) continue
      unwind.push({ rva: begin, end })
    }
  })

  /* .NET programs carry a second header; their code is not machine code. */
  const clr = directory('COM_DESCRIPTOR')
  const dotnet = clr ? attempt('.NET header', () => {
    const start = at(clr.rva, 'the .NET header'), metadata = offsetOf(u32(b, start + 8))
    return { runtime: `${u16(b, start + 4)}.${u16(b, start + 6)}`, version: metadata !== null && isAscii(b, metadata, 'BSJB') ? cstring(b, metadata + 16, Math.min(255, u32(b, metadata + 12))) : null }
  }, { runtime: null, version: null }) : null

  /* Function names left by GNU, LLVM and Go linkers. */
  const symbols = []
  if (header.PointerToSymbolTable && header.NumberOfSymbols) attempt('symbol table', () => {
    if (header.NumberOfSymbols > CAPS.symbols) warnings.push(`Only the first ${CAPS.symbols} of ${header.NumberOfSymbols} symbols are read`)
    for (let i = 0; i < Math.min(header.NumberOfSymbols, CAPS.symbols); i++) {
      const entry = header.PointerToSymbolTable + i * 18
      need(b, entry, 18, 'symbol')
      const section = sections[u16(b, entry + 12) - 1]
      if (section && u16(b, entry + 14) === 0x20) symbols.push({ name: u32(b, entry) ? cstring(b, entry, 8, latin1) : longName(u32(b, entry + 4)) ?? '', rva: section.rva + u32(b, entry + 8), offset: entry })
      i += b[entry + 17]
    }
  })

  /* The certificate table is the one directory with a file offset. Bytes behind the last section belong to no part of the image. */
  const certificateTable = directory('SECURITY'), certificates = []
  if (certificateTable) attempt('certificate table', () => {
    for (let entry = certificateTable.rva, i = 0; entry < certificateTable.rva + certificateTable.size && i < CAPS.certificates; i++) {
      const length = u32(b, entry), type = u16(b, entry + 6)
      if (length < 8) throw new FormatError(`an entry has the impossible length ${length}`)
      const content = b.subarray(entry + 8, Math.min(b.length, entry + length))
      // A signature is a DER structure: a SEQUENCE that contains the object identifier for signed data, 1.2.840.113549.1.7.2.
      certificates.push({ offset: entry, size: length, type: type === 2 ? 'PKCS #7 signed data' : type === 1 ? 'X.509 certificate' : hexNumber(type), plausible: type === 2 && content[0] === 0x30 && hex(content.subarray(0, 32)).includes('06092a864886f70d010702'), complete: entry + length <= b.length })
      entry += (length + 7) & ~7
    }
  })
  let end = Math.min(b.length, optional + header.SizeOfOptionalHeader)
  const extend = (offset, size) => { if (offset !== null && offset + size <= b.length) end = Math.max(end, offset + size) }
  for (const item of sections) extend(item.offset, item.size)
  for (const item of directories) if (item.name !== 'SECURITY' && item.rva) extend(offsetOf(item.rva), item.size)
  const signed = certificateTable && certificateTable.rva >= end && certificateTable.rva < b.length ? certificateTable : null
  const overlay = [[end, signed ? signed.rva : b.length], ...signed ? [[signed.rva + signed.size, b.length]] : []].filter(([from, to]) => to > from).map(([from, to]) => ({ offset: from, size: to - from, ...measure(b.subarray(from, to)) }))
  if (budget < 0) warnings.push('Some parts have no hash because the file repeats large areas')

  const linked = imports.filter(item => !item.delay)
  return {
    format: 'pe', bits, machine: MACHINES[header.Machine] ?? hexNumber(header.Machine), peOffset: pe, header, fields, directories, sections, libraries, imports, bound, exports: exported, resources, resourceTime, version, manifest,
    debug, pdb, reproducible, tls, unwind, dotnet, symbols, certificates, overlay, rich: richHeader(b, pe), stamp, warnings, imphash: importHash(linked),
    checksum: { stored: header.CheckSum, calculated: peChecksum(b, optional + 64), offset: optional + 64 },
    fileFlags: flagsOf(header.Characteristics, FILE_FLAGS), dllFlags: flagsOf(header.DllCharacteristics, DLL_FLAGS), subsystem: SUBSYSTEMS[header.Subsystem] ?? String(header.Subsystem), dll: Boolean(header.Characteristics & 0x2000),
    image: { bytes: b, bits, machine: MACHINES[header.Machine] ?? hexNumber(header.Machine), base, entry: header.AddressOfEntryPoint || null, sections, sectionAt, offsetOf, rvaOf, regions: sections.map(item => ({ rva: item.rva, size: Math.max(item.virtualSize, item.size), offset: item.offset, fileSize: item.size, writable: item.flags[1] === 'w' })) },
  }
}
