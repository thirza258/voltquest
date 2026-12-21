import { describe, expect, it } from 'vitest'
import { seeded } from './random.js'
import {
  centered, checkPaillierPrimes, dghvDecrypt, dghvEncrypt, paillierAdd, paillierDecrypt, paillierEncrypt, paillierKeys,
  paillierScalar, parseOps, randomUnit, runNoiseCircuit,
} from './homomorphic.js'

// Expected values computed independently in Python 3 (pow(·, ·, n²), math.lcm, pow(λ, -1, n)).
describe('Paillier with g = n + 1', () => {
  const keys = paillierKeys(293n, 433n)
  it('derives n, n², λ and μ', () => {
    expect([keys.n, keys.n2, keys.lambda, keys.mu]).toEqual([126869n, 16095743161n, 31536n, 42173n])
    expect(keys.g).toBe(126870n)
  })
  it('encrypts with the given r and decrypts with L(u) = (u − 1)/n', () => {
    const c1 = paillierEncrypt(keys, 42n, 17n)
    const c2 = paillierEncrypt(keys, 58n, 101n)
    expect([c1.c, c2.c]).toEqual([6946069532n, 13594632729n])
    expect(c1.gm).toBe(1n + 42n * keys.n)
    const opened = paillierDecrypt(keys, c1.c)
    expect([opened.u, opened.L, opened.m]).toEqual([7082081319n, 55822n, 42n])
    expect(paillierDecrypt(keys, c2.c).m).toBe(58n)
  })
  it('adds plaintexts by multiplying ciphertexts and scales them by exponentiation', () => {
    const c1 = paillierEncrypt(keys, 42n, 17n).c
    const c2 = paillierEncrypt(keys, 58n, 101n).c
    const sum = paillierAdd(keys, c1, c2)
    const scaled = paillierScalar(keys, c1, 3n)
    expect([sum, scaled]).toEqual([7266983978n, 8110635443n])
    expect(paillierDecrypt(keys, sum).m).toBe(100n)
    expect(paillierDecrypt(keys, scaled).m).toBe(126n)
    // Sums wrap modulo n (Python: (126000 + 1000) mod 126869 = 131).
    const wrapped = paillierAdd(keys, paillierEncrypt(keys, 126000n, 5n).c, paillierEncrypt(keys, 1000n, 7n).c)
    expect(paillierDecrypt(keys, wrapped).m).toBe(131n)
  })
  it('is randomized and checks its inputs', () => {
    expect(paillierEncrypt(keys, 42n, 18n).c).not.toBe(paillierEncrypt(keys, 42n, 17n).c)
    expect(() => paillierEncrypt(keys, 126869n, 17n)).toThrow(/m < n/)
    expect(() => paillierEncrypt(keys, 1n, 293n)).toThrow(/coprime/)
    expect(checkPaillierPrimes(293n, 293n)).toMatch(/different/)
    expect(checkPaillierPrimes(3n, 7n)).toMatch(/gcd/)
    expect(checkPaillierPrimes(291n, 433n)).toMatch(/not an odd prime/)
    const r = randomUnit(keys.n, seeded(8))
    expect(r > 0n && r < keys.n && r % 293n !== 0n && r % 433n !== 0n).toBe(true)
  })
})

describe('DGHV-style integer bit scheme', () => {
  // Python: p = 12345701 (odd, 24 bits), q₀ = 98765, x₀ = p·q₀ = 1219323159265.
  const keys = { p: 12345701n, x0: 12345701n * 98765n }
  it('encrypts, decrypts and adds and multiplies noise (Python reference values)', () => {
    const a = dghvEncrypt(keys, 1, 9n, 4000001n)
    const b = dghvEncrypt(keys, 1, -7n, 3999999n)
    expect([keys.x0, a.c, b.c]).toEqual([1219323159265n, 609889975120n, 609865283686n])
    expect([dghvDecrypt(keys, a.c).remainder, dghvDecrypt(keys, b.c).remainder]).toEqual([19n, -13n])
    const sum = (a.c + b.c) % keys.x0
    const product = (a.c * b.c) % keys.x0
    expect([sum, product]).toEqual([432099541n, 287309153425n])
    expect(dghvDecrypt(keys, sum)).toEqual({ bit: 0, remainder: 6n })
    expect(dghvDecrypt(keys, product)).toEqual({ bit: 1, remainder: -247n })
  })
  it('fails once the noise passes p/2 (Python: 3001 · 5801 = 17408801 > 6172850)', () => {
    const c1 = dghvEncrypt(keys, 1, 1500n, 7n).c
    const c2 = dghvEncrypt(keys, 1, 2900n, 11n).c
    const product = (c1 * c2) % keys.x0
    expect([c1, c2, product]).toEqual([86422908n, 135808512n, 981130267271n])
    expect(dghvDecrypt(keys, product)).toEqual({ bit: 0, remainder: 5063100n })
    expect(centered(keys.p - 1n, keys.p)).toBe(-1n)
  })
  it('runs a chain of operations whose noise grows until decryption fails', () => {
    const run = runNoiseCircuit({ ops: 'add,mul,mul,mul,mul,mul', secretBits: 24, noiseBits: 4, rng: seeded(8) })
    expect(run.keys.p % 2n).toBe(1n)
    expect(run.keys.p.toString(2)).toHaveLength(24)
    for (const step of run.steps) {
      // The tracked noise is the real one: c ≡ noise (mod p), whatever happens to decryption.
      expect(((step.c - step.noise) % run.keys.p + run.keys.p) % run.keys.p).toBe(0n)
      expect(step.within).toBe((step.noise < 0n ? -step.noise : step.noise) <= run.limit)
      if (step.within) expect(step.decrypted).toBe(step.plain)
    }
    expect(run.steps[0].noiseBits).toBe(5)
    expect(run.firstFailure).not.toBeNull()
    const noise = run.steps.map(step => step.noiseBits)
    for (let i = 2; i < noise.length; i++) expect(noise[i]).toBeGreaterThan(noise[i - 1])
  })
  it('keeps every step correct with Refresh (a simulation of bootstrapping)', () => {
    const plain = runNoiseCircuit({ ops: 'add,mul,mul,mul,mul,mul', secretBits: 24, noiseBits: 4, rng: seeded(8) })
    const refreshed = runNoiseCircuit({ ops: 'add,mul,mul,mul,mul,mul', secretBits: 24, noiseBits: 4, rng: seeded(8), refreshRng: seeded(9), refresh: true })
    expect(refreshed.refreshes).toBeGreaterThan(0)
    expect(refreshed.firstFailure).toBeNull()
    expect(refreshed.steps.filter(step => step.op === 'refresh').every(step => step.simulated && step.noiseBits === 5)).toBe(true)
    expect(refreshed.final.plain).toBe(plain.final.plain)
    expect(refreshed.final.decrypted).toBe(refreshed.final.plain)
    // Nothing to rescue: the final result is refreshed once.
    const short = runNoiseCircuit({ ops: 'add', secretBits: 24, noiseBits: 4, rng: seeded(8), refreshRng: seeded(9), refresh: true })
    expect(short.steps.at(-1)).toMatchObject({ op: 'refresh', final: true })
  })
  it('parses and bounds the operation list', () => {
    expect(parseOps(' add, MUL ,mul')).toEqual(['add', 'mul', 'mul'])
    expect(() => parseOps('add,xor')).toThrow(/xor/)
    expect(() => parseOps('')).toThrow(/at least one/)
    expect(() => parseOps(Array(21).fill('add').join(','))).toThrow(/at most 20/)
  })
})
