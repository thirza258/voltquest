/**
 * Windows shell links (MS-SHLLINK) and the shell items inside them. A shortcut keeps a copy of what Windows knew about
 * its target when the shortcut was last written: times, size, volume serial number, and the computer that held it.
 * Item layouts follow the libfwsi documentation, because Microsoft does not document them.
 */
import { FormatError, cstring, cstring16, guid, i32, isAscii, latin1, need, slice, text16, u16, u32, u64 } from '../bytes.js'
import { fromFiletime } from '../time.js'
import { LIMITS } from '../limits.js'
import { folderName, fromShellDos, uuidDetails } from './windows-values.js'

const LINK_CLASS = '00021401-0000-0000-c000-000000000046'
const DRIVES = ['unknown', 'no root directory', 'removable drive', 'fixed disk', 'network drive', 'optical disc', 'RAM disk']
const ATTRIBUTES = [[0x1, 'read-only'], [0x2, 'hidden'], [0x4, 'system'], [0x10, 'directory'], [0x20, 'archive'], [0x80, 'normal'], [0x100, 'temporary'], [0x200, 'sparse'], [0x400, 'reparse point'], [0x800, 'compressed'], [0x1000, 'offline'], [0x2000, 'not indexed'], [0x4000, 'encrypted']]
export const attributeText = value => ATTRIBUTES.filter(([bit]) => value & bit).map(([, name]) => name).join(', ') || 'none'
/** Volume serial numbers are written as Windows prints them: 1A2B-3C4D. */
export const serialText = value => value.toString(16).toUpperCase().padStart(8, '0').replace(/^(.{4})/, '$1-')

/** NTFS file reference: a 48-bit record number and a 16-bit sequence number. */
export function fileReference(b, at) {
  const entry = u32(b, at) + u16(b, at + 4) * 0x100000000, sequence = u16(b, at + 6)
  return entry || sequence ? { entry, sequence } : null
}

/** Extension block 0xbeef0004 of a file entry: long name, creation and access time, and the NTFS file reference. */
function fileExtension(b, at, size) {
  const version = u16(b, at + 2), item = { created: fromShellDos(b, at + 8), accessed: fromShellDos(b, at + 12) }
  const stated = u16(b, at + 16), offset = stated >= 18 && stated < size ? stated : version >= 9 ? 46 : version >= 8 ? 42 : version >= 7 ? 38 : 20
  if (offset < size) item.name = cstring16(b, at + offset, size - offset)
  if (version >= 7 && size >= 28) item.reference = fileReference(b, at + 20)
  return item
}
/** The last two bytes of an item point to its first extension block. */
function extensions(b, at, end, out) {
  const first = end - at > 4 ? u16(b, end - 2) : 0
  for (let block = at + first; first >= 4 && block + 8 <= end;) {
    const size = u16(b, block)
    if (size < 8 || block + size > end || u16(b, block + 6) !== 0xbeef) break
    if (u16(b, block + 4) === 0x0004 && size >= 20) { const { name, ...rest } = fileExtension(b, block, size); Object.assign(out, rest); if (name) { if (out.name && out.name !== name) out.shortName = out.name; out.name = name } }
    block += size
  }
  return out
}
function fileEntry(b, at, end) {
  const kind = b[at + 2], wide = Boolean(kind & 4), item = { kind: kind & 1 ? 'folder' : 'file' }
  if (end - at < 16) return { kind: 'file entry', name: '' }
  item.size = u32(b, at + 4); item.modified = fromShellDos(b, at + 8); item.attributes = u16(b, at + 12)
  item.name = wide ? cstring16(b, at + 14, end - at - 14) : cstring(b, at + 14, end - at - 14, latin1)
  return item
}

