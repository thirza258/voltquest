/**
 * Hash function lab (tool `hashing`, course 7): padded blocks with the role of every byte, the SHA-256
 * message schedule and round states (from sha256.js), a SHA3-256 absorb trace on the exported Keccak-f
 * permutation, the avalanche bit map, and a bounded birthday search on a truncated digest.
 * Teaching code verified against FIPS 180-4 / FIPS 202 examples and Node's OpenSSL in tests.
 */

import { Sha256, padding64, sha256, sha256Trace } from './sha256.js'
import { keccakF, sha3_256 } from './sha3.js'
import { bitsOf, bytesToHex, concatBytes, flipBit, hammingDistance, utf8 } from './bytes.js'

export const ALGORITHMS = Object.freeze(['SHA-256', 'SHA3-256'])
/** SHA3-256 absorbs 1088 bits (136 bytes) per permutation; the capacity is 512 bits. */
export const SHA3_256_RATE = 136
export const MIN_COLLISION_BITS = 8
export const MAX_COLLISION_BITS = 24

function checkAlgorithm(algorithm) {
  if (!ALGORITHMS.includes(algorithm)) throw new Error('The algorithm is SHA-256 or SHA3-256.')
}

/** Digest bytes with the verified teaching implementations. */
export function digest(bytes, algorithm) {
  checkAlgorithm(algorithm)
  return algorithm === 'SHA-256' ? sha256(bytes) : sha3_256(bytes)
}

/** SHA3-256 padding (FIPS 202): the 0x06 suffix (domain bits 01 and the first pad bit), zeros, a final 0x80. */
export function sha3Padding(length, rate = SHA3_256_RATE) {
  const count = rate - (length % rate)
  const out = new Uint8Array(count)
  out[0] = 0x06
  out[count - 1] |= 0x80
  return out
}

/**
 * The padded message split into blocks, each byte labelled: message, marker (SHA-256's 0x80), zero,
 * length (SHA-256's 64-bit bit length), suffix (SHA-3's 0x06), final (SHA-3's closing 0x80) or
 * suffix-final (0x86 when SHA-3 has room for one padding byte only).
 */
export function paddedBlocks(bytes, algorithm) {
  checkAlgorithm(algorithm)
  const sha2 = algorithm === 'SHA-256'
  const padding = sha2 ? padding64(bytes.length) : sha3Padding(bytes.length)
  const padded = concatBytes(bytes, padding)
  const blockSize = sha2 ? 64 : SHA3_256_RATE
  const roleOf = i => {
    if (i < bytes.length) return 'message'
    if (sha2) {
      if (i === bytes.length) return 'marker'
      return i >= padded.length - 8 ? 'length' : 'zero'
    }
    if (i === bytes.length) return i === padded.length - 1 ? 'suffix-final' : 'suffix'
    return i === padded.length - 1 ? 'final' : 'zero'
  }
  const blocks = []
  for (let offset = 0; offset < padded.length; offset += blockSize) {
    blocks.push({ index: blocks.length, bytes: padded.slice(offset, offset + blockSize), roles: Array.from({ length: blockSize }, (_, i) => roleOf(offset + i)) })
  }
  return { padded, padding, blockSize, blocks, messageBits: bytes.length * 8 }
}

const hex32 = word => (word >>> 0).toString(16).padStart(8, '0')

/** SHA-256 trace: schedule and round states of every block (sha256Trace), with hex helpers. */
export function sha256Rounds(bytes) {
  const trace = sha256Trace(bytes)
  return {
    digest: trace.digest,
    blocks: trace.blocks.map(block => ({
      schedule: block.schedule.map(hex32),
      rounds: block.rounds.map(state => state.map(hex32)),
      before: block.before.map(hex32),
      after: block.after.map(hex32),
    })),
  }
}

const laneHex = (state, lane) => hex32(state[2 * lane + 1]) + hex32(state[2 * lane])

/**
 * SHA3-256 absorb trace: the padded blocks XORed into the 1600-bit state, one Keccak-f[1600] per block,
 * then the first 32 bytes of the state squeezed out. Lanes are shown as 64-bit hex numbers.
 */
