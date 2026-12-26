/**
 * Time units of application data. A database or a preference file stores a bare number; nothing in the file names the
 * unit. It is either known from the application's published schema or assumed from the column name and the size of the
 * values, and every stamp made here says which column and which unit were used.
 */
import { fromCocoa, fromCocoaNs, fromFiletime, fromIso, fromUnix, fromUnixMs, fromUnixNs, fromUnixUs, fromWebkit } from '../time.js'

/**
 * 2005-01-01 and 2035-01-01 in Unix seconds. Inside these years the value ranges of the units do not overlap, except that a
 * FILETIME of today looks like Mac nanoseconds of early 2005. Apple stores nanoseconds since 2017, so those start in 2010.
 */
const FROM = 1104537600, FROM_2010 = 1262304000, TO = 2051222400, SINCE_1601 = 11644473600, SINCE_2001 = -978307200
const range = (perSecond, shift = 0, from = FROM) => [(from + shift) * perSecond, (TO + shift) * perSecond]
/** Fractions exist only in REAL columns; whole numbers go through BigInt so that no digit is lost. */
const whole = value => typeof value === 'number' ? BigInt(Math.trunc(value)) : BigInt(value)
const seconds = value => typeof value === 'number' && !Number.isInteger(value) ? { ...fromUnixMs(Math.round(value * 1000)), raw: String(value), source: 'Unix seconds' } : fromUnix(value)
/** Days since noon on 24 November 4714 BC, SQLite's own form for dates in REAL columns, rounded the way SQLite rounds. */
const julian = value => { const stamp = fromUnixMs(Math.floor(Number(value) * 86400000 + 0.5) - 210866760000000); return stamp && { ...stamp, raw: String(value), source: 'Julian day number' } }

const UNITS = [
  { id: 'unix-s', label: 'Unix seconds', range: range(1), read: seconds },
  { id: 'unix-ms', label: 'Unix milliseconds', range: range(1e3), read: value => fromUnixMs(whole(value)) },
  { id: 'unix-us', label: 'Unix microseconds', range: range(1e6), read: value => fromUnixUs(whole(value)) },
  { id: 'unix-ns', label: 'Unix nanoseconds', range: range(1e9), read: value => fromUnixNs(whole(value)) },
  { id: 'webkit', label: 'WebKit microseconds since 1601', range: range(1e6, SINCE_1601), read: value => fromWebkit(whole(value)) },
  { id: 'mac-s', label: 'Mac absolute seconds since 2001', range: range(1, SINCE_2001), read: value => fromCocoa(value) },
  { id: 'mac-ns', label: 'Mac absolute nanoseconds since 2001', range: range(1e9, SINCE_2001, FROM_2010), read: value => fromCocoaNs(whole(value)) },
  { id: 'filetime', label: 'Windows FILETIME', range: range(1e7, SINCE_1601), read: value => fromFiletime(whole(value)) },
  { id: 'julian', label: 'Julian day number', range: [2453371.5, 2464328.5], fractions: true, read: julian },
  { id: 'iso', label: 'Date text', range: null, read: value => fromIso(value) },
]
const BY_ID = new Map(UNITS.map(unit => [unit.id, unit]))
export const unitLabel = id => BY_ID.get(id)?.label ?? null

/** A stamp for a stored value, or null when it is empty, zero or not a number. It says which column and unit it came from. */
export function stampOf(value, id, column) {
  const unit = BY_ID.get(id)
  if (!unit || value === null || value === undefined || value === '') return null
  if (id === 'iso') { const stamp = typeof value === 'string' ? fromIso(value) : null; return stamp && { ...stamp, unit: id, source: `${column}: ${stamp.source}` } }
  // Values can arrive as exact decimal text, because results never carry a BigInt.
  const number = typeof value === 'string' ? (/^-?\d{1,19}$/.test(value) ? BigInt(value) : /^-?\d+\.\d+$/.test(value) ? Number(value) : null) : value
  if (typeof number !== 'bigint' && !(typeof number === 'number' && Number.isFinite(number))) return null
  const stamp = unit.read(number)
  return stamp && { ...stamp, unit: id, source: `${column}: ${stamp.source}` }
}

const NAME = /(?:time|date|stamp|utc|when|creat|modif|updat|access|expir|visit|receiv|sent|deliver|opened|seen|played|installed|birth|login|sync|last_|(?:^|_)(?:at|on|ts|ms)$|[a-z](?:At|On|Ts)$)/i
const NOT_A_TIME = /(?:duration|timeout|interval|offset|zone|count|size|bytes|_id$|version)/i
const SAMPLE = 200
/** The unit in which every sampled value falls between 2005 and 2035, for a column whose name suggests a time. */
export function guessUnit(name, values) {
  if (!NAME.test(name) || NOT_A_TIME.test(name)) return null
  const sample = values.filter(value => value !== null && value !== undefined && value !== 0 && value !== '').slice(0, SAMPLE)
  if (!sample.length) return null
  if (sample.every(value => typeof value === 'string')) return sample.every(value => fromIso(value)) ? 'iso' : null
  // A Julian day is a whole number only at noon, so a column without any fraction holds something else.
  const fractions = sample.some(value => typeof value === 'number' && !Number.isInteger(value))
  return UNITS.find(({ range: limits, fractions: needed }) => limits && (!needed || fractions) && sample.every(value => (typeof value === 'number' || typeof value === 'bigint') && value >= limits[0] && value < limits[1]))?.id ?? null
}
