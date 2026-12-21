/**
 * Key, ciphertext and signature sizes in bytes. Post-quantum sizes are those of FIPS 203 (ML-KEM),
 * FIPS 204 (ML-DSA) and FIPS 205 (SLH-DSA), cross-checked against OpenSSL 3.6 in numbers.test.js.
 * Classical sizes are the raw encodings (RSA: modulus length; ECDSA P-256: uncompressed point and
 * r ‖ s; X25519 / Ed25519: RFC 7748 / RFC 8032).
 */

export const SIZES = Object.freeze({
  'ML-KEM-512': { family: 'kem', standard: 'FIPS 203', category: 1, publicKey: 800, secretKey: 1632, ciphertext: 768, sharedSecret: 32, assumption: 'Module-LWE' },
  'ML-KEM-768': { family: 'kem', standard: 'FIPS 203', category: 3, publicKey: 1184, secretKey: 2400, ciphertext: 1088, sharedSecret: 32, assumption: 'Module-LWE' },
  'ML-KEM-1024': { family: 'kem', standard: 'FIPS 203', category: 5, publicKey: 1568, secretKey: 3168, ciphertext: 1568, sharedSecret: 32, assumption: 'Module-LWE' },
  'ML-DSA-44': { family: 'signature', standard: 'FIPS 204', category: 2, publicKey: 1312, secretKey: 2560, signature: 2420, assumption: 'Module-LWE and Module-SIS' },
  'ML-DSA-65': { family: 'signature', standard: 'FIPS 204', category: 3, publicKey: 1952, secretKey: 4032, signature: 3309, assumption: 'Module-LWE and Module-SIS' },
  'ML-DSA-87': { family: 'signature', standard: 'FIPS 204', category: 5, publicKey: 2592, secretKey: 4896, signature: 4627, assumption: 'Module-LWE and Module-SIS' },
  'SLH-DSA-SHA2-128s': { family: 'signature', standard: 'FIPS 205', category: 1, publicKey: 32, secretKey: 64, signature: 7856, assumption: 'Hash function security' },
  'SLH-DSA-SHA2-128f': { family: 'signature', standard: 'FIPS 205', category: 1, publicKey: 32, secretKey: 64, signature: 17088, assumption: 'Hash function security' },
  'SLH-DSA-SHA2-192s': { family: 'signature', standard: 'FIPS 205', category: 3, publicKey: 48, secretKey: 96, signature: 16224, assumption: 'Hash function security' },
  'SLH-DSA-SHA2-192f': { family: 'signature', standard: 'FIPS 205', category: 3, publicKey: 48, secretKey: 96, signature: 35664, assumption: 'Hash function security' },
  'SLH-DSA-SHA2-256s': { family: 'signature', standard: 'FIPS 205', category: 5, publicKey: 64, secretKey: 128, signature: 29792, assumption: 'Hash function security' },
  'SLH-DSA-SHA2-256f': { family: 'signature', standard: 'FIPS 205', category: 5, publicKey: 64, secretKey: 128, signature: 49856, assumption: 'Hash function security' },
  X25519: { family: 'kem', standard: 'RFC 7748', category: null, publicKey: 32, secretKey: 32, ciphertext: 32, sharedSecret: 32, assumption: 'Elliptic-curve discrete logarithm (broken by Shor)', quantumVulnerable: true },
  'ECDH-P256': { family: 'kem', standard: 'SP 800-56A', category: null, publicKey: 65, secretKey: 32, ciphertext: 65, sharedSecret: 32, assumption: 'Elliptic-curve discrete logarithm (broken by Shor)', quantumVulnerable: true },
  'RSA-2048': { family: 'kem', standard: 'SP 800-56B', category: null, publicKey: 256, secretKey: 256, ciphertext: 256, sharedSecret: 32, assumption: 'Integer factorization (broken by Shor)', quantumVulnerable: true },
  'RSA-3072': { family: 'kem', standard: 'SP 800-56B', category: null, publicKey: 384, secretKey: 384, ciphertext: 384, sharedSecret: 32, assumption: 'Integer factorization (broken by Shor)', quantumVulnerable: true },
  Ed25519: { family: 'signature', standard: 'FIPS 186-5, RFC 8032', category: null, publicKey: 32, secretKey: 32, signature: 64, assumption: 'Elliptic-curve discrete logarithm (broken by Shor)', quantumVulnerable: true },
  'ECDSA-P256': { family: 'signature', standard: 'FIPS 186-5', category: null, publicKey: 65, secretKey: 32, signature: 64, assumption: 'Elliptic-curve discrete logarithm (broken by Shor)', quantumVulnerable: true },
  'RSA-PSS-2048': { family: 'signature', standard: 'FIPS 186-5', category: null, publicKey: 256, secretKey: 256, signature: 256, assumption: 'Integer factorization (broken by Shor)', quantumVulnerable: true },
})

export const SIZE_FIELDS = ['publicKey', 'secretKey', 'ciphertext', 'sharedSecret', 'signature']

export function size(algorithm, field) {
  const entry = SIZES[algorithm]
  if (!entry) throw new Error(`Unknown algorithm ${algorithm}.`)
  if (!SIZE_FIELDS.includes(field) || entry[field] === undefined) throw new Error(`${algorithm} has no ${field} size.`)
  return entry[field]
}
