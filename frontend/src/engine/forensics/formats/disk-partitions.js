/**
 * Partition tables: MBR with primary, extended and logical partitions, and GPT with both copies and their CRC-32 checksums.
 *
 * - `/p1` to `/p4` are the four MBR slots and `/p5` on the logical partitions; on GPT the number is the position in the table.
 * - `open` names the file system found in the content, not the one the table claims. `fileSystem` and `note` show a mismatch.
 * - Space that no partition covers is listed as `/$Unpartitioned-1`, `-2`, … The gap in front of the first partition is normal.
 * - `/$LostVolume-1`, … are volumes found in that space by their boot sector or superblock: partitions that were deleted from
 *   the table, or remains of an earlier layout.
 */
import { FormatError, guid, hex, isAscii, isZero, need, slice, text16, u16, u32, u64 } from '../bytes.js'
import { crc32 } from '../checksum.js'
import { isExt } from './disk-ext4.js'
import { readFatBoot } from './disk-fat.js'
import { isNtfs } from './disk-ntfs.js'
import { count } from './disk-volume.js'

const MBR_TYPES = {
  0x01: 'FAT12', 0x04: 'FAT16 (up to 32 MB)', 0x05: 'Extended', 0x06: 'FAT16', 0x07: 'NTFS or exFAT', 0x0b: 'FAT32', 0x0c: 'FAT32 (LBA)', 0x0e: 'FAT16 (LBA)', 0x0f: 'Extended (LBA)', 0x11: 'Hidden FAT12', 0x14: 'Hidden FAT16', 0x16: 'Hidden FAT16', 0x17: 'Hidden NTFS', 0x1b: 'Hidden FAT32',
  0x27: 'Windows recovery', 0x42: 'Windows dynamic disk', 0x82: 'Linux swap', 0x83: 'Linux', 0x85: 'Linux extended', 0x8e: 'Linux LVM', 0xa5: 'FreeBSD', 0xaf: 'Apple HFS+', 0xee: 'GPT protective', 0xef: 'EFI system', 0xfb: 'VMware VMFS', 0xfd: 'Linux RAID',
}
const GPT_TYPES = {
  'ebd0a0a2-b9e5-4433-87c0-68b6b72699c7': 'Basic data (Windows)', 'c12a7328-f81f-11d2-ba4b-00a0c93ec93b': 'EFI system', 'e3c9e316-0b5c-4db8-817d-f92df00215ae': 'Microsoft reserved', 'de94bba4-06d1-4d40-a16a-bfd50179d6ac': 'Windows recovery', '5808c8aa-7e8f-42e0-85d2-e1e90434cfb3': 'Windows LDM metadata', 'af9b60a0-1431-4f62-bc68-3311714a69ad': 'Windows LDM data',
  '0fc63daf-8483-4772-8e79-3d69d8477de4': 'Linux file system', '0657fd6d-a4ab-43c4-84e5-0933c84b4f4f': 'Linux swap', 'e6d6d379-f507-44c2-a23c-238f2a3df928': 'Linux LVM', 'a19d880f-05fc-4d3b-a006-743f0f84911e': 'Linux RAID', '4f68bce3-e8cd-4db1-96e7-fbcaf984b709': 'Linux root (x86-64)', '933ac7e1-2eb4-4f13-b844-0e14e2aef915': 'Linux home', 'ca7d7ccb-63ed-4c53-861c-1742536059cc': 'Linux LUKS',
  '21686148-6449-6e6f-744e-656564454649': 'BIOS boot', '48465300-0000-11aa-aa11-00306543ecac': 'Apple HFS+', '7c3457ef-0000-11aa-aa11-00306543ecac': 'Apple APFS',
}
const GPT_FLAGS = [[0n, 'Required by the platform'], [2n, 'Legacy BIOS bootable'], [60n, 'Read-only'], [62n, 'Hidden'], [63n, 'No drive letter']]
const EXTENDED = [0x05, 0x0f, 0x85], PROTECTIVE = 0xee, SECTOR = 512, MOST = 128
const NAMES = { ntfs: 'NTFS', fat: 'FAT', ext4: 'ext2, ext3 or ext4' }

/** The file system at the start of these bytes: 'ntfs', 'fat', 'ext4', or null. */
export function volumeType(bytes) {
  if (isNtfs(bytes)) return 'ntfs'
  if (readFatBoot(bytes)) return 'fat'
  return isExt(bytes) ? 'ext4' : null
}

