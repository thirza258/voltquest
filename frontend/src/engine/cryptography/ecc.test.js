import { createPublicKey, diffieHellman, generateKeyPairSync, verify, webcrypto } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { bytesToHex, hexToBytes, utf8 } from './bytes.js'
import {
  addPoints, curveError, orderDistribution, orderFromGroupOrder, primeFactors, discriminant, ecdhDerive, ecdhKeyPair, ecdhRun, enumeratePoints, formatPoint, inverseMod, negate, onCurve,
  pointError, pointOrder, realAdd, realRoots, scalarMultiply, signBytes, signingKeyPair, subgroup, toyEcdh, verifyBytes,
} from './ecc.js'

// Toy-curve values were computed independently with plain Python 3 (brute-force point search over all
// (x, y), the textbook addition law with pow(·, -1, p), repeated addition for orders).
const subtle = webcrypto.subtle
const curve = { p: 97, a: 2, b: 3 }
const P = { x: 3, y: 6 }
const Q = { x: 80, y: 10 }

describe('toy elliptic curves over F_p', () => {
  it('counts the points of y² = x³ + 2x + 3 over F₉₇ within the Hasse bound', () => {
    const { points, order, trace, hasse } = enumeratePoints(curve)
    expect(order).toBe(100)
    expect(points).toHaveLength(99)
    expect(points.slice(0, 8).map(formatPoint)).toEqual(['(0, 10)', '(0, 87)', '(1, 43)', '(1, 54)', '(3, 6)', '(3, 91)', '(4, 47)', '(4, 50)'])
    expect(formatPoint(points.at(-1))).toBe('(96, 0)')
    expect(new Set(points.map(point => point.x)).size).toBe(51)
    expect(trace).toBe(-2)
    expect(hasse).toEqual({ low: 79, high: 117 })
    expect(discriminant(2, 3, 97)).toBe(81)
    for (const [p, a, b, count] of [[17, 2, 2, 19], [5, 1, 1, 9], [1009, 1, 7, 1010], [1009, 0, 7, 1029], [101, 0, 1, 102], [23, 1, 1, 28]]) {
      expect(enumeratePoints({ p, a, b }).order, `${p} ${a} ${b}`).toBe(count)
    }
  })
  it('adds and doubles with the slope λ', () => {
    expect(addPoints(P, Q, curve)).toMatchObject({ point: { x: 80, y: 87 }, case: 'add', lambda: 58 })
    expect(addPoints(P, P, curve)).toMatchObject({ point: { x: 80, y: 10 }, case: 'double', lambda: 59 })
    expect(addPoints(P, negate(P, curve), curve)).toEqual({ point: null, case: 'inverse' })
    expect(addPoints({ x: 96, y: 0 }, { x: 96, y: 0 }, curve)).toEqual({ point: null, case: 'vertical-tangent' })
    expect(addPoints(null, P, curve).point).toEqual(P)
    expect(inverseMod(77, 97)).toBe(63)
    expect(inverseMod(12, 97)).toBe(89)
    expect((77 * inverseMod(77, 97)) % 97).toBe(1)
  })
  it('multiplies by double-and-add and finds point orders', () => {
    const seven = scalarMultiply(7, P, curve)
    expect(seven.point).toEqual({ x: 80, y: 10 })
    expect(seven.steps.map(step => [step.bit, formatPoint(step.doubled), formatPoint(step.value)])).toEqual([
      [1, 'O', '(3, 6)'], [1, '(80, 10)', '(80, 87)'], [1, '(3, 6)', '(80, 10)'],
    ])
    expect(scalarMultiply(1000003, P, curve).point).toEqual({ x: 80, y: 87 })
    expect(scalarMultiply(0, P, curve).point).toBeNull()
    expect(pointOrder(P, curve)).toBe(5)
    expect(pointOrder(Q, curve)).toBe(5)
    expect(subgroup(P, curve).map(formatPoint)).toEqual(['(3, 6)', '(80, 10)', '(80, 87)', '(3, 91)'])
    const counts = {}
    for (const point of enumeratePoints(curve).points) counts[pointOrder(point, curve)] = (counts[pointOrder(point, curve)] ?? 0) + 1
    expect(counts).toEqual({ 2: 3, 5: 4, 10: 12, 25: 20, 50: 60 })
    expect(orderDistribution(curve)).toEqual({ counts: [{ order: 1, points: 1 }, { order: 2, points: 3 }, { order: 5, points: 4 }, { order: 10, points: 12 }, { order: 25, points: 20 }, { order: 50, points: 60 }], maxOrder: 50, cyclic: false })
    expect(orderDistribution({ p: 17, a: 2, b: 2 })).toMatchObject({ maxOrder: 19, cyclic: true })
    expect(orderFromGroupOrder(P, curve, 100)).toBe(5)
    expect(primeFactors(1010)).toEqual([2, 5, 101])
    expect(pointOrder({ x: 5, y: 1 }, { p: 17, a: 2, b: 2 })).toBe(19)
    const large = { p: 1009, a: 1, b: 7 }
    const G = enumeratePoints(large).points[10]
    expect(G).toEqual({ x: 8, y: 243 })
    expect(pointOrder(G, large)).toBe(202)
    expect(scalarMultiply(123, G, large).point).toEqual({ x: 714, y: 923 })
  })
  it('runs a toy ECDH on base point P', () => {
    expect(toyEcdh(P, 13, 29, curve)).toEqual({ A: { x: 80, y: 87 }, B: { x: 3, y: 91 }, aliceShared: { x: 80, y: 10 }, bobShared: { x: 80, y: 10 } })
  })
  it('validates curves and points', () => {
    expect(curveError(curve)).toBeNull()
    expect(curveError({ p: 91, a: 2, b: 3 })).toMatch(/not prime \(7 divides it\)/)
    expect(curveError({ p: 1013, a: 2, b: 3 })).toMatch(/between 5 and 1,009/)
    expect(curveError({ p: 97, a: 0, b: 0 })).toMatch(/singular/)
    expect(curveError({ p: 97, a: 94, b: 2 })).toMatch(/singular/) // y² = x³ − 3x + 2 has a node
    expect(pointError('P', P, curve)).toBeNull()
    expect(pointError('P', { x: 3, y: 7 }, curve)).toMatch(/not on the curve.*Points with x = 3: \(3, 6\), \(3, 91\)/)
    expect(pointError('P', { x: 2, y: 7 }, curve)).toMatch(/No point has x = 2/)
    expect(onCurve({ x: 96, y: 0 }, curve)).toBe(true)
  })
  it('computes the real-number chord and tangent', () => {
    expect(realRoots(2, 3)).toHaveLength(1)
    expect(realRoots(2, 3)[0]).toBeCloseTo(-1, 12)
    const three = realRoots(-3, 1)
    expect(three.map(x => Number(x.toFixed(9)))).toEqual([-1.879385242, 0.347296355, 1.532088886])
    const tangent = realAdd(P, P, 2)
    expect(tangent.lambda).toBeCloseTo(29 / 12, 12)
    expect(tangent.point.x).toBeCloseTo(-23 / 144, 12)
    expect(tangent.point.y).toBeCloseTo(2827 / 1728, 12)
    const { x, y } = tangent.point
    expect(y * y).toBeCloseTo(x ** 3 + 2 * x + 3, 10)
    expect(realAdd(P, { x: 3, y: -6 }, 2).point).toBeNull()
  })
})

