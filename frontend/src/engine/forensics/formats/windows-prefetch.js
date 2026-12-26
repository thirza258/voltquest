/**
 * Windows Prefetch (SCCA) versions 17 to 31: proof that a program started, with its last run times and the files it used
 * in its first seconds. Windows 10 and later wrap the same structure in a compressed MAM file.
 */
import { FormatError, cstring16, need, text16, u16, u32, u64 } from '../bytes.js'
import { fromFiletime } from '../time.js'
import { LIMITS } from '../limits.js'
import { fileReference, serialText } from './windows-lnk.js'

const VERSIONS = { 17: 'Windows XP or 2003', 23: 'Windows Vista or 7', 26: 'Windows 8 or 8.1', 30: 'Windows 10', 31: 'Windows 11' }

/** Name hash of a prefetch file, over the UTF-16 bytes of the upper-case device path. Windows XP and 2003 used another formula. */
export function prefetchHash(path, xp = false) {
  let hash = xp ? 0 : 314159
  for (let i = 0; i < path.length; i++) { const code = path.charCodeAt(i); hash = (Math.imul(hash, 37) + (code & 255)) | 0; hash = (Math.imul(hash, 37) + (code >> 8)) | 0 }
  return xp ? Math.abs(Math.imul(hash, 314159269)) % 1000000007 : hash >>> 0
}
const hashText = value => value.toString(16).toUpperCase().padStart(8, '0')

/** The listed file that produced the hash. Windows 10 lists volumes by id but hashes the numbered device name. */
function hashedPath(files, hash, version) {
  for (const { path } of files) {
    const tail = /^\\VOLUME\{[^}]*\}(\\.*)$/i.exec(path)?.[1]
    const names = tail ? Array.from({ length: 9 }, (_, i) => `\\DEVICE\\HARDDISKVOLUME${i + 1}${tail}`) : [path]
    if (names.some(name => prefetchHash(name.toUpperCase(), version === 17) === hash)) return path
  }
  return null
}

export function parsePrefetch(b) {
  need(b, 0, 152, 'prefetch header')
  const version = u32(b, 0)
  if (u32(b, 4) !== 0x41434353) throw new FormatError('This is not a prefetch file: the SCCA signature is missing')
  if (!VERSIONS[version]) throw new FormatError(`Prefetch version ${version} is not supported. This reader knows 17, 23, 26, 30 and 31`)
  const metrics = u32(b, 84), later = version >= 26, warnings = []
  need(b, 0, later ? 220 : 160, 'prefetch file information')
  const runAt = version === 17 ? 120 : 128, countAt = version === 17 ? 144 : version === 23 ? 152 : version >= 30 && metrics === 296 ? 200 : 208
  const strings = u32(b, 100), stringSize = u32(b, 104), volumes = u32(b, 108), step = version === 17 ? 20 : 32, volumeStep = version === 17 ? 40 : version >= 30 ? 96 : 104
  const out = { version, name: cstring16(b, 16, 60), hash: u32(b, 76), size: u32(b, 12), runs: [], count: u32(b, countAt), files: [], volumes: [], warnings }
  for (let i = 0; i < (later ? 8 : 1); i++) { const stamp = fromFiletime(u64(b, runAt + i * 8)); if (stamp) out.runs.push(stamp) }
  if (out.size !== b.length) warnings.push(`The header states ${out.size} bytes, but the file has ${b.length}.`)
  need(b, strings, stringSize, 'prefetch file names')
  for (let i = 0, count = u32(b, 88); i < count && i < LIMITS.rows; i++) {
    const at = metrics + i * step, wide = step === 32
    if (at + step > b.length) { warnings.push(`The file list is cut off after ${i} of ${count} entries.`); break }
    const offset = u32(b, at + (wide ? 12 : 8)), length = u32(b, at + (wide ? 16 : 12)) * 2
    if (offset + length > stringSize) { warnings.push(`The name of file ${i + 1} lies outside the name area.`); continue }
    out.files.push({ index: i + 1, path: text16(b.subarray(strings + offset, strings + offset + length)), reference: wide ? fileReference(b, at + 24) : null })
  }
  for (let i = 0, count = u32(b, 112); i < count && i < 64; i++) {
    const at = volumes + i * volumeStep
    if (at + volumeStep > b.length) { warnings.push(`The volume list is cut off after ${i} of ${count} entries.`); break }
    const name = volumes + u32(b, at), length = u32(b, at + 4) * 2, volume = { device: '', created: fromFiletime(u64(b, at + 8)), serial: u32(b, at + 16), directories: [] }
    if (name + length <= b.length) volume.device = text16(b.subarray(name, name + length)); else warnings.push(`The device name of volume ${i + 1} lies outside the file.`)
    for (let j = 0, next = volumes + u32(b, at + 28), total = u32(b, at + 32); j < total && j < LIMITS.rows; j++) {
      const size = next + 2 <= b.length ? u16(b, next) * 2 : -1
      if (size < 0 || next + 2 + size > b.length) { warnings.push(`The folder list of volume ${i + 1} is cut off after ${j} of ${total} entries.`); break }
      volume.directories.push(text16(b.subarray(next + 2, next + 2 + size))); next += size + 4
    }
    out.volumes.push(volume)
  }
  const same = out.files.filter(({ path }) => path.split('\\').pop().slice(0, 29).toUpperCase() === out.name.toUpperCase())
  out.path = hashedPath(same, out.hash, version) ?? ''; out.guess = same[0]?.path ?? ''
  return out
}

