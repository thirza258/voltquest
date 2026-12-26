/**
 * Timestamp decoding. A stamp keeps the stored value and never pretends to know more than the source does:
 * `{ ms, iso, raw, source, zone }` where zone is 'utc' or 'local'. A 'local' stamp has no UTC meaning until
 * `toUtc` applies a clock setting (offset and measured skew) from the acquisition record.
 */
const pad = (value, width = 2) => String(value).padStart(width, '0')
const EPOCH_1601_MS = 11644473600000n, EPOCH_2001_MS = 978307200000

/** ISO text from epoch milliseconds; `fraction` replaces the milliseconds when the source is finer. */
export function isoFromMs(ms, { fraction = null, zone = 'utc' } = {}) {
  if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) return null
  const date = new Date(ms)
  const year = date.getUTCFullYear()
  const base = `${year < 0 || year > 9999 ? date.toISOString().split('T')[0] : `${pad(year, 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
  const digits = fraction ?? pad(date.getUTCMilliseconds(), 3)
  return `${base}${digits && !/^0+$/.test(digits) ? `.${digits}` : fraction !== null && digits ? `.${digits}` : ''}${zone === 'utc' ? 'Z' : ''}`
}
const stamp = (ms, raw, source, options = {}) => {
  const iso = isoFromMs(ms, options)
  return iso === null ? null : { ms, iso, raw: String(raw), source, zone: options.zone ?? 'utc' }
}
const floorDiv = (a, b) => { const q = a / b; return a % b !== 0n && (a < 0n) !== (b < 0n) ? q - 1n : q }

/** Windows FILETIME: 100 ns ticks since 1601-01-01 UTC. */
export function fromFiletime(value) {
  const ticks = BigInt(value)
  if (ticks <= 0n) return null
  const ms = Number(floorDiv(ticks, 10000n) - EPOCH_1601_MS)
  return stamp(ms, ticks, 'FILETIME', { fraction: pad(Number(ticks % 10000000n), 7) })
}
/** Chromium/WebKit time: microseconds since 1601-01-01 UTC. */
export function fromWebkit(value) {
  const us = BigInt(value)
  if (us <= 0n) return null
  return stamp(Number(floorDiv(us, 1000n) - EPOCH_1601_MS), us, 'WebKit µs since 1601', { fraction: pad(Number(us % 1000000n), 6) })
}
export const fromUnix = seconds => Number(seconds) === 0 ? null : stamp(Number(seconds) * 1000, seconds, 'Unix seconds', { fraction: '' })
export const fromUnixMs = value => Number(value) === 0 ? null : stamp(Number(value), value, 'Unix milliseconds', { fraction: pad(((Number(value) % 1000) + 1000) % 1000, 3) })
export function fromUnixUs(value) {
  const us = BigInt(value)
  return us === 0n ? null : stamp(Number(floorDiv(us, 1000n)), us, 'Unix microseconds', { fraction: pad(Number(((us % 1000000n) + 1000000n) % 1000000n), 6) })
}
export function fromUnixNs(value) {
  const ns = BigInt(value)
  return ns === 0n ? null : stamp(Number(floorDiv(ns, 1000000n)), ns, 'Unix nanoseconds', { fraction: pad(Number(((ns % 1000000000n) + 1000000000n) % 1000000000n), 9) })
}
/** Seconds (possibly fractional) since 2001-01-01 UTC, used by macOS and iOS. */
export const fromCocoa = value => Number(value) === 0 ? null : stamp(Math.round(Number(value) * 1000) + EPOCH_2001_MS, value, 'Mac absolute seconds since 2001')
/** Newer iOS databases store nanoseconds since 2001. */
export function fromCocoaNs(value) {
  const ns = BigInt(value)
  return ns === 0n ? null : stamp(Number(floorDiv(ns, 1000000n)) + EPOCH_2001_MS, ns, 'Mac absolute nanoseconds since 2001')
}
/** FAT date and time words: local time, two-second resolution (creation adds 10 ms units). */
export function fromDos(date, time = 0, tenths = 0) {
  if (!date) return null
  const year = 1980 + (date >> 9), month = (date >> 5) & 15, day = date & 31
  if (month < 1 || month > 12 || day < 1) return null
  const ms = Date.UTC(year, month - 1, day, time >> 11, (time >> 5) & 63, (time & 31) * 2) + tenths * 10
  return stamp(ms, `${date.toString(16)}:${time.toString(16)}`, 'FAT local time', { zone: 'local', fraction: tenths ? pad(ms % 1000, 3) : '' })
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
export const monthIndex = name => MONTHS.indexOf(String(name).slice(0, 3).toLowerCase())

/** ISO 8601 text with Z, an offset, or no zone (which stays local). */
export function fromIso(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?\s*(Z|UTC|[+-]\d{2}:?\d{2})?$/i.exec(String(value).trim())
  if (!match) return null
  const [, y, mo, d, h, mi, s = '0', fraction = '', zone] = match
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31 || +h > 23 || +mi > 59 || +s > 60) return null
  let ms = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) + Number(fraction.padEnd(3, '0').slice(0, 3) || 0)
  if (!zone) return stamp(ms, value, 'ISO 8601 without a zone', { zone: 'local', fraction })
  if (!/^(Z|UTC)$/i.test(zone)) ms -= parseOffset(zone) * 60000
  return stamp(ms, value, 'ISO 8601', { fraction })
}
/** "+07:00", "-0530" or "Z" to minutes east of UTC. */
export function parseOffset(value) {
  if (/^(z|utc)$/i.test(value)) return 0
  const match = /^([+-])(\d{2}):?(\d{2})$/.exec(String(value).trim())
  if (!match || +match[2] > 14 || +match[3] > 59) return NaN
  return (match[1] === '-' ? -1 : 1) * (+match[2] * 60 + +match[3])
}
export const formatOffset = minutes => `${minutes < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`
/** Traditional syslog "Mar  3 14:05:09": no year and no zone. The caller supplies the year. */
export function fromSyslog(value, year) {
  const match = /^([A-Z][a-z]{2})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})/.exec(value)
  if (!match || monthIndex(match[1]) < 0) return null
  return stamp(Date.UTC(year, monthIndex(match[1]), +match[2], +match[3], +match[4], +match[5]), match[0], 'syslog without year or zone', { zone: 'local', fraction: '' })
}
/** Common log format "02/Mar/2026:14:05:09 +0700". */
export function fromClf(value) {
  const match = /^(\d{2})\/([A-Za-z]{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-]\d{4})$/.exec(value)
  if (!match || monthIndex(match[2]) < 0) return null
  const ms = Date.UTC(+match[3], monthIndex(match[2]), +match[1], +match[4], +match[5], +match[6]) - parseOffset(match[7]) * 60000
  return stamp(ms, value, 'web server log', { fraction: '' })
}
/** RFC 5322 dates in mail headers. */
export function fromRfc5322(value) {
  const match = /(?:[A-Z][a-z]{2},\s*)?(\d{1,2})\s+([A-Z][a-z]{2})\s+(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?\s+([+-]\d{4}|GMT|UT|UTC)/.exec(value)
  if (!match || monthIndex(match[2]) < 0) return null
  const offset = /^[A-Z]/.test(match[7]) ? 0 : parseOffset(match[7])
  return stamp(Date.UTC(+match[3], monthIndex(match[2]), +match[1], +match[4], +match[5], +(match[6] ?? 0)) - offset * 60000, match[0], 'RFC 5322 date', { fraction: '' })
}

/**
 * A stamp in UTC under a clock setting `{ offsetMinutes, skewSeconds }`. Skew is how far the device clock was
 * ahead of true time, so it is subtracted. Returns null for a local stamp without a known offset.
 */
export function toUtc(value, clock = {}) {
  if (!value) return null
  const skew = value.otherClock ? 0 : Number(clock.skewSeconds) || 0
  if (value.zone === 'local' && !Number.isFinite(clock.offsetMinutes)) return null
  const ms = value.ms - (value.zone === 'local' ? clock.offsetMinutes * 60000 : 0) - skew * 1000
  return { ...value, ms, iso: isoFromMs(ms), zone: 'utc', adjusted: value.zone === 'local' || skew !== 0 }
}
/** UTC milliseconds shown in a fixed offset, for example "2026-03-02 21:05:09 +07:00". */
export function inZone(ms, offsetMinutes = 0) {
  const iso = isoFromMs(ms + offsetMinutes * 60000)
  return iso === null ? '' : `${iso.replace('T', ' ').replace(/(\.\d+)?Z$/, '')} ${offsetMinutes === 0 ? 'UTC' : formatOffset(offsetMinutes)}`
}

/** Every plausible reading of a raw number, for the timestamp decoder. Implausible years are dropped. */
export function interpretNumber(value) {
  let big
  const clean = String(value).trim()
  if (!/^-?\d+(\.\d+)?$/.test(clean)) return []
  const whole = clean.split('.')[0]
  try { big = BigInt(whole) } catch { return [] }
  const attempts = [
    ['Unix seconds', () => fromUnix(Number(clean))], ['Unix milliseconds', () => fromUnixMs(Number(big))],
    ['Unix microseconds', () => fromUnixUs(big)], ['Unix nanoseconds', () => fromUnixNs(big)],
    ['Windows FILETIME', () => fromFiletime(big)], ['WebKit/Chrome', () => fromWebkit(big)],
    ['Mac absolute seconds', () => fromCocoa(Number(clean))], ['Mac absolute nanoseconds', () => fromCocoaNs(big)],
  ]
  return attempts.flatMap(([label, decode]) => {
    const result = decode()
    if (!result) return []
    // Read in a unit that is too fine, any number lands on the epoch itself, which says nothing.
    if (label.startsWith('Mac') && result.ms - EPOCH_2001_MS < 86400000) return []
    const year = new Date(result.ms).getUTCFullYear()
    return year >= 1990 && year <= 2045 ? [{ label, iso: result.iso, ms: result.ms }] : []
  })
}
