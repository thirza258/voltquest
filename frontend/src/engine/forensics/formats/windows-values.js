/** Small Windows data types that several artifacts share: SIDs, SYSTEMTIME, FAT time pairs, version 1 UUIDs, known folders. */
import { guid, hex, u16, u32, u64 } from '../bytes.js'
import { fromDos, isoFromMs } from '../time.js'

const SID_NAMES = {
  'S-1-0-0': 'Nobody', 'S-1-1-0': 'Everyone', 'S-1-5-7': 'ANONYMOUS LOGON', 'S-1-5-11': 'Authenticated Users', 'S-1-5-18': 'SYSTEM', 'S-1-5-19': 'LOCAL SERVICE', 'S-1-5-20': 'NETWORK SERVICE',
  'S-1-5-32-544': 'Administrators', 'S-1-5-32-545': 'Users', 'S-1-5-32-546': 'Guests', 'S-1-5-32-551': 'Backup Operators', 'S-1-5-32-555': 'Remote Desktop Users',
}
/** `{ text, size }` of a security identifier, or null when the bytes are not one. */
export function sid(b, at, limit = b.length - at) {
  if (limit < 8 || at < 0 || at + limit > b.length || b[at] !== 1 || b[at + 1] > 15) return null
  const count = b[at + 1], size = 8 + count * 4
  if (size > limit) return null
  let authority = 0
  for (let i = 2; i < 8; i++) authority = authority * 256 + b[at + i]
  let text = `S-1-${authority > 0xffffffff ? `0x${authority.toString(16)}` : authority}`
  for (let i = 0; i < count; i++) text += `-${u32(b, at + 8 + i * 4)}`
  return { text, size }
}
/** The built-in name of a well-known SID, or an empty string. Other names are stored in the SAM or in a directory. */
export const sidName = text => SID_NAMES[text] ?? ''

/**
 * SYSTEMTIME: eight 16-bit fields (year, month, weekday, day, hour, minute, second, milliseconds). The structure has
 * no zone, so the caller says what its writer meant.
 */
export function fromSystemtime(b, at, zone = 'local', digits = 3) {
  const [year, month, , day, hour, minute, second, ms] = Array.from({ length: 8 }, (_, i) => u16(b, at + 2 * i))
  if (year < 1601 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59 || ms > 999) return null
  const at0 = Date.UTC(year, month - 1, day, hour, minute, second, ms)
  if (new Date(at0).getUTCDate() !== day) return null
  return { ms: at0, iso: isoFromMs(at0, { zone, fraction: `${String(ms).padStart(3, '0')}0000`.slice(0, digits) }), raw: hex(b.subarray(at, at + 16)), source: 'SYSTEMTIME', zone }
}

/**
 * FAT date and time words inside shell items. Unlike the times of a FAT directory these are UTC: Windows converts the
 * file time before it stores the item (libfwsi format documentation).
 */
export function fromShellDos(b, at) {
  const local = fromDos(u16(b, at), u16(b, at + 2))
  return local && { ...local, iso: `${local.iso}Z`, source: 'FAT time in a shell item, 2 s steps', zone: 'utc' }
}

/** Time and network address of a version 1 UUID (RFC 9562), stored in the Microsoft GUID layout. Null for other versions. */
export function uuidDetails(b, at) {
  const text = guid(b, at)
  if (text[14] !== '1') return { text, stamp: null, mac: null }
  const ticks = (BigInt(u16(b, at + 6) & 0x0fff) << 48n) | (BigInt(u16(b, at + 4)) << 32n) | BigInt(u32(b, at))
  // 100 ns steps since 1582-10-15; the constant is the distance to 1970-01-01.
  const unix = ticks - 122192928000000000n, ms = Number(unix / 10000n)
  const iso = unix > 0n ? isoFromMs(ms, { fraction: String(unix % 10000000n).padStart(7, '0') }) : null
  const node = b.subarray(at + 10, at + 16)
  return { text, stamp: iso ? { ms, iso, raw: String(ticks), source: 'UUID version 1 time', zone: 'utc' } : null, mac: hex(node, ':'), local: Boolean(node[0] & 2), random: Boolean(node[0] & 1) }
}

/** Known folders and shell objects that shortcuts, UserAssist and jump lists name by GUID. */
export const FOLDERS = {
  '20d04fe0-3aea-1069-a2d8-08002b30309d': 'This PC', '031e4825-7b94-4dc3-b131-e946b44c8dd5': 'Libraries', '208d2c60-3aea-1069-a2d7-08002b30309d': 'Network', '645ff040-5081-101b-9f08-00aa002f954e': 'Recycle Bin',
  '59031a47-3f72-44a7-89c5-5595fe6b30ee': 'User folder', '679f85cb-0220-4080-b29b-5540cc05aab6': 'Quick access', '26ee0668-a00a-44d7-9371-beb064c98683': 'Control Panel', '21ec2020-3aea-1069-a2dd-08002b30309d': 'Control Panel (icons)',
  'b4bfcc3a-db2c-424c-b029-7fe99a87c641': 'Desktop', '754ac886-df64-4cba-86b5-f7fbf4fbcef5': 'Desktop', 'd3162b92-9365-467a-956b-92703aca08af': 'Documents', 'fdd39ad0-238f-46af-adb4-6c85480369c7': 'Documents',
  '088e3905-0323-4b02-9826-5d99428e115f': 'Downloads', '374de290-123f-4565-9164-39c4925e467b': 'Downloads', '24ad3ad4-a569-4530-98e1-ab02f9417aa8': 'Pictures', '33e28130-4e1e-4676-835a-98395c3bc3bb': 'Pictures',
  '3dfdf296-dbec-4fb4-81d1-6a3438bcf4de': 'Music', '4bd8d571-6d19-48d3-be97-422220080e43': 'Music', 'f86fa3ab-70d2-4fc7-9c99-fcbf05467f3a': 'Videos', '18989b1d-99b5-455b-841c-ab7c74e4ddfc': 'Videos',
  '1ac14e77-02e7-4e5d-b744-2eb1ae5198b7': 'System32', 'd65231b0-b2f1-4857-a4ce-a8e7c6ea7d27': 'SysWOW64', 'f38bf404-1d43-42f2-9305-67de0b28fc23': 'Windows', '6d809377-6af0-444b-8957-a3773f02200e': 'Program Files', '7c5a40ef-a0fb-4bfc-874a-c0f2e0b9fa8e': 'Program Files (x86)', '905e63b6-c1bf-494e-b29c-65b732d3d21a': 'Program Files',
  '0139d44e-6afe-49f2-8690-3dafcae6ffb8': 'Common Start Menu\\Programs', 'a77f5d77-2e2b-44c3-a6a2-aba601054a51': 'Start Menu\\Programs', '9e3995ab-1f9c-4f13-b827-48b24b6c7174': 'User Pinned', '3eb685db-65f9-4cf6-a03a-e3ef65729f3d': 'AppData\\Roaming', 'f1b32785-6fba-4fcf-9d55-7b8e7f157091': 'AppData\\Local', '62ab5d82-fdc1-4dc3-a9dd-070d1d495d97': 'ProgramData', '0762d272-c50a-4bb0-a382-697dcd729b80': 'Users',
}
export const folderName = value => FOLDERS[value.toLowerCase()] ?? ''

/** A FILETIME that is really one: years 1980 to 2100. Used where a value may also hold something else. */
export function plausibleFiletime(b, at) { const ticks = u64(b, at); return ticks > 119600064000000000n && ticks < 157766880000000000n ? ticks : null }
