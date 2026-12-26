/**
 * ELF reader: Linux programs, libraries, kernel modules and firmware, 32-bit and 64-bit, both byte orders.
 *
 * ELF describes the same bytes twice. Segments (program headers) tell the loader what to map; sections tell a linker or a
 * debugger what the parts mean. A program runs without sections, so everything the loader needs is read from segments.
 * ELF has no field for a build time.
 */
import { FormatError, be16, be32, be64, cstring, hex, isAscii, latin1, need, slice, text, u16, u32, u64, u8 } from '../bytes.js'
import { entropy, md5Hex, sha256Hex } from '../hash.js'

const CAPS = { sections: 2000, segments: 256, symbols: 50000, dynamic: 2000, notes: 64, hashed: 64 * 1024 * 1024 }
const MACHINES = { 2: 'SPARC', 3: 'x86', 8: 'MIPS', 20: 'PowerPC', 21: 'PowerPC 64', 22: 'S390', 40: 'ARM', 42: 'SuperH', 43: 'SPARC V9', 50: 'Itanium', 62: 'x86-64', 83: 'AVR', 94: 'Xtensa', 105: 'MSP430', 183: 'ARM64', 243: 'RISC-V', 247: 'eBPF', 258: 'LoongArch' }
const TYPES = { 0: 'NONE', 1: 'REL', 2: 'EXEC', 3: 'DYN', 4: 'CORE' }
const SYSTEMS = { 0: 'System V', 1: 'HP-UX', 2: 'NetBSD', 3: 'GNU/Linux', 6: 'Solaris', 9: 'FreeBSD', 12: 'OpenBSD', 97: 'ARM', 255: 'standalone' }
const SECTION_TYPES = { 0: 'NULL', 1: 'PROGBITS', 2: 'SYMTAB', 3: 'STRTAB', 4: 'RELA', 5: 'HASH', 6: 'DYNAMIC', 7: 'NOTE', 8: 'NOBITS', 9: 'REL', 11: 'DYNSYM', 14: 'INIT_ARRAY', 15: 'FINI_ARRAY', 16: 'PREINIT_ARRAY', 17: 'GROUP', 18: 'SYMTAB_SHNDX', 0x6ffffff5: 'GNU_ATTRIBUTES', 0x6ffffff6: 'GNU_HASH', 0x6ffffffd: 'GNU_VERDEF', 0x6ffffffe: 'GNU_VERNEED', 0x6fffffff: 'GNU_VERSYM' }
const SEGMENT_TYPES = { 0: 'NULL', 1: 'LOAD', 2: 'DYNAMIC', 3: 'INTERP', 4: 'NOTE', 6: 'PHDR', 7: 'TLS', 0x6474e550: 'GNU_EH_FRAME', 0x6474e551: 'GNU_STACK', 0x6474e552: 'GNU_RELRO', 0x6474e553: 'GNU_PROPERTY' }
/** Types whose meaning depends on the processor (e_machine). */
const PROCESSOR_SECTIONS = { 8: { 0x70000006: 'MIPS_REGINFO', 0x7000000d: 'MIPS_OPTIONS', 0x7000001e: 'MIPS_DWARF', 0x7000002a: 'MIPS_ABIFLAGS' }, 40: { 0x70000001: 'ARM_EXIDX', 0x70000003: 'ARM_ATTRIBUTES' }, 62: { 0x70000001: 'X86_64_UNWIND' } }
const PROCESSOR_SEGMENTS = { 8: { 0x70000000: 'MIPS_REGINFO', 0x70000003: 'MIPS_ABIFLAGS' }, 40: { 0x70000001: 'ARM_EXIDX' } }
const SYMBOL_TYPES = { 0: 'NOTYPE', 1: 'OBJECT', 2: 'FUNC', 3: 'SECTION', 4: 'FILE', 5: 'COMMON', 6: 'TLS', 10: 'GNU_IFUNC' }
const BINDINGS = { 0: 'LOCAL', 1: 'GLOBAL', 2: 'WEAK', 10: 'GNU_UNIQUE' }

