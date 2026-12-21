/**
 * Block cipher modes over the teaching AES (aes.js) for the Symmetric Encryption Studio: ECB, CBC and CTR
 * (SP 800-38A) on whole blocks, PKCS#7 padding as a separate step, 32×32 image fixtures that show why ECB
 * leaks patterns, the CBC bit-flipping demonstration, CTR keystream reuse with crib dragging, and the
 * helpers of the AES round visualizer (key-expansion columns, per-step states, diffusion per round).
 *
 * Educational code: verified against SP 800-38A, FIPS 197 and Node's OpenSSL in modes.test.js, but table
 * lookups and early-exit checks are not constant-time. Real encryption uses Web Crypto AES-GCM or a vetted
 * library. Plain JavaScript; no DOM, timers or randomness.
 */

import { SBOX, decryptBlock, encryptBlock, expandKey, gfMul } from './aes.js'
import { bytesToHex, flipBit, hammingDistance, hexToBytes, xorBytes } from './bytes.js'

export const BLOCK = 16
/** Upper bound for one call of a mode function (the labs use about 1 KiB). */
export const MAX_MODE_BYTES = 65536

/** SP 800-38A example key (the FIPS 197 Appendix A.1 key): a published teaching value, never a real key. */
export const TEACHING_KEY_HEX = '2b7e151628aed2a6abf7158809cf4f3c'
/** SP 800-38A F.2.1 initialization vector. */
export const TEACHING_IV_HEX = '000102030405060708090a0b0c0d0e0f'
/** SP 800-38A F.5.1 initial counter block. */
export const TEACHING_COUNTER_HEX = 'f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff'

const hex2 = byte => byte.toString(16).padStart(2, '0')

function checkData(data, { whole = true } = {}) {
  if (data.length > MAX_MODE_BYTES) throw new Error(`The teaching modes process at most ${MAX_MODE_BYTES} bytes per call.`)
  if (whole && data.length % BLOCK) throw new Error('ECB and CBC work on whole 16-byte blocks: pad the message first (PKCS#7).')
}

function checkBlockInput(block, name) {
  if (block.length !== BLOCK) throw new Error(`The ${name} is 16 bytes (32 hex digits).`)
}

// ---------------------------------------------------------------------------------------------------------
// Padding (PKCS#7, RFC 5652 §6.3)

/** Appends n bytes of value n (1 ≤ n ≤ 16), so a whole extra block is added when the length is already a multiple. */
export function pkcs7Pad(data, block = BLOCK) {
  const n = block - (data.length % block)
  const out = new Uint8Array(data.length + n)
  out.set(data)
  out.fill(n, data.length)
  return out
}

/**
 * Checks and removes PKCS#7 padding without throwing: { ok: true, data, padLength } or { ok: false, reason }.
 * The early exit is deliberate teaching code: a receiver that reveals *why* padding failed is a padding oracle.
 */
export function pkcs7Unpad(data, block = BLOCK) {
  if (!data.length || data.length % block) return { ok: false, reason: 'The length is not a whole number of blocks.' }
  const n = data[data.length - 1]
  if (n < 1 || n > block) return { ok: false, reason: `The last byte is ${hex2(n)}, which is not a padding length from 01 to ${hex2(block)}.` }
  for (let i = data.length - n; i < data.length; i++) {
    if (data[i] !== n) return { ok: false, reason: `Padding byte ${i} is ${hex2(data[i])}; all ${n} padding bytes must be ${hex2(n)}.` }
  }
  return { ok: true, data: data.slice(0, data.length - n), padLength: n }
}

// ---------------------------------------------------------------------------------------------------------
// Modes on whole blocks (SP 800-38A §6.1, §6.2, §6.5)

/** ECB: Cᵢ = E(K, Pᵢ). Equal plaintext blocks give equal ciphertext blocks. */
export function ecbEncrypt(key, data) {
  checkData(data)
  const expanded = expandKey(key)
  const out = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i += BLOCK) out.set(encryptBlock(key, data.subarray(i, i + BLOCK), { expanded }), i)
  return out
}

