/**
 * IND-CPA and IND-CCA security games (tool `security-games`, course 18) as a seeded simulation. Each
 * trial has a fresh challenger: a new key, a secret bit b, the challenge c* = Enc(k, m_b), an
 * encryption oracle and (in IND-CCA) a decryption oracle that refuses c* itself. The adversary outputs a
 * guess b'; it wins when b' = b. The advantage 2·|Pr[win] − ½| is estimated with a 95% Wilson interval.
 *
 * An experiment measures one adversary against one scheme: it estimates an advantage, it does not prove
 * security (that needs a reduction covering every efficient adversary). Schemes run the educational
 * AES-128 of aes.js and HMAC-SHA-256 of mac.js, checked against OpenSSL in games.test.js; their keys
 * come from a seeded generator, so they are teaching values, never real keys.
 */

import { bytesToHex, concatBytes, constantTimeEqual, utf8 } from './bytes.js'
import { decryptBlock, encryptBlock, expandKey } from './aes.js'
import { hmacSha256 } from './mac.js'
import { seeded } from './random.js'

export const MAX_TRIALS = 2000
export const GAMES = Object.freeze(['ind-cpa', 'ind-cca'])
export const ADVERSARIES = Object.freeze(['guess', 'query-compare', 'bit-flip'])
/** The adversary's two challenge messages: equal length (one AES block), as the games require. */
export const GAME_MESSAGES = Object.freeze([utf8('attack at dawn!!'), utf8('retreat at noon!')])

const hex = bytesToHex

/** counter + n as one big-endian integer modulo 2^(8·length) (how OpenSSL's AES-CTR increments). */
export function addToCounter(block, n) {
  const out = Uint8Array.from(block)
  let carry = n
  for (let i = out.length - 1; i >= 0 && carry > 0; i--) {
    const sum = out[i] + (carry % 256)
    out[i] = sum & 255
    carry = Math.floor(carry / 256) + (sum >> 8)
  }
  return out
}

/** AES-CTR: data ⊕ AES_k(counter), AES_k(counter + 1), … */
export function ctrXor(expanded, initialCounter, data) {
  const out = new Uint8Array(data.length)
  for (let offset = 0, i = 0; offset < data.length; offset += 16, i++) {
    const keystream = encryptBlock(null, addToCounter(initialCounter, i), { expanded })
    for (let j = 0; j < 16 && offset + j < data.length; j++) out[offset + j] = data[offset + j] ^ keystream[j]
  }
  return out
}

const COUNTER_ONE = Uint8Array.of(0, 0, 0, 1)

/**
 * The four schemes. keys(rng) draws a fresh key per trial; encrypt(keys, m, rng) returns the ciphertext
 * bytes; decrypt(keys, c) returns { ok, plaintext } or { ok: false, reason }. `layout` names the parts.
 */
