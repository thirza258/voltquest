/**
 * Schnorr identification, a Σ-protocol over the subgroup of prime order q in Z_p*, for the
 * zero-knowledge lab (tool `zero-knowledge`): parameter checks, honest and cheating provers, seeded
 * sessions and transcripts, the honest-verifier simulator (accepting transcripts made without x),
 * special-soundness extraction of x from two transcripts that share a commitment, and the Fiat–Shamir
 * (non-interactive) variant. Teaching code with teaching parameters: BigInt, seeded, not constant-time.
 */
import { bitLength, isProbablePrime, mod, modInverse, modPow } from './math.js'
import { sha256 } from './sha256.js'
import { bytesToHex, utf8 } from './bytes.js'

export const MAX_GROUP_BITS = 64
export const MAX_ROUNDS = 40
export const MAX_CHALLENGE_BITS = 10
export const MAX_TRIALS = 4096

/** A generator of the order-q subgroup: h^((p−1)/q) mod p for the first h = 2, 3, … that is not 1. */
export function subgroupGenerator(p, q) {
  for (let h = 2n; h < 200n && h < p; h++) {
    const g = modPow(h, (p - 1n) / q, p)
    if (g !== 1n) return g
  }
  return null
}

/**
 * Checks a Schnorr group and secret. Returns { group: { p, q, g }, x, y } or { error }.
 * Requirements: p and q prime, q | p − 1, 1 < g < p with g^q ≡ 1 (mod p) (so g has order q because q
 * is prime), 1 ≤ x < q. Sizes are capped at MAX_GROUP_BITS (teaching values).
 */
export function checkGroup({ p, q, g, x }) {
  if (p < 5n) return { error: 'p must be a prime of at least 5.' }
  if (bitLength(p) > MAX_GROUP_BITS) return { error: `p has ${bitLength(p)} bits; this teaching lab allows at most ${MAX_GROUP_BITS}.` }
  if (!isProbablePrime(p)) return { error: `p = ${p} is not prime.` }
  if (q < 3n || !isProbablePrime(q)) return { error: `q = ${q} is not an odd prime.` }
  if ((p - 1n) % q !== 0n) return { error: `q = ${q} does not divide p − 1 = ${p - 1n}, so Z_p* has no subgroup of order q.` }
  if (g <= 1n || g >= p) return { error: `The generator must satisfy 1 < g < p.` }
  const power = modPow(g, q, p)
  if (power !== 1n) {
    const suggestion = subgroupGenerator(p, q)
    return { error: `g = ${g} does not have order q: g^q mod p = ${power}, not 1.${suggestion ? ` g = h^((p − 1)/q) mod p has order q, for example g = ${suggestion}.` : ''}` }
  }
  if (x < 1n || x >= q) return { error: `The secret x must satisfy 1 ≤ x < q = ${q}.` }
  return { group: { p, q, g }, x, y: modPow(g, x, p) }
}

/** Number of distinct challenges: 2^bits, capped at q (c and c + q are the same exponent). */
export function challengeSpace(q, bits) {
  const full = 1n << BigInt(bits)
  return full < q ? full : q
}

/** Verifier's check g^s ≡ t·y^c (mod p). */
export function verifyTranscript({ p, g }, y, { t, c, s }) {
  const lhs = modPow(g, s, p)
  const rhs = mod(t * modPow(y, c, p), p)
  return { ok: lhs === rhs, lhs, rhs }
}

/** Honest prover: commitment t = g^r mod p; response s = r + c·x mod q. */
export function honestCommit({ p, g }, r) {
  return modPow(g, r, p)
}

export function honestResponse({ q }, x, r, c) {
  return mod(r + c * x, q)
}

/**
 * Cheating prover (does not know x): guesses the challenge c′, picks s and sets t = g^s · y^(−c′) mod p.
 * The transcript verifies exactly when the verifier's c ≡ c′ (mod q).
 */
export function cheatingCommit({ p, q, g }, y, guess, s) {
  return mod(modPow(g, s, p) * modPow(y, q - mod(guess, q), p), p)
}

/**
 * Honest-verifier simulator: chooses c and s first, then t = g^s · y^(−c). The transcript (t, c, s)
 * verifies and has the same distribution as an honest one, yet it was made without x.
 */
export function simulateTranscript(group, y, c, s) {
  return { t: cheatingCommit(group, y, c, s), c, s }
}

/**
 * Special soundness: two accepting transcripts with the same commitment t and challenges c₁ ≢ c₂
 * (mod q) reveal x = (s₁ − s₂)·(c₁ − c₂)⁻¹ mod q.
 */
export function extractSecret({ q }, first, second) {
  if (first.t !== second.t) throw new Error('Extraction needs two transcripts with the same commitment t.')
  const denominator = mod(first.c - second.c, q)
  if (denominator === 0n) throw new Error('The two challenges are equal modulo q, so nothing can be extracted.')
  const numerator = mod(first.s - second.s, q)
  const inverse = modInverse(denominator, q)
  return { x: mod(numerator * inverse, q), numerator, denominator, inverse }
}