export function ecbDecrypt(key, data) {
  checkData(data)
  const expanded = expandKey(key)
  const out = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i += BLOCK) out.set(decryptBlock(key, data.subarray(i, i + BLOCK), { expanded }), i)
  return out
}

/** CBC: Cᵢ = E(K, Pᵢ ⊕ Cᵢ₋₁) with C₀ = IV. */
export function cbcEncrypt(key, iv, data) {
  checkData(data)
  checkBlockInput(iv, 'IV')
  const expanded = expandKey(key)
  const out = new Uint8Array(data.length)
  let previous = Uint8Array.from(iv)
  for (let i = 0; i < data.length; i += BLOCK) {
    previous = encryptBlock(key, xorBytes(data.subarray(i, i + BLOCK), previous), { expanded })
    out.set(previous, i)
  }
  return out
}

/** CBC decryption: Pᵢ = D(K, Cᵢ) ⊕ Cᵢ₋₁. */
export function cbcDecrypt(key, iv, data) {
  checkData(data)
  checkBlockInput(iv, 'IV')
  const expanded = expandKey(key)
  const out = new Uint8Array(data.length)
  let previous = Uint8Array.from(iv)
  for (let i = 0; i < data.length; i += BLOCK) {
    const block = data.slice(i, i + BLOCK)
    out.set(xorBytes(decryptBlock(key, block, { expanded }), previous), i)
    previous = block
  }
  return out
}

/** The standard incrementing function on the whole 128-bit block, big-endian, modulo 2¹²⁸ (as OpenSSL does). */
export function incrementCounter(counter) {
  const next = Uint8Array.from(counter)
  for (let i = next.length - 1; i >= 0; i--) {
    next[i] = (next[i] + 1) & 0xff
    if (next[i] !== 0) break
  }
  return next
}

/** CTR keystream E(K, T₁) ‖ E(K, T₂) ‖ … truncated to `length` bytes, with T₁ the initial counter block. */
export function ctrKeystream(key, counter, length) {
  checkBlockInput(counter, 'initial counter block')
  if (!Number.isInteger(length) || length < 0) throw new Error('The keystream length must be a whole number of bytes.')
  checkData({ length }, { whole: false })
  const expanded = expandKey(key)
  const out = new Uint8Array(length)
  let block = Uint8Array.from(counter)
  for (let i = 0; i < length; i += BLOCK) {
    out.set(encryptBlock(key, block, { expanded }).subarray(0, Math.min(BLOCK, length - i)), i)
    block = incrementCounter(block)
  }
  return out
}

/** CTR encryption and decryption (the same operation): data ⊕ keystream. Any length; no padding. */
export const ctrXor = (key, counter, data) => xorBytes(data, ctrKeystream(key, counter, data.length))

/** Number of distinct 16-byte blocks (a trailing partial block counts as a block). */
export function distinctBlocks(bytes) {
  const seen = new Set()
  for (let i = 0; i < bytes.length; i += BLOCK) seen.add(bytesToHex(bytes.subarray(i, i + BLOCK)))
  return seen.size
}

/** Distinct blocks with how often each occurs, most frequent first (ties in order of first appearance). */
export function blockCounts(bytes) {
  const counts = new Map()
  for (let i = 0; i < bytes.length; i += BLOCK) {
    const key = bytesToHex(bytes.subarray(i, i + BLOCK))
    const entry = counts.get(key) ?? { hex: key, count: 0, first: i / BLOCK }
    entry.count += 1
    counts.set(key, entry)
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.first - b.first)
}

// ---------------------------------------------------------------------------------------------------------
// Image fixtures: 32×32 gray pixels, one byte each, stored tile by tile so that each 16-byte AES block is
// one 4×4 tile. With row-major order a block would be a 16-pixel strip of a row and the same leak would
// appear in strips; tiles keep the outline legible at this small size.