function shellItem(b, at, size) {
  const end = at + size, type = b[at + 2], group = type & 0x70
  if (size < 4) return { kind: 'unknown item', type, name: '' }
  if (type === 0x1f && size >= 20) { const id = guid(b, at + 4); return { kind: 'root folder', type, folder: id, name: folderName(id) || `{${id}}` } }
  // A user folder item wraps an ordinary file entry in a "CFSF" structure.
  if (size > 24 && isAscii(b, at + 6, 'CFSF')) return extensions(b, at, end, { type, ...fileEntry(b, at + 10, Math.min(end, at + 12 + u16(b, at + 10))) })
  if (group === 0x20) {
    if (type & 1) return { kind: 'volume', type, name: cstring(b, at + 3, Math.min(20, size - 3), latin1) }
    if (size >= 20) { const id = guid(b, at + 4); return { kind: 'folder object', type, folder: id, name: folderName(id) || `{${id}}` } }
  }
  if (group === 0x30) return extensions(b, at, end, { type, ...fileEntry(b, at, end) })
  if (group === 0x40 && size > 6) return { kind: 'network location', type, name: cstring(b, at + 5, size - 5, latin1) }
  if (type === 0x71 && size >= 30) { const id = guid(b, at + 14); return { kind: 'control panel item', type, folder: id, name: folderName(id) || `{${id}}` } }
  return extensions(b, at, end, { kind: 'unknown item', type, name: '' })
}
/** An item list ends with an empty item. Items that make no sense are kept as unknown, never dropped. */
export function shellItems(b, at, length) {
  const items = [], end = Math.min(b.length, at + length)
  while (at + 2 <= end && items.length < 256) {
    const size = u16(b, at)
    if (size === 0) { at += 2; break }
    if (size < 3 || at + size > end) { items.push({ kind: 'damaged item', type: b[at + 2] ?? 0, name: '' }); at = end; break }
    items.push(shellItem(b, at, size)); at += size
  }
  return { items, end: at }
}
/** The path the items spell out. */
export function itemPath(items) {
  const parts = items.map(item => item.name || `[${item.kind}]`)
  const drive = items.findIndex(item => item.kind === 'volume')
  return (drive >= 0 ? parts.slice(drive) : parts).join('\\').replace(/^([A-Za-z]:)\\\\/, '$1\\')
}

function linkInfo(b, at, warnings) {
  const size = u32(b, at)
  if (size < 4) return { size: 4 }
  need(b, at, size, 'link location information')
  if (size < 28) return { size }
  const header = u32(b, at + 4), flags = u32(b, at + 8), out = { size }
  const inside = (offset, from = 0) => offset > 0 && from + offset < size
  const narrow = offset => inside(offset) ? cstring(b, at + offset, size - offset, latin1) : ''
  const wide = offset => inside(offset) ? cstring16(b, at + offset, size - offset) : ''
  if (flags & 1) {
    const volume = u32(b, at + 12), base = at + volume
    if (inside(volume, 16)) {
      const length = Math.min(u32(b, base), size - volume), label = u32(b, base + 12)
      out.volume = { type: u32(b, base + 4), serial: u32(b, base + 8), label: '' }
      if (label === 0x14 && length > 20) { const at16 = u32(b, base + 16); if (at16 < length) out.volume.label = cstring16(b, base + at16, length - at16) } else if (label >= 16 && label < length) out.volume.label = cstring(b, base + label, length - label, latin1)
    } else warnings.push('The volume information of the link points outside its structure.')
    out.local = (header >= 36 && wide(u32(b, at + 28))) || narrow(u32(b, at + 16))
  }
  if (flags & 2) {
    const share = u32(b, at + 20), base = at + share
    if (inside(share, 20)) {
      const length = Math.min(u32(b, base), size - share), has = u32(b, base + 4), name = u32(b, base + 8), device = u32(b, base + 12)
      const read = (offset, wideAt) => { const w = name > 20 && wideAt + 4 <= length ? u32(b, base + wideAt) : 0; return w > 0 && w < length ? cstring16(b, base + w, length - w) : offset > 0 && offset < length ? cstring(b, base + offset, length - offset, latin1) : '' }
      out.network = { share: read(name, 20), device: has & 1 ? read(device, 24) : '' }
    } else warnings.push('The network information of the link points outside its structure.')
  }
  out.suffix = (header >= 36 && wide(u32(b, at + 32))) || narrow(u32(b, at + 24))
  return out
}

