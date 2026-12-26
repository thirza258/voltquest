/**
 * Mobile backups. An Android backup (`adb backup`) is a short text header and a compressed tar file. An iTunes or Finder
 * backup is a folder of files named by hash, with an SQLite index (`Manifest.db`) that maps them to paths on the device.
 *
 * Encrypted backups are recognised and reported, not decrypted. The older iOS index `Manifest.mbdb` is not read.
 */
import { FormatError, encode, isAscii, text } from '../bytes.js'
import { sha1Hex } from '../hash.js'
import { inflateZlib } from '../inflate.js'
import { LIMITS } from '../limits.js'
import { readTar } from '../tar.js'
import { fromUnix } from '../time.js'
import { readZip } from '../zip.js'
import { jsonOf, readPlist } from './apps-plist.js'
import { readBackupFile } from './apps-sqlite-known.js'
import { eachRow, isSqlite, openDatabase, readSchema, tablesOf } from './apps-sqlite.js'

// -- Android ---------------------------------------------------------------------------------------------------------------
const MAGIC = 'ANDROID BACKUP\n'
/** Short folder names inside the backup and the place each one stands for on the device. */
const DOMAINS = { a: 'app package', obb: 'expansion files', r: 'data folder', f: 'files', db: 'databases', sp: 'shared_prefs', ef: 'external storage files', c: 'cache', nb: 'no_backup' }
function devicePath(path) {
  const match = /^\/apps\/([^/]+)\/(d_)?([a-z]+)(\/.*)?$/.exec(path)
  if (!match || !DOMAINS[match[3]]) return null
  const [, app, protectedStorage, domain, rest = ''] = match, data = `/data/${protectedStorage ? 'user_de/0' : 'data'}/${app}`
  if (domain === 'ef') return `/sdcard/Android/data/${app}/files${rest}`
  if (domain === 'a' || domain === 'obb') return domain === 'a' ? `/data/app/${app}${rest}` : `/sdcard/Android/obb/${app}${rest}`
  return `${data}${domain === 'r' ? '' : `/${DOMAINS[domain]}`}${rest}`
}
/** `_manifest`: one value per line. Signatures are kept as a count, their content is a certificate in hex. */
function readManifest(source) {
  const lines = source.split('\n')
  return { package: lines[1] ?? '', version: Number(lines[2]) || null, platform: Number(lines[3]) || null, installer: lines[4] || null, containsApk: lines[5] === '1', signatures: Number(lines[6]) || 0 }
}

export function openAndroidBackup(bytes) {
  if (!isAscii(bytes, 0, MAGIC)) throw new FormatError('Not an Android backup')
  const lines = []
  let at = MAGIC.length
  while (lines.length < 3) {
    const end = bytes.indexOf(10, at)
    if (end < 0 || end - at > 64) throw new FormatError('The Android backup header is damaged')
    lines.push(text(bytes.subarray(at, end))); at = end + 1
  }
  const [version, compressed, encryption] = lines
  if (!/^\d+$/.test(version) || !/^[01]$/.test(compressed)) throw new FormatError('The Android backup header is damaged')
  const info = { 'Format version': Number(version), Compressed: compressed === '1' ? 'yes' : 'no', Encryption: encryption }
  if (encryption !== 'none') return { label: 'Android backup (encrypted)', info, entries: [], warnings: [`This backup is encrypted (${encryption.slice(0, 20)}). Its content cannot be listed without the password, and decryption is not supported here`] }
  const warnings = []
  let body = bytes.subarray(at)
  if (compressed === '1') {
    const inflated = inflateZlib(body, { max: LIMITS.inflatedBytes })
    if (inflated.checksumOk === false) warnings.push('The checksum of the compressed data does not match')
    if (inflated.checksumOk === null) warnings.push('The compressed data ends without its checksum: the backup may be cut short')
    body = inflated.data
  }
  const tar = readTar(body), apps = []
  const entries = tar.entries.map(entry => {
    if (/^\/apps\/[^/]+\/_manifest$/.test(entry.path) && entry.size < 65536) apps.push(readManifest(text(entry.read())))
    const device = devicePath(entry.path)
    return device ? { ...entry, device } : entry
  })
  for (const app of apps) info[`Application ${app.package}`] = `version ${app.version ?? '?'}, ${app.containsApk ? 'with' : 'without'} its package`
  if (!apps.length) warnings.push('No application manifest was found')
  warnings.push('A backup holds only what each application allowed: applications can exclude files or refuse backups, so a missing file is not proof that it did not exist')
  return { label: 'Android backup', info, entries, warnings: [...warnings, ...tar.warnings], extra: { apps } }
}

