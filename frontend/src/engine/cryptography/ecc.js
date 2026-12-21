/**
 * Elliptic curves y² = x³ + ax + b over small prime fields (tool `elliptic-curves`, course 17) and the
 * Web Crypto curve workflows of the public-key and protocol labs.
 *
 * Toy part: curve and point validation, point enumeration with the group order (a table of squares,
 * O(p)), addition and doubling with the slope λ, double-and-add with its trace, point orders, a toy ECDH
 * and the real-number chord-and-tangent picture. Points are { x, y } with Number coordinates (p ≤ 1,009
 * keeps every product exact) and null is the point at infinity O. Toy curves are teaching values, never
 * secure: their discrete logarithms fall to a short search.
 *
 * Standard part (`subtle` is injected): X25519 (RFC 7748) and P-256 ECDH (SP 800-56A Rev. 3,
 * SP 800-186) key agreement, Ed25519 (RFC 8032) and ECDSA P-256 with SHA-256 (FIPS 186-5) key pairs,
 * signing and verification. Private keys are generated non-extractable.
 */

export const MAX_FIELD_PRIME = 1009
/** The point at infinity, the identity of the group. */
export const O = null

const mod = (a, p) => ((a % p) + p) % p

/** Trial-division primality for the small field primes. */
export function isSmallPrime(n) {
  if (!Number.isInteger(n) || n < 2) return false
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false
  return true
}

/** Inverse of a modulo p by the extended Euclidean algorithm (p prime, a ≢ 0). */
export function inverseMod(a, p) {
  let [r0, r1, t0, t1] = [p, mod(a, p), 0, 1]
  if (r1 === 0) throw new Error('0 has no inverse.')
  while (r1 !== 0) {
    const q = Math.floor(r0 / r1)
    ;[r0, r1] = [r1, r0 - q * r1]
    ;[t0, t1] = [t1, t0 - q * t1]
  }
  if (r0 !== 1) throw new Error(`${a} has no inverse modulo ${p}.`)
  return mod(t0, p)
}

export const formatPoint = P => (P ? `(${P.x}, ${P.y})` : 'O')
export const samePoint = (P, Q) => (P === null || Q === null ? P === Q : P.x === Q.x && P.y === Q.y)

/** 4a³ + 27b² mod p: zero means the curve is singular (not an elliptic curve). */
export const discriminant = (a, b, p) => mod(4 * mod(a * a % p * a, p) + 27 * mod(b * b, p), p)

/** x³ + ax + b mod p. */
export const rhs = (x, { p, a, b }) => mod(mod(x * x, p) * x + a * x + b, p)

export const onCurve = (P, curve) => P === null || (Number.isInteger(P.x) && Number.isInteger(P.y) && P.x >= 0 && P.x < curve.p && P.y >= 0 && P.y < curve.p && mod(P.y * P.y, curve.p) === rhs(P.x, curve))

/** Validation message for a toy curve (null when valid). */
export function curveError({ p, a, b }) {
  if (!Number.isInteger(p) || p < 5 || p > MAX_FIELD_PRIME) return `Choose a field prime p between 5 and ${MAX_FIELD_PRIME.toLocaleString('en-US')}: the short Weierstrass form needs 2 and 3 to be invertible.`
  if (!isSmallPrime(p)) {
    let factor = 2
    while (p % factor) factor++
    return `p = ${p} is not prime (${factor} divides it), so the integers modulo p do not form a field.`
  }
  for (const [name, value] of [['a', a], ['b', b]]) {
    if (!Number.isInteger(value) || value < 0 || value >= p) return `${name} must be a whole number from 0 to p − 1 = ${p - 1}.`
  }
  if (discriminant(a, b, p) === 0) return `4a³ + 27b² ≡ 0 (mod ${p}): the curve is singular (it has a cusp or a node), so it is not an elliptic curve. Change a or b.`
  return null
}

/** For every residue v mod p, the y with y² ≡ v (a table of squares, O(p)). */
export function squareRootTable(p) {
  const roots = Array.from({ length: p }, () => [])
  for (let y = 0; y < p; y++) roots[(y * y) % p].push(y)
  return roots
}

/**
 * All affine points of the curve, sorted by x then y, and the group order #E = points + 1 (O), with the
 * Hasse interval |#E − (p + 1)| ≤ 2√p and the trace of Frobenius t = p + 1 − #E.
 */
