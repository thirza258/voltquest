/**
 * U-Boot: legacy images (`mkimage` without a FIT file) and environment areas (`saveenv`, `mkenvimage`).
 *
 * An image header names the payload and holds two CRCs, one for itself and one for the payload. The payload is unpacked when it
 * is stored plainly or with gzip, and handed to the next opener, so a root filesystem in it can be browsed. Other
 * compressions are named, not unpacked. FIT images (flattened device trees) are not supported.
 */
import { FormatError, be32, cstring, need, text, u32 } from '../bytes.js'
import { crc32 } from '../checksum.js'
import { gunzip } from '../inflate.js'
import { fromUnix } from '../time.js'

const MAGIC = 0x27051956, HEADER = 64
const OS = ['', 'OpenBSD', 'NetBSD', 'FreeBSD', '4.4BSD', 'Linux', 'SVR4', 'Esix', 'Solaris', 'Irix', 'SCO', 'Dell', 'NCR', 'LynxOS', 'VxWorks', 'pSOS', 'QNX', 'U-Boot', 'RTEMS', 'ARTOS', 'Unity OS', 'INTEGRITY', 'OSE', 'Plan 9', 'OpenRTOS', 'Arm Trusted Firmware', 'Trusted Execution Environment', 'RISC-V OpenSBI', 'EFI', 'ELF']
const ARCH = ['', 'Alpha', 'ARM', 'x86', 'IA64', 'MIPS', 'MIPS64', 'PowerPC', 'S390', 'SuperH', 'SPARC', 'SPARC64', 'M68K', 'Nios', 'MicroBlaze', 'Nios II', 'Blackfin', 'AVR32', 'ST200', 'Sandbox', 'NDS32', 'OpenRISC', 'ARM64', 'ARC', 'x86_64', 'Xtensa', 'RISC-V']
const TYPE = { 1: 'standalone program', 2: 'kernel', 3: 'RAM disk', 4: 'multi-file image', 5: 'firmware', 6: 'script', 7: 'filesystem', 8: 'flat device tree', 14: 'kernel without a fixed load address' }
const COMPRESSION = ['none', 'gzip', 'bzip2', 'lzma', 'lzo', 'lz4', 'zstd']
const named = (table, code) => table[code] || `code ${code}`
const at0 = value => `0x${value.toString(16).padStart(8, '0')}`

export function parseUimage(b) {
  need(b, 0, HEADER, 'U-Boot image header')
  if (be32(b, 0) !== MAGIC) throw new FormatError('This is not a U-Boot image: the magic number 27051956 is missing')
  const header = b.slice(0, HEADER), warnings = []
  header.fill(0, 4, 8) // the header CRC is computed with its own field set to zero
  const size = be32(b, 12), stored = b.subarray(HEADER, HEADER + size)
  const image = {
    created: fromUnix(be32(b, 8)), size, load: be32(b, 16), entry: be32(b, 20), os: b[28], arch: b[29], type: b[30], compression: b[31], name: cstring(b, 32, 32), stored, warnings,
    headerCrc: { stored: be32(b, 4), computed: crc32(header) }, dataCrc: { stored: be32(b, 24), computed: crc32(stored) }, rest: Math.max(0, b.length - HEADER - size),
  }
  image.headerCrc.ok = image.headerCrc.stored === image.headerCrc.computed
  image.dataCrc.ok = stored.length === size && image.dataCrc.stored === image.dataCrc.computed
  if (!image.headerCrc.ok) warnings.push('The header CRC does not match: the header was changed or damaged, so none of its fields can be relied on')
  if (stored.length < size) warnings.push(`The header announces ${size} bytes of payload; only ${stored.length} are here`)
  else if (!image.dataCrc.ok) warnings.push('The payload CRC does not match: the payload was changed or damaged')
  return image
}

/** The parts of a payload: one, or for multi-file images and scripts a list of lengths that ends in zero, then the parts on 4-byte borders. */
function partsOf(image) {
  if (image.type !== 4 && image.type !== 6) return [image.stored]
  const sizes = []
  let at = 0
  while (at + 4 <= image.stored.length && be32(image.stored, at) && sizes.length < 64) { sizes.push(be32(image.stored, at)); at += 4 }
  at += 4
  const parts = []
  for (const size of sizes) {
    if (at + size > image.stored.length) { image.warnings.push('A part of this image reaches beyond the payload, so the rest was not read'); break }
    parts.push(image.stored.subarray(at, at + size)); at += size + (-size & 3)
  }
  return parts
}

