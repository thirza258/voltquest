import { createCipheriv, createHash, createHmac, hkdfSync, pbkdf2Sync, randomBytes as nodeRandomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { bytesToHex, constantTimeEqual, flipBit, fromBase64, hammingDistance, hexToBytes, toBase64, utf8 } from './bytes.js'
import { Sha256, lengthExtend, padding64, sha256, sha256Trace } from './sha256.js'
import { ROTATIONS, ROUND_CONSTANTS, sha3_224, sha3_256, sha3_384, sha3_512, shake128, shake256 } from './sha3.js'
import { hkdf, hmacSha256, hmacTrace, pbkdf2Sha256 } from './mac.js'
import { SBOX, INV_SBOX, decryptBlock, encryptBlock, expandKey, gfMul, stateRows } from './aes.js'

const hex = bytesToHex
const h = hexToBytes
const nodeHash = (name, data) => createHash(name).update(data).digest('hex')

describe('bytes', () => {
  it('round-trips hex and Base64 and compares Node', () => {
    for (const length of [0, 1, 2, 3, 4, 5, 31, 64, 100]) {
      const data = nodeRandomBytes(length)
      expect(hex(data)).toBe(data.toString('hex'))
      expect(toBase64(data)).toBe(data.toString('base64'))
      expect(hex(fromBase64(toBase64(data)))).toBe(data.toString('hex'))
      expect(hex(h(data.toString('hex')))).toBe(data.toString('hex'))
    }
    expect(toBase64(utf8('MEET ME AT NOON'))).toBe('TUVFVCBNRSBBVCBOT09O')
    expect(() => h('abc')).toThrow()
    expect(() => fromBase64('a=b=')).toThrow()
  })
  it('counts bit differences and compares in constant time', () => {
    expect(hammingDistance(h('00ff'), h('0f0f'))).toBe(8)
    expect(hex(flipBit(h('0000'), 0))).toBe('8000')
    expect(hex(flipBit(h('0000'), 15))).toBe('0001')
    expect(constantTimeEqual(h('abcd'), h('abcd'))).toBe(true)
    expect(constantTimeEqual(h('abcd'), h('abce'))).toBe(false)
    expect(constantTimeEqual(h('ab'), h('abcd'))).toBe(false)
  })
})

describe('SHA-256 (FIPS 180-4)', () => {
  it('matches the FIPS 180-4 examples', () => {
    expect(hex(sha256(utf8('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(hex(sha256(utf8('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')))).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1')
    expect(hex(sha256(new Uint8Array(0)))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  })
  it('agrees with OpenSSL on every length around the block boundaries and when streamed', () => {
    for (let length = 0; length <= 200; length++) {
      const data = nodeRandomBytes(length)
      expect(hex(sha256(data))).toBe(nodeHash('sha256', data))
    }
    const data = nodeRandomBytes(1000)
    const stream = new Sha256()
    for (let i = 0; i < data.length; i += 37) stream.update(data.subarray(i, i + 37))
    expect(hex(stream.digest())).toBe(nodeHash('sha256', data))
  })
  it('traces padding, the schedule and 64 rounds per block', () => {
    const trace = sha256Trace(utf8('abc'))
    expect(trace.padded.length).toBe(64)
    expect(trace.blocks).toHaveLength(1)
    expect(trace.blocks[0].schedule[0]).toBe(0x61626380)
    expect(trace.blocks[0].schedule[15]).toBe(0x18)
    expect(trace.blocks[0].rounds).toHaveLength(64)
    // FIPS 180-4 example: a..h after round t = 0 for "abc".
    expect(trace.blocks[0].rounds[0].map(word => word.toString(16).padStart(8, '0')).join(' ')).toBe('5d6aebcd 6a09e667 bb67ae85 3c6ef372 fa2a4622 510e527f 9b05688c 1f83d9ab')
    expect(hex(trace.digest)).toBe(nodeHash('sha256', 'abc'))
    expect(padding64(55).length).toBe(9)
    expect(padding64(56).length).toBe(72)
  })
  it('forges SHA-256(secret ‖ message ‖ glue ‖ extension) without the secret', () => {
    const secret = utf8('teaching-key'), message = utf8('amount=100&to=alice'), extension = utf8('&to=mallory')
    const original = sha256(new Uint8Array([...secret, ...message]))
    const { glue, digest } = lengthExtend(original, secret.length + message.length, extension)
    const forgedMessage = Buffer.concat([secret, message, glue, extension])
    expect(hex(digest)).toBe(nodeHash('sha256', forgedMessage))
    // HMAC is not extendable: the same trick does not produce the HMAC of the longer message.
    const tag = hmacSha256(secret, message)
    expect(hex(lengthExtend(tag, 64 + message.length, extension).digest)).not.toBe(createHmac('sha256', secret).update(Buffer.concat([message, glue, extension])).digest('hex'))
  })
})

describe('SHA-3 (FIPS 202)', () => {
  it('derives the round constants and rotation offsets from the specification', () => {
    const rc = round => (BigInt(ROUND_CONSTANTS[round][1]) << 32n | BigInt(ROUND_CONSTANTS[round][0])).toString(16)
    expect(rc(0)).toBe('1')
    expect(rc(1)).toBe('8082')
    expect(rc(2)).toBe('800000000000808a')
    expect(rc(23)).toBe('8000000080008008')
    expect(ROTATIONS.slice(0, 5)).toEqual([0, 1, 62, 28, 27])
    expect(ROTATIONS[24]).toBe(14)
  })
  it('matches the FIPS 202 examples and OpenSSL for SHA3 and SHAKE', () => {
    expect(hex(sha3_256(new Uint8Array(0)))).toBe('a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a')
    expect(hex(sha3_256(utf8('abc')))).toBe('3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532')
    for (const length of [0, 1, 71, 72, 103, 104, 135, 136, 137, 143, 144, 167, 168, 169, 300, 1000]) {
      const data = nodeRandomBytes(length)
      expect(hex(sha3_224(data))).toBe(nodeHash('sha3-224', data))
      expect(hex(sha3_256(data))).toBe(nodeHash('sha3-256', data))
      expect(hex(sha3_384(data))).toBe(nodeHash('sha3-384', data))
      expect(hex(sha3_512(data))).toBe(nodeHash('sha3-512', data))
      expect(hex(shake128(data, 200))).toBe(createHash('shake128', { outputLength: 200 }).update(data).digest('hex'))
      expect(hex(shake256(data, 64))).toBe(createHash('shake256', { outputLength: 64 }).update(data).digest('hex'))
    }
  })
})

describe('HMAC, HKDF and PBKDF2', () => {
  it('passes RFC 4231 HMAC-SHA-256 test cases 1, 2, 3, 6 and 7', () => {
    const cases = [
      ['0b'.repeat(20), hex(utf8('Hi There')), 'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7'],
      [hex(utf8('Jefe')), hex(utf8('what do ya want for nothing?')), '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843'],
      ['aa'.repeat(20), 'dd'.repeat(50), '773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe'],
      ['aa'.repeat(131), hex(utf8('Test Using Larger Than Block-Size Key - Hash Key First')), '60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54'],
      ['aa'.repeat(131), hex(utf8('This is a test using a larger than block-size key and a larger than block-size data. The key needs to be hashed before being used by the HMAC algorithm.')), '9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2'],
    ]
    for (const [key, data, tag] of cases) {
      expect(hex(hmacSha256(h(key), h(data)))).toBe(tag)
      expect(hex(hmacTrace(h(key), h(data)).tag)).toBe(tag)
    }
    for (let length = 0; length < 140; length += 13) {
      const key = nodeRandomBytes(length), data = nodeRandomBytes(length * 2)
      expect(hex(hmacSha256(key, data))).toBe(createHmac('sha256', key).update(data).digest('hex'))
    }
  })
  it('passes RFC 5869 test cases 1 and 3 and agrees with OpenSSL', () => {
    const one = hkdf(h('0b'.repeat(22)), h('000102030405060708090a0b0c'), h('f0f1f2f3f4f5f6f7f8f9'), 42)
    expect(hex(one.prk)).toBe('077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5')
    expect(hex(one.okm)).toBe('3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865')
    const three = hkdf(h('0b'.repeat(22)), new Uint8Array(0), new Uint8Array(0), 42)
    expect(hex(three.okm)).toBe('8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d9d201395faa4b61a96c8')
    const ikm = nodeRandomBytes(40), salt = nodeRandomBytes(17), info = nodeRandomBytes(9)
    expect(hex(hkdf(ikm, salt, info, 100).okm)).toBe(Buffer.from(hkdfSync('sha256', ikm, salt, info, 100)).toString('hex'))
  })
  it('matches OpenSSL PBKDF2-HMAC-SHA-256 and refuses unbounded work', () => {
    expect(hex(pbkdf2Sha256(utf8('password'), utf8('salt'), 1, 32))).toBe('120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b')
    expect(hex(pbkdf2Sha256(utf8('password'), utf8('salt'), 4096, 32))).toBe('c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a')
    expect(hex(pbkdf2Sha256(utf8('correct horse'), utf8('NaCl'), 1000, 50))).toBe(pbkdf2Sync('correct horse', 'NaCl', 1000, 50, 'sha256').toString('hex'))
    expect(() => pbkdf2Sha256(utf8('p'), utf8('s'), 10_000_000, 32)).toThrow(/Iterations/)
  })
})

describe('AES (FIPS 197)', () => {
  it('derives the S-box from GF(2⁸) inversion and the affine map', () => {
    expect(SBOX[0x00]).toBe(0x63)
    expect(SBOX[0x53]).toBe(0xed)
    expect(SBOX[0xff]).toBe(0x16)
    expect(INV_SBOX[0xed]).toBe(0x53)
    expect(gfMul(0x57, 0x83)).toBe(0xc1)
    expect(gfMul(0x57, 0x13)).toBe(0xfe)
  })
  it('expands the Appendix A.1 key', () => {
    const { words } = expandKey(h('2b7e151628aed2a6abf7158809cf4f3c'))
    const word = i => hex(words[i])
    expect(word(4)).toBe('a0fafe17')
    expect(word(5)).toBe('88542cb1')
    expect(word(43)).toBe('b6630ca6')
  })
  it('reproduces the Appendix B round states', () => {
    const { output, steps } = encryptBlock(h('2b7e151628aed2a6abf7158809cf4f3c'), h('3243f6a8885a308d313198a2e0370734'), { trace: true })
    expect(hex(steps[1].start)).toBe('193de3bea0f4e22b9ac68d2ae9f84808')
    expect(hex(steps[1].afterSubBytes)).toBe('d42711aee0bf98f1b8b45de51e415230')
    expect(hex(steps[1].afterShiftRows)).toBe('d4bf5d30e0b452aeb84111f11e2798e5')
    expect(hex(steps[1].afterMixColumns)).toBe('046681e5e0cb199a48f8d37a2806264c')
    expect(hex(steps[1].roundKey)).toBe('a0fafe1788542cb123a339392a6c7605')
    expect(steps[10].afterMixColumns).toBeUndefined()
    expect(hex(output)).toBe('3925841d02dc09fbdc118597196a0b32')
    expect(stateRows(steps[1].start)[0].map(byte => byte.toString(16))).toEqual(['19', 'a0', '9a', 'e9'])
  })
  it('passes Appendix C for 128, 192 and 256-bit keys, decrypts, and agrees with OpenSSL', () => {
    const plaintext = h('00112233445566778899aabbccddeeff')
    const vectors = [
      ['000102030405060708090a0b0c0d0e0f', '69c4e0d86a7b0430d8cdb78070b4c55a'],
      ['000102030405060708090a0b0c0d0e0f1011121314151617', 'dda97ca4864cdfe06eaf70a0ec0d7191'],
      ['000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f', '8ea2b7ca516745bfeafc49904b496089'],
    ]
    for (const [key, ciphertext] of vectors) {
      expect(hex(encryptBlock(h(key), plaintext))).toBe(ciphertext)
      expect(hex(decryptBlock(h(key), h(ciphertext)))).toBe(hex(plaintext))
    }
    for (const bits of [128, 192, 256]) {
      for (let i = 0; i < 20; i++) {
        const key = nodeRandomBytes(bits / 8), block = nodeRandomBytes(16)
        const cipher = createCipheriv(`aes-${bits}-ecb`, key, null).setAutoPadding(false)
        const expected = Buffer.concat([cipher.update(block), cipher.final()]).toString('hex')
        expect(hex(encryptBlock(key, block))).toBe(expected)
        expect(hex(decryptBlock(key, h(expected)))).toBe(block.toString('hex'))
      }
    }
    expect(() => encryptBlock(h('00'.repeat(15)), plaintext)).toThrow(/16, 24 or 32/)
  })
})
