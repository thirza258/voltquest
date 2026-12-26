/**
 * What the ESP32 bootloader reads before it starts an application: the partition table and the OTA data.
 *
 * ESP-IDF writes the table to 0x8000 unless the project moves it (CONFIG_PARTITION_TABLE_OFFSET), usually because the bootloader
 * needs more room. Nothing in the flash names the place. This module does not import vfs.js, so signatures.js can use it.
 */
import { FormatError, cstring, hex, u16, u32 } from '../bytes.js'
import { crc32 } from '../checksum.js'
import { md5Hex } from '../hash.js'

export const SECTOR = 0x1000
const USUAL = 0x8000, SEARCHED = 0x100000, TABLE_MAX = 0xc00, NONE = 0xffffffff
export const at0 = value => `0x${value.toString(16)}`
export const isErased = b => { for (let i = 0; i < b.length; i++) if (b[i] !== 0xff) return false; return true }

const TYPES = { 0: 'app', 1: 'data' }
const SUBTYPES = { 0: { 0: 'factory', 0x20: 'test' }, 1: { 0: 'ota', 1: 'phy', 2: 'nvs', 3: 'coredump', 4: 'nvs_keys', 5: 'efuse', 6: 'undefined', 0x80: 'esphttpd', 0x81: 'fat', 0x82: 'spiffs', 0x83: 'littlefs' } }
const subtypeName = (type, subtype) => SUBTYPES[type]?.[subtype] ?? (type === 0 && subtype >= 0x10 && subtype < 0x20 ? `ota_${subtype - 16}` : at0(subtype))

function readRows(b, at) {
  const rows = [], warnings = []
  let md5 = null
  for (let position = at; position + 32 <= Math.min(b.length, at + TABLE_MAX); position += 32) {
    const row = b.subarray(position, position + 32), magic = u16(row, 0)
    if (isErased(row)) break
    if (magic === 0xebeb) { const stored = hex(row.subarray(16)), computed = md5Hex(b.subarray(at, position)); md5 = { stored, computed, ok: stored === computed }; break }
    if (magic !== 0x50aa) { warnings.push(`Partition table row ${rows.length} starts with ${hex(row.subarray(0, 2))} instead of aa50, so the table ends here`); break }
    const [type, subtype] = row.subarray(2, 4)
    rows.push({ index: rows.length, at: position, type, subtype, kind: TYPES[type] ?? at0(type), use: subtypeName(type, subtype), offset: u32(row, 4), size: u32(row, 8), label: cstring(row, 12, 16), encrypted: Boolean(row[28] & 1), readonly: Boolean(row[28] & 2) })
  }
  return { at, rows, md5, warnings }
}
const starts = (b, at) => at + 32 <= b.length && b[at] === 0xaa && b[at + 1] === 0x50
const sensible = ({ offset, size }) => offset >= SECTOR && offset % SECTOR === 0 && size > 0 && size % SECTOR === 0
/** Whether an ESP image header stands at one of the places where the ROM looks for the bootloader. */
const hasLoader = (b, end) => [0x1000, 0, 0x2000].some(at => at < end && b[at] === 0xe9 && b[at + 1] > 0 && b[at + 1] <= 16)

/**
 * The offset of the table, or -1. Two bytes are enough at the usual place. At any other sector of the first megabyte the table has
 * to prove itself: with a matching MD5 row, or without one (before ESP-IDF 3.1) with at least two rows that make sense. A bootloader
 * has to stand before it, because a disk image can hold a partition-table.bin, which every ESP-IDF build writes, as an ordinary file.
 */
export function findTable(b) {
  if (starts(b, USUAL)) return USUAL
  for (let at = SECTOR; at < Math.min(b.length, SEARCHED); at += SECTOR) {
    if (!starts(b, at) || !hasLoader(b, at)) continue
    const { rows, md5, warnings } = readRows(b, at)
    if (md5 ? md5.ok : rows.length > 1 && !warnings.length && rows.every(sensible)) return at
  }
  return -1
}
export const isEspFlash = b => b.length > USUAL + SECTOR && findTable(b) >= 0

/** 32-byte rows, an optional MD5 row over everything before it, then erased bytes. */
export function parseTable(b) {
  const at = findTable(b)
  if (at < 0) throw new FormatError(`No partition table was found, neither at ${at0(USUAL)} nor at another sector of the first megabyte`)
  const table = readRows(b, at)
  if (at !== USUAL) table.warnings.push(`The partition table is at ${at0(at)}, not at the usual ${at0(USUAL)}: it was found by its content`)
  if (table.md5 && !table.md5.ok) table.warnings.push('The MD5 of the partition table does not match its rows: the bootloader would refuse this table')
  if (!table.md5) table.warnings.push('The partition table has no MD5 row, so a change to it cannot be noticed')
  return table
}

const OTA_STATES = { 0: 'new', 1: 'pending verification', 2: 'valid', 3: 'invalid', 4: 'aborted', [NONE]: 'undefined' }
export function parseOtadata(b) {
  if (b.length < 2 * SECTOR) throw new FormatError(`OTA data has two sectors of ${SECTOR} bytes; only ${b.length} bytes are available`)
  const entries = [0, SECTOR].map((at, index) => {
    const sequence = u32(b, at), state = u32(b, at + 24)
    return { index, at, sequence, state, stateName: OTA_STATES[state] ?? `unknown (${at0(state)})`, erased: isErased(b.subarray(at, at + 32)), crcOk: crc32(b.subarray(at, at + 4), NONE) === u32(b, at + 28), usable: sequence !== NONE && state !== 3 && state !== 4 }
  })
  const good = entries.filter(entry => entry.usable && entry.crcOk)
  return { entries, active: good.length === 2 && good[1].sequence > good[0].sequence ? good[1] : good[0] ?? null }
}
/** OTA data in a file of its own: two sectors that are erased behind their entries, and at least one entry with a matching CRC. */
export const isOtadata = b => b.length === 2 * SECTOR && isErased(b.subarray(32, SECTOR)) && isErased(b.subarray(SECTOR + 32)) && parseOtadata(b).entries.some(entry => entry.crcOk)