const BLOCKS = { 0xa0000001: 'environment', 0xa0000002: 'console settings', 0xa0000003: 'tracker', 0xa0000004: 'console code page', 0xa0000005: 'special folder', 0xa0000006: 'installer (Darwin) id', 0xa0000007: 'icon environment path', 0xa0000008: 'compatibility layer', 0xa0000009: 'property store', 0xa000000b: 'known folder', 0xa000000c: 'second item list' }
const joined = (base, rest) => !rest ? base : !base ? rest : `${base}${/\\$/.test(base) ? '' : '\\'}${rest}`

/** Parses one shell link that starts at `at`. `length` is the number of bytes it uses: jump lists store links back to back. */
export function parseLink(b, at = 0) {
  need(b, at, 76, 'shell link header')
  if (u32(b, at) !== 0x4c || guid(b, at + 4) !== LINK_CLASS) throw new FormatError('This is not a Windows shell link: the header or class id is wrong')
  const flags = u32(b, at + 20), warnings = [], link = {
    flags, attributes: u32(b, at + 24), created: fromFiletime(u64(b, at + 28)), accessed: fromFiletime(u64(b, at + 36)), modified: fromFiletime(u64(b, at + 44)),
    size: u32(b, at + 52), iconIndex: i32(b, at + 56), show: u32(b, at + 60), hotKey: u16(b, at + 64), items: [], info: null, strings: {}, blocks: [], tracker: null, warnings,
  }
  let next = at + 76
  if (flags & 1) { const size = u16(b, next); need(b, next + 2, size, 'link target item list'); link.items = shellItems(b, next + 2, size).items; next += 2 + size }
  if (flags & 2) { link.info = linkInfo(b, next, warnings); next += link.info.size }
  for (const [bit, name] of [[4, 'description'], [8, 'relativePath'], [16, 'workingDirectory'], [32, 'arguments'], [64, 'icon']]) {
    if (!(flags & bit)) continue
    const count = u16(b, next), bytes = flags & 0x80 ? count * 2 : count, raw = slice(b, next + 2, bytes, `link ${name}`)
    link.strings[name] = flags & 0x80 ? text16(raw) : latin1(raw); next += 2 + bytes
  }
  // The blocks end with a size below 4. A file that simply stops here is accepted, as Windows does.
  while (next + 4 <= b.length && link.blocks.length < 64) {
    const size = u32(b, next)
    if (size < 4) { next += 4; break }
    if (size < 8 || next + size > b.length) { warnings.push(`The extra data at offset ${next - at} is damaged (stated size ${size}).`); break }
    const signature = u32(b, next + 4), block = { signature, name: BLOCKS[signature] ?? `block 0x${signature.toString(16)}`, size }
    if ((signature === 0xa0000001 || signature === 0xa0000007) && size >= 788) block.value = cstring16(b, next + 268, 520) || cstring(b, next + 8, 260, latin1)
    if (signature === 0xa0000003 && size >= 96) link.tracker = { machine: cstring(b, next + 16, 16, latin1), volume: uuidDetails(b, next + 32), file: uuidDetails(b, next + 48), birthVolume: uuidDetails(b, next + 64), birthFile: uuidDetails(b, next + 80) }
    if (signature === 0xa000000b && size >= 28) { const id = guid(b, next + 8); block.value = folderName(id) || `{${id}}` }
    link.blocks.push(block); next += size
  }
  link.length = Math.min(next, b.length) - at
  const { info } = link, env = link.blocks.find(block => block.signature === 0xa0000001)?.value
  link.target = joined(info?.local || info?.network?.share || '', info?.suffix) || (link.items.length ? itemPath(link.items) : '') || env || link.strings.relativePath || ''
  return link
}

function hotKeyText(value) {
  const key = value & 0xff, name = key >= 0x70 && key <= 0x87 ? `F${key - 0x6f}` : key >= 0x30 && key <= 0x5a ? String.fromCharCode(key) : `key 0x${key.toString(16)}`
  return [...[[2, 'Ctrl'], [4, 'Alt'], [1, 'Shift']].filter(([bit]) => (value >> 8) & bit).map(([, label]) => label), name].join('+')
}
/** Windows may take the time inside an object id from the last start of the computer, so it is a lower limit, not the moment. */
const macNote = value => value.mac ? `Holds the network address ${value.mac}${value.random ? ' (random, not a network card)' : value.local ? ' (locally administered)' : ''} and a time; the id was given at that time or later` : 'This id holds no time and no network address'

