/**
 * VMware virtual disks in one hosted sparse file ("KDMV", VMware Virtual Disk Format 5.0): Workstation, Fusion, VirtualBox and
 * qemu-img. The disk is cut into grains (usually 64 KiB). A grain directory points to grain tables, which say where each
 * grain is stored. A snapshot delta uses the same layout, but a grain it does not list still lives in the parent disk.
 *
 * Reported, not decoded: compressed (streamOptimized) and encrypted disks. Flat extents, a separate descriptor file and ESXi
 * deltas (COWD, SEsparse) have other signatures.
 */
import { FormatError, latin1, n64, need, u16, u32 } from '../bytes.js'
import { LIMITS } from '../limits.js'
import { addRun, byteText, countText, joinRuns, rangeText } from './images-media.js'

const SECTOR = 512, NO_PARENT = 'ffffffff', ZEROED = 1
const NEWLINE_TEST = 1, REDUNDANT = 2, ZEROED_GRAINS = 4, COMPRESSED = 0x10000, MARKERS = 0x20000

/** The embedded text descriptor: `key = value` lines and one line per extent. Keys are compared without case. */
export function readDescriptor(bytes) {
  const end = bytes.indexOf(0), raw = end < 0 ? bytes : bytes.subarray(0, end), fields = new Map(), extents = []
  let value
  try { value = new TextDecoder('utf-8', { fatal: true }).decode(raw) } catch { value = latin1(raw) }
  for (const line of value.split(/\r?\n/)) {
    const extent = /^\s*(RW|RDONLY|NOACCESS)\s+(\d+)\s+([A-Z]+)(?:\s+"([^"]*)")?(?:\s+(\d+))?/i.exec(line), pair = /^\s*([\w.:-]+)\s*=\s*(.*?)\s*$/.exec(line)
    if (extent) extents.push({ access: extent[1].toUpperCase(), sectors: Number(extent[2]), type: extent[3].toUpperCase(), name: extent[4] ?? '' })
    else if (pair && !line.trimStart().startsWith('#')) fields.set(pair[1].toLowerCase(), pair[2].replace(/^"(.*)"$/, '$1'))
  }
  return { fields, extents, get: key => fields.get(key.toLowerCase()) || null }
}

function readHeader(b) {
  need(b, 0, SECTOR, 'The VMDK header')
  const flags = u32(b, 8)
  return { version: u32(b, 4), flags, capacity: n64(b, 12, 'disk capacity'), grain: n64(b, 20, 'grain size'), descriptorAt: n64(b, 28, 'descriptor offset'), descriptorSize: n64(b, 36, 'descriptor size'), perTable: u32(b, 44), unclean: b[72] !== 0, newlines: !(flags & NEWLINE_TEST) || (b[73] === 10 && b[74] === 32 && b[75] === 13 && b[76] === 10), compression: u16(b, 77) }
}

/**
 * Where each grain is stored, as sector numbers (0: not in this file). The directory and its tables exist twice; an entry that
 * cannot be right in the first copy is taken from the second one.
 */
function readGrainTables(b, header, grains, warnings) {
  const { perTable, flags } = header, tables = Math.ceil(grains / perTable), copies = []
  for (const [name, field] of [['grain directory', 56], ['redundant grain directory', 48]]) {
    if (field === 48 && !(flags & REDUNDANT)) continue
    let at = -1
    try { at = n64(b, field) * SECTOR } catch (error) { if (!(error instanceof FormatError)) throw error }
    if (at < SECTOR || at + tables * 4 > b.length) warnings.push(`The ${name} lies outside the file`)
    else copies.push({ name, directory: at })
  }
  if (!copies.length) throw new FormatError('The grain directory of this VMDK lies outside the file, so no grain can be located')
  const table = (copy, index) => { const at = u32(b, copy.directory + index * 4) * SECTOR; return at >= SECTOR && at + perTable * 4 <= b.length ? at : null }
  const entries = new Uint32Array(grains), lost = [], different = []
  for (let index = 0; index < tables; index++) {
    const starts = copies.map(copy => table(copy, index)), at = starts.find(start => start !== null), first = index * perTable, count = Math.min(perTable, grains - first)
    if (at === undefined) { lost.push(index); continue }
    if (starts.includes(null)) warnings.push(`Grain table ${index} of the ${copies[starts.indexOf(null)].name} lies outside the file; its copy was used`)
    for (let i = 0; i < count; i++) {
      entries[first + i] = u32(b, at + i * 4)
      if (starts.length > 1 && !starts.includes(null) && entries[first + i] !== u32(b, starts[1] + i * 4)) different.push(first + i)
    }
  }
  if (different.length) warnings.push(`The two copies of the grain tables disagree on ${countText(different.length, 'grain')} (first: grain ${different[0]}). The first copy was used`)
  if (lost.length) warnings.push(`${countText(lost.length, 'grain table')} cannot be read, so nothing is known about ${countText(lost.length * perTable, 'grain')}`)
  return { entries, lost: new Set(lost) }
}

