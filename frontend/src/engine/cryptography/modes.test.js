import { createCipheriv, createDecipheriv, randomBytes as nodeRandomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { bytesToHex, hexToBytes, utf8 } from './bytes.js'
import {
  IMAGE_NAMES, TEACHING_COUNTER_HEX, TEACHING_IV_HEX, TEACHING_KEY_HEX, aesStepList, blockCounts, blocksToPixels,
  cbcBitFlip, cbcDecrypt, cbcEncrypt, cribDrag, ctrReuse, ctrXor, distinctBlocks, ecbDecrypt, ecbEncrypt, imageModes,
  imagePixels, incrementCounter, keyExpansionRows, pixelsToBlocks, pkcs7Pad, pkcs7Unpad, roundDifferences,
} from './modes.js'
import { encryptBlock } from './aes.js'

const hex = bytesToHex
const h = hexToBytes

/** Node's OpenSSL as the independent reference. */
function node(mode, key, iv, data, { decrypt = false, padding = false } = {}) {
  const name = `aes-${key.length * 8}-${mode}`
  const cipher = decrypt ? createDecipheriv(name, key, iv) : createCipheriv(name, key, iv)
  cipher.setAutoPadding(padding)
  return new Uint8Array(Buffer.concat([cipher.update(data), cipher.final()]))
}

// SP 800-38A Appendix F: the key, the four plaintext blocks and the AES-128 results.
const KEY = h('2b7e151628aed2a6abf7158809cf4f3c')
const PLAINTEXT = h('6bc1bee22e409f96e93d7e117393172a' + 'ae2d8a571e03ac9c9eb76fac45af8e51' + '30c81c46a35ce411e5fbc1191a0a52ef' + 'f69f2445df4f9b17ad2b417be66c3710')

describe('SP 800-38A vectors (AES-128)', () => {
  it('F.1.1 / F.1.2 ECB-AES128', () => {
    const expected = '3ad77bb40d7a3660a89ecaf32466ef97' + 'f5d3d58503b9699de785895a96fdbaaf' + '43b1cd7f598ece23881b00e3ed030688' + '7b0c785e27e8ad3f8223207104725dd4'
    expect(hex(ecbEncrypt(KEY, PLAINTEXT))).toBe(expected)
    expect(hex(ecbDecrypt(KEY, h(expected)))).toBe(hex(PLAINTEXT))
  })
  it('F.2.1 / F.2.2 CBC-AES128', () => {
    const iv = h('000102030405060708090a0b0c0d0e0f')
    const expected = '7649abac8119b246cee98e9b12e9197d' + '5086cb9b507219ee95db113a917678b2' + '73bed6b8e3c1743b7116e69e22229516' + '3ff1caa1681fac09120eca307586e1a7'
    expect(hex(cbcEncrypt(KEY, iv, PLAINTEXT))).toBe(expected)
    expect(hex(cbcDecrypt(KEY, iv, h(expected)))).toBe(hex(PLAINTEXT))
  })
  it('F.5.1 / F.5.2 CTR-AES128', () => {
    const counter = h('f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff')
    const expected = '874d6191b620e3261bef6864990db6ce' + '9806f66b7970fdff8617187bb9fffdff' + '5ae4df3edbd5d35e5b4f09020db03eab' + '1e031dda2fbe03d1792170a0f3009cee'
    expect(hex(ctrXor(KEY, counter, PLAINTEXT))).toBe(expected)
    expect(hex(ctrXor(KEY, counter, h(expected)))).toBe(hex(PLAINTEXT))
    // The second counter block of F.5.1.
    expect(hex(incrementCounter(counter))).toBe('f0f1f2f3f4f5f6f7f8f9fafbfcfdff00')
  })
  it('uses the SP 800-38A values as the displayed teaching constants', () => {
    expect(TEACHING_KEY_HEX).toBe(hex(KEY))
    expect(TEACHING_IV_HEX).toBe('000102030405060708090a0b0c0d0e0f')
    expect(TEACHING_COUNTER_HEX).toBe('f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff')
  })
})

describe('modes agree with OpenSSL', () => {
  it('ECB and CBC with PKCS#7 padding for AES-128/192/256 and lengths 0-70', () => {
    for (const bits of [128, 192, 256]) {
      for (let length = 0; length <= 70; length += 7) {
        const key = nodeRandomBytes(bits / 8), iv = nodeRandomBytes(16), data = nodeRandomBytes(length)
        const ecb = ecbEncrypt(key, pkcs7Pad(data))
        expect(hex(ecb)).toBe(hex(node('ecb', key, null, data, { padding: true })))
        const cbc = cbcEncrypt(key, iv, pkcs7Pad(data))
        expect(hex(cbc)).toBe(hex(node('cbc', key, iv, data, { padding: true })))
        expect(pkcs7Unpad(cbcDecrypt(key, iv, cbc))).toEqual({ ok: true, data: new Uint8Array(data), padLength: 16 - (length % 16) })
        expect(hex(ecbDecrypt(key, ecb))).toBe(hex(node('ecb', key, null, ecb, { decrypt: true })))
      }
    }
  })
  it('CTR on any length, including a counter that wraps around 2¹²⁸', () => {
    for (const bits of [128, 192, 256]) {
      for (const length of [0, 1, 15, 16, 17, 33, 100]) {
        const key = nodeRandomBytes(bits / 8), counter = nodeRandomBytes(16), data = nodeRandomBytes(length)
        expect(hex(ctrXor(key, counter, data))).toBe(hex(node('ctr', key, counter, data)))
      }
    }
    const wrap = h('ff'.repeat(16)), data = nodeRandomBytes(48)
    expect(hex(incrementCounter(wrap))).toBe('00'.repeat(16))
    expect(hex(ctrXor(KEY, wrap, data))).toBe(hex(node('ctr', KEY, wrap, data)))
  })
  it('refuses partial blocks in ECB/CBC and wrong IV sizes', () => {
    expect(() => ecbEncrypt(KEY, new Uint8Array(15))).toThrow(/PKCS#7/)
    expect(() => cbcEncrypt(KEY, new Uint8Array(8), new Uint8Array(16))).toThrow(/IV/)
  })
})

describe('PKCS#7', () => {
  it('pads 1-16 bytes and rejects malformed padding', () => {
    expect(hex(pkcs7Pad(utf8('YELLOW SUBMARINE'), 20))).toBe(hex(utf8('YELLOW SUBMARINE')) + '04040404')
    expect(pkcs7Pad(new Uint8Array(16)).length).toBe(32)
    expect(pkcs7Unpad(h('41'.repeat(15) + '00')).ok).toBe(false)
    expect(pkcs7Unpad(h('41'.repeat(15) + '11')).ok).toBe(false)
    expect(pkcs7Unpad(h('41'.repeat(13) + '030203')).ok).toBe(false)
    expect(pkcs7Unpad(h('41'.repeat(13) + '030303')).data.length).toBe(13)
    expect(pkcs7Unpad(new Uint8Array(15)).ok).toBe(false)
  })
})

describe('image fixtures', () => {
  it('are 32×32, stored tile by tile, and ECB repeats exactly the repeated plaintext tiles', () => {
    for (const name of IMAGE_NAMES) {
      const pixels = imagePixels(name)
      expect(pixels.length).toBe(1024)
      const tiles = pixelsToBlocks(pixels)
      expect(hex(blocksToPixels(tiles))).toBe(hex(pixels))
      const result = imageModes(name)
      expect(hex(result.ecb.bytes)).toBe(hex(node('ecb', KEY, null, tiles)))
      expect(hex(result.cbc.bytes)).toBe(hex(node('cbc', KEY, h(TEACHING_IV_HEX), tiles)))
      expect(hex(result.ctr.bytes)).toBe(hex(node('ctr', KEY, h(TEACHING_COUNTER_HEX), tiles)))
      expect(result.plaintext.distinctBlocks).toBeLessThan(32)
      expect(result.ecb.distinctBlocks).toBe(result.plaintext.distinctBlocks)
      expect(result.cbc.distinctBlocks).toBe(64)
      expect(result.ctr.distinctBlocks).toBe(64)
      expect(blockCounts(result.ecb.bytes).map(item => item.count)).toEqual(blockCounts(tiles).map(item => item.count))
    }
    // The checkerboard has 8×8 squares: exactly two different 4×4 tiles.
    expect(distinctBlocks(pixelsToBlocks(imagePixels('checker')))).toBe(2)
    expect(() => imagePixels('penguin')).toThrow(/Unknown image/)
  })
})

describe('CBC bit flipping', () => {
  it('garbles the flipped block and flips the same bit one block later (checked with OpenSSL)', () => {
    const message = utf8('ATTACK AT DAWN. RETREAT AT DUSK.')
    const iv = h(TEACHING_IV_HEX)
    const result = cbcBitFlip(KEY, iv, message, 3)
    expect(hex(result.ciphertext)).toBe(hex(node('cbc', KEY, iv, message, { padding: true })))
    expect(hex(result.decrypted)).toBe(hex(node('cbc', KEY, iv, result.tampered, { decrypt: true })))
    expect(result.changed.filter(i => i >= 16)).toEqual([19])
    expect(String.fromCharCode(result.decrypted[19])).toBe('S') // 'R' (0x52) ⊕ 0x01
    expect(result.changed.filter(i => i < 16).length).toBeGreaterThan(12)
    expect(result.padding.ok).toBe(true)
    // Flipping in the second block corrupts the padding block: the receiver sees a padding error.
    const late = cbcBitFlip(KEY, iv, message, 31)
    expect(late.changed).toContain(47)
    expect(late.padding.ok).toBe(false)
    expect(() => cbcBitFlip(KEY, iv, message, 48)).toThrow(/0 to 47/)
  })
})

describe('CTR keystream reuse', () => {
  it('gives c₁ ⊕ c₂ = p₁ ⊕ p₂ and crib dragging recovers the other message', () => {
    const p1 = utf8('ATTACK AT DAWN. RETREAT AT DUSK.'), p2 = utf8('MEET AT THE OLD MILL BY NOON!!!!')
    const counter = h(TEACHING_COUNTER_HEX)
    const result = ctrReuse(KEY, counter, p1, p2)
    expect(hex(result.c1)).toBe(hex(node('ctr', KEY, counter, p1)))
    expect(hex(result.c2)).toBe(hex(node('ctr', KEY, counter, p2)))
    const xor = Uint8Array.from(p1, (byte, i) => byte ^ p2[i])
    expect(hex(result.xorCiphertexts)).toBe(hex(xor))
    expect(result.equal).toBe(true)
    const rows = cribDrag(result.xorCiphertexts, utf8('ATTACK'))
    expect(rows).toHaveLength(32 - 6 + 1)
    expect(new TextDecoder().decode(rows[0].candidate)).toBe('MEET A')
    expect(rows[0].plausible).toBe(true)
    // Dragging a word of message 2 reveals message 1 at that offset.
    expect(new TextDecoder().decode(cribDrag(result.xorCiphertexts, utf8('OLD MILL'))[12].candidate)).toBe('WN. RETR')
    expect(() => cribDrag(result.xorCiphertexts, new Uint8Array(40))).toThrow(/longer/)
  })
})

describe('AES visualizer helpers (FIPS 197)', () => {
  it('reproduces the Appendix A key-expansion rows for 128-, 192- and 256-bit keys', () => {
    const a1 = keyExpansionRows(KEY).rows
    expect(a1).toHaveLength(44)
    expect(a1[4]).toEqual({ i: 4, temp: '09cf4f3c', rotWord: 'cf4f3c09', subWord: '8a84eb01', rcon: '01000000', afterRcon: '8b84eb01', previous: '2b7e1516', word: 'a0fafe17' })
    expect(a1[8]).toMatchObject({ temp: '2a6c7605', rotWord: '6c76052a', subWord: '50386be5', rcon: '02000000', afterRcon: '52386be5', word: 'f2c295f2' })
    expect(a1[43]).toEqual({ i: 43, temp: 'e13f0cc8', previous: '575c006e', word: 'b6630ca6' })
    const a2 = keyExpansionRows(h('8e73b0f7da0e6452c810f32b809079e562f8ead2522c6b7b')).rows
    expect(a2).toHaveLength(52)
    expect(a2[6]).toMatchObject({ temp: '522c6b7b', rotWord: '2c6b7b52', subWord: '717f2100', afterRcon: '707f2100', word: 'fe0c91f7' })
    expect(a2[51].word).toBe('01002202')
    const a3 = keyExpansionRows(h('603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4')).rows
    expect(a3).toHaveLength(60)
    expect(a3[8]).toMatchObject({ rotWord: '14dff409', subWord: 'fa9ebf01', afterRcon: 'fb9ebf01', word: '9ba35411' })
    // AES-256 applies SubWord without RotWord or Rcon when i mod 8 = 4.
    expect(a3[12]).toEqual({ i: 12, temp: '2067fcde', subWord: 'b785b01d', previous: '1f352c07', word: 'a8b09c1a' })
    expect(a3[59].word).toBe('706c631e')
  })
  it('lists every transformation of Appendix B in order', () => {
    const { output, steps } = encryptBlock(KEY, h('3243f6a8885a308d313198a2e0370734'), { trace: true })
    const list = aesStepList(steps)
    expect(list).toHaveLength(1 + 9 * 4 + 3)
    expect(list.map(step => step.operation).slice(0, 6)).toEqual(['AddRoundKey', 'SubBytes', 'ShiftRows', 'MixColumns', 'AddRoundKey', 'SubBytes'])
    expect(hex(list[0].after)).toBe('193de3bea0f4e22b9ac68d2ae9f84808')
    expect(hex(list[1].after)).toBe('d42711aee0bf98f1b8b45de51e415230')
    expect(hex(list[3].after)).toBe('046681e5e0cb199a48f8d37a2806264c')
    expect(list.at(-2).operation).toBe('ShiftRows')
    expect(hex(list.at(-1).after)).toBe('3925841d02dc09fbdc118597196a0b32')
    expect(hex(output)).toBe('3925841d02dc09fbdc118597196a0b32')
    for (const bits of [192, 256]) expect(aesStepList(encryptBlock(nodeRandomBytes(bits / 8), new Uint8Array(16), { trace: true }).steps)).toHaveLength(1 + (bits === 192 ? 11 : 13) * 4 + 3)
  })
  it('shows full diffusion after two rounds (MixColumns spreads one byte to a column, then to the state)', () => {
    for (const bits of [128, 256]) {
      for (const bit of [0, 7, 64, 127]) {
        const key = nodeRandomBytes(bits / 8), block = nodeRandomBytes(16)
        const result = roundDifferences(key, block, bit)
        expect(result.rounds[0]).toEqual({ round: 0, bits: 1, bytes: 1 })
        expect(result.rounds[1].bytes).toBe(4)
        expect(result.rounds[2].bytes).toBe(16)
        expect(hex(result.original.output)).toBe(hex(node('ecb', key, null, block)))
        expect(hex(result.modified.output)).toBe(hex(node('ecb', key, null, result.flipped)))
      }
    }
  })
})