// -- iOS -------------------------------------------------------------------------------------------------------------------
const KINDS = { 1: 'file', 2: 'directory', 4: 'symlink' }
/** The name of a file in the backup folder: SHA-1 of `domain-relativePath`. */
export const backupFileId = (domain, path) => sha1Hex(encode(`${domain}-${path}`))
export const DOMAIN_NOTE = 'Names such as HomeDomain or AppDomain-example.kanal.chat are areas of the device file system'

/** `Files` rows of a Manifest.db: `{ files, damaged, warnings }`. Modes and times come from the archived object in `file`. */
function readManifestDb(bytes, limit = LIMITS.entries) {
  const db = openDatabase(bytes), problems = [], table = tablesOf(readSchema(db, problems)).find(item => item.name === 'Files'), files = [], warnings = []
  if (!table?.columns) throw new FormatError('Manifest.db has no readable Files table')
  const at = Object.fromEntries(table.columns.map((column, index) => [column.name, index]))
  for (const name of ['fileID', 'domain', 'relativePath']) if (at[name] === undefined) throw new FormatError(`The Files table has no column ${name}`)
  let unread = 0
  eachRow(db, table, row => {
    if (files.length >= limit) { warnings.push(`Only the first ${limit} files were read`); return false }
    const [id, domain, path] = ['fileID', 'domain', 'relativePath'].map(name => String(row.values[at[name]] ?? '')), flags = Number(row.values[at.flags] ?? 0), meta = readBackupFile(row.values[at.file])
    if (!meta) unread++
    const time = key => Number.isInteger(meta?.[key]) ? fromUnix(meta[key]) : null, number = key => typeof meta?.[key] === 'number' ? meta[key] : null
    files.push({
      rowid: row.rowid === null ? null : String(row.rowid), id, domain, path, kind: KINDS[flags] ?? `flags ${flags}`, size: number('Size'), mode: number('Mode'), uid: number('UserID'), gid: number('GroupID'), inode: number('InodeNumber'), protection: number('ProtectionClass'),
      link: typeof meta?.Target === 'string' ? meta.Target : null, encrypted: Boolean(meta?.EncryptionKey), expectedId: backupFileId(domain, path), times: { created: time('Birth'), modified: time('LastModified'), changed: time('LastStatusChange') },
    })
    return true
  }, { problems })
  if (unread) warnings.push(`${unread} files have no readable metadata, so their size, mode and times are unknown`)
  return { files, warnings: [...warnings, ...new Set(problems)] }
}

const DEVICE = [['Device Name', 'Device name'], ['Product Type', 'Model'], ['Product Version', 'iOS version'], ['Build Version', 'Build'], ['Last Backup Date', 'Last backup'], ['Serial Number', 'Serial number'], ['Unique Identifier', 'Device identifier'], ['GUID', 'Backup identifier']]
/** Device and status fields from the three property lists beside the index. `read(name)` returns bytes or null. */
export function readBackupInfo(read) {
  const info = {}, warnings = [], plist = name => {
    const bytes = read(name)
    if (!bytes) { warnings.push(`${name} is missing`); return {} }
    try { const value = jsonOf(readPlist(bytes).root); return value && typeof value === 'object' ? value : {} } catch (error) { if (!(error instanceof FormatError)) throw error; warnings.push(`${name}: ${error.message}`); return {} }
  }
  const device = plist('Info.plist'), manifest = plist('Manifest.plist'), status = plist('Status.plist')
  for (const [key, label] of DEVICE) if (device[key] !== undefined && typeof device[key] !== 'object') info[label] = device[key]
  if (manifest.Date) info['Backup date'] = manifest.Date
  if (manifest.IsEncrypted !== undefined) info.Encrypted = manifest.IsEncrypted ? 'yes' : 'no'
  if (typeof manifest.WasPasscodeSet === 'boolean') info['Passcode set'] = manifest.WasPasscodeSet ? 'yes' : 'no'
  if (typeof status.SnapshotState === 'string') info['Snapshot state'] = status.SnapshotState
  if (typeof status.IsFullBackup === 'boolean') info['Full backup'] = status.IsFullBackup ? 'yes' : 'no'
  const applications = manifest.Applications && typeof manifest.Applications === 'object' ? Object.keys(manifest.Applications) : []
  if (applications.length) info.Applications = applications.join(', ')
  return { info, encrypted: manifest.IsEncrypted === true, warnings }
}

