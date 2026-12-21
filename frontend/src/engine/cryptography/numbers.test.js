import { generateKeyPairSync, encapsulate, sign } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { crt, egcd, euclidSteps, factorize, formatFactors, fromBase, gcd, isProbablePrime, millerRabin, modInverse, modPow, modPowSteps, randomPrime, sieve, toBigInt, totient } from './math.js'
import { affine, caesar, columnOrder, columnar, railFence, vigenere } from './classical.js'
import { applyMapping, chiSquared, crackVigenere, frequencyRankMapping, guessKeyLength, indexOfCoincidence, normalizeMapping, rankCaesarShifts } from './analysis.js'
import { findCycle, lcgSequence, lowBits, middleSquare, recoverTimeSeed, seeded, shannonEntropy, xorshift32 } from './random.js'
import { SIZES, size } from './sizes.js'
import { CHECKS, runCheck } from './checks.js'

const ENGLISH_TEXT = 'It is a truth universally acknowledged that a single man in possession of a good fortune must be in want of a wife. However little known the feelings or views of such a man may be on his first entering a neighbourhood this truth is so well fixed in the minds of the surrounding families that he is considered as the rightful property of some one or other of their daughters.'

describe('number theory', () => {
  it('parses integers and rejects anything else', () => {
    expect(toBigInt('3,233')).toBe(3233n)
    expect(toBigInt('0x10')).toBe(16n)
    expect(toBigInt(-5)).toBe(-5n)
    expect(() => toBigInt('12.5')).toThrow()
    expect(() => toBigInt('1e9')).toThrow()
    expect(fromBase('ff', 16)).toBe(255n)
    expect(() => fromBase('12', 2)).toThrow(/digit/)
  })
  it('runs Euclid and the extended algorithm with Bézout coefficients', () => {
    expect(euclidSteps(240n, 46n).gcd).toBe(2n)
    expect(euclidSteps(240n, 46n).rows[0]).toEqual({ a: 240n, b: 46n, q: 5n, r: 10n })
    const { gcd: g, x, y, rows } = egcd(240n, 46n)
    expect(g).toBe(2n)
    expect(240n * x + 46n * y).toBe(2n)
    expect(rows.at(-1).r).toBe(0n)
    for (const row of rows) expect(row.s * 240n + row.t * 46n).toBe(row.r)
    expect(modInverse(17n, 3120n)).toBe(2753n)
    expect(modInverse(7n, 26n)).toBe(15n)
    expect(modInverse(13n, 26n)).toBeNull()
    expect(gcd(-12n, 18n)).toBe(6n)
  })
  it('exponentiates by square-and-multiply with a step table', () => {
    expect(modPow(65n, 17n, 3233n)).toBe(2790n)
    expect(modPow(2790n, 2753n, 3233n)).toBe(65n)
    const { value, steps } = modPowSteps(5n, 13n, 23n)
    expect(value).toBe(21n)
    expect(steps.map(step => step.bit)).toEqual([1, 1, 0, 1])
    expect(modPow(3n, -1n, 7n)).toBe(5n)
    expect(modPow(10n, 0n, 1n)).toBe(0n)
  })
  it('tests primality, factors, and computes φ and the CRT', () => {
    expect(sieve(30)).toEqual([2, 3, 5, 7, 11, 13, 17, 19, 23, 29])
    expect(isProbablePrime(2n ** 127n - 1n)).toBe(true)
    expect(millerRabin(561n).prime).toBe(false)
    expect(millerRabin(3215031751n).prime).toBe(false)
    expect(isProbablePrime(1000003n)).toBe(true)
    expect(formatFactors(factorize(3120n).factors)).toBe('2^4 × 3 × 5 × 13')
    expect(formatFactors(factorize(1000000016000000063n).factors)).toBe('1000000007 × 1000000009')
    expect(formatFactors(factorize(1n).factors)).toBe('1')
    expect(totient(3233n)).toBe(3120n)
    expect(totient(36n)).toBe(12n)
    expect(crt([2n, 3n, 2n], [3n, 5n, 7n]).x).toBe(23n)
    expect(() => crt([1n, 2n], [4n, 6n])).toThrow(/share a factor/)
    const bytes = seeded(3).bytes
    const p = randomPrime(32, bytes)
    expect(p.toString(2)).toHaveLength(32)
    expect(isProbablePrime(p)).toBe(true)
  })
})