export const IMAGE_SIZE = 32
export const IMAGE_TILE = 4
export const IMAGE_NAMES = Object.freeze(['logo', 'stripes', 'checker'])
const LIGHT = 0xe6, MID = 0x8c, DARK = 0x2a

/** Padlock logo on a flat background: shackle (mid gray), body (dark) and keyhole. Integer geometry only. */
function logoPixel(x, y) {
  const dx = 2 * x - 31 // twice the distance to the centre column 15.5
  if (x >= 6 && x <= 25 && y >= 14 && y <= 29) {
    const keyhole = dx * dx + (2 * y - 39) ** 2 <= 18 || (x >= 15 && x <= 16 && y >= 19 && y <= 25)
    return keyhole ? LIGHT : DARK
  }
  if (y <= 13) {
    const r2 = dx * dx + (2 * y - 26) ** 2 // twice the distance to (15.5, 13), squared
    if (r2 >= 11 * 11 && r2 <= 18 * 18) return MID
  }
  return LIGHT
}

const PAINTERS = {
  logo: logoPixel,
  stripes: (x, y) => ((x + y) % 16 < 8 ? DARK : LIGHT),
  checker: (x, y) => (((x >> 3) + (y >> 3)) % 2 ? DARK : LIGHT),
}

/** Row-major gray levels of a fixture: pixel (x, y) is byte y·32 + x. */
export function imagePixels(name) {
  const paint = PAINTERS[name]
  if (!paint) throw new Error(`Unknown image ${name}; choose ${IMAGE_NAMES.join(', ')}.`)
  const out = new Uint8Array(IMAGE_SIZE * IMAGE_SIZE)
  for (let y = 0; y < IMAGE_SIZE; y++) for (let x = 0; x < IMAGE_SIZE; x++) out[y * IMAGE_SIZE + x] = paint(x, y)
  return out
}

const TILES_PER_ROW = IMAGE_SIZE / IMAGE_TILE
/** Byte offset of pixel (x, y) when the image is stored tile by tile (block b = tile b, row by row inside). */
export const tileOffset = (x, y) => (((y >> 2) * TILES_PER_ROW + (x >> 2)) * BLOCK) + (y & 3) * IMAGE_TILE + (x & 3)

/** Row-major pixels → tile-ordered bytes (1024 bytes = 64 blocks). */
export function pixelsToBlocks(pixels) {
  const out = new Uint8Array(pixels.length)
  for (let y = 0; y < IMAGE_SIZE; y++) for (let x = 0; x < IMAGE_SIZE; x++) out[tileOffset(x, y)] = pixels[y * IMAGE_SIZE + x]
  return out
}

/** Tile-ordered bytes → row-major pixels, so ciphertext bytes can be drawn as gray levels. */
export function blocksToPixels(bytes) {
  const out = new Uint8Array(bytes.length)
  for (let y = 0; y < IMAGE_SIZE; y++) for (let x = 0; x < IMAGE_SIZE; x++) out[y * IMAGE_SIZE + x] = bytes[tileOffset(x, y)]
  return out
}

/**
 * Encrypts a fixture with ECB, CBC and CTR under one key. The image is exactly 64 blocks, so no padding is
 * involved. Returns, per variant, the bytes (tile order), the pixels to draw and the distinct block count.
 */
export function imageModes(name, { key = hexToBytes(TEACHING_KEY_HEX), iv = hexToBytes(TEACHING_IV_HEX), counter = hexToBytes(TEACHING_COUNTER_HEX) } = {}) {
  const plaintext = pixelsToBlocks(imagePixels(name))
  const view = bytes => ({ bytes, pixels: blocksToPixels(bytes), distinctBlocks: distinctBlocks(bytes) })
  return {
    plaintext: view(plaintext),
    ecb: view(ecbEncrypt(key, plaintext)),
    cbc: view(cbcEncrypt(key, iv, plaintext)),
    ctr: view(ctrXor(key, counter, plaintext)),
  }
}