/* Header fields after e_ident: name and bytes; `W` is 4 or 8 bytes, depending on the class. */
const HEADER = [['e_type', 2], ['e_machine', 2], ['e_version', 4], ['e_entry', 'W'], ['e_phoff', 'W'], ['e_shoff', 'W'], ['e_flags', 4], ['e_ehsize', 2], ['e_phentsize', 2], ['e_phnum', 2], ['e_shentsize', 2], ['e_shnum', 2], ['e_shstrndx', 2]]
const align4 = value => (value + 3) & ~3

/** Reads an ELF file. As in the PE reader, `image` has the address functions for the code view. */
export function parseElf(b) {
  if (!isAscii(b, 0, '\x7fELF')) throw new FormatError('This is not an ELF file: the first four bytes are different')
  const bits = u8(b, 4) === 1 ? 32 : u8(b, 4) === 2 ? 64 : 0, little = u8(b, 5) === 1
  if (!bits || (!little && b[5] !== 2)) throw new FormatError('The ELF class or byte order has an unknown value')
  const wide = bits === 64, half = little ? u16 : be16, int = little ? u32 : be32, long = little ? u64 : be64
  const word = (at) => wide ? long(b, at) : BigInt(int(b, at)), W = wide ? 8 : 4
  const warnings = [], header = { class: b[4], data: b[5], abi: u8(b, 7) }, fields = []
  let position = 16
  for (const [name, width] of HEADER) {
    const size = width === 'W' ? W : width, value = width === 'W' ? word(position) : size === 2 ? half(b, position) : int(b, position)
    header[name] = value; fields.push({ group: 'ELF header', name, offset: position, size, value }); position += size
  }
  const attempt = (what, run, fallback) => { try { return run() } catch (error) { if (!(error instanceof FormatError)) throw error; warnings.push(`The ${what} could not be read completely: ${error.message}`); return fallback } }
  // Positions in the file fit in a Number. Anything larger points outside and becomes the end of the file.
  const place = value => value > BigInt(b.length) ? b.length : Number(value)
  let budget = CAPS.hashed
  const measure = data => { budget -= data.length; return budget < 0 ? { entropy: null, md5: null, sha256: null } : { entropy: entropy(data), md5: md5Hex(data), sha256: sha256Hex(data) } }

  /* Segments. */
  const segments = []
  attempt('program header table', () => {
    if (header.e_phnum > CAPS.segments) warnings.push(`Only the first ${CAPS.segments} of ${header.e_phnum} segments are read`)
    for (let i = 0; i < Math.min(header.e_phnum, CAPS.segments); i++) {
      const at = place(header.e_phoff) + i * header.e_phentsize
      need(b, at, wide ? 56 : 32, 'program header')
      const type = int(b, at), flags = int(b, wide ? at + 4 : at + 24), [offset, address, , fileSize, size] = [0, 1, 2, 3, 4].map(n => word((wide ? at + 8 : at + 4) + n * W))
      segments.push({ index: i, type: SEGMENT_TYPES[type] ?? PROCESSOR_SEGMENTS[header.e_machine]?.[type] ?? `0x${type.toString(16)}`, flags: `${flags & 4 ? 'r' : '-'}${flags & 2 ? 'w' : '-'}${flags & 1 ? 'x' : '-'}`, offset: place(offset), address, fileSize: Math.min(place(fileSize), b.length - place(offset)), size, header: at })
    }
  })

  /* Sections. */
  const sections = []
  if (header.e_shoff) attempt('section header table', () => {
    const table = place(header.e_shoff), row = i => {
      const at = table + i * header.e_shentsize
      need(b, at, wide ? 64 : 40, 'section header')
      const [flags, address, offset, size] = [0, 1, 2, 3].map(n => word(at + 8 + n * W)), tail = at + 8 + 4 * W
      return { at, nameAt: int(b, at), type: int(b, at + 4), flags, address, offset, size, link: int(b, tail), info: int(b, tail + 4), entrySize: word(tail + 8 + W) }
    }
    // More than 65279 sections do not fit in the header; the real count is then in section 0. Such files are not read in full.
    const count = header.e_shnum
    if (count > CAPS.sections) warnings.push(`Only the first ${CAPS.sections} of ${count} sections are read`)
    const names = header.e_shstrndx < count ? row(header.e_shstrndx) : null
    for (let i = 0; i < Math.min(count, CAPS.sections); i++) {
      const item = row(i), offset = place(item.offset), empty = item.type === 8 || item.type === 0, size = empty ? 0 : Math.min(place(item.size), b.length - offset)
      const name = names ? cstring(b, place(names.offset) + item.nameAt, 256) : '', data = b.subarray(offset, offset + size)
      if (!empty && BigInt(size) < item.size) warnings.push(`Section ${name || i} should have ${item.size} bytes in the file, but only ${size} are present`)
      sections.push({ index: i, name, type: SECTION_TYPES[item.type] ?? PROCESSOR_SECTIONS[header.e_machine]?.[item.type] ?? `0x${item.type.toString(16)}`, typeId: item.type, address: item.address, virtualSize: item.size, offset, size, link: item.link, info: item.info, entrySize: item.entrySize, flags: `${item.flags & 2n ? 'r' : '-'}${item.flags & 1n ? 'w' : '-'}${item.flags & 4n ? 'x' : '-'}`, header: item.at, ...measure(data) })
    }
  })

  /* Addresses. A relocatable file (.o, .ko) has none yet, so its code is addressed by file offset. */
  const relocatable = header.e_type === 1, loads = segments.filter(item => item.type === 'LOAD')
  const base = relocatable || header.e_type !== 2 || !loads.length ? 0n : loads.reduce((low, item) => item.address < low ? item.address : low, loads[0].address) & ~0xfffn
  const rvaOfAddress = address => { const rva = BigInt(address) - base; return rva >= 0n && rva < 0x20000000000000n ? Number(rva) : null }
  const mapped = loads.map(item => ({ rva: rvaOfAddress(item.address), offset: item.offset, size: item.fileSize, memory: Number(item.size < 0x20000000000000n ? item.size : 0n), writable: item.flags[1] === 'w' })).filter(item => item.rva !== null)
  for (const item of sections) item.rva = relocatable ? item.flags[0] === 'r' ? item.offset : null : item.flags[0] === 'r' ? rvaOfAddress(item.address) : null
  const offsetOf = rva => {
    if (relocatable) return rva < b.length ? rva : null
    const part = mapped.find(item => rva >= item.rva && rva < item.rva + item.size)
    return part ? rva - part.rva + part.offset : null
  }
  const rvaOf = offset => { if (relocatable) return offset; const part = mapped.find(item => offset >= item.offset && offset < item.offset + item.size); return part ? offset - part.offset + part.rva : null }
  const extentOf = item => relocatable ? item.size : Number(item.virtualSize < 0x20000000000000n ? item.virtualSize : 0n)
  const sectionAt = rva => sections.find(item => item.rva !== null && item.name !== '.tbss' && rva >= item.rva && rva < item.rva + extentOf(item)) ?? null

  /* Symbols, from the full table and from the table for dynamic linking. */
  const symbols = []
  for (const table of sections.filter(item => item.typeId === 2 || item.typeId === 11)) attempt(`symbol table ${table.name}`, () => {
    const entry = wide ? 24 : 16, count = Math.floor(table.size / entry), names = sections[table.link]
    if (count > CAPS.symbols) warnings.push(`Only the first ${CAPS.symbols} of ${count} symbols of ${table.name} are read`)
    for (let i = 1; i < Math.min(count, CAPS.symbols); i++) {
      const at = table.offset + i * entry, info = b[at + (wide ? 4 : 12)], index = half(b, at + (wide ? 6 : 14)), value = word(at + (wide ? 8 : 4)), size = word(at + (wide ? 16 : 8)), home = sections[index]
      const rva = relocatable ? home && index ? home.offset + place(value) : null : index ? rvaOfAddress(value) : null
      symbols.push({ table: table.name, name: names ? cstring(b, names.offset + int(b, at), 512) : '', type: SYMBOL_TYPES[info & 15] ?? String(info & 15), binding: BINDINGS[info >> 4] ?? String(info >> 4), section: index, defined: index !== 0, value, size: place(size), rva, offset: at })
    }
  })

  /* What the loader needs: interpreter, libraries and search paths. */
  const interpreterSegment = segments.find(item => item.type === 'INTERP'), interpreter = interpreterSegment ? cstring(b, interpreterSegment.offset, interpreterSegment.fileSize) : null
  const libraries = [], paths = []
  let soname = null
  const dynamic = segments.find(item => item.type === 'DYNAMIC')
  if (dynamic) attempt('dynamic section', () => {
    const entries = []
    for (let i = 0; i < CAPS.dynamic && (i + 1) * 2 * W <= dynamic.fileSize; i++) { const tag = word(dynamic.offset + i * 2 * W), value = word(dynamic.offset + i * 2 * W + W); if (!tag) break; entries.push([Number(tag), value]) }
    const table = entries.find(([tag]) => tag === 5), start = table ? offsetOf(rvaOfAddress(table[1]) ?? -1) : null
    if (start === null) return
    const string = value => cstring(b, Math.min(b.length, start + place(value)), 1024)
    for (const [tag, value] of entries) { if (tag === 1) libraries.push({ name: string(value), offset: Math.min(b.length, start + place(value)) }); else if (tag === 14) soname = string(value); else if (tag === 15 || tag === 29) paths.push(string(value)) }
  })

  /* Notes: the build ID is a hash of the linked file, made by the linker. */
  let buildId = null, goBuildId = null, kernel = null
  const noteAreas = segments.some(item => item.type === 'NOTE') ? segments.filter(item => item.type === 'NOTE').map(item => [item.offset, item.fileSize]) : sections.filter(item => item.typeId === 7).map(item => [item.offset, item.size])
  for (const [start, size] of noteAreas) attempt('note area', () => {
    for (let at = start, i = 0; at + 12 <= start + size && i < CAPS.notes; i++) {
      const nameSize = int(b, at), contentSize = int(b, at + 4), type = int(b, at + 8), name = cstring(b, at + 12, Math.min(nameSize, 64)), content = at + 12 + align4(nameSize)
      const data = slice(b, content, contentSize, 'note')
      if (name === 'GNU' && type === 3) buildId = hex(data.subarray(0, 64))
      else if (name === 'GNU' && type === 1 && contentSize >= 16) kernel = `${int(b, content + 4)}.${int(b, content + 8)}.${int(b, content + 12)}`
      else if (name === 'Go' && type === 4) goBuildId = text(data.subarray(0, 200))
      at = content + align4(contentSize)
    }
  })
  const commentSection = sections.find(item => item.name === '.comment'), comment = commentSection ? [...new Set(latin1(b.subarray(commentSection.offset, commentSection.offset + Math.min(commentSection.size, 4096))).split('\0').filter(Boolean))] : []

  let end = Math.min(b.length, header.e_ehsize)
  for (const [offset, size] of [[place(header.e_phoff), header.e_phnum * header.e_phentsize], [place(header.e_shoff), header.e_shnum * header.e_shentsize], ...segments.map(item => [item.offset, item.fileSize]), ...sections.map(item => [item.offset, item.size])]) if (offset + size <= b.length) end = Math.max(end, offset + size)
  const overlay = end < b.length ? [{ offset: end, size: b.length - end, ...measure(b.subarray(end)) }] : []
  if (budget < 0) warnings.push('Some parts have no hash because the file repeats large areas')

  const machine = MACHINES[header.e_machine] ?? `0x${header.e_machine.toString(16)}`, dynamicSymbols = symbols.filter(item => item.table === '.dynsym')
  return {
    format: 'elf', bits, order: little ? 'little' : 'big', machine, type: TYPES[header.e_type] ?? `0x${header.e_type.toString(16)}`, abi: SYSTEMS[header.abi] ?? String(header.abi), header, fields, segments, sections, symbols, interpreter, libraries, paths, soname, buildId, goBuildId, kernel, comment, overlay, warnings,
    imports: dynamicSymbols.filter(item => !item.defined && item.name), exports: dynamicSymbols.filter(item => item.defined && item.binding !== 'LOCAL' && item.name && item.type !== 'SECTION'),
    stripped: !sections.some(item => item.typeId === 2),
    image: { bytes: b, bits, machine, base, entry: header.e_entry ? relocatable ? null : rvaOfAddress(header.e_entry) : null, sections, sectionAt, offsetOf, rvaOf, regions: relocatable ? sections.filter(item => item.flags[0] === 'r').map(item => ({ rva: item.offset, size: item.size, offset: item.offset, fileSize: item.size, writable: item.flags[1] === 'w' })) : mapped.map(item => ({ rva: item.rva, size: Math.max(item.memory, item.size), offset: item.offset, fileSize: item.size, writable: item.writable })) },
  }
}