/** Rows of one link: every stored fact is one row, and every stored time is a row with a stamp. */
export function linkRows(link, { prefix = '', what = 'Shortcut' } = {}) {
  const rows = [], target = link.target || 'unknown target'
  const add = (id, field, value, note = '', stamp = null, text = null) => rows.push({ id: `${prefix}${id}`, cells: { Field: field, Value: String(value), Note: note }, stamp, kind: field, text: text ?? `${what}: ${field.toLowerCase()} ${value}` })
  add('target', 'Target', target, what === 'Shortcut' ? '' : what, null, `${what} points to ${target}`)
  for (const [key, label] of [['created', 'Target created'], ['accessed', 'Target accessed'], ['modified', 'Target modified']]) {
    if (link[key]) add(`time/${key}`, label, link[key].iso, 'Time of the target file, copied when the link was last updated', link[key], `${label} (stored in ${what.toLowerCase()}): ${target}`)
  }
  add('target/size', 'Target size', link.size, 'Lower 32 bits of the size in bytes')
  add('target/attributes', 'Target attributes', attributeText(link.attributes), `0x${link.attributes.toString(16)}`)
  if (link.info?.volume) {
    const { type, serial, label } = link.info.volume
    add('volume/type', 'Volume type', DRIVES[type] ?? `type ${type}`); add('volume/serial', 'Volume serial number', serialText(serial), 'Set when the volume was formatted'); add('volume/label', 'Volume label', label || '(no label)')
  }
  if (link.info?.network) { add('network/share', 'Network share', link.info.network.share); if (link.info.network.device) add('network/device', 'Network drive letter', link.info.network.device) }
  for (const [key, id, label] of [['description', 'description', 'Description'], ['relativePath', 'relative-path', 'Relative path'], ['workingDirectory', 'working-directory', 'Working directory'], ['arguments', 'arguments', 'Command line arguments'], ['icon', 'icon', 'Icon location']]) if (link.strings[key] !== undefined) add(`string/${id}`, label, link.strings[key])
  if (link.hotKey) add('hot-key', 'Hot key', hotKeyText(link.hotKey))
  link.items.forEach((item, index) => {
    const id = `item/${index + 1}`, name = item.name || '(no name)', details = [item.kind, item.shortName && `short name ${item.shortName}`, item.size ? `${item.size} bytes` : '', item.reference && `MFT record ${item.reference.entry}, sequence ${item.reference.sequence}`].filter(Boolean).join(', ')
    add(id, `Item ${index + 1}`, name, details, item.modified ?? null, item.modified ? `Path part ${name}: modified time stored in ${what.toLowerCase()}` : `Path part ${index + 1} of ${what.toLowerCase()}: ${name} (${item.kind})`)
    for (const key of ['created', 'accessed']) if (item[key]) add(`${id}/${key}`, `Item ${index + 1} ${key}`, item[key].iso, `${name}; stored in 2 second steps`, item[key], `Path part ${name}: ${key} time stored in ${what.toLowerCase()}`)
  })
  if (link.tracker) {
    const { tracker } = link
    add('tracker/machine', 'Computer name', tracker.machine, 'Computer that held the target when the link was made or last resolved')
    for (const [key, id, label] of [['volume', 'volume', 'Volume id'], ['file', 'file', 'File id'], ['birthVolume', 'birth-volume', 'Birth volume id'], ['birthFile', 'birth-file', 'Birth file id']]) {
      const value = tracker[key]
      add(`tracker/${id}`, label, `{${value.text}}`, macNote(value), value.stamp, value.stamp ? `${label} of ${target}: given at this time or later${value.mac ? `, on the computer with network address ${value.mac}` : ''}` : null)
    }
  }
  link.blocks.forEach((block, index) => { if (block.signature !== 0xa0000003) add(`block/${index + 1}`, `Extra data: ${block.name}`, block.value ?? `${block.size} bytes`, block.value === undefined ? 'Present, but its content is not decoded here' : '') })
  return rows
}