/** The folder that holds `Manifest.db`: the shallowest one in a list of paths, or null. */
export const backupRoot = paths => paths.filter(path => /(?:^|\/)Manifest\.db$/.test(path)).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))[0]?.replace(/\/?Manifest\.db$/, '') ?? null
/**
 * Joins the index with the files that are really there. `byPath` maps container paths to entries. Each result keeps the
 * container path of its hashed file or null when it is only listed.
 */
export function joinBackup(base, byPath, bytes, limit) {
  const { files, warnings } = readManifestDb(bytes, limit), used = new Set()
  for (const file of files) {
    // Newer backups sort files into folders named after the first two digits; very old ones kept them side by side.
    const path = file.kind === 'file' ? [`${base}/${file.id.slice(0, 2)}/${file.id}`, `${base}/${file.id}`].find(item => byPath.has(item) && !byPath.get(item).dir) ?? null : null
    file.stored = path; if (path) used.add(path)
    file.present = path !== null
    file.idMatches = file.id === file.expectedId
  }
  const unlisted = [...byPath.keys()].filter(path => path.startsWith(`${base}/`) && /\/[0-9a-f]{40}$/.test(path) && !used.has(path))
  if (files.some(file => !file.idMatches)) warnings.push('At least one file id is not the SHA-1 of its domain and path: the index was changed or belongs to another version')
  return { files, unlisted, warnings }
}

/**
 * A ZIP file that holds an iOS backup: the stored files as they are, and below `/$Device` the same files under their
 * device paths. Files that are only listed in the index are named in the warnings and by the `ios.files` operation.
 */
export function openIosBackup(bytes) {
  const zip = readZip(bytes), byPath = new Map(zip.entries.map(entry => [entry.path, entry])), base = backupRoot([...byPath.keys()])
  if (base === null) return { label: 'ZIP archive', ...zip }
  const read = name => byPath.get(`${base}/${name}`)?.read() ?? null, index = read('Manifest.db'), { info, encrypted, warnings } = readBackupInfo(read)
  if (!isSqlite(index)) return { label: 'iOS backup', info, entries: zip.entries, warnings: [...warnings, encrypted ? 'The backup is encrypted, so its index cannot be read here' : 'Manifest.db is not a readable SQLite database', ...zip.warnings] }
  const joined = joinBackup(base, byPath, index), listed = joined.files.filter(file => file.kind === 'file' && !file.present)
  const virtual = joined.files.filter(file => file.present || file.kind === 'directory').map(file => ({ path: `/$Device/${file.domain}${file.path ? `/${file.path}` : ''}`, dir: file.kind === 'directory', size: file.present ? byPath.get(file.stored).size : 0, mode: file.mode === null ? undefined : file.mode & 0o7777, times: file.times, stored: file.stored, read: () => file.present ? byPath.get(file.stored).read() : new Uint8Array(0) }))
  if (listed.length) warnings.push(`${listed.length} files are listed in Manifest.db but are not in this backup, for example ${listed[0].domain}/${listed[0].path}`)
  return { label: 'iOS backup', info: { ...info, 'Files in the index': joined.files.length }, entries: [...zip.entries, ...virtual], warnings: [...warnings, ...joined.warnings, ...(zip.warnings ?? [])] }
}