// RFC 7748 §6.1 and RFC 8032 §7.1 TEST 1. Web Crypto imports private keys as PKCS #8 only, so the raw
// 32-byte keys are wrapped in the fixed PKCS #8 prefix of each algorithm.
const X25519_PKCS8 = '302e020100300506032b656e04220420'
const ED25519_PKCS8 = '302e020100300506032b657004220420'
const pkcs8 = (prefix, raw, algorithm, usages) => subtle.importKey('pkcs8', hexToBytes(prefix + raw), algorithm, false, usages)
const rawFromJwk = jwk => (jwk.kty === 'OKP' ? Buffer.from(jwk.x, 'base64url') : Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]))
const nodeKeyFromRaw = (curveName, raw) => createPublicKey({ format: 'jwk', key: curveName === 'X25519' ? { kty: 'OKP', crv: 'X25519', x: Buffer.from(raw).toString('base64url') } : { kty: 'EC', crv: 'P-256', x: Buffer.from(raw.slice(1, 33)).toString('base64url'), y: Buffer.from(raw.slice(33)).toString('base64url') } })

describe('ECDH by Web Crypto', () => {
  it('reproduces the RFC 7748 §6.1 X25519 test vector', async () => {
    const alicePrivate = await pkcs8(X25519_PKCS8, '77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a', { name: 'X25519' }, ['deriveBits'])
    const bobPrivate = await pkcs8(X25519_PKCS8, '5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb', { name: 'X25519' }, ['deriveBits'])
    const shared = '4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742'
    expect(bytesToHex(await ecdhDerive(subtle, 'X25519', alicePrivate, hexToBytes('de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f')))).toBe(shared)
    expect(bytesToHex(await ecdhDerive(subtle, 'X25519', bobPrivate, hexToBytes('8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a')))).toBe(shared)
  })
  it('agrees with OpenSSL (node:crypto.diffieHellman) for X25519 and P-256 with fresh keys', async () => {
    for (const [curveName, nodeType, options] of [['X25519', 'x25519', {}], ['P-256', 'ec', { namedCurve: 'prime256v1' }]]) {
      const run = await ecdhRun(subtle, curveName)
      expect(run.match, curveName).toBe(true)
      expect(run.aliceShared).toHaveLength(32)
      expect(run.alicePublic).toHaveLength(curveName === 'X25519' ? 32 : 65)
      const ours = await ecdhKeyPair(subtle, curveName)
      expect(ours.pair.privateKey.extractable).toBe(false)
      const node = generateKeyPairSync(nodeType, options)
      const nodeRaw = rawFromJwk(node.publicKey.export({ format: 'jwk' }))
      const webShared = await ecdhDerive(subtle, curveName, ours.pair.privateKey, nodeRaw)
      const nodeShared = diffieHellman({ privateKey: node.privateKey, publicKey: nodeKeyFromRaw(curveName, ours.publicRaw) })
      expect(bytesToHex(webShared), curveName).toBe(nodeShared.toString('hex'))
    }
  })
})

