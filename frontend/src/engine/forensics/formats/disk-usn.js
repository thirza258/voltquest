/**
 * NTFS change journal, the `$J` stream of `$Extend\$UsnJrnl`: one record per change of a file, oldest first. Windows cuts the
 * front off by making it sparse, so a journal starts with zeros and covers only the most recent days or weeks.
 *
 * A record names the file, its MFT reference and that of its directory, but not the path. Row ids are `usn/<number>`: the update
 * sequence number of a record is its byte offset in the stream.
 */
import { slice, text16, u16, u32, u64 } from '../bytes.js'
import { LIMITS } from '../limits.js'
import { fromFiletime } from '../time.js'
import { tally } from './disk-volume.js'

export const REASONS = [
  [0x1, 'DATA_OVERWRITE'], [0x2, 'DATA_EXTEND'], [0x4, 'DATA_TRUNCATION'], [0x10, 'NAMED_DATA_OVERWRITE'], [0x20, 'NAMED_DATA_EXTEND'], [0x40, 'NAMED_DATA_TRUNCATION'], [0x100, 'FILE_CREATE'], [0x200, 'FILE_DELETE'],
  [0x400, 'EA_CHANGE'], [0x800, 'SECURITY_CHANGE'], [0x1000, 'RENAME_OLD_NAME'], [0x2000, 'RENAME_NEW_NAME'], [0x4000, 'INDEXABLE_CHANGE'], [0x8000, 'BASIC_INFO_CHANGE'], [0x10000, 'HARD_LINK_CHANGE'],
  [0x20000, 'COMPRESSION_CHANGE'], [0x40000, 'ENCRYPTION_CHANGE'], [0x80000, 'OBJECT_ID_CHANGE'], [0x100000, 'REPARSE_POINT_CHANGE'], [0x200000, 'STREAM_CHANGE'], [0x400000, 'TRANSACTED_CHANGE'], [0x800000, 'INTEGRITY_CHANGE'], [0x80000000, 'CLOSE'],
]
/** Reasons add up until the file is closed, so the most telling one decides the kind of event. */
const KINDS = [
  [0x200, 'File deleted'], [0x100, 'File created'], [0x2000, 'File renamed (new name)'], [0x1000, 'File renamed (old name)'], [0x7, 'File content changed'], [0x200070, 'Data stream changed'],
  [0x8000, 'Times or attributes changed'], [0x800, 'Permissions changed'], [0x10000, 'Hard link changed'],
]
const kindOf = reason => KINDS.find(([bits]) => reason & bits)?.[1] ?? 'File changed'
const reference = (b, o) => `${u32(b, o) + u16(b, o + 4) * 2 ** 32}-${u16(b, o + 6)}`

export function readUsnJournal(bytes) {
  const rows = [], warnings = [], damage = tally()
  let at = 0, start = null, total = 0
  while (at + 60 <= bytes.length) {
    const length = u32(bytes, at)
    if (!length) {
      at += 8
      if (at % 4096 === 0) while (at + 4096 <= bytes.length && !bytes[at] && !bytes[at + 1] && !bytes[at + 2] && !bytes[at + 3]) at += 4096   // records never cross a page, so its first bytes decide
      continue
    }
    const major = u16(bytes, at + 4), wide = major === 3 ? 16 : 0, names = at + 56 + wide
    if (length < 60 || length % 8 || length > 4096 || at + length > bytes.length || major < 2 || major > 4) { damage.add('Bytes that are not a journal record were skipped', `offset ${at}`); at += 8; continue }
    start ??= at
    total++
    if (major === 4) { damage.add('Version 4 records (changed ranges, without a name) are not shown', `offset ${at}`); at += length; continue }
    const size = u16(bytes, names), from = u16(bytes, names + 2)
    if (names + 4 > at + length || from + size > length) { damage.add('A journal record has a damaged name', `offset ${at}`); at += length; continue }
    if (rows.length < LIMITS.records) {
      const reason = u32(bytes, at + 40 + wide), flags = u32(bytes, at + 52 + wide), usn = String(u64(bytes, at + 24 + wide)), name = text16(slice(bytes, at + from, size))
      const reasons = REASONS.filter(([bit]) => (reason & bit) !== 0).map(([, label]) => label).join(', '), file = reference(bytes, at + 8), parent = reference(bytes, at + 16 + wide / 2)
      const stamp = fromFiletime(u64(bytes, at + 32 + wide)), kind = kindOf(reason)
      rows.push({ id: `usn/${usn}`, stamp, kind, text: `${name}: ${reasons} (MFT ${file}, directory ${parent})`, cells: { time: stamp?.iso ?? '', name, reason: reasons, file, parent, type: flags & 0x10 ? 'directory' : 'file', usn } })
    }
    at += length
  }
  if (total > rows.length && rows.length === LIMITS.records) warnings.push(`Only the first ${LIMITS.records} of ${total} records are listed`)
  return {
    title: 'NTFS change journal', columns: ['time', 'name', 'reason', 'file', 'parent', 'type', 'usn'], rows, warnings: [...warnings, ...damage.lines()],
    info: { Records: total, 'First record at offset': start ?? 'none', 'First USN': rows[0]?.cells.usn ?? '', 'Last USN': rows.at(-1)?.cells.usn ?? '', 'Columns file and parent': 'MFT record and sequence number', 'Time zone of stored times': 'UTC' },
  }
}
