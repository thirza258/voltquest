import { describe, expect, it } from 'vitest'
import { hexToBytes, bytesToHex } from './bytes.js'
import { SBOX } from './aes.js'
import { seeded } from './random.js'
import { TIMING_MODEL, bytesCompared, candidateSeed, comparisonTime, cpaAttack, expectedCorrelation, matchingPrefix, pearson, powerTraces, timingAttack, welchFromStats, welchT } from './sidechannel.js'

describe("Welch's t-test and Pearson correlation", () => {
  it("matches values computed independently in Python (fractions/decimal and statistics.correlation)", () => {
    // python3: exact Fraction arithmetic, Decimal square root (40 digits):
    // t = 4.037340936266992510963779280663504375243, df = 8.522296046964159695210117623738661892028
    const a = [10.2, 11.5, 9.8, 12.1, 10.9, 11.3]
    const b = [9.1, 8.7, 9.9, 10.2, 8.8, 9.5, 9.0]
    const test = welchT(a, b)
    expect(test.t).toBeCloseTo(4.037340936266992, 12)
    expect(test.df).toBeCloseTo(8.52229604696416, 12)
    expect(welchT(b, a).t).toBeCloseTo(-4.037340936266992, 12)
    const mean = list => list.reduce((x, y) => x + y, 0) / list.length
    const variance = list => list.reduce((x, y) => x + (y - mean(list)) ** 2, 0) / (list.length - 1)
    expect(welchFromStats(6, mean(a), variance(a), 7, mean(b), variance(b)).t).toBeCloseTo(4.037340936266992, 12)
    // python3: statistics.correlation([4,3,5,2,6,4,1,5,3,4], [4.2,2.9,5.3,2.2,5.8,3.7,1.4,4.6,3.3,4.4])
    expect(pearson([4, 3, 5, 2, 6, 4, 1, 5, 3, 4], [4.2, 2.9, 5.3, 2.2, 5.8, 3.7, 1.4, 4.6, 3.3, 4.4])).toBeCloseTo(0.9818283577872068, 12)
  })
  it('handles zero variance and rejects tiny groups', () => {
    expect(welchT([1, 1, 1], [1, 1]).t).toBe(0)
    expect(welchT([2, 2], [1, 1]).t).toBe(Infinity)
    expect(() => welchT([1], [1, 2])).toThrow()
    expect(pearson([1, 1, 1], [1, 2, 3])).toBe(0)
  })
})

describe('timing model', () => {
  const secret = hexToBytes('7f3a9c')
  it('charges 40 ns plus 6 ns per byte compared, the model of the course 22 companion', () => {
    expect(TIMING_MODEL).toEqual({ baseNs: 40, perByteNs: 6 })
    expect(matchingPrefix(hexToBytes('7f3a00'), secret)).toBe(2)
    expect(bytesCompared(hexToBytes('000000'), secret)).toBe(1)
    expect(comparisonTime(hexToBytes('000000'), secret)).toBe(46)
    expect(comparisonTime(hexToBytes('7f0000'), secret)).toBe(52)
    // The last byte changes nothing: right or wrong, all three bytes are compared.
    expect(comparisonTime(hexToBytes('7f3a00'), secret)).toBe(58)
    expect(comparisonTime(secret, secret)).toBe(58)
    expect(comparisonTime(hexToBytes('000000'), secret, 'constant-time')).toBe(58)
  })
  it('recovers the secret byte by byte from an early-exit comparison and flags the leak (seed 11)', async () => {
    const result = await timingAttack({ secret, comparison: 'early-exit', noise: 2, samples: 50, seed: 11 })
    expect(bytesToHex(result.recovered)).toBe('7f3a9c')
    expect(result.success).toBe(true)
    expect(result.welch.t).toBeGreaterThan(4.5)
    expect(result.welch.leak).toBe(true)
    expect(result.positions.map(position => position.method)).toEqual(['timing', 'timing', 'accepted'])
    for (const position of result.positions.slice(0, 2)) {
      expect(position.zScore).toBeGreaterThan(10)
      expect(position.t).toBeGreaterThan(4.5)
    }
    // No timing signal in the last byte.
    expect(Math.abs(result.positions[2].t)).toBeLessThan(4.5)
    expect(result.measurements).toBe(256 * 50 * 3)
  })
  it('gives no signal with a constant-time comparison', async () => {
    const result = await timingAttack({ secret, comparison: 'constant-time', noise: 2, samples: 50, seed: 11 })
    expect(Math.abs(result.welch.t)).toBeLessThan(4.5)
    expect(result.welch.leak).toBe(false)
    for (const position of result.positions) {
      expect(position.zScore).toBeLessThan(4.5)
      expect(Math.abs(position.t)).toBeLessThan(4.5)
    }
    expect(result.success).toBe(false)
    const noiseless = await timingAttack({ secret, comparison: 'constant-time', noise: 0, samples: 5, seed: 11 })
    expect(noiseless.welch.t).toBe(0)
    for (const position of noiseless.positions) expect(position.means.every(value => value === 58)).toBe(true)
  })
  it('mostly fails at 20 ns of noise with 50 samples and always succeeds with 500 (seeds 1-12)', async () => {
    let lucky = 0
    for (let seed = 1; seed <= 12; seed++) {
      const few = await timingAttack({ secret, noise: 20, samples: 50, seed })
      if (few.success) lucky++
      const many = await timingAttack({ secret, noise: 20, samples: 500, seed })
      expect(many.success, `seed ${seed}, 500 samples`).toBe(true)
      expect(many.welch.leak, `seed ${seed}, 500 samples`).toBe(true)
    }
    expect(lucky).toBeLessThanOrEqual(3)
    expect((await timingAttack({ secret, noise: 20, samples: 50, seed: 11 })).success).toBe(false)
  })
  it("reports the matching-vs-other t of the actual timings (replayed and checked with the Python-verified welchT)", async () => {
    const short = hexToBytes('7f3a')
    const result = await timingAttack({ secret: short, noise: 2, samples: 3, seed: 5 })
    const timings = Array.from({ length: 256 }, (_, candidate) => {
      const rng = seeded(candidateSeed(5, 0, candidate))
      const base = comparisonTime(Uint8Array.of(candidate, 0), short)
      return Array.from({ length: 3 }, () => base + 2 * rng.gaussian())
    })
    const others = timings.filter((_, candidate) => candidate !== 0x7f).flat()
    expect(result.positions[0].t).toBeCloseTo(welchT(timings[0x7f], others).t, 8)
    expect(result.positions[0].means[0x10]).toBeCloseTo(timings[0x10].reduce((a, b) => a + b, 0) / 3, 10)
    expect(result.welch.t).toBe(result.positions[0].t)
  })
  it('extends the same measurements when the sample count grows', async () => {
    const few = await timingAttack({ secret, noise: 20, samples: 100, seed: 11 })
    const many = await timingAttack({ secret, noise: 20, samples: 200, seed: 11 })
    const rng = seeded(candidateSeed(11, 0, 0x12))
    const draws = Array.from({ length: 200 }, () => comparisonTime(Uint8Array.of(0x12, 0, 0), secret) + 20 * rng.gaussian())
    expect(few.positions[0].means[0x12]).toBeCloseTo(draws.slice(0, 100).reduce((a, b) => a + b, 0) / 100, 9)
    expect(many.positions[0].means[0x12]).toBeCloseTo(draws.reduce((a, b) => a + b, 0) / 200, 9)
  })
  it('measures exact model times without noise and validates its inputs', async () => {
    const result = await timingAttack({ secret, noise: 0, samples: 2, seed: 1 })
    expect(result.positions[1].means[0x3a]).toBe(58)
    expect(result.positions[1].means[0x3b]).toBe(52)
    expect(result.positions[1].t).toBe(Infinity)
    await expect(timingAttack({ secret: new Uint8Array(17), samples: 50 })).rejects.toThrow()
    await expect(timingAttack({ secret, samples: 501 })).rejects.toThrow()
    await expect(timingAttack({ secret, noise: 21 })).rejects.toThrow()
  })
})

