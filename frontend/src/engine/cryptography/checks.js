/**
 * The functions course content may call in lesson `checks` (docs/CRYPTOGRAPHY.md §7.2). Each returns
 * a string; cryptographyContent.test.js replays every check and requires the authored `expect`.
 */

import { affine, caesar, columnar, railFence, vigenere } from './classical.js'
import { bytesToHex, hexToBytes, toBase64, utf8 } from './bytes.js'
import { crt, factorize, formatFactors, gcd, isProbablePrime, mod, modInverse, modPow, toBase, toBigInt, totient } from './math.js'
import { sha256 } from './sha256.js'
import { sha3_256 } from './sha3.js'
import { hkdf, hmacSha256, pbkdf2Sha256 } from './mac.js'
import { encryptBlock } from './aes.js'
import { lcgSequence, uniformEntropy } from './random.js'
import { size } from './sizes.js'

const big = (value, name) => toBigInt(value, name)
const integer = (value, name) => {
  const n = Number(value)
  if (!Number.isInteger(n)) throw new Error(`${name} must be a whole number.`)
  return n
}

export const CHECKS = Object.freeze({
  'classical.caesar': (text, shift, mode = 'encrypt') => caesar(text, integer(shift, 'shift'), mode).output,
  'classical.affine': (text, a, b, mode = 'encrypt') => affine(text, integer(a, 'a'), integer(b, 'b'), mode).output,
  'classical.vigenere': (text, key, mode = 'encrypt') => vigenere(text, key, mode).output,
  'classical.columnar': (text, key, mode = 'encrypt') => columnar(text, key, mode).output,
  'classical.railFence': (text, rails, mode = 'encrypt') => railFence(text, integer(rails, 'rails'), mode).output,
  'encode.base64': text => toBase64(utf8(text)),
  'encode.hex': text => bytesToHex(utf8(text)),
  'math.mod': (a, m) => mod(big(a, 'a'), big(m, 'm')),
  'math.gcd': (a, b) => gcd(big(a, 'a'), big(b, 'b')),
  'math.modInverse': (a, m) => modInverse(big(a, 'a'), big(m, 'm')) ?? 'none',
  'math.modPow': (b, e, m) => modPow(big(b, 'base'), big(e, 'exponent'), big(m, 'modulus')),
  'math.isPrime': n => isProbablePrime(big(n, 'n')),
  'math.factorize': n => formatFactors(factorize(big(n, 'n')).factors),
  'math.totient': n => totient(big(n, 'n')),
  'math.crt': (residues, moduli) => crt(residues.map(value => big(value, 'residue')), moduli.map(value => big(value, 'modulus'))).x,
  'math.toBase': (n, base) => toBase(big(n, 'n'), integer(base, 'base')),
  'hash.sha256': text => bytesToHex(sha256(utf8(text))),
  'hash.sha3_256': text => bytesToHex(sha3_256(utf8(text))),
  'hash.hmacSha256': (keyText, messageText) => bytesToHex(hmacSha256(utf8(keyText), utf8(messageText))),
  'hash.hkdfSha256': (ikmHex, saltHex, infoHex, length) => bytesToHex(hkdf(hexToBytes(ikmHex), hexToBytes(saltHex), hexToBytes(infoHex), integer(length, 'length')).okm),
  'hash.pbkdf2Sha256': (password, salt, iterations, length) => {
    if (integer(iterations, 'iterations') > 100_000) throw new Error('Checks use at most 100,000 PBKDF2 iterations.')
    return bytesToHex(pbkdf2Sha256(utf8(password), utf8(salt), integer(iterations, 'iterations'), integer(length, 'length')))
  },
  'aes.encryptBlock': (keyHex, plaintextHex) => bytesToHex(encryptBlock(hexToBytes(keyHex), hexToBytes(plaintextHex))),
  'random.lcg': (a, c, m, seed, count) => lcgSequence(big(a, 'a'), big(c, 'c'), big(m, 'm'), big(seed, 'seed'), integer(count, 'count')).join(','),
  'entropy.uniform': (symbols, length) => uniformEntropy(Number(symbols), Number(length)).toFixed(2),
  'pqc.size': (algorithm, field) => size(algorithm, field),
})

/** Runs a check by name and returns its result as a string. Throws for unknown names. */
export async function runCheck(fn, args = []) {
  const check = CHECKS[fn]
  if (!check) throw new Error(`Unknown check function ${fn}.`)
  return String(await check(...args))
}
