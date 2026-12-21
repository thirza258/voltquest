import { createHash, createPublicKey, decapsulate, encapsulate, generateKeyPairSync, hkdfSync, sign, verify, webcrypto } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { ml_kem512, ml_kem768, ml_kem1024 } from '@noble/post-quantum/ml-kem.js'
import { ml_dsa44, ml_dsa65, ml_dsa87 } from '@noble/post-quantum/ml-dsa.js'
import { slh_dsa_sha2_128f } from '@noble/post-quantum/slh-dsa.js'
import { bytesToHex, utf8 } from './bytes.js'
import { BASELINE, HYBRID_LABEL, NIST_IR_8547, THREATS, compareSizes, groverCost, hybridCombine, hybridIkm, hybridInfo, median, mosca, sizeRows } from './pq.js'
import { SIZES } from './sizes.js'

const KEMS = { 'ML-KEM-512': ml_kem512, 'ML-KEM-768': ml_kem768, 'ML-KEM-1024': ml_kem1024 }
const SIGNERS = { 'ML-DSA-44': ml_dsa44, 'ML-DSA-65': ml_dsa65, 'ML-DSA-87': ml_dsa87, 'SLH-DSA-SHA2-128f': slh_dsa_sha2_128f }

/** Splits an OpenSSL SubjectPublicKeyInfo into its header and the raw key (the BIT STRING's last bytes). */
const spkiParts = (keyObject, rawLength) => {
  const der = keyObject.export({ type: 'spki', format: 'der' })
  return { header: der.subarray(0, der.length - rawLength), raw: new Uint8Array(der.subarray(der.length - rawLength)) }
}
const importRaw = (header, raw) => createPublicKey({ key: Buffer.concat([header, Buffer.from(raw)]), format: 'der', type: 'spki' })

describe("Mosca's inequality", () => {
  it('flags x + y > z only (course 25 examples)', () => {
    expect(mosca({ shelfLife: 10, migrationYears: 5, threatYears: 12 })).toMatchObject({ total: 15, atRisk: true, margin: 3, exposedAfterYear: 2, exposureYears: 3, exposedToday: false })
    expect(mosca({ shelfLife: 5, migrationYears: 5, threatYears: 12 })).toMatchObject({ atRisk: false, margin: -2, exposureYears: 0 })
    expect(mosca({ shelfLife: 7, migrationYears: 5, threatYears: 12 }).atRisk).toBe(false)
    expect(mosca({ shelfLife: 20, migrationYears: 6, threatYears: 15 })).toMatchObject({ total: 26, atRisk: true, exposedToday: true })
    expect(() => mosca({ shelfLife: -1, migrationYears: 5, threatYears: 12 })).toThrow()
  })
})

describe('quantum threats', () => {
  it("lists Shor's breaks and Grover's ideal-model halving", () => {
    for (const row of THREATS.filter(item => item.attack === 'Shor')) {
      expect(row.quantumBits).toBe(0)
      expect(row.status).toMatch(/deprecated after 2030, disallowed after 2035/)
    }
    expect(THREATS.filter(item => item.attack === 'Shor').map(item => item.algorithm).join(' ')).toMatch(/RSA.*Diffie–Hellman.*ECDH.*ECDSA.*EdDSA/)
    expect(THREATS.find(item => item.algorithm === 'AES-128').quantumBits).toBe(64)
    expect(THREATS.find(item => item.algorithm === 'AES-256').quantumBits).toBe(128)
    expect(NIST_IR_8547).toMatchObject({ deprecatedAfter: 2030, disallowedAfter: 2035 })
  })

  it('prices Grover with and without a depth limit (course 25 example)', () => {
    expect(groverCost(128)).toMatchObject({ iterationsLog2: 64, classicalAverageLog2: 127, depthLimited: null })
    expect(groverCost(128).iterations).toBeCloseTo(1.4488e19, -16)
    expect(groverCost(128, 40).depthLimited).toEqual({ depthBits: 40, instancesLog2: 48, totalLog2: 88 })
    expect(groverCost(256).iterationsLog2).toBe(128)
  })
})

describe('size comparisons', () => {
  it('derive wire sizes from sizes.js (course 25: 2272 vs 64 and 5261 vs 96 bytes)', () => {
    const kem = sizeRows('kem')
    expect(kem.find(row => row.algorithm === 'ML-KEM-768')).toMatchObject({ publicKey: 1184, object: 1088, wire: 2272 })
    expect(kem.find(row => row.algorithm === BASELINE.kem)).toMatchObject({ wire: 64, ratio: 1, quantumVulnerable: true })
    const signatures = sizeRows('signature')
    expect(signatures.find(row => row.algorithm === 'ML-DSA-65')).toMatchObject({ wire: 5261 })
    expect(signatures.find(row => row.algorithm === 'Ed25519')).toMatchObject({ wire: 96 })
    expect(signatures.find(row => row.algorithm === 'SLH-DSA-SHA2-128f')).toMatchObject({ publicKey: 32, object: 17088 })
    expect(() => sizeRows('hash')).toThrow()
  })

  it("match noble's lengths and the byte arrays it produces", () => {
    for (const [name, kem] of Object.entries(KEMS)) {
      expect(kem.lengths).toMatchObject({ publicKey: SIZES[name].publicKey, secretKey: SIZES[name].secretKey, cipherText: SIZES[name].ciphertext })
      const { publicKey, secretKey } = kem.keygen()
      const { cipherText, sharedSecret } = kem.encapsulate(publicKey)
      const rows = compareSizes(name, { publicKey: publicKey.length, secretKey: secretKey.length, ciphertext: cipherText.length, sharedSecret: sharedSecret.length })
      expect(rows).toHaveLength(4)
      expect(rows.every(row => row.match), name).toBe(true)
    }
    for (const [name, signer] of Object.entries(SIGNERS)) {
      expect(signer.lengths).toMatchObject({ publicKey: SIZES[name].publicKey, secretKey: SIZES[name].secretKey, signature: SIZES[name].signature })
      const { publicKey, secretKey } = signer.keygen()
      const signature = signer.sign(utf8('pq hello'), secretKey)
      expect(compareSizes(name, { publicKey: publicKey.length, secretKey: secretKey.length, signature: signature.length }).every(row => row.match), name).toBe(true)
    }
    expect(compareSizes('ML-KEM-768', { publicKey: 1000 })).toEqual([{ field: 'publicKey', measured: 1000, expected: 1184, match: false }])
  })
})

