/**
 * File identification from content. A name or extension is only a label: `identify` reports what the bytes
 * are and whether the extension agrees.
 */
import { be32, cstring, indexOf, isAscii, isZero, u16, u32, encode, text } from './bytes.js'
import { isConsoleLog } from './formats/firmware-console.js'
import { isNvs } from './formats/firmware-nvs.js'
import { isEspFlash, isOtadata } from './formats/firmware-table.js'
import { isUbootEnv } from './formats/firmware-uboot.js'

const at = (offset, ...values) => b => values.every((value, i) => value === null || b[offset + i] === value)
const ascii = (value, offset = 0) => b => isAscii(b, offset, value)
const zipHas = name => b => isAscii(b, 0, 'PK\u0003\u0004') && indexOf(b, encode(name)) >= 0

/** True when a tar file has a top-level member of one of these names. Reads headers only. */
function tarHas(b, names) {
  if (!isAscii(b, 257, 'ustar')) return false
  for (let at = 0, i = 0; at + 512 <= b.length && b[at] !== 0 && i < 1000; i++) {
    if (names.includes(cstring(b, at, 100))) return true
    const size = parseInt(cstring(b, at + 124, 12).trim() || '0', 8)
    if (!Number.isFinite(size)) return false
    at += 512 + Math.ceil(size / 512) * 512
  }
  return false
}

