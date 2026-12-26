/** Recycle Bin records. Windows renames a deleted file to $R…, and writes its old path, size and deletion time to $I… */
import { FormatError, cstring16, need, u32, u64 } from '../bytes.js'
import { fromFiletime } from '../time.js'

export function readRecycleInfo(b, { name = '' } = {}) {
  need(b, 0, 24, 'Recycle Bin record')
  const version = u64(b, 0), size = u64(b, 8), deleted = fromFiletime(u64(b, 16)), warnings = []
  if (version !== 1n && version !== 2n) throw new FormatError(`This is not a Recycle Bin record this reader knows: version ${version}`)
  // Version 1 (Vista to 8.1) has a fixed field of 260 characters, version 2 (Windows 10 and later) a counted string.
  const count = version === 2n ? u32(b, 24) : 260, at = version === 2n ? 28 : 24, room = b.length - at
  if (version === 2n && count * 2 > room) warnings.push(`The record states a path of ${count} characters, but only ${Math.floor(room / 2)} are left.`)
  const path = cstring16(b, at, Math.max(0, Math.min(count * 2, room))), data = /\$I([^/\\]*)$/i.exec(name)?.[1], owner = /(S-1-5-21-[\d-]+)[/\\]+[^/\\]*$/i.exec(name)?.[1]
  if (!path) warnings.push('The record holds no path.')
  const row = (id, field, value, note = '', stamp = null, text = null) => ({ id, cells: { Field: field, Value: value, Note: note }, stamp, kind: field, text: text ?? `Recycle Bin: ${field.toLowerCase()} ${value}` })
  const rows = [
    row('path', 'Original path', path),
    row('size', 'Original size', String(size), 'Size in bytes; for a folder, the size of everything in it'),
    ...(deleted ? [row('deleted', 'Moved to the Recycle Bin', deleted.iso, '', deleted, `${path} (${size} bytes) was moved to the Recycle Bin`)] : []),
    ...(data !== undefined ? [row('content', 'Content file', `$R${data}`, 'Holds the deleted data under a new name, next to this record')] : []),
    ...(owner ? [row('owner', 'User', owner, 'From the folder name, not from the record')] : []),
  ]
  return { title: 'Recycle Bin record', info: { 'Format version': Number(version), 'Original path': path, 'Original size': String(size), 'Moved to the Recycle Bin': deleted?.iso ?? '' }, columns: ['Field', 'Value', 'Note'], rows, warnings }
}