export function enumeratePoints(curve) {
  const roots = squareRootTable(curve.p)
  const points = []
  for (let x = 0; x < curve.p; x++) for (const y of roots[rhs(x, curve)]) points.push({ x, y })
  const order = points.length + 1
  const bound = 2 * Math.sqrt(curve.p)
  return { points, order, trace: curve.p + 1 - order, hasse: { low: Math.ceil(curve.p + 1 - bound), high: Math.floor(curve.p + 1 + bound) } }
}

/** Points with a given x (zero, one or two of them). */
export function pointsWithX(x, curve) {
  const v = rhs(x, curve)
  const out = []
  for (let y = 0; y < curve.p; y++) if ((y * y) % curve.p === v) out.push({ x, y })
  return out
}

/** Why a point is not on the curve, with nearby valid points; null when it is on the curve. */
export function pointError(name, P, curve) {
  if (!Number.isInteger(P.x) || !Number.isInteger(P.y) || P.x < 0 || P.y < 0 || P.x >= curve.p || P.y >= curve.p) return `${name} needs coordinates from 0 to p − 1 = ${curve.p - 1}.`
  if (onCurve(P, curve)) return null
  const same = pointsWithX(P.x, curve)
  let hint
  if (same.length) hint = `Points with x = ${P.x}: ${same.map(formatPoint).join(', ')}.`
  else {
    let nearest = null
    for (let d = 1; d < curve.p && !nearest; d++) {
      for (const x of [P.x + d, P.x - d]) {
        if (x < 0 || x >= curve.p || nearest) continue
        const found = pointsWithX(x, curve)
        if (found.length) nearest = found
      }
    }
    hint = `No point has x = ${P.x}${nearest ? `; the nearest x with points gives ${nearest.map(formatPoint).join(', ')}` : ''}.`
  }
  return `${name} = ${formatPoint(P)} is not on the curve: y² = ${mod(P.y * P.y, curve.p)} but x³ + ax + b = ${rhs(P.x, curve)} (mod ${curve.p}). ${hint}`
}

export const negate = (P, { p }) => (P === null ? null : { x: P.x, y: mod(-P.y, p) })

/**
 * P + Q with the chord-and-tangent rule. Returns { point, case, lambda?, numerator?, denominator?,
 * inverse? } where case is 'identity' (one input is O), 'inverse' (Q = −P, vertical line),
 * 'vertical-tangent' (doubling a point with y = 0), 'double' (tangent) or 'add' (chord).
 */
export function addPoints(P, Q, curve) {
  const { p, a } = curve
  if (P === null) return { point: Q, case: 'identity' }
  if (Q === null) return { point: P, case: 'identity' }
  if (P.x === Q.x && mod(P.y + Q.y, p) === 0) return { point: null, case: P.y === Q.y ? 'vertical-tangent' : 'inverse' }
  const doubling = P.x === Q.x && P.y === Q.y
  const numerator = doubling ? mod(3 * P.x * P.x + a, p) : mod(Q.y - P.y, p)
  const denominator = doubling ? mod(2 * P.y, p) : mod(Q.x - P.x, p)
  const inverse = inverseMod(denominator, p)
  const lambda = mod(numerator * inverse, p)
  const x = mod(lambda * lambda - P.x - Q.x, p)
  const y = mod(lambda * (P.x - x) - P.y, p)
  return { point: { x, y }, case: doubling ? 'double' : 'add', lambda, numerator, denominator, inverse }
}

export const doublePoint = (P, curve) => addPoints(P, P, curve)

/**
 * kP by left-to-right double-and-add: R ← O; for each bit of k from the most significant, R ← 2R and,
 * when the bit is 1, R ← R + P. Steps record { bit, doubled, value } (value after the optional add).
 */
export function scalarMultiply(k, P, curve) {
  if (!Number.isSafeInteger(k) || k < 0) throw new Error('The scalar must be a non-negative whole number.')
  let R = null
  const steps = []
  for (const bit of k.toString(2)) {
    if (k === 0) break
    const doubled = addPoints(R, R, curve).point
    R = bit === '1' ? addPoints(doubled, P, curve).point : doubled
    steps.push({ bit: Number(bit), doubled, value: R })
  }
  return { point: R, steps, doublings: steps.length, additions: steps.filter(step => step.bit).length }
}

