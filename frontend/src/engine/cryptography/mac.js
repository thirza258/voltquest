/**
 * HMAC-SHA-256 (RFC 2104, FIPS 198-1), HKDF-SHA-256 (RFC 5869) and PBKDF2-HMAC-SHA-256 (RFC 8018)
 * on the teaching SHA-256, with step traces. Verified against RFC 4231, RFC 5869 and Node's OpenSSL.
 * The labs use Web Crypto for production-sized PBKDF2 runs; this module is bounded.
 */

import { concatBytes } from './bytes.js'
import { Sha256, sha256 } from './sha256.js'

const BLOCK = 64
export const MAX_PBKDF2_ITERATIONS = 200_000

function keyBlock(key) {
  const block = new Uint8Array(BLOCK)
  block.set(key.length > BLOCK ? sha256(key) : key)
  return block
}

/** Precomputed inner and outer states, so repeated HMACs under one key skip two compressions. */
export function hmacKey(key) {
  const block = keyBlock(key)
  const inner = new Sha256().update(block.map(byte => byte ^ 0x36))
  const outer = new Sha256().update(block.map(byte => byte ^ 0x5c))
  return {
    mac: message => outer.clone().update(inner.clone().update(message).digest()).digest(),
  }
}

/** HMAC-SHA-256(key, message). */
export const hmacSha256 = (key, message) => hmacKey(key).mac(message)

/** HMAC with its intermediate values, for the lab's explanation panel. */
export function hmacTrace(key, message) {
  const block = keyBlock(key)
  const ipad = block.map(byte => byte ^ 0x36), opad = block.map(byte => byte ^ 0x5c)
  const inner = sha256(concatBytes(ipad, message))
  return { keyBlock: block, ipad, opad, inner, tag: sha256(concatBytes(opad, inner)), hashedKey: key.length > BLOCK }
}

/** HKDF-Extract: PRK = HMAC(salt, IKM); an empty salt means 32 zero bytes. */
export const hkdfExtract = (salt, ikm) => hmacSha256(salt.length ? salt : new Uint8Array(32), ikm)

/** HKDF-Expand with the blocks T(1), T(2), … */
export function hkdfExpand(prk, info, length) {
  if (!Number.isInteger(length) || length < 1 || length > 255 * 32) throw new Error('HKDF-SHA-256 output must be 1-8160 bytes.')
  const key = hmacKey(prk)
  const blocks = []
  let previous = new Uint8Array(0)
  for (let i = 1; blocks.length * 32 < length; i++) {
    previous = key.mac(concatBytes(previous, info, Uint8Array.of(i)))
    blocks.push(previous)
  }
  return { okm: concatBytes(...blocks).slice(0, length), blocks }
}

export function hkdf(ikm, salt, info, length) {
  const prk = hkdfExtract(salt, ikm)
  const { okm, blocks } = hkdfExpand(prk, info, length)
  return { prk, okm, blocks }
}

/** PBKDF2-HMAC-SHA-256 (RFC 8018 §5.2), bounded to MAX_PBKDF2_ITERATIONS. */
export function pbkdf2Sha256(password, salt, iterations, length) {
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_PBKDF2_ITERATIONS) throw new Error(`Iterations must be 1-${MAX_PBKDF2_ITERATIONS} here; the lab uses Web Crypto for larger counts.`)
  if (!Number.isInteger(length) || length < 1 || length > 1024) throw new Error('Output length must be 1-1024 bytes.')
  const key = hmacKey(password)
  const blocks = []
  for (let i = 1; blocks.length * 32 < length; i++) {
    let u = key.mac(concatBytes(salt, Uint8Array.of(i >>> 24, (i >>> 16) & 255, (i >>> 8) & 255, i & 255)))
    const t = Uint8Array.from(u)
    for (let n = 1; n < iterations; n++) {
      u = key.mac(u)
      for (let j = 0; j < 32; j++) t[j] ^= u[j]
    }
    blocks.push(t)
  }
  return concatBytes(...blocks).slice(0, length)
}
