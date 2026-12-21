import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { seeded } from './random.js'
import {
  challengeSpace, cheatingCommit, cheatingProbability, cheatingTrials, checkGroup, extractSecret, fiatShamirChallenge,
  fiatShamirProof, findReusedPair, honestCommit, honestResponse, runSession, simulateTranscript, subgroupGenerator, verifyTranscript,
} from './zk.js'

// Expected values computed independently in Python 3 (pow(g, x, p), pow(a, -1, q), hashlib.sha256).
const GROUP = { p: 2039n, q: 1019n, g: 4n }
const X = 567n
const Y = 1073n

describe('Schnorr group checks', () => {
  it('accepts the teaching group and computes y = g^x mod p', () => {
    const checked = checkGroup({ ...GROUP, x: X })
    expect(checked.error).toBeUndefined()
    expect(checked.y).toBe(Y)
  })
  it('rejects a generator of the wrong order, q not dividing p − 1, composites and bad secrets', () => {
    expect(checkGroup({ ...GROUP, g: 7n, x: X }).error).toMatch(/g\^q mod p = 2038/)
    expect(checkGroup({ ...GROUP, g: 11n, x: X }).error).toMatch(/does not have order q/)
    expect(checkGroup({ p: 2039n, q: 1013n, g: 4n, x: X }).error).toMatch(/does not divide p − 1/)
    expect(checkGroup({ p: 2041n, q: 1019n, g: 4n, x: X }).error).toMatch(/not prime/)
    expect(checkGroup({ p: 2039n, q: 2038n, g: 4n, x: X }).error).toMatch(/not an odd prime/)
    expect(checkGroup({ ...GROUP, x: 0n }).error).toMatch(/1 ≤ x < q/)
    expect(checkGroup({ ...GROUP, x: 1019n }).error).toMatch(/1 ≤ x < q/)
    expect(checkGroup({ p: (1n << 70n) + 25n, q: 3n, g: 4n, x: 1n }).error).toMatch(/at most 64/)
    // 4 = 2^((p − 1)/q) mod p is the textbook way to get an order-q generator.
    expect(subgroupGenerator(2039n, 1019n)).toBe(4n)
  })
})