/** Decodes a sparse VMDK into the shared image shape. Grains that only the parent disk holds become `parent` runs. */
export function readVmdk(b) {
  const header = readHeader(b), warnings = [], { capacity, grain, perTable } = header, size = capacity * SECTOR
  const inside = header.descriptorAt > 0 && header.descriptorSize > 0 && header.descriptorAt * SECTOR < b.length
  const descriptor = readDescriptor(inside ? b.subarray(header.descriptorAt * SECTOR, Math.min(b.length, (header.descriptorAt + header.descriptorSize) * SECTOR)) : new Uint8Array(0))
  const parentId = descriptor.get('parentCID')?.toLowerCase().padStart(8, '0') ?? null, parentName = descriptor.get('parentFileNameHint')
  const delta = Boolean(parentName || (parentId && parentId !== NO_PARENT)), id = descriptor.get('CID')?.toLowerCase().padStart(8, '0') ?? null
  const parent = delta ? { id: parentId === NO_PARENT ? null : parentId, name: parentName } : null
  const locked = [...descriptor.fields.keys()].some(key => key.startsWith('encryption.')) || /crypt/i.test(descriptor.get('ddb.iofilters') ?? ''), packed = Boolean(header.flags & (COMPRESSED | MARKERS)) || header.compression !== 0

  // Options that change how grains are stored come first: reading on would turn packed or encrypted bytes into "data".
  let problem = null
  if (locked) problem = 'This virtual disk is encrypted. Its grains cannot be read without the key, so they are not decoded'
  else if (packed) problem = 'This virtual disk stores compressed grains (stream-optimized). This parser does not support that variant, so nothing is decoded. Convert the disk to monolithicSparse or raw first'
  else if (header.version < 1 || header.version > 3) problem = `Version ${header.version} of the sparse VMDK format is not supported, so nothing is decoded`
  else if (grain < 1 || grain > 1 << 16 || grain & (grain - 1) || perTable < 1 || perTable > 1 << 16) problem = `The header describes grains of ${grain} sectors and ${perTable} entries per grain table, which is not possible`
  else if (size > LIMITS.inflatedBytes) problem = `The disk holds ${byteText(size)}; this workbench decodes at most ${byteText(LIMITS.inflatedBytes)}`
  else if (!capacity) problem = 'The header gives this disk a capacity of 0 sectors'
  if (problem) warnings.push(problem)
  if (header.flags & ~(NEWLINE_TEST | REDUNDANT | ZEROED_GRAINS | COMPRESSED | MARKERS)) warnings.push(`The header sets unknown flags (0x${header.flags.toString(16)})`)
  if (!header.newlines) warnings.push('The line-end test bytes in the header are changed: the file was probably copied in text mode and is damaged')
  if (header.unclean) warnings.push('The disk was not closed cleanly: the virtual machine was running or crashed, so its last writes may be missing')
  if (!inside) warnings.push('This extent has no descriptor. It belongs to a disk that is split over several files, so nothing says whether missing grains are empty or belong to a parent')
  if (delta && !parent.id) warnings.push('The descriptor names a parent file but no parent content ID')
  if (descriptor.extents.length > 1) warnings.push(`The disk is split into ${descriptor.extents.length} extents; this file holds only one of them`)
  if (inside && descriptor.extents.length === 1 && descriptor.extents[0].sectors !== capacity) warnings.push(`The descriptor lists ${countText(descriptor.extents[0].sectors, 'sector')}, the header ${capacity}`)

  const grainSize = grain * SECTOR, grains = problem ? 0 : Math.ceil(capacity / grain), missing = !inside ? 'unknown' : delta ? 'parent' : 'zero'
  const media = problem ? null : new Uint8Array(size), runs = [], damaged = [], count = { stored: 0, zeroed: 0, unlisted: 0 }
  if (media) {
    const { entries, lost } = readGrainTables(b, header, grains, warnings), minimum = Math.max(1, inside ? header.descriptorAt + header.descriptorSize : 1)
    for (let index = 0; index < grains; index++) {
      const offset = index * grainSize, length = Math.min(grainSize, size - offset), entry = entries[index], at = entry * SECTOR
      if (lost.has(Math.floor(index / perTable))) addRun(runs, offset, length, 'unknown')
      else if (entry === 0) { count.unlisted++; addRun(runs, offset, length, missing) }
      else if (entry === ZEROED && header.flags & ZEROED_GRAINS) { count.zeroed++; addRun(runs, offset, length, 'zero') }
      else {
        const problem = entry < minimum ? 'its table entry points into the header' : at >= b.length ? 'it lies beyond the end of the file' : at + length > b.length ? `only ${b.length - at} of ${length} bytes are in the file` : null
        count.stored++
        if (entry >= minimum && at < b.length) media.set(b.subarray(at, Math.min(at + length, b.length)), offset)
        if (problem) damaged.push({ index, offset, length, sector: offset / SECTOR, sectors: length / SECTOR, fileOffset: at, storedBytes: Math.max(0, Math.min(length, b.length - at)), compressed: false, problem, kept: entry >= minimum && at < b.length })
        addRun(runs, offset, length, problem ? 'damaged' : 'stored', at)
      }
    }
  }
  if (damaged.length) warnings.push(`${damaged.length} of ${countText(count.stored, 'stored grain')} cannot be read completely (first: grain ${damaged[0].index}, ${damaged[0].problem}). Missing bytes read as zero`)
  const away = joinRuns(runs.filter(run => run.source === 'parent')), unlisted = away.reduce((sum, run) => sum + run.length, 0)
  if (away.length) warnings.push(`This is a snapshot delta. ${byteText(unlisted)} of ${byteText(size)} are only in the parent ${parent.name ? `"${parent.name}"` : 'disk'} and read as zero here (${rangeText(away, SECTOR)}). Overlay the delta on its parent to see the whole disk`)

  const field = key => descriptor.get(key), geometry = ['cylinders', 'heads', 'sectors'].map(key => field(`ddb.geometry.${key}`))
  return {
    format: 'vmdk', label: delta ? 'VMware snapshot delta (sparse VMDK)' : 'VMware virtual disk (sparse VMDK)', media, complete: Boolean(media), size, sectorSize: SECTOR, unit: { name: 'grain', size: grainSize, count: grains }, damaged, stored: null, runs, warnings, problem, id, parent,
    sections: [{ name: 'header', offset: 0, size: SECTOR }, ...(inside ? [{ name: 'descriptor', offset: header.descriptorAt * SECTOR, size: header.descriptorSize * SECTOR }] : [])],
    info: {
      'Disk type': field('createType'), 'Snapshot delta': delta ? 'yes' : 'no', 'Media size': size, 'Sector size': SECTOR, 'Grain size': grainSize,
      ...(media ? { 'Grains in this file': count.stored, ...(header.flags & ZEROED_GRAINS ? { 'Grains marked as zero': count.zeroed } : {}), [delta ? 'Grains only in the parent' : 'Grains never written']: count.unlisted, 'Damaged grains': damaged.length || null } : {}),
      'Content ID (CID)': id, 'Parent content ID': parentId === NO_PARENT ? 'none' : parentId, 'Parent file': parentName, 'Parent ranges': away.length ? rangeText(away, SECTOR) : null,
      'Format version': header.version, 'Closed cleanly': header.unclean ? 'no' : 'yes', 'Adapter type': field('ddb.adapterType'), 'Virtual hardware version': field('ddb.virtualHWVersion'), Geometry: geometry.every(Boolean) ? `${geometry[0]} cylinders, ${geometry[1]} heads, ${geometry[2]} sectors` : null,
      'Disk UUID': field('ddb.uuid'), 'Long content ID': field('ddb.longContentID'), 'Descriptor encoding': field('encoding'), 'Extent file': descriptor.extents.map(extent => extent.name).join(', ') || null,
    },
  }
}