/** Order of P: the smallest n ≥ 1 with nP = O, by repeated addition (bounded by the Hasse bound). */
export function pointOrder(P, curve, limit = curve.p + 2 + Math.ceil(2 * Math.sqrt(curve.p))) {
  if (P === null) return 1
  let R = P
  for (let n = 1; n <= limit; n++) {
    if (R === null) return n
    R = addPoints(R, P, curve).point
  }
  throw new Error('The point order exceeds the Hasse bound: the point is not on this curve.')
}

/** Distinct prime factors of a positive integer (trial division; group orders here are below 1,100). */
export function primeFactors(n) {
  const out = []
  for (let d = 2; d * d <= n; d++) {
    if (n % d) continue
    out.push(d)
    while (n % d === 0) n /= d
  }
  if (n > 1) out.push(n)
  return out
}

/** Order of P from the group order #E (Lagrange): divide out each prime q while (#E/q)·P = O. */
export function orderFromGroupOrder(P, curve, groupOrder, factors = primeFactors(groupOrder)) {
  if (P === null) return 1
  let order = groupOrder
  for (const q of factors) while (order % q === 0 && scalarMultiply(order / q, P, curve).point === null) order /= q
  return order
}

/**
 * How many points have each order, the largest order and whether the group is cyclic (some point of
 * order #E). Uses Lagrange's theorem, so it costs a few scalar multiplications per point.
 */
export function orderDistribution(curve, enumeration = enumeratePoints(curve)) {
  const factors = primeFactors(enumeration.order)
  const counts = new Map([[1, 1]])
  for (const point of enumeration.points) {
    const order = orderFromGroupOrder(point, curve, enumeration.order, factors)
    counts.set(order, (counts.get(order) ?? 0) + 1)
  }
  const orders = [...counts.keys()].sort((x, y) => x - y)
  return { counts: orders.map(order => ({ order, points: counts.get(order) })), maxOrder: orders.at(-1), cyclic: counts.has(enumeration.order) }
}

/** The multiples P, 2P, …, (n − 1)P of a point of order n (the cyclic subgroup it generates, without O). */
export function subgroup(P, curve, order = pointOrder(P, curve)) {
  const out = []
  let R = P
  for (let i = 1; i < order && R !== null; i++) {
    out.push(R)
    R = addPoints(R, P, curve).point
  }
  return out
}

/** Toy ECDH on base point G: A = aG, B = bG, both parties compute abG. */
export function toyEcdh(G, a, b, curve) {
  const A = scalarMultiply(a, G, curve).point
  const B = scalarMultiply(b, G, curve).point
  return { A, B, aliceShared: scalarMultiply(a, B, curve).point, bobShared: scalarMultiply(b, A, curve).point }
}

/** Real roots of x³ + ax + b (trigonometric method for three roots, Cardano for one), ascending. */
export function realRoots(a, b) {
  const disc = -(4 * a ** 3 + 27 * b ** 2)
  if (a === 0) return [Math.cbrt(-b)]
  if (disc > 0) {
    const m = 2 * Math.sqrt(-a / 3)
    const theta = Math.acos((3 * b) / (a * m)) / 3
    return [0, 1, 2].map(k => m * Math.cos(theta - (2 * Math.PI * k) / 3)).sort((u, v) => u - v)
  }
  const s = Math.sqrt(b * b / 4 + a ** 3 / 27)
  return [Math.cbrt(-b / 2 + s) + Math.cbrt(-b / 2 - s)]
}

/** P + Q over the real numbers: { point, third, lambda } where third = −(P + Q) is the line's third point. */
export function realAdd(P, Q, a) {
  if (P.x === Q.x && P.y === -Q.y) return { point: null, third: null, lambda: Infinity }
  const doubling = P.x === Q.x && P.y === Q.y
  if (doubling && P.y === 0) return { point: null, third: null, lambda: Infinity }
  const lambda = doubling ? (3 * P.x * P.x + a) / (2 * P.y) : (Q.y - P.y) / (Q.x - P.x)
  const x = lambda * lambda - P.x - Q.x
  const y = lambda * (P.x - x) - P.y
  return { point: { x, y }, third: { x, y: -y }, lambda }
}

// --- Standard curves by Web Crypto ---------------------------------------------------------------

