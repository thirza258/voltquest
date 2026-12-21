/**
 * Textbook RSA with teaching numbers (tool `rsa`, course 11), the toy hash-then-sign used by the
 * `signatures` lab (course 12) and the authenticated toy key exchange (course 15): key generation from
 * p, q and e with the extended-Euclid table, square-and-multiply encryption and decryption, CRT
 * decryption (RFC 8017 §5.1.2), the textbook weaknesses (deterministic, malleable, small e) and a real
 * RSA-OAEP run by Web Crypto (`subtle` is injected). Toy keys are teaching values: textbook RSA is never
 * secure, at any size.
 */
import { bytesToHex, fromBase64 } from './bytes.js'
import { bitLength, egcd, gcd, lcm, millerRabin, mod, modInverse, modPow, modPowSteps, randomPrime, toBigInt } from './math.js'
import { sha256 } from './sha256.js'

/** Toy inputs (p, q, e) are limited to 2²⁵⁶, so n stays below 2⁵¹². */
export const TOY_MAX = 1n << 256n
/** Public exponents suggested when e shares a factor with φ(n). */
export const COMMON_EXPONENTS = Object.freeze([3n, 5n, 17n, 257n, 65537n])

function parse(text, name) {
  try {
    return { value: toBigInt(text, name) }
  } catch (error) {
    return { error: error.message }
  }
}

/** The first common exponent (or small odd number) that is coprime to φ and below n. */
export function suggestExponent(phi, n) {
  for (const e of COMMON_EXPONENTS) if (e < n && gcd(e, phi) === 1n) return e
  for (let e = 7n; e < n && e < 10000n; e += 2n) if (gcd(e, phi) === 1n) return e
  return null
}

/**
 * Checks toy RSA inputs given as text: p and q prime (Miller-Rabin) and different, each value at most
 * 2²⁵⁶, 3 ≤ e ≤ n − 1 with gcd(e, φ(n)) = 1 (RFC 8017 §3.1), and 0 ≤ m < n when m is given.
 * Returns an error message, or null when the inputs are valid.
 */
export function checkRsaInputs({ p: pText, q: qText, e: eText, m: mText }) {
  const fields = [['p', pText, 'Prime p'], ['q', qText, 'Prime q'], ['e', eText, 'Public exponent e']]
  if (mText !== undefined) fields.push(['m', mText, 'Message m'])
  const values = {}
  for (const [key, text, name] of fields) {
    const { value, error } = parse(text, name)
    if (error) return error
    if (value < 0n) return `${name} must not be negative.`
    if (value > TOY_MAX) return `${name} is larger than 2²⁵⁶. The toy accepts teaching values up to 2²⁵⁶ (78 digits).`
    values[key] = value
  }
  const { p, q, e, m } = values
  for (const [name, value] of [['p', p], ['q', q]]) {
    const test = millerRabin(value)
    if (!test.prime) return `${name} = ${value} is not prime: ${test.reason}`
  }
  if (p === q) return 'p and q must be different primes: with p = q, n = p² and anyone can take its square root.'
  const n = p * q
  const phi = (p - 1n) * (q - 1n)
  if (e < 3n || e >= n) return `The public exponent e must satisfy 3 ≤ e ≤ n − 1 = ${n - 1n}.`
  const g = gcd(e, phi)
  if (g !== 1n) {
    const suggestion = suggestExponent(phi, n)
    return `gcd(e, φ(n)) = gcd(${e}, ${phi}) = ${g}, so e has no inverse modulo φ(n) and there is no private exponent d.${suggestion ? ` Try e = ${suggestion}.` : ''}`
  }
  if (m !== undefined && m >= n) return `The message m must satisfy 0 ≤ m < n = ${n}.`
  return null
}

/**
 * Toy RSA key from p, q and e: n, φ(n), Carmichael's λ(n), d = e⁻¹ mod φ(n) with the extended-Euclid
 * table (rows r, s, t, q with r = s·φ(n) + t·e), and the CRT parameters dP, dQ and qInv.
 */
export function rsaKey({ p, q, e }) {
  const n = p * q
  const phi = (p - 1n) * (q - 1n)
  const lambda = lcm(p - 1n, q - 1n)
  const euclid = egcd(phi, e)
  if (euclid.gcd !== 1n) throw new Error(`gcd(e, φ(n)) = ${euclid.gcd}: e has no inverse modulo φ(n).`)
  const d = mod(euclid.y, phi)
  return {
    p, q, e, n, phi, lambda, d,
    dLambda: d % lambda,
    euclid,
    bits: bitLength(n),
    dP: d % (p - 1n),
    dQ: d % (q - 1n),
    qInv: modInverse(q, p),
  }
}