export function sha3Absorb(bytes) {
  const { padded, blocks } = paddedBlocks(bytes, 'SHA3-256')
  const state = new Uint32Array(50)
  const snapshots = []
  for (let offset = 0; offset < padded.length; offset += SHA3_256_RATE) {
    for (let i = 0; i < SHA3_256_RATE; i++) {
      const lane = i >> 3
      state[2 * lane + ((i & 7) >= 4 ? 1 : 0)] ^= padded[offset + i] << ((i & 3) * 8)
    }
    keccakF(state)
    snapshots.push({ block: snapshots.length, lanes: Array.from({ length: 25 }, (_, lane) => laneHex(state, lane)) })
  }
  const out = new Uint8Array(32)
  for (let i = 0; i < 32; i++) out[i] = (state[2 * (i >> 3) + ((i & 7) >= 4 ? 1 : 0)] >>> ((i & 3) * 8)) & 255
  return { digest: out, blocks, snapshots }
}

/** Flips one input bit (bit 0 = most significant bit of byte 0) and compares the two digests bit by bit. */
export function avalanche(bytes, bit, algorithm) {
  const flipped = flipBit(bytes, bit)
  const first = digest(bytes, algorithm)
  const second = digest(flipped, algorithm)
  const a = bitsOf(first), b = bitsOf(second)
  return { flipped, digest: first, flippedDigest: second, changed: a.map((value, i) => value !== b[i]), distance: hammingDistance(first, second) }
}

/** The first `bits` bits (8-24) of a digest as an integer. */
export function truncatedValue(bytes, bits) {
  if (!Number.isInteger(bits) || bits < 1 || bits > MAX_COLLISION_BITS) throw new Error('Truncate to 1-24 bits.')
  return (((bytes[0] << 16) | (bytes[1] << 8) | bytes[2]) >>> (24 - bits))
}

/** Expected attempts until the first collision among 2^bits values: √(π/2 · 2^bits). */
export const expectedAttempts = bits => Math.sqrt((Math.PI / 2) * 2 ** bits)
/** The search gives up after 16 · 2^(bits/2) attempts (failure probability about e⁻¹²⁸). */
export const attemptBudget = bits => Math.ceil(16 * 2 ** (bits / 2))
/** The i-th candidate message of the birthday search. */
export const birthdayCandidate = (message, i) => `${message} #${i}`

/**
 * Birthday search: hashes "message #0", "message #1", … until two candidates share the first `bits`
 * bits of their digest. Deterministic, bounded by attemptBudget(bits), and pauses every `chunk`
 * attempts so a page stays responsive.
 */
export async function birthdaySearch({ message, bits, algorithm, pause = null, chunk = 1024, maxAttempts = attemptBudget(bits) }) {
  checkAlgorithm(algorithm)
  if (!Number.isInteger(bits) || bits < MIN_COLLISION_BITS || bits > MAX_COLLISION_BITS) throw new Error('Truncate to 8-24 bits.')
  const prefix = algorithm === 'SHA-256' ? new Sha256().update(utf8(`${message} #`)) : null
  const hash = i => (prefix ? prefix.clone().update(utf8(String(i))).digest() : sha3_256(utf8(birthdayCandidate(message, i))))
  const seen = new Map()
  for (let i = 0; i < maxAttempts; i++) {
    const full = hash(i)
    const value = truncatedValue(full, bits)
    if (seen.has(value)) {
      const j = seen.get(value)
      const other = hash(j)
      return {
        found: true,
        attempts: i + 1,
        bits,
        value,
        prefixHex: value.toString(16).padStart(Math.ceil(bits / 4), '0'),
        first: { index: j, message: birthdayCandidate(message, j), digest: bytesToHex(other) },
        second: { index: i, message: birthdayCandidate(message, i), digest: bytesToHex(full) },
      }
    }
    seen.set(value, i)
    if (pause && (i + 1) % chunk === 0) await pause()
  }
  return { found: false, attempts: maxAttempts, bits }
}