export const ECDH_ALGORITHMS = Object.freeze({
  X25519: Object.freeze({ name: 'X25519' }),
  'P-256': Object.freeze({ name: 'ECDH', namedCurve: 'P-256' }),
})

export const SIGNATURE_ALGORITHMS = Object.freeze({
  Ed25519: Object.freeze({ key: { name: 'Ed25519' }, sign: { name: 'Ed25519' }, standard: 'RFC 8032 (FIPS 186-5)' }),
  'ECDSA-P256': Object.freeze({ key: { name: 'ECDSA', namedCurve: 'P-256' }, sign: { name: 'ECDSA', hash: 'SHA-256' }, standard: 'FIPS 186-5 with SHA-256' }),
})

function needSubtle(subtle) {
  if (!subtle) throw new Error('Web Crypto is not available here (it needs a secure context: https or localhost).')
}

async function exportRaw(subtle, publicKey) {
  return new Uint8Array(await subtle.exportKey('raw', publicKey))
}

/** A fresh ECDH key pair (private key not extractable) and the raw public key. */
export async function ecdhKeyPair(subtle, curve) {
  needSubtle(subtle)
  const algorithm = ECDH_ALGORITHMS[curve]
  if (!algorithm) throw new Error(`Unknown curve ${curve}.`)
  const pair = await subtle.generateKey(algorithm, false, ['deriveBits'])
  return { pair, publicRaw: await exportRaw(subtle, pair.publicKey) }
}

/** The 32-byte shared secret of our private key and a peer's raw public key. */
export async function ecdhDerive(subtle, curve, ownPrivateKey, peerPublicRaw) {
  needSubtle(subtle)
  const algorithm = ECDH_ALGORITHMS[curve]
  const peer = await subtle.importKey('raw', peerPublicRaw, algorithm, true, [])
  return new Uint8Array(await subtle.deriveBits({ name: algorithm.name, public: peer }, ownPrivateKey, 256))
}

/** A complete key agreement between Alice and Bob with fresh keys. */
export async function ecdhRun(subtle, curve) {
  const alice = await ecdhKeyPair(subtle, curve)
  const bob = await ecdhKeyPair(subtle, curve)
  const aliceShared = await ecdhDerive(subtle, curve, alice.pair.privateKey, bob.publicRaw)
  const bobShared = await ecdhDerive(subtle, curve, bob.pair.privateKey, alice.publicRaw)
  return { curve, alicePublic: alice.publicRaw, bobPublic: bob.publicRaw, aliceShared, bobShared, match: aliceShared.every((byte, i) => byte === bobShared[i]) }
}

/** A fresh signing key pair (private key not extractable) and the raw public key. */
export async function signingKeyPair(subtle, algorithm) {
  needSubtle(subtle)
  const spec = SIGNATURE_ALGORITHMS[algorithm]
  if (!spec) throw new Error(`Unknown signature algorithm ${algorithm}.`)
  const pair = await subtle.generateKey(spec.key, false, ['sign', 'verify'])
  return { pair, publicRaw: await exportRaw(subtle, pair.publicKey) }
}

/** Signature bytes: Ed25519 gives 64 bytes R ‖ S; Web Crypto's ECDSA gives 64 bytes r ‖ s (IEEE P1363). */
export async function signBytes(subtle, algorithm, ownPrivateKey, bytes) {
  needSubtle(subtle)
  return new Uint8Array(await subtle.sign(SIGNATURE_ALGORITHMS[algorithm].sign, ownPrivateKey, bytes))
}

/**
 * Verifies a signature against a raw public key. A key that is not a valid point is rejected when it is
 * imported (P-256); the result is then { valid: false, rejected: reason } instead of an exception.
 */
export async function verifyBytes(subtle, algorithm, publicRaw, signature, bytes) {
  needSubtle(subtle)
  const spec = SIGNATURE_ALGORITHMS[algorithm]
  let key
  try {
    key = await subtle.importKey('raw', publicRaw, spec.key, true, ['verify'])
  } catch (error) {
    return { valid: false, rejected: `The public key was rejected on import (${error?.name ?? 'error'}): it is not a valid point on the curve.` }
  }
  try {
    return { valid: await subtle.verify(spec.sign, key, signature, bytes) }
  } catch (error) {
    return { valid: false, rejected: `Verification failed with ${error?.name ?? 'an error'}.` }
  }
}
