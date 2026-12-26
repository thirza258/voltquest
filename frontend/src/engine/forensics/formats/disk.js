/**
 * Disk and volume images: partition tables (MBR, GPT) and the file systems FAT12/16/32, NTFS and ext2/3/4.
 *
 * `disk` opens a whole disk or a bare volume, whichever the bytes are, so `EV-001:/file` works for a volume image and
 * `EV-001:/p1:/file` for a partitioned one. Every opener returns `extra.bytes`, `extra.regions` and, for volumes, `extra.space`
 * and `extra.nodes`, which the operations in disk-ops.js use; a wrapper for another image format has to pass `extra` on.
 */
import { FormatError } from '../bytes.js'
import { openExt } from './disk-ext4.js'
import { openFat } from './disk-fat.js'
import { openNtfs } from './disk-ntfs.js'
import { diskOps } from './disk-ops.js'
import { hasGpt, hasMbr, openPartitions, volumeType } from './disk-partitions.js'
import { readUsnJournal } from './disk-usn.js'

const VOLUMES = { ntfs: openNtfs, fat: openFat, ext4: openExt }

/**
 * A FAT or NTFS boot sector also ends in 55 AA, so it is tested before the partition table. The superblock of ext comes after
 * it: such a block can survive in the gap in front of the first partition when a disk was partitioned later.
 */
function openDisk(bytes) {
  const type = volumeType(bytes)
  if (type && type !== 'ext4') return VOLUMES[type](bytes)
  if (hasGpt(bytes) || hasMbr(bytes)) return openPartitions(bytes)
  if (type) return openExt(bytes)
  // The start is damaged or wiped. NTFS keeps a copy of its boot sector at the end of the volume, ext copies of its superblock further in.
  for (const opener of [openNtfs, openExt]) try { return opener(bytes) } catch (error) { if (!(error instanceof FormatError)) throw error }
  throw new FormatError('No partition table and no FAT, NTFS or ext file system was found at the start of this image. Carving still works on it.')
}

export default {
  openers: { disk: openDisk, ntfs: openNtfs, fat: openFat, ext4: openExt },
  readers: { usnjrnl: readUsnJournal },
  views: { disk: ['layout'], ntfs: ['layout'], fat: ['layout'], ext4: ['layout'] },
  ops: diskOps,
}
