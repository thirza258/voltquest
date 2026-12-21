import { createPublicKey, verify, webcrypto } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { concatBytes, utf8 } from './bytes.js'
import { modPow } from './math.js'
import {
  DH_GROUPS, MAX_LOG_STEPS, authenticateShares, babyStepGiantStep, bruteForceLog, elementOrder, exchange, finish, groupStructure,
  manInTheMiddle, residueLeaks, secretError, shareStatement, x25519Exchange,
} from './dh.js'

// Expected values were computed independently with plain Python 3: pow(g, x, p), element orders from
// trial-division factorizations of p − 1, a brute-force logarithm loop and hashlib.sha256 for the toy
// signatures. None of them come from this module.
const subtle = webcrypto.subtle

describe('teaching groups', () => {
  it('reports the order of each generator (all three generate the whole group Z_p*)', () => {
    expect(elementOrder(5n, 23n)).toBe(22n)
    expect(elementOrder(7n, 2039n)).toBe(2038n)
    expect(elementOrder(2n, 1000003n)).toBe(1000002n)
    expect(elementOrder(49n, 2039n)).toBe(1019n) // 7² generates the prime-order subgroup
    expect(elementOrder(22n, 23n)).toBe(2n)
    const p23 = groupStructure(5n, 23n)
    expect(p23).toMatchObject({ order: 22n, cofactor: 1n, generatesAll: true, safePrime: true, smallFactors: [2n, 11n] })
    expect(groupStructure(7n, 2039n)).toMatchObject({ order: 2038n, generatesAll: true, safePrime: true, smallFactors: [2n] })
    const big = groupStructure(2n, 1000003n)
    expect(big).toMatchObject({ order: 1000002n, generatesAll: true, safePrime: false, smallFactors: [2n, 3n] })
    expect(big.factors.map(f => f.p)).toEqual([2n, 3n, 166667n])
  })
  it('exchanges keys: p = 23, g = 5, a = 6, b = 15 gives A = 8, B = 19 and the shared secret 2', () => {
    const run = exchange({ p: 23n, g: 5n, a: 6n, b: 15n })
    expect(run).toMatchObject({ A: 8n, B: 19n, aliceKey: 2n, bobKey: 2n })
    expect(run.steps.A.steps.map(step => step.bit)).toEqual([1, 1, 0])
    expect(exchange({ p: 2039n, g: 7n, a: 1234n, b: 567n })).toMatchObject({ A: 24n, B: 302n, aliceKey: 938n, bobKey: 938n })
    expect(exchange({ p: 1000003n, g: 2n, a: 777777n, b: 424242n })).toMatchObject({ A: 770825n, B: 671432n, aliceKey: 711292n })
    expect(exchange({ p: 1000003n, g: 2n, a: 6n, b: 15n })).toMatchObject({ A: 64n, B: 32768n, aliceKey: 587163n })
  })
  it('validates secrets', () => {
    expect(secretError('6', 'a', 23n)).toBeNull()
    expect(secretError('22', 'a', 23n)).toMatch(/between 1 and p − 2 = 21/)
    expect(secretError('0', 'a', 23n)).toMatch(/between 1/)
    expect(secretError('x', 'a', 23n)).toMatch(/whole number/)
  })
})

describe('passive observer', () => {
  it('recovers exponents by bounded brute force and by baby-step giant-step', () => {
    expect(finish(bruteForceLog(5n, 8n, 23n))).toEqual({ found: true, x: 6n, steps: 6, limit: MAX_LOG_STEPS })
    expect(finish(bruteForceLog(5n, 19n, 23n)).x).toBe(15n)
    expect(finish(bruteForceLog(7n, 24n, 2039n)).x).toBe(1234n)
    expect(finish(bruteForceLog(2n, 770825n, 1000003n))).toMatchObject({ found: true, x: 777777n, steps: 777777 })
    expect(finish(bruteForceLog(2n, 770825n, 1000003n, { maxSteps: 1000 }))).toEqual({ found: false, x: null, steps: 1000, limit: 1000 })
    // The BigInt path (p ≥ 2²⁶): 2^20 mod (2^31 − 1).
    expect(finish(bruteForceLog(2n, 1048576n, 2147483647n)).x).toBe(20n)
    expect(babyStepGiantStep(2n, 770825n, 1000003n, 1000002n)).toMatchObject({ found: true, x: 777777n, m: 1001n })
    expect(babyStepGiantStep(5n, 8n, 23n, 22n)).toMatchObject({ found: true, x: 6n, m: 5n })
    expect(babyStepGiantStep(2n, 770825n, 1000003n, 1000002n).steps).toBeLessThanOrEqual(2002)
  })
  it('yields progress so long searches can pause', () => {
    const generator = bruteForceLog(2n, 770825n, 1000003n, { chunk: 100000 })
    let yields = 0
    for (let next = generator.next(); !next.done; next = generator.next()) yields++
    expect(yields).toBe(7)
  })
  it('reads a mod q from A through the small factors of the group order', () => {
    expect(residueLeaks(5n, 8n, 23n, 22n, [2n, 11n])).toEqual([{ q: 2n, residue: 0n }, { q: 11n, residue: 6n }])
    expect(residueLeaks(2n, 770825n, 1000003n, 1000002n, [2n, 3n])).toEqual([{ q: 2n, residue: 1n }, { q: 3n, residue: 0n }])
    expect(residueLeaks(7n, 24n, 2039n, 2038n, [2n])).toEqual([{ q: 2n, residue: 0n }])
  })
})

