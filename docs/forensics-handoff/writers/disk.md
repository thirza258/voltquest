# Disk family: how to write disk evidence and how to refer to it

Writer: `scripts/forensics_cases/lib/disk.py`. Reader: `frontend/src/engine/forensics/formats/disk.js` and `disk-*.js`.
Every example below is a complete program. Run it from the repository root. Inside a case module, replace the first three lines by `from ..lib.clock import …` and
`from ..lib.disk import …`, and pass `.data` to `case.evidence(...)` instead of writing it to a file in the last line.

## 1. Rules that hold for every writer

- Files are passed as `File(...)` or as a dict with the same keys. **List order is time order**: something that reuses the space
  of a deleted file stands after it in the list. Missing parent directories are created.
- Times are aware datetimes from `lib/clock.py`. Defaults: `created` = creation of the volume, `modified` = `created`,
  `accessed` and `changed` = `modified`. A directory on NTFS and ext4 counts as modified when something in it was created or deleted.
- `deleted=<datetime>` deletes a file (`True` is enough on FAT and NTFS). Its content stays intact until another file takes the space:
  `over="/path/of/deleted"` writes onto its clusters (from cluster `over_at` on), `reuse="/path/of/deleted"` takes its directory
  slot (FAT), MFT record (NTFS) or inode (ext4).
- `slack=b"..."` leaves older bytes behind the end of a file, `runs=(1, 2)` stores it in pieces, `stray=[...]` puts data into
  free clusters for carving.
- The result is an `Image`: `.data` (bytes for `case.evidence`), `.files` (what was written: path, id, size, extents, sha256),
  `.stray` (`(offset, length)` of data without an owner), `.info`, `.find(path)`, and `.ref(path)`, which gives the path as the
  workbench lists it, with the metadata address when the entry is deleted. **Use `.ref()` instead of typing ids.**
- The same input gives the same bytes on every computer. Input that cannot be laid out raises `ValueError` with a reason.
- A field that a file system cannot store is **ignored without a message**. FAT uses `attributes` and `short`; NTFS uses `attributes`, `streams`,
  `names`, `owner` and `resident`; ext4 uses `mode`, `uid`, `gid` and `link`.
- Size inside the case pack: an NTFS volume costs about 122 KB compressed, whatever its size, because of its `$UpCase` table. FAT
  and ext4 cost 1 to 5 KB plus their files.

## 2. One example per writer

### `ntfs(files, *, size, created, label, serial, cluster=4096, first_record=64, log_size=65536, usn=None, usn_start=0, owner, stray=())`

```python
import sys; sys.path.insert(0, "scripts")
from forensics_cases.lib.clock import WIB, at
from forensics_cases.lib.disk import File, ntfs, zone_identifier

def day(text): return at(f"2026-03-{text}", WIB)

volume = ntfs([
    File("/Users/ana/notes.txt", b"resident content\r\n", created=day("01 09:00:00"), modified=day("03 10:11:12.654321"), attributes="ra"),
    File("/Users/ana/setup.exe", b"MZ" + bytes(4000), created=day("04 11:00:00"), streams={"Zone.Identifier": zone_identifier("https://files.example/setup.exe")}),
    File("/Users/ana/plan.txt", b"secret plan\n" * 500, created=day("05 09:00:00"), deleted=day("09 09:00:00")),
    File("/Users/ana/photo.jpg", b"\xFF\xD8\xFF" + b"P" * 9000, created=day("05 10:00:00"), deleted=day("09 09:01:00")),
    File("/Users/ana/new.bin", b"N" * 5000, created=day("10 09:00:00"), over="/Users/ana/photo.jpg", over_at=1),   # photo.jpg: partly overwritten
    # Timestomping: $STANDARD_INFORMATION says 2009, $FILE_NAME (names) still has the real time.
    File("/Windows/Temp/svc.dll", b"MZ" + b"\x90" * 1500, created=at("2009-07-14 01:14:24"), changed=day("08 04:07:00.5"),
         names=dict.fromkeys(("created", "modified", "changed", "accessed"), day("08 04:05:06.789"))),
], size=1 << 20, created=day("01 08:00:00"), label="DATA", stray=[b"GIF89a, a rest in free space"], usn=[
    dict(path="/Users/ana/plan.txt", reason="FILE_CREATE|CLOSE", time=day("05 09:00:00")),
    dict(path="/Users/ana/new.bin", reason="RENAME_OLD_NAME", time=day("10 09:01:00"), name="download.part"),
    dict(path="wiper.exe", reason="FILE_DELETE|CLOSE", time=day("10 10:00:00"), entry=(200, 4), parent=(66, 1)),    # gone from the MFT
])
assert "EV-001:" + volume.ref("/Users/ana/plan.txt") == "EV-001:/Users/ana/plan.txt#68-2"
assert volume.ref("/Users/ana/setup.exe:Zone.Identifier") == "/Users/ana/setup.exe:Zone.Identifier"
open(sys.argv[1] if len(sys.argv) > 1 else "/dev/null", "wb").write(volume.data)
```