describe('signatures by Web Crypto', () => {
  it('reproduces RFC 8032 §7.1 TEST 1 for Ed25519', async () => {
    const privateKey = await pkcs8(ED25519_PKCS8, '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60', { name: 'Ed25519' }, ['sign'])
    const signature = await signBytes(subtle, 'Ed25519', privateKey, new Uint8Array(0))
    expect(bytesToHex(signature)).toBe('e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b')
    const publicRaw = hexToBytes('d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a')
    expect(await verifyBytes(subtle, 'Ed25519', publicRaw, signature, new Uint8Array(0))).toEqual({ valid: true })
    expect((await verifyBytes(subtle, 'Ed25519', publicRaw, signature, utf8('x'))).valid).toBe(false)
  })
  it('signs Ed25519 deterministically and ECDSA P-256 with random nonces; OpenSSL verifies both', async () => {
    const message = utf8('I owe Bob 10 coins')
    const ed = await signingKeyPair(subtle, 'Ed25519')
    expect(ed.pair.privateKey.extractable).toBe(false)
    const ed1 = await signBytes(subtle, 'Ed25519', ed.pair.privateKey, message)
    const ed2 = await signBytes(subtle, 'Ed25519', ed.pair.privateKey, message)
    expect(ed.publicRaw).toHaveLength(32)
    expect(ed1).toHaveLength(64)
    expect(bytesToHex(ed1)).toBe(bytesToHex(ed2))
    expect(verify(null, message, nodeKeyFromEd(ed.publicRaw), ed1)).toBe(true)

    const ec = await signingKeyPair(subtle, 'ECDSA-P256')
    const ec1 = await signBytes(subtle, 'ECDSA-P256', ec.pair.privateKey, message)
    const ec2 = await signBytes(subtle, 'ECDSA-P256', ec.pair.privateKey, message)
    expect(ec.publicRaw).toHaveLength(65)
    expect(ec1).toHaveLength(64)
    expect(bytesToHex(ec1)).not.toBe(bytesToHex(ec2))
    for (const signature of [ec1, ec2]) expect(verify('sha256', message, { key: nodeKeyFromRaw('P-256', ec.publicRaw), dsaEncoding: 'ieee-p1363' }, signature)).toBe(true)
    expect(await verifyBytes(subtle, 'ECDSA-P256', ec.publicRaw, ec2, message)).toEqual({ valid: true })

    const badKey = Uint8Array.from(ec.publicRaw)
    badKey[1] ^= 1
    const rejected = await verifyBytes(subtle, 'ECDSA-P256', badKey, ec1, message)
    expect(rejected.valid).toBe(false)
    expect(rejected.rejected).toMatch(/not a valid point/)
    const badSignature = Uint8Array.from(ed1)
    badSignature[63] ^= 1
    expect((await verifyBytes(subtle, 'Ed25519', ed.publicRaw, badSignature, message)).valid).toBe(false)
  })
})

function nodeKeyFromEd(raw) {
  return createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(raw).toString('base64url') } })
}