/** Fiat–Shamir challenge: SHA-256 of "schnorr-fiat-shamir|p|q|g|y|t" (decimal, UTF-8) as an integer, mod q. */
export function fiatShamirChallenge({ p, q, g }, y, t) {
  const input = `schnorr-fiat-shamir|${p}|${q}|${g}|${y}|${t}`
  const hash = bytesToHex(sha256(utf8(input)))
  return { input, hash, c: mod(BigInt(`0x${hash}`), q) }
}

/** Non-interactive proof of knowledge of x: (t, s) with c derived from the hash instead of a verifier. */
export function fiatShamirProof(group, x, y, r) {
  const t = honestCommit(group, r)
  const { input, hash, c } = fiatShamirChallenge(group, y, t)
  const s = honestResponse(group, x, r, c)
  return { t, c, s, input, hash, verified: verifyTranscript(group, y, { t, c, s }).ok }
}

/**
 * One identification session of `rounds` rounds. The verifier draws c uniformly from the challenge
 * space with `verifierRng`; the prover's randomness comes from `proverRng`. With `reuseNonce` the
 * honest prover uses one r for every round (and the cheating prover one commitment). Every round is
 * recorded; a real verifier stops at the first failure (`firstFailure`).
 */
export function runSession({ group, x, y, rounds, challengeBits, prover, reuseNonce = false, proverRng, verifierRng }) {
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > MAX_ROUNDS) throw new Error(`Run 1-${MAX_ROUNDS} rounds.`)
  if (!Number.isInteger(challengeBits) || challengeBits < 1 || challengeBits > MAX_CHALLENGE_BITS) throw new Error(`Use 1-${MAX_CHALLENGE_BITS} challenge bits.`)
  const space = challengeSpace(group.q, challengeBits)
  const transcripts = []
  let fixed = null
  for (let round = 1; round <= rounds; round++) {
    let entry
    if (prover === 'cheating') {
      if (!fixed || !reuseNonce) {
        const guess = proverRng.bigBelow(space)
        const s = proverRng.bigBelow(group.q)
        fixed = { guess, s, t: cheatingCommit(group, y, guess, s) }
      }
      const c = verifierRng.bigBelow(space)
      entry = { round, t: fixed.t, guess: fixed.guess, c, s: fixed.s }
    } else {
      if (!fixed || !reuseNonce) {
        const r = proverRng.bigBelow(group.q)
        fixed = { r, t: honestCommit(group, r) }
      }
      const c = verifierRng.bigBelow(space)
      entry = { round, t: fixed.t, r: fixed.r, c, s: honestResponse(group, x, fixed.r, c) }
    }
    const check = verifyTranscript(group, y, entry)
    transcripts.push({ ...entry, verified: check.ok, lhs: check.lhs, rhs: check.rhs })
  }
  const failure = transcripts.find(item => !item.verified)
  return { transcripts, space, accepted: !failure, firstFailure: failure ? failure.round : null, passed: transcripts.filter(item => item.verified).length }
}

/** First pair of accepting transcripts with the same t and different challenges (mod q), or null. */
export function findReusedPair(transcripts, q) {
  const accepting = transcripts.filter(item => item.verified)
  for (let i = 0; i < accepting.length; i++) {
    for (let j = i + 1; j < accepting.length; j++) {
      if (accepting[i].t === accepting[j].t && mod(accepting[i].c - accepting[j].c, q) !== 0n) return [accepting[i], accepting[j]]
    }
  }
  return null
}

/**
 * Cheating-prover statistics: `trials` independent sessions of `rounds` rounds against an honest
 * verifier, each round verified with the real equation; a session ends at its first failed round.
 * `survived[k]` counts sessions that passed rounds 1…k+1. Call repeatedly with the same generator to
 * continue a run in batches (the counts add up).
 */
export function cheatingTrials({ group, y, rounds, challengeBits, trials, rng, survived = Array(rounds).fill(0) }) {
  if (!Number.isInteger(trials) || trials < 1 || trials > MAX_TRIALS) throw new Error(`Run 1-${MAX_TRIALS} trials.`)
  const space = challengeSpace(group.q, challengeBits)
  let roundsPlayed = 0
  for (let trial = 0; trial < trials; trial++) {
    for (let round = 0; round < rounds; round++) {
      const guess = rng.bigBelow(space)
      const s = rng.bigBelow(group.q)
      const t = cheatingCommit(group, y, guess, s)
      const c = rng.bigBelow(space)
      roundsPlayed += 1
      if (!verifyTranscript(group, y, { t, c, s }).ok) break
      survived[round] += 1
    }
  }
  return { survived, roundsPlayed, space }
}

/** Probability that a prover without x passes `rounds` rounds: |C|^(−rounds) (= 2^(−bits·rounds) when 2^bits ≤ q). */
export function cheatingProbability(q, challengeBits, rounds) {
  const space = Number(challengeSpace(q, challengeBits))
  return space ** -rounds
}
