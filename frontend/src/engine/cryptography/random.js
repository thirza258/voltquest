/**
 * Random-number teaching kit (tool `randomness`): a seeded generator for reproducible labs, weak
 * generators to attack (LCG, middle-square, xorshift, a clock-seeded LCG), statistics, LCG prediction
 * and time-seed recovery. Nothing here is a CSPRNG; secure randomness comes from crypto.getRandomValues.
 */

/** mulberry32: a small seeded PRNG so simulations replay exactly. Not for secrets. */
export function seeded(seed) {
  let a = (Number(seed) >>> 0) || 0x9e3779b9
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    int: n => Math.floor(next() * n),
    bytes: n => Uint8Array.from({ length: n }, () => Math.floor(next() * 256)),
    bigBelow(n) {
      let value = 0n
      for (let i = 0; i < Math.ceil(n.toString(2).length / 16) + 2; i++) value = (value << 16n) | BigInt(Math.floor(next() * 65536))
      return value % n
    },
    gaussian() {
      const u = 1 - next(), v = next()
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
    },
  }
}

/** X₁…X_count of the LCG X_{n+1} = (a·X_n + c) mod m with X₀ = seed (BigInt-exact). */
export function lcgSequence(a, c, m, seed, count) {
  const [A, C, M] = [BigInt(a), BigInt(c), BigInt(m)]
  if (M < 2n) throw new Error('The LCG modulus must be at least 2.')
  if (!Number.isInteger(count) || count < 0 || count > 1_000_000) throw new Error('Generate 0-1,000,000 values.')
  const out = []
  let x = ((BigInt(seed) % M) + M) % M
  for (let i = 0; i < count; i++) {
    x = (A * x + C) % M
    out.push(x)
  }
  return out
}

/** Middle-square (von Neumann): square a d-digit number and keep the middle d digits. */
export function middleSquare(seed, count, digits = 4) {
  const out = []
  let x = BigInt(seed)
  const width = digits * 2
  for (let i = 0; i < count; i++) {
    const square = (x * x).toString().padStart(width, '0')
    x = BigInt(square.slice(digits / 2, digits / 2 + digits))
    out.push(x)
  }
  return out
}

/** Marsaglia's xorshift32 (13, 17, 5). */
export function xorshift32(seed, count) {
  let x = (Number(seed) >>> 0) || 1
  const out = []
  for (let i = 0; i < count; i++) {
    x ^= x << 13; x >>>= 0
    x ^= x >>> 17
    x ^= x << 5; x >>>= 0
    out.push(x)
  }
  return out
}

/** Bytes from integer outputs: the top 8 bits of each value below `range`. */
export function toBytesFromOutputs(values, rangeBits) {
  return Uint8Array.from(values, value => Number((BigInt(value) >> BigInt(Math.max(0, rangeBits - 8))) & 255n))
}

export function byteHistogram(bytes, bins = 16) {
  const counts = Array(bins).fill(0)
  for (const byte of bytes) counts[Math.floor((byte * bins) / 256)] += 1
  return counts
}

/** Shannon entropy of the byte distribution in bits per byte (8 is the maximum). */
export function shannonEntropy(bytes) {
  if (!bytes.length) return 0
  const counts = new Map()
  for (const byte of bytes) counts.set(byte, (counts.get(byte) ?? 0) + 1)
  let h = 0
  for (const count of counts.values()) {
    const p = count / bytes.length
    h -= p * Math.log2(p)
  }
  return h
}

/** Shannon entropy in bits per symbol of any sequence of symbols. */
export function symbolEntropy(symbols) {
  const list = [...symbols]
  if (!list.length) return 0
  const counts = new Map()
  for (const symbol of list) counts.set(symbol, (counts.get(symbol) ?? 0) + 1)
  return [...counts.values()].reduce((h, count) => h - (count / list.length) * Math.log2(count / list.length), 0)
}

/** χ² statistic of observed counts against a uniform expectation. */
export function chiSquaredUniform(counts) {
  const total = counts.reduce((sum, n) => sum + n, 0)
  const expected = total / counts.length
  return expected ? counts.reduce((sum, n) => sum + (n - expected) ** 2 / expected, 0) : 0
}

/** Longest run of equal bits in the bytes (MSB first). */
export function longestRun(bytes) {
  let best = 0, run = 0, last = -1
  for (const byte of bytes) {
    for (let bit = 7; bit >= 0; bit--) {
      const value = (byte >> bit) & 1
      run = value === last ? run + 1 : 1
      last = value
      if (run > best) best = run
    }
  }
  return best
}

/** First repeated value of a sequence: { start, period } or null. */
export function findCycle(values) {
  const seen = new Map()
  for (let i = 0; i < values.length; i++) {
    const key = String(values[i])
    if (seen.has(key)) return { start: seen.get(key), period: i - seen.get(key) }
    seen.set(key, i)
  }
  return null
}

/** Lowest bit of each LCG output: with a power-of-two modulus it alternates. */
export const lowBits = values => values.map(value => Number(BigInt(value) & 1n))

/** Predicts the next outputs of an LCG with known parameters from one observed output. */
export const predictLcg = (a, c, m, observed, count) => lcgSequence(a, c, m, observed, count)

/**
 * Recovers the seed of a clock-seeded LCG from its first two outputs by trying every second of the
 * window [start, start + window). Bounded to 86,400 candidates (one day).
 */
export function recoverTimeSeed({ a, c, m, outputs, start, window }) {
  if (!Number.isInteger(window) || window < 1 || window > 86_400) throw new Error('Search 1-86,400 seconds.')
  const target = outputs.map(String)
  for (let offset = 0; offset < window; offset++) {
    const seed = start + offset
    const first = lcgSequence(a, c, m, seed, target.length).map(String)
    if (first.every((value, i) => value === target[i])) return { seed, tried: offset + 1 }
  }
  return { seed: null, tried: window }
}

/** length × log₂(symbols): the entropy of a uniformly chosen string. */
export const uniformEntropy = (symbols, length) => length * Math.log2(symbols)