describe('active attacker and authentication', () => {
  it('leaves Alice and Bob with different keys, each shared with Mallory', () => {
    for (const { p, g } of Object.values(DH_GROUPS)) {
      const run = manInTheMiddle({ p, g, a: 6n, b: 15n })
      expect(run.aliceKey).not.toBe(run.bobKey)
      expect(run.aliceKey).toBe(run.malloryWithAlice)
      expect(run.bobKey).toBe(run.malloryWithBob)
      expect(run.M1).toBe(modPow(g, run.m1, p))
      expect(run.aliceKey).toBe(modPow(g, 6n * run.m2, p))
      expect(run.m1 >= 2n && run.m1 <= p - 2n).toBe(true)
      expect(run.honestKey).toBe(exchange({ p, g, a: 6n, b: 15n }).aliceKey)
    }
    expect(manInTheMiddle({ p: 23n, g: 5n, a: 6n, b: 15n })).toEqual(manInTheMiddle({ p: 23n, g: 5n, a: 6n, b: 15n }))
  })
  it('signs the shares with toy RSA and detects a substituted share', () => {
    expect(shareStatement('Alice', 'Bob', 23n, 5n, 8n)).toBe('DH share from Alice to Bob: p=23, g=5, share=8')
    const honest = authenticateShares({ p: 23n, g: 5n, A: 8n, B: 19n, receivedByBob: 8n, receivedByAlice: 19n })
    expect(honest.aliceSignature).toMatchObject({ h: 1101n, s: 3016n })
    expect(honest.bobSignature).toMatchObject({ h: 997n, s: 5404n })
    expect(honest.bobCheck.valid && honest.aliceCheck.valid).toBe(true)
    for (const { p, g } of Object.values(DH_GROUPS)) {
      const run = manInTheMiddle({ p, g, a: 6n, b: 15n })
      const attacked = authenticateShares({ p, g, A: run.A, B: run.B, receivedByBob: run.M1, receivedByAlice: run.M2 })
      expect(attacked.bobCheck.valid, `${p}`).toBe(false)
      expect(attacked.aliceCheck.valid, `${p}`).toBe(false)
      const fine = authenticateShares({ p, g, A: run.A, B: run.B, receivedByBob: run.A, receivedByAlice: run.B })
      expect(fine.bobCheck.valid && fine.aliceCheck.valid, `${p}`).toBe(true)
    }
  })
})

describe('real X25519 by Web Crypto', () => {
  it('agrees without an attacker and splits into two Mallory keys under attack', async () => {
    const plain = await x25519Exchange(subtle)
    expect(plain.match).toBe(true)
    expect(plain.aliceKey).toHaveLength(32)
    expect(plain.secretsHex).toHaveLength(2)
    const attacked = await x25519Exchange(subtle, { attacker: 'active' })
    expect(attacked.match).toBe(false)
    expect(attacked.aliceKey).toEqual(attacked.malloryWithAlice)
    expect(attacked.bobKey).toEqual(attacked.malloryWithBob)
    expect(attacked.secretsHex).toHaveLength(4)
  })
  it('signs the shares with Ed25519 (verified by OpenSSL) and rejects substituted shares', async () => {
    const honest = await x25519Exchange(subtle, { authenticate: true })
    expect(honest.auth).toMatchObject({ aliceAccepts: true, bobAccepts: true })
    expect(honest.match).toBe(true)
    const signed = concatBytes(utf8('X25519 share from Alice to Bob:'), honest.alicePublic)
    const aliceIdentity = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(honest.auth.alicePublic).toString('base64url') } })
    expect(verify(null, signed, aliceIdentity, honest.auth.aliceSignature)).toBe(true)
    const attacked = await x25519Exchange(subtle, { attacker: 'active', authenticate: true })
    expect(attacked.auth).toMatchObject({ aliceAccepts: false, bobAccepts: false })
    expect(attacked.aliceKey).toBeNull()
    expect(attacked.bobKey).toBeNull()
  })
})