/** Order matters: specific tests come before the containers they are built on. */
export const SIGNATURES = [
  { type: 'sqlite', label: 'SQLite 3 database', mime: 'application/vnd.sqlite3', ext: ['db', 'sqlite', 'sqlite3', ''], test: ascii('SQLite format 3\0') },
  { type: 'sqlite-wal', label: 'SQLite write-ahead log', mime: 'application/octet-stream', ext: ['db-wal', 'sqlite-wal', 'wal', ''], test: b => b.length >= 32 && [0x377f0682, 0x377f0683].includes(be32(b, 0)) },
  { type: 'sqlite-journal', label: 'SQLite rollback journal', mime: 'application/octet-stream', ext: [''], test: b => b.length >= 28 && be32(b, 0) === 0xd9d505f9 && be32(b, 4) === 0x20a163d7 },
  { type: 'evtx', label: 'Windows event log (EVTX)', mime: 'application/octet-stream', ext: ['evtx'], test: ascii('ElfFile\0') },
  { type: 'regf', label: 'Windows registry hive', mime: 'application/octet-stream', ext: ['', 'dat', 'hve'], test: ascii('regf') },
  { type: 'prefetch', label: 'Windows Prefetch (SCCA)', mime: 'application/octet-stream', ext: ['pf'], test: ascii('SCCA', 4) },
  { type: 'prefetch-mam', label: 'Compressed Windows 10+ Prefetch (MAM)', mime: 'application/octet-stream', ext: ['pf'], test: ascii('MAM\u0004') },
  { type: 'lnk', label: 'Windows shell link', mime: 'application/x-ms-shortcut', ext: ['lnk'], test: at(0, 0x4c, 0, 0, 0, 0x01, 0x14, 0x02, 0) },
  { type: 'cfb', label: 'OLE compound file', mime: 'application/x-ole-storage', ext: ['doc', 'xls', 'ppt', 'msg', 'msi', 'automaticdestinations-ms', ''], test: at(0, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1) },
  { type: 'pcapng', label: 'PCAPNG capture', mime: 'application/x-pcapng', ext: ['pcapng'], test: b => b.length >= 12 && be32(b, 0) === 0x0a0d0d0a && [0x1a2b3c4d, 0x4d3c2b1a].includes(be32(b, 8)) },
  { type: 'pcap', label: 'PCAP capture', mime: 'application/vnd.tcpdump.pcap', ext: ['pcap', 'cap'], test: b => b.length >= 24 && [0xa1b2c3d4, 0xd4c3b2a1, 0xa1b23c4d, 0x4d3cb2a1].includes(be32(b, 0)) },
  { type: 'e01', label: 'EnCase/EWF evidence file (E01)', mime: 'application/octet-stream', ext: ['e01', 's01', 'ewf'], test: at(0, 0x45, 0x56, 0x46, 0x09, 0x0d, 0x0a, 0xff, 0x00) },
  { type: 'vhdx', label: 'Hyper-V virtual disk (VHDX)', mime: 'application/octet-stream', ext: ['vhdx', 'avhdx'], test: ascii('vhdxfile') },
  { type: 'vmdk', label: 'VMware virtual disk (sparse VMDK)', mime: 'application/octet-stream', ext: ['vmdk'], test: ascii('KDMV') },
  { type: 'android-backup', label: 'Android backup', mime: 'application/octet-stream', ext: ['ab'], test: ascii('ANDROID BACKUP\n') },
  { type: 'bplist', label: 'Binary property list', mime: 'application/x-plist', ext: ['plist', 'mdplist', ''], test: ascii('bplist0') },
  { type: 'docx', label: 'Word document (OOXML)', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: ['docx'], test: zipHas('word/document.xml') },
  { type: 'xlsx', label: 'Excel workbook (OOXML)', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: ['xlsx'], test: zipHas('xl/workbook.xml') },
  { type: 'apk', label: 'Android package', mime: 'application/vnd.android.package-archive', ext: ['apk'], test: zipHas('AndroidManifest.xml') },
  { type: 'zip', label: 'ZIP archive', mime: 'application/zip', ext: ['zip'], test: b => isAscii(b, 0, 'PK\u0003\u0004') || isAscii(b, 0, 'PK\u0005\u0006') },
  { type: 'gzip', label: 'gzip data', mime: 'application/gzip', ext: ['gz', 'tgz'], test: at(0, 0x1f, 0x8b, 8) },
  { type: 'oci-image', label: 'Container image archive', mime: 'application/x-tar', ext: ['tar'], test: b => tarHas(b, ['oci-layout', 'manifest.json']) },
  { type: 'tar', label: 'tar archive', mime: 'application/x-tar', ext: ['tar'], test: ascii('ustar', 257) },
  { type: 'cpio', label: 'cpio archive', mime: 'application/x-cpio', ext: ['cpio'], test: b => isAscii(b, 0, '07070') },
  { type: 'pdf', label: 'PDF document', mime: 'application/pdf', ext: ['pdf'], test: ascii('%PDF-') },
  { type: 'png', label: 'PNG image', mime: 'image/png', ext: ['png'], test: at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) },
  { type: 'jpeg', label: 'JPEG image', mime: 'image/jpeg', ext: ['jpg', 'jpeg'], test: at(0, 0xff, 0xd8, 0xff) },
  { type: 'gif', label: 'GIF image', mime: 'image/gif', ext: ['gif'], test: b => isAscii(b, 0, 'GIF87a') || isAscii(b, 0, 'GIF89a') },
  { type: 'elf', label: 'ELF executable', mime: 'application/x-elf', ext: ['', 'so', 'bin', 'elf'], test: at(0, 0x7f, 0x45, 0x4c, 0x46) },
  { type: 'pe', label: 'Windows executable (PE)', mime: 'application/vnd.microsoft.portable-executable', ext: ['exe', 'dll', 'sys', 'bin'], test: b => b.length > 0x40 && isAscii(b, 0, 'MZ') && u32(b, 0x3c) + 4 <= b.length && isAscii(b, u32(b, 0x3c), 'PE\0\0') },
  { type: 'littlefs', label: 'LittleFS image', mime: 'application/octet-stream', ext: ['bin', 'img', 'littlefs'], test: ascii('littlefs', 8) },
  { type: 'uimage', label: 'U-Boot image', mime: 'application/octet-stream', ext: ['img', 'bin', 'uimage'], test: at(0, 0x27, 0x05, 0x19, 0x56) },
  { type: 'esp-flash', label: 'ESP32 flash dump', mime: 'application/octet-stream', ext: ['bin'], test: isEspFlash },
  { type: 'esp-app', label: 'ESP32 application image', mime: 'application/octet-stream', ext: ['bin'], test: b => b.length > 32 && b[0] === 0xe9 && b[1] > 0 && b[1] <= 16 && b[12] <= 32 },
  { type: 'esp-nvs', label: 'ESP32 NVS partition', mime: 'application/octet-stream', ext: ['bin'], test: isNvs },
  { type: 'esp-otadata', label: 'ESP32 OTA data', mime: 'application/octet-stream', ext: ['bin'], test: isOtadata },
  { type: 'uboot-env', label: 'U-Boot environment', mime: 'application/octet-stream', ext: ['bin'], test: isUbootEnv },
  { type: 'disk', label: 'Disk or volume image', mime: 'application/octet-stream', ext: ['dd', 'raw', 'img', 'bin', '001'], test: b => b.length >= 2048 && b.length % 512 === 0 && ((b[510] === 0x55 && b[511] === 0xaa) || u16(b, 1080) === 0xef53 || isAscii(b, 512, 'EFI PART') || isAscii(b, b.length - 509, 'NTFS    ')) },
]