const slots = (bytes, at) => Array.from({ length: 4 }, (_, i) => { const p = at + 446 + i * 16; return { flag: bytes[p], type: bytes[p + 4], start: u32(bytes, p + 8), sectors: u32(bytes, p + 12) } })
const signed = (bytes, at) => at + SECTOR <= bytes.length && bytes[at + 510] === 0x55 && bytes[at + 511] === 0xaa
/** True when sector 0 holds a partition table that makes sense for this image, and not just boot code. */
export function hasMbr(bytes) {
  if (!signed(bytes, 0)) return false
  const used = slots(bytes, 0).filter(slot => slot.type)
  return used.length > 0 && slots(bytes, 0).every(slot => slot.flag === 0 || slot.flag === 0x80) && used.every(slot => slot.start > 0 && slot.sectors > 0) && used.some(slot => slot.start * SECTOR < bytes.length)
}

/** A GPT header with the state of its two checksums, or null when there is none at this sector. */
function readHeader(bytes, sector, unit) {
  const at = sector * unit
  if (sector < 1 || at + 92 > bytes.length || !isAscii(bytes, at, 'EFI PART')) return null
  const size = u32(bytes, at + 12), number = o => Number(u64(bytes, at + o)), header = { sector, own: number(24), other: number(32), first: number(40), last: number(48), id: guid(bytes, at + 56), table: number(72), entries: u32(bytes, at + 80), step: u32(bytes, at + 84) }
  const raw = size >= 92 && size <= unit && at + size <= bytes.length ? bytes.slice(at, at + size) : null, length = header.entries * header.step
  raw?.fill(0, 16, 20)
  header.whole = Boolean(raw) && crc32(raw) === u32(bytes, at + 16)
  header.table = header.step >= 128 && header.step <= 4096 && length <= 1 << 20 && header.table * unit + length <= bytes.length ? { at: header.table * unit, length } : null
  header.intact = Boolean(header.table) && crc32(slice(bytes, header.table.at, length)) === u32(bytes, at + 88)
  return header
}
export const hasGpt = bytes => isAscii(bytes, 512, 'EFI PART') || isAscii(bytes, 4096, 'EFI PART') || (signed(bytes, 0) && slots(bytes, 0).some(slot => slot.type === PROTECTIVE))