/** c = mᵉ mod n by square-and-multiply: { value, steps, multiplications } (steps: math.js modPowSteps). */
export const encrypt = (m, { e, n }) => modPowSteps(m, e, n)

/** m = cᵈ mod n by square-and-multiply. */
export const decrypt = (c, { d, n }) => modPowSteps(c, d, n)

/** Decryption with the Chinese remainder theorem (RFC 8017 §5.1.2, Garner's formula). */
export function decryptCrt(c, { p, q, dP, dQ, qInv }) {
  const m1 = modPow(c, dP, p)
  const m2 = modPow(c, dQ, q)
  const h = mod(qInv * (m1 - m2), p)
  return { m1, m2, h, m: m2 + h * q }
}

/**
 * Deterministic encryption lets anyone test guesses: encrypt the candidates 0, 1, 2, … with the public
 * key and compare with c. A generator that yields progress every `chunk` guesses (the caller may pause)
 * and returns { found, m, tries, limit }. The work is bounded by `limit` guesses and by `budget`
 * modular multiplications.
 */
export function* dictionaryAttack(c, { e, n }, { limit = 10000, budget = 400000, chunk = 2000 } = {}) {
  const perGuess = 2 * Math.max(1, bitLength(e))
  const max = Math.max(1, Math.min(limit, Math.floor(budget / perGuess), Number(n < 1000000n ? n : 1000000n)))
  for (let guess = 0; guess < max; guess++) {
    if (modPow(BigInt(guess), e, n) === c) return { found: true, m: BigInt(guess), tries: guess + 1, limit: max }
    if ((guess + 1) % chunk === 0) yield { tries: guess + 1, limit: max }
  }
  return { found: false, m: null, tries: max, limit: max }
}

/** Runs a generator to completion without pausing (tests and small inputs). */
export function runToEnd(generator) {
  for (;;) {
    const { value, done } = generator.next()
    if (done) return value
  }
}

/** Malleability: c′ = c·kᵉ mod n decrypts to k·m mod n, without knowing m or d. */
export function malleate(c, { e, n }, factor = 2n) {
  const multiplier = modPow(factor, e, n)
  return { factor, multiplier, cPrime: mod(c * multiplier, n) }
}

/** ⌊x^(1/k)⌋ for x ≥ 0 and k ≥ 1 (Newton's method on BigInt). */
export function integerRoot(x, k) {
  if (x < 0n) throw new Error('Only non-negative numbers have a real root here.')
  if (!Number.isInteger(k) || k < 1) throw new Error('The root degree must be a positive whole number.')
  if (x < 2n || k === 1) return x
  const bits = bitLength(x)
  if (k >= bits) return 1n
  const K = BigInt(k)
  let y = 1n << BigInt(Math.ceil(bits / k))
  for (let i = 0; i < 10000; i++) {
    const next = ((K - 1n) * y + x / y ** (K - 1n)) / K
    if (next >= y) break
    y = next
  }
  while (y ** K > x) y -= 1n
  while ((y + 1n) ** K <= x) y += 1n
  return y
}

/** Whether mᵉ < n without computing a huge power. */
export function powerBelow(m, e, n) {
  if (m <= 1n) return m < n
  const bits = bitLength(m)
  if (e * BigInt(bits - 1) >= BigInt(bitLength(n))) return false
  return m ** e < n
}

/**
 * Small-exponent attack: when mᵉ < n there is no reduction modulo n, so c = mᵉ over the integers and the
 * integer e-th root of c is m. The attacker computes the root and checks rootᵉ = c.
 */
export function smallExponentAttack(c, { e, n }, m = null) {
  const degree = e <= 1_000_000n ? Number(e) : null
  const root = degree === null ? (c > 1n ? 1n : c) : integerRoot(c, degree)
  const exact = root <= 1n ? root === c : degree !== null && BigInt(bitLength(root)) * e <= 8192n && root ** e === c
  return { root, exact, applies: m === null ? exact : powerBelow(m, e, n) }
}

/**
 * Two random probable primes of `bits` bits (teaching sizes 8-64) from randomBytes (math.js randomPrime),
 * retried until p ≠ q, gcd(e, φ(n)) = 1, e ≤ n − 1 and m < n.
 */
