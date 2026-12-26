/**
 * OLE compound files (MS-CFB): a small FAT filesystem inside one file. Older Office documents, Outlook messages, MSI packages
 * and automatic jump lists use it. The opener lists storages and streams; the reader also explains the DestList of a jump list.
 */
import { FormatError, concat, cstring, i32, need, text16, u16, u32, u64 } from '../bytes.js'
import { fromFiletime } from '../time.js'
import { LIMITS } from '../limits.js'
import { parseLink } from './windows-lnk.js'
import { uuidDetails } from './windows-values.js'

const LAST = 0xfffffffa, NONE = 0xffffffff
/** Names may start with a control character that marks their use: "\u0005SummaryInformation" is shown as "[5]SummaryInformation". */
const shown = name => name.replace(/\p{Cc}/gu, letter => `[${letter.charCodeAt(0)}]`).replace(/\//g, '∕')

export function parseCompound(b) {
  need(b, 0, 512, 'compound file header')
  const major = u16(b, 26), shift = u16(b, 30), miniShift = u16(b, 32), warnings = []
  if (u32(b, 0) !== 0xe011cfd0 || u32(b, 4) !== 0xe11ab1a1) throw new FormatError('This is not an OLE compound file: the signature is wrong')
  if (!((major === 3 && shift === 9) || (major === 4 && shift === 12)) || miniShift !== 6) throw new FormatError(`This compound file version (${major}, sector shift ${shift}) is not supported`)
  const sector = 1 << shift, sectors = Math.floor((b.length - 1) / sector), entries = sector / 4, cutoff = u32(b, 56)
  const at = number => (number + 1) * sector, inside = number => number < sectors
  // The header names the first 109 FAT sectors; larger files continue the list in DIFAT sectors.
  const fatSectors = [], wanted = Math.min(u32(b, 44), sectors)
  for (let i = 0; i < 109 && fatSectors.length < wanted; i++) fatSectors.push(u32(b, 76 + i * 4))
  for (let next = u32(b, 68), guard = 0; inside(next) && fatSectors.length < wanted && guard < sectors && at(next) + sector <= b.length; guard++) { for (let i = 0; i < entries - 1 && fatSectors.length < wanted; i++) fatSectors.push(u32(b, at(next) + i * 4)); next = u32(b, at(next) + sector - 4) }
  const fat = new Uint32Array(fatSectors.length * entries).fill(NONE)
  let lost = 0
  fatSectors.forEach((number, i) => { if (!inside(number) || at(number) + sector > b.length) { lost++; return } for (let j = 0; j < entries; j++) fat[i * entries + j] = u32(b, at(number) + j * 4) })
  if (lost) warnings.push(`${lost} sector${lost === 1 ? '' : 's'} of the allocation table ${lost === 1 ? 'is' : 'are'} missing; some streams cannot be read.`)

  /** Sector numbers of a chain. A chain cannot be longer than its table, so a loop ends here. */
  const chain = (table, start, limit) => {
    const out = [], seen = new Set()
    for (let next = start; next < LAST && out.length < limit; next = table[next]) { if (next >= table.length || seen.has(next)) return { list: out, broken: true }; seen.add(next); out.push(next) }
    return { list: out, broken: false }
  }
  const read = (start, size) => {
    const { list, broken } = chain(fat, start, size === null ? fat.length : Math.ceil(size / sector)), parts = []
    for (const number of list) { if (at(number) >= b.length) break; parts.push(b.subarray(at(number), Math.min(b.length, at(number) + sector))) }
    const data = concat(parts)
    return { data: size === null ? data : data.subarray(0, size), broken: broken || (size !== null && data.length < size) }
  }
  const directory = read(u32(b, 48), null)
  if (directory.broken) warnings.push('The directory chain is damaged; entries may be missing.')
  const d = directory.data, nodes = []
  for (let i = 0; i * 128 + 128 <= d.length && nodes.length < LIMITS.entries; i++) {
    const base = i * 128, type = d[base + 66], length = Math.min(64, u16(d, base + 64))
    nodes.push({ index: i, type, name: length >= 2 ? text16(d.subarray(base, base + length - 2)) : '', left: u32(d, base + 68), right: u32(d, base + 72), child: u32(d, base + 76), created: fromFiletime(u64(d, base + 100)), modified: fromFiletime(u64(d, base + 108)), start: u32(d, base + 116), size: u32(d, base + 120) + (major === 4 ? u32(d, base + 124) * 0x100000000 : 0) })
  }
  const root = nodes[0]
  if (!root || root.type !== 5) throw new FormatError('The root entry of this compound file is missing')
  let mini = null
  const miniStream = () => {
    if (!mini) { const table = read(u32(b, 60), Math.min(u32(b, 64) * sector, b.length)).data, list = new Uint32Array(Math.floor(table.length / 4)); for (let i = 0; i < list.length; i++) list[i] = u32(table, i * 4); mini = { list, data: read(root.start, Math.min(root.size, b.length)).data } }
    return mini
  }
  /** Streams below the cutoff (4096 bytes) live in 64-byte pieces of the root entry's stream. */
  const content = node => {
    if (node.type !== 2 || !node.size) return new Uint8Array(0)
    if (node.size > b.length) throw new FormatError(`The stream ${shown(node.name)} states ${node.size} bytes, more than the whole file`)
    if (node.size >= cutoff) { const { data, broken } = read(node.start, node.size); if (broken) throw new FormatError(`The sector chain of the stream ${shown(node.name)} is damaged`); return data }
    const { list, data } = miniStream(), { list: pieces } = chain(list, node.start, Math.ceil(node.size / 64)), out = concat(pieces.map(number => data.subarray(number * 64, number * 64 + 64))).subarray(0, node.size)
    if (out.length < node.size) throw new FormatError(`The sector chain of the stream ${shown(node.name)} is damaged`)
    return out
  }
  // Siblings form a binary tree. Walking it with a visited set also survives a damaged tree.
  const seen = new Set([0]), stack = [{ index: root.child, path: '' }], found = []
  while (stack.length) {
    const { index, path } = stack.pop(), node = nodes[index]
    if (!node || seen.has(index) || (node.type !== 1 && node.type !== 2)) continue
    seen.add(index)
    node.path = `${path}/${shown(node.name) || `[entry ${index}]`}`; found.push(node)
    stack.push({ index: node.right, path }, { index: node.left, path })
    if (node.type === 1) stack.push({ index: node.child, path: node.path })
  }
  for (const node of nodes) if (!seen.has(node.index) && (node.type === 1 || node.type === 2)) { node.path = `/${shown(node.name) || `[entry ${node.index}]`}`; node.deleted = true; found.push(node) }
  return { major, sector, root, nodes: found.sort((x, y) => Number(Boolean(x.deleted)) - Number(Boolean(y.deleted)) || (x.path < y.path ? -1 : x.path > y.path ? 1 : 0)), content, warnings }
}

export function openCompound(bytes) {
  const file = parseCompound(bytes), { nodes, root } = file, streams = nodes.filter(node => node.type === 2)
  return {
    label: streams.some(node => node.path === '/DestList') ? 'Automatic jump list (OLE compound file)' : 'OLE compound file',
    info: { 'Format version': file.major, 'Sector size': file.sector, Streams: streams.length, Storages: nodes.length - streams.length, Modified: root.modified?.iso ?? '' },
    warnings: [...file.warnings, ...(nodes.some(node => node.deleted) ? ['Some directory entries are not linked to the tree. They are listed as deleted.'] : [])],
    entries: nodes.map(node => ({ path: node.path, dir: node.type === 1, size: node.size, id: node.index, ...(node.deleted ? { deleted: true } : {}), times: { ...(node.created ? { created: node.created } : {}), ...(node.modified ? { modified: node.modified } : {}) }, read: () => file.content(node) })),
  }
}

/** Entries of a DestList stream: version 1 (Windows 7 and 8) and 2 to 4 (Windows 10 and later). */
export function parseDestList(d) {
  if (!d.length) return { version: 0, count: 0, pinned: 0, last: 0, entries: [], warnings: ['The DestList is empty.'] }
  need(d, 0, 32, 'DestList header')
  const version = u32(d, 0), count = u32(d, 4), entries = [], warnings = [], fixed = version === 1 ? 114 : 130
  if (version < 1 || version > 6) throw new FormatError(`DestList version ${version} is not supported`)
  let at = 32
  while (entries.length < count && at + fixed <= d.length && entries.length < LIMITS.rows) {
    const length = u16(d, at + fixed - 2) * 2
    if (at + fixed + length > d.length) break
    entries.push({ volume: uuidDetails(d, at + 8), file: uuidDetails(d, at + 24), birthVolume: uuidDetails(d, at + 40), birthFile: uuidDetails(d, at + 56), host: cstring(d, at + 72, 16), number: u32(d, at + 88), used: fromFiletime(u64(d, at + 100)), pin: i32(d, at + 108), uses: version === 1 ? null : u32(d, at + 116), path: text16(d.subarray(at + fixed, at + fixed + length)) })
    at += fixed + length + (version === 1 ? 0 : 4)
  }
  if (entries.length < count) warnings.push(`The DestList header announces ${count} entries; ${entries.length} could be read.`)
  return { version, count, pinned: u32(d, 8), last: u32(d, 16), entries, warnings }
}

/**
 * Application ids: a CRC-64 of the program path or of its registered name. All were checked by calculating them, except
 * the first one, which forensic tool lists name.
 */
const APPLICATIONS = {
  '5f7b5f1e01b83767': 'Quick access', f01b4d95cf55d32a: 'Windows Explorer', '1b4dd67f29cb1962': 'Windows Explorer (Windows 7)', '7e4dca80246863e3': 'Control Panel', '9b9cdc69c1c24e2b': 'Notepad', '918e0ecb43d17e23': 'Notepad (32-bit)',
  '1bc392b8e104a00e': 'Remote Desktop', '12dc1ea8e34b5a6': 'Paint', fb3b0dbfee58fac8: 'Word', b8ab77100df80ab2: 'Excel', '5d696d521de238c3': 'Google Chrome', ccba5a5986c77e43: 'Microsoft Edge',
}
export const applicationOf = name => { const id = /([0-9a-f]{12,16})\.(?:automatic|custom)destinations-ms$/i.exec(name)?.[1].toLowerCase(); return id ? { id, name: APPLICATIONS[id] ?? '' } : { id: '', name: '' } }

function jumpList(file, list, name) {
  const warnings = [...file.warnings, ...list.warnings], rows = [], app = applicationOf(name), streams = new Map(file.nodes.filter(node => node.type === 2 && !node.deleted && /^\/[0-9a-f]+$/i.test(node.path)).map(node => [node.path.slice(1).toLowerCase(), node]))
  const link = node => { try { return parseLink(file.content(node)) } catch (error) { if (!(error instanceof FormatError)) throw error; warnings.push(`The link in stream ${node.name} could not be read: ${error.message}`); return null } }
  const where = app.name || (app.id ? `application ${app.id}` : 'an application')
  for (const entry of list.entries) {
    const id = entry.number.toString(16), node = streams.get(id), target = node ? link(node) : null
    streams.delete(id)
    if (!node) warnings.push(`Entry ${id} has no link stream.`)
    const path = entry.path.replace(/^knownfolder:/i, 'known folder ')
    rows.push({
      id: `entry/${id}`, stamp: entry.used, kind: 'Jump list item last used', text: `${path} was last used with ${where}${entry.host ? ` on ${entry.host}` : ''}${entry.pin >= 0 ? ' (pinned)' : ''}`,
      cells: { Entry: id, LastUsed: entry.used?.iso ?? '', Path: path, Computer: entry.host, Uses: entry.uses === null ? '' : String(entry.uses), Pinned: entry.pin < 0 ? 'no' : `position ${entry.pin + 1}`, Target: target?.target ?? '', Arguments: target?.strings.arguments ?? '', FileId: entry.file.text, FileIdTime: entry.file.stamp?.iso ?? '', NetworkAddress: entry.file.mac ?? '' },
    })
  }
  for (const [id, node] of streams) {
    const target = link(node)
    rows.push({ id: `stream/${id}`, stamp: null, recovered: true, kind: 'Jump list item (recovered)', text: `Stream ${id} still holds a link to ${target?.target || 'an unknown target'}, but the DestList no longer lists it`, cells: { Entry: id, LastUsed: '', Path: '', Computer: target?.tracker?.machine ?? '', Uses: '', Pinned: '', Target: target?.target ?? '', Arguments: target?.strings.arguments ?? '', FileId: target?.tracker?.file.text ?? '', FileIdTime: target?.tracker?.file.stamp?.iso ?? '', NetworkAddress: target?.tracker?.file.mac ?? '' } })
  }
  if (streams.size) warnings.push(`${streams.size} link stream${streams.size === 1 ? ' is' : 's are'} not in the DestList. The item was removed from the list, but its link is still stored.`)
  return {
    title: 'Automatic jump list', info: { Application: app.name || app.id, 'DestList version': list.version, Entries: list.entries.length, 'Pinned entries': list.pinned, 'Last entry number': list.last },
    columns: ['Entry', 'LastUsed', 'Path', 'Computer', 'Uses', 'Pinned', 'Target', 'Arguments', 'FileIdTime', 'NetworkAddress', 'FileId'], rows, warnings,
  }
}

export function readCompound(bytes, { name = '' } = {}) {
  const file = parseCompound(bytes), destination = file.nodes.find(node => node.path === '/DestList' && node.type === 2 && !node.deleted)
  if (destination) return jumpList(file, parseDestList(file.content(destination)), name)
  const rows = []
  for (const node of [{ ...file.root, path: '/' }, ...file.nodes]) {
    const kind = node.type === 2 ? 'Stream' : node.type === 5 ? 'Root storage' : 'Storage', add = (suffix, label, stamp) => rows.push({ id: `entry/${node.index}${suffix}`, stamp, kind: label, text: `${kind} ${node.path}${node.type === 2 ? `, ${node.size} bytes` : ''}${stamp ? `: ${label.toLowerCase()}` : ''}`, cells: { Name: node.path, Type: kind, Size: node.type === 2 ? String(node.size) : '', Time: stamp?.iso ?? '', State: node.deleted ? 'not in the tree' : '' } })
    if (node.created) add('/created', `${kind} created`, node.created)
    if (node.modified) add('/modified', `${kind} modified`, node.modified)
    if (!node.created && !node.modified) add('', kind, null)
  }
  return { title: 'OLE compound file', info: { 'Format version': file.major, Streams: file.nodes.filter(node => node.type === 2).length }, columns: ['Name', 'Type', 'Size', 'State'], rows: rows.slice(0, LIMITS.rows), warnings: [...file.warnings, ...(rows.length > LIMITS.rows ? [`Only the first ${LIMITS.rows} rows are shown.`] : [])] }
}
