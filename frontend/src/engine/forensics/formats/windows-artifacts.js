/**
 * Meaning of well-known registry data. Every rule belongs to a place in the registry (a path pattern), never to a guess
 * from the bytes alone, so data that only looks like a time stays what it is. A rule returns `{ text, stamp, kind }`:
 * `text` explains the value, `stamp` is a time stored in the data, and `kind` names that time on the timeline.
 */
import { cstring16, guid, hex, isAscii, text16, u16, u32, u64 } from '../bytes.js'
import { fromFiletime, fromUnix, isoFromMs } from '../time.js'
import { folderName, fromSystemtime, plausibleFiletime, sidName } from './windows-values.js'
import { itemPath, serialText, shellItems } from './windows-lnk.js'

export const rot13 = value => value.replace(/[a-z]/gi, letter => String.fromCharCode(letter.charCodeAt(0) + (letter.toLowerCase() < 'n' ? 13 : -13)))
/** `{6D809377-…}\Tool\tool.exe` becomes `{Program Files}\Tool\tool.exe`; unknown folder ids stay as they are. */
export const namedFolder = path => path.replace(/^\{([0-9a-f-]{36})\}/i, (whole, id) => folderName(id) ? `{${folderName(id)}}` : whole)
const filetimeAt = (data, at) => at + 8 <= data.length && plausibleFiletime(data, at) !== null ? fromFiletime(u64(data, at)) : null
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`
const offsetText = minutes => `UTC${minutes < 0 ? '-' : '+'}${String(Math.floor(Math.abs(minutes) / 60)).padStart(2, '0')}:${String(Math.abs(minutes) % 60).padStart(2, '0')}`

/** `Disk&Ven_Fabrikam&Prod_Stick&Rev_1.0` and a serial number, from a key name or from a device path. */
function usbStorage(device, instance = '') {
  const part = name => new RegExp(`&${name}_([^&]*)`, 'i').exec(device)?.[1].replace(/_/g, ' ').trim() ?? ''
  const serial = instance.replace(/&\d+$/, ''), words = [['vendor', part('Ven')], ['product', part('Prod')], ['revision', part('Rev')]].filter(([, value]) => value).map(([name, value]) => `${name} ${value}`)
  // Windows makes up an instance id when the device reports no serial number; such an id has "&" as its second character.
  if (instance) words.push(instance[1] === '&' ? `no serial number of its own (Windows made the id ${instance})` : `serial number ${serial}`)
  return `USB storage device: ${words.join(', ')}`
}

const DEVICE_TIMES = { 0x64: ['Driver installed for the device', 'Device driver installed'], 0x65: ['Device first installed', 'Device first installed'], 0x66: ['Device last connected', 'Device last connected'], 0x67: ['Device last removed', 'Device last removed'] }
const SERVICE_START = ['Starts with the boot loader', 'Starts with the kernel', 'Starts automatically', 'Starts on demand', 'Disabled']
const SERVICE_TYPE = [[0x1, 'kernel driver'], [0x2, 'file system driver'], [0x10, 'own process'], [0x20, 'shared process'], [0x40, 'per-user service'], [0x100, 'interactive']]
const CATEGORY = ['Public network', 'Private network', 'Domain network'], NAME_TYPE = { 0x6: 'Wired network', 0x17: 'VPN', 0x47: 'Wireless network', 0xf3: 'Mobile broadband' }
const USER_ASSIST = { 'cebff5cd-ace2-4f4f-9178-9926f41749ea': 'program', 'f4e57c4b-2036-45f0-a9ab-443bcfe33d9f': 'shortcut' }

/** Most-recently-used order: 32-bit entry names, newest first, ended by 0xffffffff. */
function order(data, nameOf) {
  const list = []
  for (let at = 0; at + 4 <= data.length && u32(data, at) !== 0xffffffff && list.length < 1000; at += 4) list.push(u32(data, at))
  return { text: list.length ? `Newest first: ${list.map(entry => { const name = nameOf(String(entry)); return name ? `${entry} (${name})` : entry }).join(', ')}` : 'The list is empty' }
}
/** TIME_FIELDS of a time zone rule: month, week of the month, hour, minute, …, weekday. */
function changeRule(data) {
  if (data.length < 16) return null
  const [, month, week, hour, minute, , , weekday] = Array.from({ length: 8 }, (_, i) => u16(data, i * 2))
  if (month < 1 || month > 12 || weekday > 6 || week < 1 || week > 5) return month === 0 ? { text: 'No change to or from daylight saving time' } : null
  const day = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][weekday], name = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][month - 1]
  return { text: `${week === 5 ? 'Last' : ['First', 'Second', 'Third', 'Fourth'][week - 1]} ${day} of ${name} at ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` }
}

function userAssist({ name, data, match }) {
  const decoded = namedFolder(rot13(name)), what = USER_ASSIST[match[1].toLowerCase()] ?? 'item'
  if (/^UEME_CTL/.test(decoded) || data.length < 16) return { text: decoded }
  const modern = data.length >= 72, runs = modern ? u32(data, 4) : Math.max(0, u32(data, 4) - 5), stamp = filetimeAt(data, modern ? 60 : 8)
  const focus = modern ? `, in focus ${plural(u32(data, 8), 'time')} for ${(u32(data, 12) / 1000).toFixed(1)} s` : ' (Windows XP counts from 5; the 5 is already subtracted)'
  return { text: `${decoded}: ${what} started ${plural(runs, 'time')}${focus}${stamp ? `, last ${stamp.iso}` : ''}`, stamp, kind: 'Program last started (UserAssist)' }
}
function mountedDevice({ data }) {
  if (data.length === 12) return { text: `Partition of an MBR disk: disk signature ${serialText(u32(data, 0)).replace('-', '')}, starts at byte ${u64(data, 4)}` }
  if (isAscii(data, 0, 'DMIO:ID:') && data.length >= 24) return { text: `GPT partition {${guid(data, 8)}}` }
  const path = text16(data).replace(/\0+$/, ''), usb = /USBSTOR#([^#]+)#([^#]+)#/i.exec(path)
  return usb ? { text: usbStorage(usb[1], usb[2]) } : /^[\\_]\?\?/.test(path) ? { text: `Device path ${path}` } : null
}
/** Entries of the open and save dialogs: an optional program name, then the shell items of a path. */
function dialog({ name, data, match, named }) {
  if (/^MRUListEx$/i.test(name)) return order(data, named)
  if (!/^\d+$/.test(name)) return null
  if (/^LastVisited|^CIDSize/i.test(match[1])) {
    const program = cstring16(data, 0), rest = program.length * 2 + 2, path = /^CIDSize/i.test(match[1]) || rest >= data.length ? '' : itemPath(shellItems(data, rest, data.length - rest).items)
    return { text: path ? `${program} used the folder ${path}` : program }
  }
  return { text: itemPath(shellItems(data, 0, data.length).items) }
}

const RULES = [
  [/\\UserAssist\\\{([0-9a-f-]{36})\}\\Count$/i, userAssist],
  [/\\Explorer\\(?:RecentDocs|WordWheelQuery)(?:\\[^\\]+)?$/i, ({ name, data, named }) => /^MRUListEx$/i.test(name) ? order(data, named) : /^\d+$/.test(name) ? { text: cstring16(data, 0) } : null],
  [/\\Explorer\\RunMRU$/i, ({ name, text, named }) => /^MRUList$/i.test(name) ? { text: `Newest first: ${[...text].map(letter => `${letter} (${named(letter) ?? '?'})`).join(', ')}` } : /^[a-z]$/i.test(name) ? { text: text.replace(/\\1$/, '') } : null],
  [/\\ComDlg32\\(OpenSavePidlMRU|LastVisitedPidlMRU|LastVisitedPidlMRULegacy|CIDSizeMRU)(?:\\[^\\]+)?$/i, dialog],
  [/\\BagMRU(?:\\\d+)*$/i, ({ name, data }) => {
    if (/^MRUListEx$/i.test(name)) return order(data, () => null)
    const item = /^\d+$/.test(name) ? shellItems(data, 0, data.length).items[0] : null
    return item?.name ? { text: `Folder opened in Explorer: ${item.name}` } : null
  }],
  [/\\TypedURLsTime$/i, ({ data }) => { const stamp = filetimeAt(data, 0); return stamp && { text: `Address entered ${stamp.iso}`, stamp, kind: 'Address typed' } }],
  [/(?:^|\\)CurrentVersion\\(?:Policies\\Explorer\\)?(Run|RunOnce)$/i, ({ path, match }) => ({ text: `Starts ${/^RunOnce$/i.test(match[1]) ? 'once, at the next logon' : 'at every logon'} of ${/^Software\\/i.test(path) ? 'this user' : 'any user'}` })],
  [/^(?:ControlSet\d{3}|CurrentControlSet)\\Services\\(?:bam|dam)\\(?:State\\)?UserSettings\\(S-1-[\d-]+)$/i, ({ name, data, match }) => {
    const stamp = name.includes('\\') || name.includes('!') || name.includes('_') ? filetimeAt(data, 0) : null
    return stamp && { text: `${name}: last run ${stamp.iso} by ${sidName(match[1]) || match[1]}`, stamp, kind: 'Program last run (BAM)' }
  }],
  [/^(?:ControlSet\d{3}|CurrentControlSet)\\Services\\Tcpip\\Parameters\\Interfaces\\/i, ({ name, number }) => {
    const label = { leaseobtainedtime: ['Address lease obtained', 'Address lease obtained'], leaseterminatestime: ['Address lease ends', 'Address lease ends'] }[name.toLowerCase()]
    return label && number > 0 && number < 0x7fffffff ? { text: `${label[0]} ${fromUnix(number).iso}`, stamp: fromUnix(number), kind: label[1] } : null
  }],
  [/^(?:ControlSet\d{3}|CurrentControlSet)\\Services\\[^\\]+$/i, ({ name, number }) => {
    if (/^Start$/i.test(name)) return SERVICE_START[number] ? { text: SERVICE_START[number] } : null
    const types = /^Type$/i.test(name) ? SERVICE_TYPE.filter(([bit]) => number & bit).map(([, label]) => label) : []
    return types.length ? { text: `Service type: ${types.join(', ')}` } : null
  }],
  [/^Select$/i, ({ name, number }) => /^(?:Current|Default|Failed|LastKnownGood)$/i.test(name) && number !== null ? { text: number ? `ControlSet${String(number).padStart(3, '0')}` : 'None' } : null],
  [/\\Control\\ComputerName\\(?:Active)?ComputerName$/i, ({ name }) => /^ComputerName$/i.test(name) ? { text: 'Name of this computer' } : null],
  [/\\Control\\TimeZoneInformation$/i, ({ name, number, data }) => {
    if (/^(?:Standard|Daylight)Start$/i.test(name)) return changeRule(data)
    // Bias is a signed number of minutes with UTC = local time + bias, so an offset has the opposite sign.
    if (number === null || !/Bias$/i.test(name)) return null
    const minutes = number | 0
    return /^(?:Active(?:Time)?)?Bias$/i.test(name) ? { text: `${/^Active/i.test(name) ? 'Offset in force' : 'Standard offset'}: ${offsetText(-minutes)}` } : { text: `${minutes} minutes are added to Bias in this season` }
  }],
  [/\\Control\\Windows$/i, ({ name, data }) => { const stamp = /^ShutdownTime$/i.test(name) ? filetimeAt(data, 0) : null; return stamp && { text: `Last clean shutdown ${stamp.iso}`, stamp, kind: 'Last clean shutdown' } }],
  [/^Microsoft\\Windows NT\\CurrentVersion$/i, ({ name, number, data }) => {
    const stamp = /^InstallDate$/i.test(name) && number ? fromUnix(number) : /^InstallTime$/i.test(name) ? filetimeAt(data, 0) : null
    return stamp && { text: `This Windows version was installed ${stamp.iso}`, stamp, kind: 'Windows installed' }
  }],
  [/\\NetworkList\\Profiles\\\{[^\\]+\}$/i, ({ name, number, data, named }) => {
    const time = /^Date(Created|LastConnected)$/i.exec(name), stamp = time && data.length >= 16 ? fromSystemtime(data, 0) : null
    if (stamp) { const kind = /^Created$/i.test(time[1]) ? 'Network first connected' : 'Network last connected'; return { text: `${kind}: ${named('ProfileName') ?? 'unnamed network'}, ${stamp.iso} local time`, stamp, kind } }
    const label = /^Category$/i.test(name) ? CATEGORY[number] : /^NameType$/i.test(name) ? NAME_TYPE[number] : null
    return label ? { text: label } : null
  }],
  [/\\NetworkList\\Signatures\\(?:Unm|M)anaged\\[^\\]+$/i, ({ name, data }) => /^DefaultGatewayMac$/i.test(name) && data.length === 6 ? { text: `Network address of the gateway: ${hex(data, ':')}` } : null],
  [/^MountedDevices$/i, mountedDevice],
  [/\\Properties\\\{83da6326-97a6-4088-9453-a1923f573b29\}\\([0-9a-f]{4,8})(?:\\00000000)?$/i, ({ name, data, path, match }) => {
    const [text, kind] = DEVICE_TIMES[parseInt(match[1], 16)] ?? [], stamp = text && (name === '' || /^Data$/i.test(name)) ? filetimeAt(data, 0) : null
    const device = stamp && decodeKey(path.replace(/\\Properties\\.*$/i, ''))
    return stamp && { text: `${text} ${stamp.iso}${device ? `: ${device}` : ''}`, stamp, kind }
  }],
  [/\\InventoryApplicationFile\\[^\\]+$/i, ({ name, text, named }) => {
    const hash = /^FileId$/i.test(name) ? /^0000([0-9a-f]{40})$/i.exec(text)?.[1] : null
    // Amcache hashes at most the first 31,457,280 bytes, so the value of a larger file matches no full-file SHA-1.
    if (hash) return { text: `SHA-1 ${hash.toLowerCase()}${Number(named('Size')) > 31457280 ? ' of the first 31,457,280 bytes only' : ''}` }
    const link = /^LinkDate$/i.test(name) ? /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(text) : null
    if (!link) return null
    const ms = Date.UTC(link[3], link[1] - 1, link[2], link[4], link[5], link[6]), stamp = { ms, iso: isoFromMs(ms), raw: text, source: 'Amcache LinkDate', zone: 'utc' }
    return { text: `Link time in the program's PE header: ${stamp.iso}`, stamp, kind: 'Program linked (PE header)' }
  }],
]

