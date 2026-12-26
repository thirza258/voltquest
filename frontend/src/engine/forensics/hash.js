/** MD5, SHA-1 and SHA-256 of actual bytes (@noble/hashes), and Shannon entropy. */
import { md5, sha1 } from '@noble/hashes/legacy.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { hex } from './bytes.js'

export const sha256Hex = bytes => hex(sha256(bytes))
export const sha1Hex = bytes => hex(sha1(bytes))
export const md5Hex = bytes => hex(md5(bytes))
export const digests = bytes => ({ md5: md5Hex(bytes), sha1: sha1Hex(bytes), sha256: sha256Hex(bytes) })

export const HASH_LENGTHS = { 32: 'MD5', 40: 'SHA-1', 64: 'SHA-256' }
/** Lower-case hex without separators, or null when the text is not a hash of a supported length. */
export function normalizeHash(value) {
  const clean = String(value ?? '').trim().toLowerCase().replace(/^(?:sha-?256|sha-?1|md5)[:=]\s*/, '').replace(/[\s:]/g, '')
  return /^[0-9a-f]+$/.test(clean) && HASH_LENGTHS[clean.length] ? clean : null
}
export function compareHash(expected, actual) {
  const a = normalizeHash(expected), b = normalizeHash(actual)
  if (!a || !b) return { comparable: false, match: false, reason: 'Enter a full MD5, SHA-1 or SHA-256 value' }
  if (a.length !== b.length) return { comparable: false, match: false, reason: `${HASH_LENGTHS[a.length]} cannot be compared with ${HASH_LENGTHS[b.length]}` }
  return { comparable: true, match: a === b, algorithm: HASH_LENGTHS[a.length] }
}

/** Shannon entropy in bits per byte (0-8). */
export function entropy(bytes) {
  if (!bytes.length) return 0
  const counts = new Uint32Array(256)
  for (let i = 0; i < bytes.length; i++) counts[bytes[i]]++
  let sum = 0
  for (const count of counts) if (count) { const p = count / bytes.length; sum -= p * Math.log2(p) }
  return sum === 0 ? 0 : sum
}
/** Entropy per block for a profile chart. */
export function entropyBlocks(bytes, block = 1024, max = 256) {
  const size = Math.max(block, Math.ceil(bytes.length / max))
  const out = []
  for (let offset = 0; offset < bytes.length; offset += size) out.push({ offset, value: entropy(bytes.subarray(offset, offset + size)) })
  return out
}