describe('correlation power analysis', () => {
  it('models the Hamming weight of the FIPS 197 S-box output', () => {
    // FIPS 197 §5.1.1: S(0x53) = 0xed; S(0x00) = 0x63.
    expect(SBOX[0x53]).toBe(0xed)
    const { plaintexts, leakage } = powerTraces({ keyByte: 0x2b, traces: 50, noise: 0, seed: 3 })
    for (let i = 0; i < 50; i++) {
      const value = SBOX[plaintexts[i] ^ 0x2b]
      expect(leakage[i]).toBe(value.toString(2).split('').filter(bit => bit === '1').length)
    }
  })
  it('recovers the key byte with 400 traces at noise 1 for several seeds', async () => {
    for (const seed of [11, 1, 2, 3, 4, 5]) {
      const { plaintexts, leakage } = powerTraces({ keyByte: 0x2b, traces: 400, noise: 1, seed })
      const result = await cpaAttack({ plaintexts, leakage, key: 0x2b })
      expect(result.best, `seed ${seed}`).toBe(0x2b)
      expect(result.keyRank).toBe(1)
      expect(result.disclosure).toBeLessThanOrEqual(400)
      expect(Math.abs(result.correlations[0x2b])).toBeGreaterThan(0.7)
    }
    expect(expectedCorrelation(1)).toBeCloseTo(0.8165, 4)
  })
  it('reaches correlation 1 without noise and agrees with a direct Pearson computation', async () => {
    const { plaintexts, leakage } = powerTraces({ keyByte: 0x2b, traces: 200, noise: 0.5, seed: 7 })
    const result = await cpaAttack({ plaintexts, leakage, key: 0x2b })
    const weight = value => value.toString(2).split('').filter(bit => bit === '1').length
    for (const guess of [0x00, 0x2b, 0x7f]) {
      expect(result.correlations[guess]).toBeCloseTo(pearson(Array.from(plaintexts, p => weight(SBOX[p ^ guess])), Array.from(leakage)), 9)
    }
    const clean = powerTraces({ keyByte: 0x2b, traces: 100, noise: 0, seed: 7 })
    expect((await cpaAttack({ ...clean, key: 0x2b })).correlations[0x2b]).toBeCloseTo(1, 9)
  })
  it('fails with too few traces and high noise, and against a masked implementation', async () => {
    const few = powerTraces({ keyByte: 0x2b, traces: 10, noise: 4, seed: 11 })
    const fewResult = await cpaAttack({ ...few, key: 0x2b })
    expect(fewResult.best).not.toBe(0x2b)
    expect(fewResult.disclosure).toBeNull()
    let wins = 0
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const data = powerTraces({ keyByte: 0x2b, traces: 10, noise: 4, seed })
      if ((await cpaAttack({ ...data, key: 0x2b })).success) wins++
    }
    expect(wins).toBeLessThanOrEqual(3)
    for (const seed of [11, 1, 2]) {
      const masked = powerTraces({ keyByte: 0x2b, traces: 2000, noise: 1, masked: true, seed })
      const result = await cpaAttack({ ...masked, key: 0x2b })
      expect(result.success, `masked seed ${seed}`).toBe(false)
      expect(Math.abs(result.correlations[0x2b])).toBeLessThan(0.1)
    }
  })
})