/**
 * Explains one value, or returns null when its place in the registry has no rule. `value` is `{ name, data, text, number }`;
 * `sibling(name)` returns another value of the same key in the same form.
 */
export function decodeValue(path, value, sibling = () => null) {
  // A list refers to its entries by name; the entry's own explanation is the readable form.
  const named = name => { const other = sibling(name); return other ? (/^\d+$|^[a-z]$/i.test(name) && name !== value.name ? decodeValue(path, other)?.text : null) ?? other.text : null }
  for (const [pattern, run] of RULES) {
    const match = pattern.exec(path)
    if (match) { const found = run({ ...value, path, match, named }); if (found) return { stamp: null, kind: null, ...found } }
  }
  return null
}

/** Explains a key whose name carries information itself. */
export function decodeKey(path) {
  const storage = /\\Enum\\USBSTOR\\([^\\]+)(?:\\([^\\]+))?$/i.exec(path)
  if (storage) return usbStorage(storage[1], storage[2])
  const usb = /\\Enum\\USB\\VID_([0-9a-f]{4})&PID_([0-9a-f]{4})[^\\]*(?:\\([^\\]+))?$/i.exec(path)
  if (usb) return `USB device: vendor id ${usb[1]}, product id ${usb[2]}${usb[3] ? usb[3][1] === '&' ? ', no serial number of its own' : `, serial number ${usb[3]}` : ''}`
  const mount = /\\MountPoints2\\(?:##([^\\#]+)#([^\\]+)|\{([0-9a-f-]{36})\})$/i.exec(path)
  if (mount) return mount[1] ? `Network share this user opened: \\\\${mount[1]}\\${mount[2].replace(/#/g, '\\')}` : `Volume this user opened: {${mount[3]}}`
  const remote = /\\Terminal Server Client\\Servers\\([^\\]+)$/i.exec(path)
  if (remote) return `Remote Desktop connection from this computer to ${remote[1]}`
  const profile = /\\ProfileList\\(S-1-[\d-]+)$/i.exec(path)
  if (profile) return `Profile of ${sidName(profile[1]) || `the account with relative id ${profile[1].split('-').pop()}`}`
  return ''
}