More NTFS options: `owner="S-1-5-21-…"` per file or for the volume, `resident=False` keeps small content out of the MFT record,
`File("/", streams=…)` sets times and streams of the root directory, `usn_start=8192` begins the journal behind a sparse part,
`attributes` takes `r`, `h`, `s`, `a`. Reasons are the names in `USN_REASONS`, joined with `|`. `$LogFile` is a valid empty log
(`info["logFile"]` says so).

### `fat(files, *, size, created, tz, label, serial, cluster=2048, bits=None, root_entries=512, media=0xF8, oem="MSDOS5.0", stray=())`

```python
import sys; sys.path.insert(0, "scripts")
from forensics_cases.lib.clock import WIB, at
from forensics_cases.lib.disk import File, fat

def day(text): return at(f"2026-03-{text}", WIB)

stick = fat([
    File("/README.TXT", b"Plain 8.3 name\r\n", created=day("01 09:00:01.250"), modified=day("01 09:00:02")),
    File("/Reports/Quarterly report 2026 final.docx", b"REPORT " * 900, created=day("02 09:00:00"), accessed=day("20 08:00:00"), slack=b"older bytes behind the end"),
    File("/Reports/plan.doc", b"PLAN " * 1500, created=day("05 11:00:00"), deleted=True),
    File("/Reports/Budget draft with a long name.xlsx", b"BUDGET " * 1200, created=day("06 11:00:00"), deleted=True),
], size=1 << 20, cluster=1024, bits=12, created=day("01 08:00:00"), tz=WIB, label="USB STICK")
assert stick.ref("/Reports/plan.doc") == "/Reports/_lan.doc#553"        # a deleted 8.3 name has lost its first character
assert stick.ref("/Reports/Budget draft with a long name.xlsx").startswith("/Reports/Budget draft with a long name.xlsx#")
open(sys.argv[1] if len(sys.argv) > 1 else "/dev/null", "wb").write(stick.data)
```

The cluster count decides between FAT12 (below 4085) and FAT16. FAT12: `size=1 << 20, cluster=1024`; FAT16: `size=4 << 20, cluster=512`.
`bits` only asserts the result. FAT32 is read but not written.

### `ext4(files, *, size, created, label, uuid, block=1024, inodes=128, journal=False, wipe_names=False, mounted_at="/", written=None, stray=())`