const TEXT_TYPES = [
  { type: 'vmsd', label: 'VMware snapshot list (VMSD)', mime: 'text/plain', ext: ['vmsd'], test: s => /^snapshot(?:\d*\.(?:uid|displayName)|\.(?:lastUID|numSnapshots)) = "/m.test(s) },
  { type: 'plist', label: 'XML property list', mime: 'application/xml', ext: ['plist'], test: s => /<!DOCTYPE plist|<plist[\s>]/.test(s.slice(0, 400)) },
  { type: 'eml', label: 'Email message', mime: 'message/rfc822', ext: ['eml'], test: s => /^(?:Return-Path|Received|Delivered-To|From|MIME-Version|Date|Message-ID|X-[\w-]+): /im.test(s.slice(0, 300)) && /^(?:From|To|Subject): /im.test(s.slice(0, 8000)) && /^[\w-]+: /.test(s) },
  { type: 'json', label: 'JSON document', mime: 'application/json', ext: ['json'], test: s => { if (!/^\s*[[{]/.test(s)) return false; try { JSON.parse(s); return true } catch { return false } } },
  { type: 'jsonl', label: 'JSON Lines log', mime: 'application/x-ndjson', ext: ['jsonl', 'ndjson', 'log', 'json'], test: s => { const lines = s.split('\n').filter(line => line.trim()); if (lines.length < 1 || !lines[0].startsWith('{')) return false; try { lines.slice(0, 5).forEach(JSON.parse); return true } catch { return false } } },
  { type: 'mbox', label: 'mbox mailbox', mime: 'application/mbox', ext: ['mbox', ''], test: s => /^From \S+.*\d{4}\r?\n[\w-]+: /.test(s) },
  { type: 'xml', label: 'XML document', mime: 'application/xml', ext: ['xml'], test: s => /^\uFEFF?\s*<\?xml/.test(s) },
  { type: 'html', label: 'HTML document', mime: 'text/html', ext: ['html', 'htm'], test: s => /^\s*<(?:!doctype html|html)/i.test(s) },
  { type: 'esp-uart', label: 'ESP32 serial log', mime: 'text/plain', ext: ['log'], test: isConsoleLog },
  { type: 'csv', label: 'CSV table', mime: 'text/csv', ext: ['csv'], test: (s, name) => /\.csv$/i.test(name) && s.split('\n')[0].includes(',') },
]

/** Formats without a signature: the name decides, and the label says so. The first two are special cases of a format above, which stays the expected one for their extension. */
const NAMED_TYPES = [
  { type: 'sandbox-report', label: 'Sandbox report (CAPE JSON)', mime: 'application/json', ext: ['json'], test: b => b[0] === 0x7b && /"version"\s*:\s*"[\d.]+-CAPE"/.test(text(b.subarray(0, 1 << 20))) },
  { type: 'ios-backup', label: 'iPhone or iPad backup in a ZIP archive', mime: 'application/zip', ext: ['zip'], test: b => zipHas('Manifest.db')(b) && zipHas('Info.plist')(b) },
  { type: 'android-prefs', label: 'Android preferences (shared_prefs)', mime: 'application/xml', ext: ['xml'], test: b => (b[0] === 0x3c || b[0] === 0xef) && /^\uFEFF?\s*<\?xml[^>]*\?>\s*<map[\s>/]/.test(text(b.subarray(0, 400))) },
  { type: 'recycle-info', label: 'Recycle Bin record ($I)', mime: 'application/octet-stream', ext: [], anyExtension: true, test: (b, name) => /^\$I/.test(name.split('/').pop()) && b.length >= 28 && b.length <= 2048 && [1, 2].includes(b[0]) && isZero(b.subarray(1, 8)) },
  { type: 'jumplist-custom', label: 'Jump list, custom destinations (by name)', mime: 'application/octet-stream', ext: ['customdestinations-ms'], test: (b, name) => /\.customdestinations-ms$/i.test(name) },
  { type: 'usnjrnl', label: 'NTFS change journal ($UsnJrnl:$J)', mime: 'application/octet-stream', ext: [], test: (b, name) => /\$J$/.test(name) },
  { type: 'memory', label: 'Memory image (by name)', mime: 'application/octet-stream', ext: ['mem', 'vmem'], test: (b, name) => /\.v?mem$/i.test(name) },
]

/** True when a sample is readable text (UTF-8 without control characters other than whitespace). */
export function looksText(b) {
  const sample = b.subarray(0, 4096)
  if (!sample.length) return false
  let odd = 0
  for (const [i, byte] of sample.entries()) {
    if (byte === 0) return false
    // ESC [ starts a colour code, as in a saved terminal or serial log.
    if (byte < 9 || (byte > 13 && byte < 32 && !(byte === 27 && sample[i + 1] === 0x5b)) || byte === 127) odd++
  }
  if (odd / sample.length > 0.02) return false
  return !text(sample.subarray(0, Math.max(0, sample.length - 4))).includes('\uFFFD')
}

export const extensionOf = name => { const base = String(name).split('/').pop(), dot = base.lastIndexOf('.'); return dot > 0 ? base.slice(dot + 1).toLowerCase() : '' }

/** `{ type, label, mime, extension, mismatch }`: `mismatch` is true when the name claims another format. */
export function identify(bytes, name = '') {
  const extension = extensionOf(name)
  const report = found => ({
    type: found.type, label: found.label, mime: found.mime, extension,
    mismatch: !found.anyExtension && extension !== '' && !found.ext.includes(extension) && Boolean(knownExtension(extension)),
    expected: knownExtension(extension)?.label ?? null,
  })
  if (!bytes.length) return { type: 'empty', label: 'Empty file', mime: 'application/x-empty', extension, mismatch: false, expected: null }
  for (const entry of NAMED_TYPES) if (entry.test(bytes, String(name))) return report(entry)
  for (const entry of SIGNATURES) { try { if (entry.test(bytes)) return report(entry) } catch { /* too short for this test */ } }
  if (looksText(bytes)) {
    const sample = text(bytes.subarray(0, 256 * 1024))
    // JSON has to parse as a whole, so a sample is not enough for a long document.
    for (const entry of TEXT_TYPES) if (entry.test(entry.type === 'json' && bytes.length > 256 * 1024 ? text(bytes.subarray(0, 8 * 1024 * 1024)) : sample, name)) return report(entry)
    return report({ type: 'text', label: 'Plain text', mime: 'text/plain', ext: ['txt', 'log', 'md', 'ini', 'cfg', 'conf', 'sh', 'ps1', 'py', 'yml', 'yaml', 'service', 'csv', 'eml', 'xml', 'json', 'jsonl', 'html', 'plist'] })
  }
  return report({ type: 'data', label: 'Unrecognized binary data', mime: 'application/octet-stream', ext: ['bin', 'dat', 'raw', 'dd', 'img', 'cache', 'tmp'] })
}
function knownExtension(extension) {
  return extension ? [...SIGNATURES, ...TEXT_TYPES, ...NAMED_TYPES].find(entry => entry.ext.includes(extension)) ?? null : null
}