export const SCHEMES = Object.freeze({
  deterministic: {
    title: 'Deterministic: AES-128-ECB of the message block',
    layout: 'block',
    bodyOffset: 0,
    keys: rng => ({ enc: rng.bytes(16) }),
    encrypt(keys, message) {
      if (message.length % 16) throw new Error('ECB needs whole 16-byte blocks.')
      const expanded = keys.expanded ?? expandKey(keys.enc)
      const out = new Uint8Array(message.length)
      for (let offset = 0; offset < message.length; offset += 16) out.set(encryptBlock(null, message.subarray(offset, offset + 16), { expanded }), offset)
      return out
    },
    decrypt(keys, ciphertext) {
      if (!ciphertext.length || ciphertext.length % 16) return { ok: false, reason: 'not a whole number of blocks' }
      const expanded = keys.expanded ?? expandKey(keys.enc)
      const out = new Uint8Array(ciphertext.length)
      for (let offset = 0; offset < ciphertext.length; offset += 16) out.set(decryptBlock(null, ciphertext.subarray(offset, offset + 16), { expanded }), offset)
      return { ok: true, plaintext: out }
    },
  },
  randomized: {
    title: 'Randomized: AES-128-CTR with a random 128-bit initial counter r, c = r ‖ m ⊕ AES_k(r), …',
    layout: 'r (16) ‖ body',
    bodyOffset: 16,
    keys: rng => ({ enc: rng.bytes(16) }),
    encrypt(keys, message, rng) {
      const r = rng.bytes(16)
      return concatBytes(r, ctrXor(keys.expanded ?? expandKey(keys.enc), r, message))
    },
    decrypt(keys, ciphertext) {
      if (ciphertext.length < 16) return { ok: false, reason: 'too short' }
      return { ok: true, plaintext: ctrXor(keys.expanded ?? expandKey(keys.enc), ciphertext.subarray(0, 16), ciphertext.subarray(16)) }
    },
  },
  'ctr-no-mac': {
    title: 'AES-128-CTR, 96-bit random nonce ‖ 32-bit block counter from 1, no MAC',
    layout: 'nonce (12) ‖ body',
    bodyOffset: 12,
    keys: rng => ({ enc: rng.bytes(16) }),
    encrypt(keys, message, rng) {
      const nonce = rng.bytes(12)
      return concatBytes(nonce, ctrXor(keys.expanded ?? expandKey(keys.enc), concatBytes(nonce, COUNTER_ONE), message))
    },
    decrypt(keys, ciphertext) {
      if (ciphertext.length < 12) return { ok: false, reason: 'too short' }
      const nonce = ciphertext.subarray(0, 12)
      return { ok: true, plaintext: ctrXor(keys.expanded ?? expandKey(keys.enc), concatBytes(nonce, COUNTER_ONE), ciphertext.subarray(12)) }
    },
  },
  'encrypt-then-mac': {
    title: 'Encrypt-then-MAC: the same AES-128-CTR, then HMAC-SHA-256 over nonce ‖ body',
    layout: 'nonce (12) ‖ body ‖ tag (32)',
    bodyOffset: 12,
    keys: rng => ({ enc: rng.bytes(16), mac: rng.bytes(32) }),
    encrypt(keys, message, rng) {
      const nonce = rng.bytes(12)
      const body = ctrXor(keys.expanded ?? expandKey(keys.enc), concatBytes(nonce, COUNTER_ONE), message)
      return concatBytes(nonce, body, hmacSha256(keys.mac, concatBytes(nonce, body)))
    },
    decrypt(keys, ciphertext) {
      if (ciphertext.length < 44) return { ok: false, reason: 'too short' }
      const covered = ciphertext.subarray(0, ciphertext.length - 32)
      // Verify first, in constant time; never decrypt (or reveal anything about) an unauthenticated ciphertext.
      if (!constantTimeEqual(hmacSha256(keys.mac, covered), ciphertext.subarray(ciphertext.length - 32))) return { ok: false, reason: 'tag mismatch' }
      return { ok: true, plaintext: ctrXor(keys.expanded ?? expandKey(keys.enc), concatBytes(covered.subarray(0, 12), COUNTER_ONE), covered.subarray(12)) }
    },
  },
})

/** Five independent seeded streams, so the challenger's bits and keys do not depend on the adversary. */
/** splitmix32-style finalizer: turns (seed, stream number) into well-spread generator seeds. */
function mix(value) {
  let z = value >>> 0
  z = Math.imul(z ^ (z >>> 16), 0x21f0aaad)
  z = Math.imul(z ^ (z >>> 15), 0x735a2d97)
  return (z ^ (z >>> 15)) >>> 0
}

function streams(seed) {
  const base = Number(seed) >>> 0
  const derive = stream => seeded(mix(base + Math.imul(stream, 0x9e3779b9)))
  return { bits: derive(1), keys: derive(2), challenge: derive(3), oracle: derive(4), adversary: derive(5) }
}

const short = bytes => {
  const text = hex(bytes)
  return text.length > 40 ? `${text.slice(0, 40)}…` : text
}

/**
 * Creates a game; play(index) runs one independent trial and returns its transcript:
 * { index, key, b, m0, m1, challenge, queries: [{ oracle, input, output, status }], guess, win, reasoning }.
 */