describe('noble interoperates with OpenSSL 3.6 (Node crypto)', () => {
  it('ML-KEM: OpenSSL encapsulates to noble keys and noble to OpenSSL keys', () => {
    for (const [name, kem] of Object.entries(KEMS)) {
      const node = generateKeyPairSync(name.toLowerCase())
      const { header, raw } = spkiParts(node.publicKey, SIZES[name].publicKey)
      // noble key pair, OpenSSL encapsulation, noble decapsulation.
      const ours = kem.keygen()
      const { sharedKey, ciphertext } = encapsulate(importRaw(header, ours.publicKey))
      expect(bytesToHex(kem.decapsulate(new Uint8Array(ciphertext), ours.secretKey)), name).toBe(sharedKey.toString('hex'))
      // OpenSSL key pair, noble encapsulation, OpenSSL decapsulation.
      const { cipherText, sharedSecret } = kem.encapsulate(raw)
      expect(decapsulate(node.privateKey, Buffer.from(cipherText)).toString('hex'), name).toBe(bytesToHex(sharedSecret))
    }
  })

  it('ML-DSA and SLH-DSA: signatures verify across implementations', () => {
    const message = Buffer.from('pq hello')
    for (const [name, signer] of Object.entries(SIGNERS)) {
      const node = generateKeyPairSync(name.toLowerCase())
      const { header, raw } = spkiParts(node.publicKey, SIZES[name].publicKey)
      const ours = signer.keygen()
      const signature = signer.sign(new Uint8Array(message), ours.secretKey)
      expect(verify(null, message, importRaw(header, ours.publicKey), Buffer.from(signature)), name).toBe(true)
      const theirs = sign(null, message, node.privateKey)
      expect(signer.verify(new Uint8Array(theirs), new Uint8Array(message), raw), name).toBe(true)
      const tampered = Uint8Array.from(theirs)
      tampered[0] ^= 1
      expect(signer.verify(tampered, new Uint8Array(message), raw), name).toBe(false)
    }
  })
})

describe('hybrid X25519 + ML-KEM-768 combiner', () => {
  it('binds the transcript and matches Node HKDF and Web Crypto HKDF', async () => {
    const parts = { receiverX25519: new Uint8Array(32).fill(1), senderX25519: new Uint8Array(32).fill(2), encapsulationKey: new Uint8Array(1184).fill(3), ciphertext: new Uint8Array(1088).fill(4) }
    const { info, transcriptHash } = hybridInfo(parts)
    const prefixed = Object.values(parts).flatMap(part => [Buffer.from([part.length >> 8, part.length & 255]), Buffer.from(part)])
    expect(bytesToHex(transcriptHash)).toBe(createHash('sha256').update(Buffer.concat(prefixed)).digest('hex'))
    expect(Buffer.from(info.subarray(0, HYBRID_LABEL.length)).toString()).toBe(HYBRID_LABEL)
    const ssEcdh = new Uint8Array(32).fill(0xaa), ssMlkem = new Uint8Array(32).fill(0x55)
    // X25519MLKEM768 order: the ML-KEM secret first, then the X25519 secret.
    const ikm = Buffer.concat([Buffer.from(ssMlkem), Buffer.from(ssEcdh)])
    expect(bytesToHex(hybridIkm({ ssMlkem, ssEcdh }))).toBe(ikm.toString('hex'))
    const expected = Buffer.from(hkdfSync('sha256', ikm, Buffer.alloc(0), Buffer.from(info), 32)).toString('hex')
    expect(bytesToHex(hybridCombine({ ssMlkem, ssEcdh, info }))).toBe(expected)
    // Same construction as the course 27 exercise hybridSecret (label "hybrid-demo-v1", empty transcript).
    const exercise = Buffer.from(hkdfSync('sha256', ikm, Buffer.alloc(0), Buffer.from('hybrid-demo-v1'), 32)).toString('hex')
    expect(bytesToHex(hybridCombine({ ssMlkem, ssEcdh, info: utf8('hybrid-demo-v1') }))).toBe(exercise)
    const key = await webcrypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
    const bits = await webcrypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info }, key, 256)
    expect(Buffer.from(bits).toString('hex')).toBe(expected)
    const other = hybridInfo({ ...parts, ciphertext: new Uint8Array(1088).fill(5) })
    expect(bytesToHex(other.info)).not.toBe(bytesToHex(info))
    expect(() => hybridCombine({ ssMlkem, ssEcdh: new Uint8Array(31), info })).toThrow()
  })

  it('takes medians', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 3, 2])).toBe(2.5)
    expect(median([])).toBeNaN()
  })
})