```python
import sys; sys.path.insert(0, "scripts")
from forensics_cases.lib.clock import at
from forensics_cases.lib.disk import File, ext4

ana = dict(uid=1000, gid=1000)
linux = ext4([
    File("/home/ana", dir=True, mode=0o750, created=at("2026-03-01 08:05:00"), **ana),
    File("/home/ana/notes.txt", b"notes\n" * 40, mode=0o640, created=at("2026-03-01 09:00:01.123456"), modified=at("2026-03-02 09:05:02.654321"), **ana),
    File("/home/ana/link", link="notes.txt", created=at("2026-03-01 10:00:00"), **ana),
    File("/home/ana/photo.jpg", b"\xFF\xD8\xFF" + b"P" * 8000, created=at("2026-03-03 09:00:00"), deleted=at("2026-03-20 10:05:00"), **ana),
], size=2 << 20, created=at("2026-03-01 08:00:00"), label="EVIDENCE", journal=True)
assert linux.ref("/home/ana/photo.jpg") == "/home/ana/photo.jpg#16"      # size 0: a deletion clears the inode
open(sys.argv[1] if len(sys.argv) > 1 else "/dev/null", "wb").write(linux.data)
```

`deleted` has to be a datetime here. With `journal=True` (from 2 MB on with 1 KB blocks) an older copy of a deleted inode is
listed as `/$FromJournal/home/ana/photo.jpg#16`, and its content can be recovered. Without it, only carving finds the content.
`wipe_names=True` erases deleted names, as Linux 5.13 and later do; the inode is then listed as `/$OrphanFiles/OrphanFile-16`.

### `gpt(volumes, *, disk_size, disk_guid, align=2048, tail=b"")`

```python
import sys; sys.path.insert(0, "scripts")
from forensics_cases.lib.clock import WIB, at
from forensics_cases.lib.disk import File, Part, ext4, fat, gpt

start = at("2026-03-01 08:00:00", WIB)
boot = fat([File("/EFI/BOOT/BOOTX64.EFI", b"MZ")], size=256 << 10, cluster=512, created=start, tz=WIB, label="BOOT")
data = ext4([File("/srv/list.csv", b"item;value\n")], size=512 << 10, created=start, label="root")
disk = gpt([Part(boot, "efi", name="EFI system partition"), Part(data, name="root", before=b"note left between two partitions")], disk_size=4 << 20, align=128)
assert [item["path"] for item in disk.files] == ["/p1", "/p2"]
assert f"EV-001:{disk.ref('/p2')}:{data.ref('/srv/list.csv')}" == "EV-001:/p2:/srv/list.csv"
open(sys.argv[1] if len(sys.argv) > 1 else "/dev/null", "wb").write(disk.data)
```

### `mbr(volumes, *, disk_size, signature=0x5E1D0C47, align=2048, tail=b"")`

```python
import sys; sys.path.insert(0, "scripts")
from forensics_cases.lib.clock import WIB, at
from forensics_cases.lib.disk import File, Part, ext4, fat, mbr

start = at("2026-03-01 08:00:00", WIB)
stick = fat([File("/a.txt", b"on FAT")], size=256 << 10, cluster=512, created=start, tz=WIB)
linux = ext4([File("/a.txt", b"on ext4")], size=256 << 10, inodes=32, created=start)
disk = mbr([Part(stick, active=True), Part(linux, logical=True), Part(stick, logical=True)], disk_size=2 << 20, align=128, tail=b"data behind the last partition")
assert [item["path"] for item in disk.files] == ["/p1", "/p5", "/p6"]    # logical partitions are listed last and count from 5
open(sys.argv[1] if len(sys.argv) > 1 else "/dev/null", "wb").write(disk.data)
```

`Part(volume, kind, name, start, size, before, logical, active, guid, attributes)`: `kind` is a key of `MBR_TYPES` or `GPT_TYPES` and is
chosen to fit the volume when left out. `volume` may also be raw bytes.

### `zone_identifier(host="", referrer="", zone=3) -> bytes`

Content of a `Zone.Identifier` stream (the mark of the web); see the NTFS example.

### As an E01, VMDK or VHDX file

`lib/images.py` wraps `disk.data`. References and operations below give the same results on the wrapped file as on the raw image;
`EV-001:/$Image` is the decoded disk itself. Offsets in results count on the decoded disk. The exception is a snapshot delta: `disk.layout`
refuses it until it is merged with its parent, no files are listed, and `disk.carve` works on the blocks it has and adds a note.