export function createGame({ game, scheme, adversary, seed = 7 }) {
  if (!GAMES.includes(game)) throw new Error(`Unknown game ${game}.`)
  const S = SCHEMES[scheme]
  if (!S) throw new Error(`Unknown scheme ${scheme}.`)
  if (!ADVERSARIES.includes(adversary)) throw new Error(`Unknown adversary ${adversary}.`)
  const rng = streams(seed)
  const [m0, m1] = GAME_MESSAGES

  return {
    play(index) {
      const keys = S.keys(rng.keys)
      keys.expanded = expandKey(keys.enc)
      const b = rng.bits.int(2)
      const challenge = S.encrypt(keys, b ? m1 : m0, rng.challenge)
      const queries = []
      const encrypt = message => {
        const output = S.encrypt(keys, message, rng.oracle)
        queries.push({ oracle: 'Enc', input: hex(message), output: short(output), status: 'answered' })
        return output
      }
      const decrypt = ciphertext => {
        if (game !== 'ind-cca') {
          queries.push({ oracle: 'Dec', input: short(ciphertext), output: '—', status: 'no decryption oracle in IND-CPA' })
          return { status: 'unavailable' }
        }
        if (ciphertext.length === challenge.length && constantTimeEqual(ciphertext, challenge)) {
          queries.push({ oracle: 'Dec', input: short(ciphertext), output: '—', status: 'refused: this is the challenge ciphertext' })
          return { status: 'refused' }
        }
        const result = S.decrypt(keys, ciphertext)
        queries.push({ oracle: 'Dec', input: short(ciphertext), output: result.ok ? hex(result.plaintext) : '⊥', status: result.ok ? 'answered' : `rejected: ${result.reason}` })
        return result.ok ? { status: 'answered', plaintext: result.plaintext } : { status: 'rejected' }
      }
      const coin = () => rng.adversary.int(2)
      let guess, reasoning
      if (adversary === 'guess') {
        guess = coin()
        reasoning = 'Ignores the ciphertext and flips a coin.'
      } else if (adversary === 'query-compare') {
        const again = encrypt(m0)
        const same = again.length === challenge.length && constantTimeEqual(again, challenge)
        guess = same ? 0 : 1
        reasoning = same ? 'Enc(m0) equals c*, so c* encrypts m0.' : 'Enc(m0) differs from c*, so it guesses m1.'
      } else {
        decrypt(challenge)
        if (game !== 'ind-cca') {
          guess = coin()
          reasoning = 'Without a decryption oracle the bit-flip trick is impossible; it guesses.'
        } else {
          const flipped = Uint8Array.from(challenge)
          flipped[S.bodyOffset] ^= 0x80
          const answer = decrypt(flipped)
          if (answer.status === 'answered') {
            const restored = Uint8Array.from(answer.plaintext)
            restored[0] ^= 0x80
            if (constantTimeEqual(restored, m0)) { guess = 0; reasoning = 'Dec(c* with one bit flipped) ⊕ that bit = m0: the scheme is malleable.' }
            else if (constantTimeEqual(restored, m1)) { guess = 1; reasoning = 'Dec(c* with one bit flipped) ⊕ that bit = m1: the scheme is malleable.' }
            else { guess = coin(); reasoning = 'The modified ciphertext decrypts to unrelated bytes (no malleability to exploit); it guesses.' }
          } else {
            guess = coin()
            reasoning = 'The oracle rejected the modified ciphertext; it guesses.'
          }
        }
      }
      return { index, key: hex(keys.enc) + (keys.mac ? ` / ${hex(keys.mac).slice(0, 16)}…` : ''), b, m0: hex(m0), m1: hex(m1), challenge: short(challenge), queries, guess, win: guess === b, reasoning }
    },
  }
}

/**
 * 95% Wilson score interval for Pr[win] and the matching interval for the advantage 2·|p − ½|
 * (its lower bound is 0 when the win-rate interval contains ½).
 */
export function advantageInterval(wins, trials, z = 1.959963984540054) {
  if (!Number.isInteger(trials) || trials < 1 || !Number.isInteger(wins) || wins < 0 || wins > trials) throw new Error('Need 0 ≤ wins ≤ trials and at least one trial.')
  const p = wins / trials
  const z2 = z * z
  const denominator = 1 + z2 / trials
  const center = (p + z2 / (2 * trials)) / denominator
  const half = (z * Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials))) / denominator
  const low = Math.max(0, center - half), high = Math.min(1, center + half)
  const lowDistance = Math.abs(low - 0.5), highDistance = Math.abs(high - 0.5)
  return {
    winRate: p,
    low,
    high,
    advantage: 2 * Math.abs(p - 0.5),
    advantageLow: low <= 0.5 && high >= 0.5 ? 0 : 2 * Math.min(lowDistance, highDistance),
    advantageHigh: 2 * Math.max(lowDistance, highDistance),
  }
}

/** Runs `trials` trials at once (tests and small runs); the lab plays trials itself to pause between batches. */
export function runGame({ game, scheme, adversary, trials = 200, seed = 7, keep = 5 }) {
  if (!Number.isInteger(trials) || trials < 1 || trials > MAX_TRIALS) throw new Error(`Run 1-${MAX_TRIALS} trials.`)
  const instance = createGame({ game, scheme, adversary, seed })
  const transcripts = []
  let wins = 0, refused = 0, rejected = 0, answered = 0
  for (let i = 0; i < trials; i++) {
    const trial = instance.play(i)
    if (trial.win) wins += 1
    for (const query of trial.queries) {
      if (query.oracle !== 'Dec') continue
      if (query.status.startsWith('refused')) refused += 1
      else if (query.status.startsWith('rejected')) rejected += 1
      else if (query.status === 'answered') answered += 1
    }
    if (i < keep) transcripts.push(trial)
  }
  return { trials, wins, decryption: { refused, rejected, answered }, transcripts, ...advantageInterval(wins, trials) }
}