describe('classical ciphers', () => {
  it('encrypts and decrypts Caesar, affine and Vigenère with case and punctuation kept', () => {
    expect(caesar('Attack at dawn!', 3).output).toBe('Dwwdfn dw gdzq!')
    expect(caesar('Dwwdfn dw gdzq!', 3, 'decrypt').output).toBe('Attack at dawn!')
    expect(caesar('XYZ', -3).output).toBe('UVW')
    expect(affine('AFFINE CIPHER', 5, 8).output).toBe('IHHWVC SWFRCP')
    expect(affine('IHHWVC SWFRCP', 5, 8, 'decrypt').output).toBe('AFFINE CIPHER')
    expect(() => affine('ABC', 13, 1)).toThrow(/Valid values/)
    expect(vigenere('ATTACK AT DAWN', 'LEMON').output).toBe('LXFOPV EF RNHR')
    expect(vigenere('Attack, at dawn.', 'lemon').output).toBe('Lxfopv, ef rnhr.')
    expect(vigenere('LXFOPV EF RNHR', 'LEMON', 'decrypt').output).toBe('ATTACK AT DAWN')
    expect(() => vigenere('abc', '123')).toThrow(/letter/)
  })
  it('transposes by columns and rails and inverts both', () => {
    expect(columnOrder('ZEBRA')).toEqual([4, 2, 1, 3, 0])
    const encrypted = columnar('WE ARE DISCOVERED FLEE AT ONCE', 'ZEBRAS')
    expect(encrypted.output).toBe('EVLNXACDTXESEAXROFOXDEECXWIREE')
    expect(encrypted.padding).toBe(5)
    expect(columnar(encrypted.output, 'ZEBRAS', 'decrypt').output).toBe('WEAREDISCOVEREDFLEEATONCEXXXXX')
    // Unpadded (irregular) columnar ciphertext also decrypts: Wikipedia's ZEBRAS example.
    expect(columnar('EVLNACDTESEAROFODEECWIREE', 'ZEBRAS', 'decrypt').output).toBe('WEAREDISCOVEREDFLEEATONCE')
    expect(railFence('WE ARE DISCOVERED FLEE AT ONCE', 3).output).toBe('WECRLTEERDSOEEFEAOCAIVDEN')
    expect(railFence('WECRLTEERDSOEEFEAOCAIVDEN', 3, 'decrypt').output).toBe('WEAREDISCOVEREDFLEEATONCE')
    for (let rails = 2; rails < 8; rails++) expect(railFence(railFence('THEQUICKBROWNFOX', rails).output, rails, 'decrypt').output).toBe('THEQUICKBROWNFOX')
    const padded = columnar('MEET ME AT NOON', 'ZEBRA')
    expect(padded.padding).toBe(3)
    expect(padded.output).toBe('MOXETXEANTNXMEO')
    expect(columnar(padded.output, 'ZEBRA', 'decrypt').output).toBe('MEETMEATNOONXXX')
  })
})

describe('frequency analysis', () => {
  it('recovers a Caesar shift and a Vigenère key from English text', () => {
    expect(rankCaesarShifts(caesar(ENGLISH_TEXT, 11).output)[0].shift).toBe(11)
    const ciphertext = vigenere(ENGLISH_TEXT, 'PRIDE').output
    expect(guessKeyLength(ciphertext)).toBe(5)
    expect(crackVigenere(ciphertext, 5).key).toBe('PRIDE')
    expect(indexOfCoincidence(ENGLISH_TEXT)).toBeGreaterThan(0.06)
    expect(indexOfCoincidence(ciphertext)).toBeLessThan(0.05)
    expect(chiSquared(ENGLISH_TEXT)).toBeLessThan(chiSquared(ciphertext))
  })
  it('maps substitution guesses and keeps unknown letters visible', () => {
    expect(applyMapping('Qeb, Qeb!', { Q: 'T', E: 'H' })).toBe('Th·, Th·!')
    expect(normalizeMapping({ q: 'e', x: 'E', z: '1' })).toEqual({ X: 'E' })
    expect(Object.values(frequencyRankMapping('EEEAAB'))).toEqual(['E', 'T', 'A'])
  })
})

describe('weak random generators', () => {
  it('generates exact LCG, middle-square and xorshift sequences', () => {
    expect(lcgSequence(1103515245n, 12345n, 2n ** 31n, 42n, 3).map(String)).toEqual(['1250496027', '1116302264', '1000676753'])
    expect(lowBits(lcgSequence(1103515245n, 12345n, 2n ** 31n, 42n, 6))).toEqual([1, 0, 1, 0, 1, 0])
    expect(middleSquare(1234n, 3).map(String)).toEqual(['5227', '3215', '3362'])
    expect(findCycle(middleSquare(2100n, 10).map(String))).not.toBeNull()
    expect(xorshift32(1, 2)).toEqual([270369, 67634689])
  })
  it('recovers a clock seed within the window and measures entropy', () => {
    const outputs = lcgSequence(1103515245n, 12345n, 2n ** 31n, 1767225600n + 1234n, 2)
    expect(recoverTimeSeed({ a: 1103515245n, c: 12345n, m: 2n ** 31n, outputs, start: 1767225600, window: 3600 })).toEqual({ seed: 1767226834, tried: 1235 })
    expect(shannonEntropy(Uint8Array.from({ length: 256 }, (_, i) => i))).toBe(8)
    expect(shannonEntropy(new Uint8Array(100))).toBe(0)
    const a = seeded(7), b = seeded(7)
    expect([a.next(), a.next()]).toEqual([b.next(), b.next()])
  })
})