describe('Schnorr identification', () => {
  it('verifies an honest round (Python: r = 123, c = 1 → t = 572, s = 690)', () => {
    const t = honestCommit(GROUP, 123n)
    const s = honestResponse(GROUP, X, 123n, 1n)
    expect([t, s]).toEqual([572n, 690n])
    expect(verifyTranscript(GROUP, Y, { t, c: 1n, s }).ok).toBe(true)
    expect(verifyTranscript(GROUP, Y, { t, c: 0n, s }).ok).toBe(false)
  })
  it('lets a cheating prover pass only the challenge it guessed (Python: guess 1, s = 200 → t = 800)', () => {
    const t = cheatingCommit(GROUP, Y, 1n, 200n)
    expect(t).toBe(800n)
    expect(verifyTranscript(GROUP, Y, { t, c: 1n, s: 200n }).ok).toBe(true)
    expect(verifyTranscript(GROUP, Y, { t, c: 0n, s: 200n }).ok).toBe(false)
  })
  it('simulates accepting transcripts without x (Python: c = 5, s = 321 → t = 563)', () => {
    expect(simulateTranscript(GROUP, Y, 5n, 321n)).toEqual({ t: 563n, c: 5n, s: 321n })
    const rng = seeded(11)
    for (let i = 0; i < 50; i++) {
      const transcript = simulateTranscript(GROUP, Y, rng.bigBelow(1019n), rng.bigBelow(1019n))
      expect(verifyTranscript(GROUP, Y, transcript).ok).toBe(true)
    }
  })
  it('extracts x from two transcripts that reuse the commitment nonce (Python: r = 777, c = 3 and 10)', () => {
    const t = honestCommit(GROUP, 777n)
    const first = { t, c: 3n, s: honestResponse(GROUP, X, 777n, 3n) }
    const second = { t, c: 10n, s: honestResponse(GROUP, X, 777n, 10n) }
    expect([t, first.s, second.s]).toEqual([1590n, 440n, 333n])
    expect(extractSecret(GROUP, first, second).x).toBe(567n)
    expect(() => extractSecret(GROUP, first, { ...second, c: 3n })).toThrow(/equal modulo q/)
    expect(() => extractSecret(GROUP, first, { ...second, t: 1n })).toThrow(/same commitment/)
  })
  it('runs sessions: honest always accepted; a reused nonce leaks x', () => {
    const honest = runSession({ group: GROUP, x: X, y: Y, rounds: 10, challengeBits: 1, prover: 'honest', proverRng: seeded(3), verifierRng: seeded(4) })
    expect(honest.accepted).toBe(true)
    expect(honest.transcripts).toHaveLength(10)
    expect(new Set(honest.transcripts.map(item => item.t)).size).toBeGreaterThan(1)
    const reused = runSession({ group: GROUP, x: X, y: Y, rounds: 10, challengeBits: 1, prover: 'honest', reuseNonce: true, proverRng: seeded(3), verifierRng: seeded(4) })
    expect(new Set(reused.transcripts.map(item => item.t)).size).toBe(1)
    const pair = findReusedPair(reused.transcripts, GROUP.q)
    expect(pair).not.toBeNull()
    expect(extractSecret(GROUP, ...pair).x).toBe(X)
    // A cheating prover that reuses its commitment never answers two different challenges.
    const cheater = runSession({ group: GROUP, x: X, y: Y, rounds: 20, challengeBits: 1, prover: 'cheating', reuseNonce: true, proverRng: seeded(3), verifierRng: seeded(4) })
    expect(findReusedPair(cheater.transcripts, GROUP.q)).toBeNull()
    for (const item of cheater.transcripts) expect(item.verified).toBe(item.c === item.guess)
  })
  it('caps the challenge space at q and gives the cheating probability', () => {
    expect(challengeSpace(1019n, 10)).toBe(1019n)
    expect(challengeSpace(1019n, 9)).toBe(512n)
    expect(cheatingProbability(1019n, 1, 10)).toBe(2 ** -10)
    expect(cheatingProbability(1019n, 3, 4)).toBe(2 ** -12)
  })
  it('matches 2^−(bits·rounds) statistically for a cheating prover (fixed seeds)', () => {
    for (const [bits, rounds, seed] of [[1, 1, 21], [2, 2, 22], [1, 4, 23]]) {
      const trials = 4096
      const { survived } = cheatingTrials({ group: GROUP, y: Y, rounds, challengeBits: bits, trials, rng: seeded(seed) })
      const expected = 2 ** -(bits * rounds)
      const sigma = Math.sqrt((expected * (1 - expected)) / trials)
      expect(Math.abs(survived[rounds - 1] / trials - expected), `bits ${bits}, rounds ${rounds}`).toBeLessThan(4 * sigma)
      // Survival falls by a factor of about 2^bits each round.
      for (let k = 1; k < rounds; k++) expect(survived[k]).toBeLessThanOrEqual(survived[k - 1])
    }
  })
  it('derives the Fiat–Shamir challenge from SHA-256 (Python hashlib and Node crypto agree)', () => {
    const { input, hash, c } = fiatShamirChallenge(GROUP, Y, 572n)
    expect(input).toBe('schnorr-fiat-shamir|2039|1019|4|1073|572')
    expect(hash).toBe('81f31754d8b608656b75f8a86ea4190fb5e936828ea98a5959fcbbfe3b0b1c6a')
    expect(hash).toBe(createHash('sha256').update(input).digest('hex'))
    expect(c).toBe(349n)
    const proof = fiatShamirProof(GROUP, X, Y, 123n)
    expect([proof.t, proof.c, proof.s, proof.verified]).toEqual([572n, 349n, 320n, true])
  })
})