export function openUimage(b, name, { open = () => null } = {}) {
  const image = parseUimage(b), warnings = image.warnings, entries = [], times = image.created ? { created: { ...image.created, source: 'U-Boot image header, Unix seconds' } } : {}
  let inside = null
  partsOf(image).forEach((stored, index, all) => {
    let data = stored, packing = named(COMPRESSION, image.compression), nested = null
    // Only the header says how a payload is packed, but root filesystems are often packed without saying so.
    if (image.compression === 1 && stored.length) {
      try { const inner = gunzip(stored); data = inner.data; if (inner.checksumOk === false) warnings.push('The gzip CRC of the payload does not match') } catch (error) { warnings.push(`The payload could not be unpacked: ${error.message}`); packing = 'gzip, damaged' }
    } else if (image.compression) warnings.push(`The payload is packed with ${packing}, which this workbench does not unpack`)
    try { nested = image.compression > 1 ? null : open(data, image.name || name) } catch (error) { warnings.push(`The content of the payload could not be read: ${error.message}`) }
    const suffix = all.length > 1 ? `-${index + 1}` : ''
    if (nested) {
      const top = all.length > 1 ? `/part${suffix}` : ''
      for (const entry of nested.entries) entries.push(top ? { ...entry, path: `${top}${entry.path}` } : entry)
      warnings.push(...(nested.warnings ?? []))
      inside ??= nested
    }
    entries.push({ path: `/$Payload${suffix}`, dir: false, size: data.length, times, content: image.compression === 1 && data !== stored ? 'payload, unpacked' : `payload as stored${image.compression ? ` (${packing})` : ''}`, read: () => data.slice() })
  })
  const check = ({ ok }) => (ok ? 'matches' : 'does not match')
  return {
    label: inside ? `U-Boot image: ${inside.label}` : 'U-Boot image', entries, warnings, extra: { uimage: image },
    info: {
      'Image name': image.name, Created: image.created ? `${image.created.iso} (the change time of the packed file or SOURCE_DATE_EPOCH, as mkimage stored it)` : 'not stored', 'Operating system': named(OS, image.os), Architecture: named(ARCH, image.arch), 'Image type': named(TYPE, image.type),
      Compression: named(COMPRESSION, image.compression), 'Load address': at0(image.load), 'Entry point': at0(image.entry), 'Payload size': image.size, 'Header CRC': check(image.headerCrc), 'Payload CRC': check(image.dataCrc),
      ...(image.rest ? { 'Data behind the image': `${image.rest} bytes` } : {}), ...(inside?.info ?? {}),
    },
  }
}

/** One environment copy in `b`: its layout is recognised by the CRC, because nothing in the area names its own size. */
function envCopy(b, sizes) {
  for (const size of sizes) {
    for (const data of [4, 5]) { // with 5 there is a flags byte behind the CRC: one copy of a redundant pair
      const crc = crc32(b.subarray(data, size))
      const order = crc === u32(b, 0) ? 'little-endian' : crc === be32(b, 0) ? 'big-endian' : null
      if (order) return { size, data, order, flags: data === 5 ? b[4] : null }
    }
  }
  return null
}
const plausible = (b, at) => /^[\x21-\x3c\x3e-\x7e]{1,64}=/.test(String.fromCharCode(...b.subarray(at, at + 65)))
/** Whether `b` starts with a U-Boot environment: a CRC that fits and a first variable. An area without variables is not recognised. */
export function isUbootEnv(b) {
  if (b.length < 16 || b.length > 1 << 20 || !(plausible(b, 4) || plausible(b, 5))) return false
  return Boolean(envCopy(b, candidateSizes(b.length)))
}
/** The whole input first, then powers of two from large to small. */
const candidateSizes = length => [length, ...Array.from({ length: 11 }, (_, n) => 1048576 >> n).filter(size => size < length)]