// ---------------------------------------------------------------------------------------------------------
// CBC bit flipping

/**
 * Encrypts `message` with CBC and PKCS#7, XORs ciphertext byte `flipByte` with `mask` and decrypts.
 * Decryption of block k is D(K, Cₖ) ⊕ Cₖ₋₁, so the flipped block k decrypts to garbage and the same bits
 * flip in plaintext block k + 1. The raw decryption is returned even when the padding check fails.
 */
export function cbcBitFlip(key, iv, message, flipByte, mask = 0x01) {
  const padded = pkcs7Pad(message)
  const ciphertext = cbcEncrypt(key, iv, padded)
  if (!Number.isInteger(flipByte) || flipByte < 0 || flipByte >= ciphertext.length) throw new Error(`Choose a ciphertext byte from 0 to ${ciphertext.length - 1}.`)
  if (!Number.isInteger(mask) || mask < 1 || mask > 255) throw new Error('The flip mask is one byte from 01 to ff.')
  const tampered = Uint8Array.from(ciphertext)
  tampered[flipByte] ^= mask
  const decrypted = cbcDecrypt(key, iv, tampered)
  const changed = []
  for (let i = 0; i < padded.length; i++) if (decrypted[i] !== padded[i]) changed.push(i)
  const block = Math.floor(flipByte / BLOCK)
  const start = block * BLOCK
  return {
    padded, ciphertext, tampered, decrypted, changed, mask,
    block,
    garbledBits: hammingDistance(decrypted.subarray(start, start + BLOCK), padded.subarray(start, start + BLOCK)),
    nextIndex: flipByte + BLOCK < padded.length ? flipByte + BLOCK : null,
    padding: pkcs7Unpad(decrypted),
  }
}

// ---------------------------------------------------------------------------------------------------------
// CTR keystream reuse and crib dragging

/** Two messages under the same key and the same initial counter: c₁ ⊕ c₂ = p₁ ⊕ p₂ on the common length. */
export function ctrReuse(key, counter, p1, p2) {
  const c1 = ctrXor(key, counter, p1), c2 = ctrXor(key, counter, p2)
  const length = Math.min(p1.length, p2.length)
  const xorCiphertexts = xorBytes(c1.subarray(0, length), c2.subarray(0, length))
  const xorPlaintexts = xorBytes(p1.subarray(0, length), p2.subarray(0, length))
  return { c1, c2, length, xorCiphertexts, xorPlaintexts, equal: bytesToHex(xorCiphertexts) === bytesToHex(xorPlaintexts), keystream: ctrKeystream(key, counter, Math.max(p1.length, p2.length)) }
}

