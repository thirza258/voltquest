/**
 * AES-128/192/256 (FIPS 197) with a trace of every transformation, for the round visualizer. The
 * S-box is derived from its definition (multiplicative inverse in GF(2⁸) followed by the affine map)
 * instead of being typed in. Educational: table lookups are not constant-time, so this code leaks
 * through cache timing; real encryption uses Web Crypto or a vetted library.
 *
 * States are 16-byte arrays in FIPS 197 order: byte i is row i % 4, column ⌊i / 4⌋.
 */

/** Multiplication in GF(2⁸) modulo x⁸ + x⁴ + x³ + x + 1 (0x11b). */
export function gfMul(a, b) {
  let product = 0
  for (let i = 0; i < 8; i++) {
    if (b & 1) product ^= a
    const carry = a & 0x80
    a = (a << 1) & 0xff
    if (carry) a ^= 0x1b
    b >>= 1
  }
  return product
}

/** Multiplicative inverse in GF(2⁸) (0 maps to 0): a²⁵⁴. */
export function gfInverse(a) {
  if (a === 0) return 0
  let result = 1, base = a, exponent = 254
  while (exponent) {
    if (exponent & 1) result = gfMul(result, base)
    base = gfMul(base, base)
    exponent >>= 1
  }
  return result
}

const rotl8 = (x, n) => ((x << n) | (x >> (8 - n))) & 0xff

/** S-box: b ⊕ (b ⋘ 1) ⊕ (b ⋘ 2) ⊕ (b ⋘ 3) ⊕ (b ⋘ 4) ⊕ 0x63 with b = a⁻¹ (FIPS 197 §5.1.1). */
export const SBOX = Uint8Array.from({ length: 256 }, (_, a) => {
  const b = gfInverse(a)
  return b ^ rotl8(b, 1) ^ rotl8(b, 2) ^ rotl8(b, 3) ^ rotl8(b, 4) ^ 0x63
})
export const INV_SBOX = (() => {
  const inverse = new Uint8Array(256)
  SBOX.forEach((value, index) => { inverse[value] = index })
  return inverse
})()

export const ROUNDS = { 16: 10, 24: 12, 32: 14 }

/** Key expansion (FIPS 197 §5.2): Nb·(Nr + 1) four-byte words, with Rcon computed as xᶦ⁻¹ in GF(2⁸). */
export function expandKey(key) {
  const Nk = key.length / 4
  const Nr = ROUNDS[key.length]
  if (!Nr) throw new Error('AES keys are 16, 24 or 32 bytes (128, 192 or 256 bits).')
  const words = []
  for (let i = 0; i < Nk; i++) words.push([key[4 * i], key[4 * i + 1], key[4 * i + 2], key[4 * i + 3]])
  let rcon = 1
  for (let i = Nk; i < 4 * (Nr + 1); i++) {
    let temp = [...words[i - 1]]
    if (i % Nk === 0) {
      temp = [SBOX[temp[1]] ^ rcon, SBOX[temp[2]], SBOX[temp[3]], SBOX[temp[0]]]
      rcon = gfMul(rcon, 2)
    } else if (Nk > 6 && i % Nk === 4) {
      temp = temp.map(byte => SBOX[byte])
    }
    words.push(words[i - Nk].map((byte, j) => byte ^ temp[j]))
  }
  const roundKeys = []
  for (let round = 0; round <= Nr; round++) roundKeys.push(Uint8Array.from(words.slice(4 * round, 4 * round + 4).flat()))
  return { words, roundKeys, rounds: Nr }
}

const addRoundKey = (state, key) => state.map((byte, i) => byte ^ key[i])
const subBytes = (state, box = SBOX) => state.map(byte => box[byte])
/** Row r shifts left by r positions. */
const shiftRows = state => state.map((_, i) => state[(i % 4) + 4 * ((Math.floor(i / 4) + (i % 4)) % 4)])
const invShiftRows = state => state.map((_, i) => state[(i % 4) + 4 * ((Math.floor(i / 4) - (i % 4) + 4) % 4)])

function mixColumns(state, matrix = [2, 3, 1, 1]) {
  const out = new Uint8Array(16)
  for (let c = 0; c < 4; c++) {
    const column = state.slice(4 * c, 4 * c + 4)
    for (let r = 0; r < 4; r++) {
      out[4 * c + r] = gfMul(matrix[(4 - r) % 4], column[0]) ^ gfMul(matrix[(5 - r) % 4], column[1]) ^ gfMul(matrix[(6 - r) % 4], column[2]) ^ gfMul(matrix[(7 - r) % 4], column[3])
    }
  }
  return out
}
const invMixColumns = state => mixColumns(state, [14, 11, 13, 9])

function checkBlock(block) {
  if (block.length !== 16) throw new Error('An AES block is 16 bytes (32 hex digits).')
}

/**
 * Encrypts one block. With `trace`, returns every intermediate state:
 * rounds[0] = { round: 0, start: input, roundKey, end } and, for rounds 1..Nr,
 * { round, start, afterSubBytes, afterShiftRows, afterMixColumns (absent in the last round), roundKey, end }.
 */
export function encryptBlock(key, block, { trace = false, expanded = null } = {}) {
  checkBlock(block)
  const { roundKeys, rounds } = expanded ?? expandKey(key)
  let state = addRoundKey(Uint8Array.from(block), roundKeys[0])
  const steps = trace ? [{ round: 0, start: Uint8Array.from(block), roundKey: roundKeys[0], end: state }] : null
  for (let round = 1; round <= rounds; round++) {
    const start = state
    const afterSubBytes = subBytes(state)
    const afterShiftRows = shiftRows(afterSubBytes)
    const afterMixColumns = round < rounds ? mixColumns(afterShiftRows) : null
    state = addRoundKey(afterMixColumns ?? afterShiftRows, roundKeys[round])
    if (steps) steps.push({ round, start, afterSubBytes, afterShiftRows, ...(afterMixColumns ? { afterMixColumns } : {}), roundKey: roundKeys[round], end: state })
  }
  return trace ? { output: state, steps } : state
}

/** Inverse cipher (FIPS 197 §5.3). */
export function decryptBlock(key, block, { expanded = null } = {}) {
  checkBlock(block)
  const { roundKeys, rounds } = expanded ?? expandKey(key)
  let state = addRoundKey(Uint8Array.from(block), roundKeys[rounds])
  for (let round = rounds - 1; round >= 0; round--) {
    state = subBytes(invShiftRows(state), INV_SBOX)
    state = addRoundKey(state, roundKeys[round])
    if (round > 0) state = invMixColumns(state)
  }
  return state
}

/** A 16-byte state as four rows of four bytes, for display. */
export const stateRows = state => [0, 1, 2, 3].map(r => [0, 1, 2, 3].map(c => state[r + 4 * c]))