```python
import sys; sys.path.insert(0, "scripts")
from forensics_cases.lib.clock import WIB, at
from forensics_cases.lib.disk import File, fat, gpt
from forensics_cases.lib.images import e01

start = at("2026-03-01 08:00:00", WIB)
disk = gpt([fat([File("/a.txt", b"on FAT")], size=256 << 10, cluster=512, created=start, tz=WIB)], disk_size=1 << 20, align=128)
image = e01(disk.data, case_number="VQ-2026-014", evidence_number="EV-001", description="USB stick", examiner="R. Wibisana", acquired=at("2026-03-02 09:00:00", WIB), tz=WIB, compression="best")
open(sys.argv[1] if len(sys.argv) > 1 else "/dev/null", "wb").write(image)
```

## 3. References and record ids

| What | Reference | Id form |
|---|---|---|
| File on an image that is one volume | `EV-001:/Users/ana/notes.txt` | none needed |
| File on a partitioned disk | `EV-001:/p1:/Users/ana/notes.txt` | partition number: GPT position, MBR slot 1 to 4, logical from 5 |
| Deleted entry | `EV-001:/Users/ana/plan.txt#68-2` | always give the id; without it the live entry with that path is meant |
| NTFS id | `68-2` | MFT record and sequence number as they are in the record now. A deletion adds one to the sequence |
| ext id | `16` | inode |
| FAT id | `553` | directory slot as Sleuth Kit counts it (16 per sector, the first slot of the root directory is 3) |
| NTFS stream | `EV-001:/Users/ana/setup.exe:Zone.Identifier` | same id as its file; `EV-001:/:name` hangs on the root directory |
| Change journal | `EV-001:/$Extend/$UsnJrnl:$J#usn/80` | `usn/<number>`; the number is the byte offset in the stream |

Change journal, shell links and jump lists store the MFT reference from before a deletion. The entry field `fileReference` has that
form: file `68-2` has `fileReference` `68-1`, and the journal says `68-1`.

Entries that no file wrote:

| Path | Meaning |
|---|---|
| `/$Unallocated` | all free clusters behind one another; the usual target for carving |
| `/$OrphanFiles/<name>` | deleted entry whose directory is gone; `OrphanFile-<number>` when the name is gone too |
| `/$FromJournal/<path>#<inode>` | ext3/ext4: a deleted file as an older inode in the journal describes it |
| `/$Journal` | ext3/ext4: the journal itself |
| `/$MBR`, `/$Reserved`, `/$FAT1`, `/$FAT2` | FAT: areas in front of the clusters. NTFS lists its own system files (`/$MFT`, `/$Boot`, …) |
| `/$Unpartitioned-1`, … | space that no partition covers; `content` is `zeros only` or `has data` |
| `/$LostVolume-1`, … | a volume found in that space; open it as `EV-001:/$LostVolume-1:/path` |

A path that occurs twice among live entries (damage only) gets its id in the name: `/a.txt (5)`. Name-only entries, for example an
older name of a reused inode or MFT record, have no content: `fs.list`, `disk.istat` and `fs.stat` describe them (`fs.stat` with the
reason in `problem`), while `fs.read` answers with an error that says why.

## 4. Entry fields (`fs.list`, and `entry` of `fs.stat`)

- All: `path`, `dir`, `size`, `id`, `times`, `deleted`, `allocated`, `extents` (`{offset, length}` in bytes of the volume; `offset: null`
  is a hole), and for deleted entries `recovery` (`complete`, `partial`, `overwritten`, `unknown`) with `recoveryNote`. `foundIn` says
  where a leftover name was found.
- `times`: `created`, `modified`, `changed` (not on FAT), `accessed`, `deleted` (ext only). NTFS and ext are UTC. FAT times have
  `zone: 'local'` and need the clock of the case; the FAT access time is a date only.
- NTFS: `fileReference`, `fnCreated`, `fnModified`, `fnChanged`, `fnAccessed` (times from `$FILE_NAME`, for timestomping), `owner` (SID),
  `attributes` (`Read-only, Hidden, …`), `resident`, `links`, `streamOf`.