export function readLink(bytes) {
  const link = parseLink(bytes), warnings = [...link.warnings], extra = bytes.length - link.length
  if (extra > 0) warnings.push(`${extra} bytes follow the end of the link. Windows ignores them, and hidden data can be stored there.`)
  if (link.size === 0 && !link.created && !link.modified) warnings.push('The link stores no size and no times for its target. That is normal for folders of the shell and for links to devices or web pages.')
  return {
    title: 'Windows shortcut', info: { Target: link.target, Arguments: link.strings.arguments ?? '', Computer: link.tracker?.machine ?? '', 'Volume serial number': link.info?.volume ? serialText(link.info.volume.serial) : '', 'Size of the link': link.length },
    columns: ['Field', 'Value', 'Note'], rows: linkRows(link).slice(0, LIMITS.rows), warnings,
  }
}

const LINK_GUID = '00021401-0000-0000-c000-000000000046', FOOTER = 0xbabffbab
/** customDestinations-ms: categories of links that a program pinned or offered itself. Entries carry no size, so each link is parsed to find the next. */
export function readCustomDestinations(bytes) {
  need(bytes, 0, 12, 'jump list header')
  const version = u32(bytes, 0), categories = u32(bytes, 4), rows = [], warnings = []
  if (version !== 2) throw new FormatError(`This is not a custom jump list this reader knows: version ${version}`)
  let at = 12, entry = 0, category = 0
  while (category < categories && at + 4 <= bytes.length) {
    const type = u32(bytes, at); at += 4
    let name = '', count = 0
    if (type === 0) { const length = u16(bytes, at); name = text16(slice(bytes, at + 2, length * 2, 'category name')); at += 2 + length * 2; count = u32(bytes, at); at += 4 }
    else if (type === 1) { const id = u32(bytes, at); at += 4; name = id === 1 ? 'Frequent' : id === 2 ? 'Recent' : `Known category ${id}` }
    else if (type === 2) { name = 'Tasks'; count = u32(bytes, at); at += 4 }
    else throw new FormatError(`Unknown jump list category type ${type} at offset ${at - 4}`)
    category++
    if (type === 1) rows.push({ id: `category/${category}`, cells: { Field: 'Category', Value: name, Note: 'Windows fills this category from its automatic list' }, stamp: null, kind: 'Jump list category', text: `Jump list category ${name}` })
    for (let i = 0; i < count && at + 4 <= bytes.length && u32(bytes, at) !== FOOTER; i++) {
      if (at + 16 > bytes.length || guid(bytes, at) !== LINK_GUID) { warnings.push(`Entry ${i + 1} of the category ${name} is not a shell link; the rest of the category was skipped.`); break }
      let link
      try { link = parseLink(bytes, at + 16) } catch (error) {
        if (!(error instanceof FormatError)) throw error
        warnings.push(`Entry ${i + 1} of the category ${name} is damaged, and nothing behind it can be found: ${error.message}`); return finish()
      }
      entry++
      const own = linkRows(link, { prefix: `entry/${entry}/`, what: 'Jump list entry' })
      rows.push({ id: `entry/${entry}`, cells: { Field: 'Entry', Value: link.target || link.strings.description || 'unknown target', Note: `Category ${name}${link.strings.arguments ? `, arguments: ${link.strings.arguments}` : ''}` }, stamp: null, kind: 'Jump list entry', text: `Jump list entry in ${name}: ${link.target}${link.strings.arguments ? ` ${link.strings.arguments}` : ''}` }, ...own.slice(1))
      warnings.push(...link.warnings); at += 16 + link.length
      if (rows.length > LIMITS.rows) { warnings.push(`Only the first ${LIMITS.rows} rows are shown.`); return finish() }
    }
    if (at + 4 <= bytes.length && u32(bytes, at) === FOOTER) at += 4
    else { warnings.push(`The category ${name} has no end marker; the file is damaged or incomplete.`); break }
  }
  if (category < categories) warnings.push(`The header announces ${categories} categories; ${category} could be read.`)
  return finish()
  function finish() { return { title: 'Custom jump list', info: { 'Format version': version, Categories: categories, Entries: entry }, columns: ['Field', 'Value', 'Note'], rows: rows.slice(0, LIMITS.rows), warnings } }
}
