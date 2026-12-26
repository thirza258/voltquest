/**
 * Application data: SQLite databases with their logs, property lists, Android preference files, and mobile backups.
 * The formats live in the apps-*.js files beside this one; this file connects them to the workbench.
 */
import { FormatError } from '../bytes.js'
import { containerOf, formatRef, parseRef } from '../refs.js'
import { toUtc } from '../time.js'
import { entryRef, openContainer, resolve } from '../vfs.js'
import { LIMITS } from '../limits.js'
import { DOMAIN_NOTE, backupRoot, joinBackup, openAndroidBackup, openIosBackup, readBackupInfo } from './apps-backup.js'
import { jsonOf, plistView, preferencesView, readPlist } from './apps-plist.js'
import { isSqlite } from './apps-sqlite.js'
import { databaseView, hexOp, locateOp, logView, recoverOp, recoveredView, rowsOp, schemaOp, walOp } from './apps-sqlite-view.js'

/** Finds the backup folder for a reference to a ZIP, to a folder in it, or to its `Manifest.db`. */
function backupAt(vfs, ref) {
  const parsed = parseRef(ref)
  if (!parsed) throw new FormatError(`"${ref}" is not an evidence reference`)
  let container = null, base = null
  // A backup can lie in a folder of a disk image or an archive, so the path below the container is tried first.
  if (parsed.steps.length) {
    container = openContainer(vfs, formatRef({ evidence: parsed.evidence, steps: parsed.steps.slice(0, -1) }))
    const folder = parsed.steps.at(-1).replace(/\/Manifest\.db$/, '').replace(/\/$/, '')
    base = container?.byPath.has(`${folder}/Manifest.db`) ? folder : null
  }
  if (base === null) { container = resolve(vfs, ref).dir ? null : openContainer(vfs, containerOf(ref)); base = container ? backupRoot([...container.byPath.keys()].filter(path => !path.startsWith('/$'))) : null }
  if (base === null) throw new FormatError('No Manifest.db was found here, so this is not an iTunes or Finder backup')
  return { container, base }
}
const utc = stamp => stamp ? toUtc(stamp, {}).iso : null

export default {
  openers: { 'android-backup': openAndroidBackup, 'ios-backup': openIosBackup },
  readers: { sqlite: databaseView, 'sqlite-recovered': recoveredView, 'sqlite-wal': logView, 'sqlite-journal': logView, plist: plistView, bplist: plistView, 'android-prefs': preferencesView },
  views: { sqlite: ['tables'] },
  ops: {
    'sqlite.schema': schemaOp, 'sqlite.rows': rowsOp, 'sqlite.locate': locateOp, 'sqlite.recover': recoverOp, 'sqlite.wal': walOp, 'sqlite.hexAt': hexOp,

    /** A property list as nested data. `raw` keeps the numbered objects of a keyed archive instead of joining them. */
    'plist.tree'(state, { ref, raw = false }) {
      const target = resolve(state.vfs, ref), plist = readPlist(target.bytes(), { raw })
      return { ref: target.ref, format: plist.format, archiver: plist.archiver, classes: plist.classes, json: jsonOf(plist.root), warnings: plist.warnings }
    },

    /** Files of an iTunes or Finder backup under their device paths, with the reference of each stored file. */
    'ios.files'(state, { ref, query = '', offset = 0, limit = 500 }) {
      const { container, base } = backupAt(state.vfs, ref), read = name => { const entry = container.byPath.get(`${base}/${name}`); return entry && !entry.dir ? entry.read() : null }
      const index = read('Manifest.db'), { info, encrypted, warnings } = readBackupInfo(read), place = path => entryRef(container, container.byPath.get(path))
      if (!isSqlite(index)) throw new FormatError(encrypted ? 'This backup is encrypted. Its index cannot be read without the password, and decryption is not supported here' : 'Manifest.db is not a readable SQLite database')
      const joined = joinBackup(base, container.byPath, index), needle = query.trim().toLowerCase()
      const rows = joined.files.filter(file => !needle || `${file.domain}/${file.path} ${file.id}`.toLowerCase().includes(needle))
      return {
        ref: container.ref, folder: base || '/', index: place(`${base}/Manifest.db`), info, encrypted, note: DOMAIN_NOTE, total: joined.files.length, matched: rows.length,
        files: rows.slice(offset, offset + Math.min(limit, LIMITS.rows)).map(({ stored, times, ...file }) => ({ ...file, ref: stored ? place(stored) : null, times: { created: utc(times.created), modified: utc(times.modified), changed: utc(times.changed) } })),
        listedOnly: joined.files.filter(file => file.kind === 'file' && !file.present).map(file => ({ id: file.id, domain: file.domain, path: file.path })).slice(0, LIMITS.rows),
        unlisted: joined.unlisted.map(place).slice(0, LIMITS.rows), warnings: [...warnings, ...joined.warnings],
      }
    },
  },
}
