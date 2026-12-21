/**
 * SHA-3 and SHAKE (FIPS 202) on the Keccak-f[1600] permutation, with 64-bit lanes stored as 32-bit
 * halves. The round constants and rotation offsets are derived from the specification's definitions
 * (the rc LFSR and the (x, y) → (y, 2x + 3y) walk) rather than typed in. Teaching code verified against
 * FIPS 202 examples and Node's OpenSSL.
 */

/** rc(t) of FIPS 202 Algorithm 5, computed with the LFSR x⁸ + x⁶ + x⁵ + x⁴ + 1. */
function roundConstantBit(t) {
  if (t % 255 === 0) return 1
  let R = [1, 0, 0, 0, 0, 0, 0, 0]
  for (let i = 1; i <= t % 255; i++) {
    R = [0, ...R]
    R[0] ^= R[8]; R[4] ^= R[8]; R[5] ^= R[8]; R[6] ^= R[8]
    R = R.slice(0, 8)
  }
  return R[0]
}

/** Round constants as [lo, hi] 32-bit pairs (FIPS 202 Algorithm 6). */
export const ROUND_CONSTANTS = Array.from({ length: 24 }, (_, round) => {
  let lo = 0, hi = 0
  for (let j = 0; j <= 6; j++) {
    if (!roundConstantBit(j + 7 * round)) continue
    const bit = (1 << j) - 1
    if (bit < 32) lo |= 1 << bit
    else hi |= 1 << (bit - 32)
  }
  return [lo >>> 0, hi >>> 0]
})

/** Rotation offsets r[x + 5y] (FIPS 202 Algorithm 2, ρ). */
export const ROTATIONS = (() => {
  const offsets = Array(25).fill(0)
  let x = 1, y = 0
  for (let t = 0; t < 24; t++) {
    offsets[x + 5 * y] = (((t + 1) * (t + 2)) / 2) % 64
    ;[x, y] = [y, (2 * x + 3 * y) % 5]
  }
  return offsets
})()

function rotl(lo, hi, n) {
  if (n === 0) return [lo, hi]
  if (n === 32) return [hi, lo]
  if (n < 32) return [((lo << n) | (hi >>> (32 - n))) >>> 0, ((hi << n) | (lo >>> (32 - n))) >>> 0]
  const m = n - 32
  return [((hi << m) | (lo >>> (32 - m))) >>> 0, ((lo << m) | (hi >>> (32 - m))) >>> 0]
}

/** Keccak-f[1600] on a Uint32Array(50) state: lane i is [state[2i] (low), state[2i+1] (high)]. */
export function keccakF(state) {
  const C = new Uint32Array(10), B = new Uint32Array(50)
  for (let round = 0; round < 24; round++) {
    for (let x = 0; x < 5; x++) {
      C[2 * x] = state[2 * x] ^ state[2 * (x + 5)] ^ state[2 * (x + 10)] ^ state[2 * (x + 15)] ^ state[2 * (x + 20)]
      C[2 * x + 1] = state[2 * x + 1] ^ state[2 * (x + 5) + 1] ^ state[2 * (x + 10) + 1] ^ state[2 * (x + 15) + 1] ^ state[2 * (x + 20) + 1]
    }
    for (let x = 0; x < 5; x++) {
      const [rlo, rhi] = rotl(C[2 * ((x + 1) % 5)], C[2 * ((x + 1) % 5) + 1], 1)
      const dlo = C[2 * ((x + 4) % 5)] ^ rlo, dhi = C[2 * ((x + 4) % 5) + 1] ^ rhi
      for (let y = 0; y < 25; y += 5) { state[2 * (x + y)] ^= dlo; state[2 * (x + y) + 1] ^= dhi }
    }
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) {
        const i = x + 5 * y
        const [lo, hi] = rotl(state[2 * i], state[2 * i + 1], ROTATIONS[i])
        const j = y + 5 * ((2 * x + 3 * y) % 5)
        B[2 * j] = lo; B[2 * j + 1] = hi
      }
    }
    for (let y = 0; y < 25; y += 5) {
      for (let x = 0; x < 5; x++) {
        const i = x + y, i1 = ((x + 1) % 5) + y, i2 = ((x + 2) % 5) + y
        state[2 * i] = B[2 * i] ^ (~B[2 * i1] & B[2 * i2])
        state[2 * i + 1] = B[2 * i + 1] ^ (~B[2 * i1 + 1] & B[2 * i2 + 1])
      }
    }
    state[0] ^= ROUND_CONSTANTS[round][0]
    state[1] ^= ROUND_CONSTANTS[round][1]
  }
  return state
}

/** Keccak sponge: rate in bytes, domain-separation suffix (0x06 SHA-3, 0x1f SHAKE), output length. */
export function keccak(bytes, rate, suffix, outputLength) {
  const state = new Uint32Array(50)
  const absorbBlock = (block, offset) => {
    for (let i = 0; i < rate; i++) {
      const lane = i >> 3, shift = (i & 3) * 8
      const word = 2 * lane + ((i & 7) >= 4 ? 1 : 0)
      state[word] ^= block[offset + i] << shift
    }
    keccakF(state)
  }
  let offset = 0
  for (; offset + rate <= bytes.length; offset += rate) absorbBlock(bytes, offset)
  const last = new Uint8Array(rate)
  last.set(bytes.subarray(offset))
  last[bytes.length - offset] ^= suffix
  last[rate - 1] ^= 0x80
  absorbBlock(last, 0)
  const out = new Uint8Array(outputLength)
  for (let produced = 0; produced < outputLength;) {
    for (let i = 0; i < rate && produced < outputLength; i++, produced++) {
      const lane = i >> 3, shift = (i & 3) * 8
      out[produced] = (state[2 * lane + ((i & 7) >= 4 ? 1 : 0)] >>> shift) & 255
    }
    if (produced < outputLength) keccakF(state)
  }
  return out
}

export const sha3_224 = bytes => keccak(bytes, 144, 0x06, 28)
export const sha3_256 = bytes => keccak(bytes, 136, 0x06, 32)
export const sha3_384 = bytes => keccak(bytes, 104, 0x06, 48)
export const sha3_512 = bytes => keccak(bytes, 72, 0x06, 64)
export const shake128 = (bytes, length) => keccak(bytes, 168, 0x1f, length)
export const shake256 = (bytes, length) => keccak(bytes, 136, 0x1f, length)
