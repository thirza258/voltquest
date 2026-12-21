import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { attemptBudget, avalanche, birthdayCandidate, birthdaySearch, digest, expectedAttempts, paddedBlocks, sha256Rounds, sha3Absorb, sha3Padding, truncatedValue } from './hashLab.js'
import { bytesToHex } from './bytes.js'

// Digests are checked against Node's OpenSSL; padding and the SHA-256 round states of "abc" against a
// Python 3.14 SHA-256 written from FIPS 180-4 (checked against hashlib), whose round 0 and round 63 values
// are also the ones printed in the FIPS 180-4 example (NIST CSRC "SHA256.pdf").
const openssl = (algorithm, bytes) => new Uint8Array(createHash(algorithm === 'SHA-256' ? 'sha256' : 'sha3-256').update(bytes).digest())
const ascii = text => new TextEncoder().encode(text)
const range = n => Uint8Array.from({ length: n }, (_, i) => i & 255)

describe('digests and padding', () => {
  it('agree with OpenSSL across block boundaries', () => {
    for (const length of [0, 3, 55, 56, 63, 64, 119, 134, 135, 136, 137, 300, 1000]) {
      for (const algorithm of ['SHA-256', 'SHA3-256']) {
        expect(bytesToHex(digest(range(length), algorithm)), `${algorithm} ${length}`).toBe(bytesToHex(openssl(algorithm, range(length))))
      }
      expect(bytesToHex(sha3Absorb(range(length)).digest), `absorb ${length}`).toBe(bytesToHex(openssl('SHA3-256', range(length))))
    }
    expect(bytesToHex(digest(ascii('abc'), 'SHA3-256'))).toBe('3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532')
    expect(() => digest(ascii('abc'), 'MD5')).toThrow()
  })

  it('pads like FIPS 180-4 and FIPS 202 (Python reference)', () => {
    const abc = paddedBlocks(ascii('abc'), 'SHA-256')
    expect(bytesToHex(abc.padded)).toBe('61626380000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000018')
    expect(abc.blocks[0].roles.filter(role => role === 'message')).toHaveLength(3)
    expect(abc.blocks[0].roles[3]).toBe('marker')
    expect(abc.blocks[0].roles.slice(56).every(role => role === 'length')).toBe(true)
    expect(abc.blocks[0].roles.filter(role => role === 'zero')).toHaveLength(52)
    expect([55, 56, 64, 119].map(n => paddedBlocks(range(n), 'SHA-256').blocks.length)).toEqual([1, 2, 2, 2])
    expect(bytesToHex(sha3Padding(134))).toBe('0680')
    expect(bytesToHex(sha3Padding(135))).toBe('86')
    expect(sha3Padding(3)).toHaveLength(133)
    expect(sha3Padding(136)).toHaveLength(136)
    const sha3 = paddedBlocks(ascii('abc'), 'SHA3-256')
    expect(sha3.blocks[0].bytes[3]).toBe(0x06)
    expect(sha3.blocks[0].bytes[135]).toBe(0x80)
    expect(sha3.blocks[0].roles[3]).toBe('suffix')
    expect(sha3.blocks[0].roles[135]).toBe('final')
    expect(paddedBlocks(range(135), 'SHA3-256').blocks[0].roles[135]).toBe('suffix-final')
    expect([136, 137].map(n => paddedBlocks(range(n), 'SHA3-256').blocks.length)).toEqual([2, 2])
  })

  it('traces the SHA-256 schedule and rounds of "abc"', () => {
    const { blocks } = sha256Rounds(ascii('abc'))
    expect(blocks[0].rounds[0]).toEqual(['5d6aebcd', '6a09e667', 'bb67ae85', '3c6ef372', 'fa2a4622', '510e527f', '9b05688c', '1f83d9ab'])
    expect(blocks[0].rounds[1]).toEqual(['5a6ad9ad', '5d6aebcd', '6a09e667', 'bb67ae85', '78ce7989', 'fa2a4622', '510e527f', '9b05688c'])
    expect(blocks[0].rounds[63]).toEqual(['506e3058', 'd39a2165', '04d24d6c', 'b85e2ce9', '5ef50f24', 'fb121210', '948d25b6', '961f4894'])
    expect([blocks[0].schedule[16], blocks[0].schedule[17], blocks[0].schedule[63]]).toEqual(['61626380', '000f0000', '12b1edeb'])
    expect(blocks[0].after.join('')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})

describe('avalanche and collisions', () => {
  it('counts the digest bits that change when one input bit flips', () => {
    for (const algorithm of ['SHA-256', 'SHA3-256']) {
      for (const bit of [0, 7, 13, 23]) {
        const result = avalanche(ascii('abc'), bit, algorithm)
        const flipped = Buffer.from('abc')
        flipped[bit >> 3] ^= 0x80 >> (bit & 7)
        const a = openssl(algorithm, ascii('abc')), b = openssl(algorithm, flipped)
        let distance = 0
        for (let i = 0; i < 32; i++) for (let x = a[i] ^ b[i]; x; x >>= 1) distance += x & 1
        expect(result.distance, `${algorithm} bit ${bit}`).toBe(distance)
        expect(bytesToHex(result.flippedDigest)).toBe(bytesToHex(b))
        expect(result.changed.filter(Boolean)).toHaveLength(distance)
      }
    }
    expect(() => avalanche(ascii('abc'), 24, 'SHA-256')).toThrow()
  })

  it('finds a truncated collision that OpenSSL confirms, within the attempt budget', async () => {
    expect(truncatedValue(Uint8Array.from([0xab, 0xcd, 0xef]), 16)).toBe(0xabcd)
    expect(truncatedValue(Uint8Array.from([0xab, 0xcd, 0xef]), 12)).toBe(0xabc)
    expect(expectedAttempts(16)).toBeCloseTo(320.8, 1)
    expect(attemptBudget(24)).toBe(65536)
    for (const [algorithm, bits] of [['SHA-256', 16], ['SHA-256', 24], ['SHA3-256', 20]]) {
      let pauses = 0
      const found = await birthdaySearch({ message: 'abc', bits, algorithm, pause: async () => { pauses += 1 }, chunk: 256 })
      expect(found.found).toBe(true)
      expect(found.attempts).toBeLessThanOrEqual(attemptBudget(bits))
      const first = openssl(algorithm, ascii(birthdayCandidate('abc', found.first.index)))
      const second = openssl(algorithm, ascii(birthdayCandidate('abc', found.second.index)))
      expect(found.first.digest).toBe(bytesToHex(first))
      expect(found.second.digest).toBe(bytesToHex(second))
      expect(truncatedValue(first, bits)).toBe(truncatedValue(second, bits))
      expect(found.first.digest).not.toBe(found.second.digest)
      expect(pauses).toBe(Math.floor(found.attempts / 256) - (found.attempts % 256 === 0 ? 1 : 0))
      // No earlier pair collides: an independent search with OpenSSL stops at the same candidate.
      const seen = new Set()
      let index = 0
      for (;; index++) {
        const value = truncatedValue(openssl(algorithm, ascii(birthdayCandidate('abc', index))), bits)
        if (seen.has(value)) break
        seen.add(value)
      }
      expect(found.second.index).toBe(index)
    }
    await expect(birthdaySearch({ message: 'abc', bits: 25, algorithm: 'SHA-256' })).rejects.toThrow(/8-24/)
    expect(await birthdaySearch({ message: 'abc', bits: 24, algorithm: 'SHA-256', maxAttempts: 10 })).toEqual({ found: false, attempts: 10, bits: 24 })
  })
})