function variables(b, copy, base) {
  const out = []
  for (let at = copy.data; at < copy.size && b[at];) {
    let end = at
    while (end < copy.size && b[end]) end++
    const line = text(b.subarray(at, end)), split = line.indexOf('=')
    out.push({ name: split < 0 ? line : line.slice(0, split), value: split < 0 ? '' : line.slice(split + 1), at: base + at, broken: split < 0 || end === copy.size })
    at = end + 1
  }
  return out
}

/**
 * Variables of an environment area. A device with a redundant environment writes the two copies in turn, so the other copy
 * still holds the variables from before the last `saveenv`.
 */
export function ubootEnvReader(b) {
  need(b, 0, 16, 'U-Boot environment')
  const sizes = candidateSizes(b.length), first = envCopy(b, sizes), warnings = [], copies = first ? [{ ...first, base: 0 }] : []
  const DAMAGED = 'was damaged, or the device lost power while it was written'
  // The second copy of a redundant pair follows directly, or further back when erase blocks are larger than the area.
  if (!first || first.flags !== null) {
    for (const base of sizes.slice(1).reverse()) {
      const next = base < (first?.size ?? 0) ? null : envCopy(b.subarray(base), first ? [first.size] : [base, ...sizes.filter(size => size < base)])
      if (next?.flags == null) continue
      if (!first) { copies.push({ ...next, order: null, flags: b[4], base: 0 }); warnings.push(`The CRC of the first copy does not match, so U-Boot uses the second one. The first ${DAMAGED}`) }
      copies.push({ ...next, base })
      break
    }
  }
  if (first && first.flags !== null && copies.length === 1 && b.length >= 2 * first.size && plausible(b, first.size + 5)) {
    copies.push({ ...first, order: null, flags: b[first.size + 4], base: first.size })
    warnings.push(`The CRC of the second copy does not match, so U-Boot uses the first one. The second ${DAMAGED}`)
  }
  if (!copies.length) {
    if (!plausible(b, 4) && !plausible(b, 5)) throw new FormatError('No U-Boot environment: neither a valid CRC nor a variable was found')
    warnings.push('The CRC does not match for any usual size. U-Boot would ignore this area and use its built-in defaults, so these variables may be damaged or cut off')
    copies.push({ size: b.length, data: plausible(b, 4) ? 4 : 5, order: null, flags: null, base: 0 })
  }
  // The rule of env_check_redund(): a damaged copy loses, then the higher number wins, and 0 follows 255.
  const [x, y] = copies, wrapped = y && (x.flags === 255 && y.flags === 0), back = y && (y.flags === 255 && x.flags === 0)
  const active = y?.order && (!x.order || wrapped || (!back && y.flags > x.flags)) ? 1 : 0
  const lists = copies.map(copy => variables(b.subarray(copy.base), copy, copy.base)), current = new Map(lists[active].map(item => [item.name, item.value]))
  const rows = lists.flatMap((list, n) => list.map((item, index) => {
    const state = n === active ? (copies[n].order ? 'current' : 'unverified') : copies[n].order ? 'older copy' : 'damaged copy'
    const compared = n === active ? '' : !current.has(item.name) ? 'only in this copy' : current.get(item.name) === item.value ? 'same as current' : 'differs from current'
    return { id: `var/${n}-${index}`, stamp: null, kind: `environment (${state})`, text: `${item.name}=${item.value}${state === 'current' ? '' : ` (${state}${compared ? `, ${compared}` : ''})`}`, cells: { state, name: item.name, value: item.value, compared, offset: item.at } }
  }))
  if (lists.some(list => list.some(item => item.broken))) warnings.push('At least one text in the area is not a complete name=value pair')
  const copy = copies[active]
  return {
    title: 'U-Boot environment', columns: ['state', 'name', 'value', ...(copies.length > 1 ? ['compared'] : []), 'offset'], rows, warnings,
    info: { 'Area size': copy.size, CRC: copy.order ? `matches (${copy.order})` : 'does not match', Layout: copies.length > 1 ? `redundant: copy ${active + 1} is in force (numbers ${copies.map(item => item.flags).join(' and ')})` : copy.flags !== null ? `one copy of a redundant pair, number ${copy.flags}` : 'single', Times: 'none: the environment stores no times' },
  }
}