describe('post-quantum and classical sizes', () => {
  const der = spki => {
    // SubjectPublicKeyInfo: SEQUENCE { AlgorithmIdentifier, BIT STRING }; return the key bytes.
    const length = (bytes, offset) => (bytes[offset] < 0x80 ? [bytes[offset], 1] : [[...bytes.subarray(offset + 1, offset + 1 + (bytes[offset] & 0x7f))].reduce((n, b) => n * 256 + b, 0), 1 + (bytes[offset] & 0x7f)])
    const [, outer] = length(spki, 1)
    let offset = 1 + outer
    const [algorithmLength, algorithmHeader] = length(spki, offset + 1)
    offset += 1 + algorithmHeader + algorithmLength
    const [bits] = length(spki, offset + 1)
    return bits - 1
  }
  it('match OpenSSL for ML-KEM, ML-DSA and SLH-DSA', () => {
    for (const name of ['ML-KEM-512', 'ML-KEM-768', 'ML-KEM-1024']) {
      const { publicKey } = generateKeyPairSync(name.toLowerCase())
      expect(der(publicKey.export({ type: 'spki', format: 'der' }))).toBe(size(name, 'publicKey'))
      const { sharedKey, ciphertext } = encapsulate(publicKey)
      expect(ciphertext.length).toBe(size(name, 'ciphertext'))
      expect(sharedKey.length).toBe(size(name, 'sharedSecret'))
    }
    for (const name of ['ML-DSA-44', 'ML-DSA-65', 'ML-DSA-87', 'SLH-DSA-SHA2-128s', 'SLH-DSA-SHA2-128f']) {
      const { publicKey, privateKey } = generateKeyPairSync(name.toLowerCase())
      expect(der(publicKey.export({ type: 'spki', format: 'der' }))).toBe(size(name, 'publicKey'))
      expect(sign(null, Buffer.from('pq'), privateKey).length).toBe(size(name, 'signature'))
    }
    expect(() => size('ML-KEM-768', 'signature')).toThrow()
    expect(Object.keys(SIZES)).toContain('X25519')
  })
})

describe('content check functions', () => {
  it('return strings for the documented examples', async () => {
    expect(await runCheck('classical.caesar', ['HELLO', 3])).toBe('KHOOR')
    expect(await runCheck('math.modInverse', ['7', '26'])).toBe('15')
    expect(await runCheck('math.modInverse', ['13', '26'])).toBe('none')
    expect(await runCheck('math.factorize', ['3120'])).toBe('2^4 × 3 × 5 × 13')
    expect(await runCheck('math.isPrime', ['561'])).toBe('false')
    expect(await runCheck('math.crt', [['2', '3', '2'], ['3', '5', '7']])).toBe('23')
    expect(await runCheck('hash.sha256', ['abc'])).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(await runCheck('hash.hkdfSha256', ['0b'.repeat(22), '000102030405060708090a0b0c', 'f0f1f2f3f4f5f6f7f8f9', 42])).toBe('3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865')
    expect(await runCheck('aes.encryptBlock', ['2b7e151628aed2a6abf7158809cf4f3c', '3243f6a8885a308d313198a2e0370734'])).toBe('3925841d02dc09fbdc118597196a0b32')
    expect(await runCheck('random.lcg', [5, 3, 16, 7, 4])).toBe('6,1,8,11')
    expect(await runCheck('entropy.uniform', [26, 8])).toBe('37.60')
    expect(await runCheck('pqc.size', ['ML-KEM-768', 'ciphertext'])).toBe('1088')
    expect(await runCheck('encode.base64', ['MEET ME AT NOON'])).toBe('TUVFVCBNRSBBVCBOT09O')
    await expect(runCheck('math.unknown', [])).rejects.toThrow(/Unknown/)
    await expect(runCheck('hash.pbkdf2Sha256', ['p', 's', 600000, 32])).rejects.toThrow(/100,000/)
    expect(Object.keys(CHECKS)).toHaveLength(25)
  })
})