export function readPrefetch(bytes, { name = '' } = {}) {
  const file = parsePrefetch(bytes), { runs, count, warnings } = file, rows = [], hash = hashText(file.hash)
  const add = (id, field, value, note = '', stamp = null, text = null) => rows.push({ id, cells: { Field: field, Value: String(value), Note: note }, stamp, kind: field, text: text ?? `${file.name}: ${field.toLowerCase()} ${value}` })
  add('program', 'Program', file.name, file.path ? `Path confirmed by the hash: ${file.path}` : file.guess ? `Probably ${file.guess}` : '')
  add('hash', 'Path hash', hash, file.path ? 'Another folder gives another hash, and so a second prefetch file' : 'No listed path gives this hash. That is normal for programs that also hash their command line, such as svchost.exe, rundll32.exe, dllhost.exe and mmc.exe')
  add('count', 'Run count', count, count > runs.length ? `Only the last ${runs.length} run time${runs.length === 1 ? ' is' : 's are'} stored` : '')
  runs.forEach((stamp, i) => add(`run/${i + 1}`, i ? `Earlier run ${i + 1}` : 'Last run', stamp.iso, 'Windows writes the file about 10 seconds after the start', stamp, `${file.path || file.name} was started (run count ${count}, stored time ${i + 1} of ${runs.length})`))
  file.volumes.forEach((volume, i) => {
    add(`volume/${i + 1}`, volume.created ? 'Volume formatted' : 'Volume', volume.device, `Serial number ${serialText(volume.serial)}${volume.created ? `, created ${volume.created.iso}` : ''}`, volume.created, `Volume ${serialText(volume.serial)} (${volume.device}) was formatted; ${file.name} used it later`)
    volume.directories.forEach((path, j) => add(`volume/${i + 1}/folder/${j + 1}`, 'Folder used', path))
  })
  for (const { index, path, reference } of file.files) add(`file/${index}`, 'File used', path, reference ? `MFT record ${reference.entry}, sequence ${reference.sequence}` : '')
  const expected = /-([0-9A-F]{8})\.pf$/i.exec(name)?.[1]
  if (expected && expected.toUpperCase() !== hash) warnings.push(`The file name contains the hash ${expected.toUpperCase()}, but the file stores ${hash}: the file was renamed.`)
  if (rows.length > LIMITS.rows) warnings.push(`Only the first ${LIMITS.rows} rows are shown.`)
  return { title: 'Windows Prefetch', info: { Program: file.name, Path: file.path || file.guess, 'Format version': file.version, 'Written by': VERSIONS[file.version], 'Path hash': hash, 'Run count': count, 'Last run': runs[0]?.iso ?? '', 'Files used': file.files.length }, columns: ['Field', 'Value', 'Note'], rows: rows.slice(0, LIMITS.rows), warnings }
}