export function openPartitions(bytes) {
  const warnings = [], found = [], tables = []
  let scheme = 'MBR', unit = SECTOR, info
  const total = () => Math.floor(bytes.length / unit)

  function gpt() {
    scheme = 'GPT'; unit = isAscii(bytes, 4096, 'EFI PART') && !isAscii(bytes, 512, 'EFI PART') ? 4096 : 512
    const primary = readHeader(bytes, 1, unit), backup = (primary?.whole ? readHeader(bytes, primary.other, unit) : null) ?? readHeader(bytes, total() - 1, unit)
    const state = header => !header ? 'missing' : !header.whole ? 'header checksum does not match' : !header.intact ? 'table checksum does not match' : 'valid', usable = header => state(header) === 'valid'
    if (!primary && !backup) throw new FormatError('The protective MBR announces a GPT, but neither the primary nor the backup GPT header exists')
    const chosen = usable(primary) ? primary : usable(backup) ? backup : primary?.table ? primary : backup
    if (!usable(primary)) warnings.push(`Primary GPT: ${state(primary)}. ${chosen === backup ? 'The backup at the end of the disk was used instead.' : 'The backup is not usable either, so the partitions below may be wrong.'}`)
    if (!usable(backup)) warnings.push(`Backup GPT: ${state(backup)}`)
    if (usable(primary) && usable(backup) && u32(bytes, primary.sector * unit + 88) !== u32(bytes, backup.sector * unit + 88)) warnings.push('The primary and the backup GPT list different partitions. Both have valid checksums, so one copy was changed on purpose or by a tool that updated only one.')
    if (backup && backup.sector !== total() - 1) warnings.push(`The backup GPT is at sector ${backup.sector}, not in the last sector ${total() - 1}: the disk was copied to a larger one, or this image has data added`)
    if (!chosen?.table) throw new FormatError('The GPT header points to a partition table outside this image')
    tables.push({ label: signed(bytes, 0) ? 'Protective MBR' : 'Sector 0', offset: 0, length: unit })
    for (const [header, label] of [[primary, 'Primary GPT'], [backup, 'Backup GPT']]) {
      if (!header) continue
      tables.push({ label: `${label} header`, offset: header.sector * unit, length: unit })
      if (header.table) tables.push({ label: `${label} table`, offset: header.table.at, length: Math.ceil(header.table.length / unit) * unit })
    }
    for (let i = 0, at = chosen.table.at; i < Math.min(chosen.entries, 1024); i++, at += chosen.step) {
      if (isZero(bytes.subarray(at, at + 16))) continue
      const type = guid(bytes, at), start = Number(u64(bytes, at + 32)), end = Number(u64(bytes, at + 40)), flags = u64(bytes, at + 48)
      found.push({ number: i + 1, start, sectors: end - start + 1, type: GPT_TYPES[type] ?? 'Unknown type', code: type.toUpperCase(), more: { partitionName: text16(slice(bytes, at + 56, 72)).split('\0')[0], partitionGuid: guid(bytes, at + 16).toUpperCase(), attributes: GPT_FLAGS.filter(([bit]) => flags >> bit & 1n).map(([, name]) => name).join(', ') } })
    }
    const other = signed(bytes, 0) ? slots(bytes, 0).filter(slot => slot.type && slot.type !== PROTECTIVE) : []
    if (!signed(bytes, 0)) warnings.push('Sector 0 has no valid MBR. A GPT disk normally has a protective one there.')
    if (other.length) warnings.push(`The MBR of this GPT disk also lists ${count(other.length, 'ordinary partition')} (hybrid MBR). Only the GPT is shown.`)
    info = { 'Partition scheme': 'GPT', 'Disk GUID': chosen.id.toUpperCase(), 'Primary GPT': state(primary), 'Backup GPT': state(backup), 'Usable sectors': `${chosen.first} to ${chosen.last}` }
  }

  function mbr() {
    tables.push({ label: 'Master boot record', offset: 0, length: SECTOR })
    slots(bytes, 0).forEach((slot, i) => {
      if (!slot.type || !slot.sectors) return
      const extended = EXTENDED.includes(slot.type)
      found.push({ number: i + 1, start: slot.start, sectors: slot.sectors, type: MBR_TYPES[slot.type] ?? 'Unknown type', code: `0x${hex([slot.type])}`, extended, more: { active: slot.flag === 0x80 || undefined } })
      if (extended) logical(slot.start)
    })
    info = { 'Partition scheme': 'MBR', 'Disk signature': u32(bytes, 440).toString(16).toUpperCase().padStart(8, '0'), 'Boot code': isZero(bytes.subarray(0, 440)) ? 'none' : 'present' }
  }
  /** Extended boot records form a chain: each describes one partition relative to itself, and the next record relative to the first. */
  function logical(base) {
    const seen = new Set()
    let number = 5
    for (let at = base; ;) {
      if (seen.has(at) || seen.size >= MOST) { warnings.push('The chain of logical partitions runs in a circle'); return }
      seen.add(at)
      if (!signed(bytes, at * SECTOR)) { warnings.push(`The extended boot record at sector ${at} is ${at * SECTOR + SECTOR > bytes.length ? 'outside this image' : 'damaged'}, so later logical partitions are not listed`); return }
      const [own, next] = slots(bytes, at * SECTOR)
      tables.push({ label: 'Extended boot record', offset: at * SECTOR, length: SECTOR })
      if (own.type && own.sectors) found.push({ number: number++, start: at + own.start, sectors: own.sectors, type: MBR_TYPES[own.type] ?? 'Unknown type', code: `0x${hex([own.type])}`, more: { logical: true } })
      if (!next.type || !next.sectors) return
      at = base + next.start
    }
  }
  if (hasGpt(bytes)) gpt(); else { need(bytes, 0, SECTOR, 'master boot record'); mbr() }

  const entries = [], areas = tables.map(({ offset, length }) => [offset, offset + length]), regions = tables.map(({ label, offset, length }) => ({ kind: 'metadata', label, extents: [{ offset, length }] }))
  for (const item of found) {
    const path = `/p${item.number}`, offset = item.start * unit, size = item.sectors * unit, inside = offset < bytes.length && item.sectors > 0, length = inside ? Math.min(size, bytes.length - offset) : 0
    if (!inside || length < size) warnings.push(`Partition ${item.number} (sectors ${item.start} to ${item.start + item.sectors - 1}) ${inside ? 'extends beyond' : 'lies outside'} this image, which has ${total()} sectors`)
    const system = item.extended || !inside ? null : volumeType(bytes.subarray(offset, offset + length)), clash = system && mismatch(item.type, system)
    if (!item.extended) for (const other of found) if (other.number < item.number && !other.extended && item.start < other.start + other.sectors && other.start < item.start + item.sectors) warnings.push(`Partitions ${other.number} and ${item.number} overlap`)
    entries.push({
      path, dir: false, size: length, times: {}, partitionType: item.type, typeCode: item.code, startSector: item.start, endSector: item.start + item.sectors - 1, sectors: item.sectors, ...item.more, fileSystem: item.extended ? undefined : system ? NAMES[system] : 'not recognised',
      note: clash ? `The partition table says ${item.type}, but the content is ${NAMES[system]}` : undefined, ...(system ? { open: system } : {}), extents: length ? [{ offset, length }] : [], read: () => { if (!inside) throw new FormatError('This partition lies outside the image'); return bytes.slice(offset, offset + length) },
    })
    if (length && !item.extended) { areas.push([offset, offset + length]); regions.push({ kind: 'partition', label: `Partition ${item.number}`, path, extents: [{ offset, length }] }) }
  }

  const gaps = []
  let end = 0
  for (const [from, to] of [...areas.sort((a, b) => a[0] - b[0]), [bytes.length, bytes.length]]) { if (from > end) gaps.push({ offset: end, length: from - end }); end = Math.max(end, to) }
  let lost = 0
  gaps.forEach((gap, i) => {
    const path = `/$Unpartitioned-${i + 1}`, raw = bytes.subarray(gap.offset, gap.offset + gap.length), blank = isZero(raw)
    entries.push({ path, dir: false, size: gap.length, times: {}, virtual: true, startSector: Math.floor(gap.offset / unit), sectors: Math.ceil(gap.length / unit), content: blank ? 'zeros only' : 'has data', extents: [gap], read: () => raw.slice() })
    regions.push({ kind: 'unpartitioned', label: 'Unpartitioned', path, blank, extents: [gap] })
    if (!blank) for (const volume of lostVolumes(bytes, gap, unit)) {
      entries.push({ path: `/$LostVolume-${++lost}`, dir: false, size: volume.length, times: {}, virtual: true, startSector: volume.offset / unit, sectors: volume.length / unit, fileSystem: NAMES[volume.type], open: volume.type, note: 'Not in the partition table. Found by its boot sector or superblock in unpartitioned space.', extents: [{ offset: volume.offset, length: volume.length }], read: () => bytes.slice(volume.offset, volume.offset + volume.length) })
    }
  })
  if (lost) warnings.push(`${count(lost, 'volume')} found in unpartitioned space: see /$LostVolume-1`)
  return { type: 'disk', label: `${scheme} disk`, info: { ...info, 'Sector size': unit, Sectors: total(), Partitions: found.length, 'Unpartitioned areas': gaps.length }, warnings, entries, extra: { type: 'disk', bytes, sector: unit, regions } }
}