const TEXTLIKE = /[A-Za-z0-9 .,!?']/
/** Share of bytes that look like English text (letters, digits, space and . , ! ? '). */
export function textScore(bytes) {
  if (!bytes.length) return 0
  let good = 0
  for (const byte of bytes) if (byte < 128 && TEXTLIKE.test(String.fromCharCode(byte))) good++
  return good / bytes.length
}

/**
 * Slides the crib over x = c₁ ⊕ c₂. At the right offset, crib ⊕ x is the other message's text there.
 * Returns one row per offset: { offset, candidate (bytes), score (0–1), plausible (every byte text-like) }.
 */
export function cribDrag(xor, crib) {
  if (!crib.length) throw new Error('The crib needs at least one byte.')
  if (crib.length > xor.length) throw new Error(`The crib (${crib.length} bytes) is longer than the ${xor.length} bytes that can be compared.`)
  const rows = []
  for (let offset = 0; offset + crib.length <= xor.length; offset++) {
    const candidate = xorBytes(crib, xor.subarray(offset, offset + crib.length))
    const score = textScore(candidate)
    rows.push({ offset, candidate, score, plausible: score === 1 })
  }
  return rows
}

// ---------------------------------------------------------------------------------------------------------
// AES round visualizer helpers

const wordHex = word => bytesToHex(word)

/**
 * Key expansion rows in the layout of FIPS 197 Appendix A: for i ≥ Nk the columns temp, RotWord, SubWord,
 * Rcon, temp ⊕ Rcon, w[i − Nk] and w[i]; for i < Nk the key words. The words themselves come from aes.js.
 */
export function keyExpansionRows(key) {
  const { words, rounds } = expandKey(key)
  const nk = key.length / 4
  const rows = []
  let rcon = 1
  for (let i = 0; i < words.length; i++) {
    if (i < nk) {
      rows.push({ i, word: wordHex(words[i]), fromKey: true })
      continue
    }
    const row = { i, temp: wordHex(words[i - 1]) }
    let temp = [...words[i - 1]]
    if (i % nk === 0) {
      const rotated = [temp[1], temp[2], temp[3], temp[0]]
      const substituted = rotated.map(byte => SBOX[byte])
      temp = substituted.map((byte, j) => (j === 0 ? byte ^ rcon : byte))
      Object.assign(row, { rotWord: wordHex(rotated), subWord: wordHex(substituted), rcon: wordHex([rcon, 0, 0, 0]), afterRcon: wordHex(temp) })
      rcon = gfMul(rcon, 2)
    } else if (nk > 6 && i % nk === 4) {
      temp = temp.map(byte => SBOX[byte])
      row.subWord = wordHex(temp)
    }
    const word = words[i - nk].map((byte, j) => byte ^ temp[j])
    if (wordHex(word) !== wordHex(words[i])) throw new Error(`Key expansion row ${i} is inconsistent.`)
    rows.push(Object.assign(row, { previous: wordHex(words[i - nk]), word: wordHex(word) }))
  }
  return { rows, rounds, nk }
}

/**
 * Flattens an aes.js trace into one entry per transformation: round 0 AddRoundKey, then SubBytes,
 * ShiftRows, MixColumns (not in the last round) and AddRoundKey per round. Each entry has the state
 * before and after, and the round key for AddRoundKey.
 */
export function aesStepList(steps) {
  const list = []
  for (const step of steps) {
    if (step.round === 0) {
      list.push({ round: 0, operation: 'AddRoundKey', before: step.start, after: step.end, roundKey: step.roundKey })
      continue
    }
    list.push({ round: step.round, operation: 'SubBytes', before: step.start, after: step.afterSubBytes })
    list.push({ round: step.round, operation: 'ShiftRows', before: step.afterSubBytes, after: step.afterShiftRows })
    if (step.afterMixColumns) list.push({ round: step.round, operation: 'MixColumns', before: step.afterShiftRows, after: step.afterMixColumns })
    list.push({ round: step.round, operation: 'AddRoundKey', before: step.afterMixColumns ?? step.afterShiftRows, after: step.end, roundKey: step.roundKey })
  }
  return list
}

/** Number of byte positions where two equal-length states differ. */
export function differingBytes(a, b) {
  let count = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) count++
  return count
}

/**
 * Encrypts `block` and the same block with bit `bitIndex` flipped (bit 0 = most significant bit of byte 0)
 * and compares the states after every round (round 0 = after the initial AddRoundKey).
 */
export function roundDifferences(key, block, bitIndex) {
  const expanded = expandKey(key)
  const original = encryptBlock(key, block, { trace: true, expanded })
  const flipped = flipBit(block, bitIndex)
  const modified = encryptBlock(key, flipped, { trace: true, expanded })
  return {
    flipped,
    original,
    modified,
    rounds: original.steps.map((step, i) => ({ round: step.round, bits: hammingDistance(step.end, modified.steps[i].end), bytes: differingBytes(step.end, modified.steps[i].end) })),
  }
}