export function generateRsaPrimes({ bits, e, m = 0n, randomBytes, attempts = 200 }) {
  if (!Number.isInteger(bits) || bits < 8 || bits > 64) throw new Error('Choose 8-64 bits per prime.')
  const largest = (1n << BigInt(2 * bits)) - 1n
  if (e >= largest) throw new Error(`e = ${e} is too large for ${bits}-bit primes: n would be at most ${largest}. Choose more bits or a smaller e.`)
  if (m >= largest) throw new Error(`m = ${m} does not fit below n with ${bits}-bit primes. Choose more bits or a smaller message.`)
  for (let tries = 1; tries <= attempts; tries++) {
    const p = randomPrime(bits, randomBytes)
    const q = randomPrime(bits, randomBytes)
    const n = p * q
    if (p === q || gcd(e, (p - 1n) * (q - 1n)) !== 1n || e >= n || m >= n) continue
    return { p, q, tries }
  }
  throw new Error(`No pair of ${bits}-bit primes met gcd(e, φ(n)) = 1 and m < n in ${attempts} tries. Choose more bits or another e.`)
}

/** Teaching key pairs for hash-then-sign (never secure: n factors instantly). */
export const TOY_SIGNING_KEYS = Object.freeze({
  alice: Object.freeze({ name: 'Alice', p: 61n, q: 53n, e: 17n }),
  bob: Object.freeze({ name: 'Bob', p: 71n, q: 79n, e: 17n }),
})

/** The toy "hash": SHA-256 of the bytes, read as a big-endian integer, reduced modulo n. */
export function toyHash(bytes, n) {
  const digest = sha256(bytes)
  const digestHex = bytesToHex(digest)
  return { digestHex, h: BigInt(`0x${digestHex}`) % n }
}

/** Hash-then-sign with textbook RSA: s = (SHA-256(message) mod n)ᵈ mod n. Insecure teaching scheme. */
export function toySign(bytes, key) {
  const { digestHex, h } = toyHash(bytes, key.n)
  return { digestHex, h, s: modPow(h, key.d, key.n) }
}

/** Verifies s against the message: sᵉ mod n must equal SHA-256(message) mod n. */
export function toyVerify(bytes, s, { n, e }) {
  const { digestHex, h } = toyHash(bytes, n)
  const recovered = modPow(s, e, n)
  return { digestHex, h, recovered, valid: recovered === h }
}

function fromBase64Url(text) {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/')
  return fromBase64(base64 + '='.repeat((4 - (base64.length % 4)) % 4))
}

const OAEP = { name: 'RSA-OAEP' }

/**
 * A real RSA-OAEP run (RFC 8017, SHA-256) by Web Crypto: a fresh key pair whose private key is not
 * extractable, the same message encrypted twice and both ciphertexts decrypted. Returns public data and
 * the CryptoKey objects (which never leave memory).
 */
export async function rsaOaepRun(subtle, message, { modulusLength = 2048 } = {}) {
  if (!subtle) throw new Error('Web Crypto is not available here (it needs a secure context: https or localhost).')
  const keys = await subtle.generateKey({ name: 'RSA-OAEP', modulusLength, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, false, ['encrypt', 'decrypt'])
  const jwk = await subtle.exportKey('jwk', keys.publicKey)
  const modulus = fromBase64Url(jwk.n)
  const ciphertexts = []
  for (let i = 0; i < 2; i++) ciphertexts.push(new Uint8Array(await subtle.encrypt(OAEP, keys.publicKey, message)))
  const decrypted = []
  for (const ciphertext of ciphertexts) decrypted.push(new Uint8Array(await subtle.decrypt(OAEP, keys.privateKey, ciphertext)))
  return {
    keys,
    modulusBits: bitLength(BigInt(`0x${bytesToHex(modulus)}`)),
    modulusHex: bytesToHex(modulus),
    publicExponent: BigInt(`0x${bytesToHex(fromBase64Url(jwk.e))}`),
    ciphertexts,
    decrypted,
    // RFC 8017 §7.1.1: mLen ≤ k − 2·hLen − 2 with hLen = 32 for SHA-256.
    maxMessageBytes: modulus.length - 2 * 32 - 2,
  }
}

/** Decrypts an RSA-OAEP (SHA-256) ciphertext with a Web Crypto private key. */
export async function rsaOaepDecrypt(subtle, privateKey, ciphertext) {
  return new Uint8Array(await subtle.decrypt(OAEP, privateKey, ciphertext))
}