function mismatch(type, system) {
  const claims = /NTFS/.test(type) ? ['ntfs'] : /FAT|EFI/.test(type) ? ['fat'] : /Linux/.test(type) ? ['ext4'] : /Basic data|recovery/.test(type) ? ['ntfs', 'fat'] : null
  return claims !== null && !claims.includes(system)
}

/** Volumes in a gap. A copy of a boot sector or superblock inside a volume must not count as the start of another one. */
function lostVolumes(bytes, gap, unit) {
  const out = [], end = gap.offset + gap.length
  for (let at = Math.ceil(gap.offset / unit) * unit; at + 4096 <= end && out.length < 16; at += unit) {
    if (isZero(bytes.subarray(at, at + 16)) && u16(bytes, at + 1080) !== 0xef53) continue
    const raw = bytes.subarray(at, end), type = volumeType(raw)
    if (!type) continue
    const length = type === 'ntfs' ? (Number(u64(raw, 40)) + 1) * u16(raw, 11) : type === 'fat' ? (u16(raw, 19) || u32(raw, 32)) * u16(raw, 11) : u32(raw, 1028) * 2 ** (10 + u32(raw, 1048))
    if (!(length >= 4096) || length > raw.length || (type === 'ext4' && u16(raw, 1114)) || length % unit) continue
    out.push({ type, offset: at, length })
    at += length - unit
  }
  return out
}