- FAT: `shortName`, `firstCluster`, `attributes`. ext: `mode` (`0640`), `permissions` (`-rw-r-----`), `uid`, `gid`, `links`, `linkTarget`, `kind`.
- Partitions: `partitionType`, `typeCode`, `partitionName`, `partitionGuid`, `startSector`, `endSector`, `sectors`, `attributes`, `active`, `logical`,
  `fileSystem`, `note` (type and content do not fit).

## 5. Operations

References to E01, VMDK and VHDX files work everywhere a raw image does. Offsets are bytes. `imageOffset` is the position in the
evidence item (for a wrapped image: on the decoded disk), `offset` the position in the volume or area that was asked for.

| Operation | Arguments | Result (for proofs: `select` path) |
|---|---|---|
| `fs.list` | `{ref}` of the image or partition | `entries[]` with the fields above, `info`, `warnings`. `["entries", "path=/p1", "startSector"]`, `["info", "Volume label"]` |
| `disk.istat` | `{ref}` of an entry, or `{ref: volume, id}` | `id`, `size`, `recovery`, `facts[] {name, value}`, `times[] {source, created, modified, changed, accessed}` (first `$STANDARD_INFORMATION`, then `$FILE_NAME`), `attributes[] {type, name, resident, size, allocated, runs[] {cluster, count, offset}}`, `record[]`, `remnants[]` (old names in a directory index), `versions[]` (older inode copies), `slack {size, used}`. `["times", 1, "created", "iso"]`, `["facts", "name=File reference", "value"]` |
| `disk.slack` | `{ref}` of a file | `length`, `used`, `preview` (readable text), `rows`. Of a volume: `files[] {path, length, used, preview}`. `["files", "path=/notes.txt", "preview"]` |
| `disk.layout` | `{ref}` of image or volume | `level` (`disk` or `volume`), `segments[] {kind, label, offset, length, imageOffset}`, `totals {kind: bytes}`, `slack`, `areas[]`. Kinds: `metadata`, `allocated`, `deleted`, `unallocated`, `unowned`, `bad`, `outside`; on a disk `partition`, `unpartitioned` |
| `disk.carve` | `{ref, types?, align?, limit?}`; types `jpeg png gif pdf zip gzip sqlite` | `hits[] {type, extension, offset, length, endFound, valid, check, detail, imageOffset, name}`. `valid`: `true` checksum matches, `null` structure fits but the format has none, `false` does not fit. `["hits", "type=png", "imageOffset"]` |
| `disk.carveExtract` | `{ref, offset, length, type}` of a hit | adds a derived item (`DV-001`, method `Carved by signature`) and returns `{id, name, size, sha256}` |
| `records.open` | `{ref: "…:/$Extend/$UsnJrnl:$J", type: "usnjrnl"}` | `rows[]` with `cells {time, name, reason, file, parent, type, usn}`. Give the type, and see the note on the missing tab at the top. `["rows", "id=usn/80", "cells", "reason"]` |

`disk.istat` with `id: "5"` (NTFS) or `id: "2"` (ext) describes the root directory.

## 6. What to keep in mind when you build a case

- `recovery: 'complete'` means that no other file uses the clusters now. The engine cannot know more, and its note says so. A deleted FAT
  file that was stored in pieces is also called complete, with the note that one piece was assumed.
- Sleuth Kit shows names from the slack of an NTFS index only when their times lie before 2020; this reader has no such limit.
- Deleting an ext4 file clears its size and block list. Recovery needs the journal (`journal=True`) or carving.
- Not written: `$LogFile` transactions, 8.3 aliases and compressed or encrypted files on NTFS, FAT32, exFAT, ext4 with 64bit,
  metadata_csum, flex_bg, hashed directories or extended attributes. A file on ext4 has at most four pieces, an NTFS cluster at most
  4096 bytes, and an ext4 volume one block group (8 MB with 1 KB blocks).
