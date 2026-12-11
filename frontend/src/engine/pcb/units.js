/**
 * SI units for the PCB Engineering Studio.
 *
 * Every stored quantity is an SI base unit: metres, volts, amperes, ohms, farads, henries,
 * seconds, watts, kelvin. The interface converts to engineering prefixes only for display, so
 * simulation, DRC and manufacturing always consume the same numbers. See docs/PCB.md.
 */

export const UNIT = Object.freeze({
  metre: 'm',
  volt: 'V',
  ampere: 'A',
  ohm: 'Ω',
  farad: 'F',
  henry: 'H',
  second: 's',
  watt: 'W',
  kelvin: 'K',
  celsius: '°C',
  hertz: 'Hz',
})

const PREFIXES = [
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
  [1e-12, 'p'],
  [1e-15, 'f'],
]

/** Format an SI value with a sensible prefix (3 significant decimals, no trailing zeros). */
export function formatSI(value, unit = '', { digits = 3, space = false } = {}) {
  if (!Number.isFinite(value)) return `— ${unit}`.trim()
  if (value === 0) return `0${space ? ' ' : ''}${unit}`.trim()
  const abs = Math.abs(value)
  let entry = PREFIXES.find(([scale]) => abs >= scale * 0.999)
  if (!entry) entry = PREFIXES[PREFIXES.length - 1]
  const [scale, prefix] = entry
  const scaled = value / scale
  const text = Number(scaled.toFixed(digits)).toString()
  return `${text}${space ? ' ' : ''}${prefix}${unit}`.trim()
}

/** Parse values like `10k`, `4.7 µF`, `100n`, `2.2M` into SI units. */
export function parseSI(input, { unit = '', defaults = {} } = {}) {
  if (typeof input === 'number') return input
  if (input == null) return NaN
  const text = String(input).trim().replace(/,/g, '.')
  if (!text) return NaN
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(G|M|k|m|µ|u|n|p|f)?\s*([A-Za-zΩ°]*)$/i.exec(text)
  if (!match) return NaN
  const value = Number(match[1])
  const prefix = match[2] ?? ''
  const suffix = match[3] ?? ''
  const scales = { G: 1e9, M: 1e6, k: 1e3, m: 1e-3, 'µ': 1e-6, u: 1e-6, n: 1e-9, p: 1e-12, f: 1e-15 }
  if (suffix && unit && !suffix.toLowerCase().startsWith(unit.toLowerCase().slice(0, 1))) {
    const aliases = { ohm: ['ohm', 'r', 'Ω'], volt: ['v'], ampere: ['a'], farad: ['f'], henry: ['h'], second: ['s'], hertz: ['hz'] }
    const allowed = aliases[defaults.quantity] ?? []
    if (allowed.length && !allowed.some((alias) => suffix.toLowerCase().startsWith(alias))) return NaN
  }
  return value * (scales[prefix] ?? 1)
}

/** Convert millimetres (the layout authoring unit) to metres. */
export const mm = (value) => value / 1000
/** Convert metres to millimetres. */
export const toMm = (value) => value * 1000

/** Round a coordinate to the nearest grid step; used for snapping and stable netlist keys. */
export function snap(value, step = 1.27) {
  return Math.round(value / step) * step
}

/** Kelvin from Celsius. */
export const kelvin = (celsius) => celsius + 273.15
/** Celsius from Kelvin. */
export const celsius = (value) => value - 273.15

/** Deterministic 32-bit PRNG (mulberry32); experiments record the seed for replay. */
export function seededRandom(seed) {
  let state = (seed >>> 0) || 1
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Bounded counter used to keep a malformed project from exhausting the tab. */
export function assertLimit(value, limit, label) {
  if (value > limit) throw new Error(`${label} exceeds the teaching limit of ${limit}.`)
  return value
}