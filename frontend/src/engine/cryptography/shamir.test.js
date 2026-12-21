import { describe, expect, it } from 'vitest'
import { seeded } from './random.js'
import { candidatePolynomials, checkSharing, evaluate, formatPolynomial, interpolate, lagrangeAtZero, makePolynomial, makeShares } from './shamir.js'

// Expected values computed independently in Python 3 (polynomial evaluation mod p, pow(d, -1, p)).
const PRIME = 7919n
const POLY = [1234n, 166n, 94n] // f(x) = 1234 + 166x + 94x² mod 7919
const SHARES = [[1n, 1494n], [2n, 1942n], [3n, 2578n], [4n, 3402n], [5n, 4414n], [6n, 5614n]]
const point = ([x, y]) => ({ x, y })

describe('Shamir secret sharing', () => {
  it('builds the polynomial from explicit coefficients and evaluates the shares', () => {
    expect(makePolynomial({ secret: 1234n, prime: PRIME, threshold: 3, coefficients: [166n, 94n] })).toEqual(POLY)
    expect(makeShares(POLY, 6, PRIME).map(share => [share.x, share.y])).toEqual(SHARES)
    expect(formatPolynomial(POLY)).toBe('1234 + 166x + 94x²')
    expect(() => makePolynomial({ secret: 1234n, prime: PRIME, threshold: 3, coefficients: [166n] })).toThrow(/k − 1 = 2/)
    expect(() => makePolynomial({ secret: 1234n, prime: PRIME, threshold: 3, coefficients: [166n, 7919n] })).toThrow(/0…7918/)
  })
  it('reconstructs with Lagrange at 0, term by term (Python: shares 1, 3, 5)', () => {
    const { secret, terms } = lagrangeAtZero([SHARES[0], SHARES[2], SHARES[4]].map(point), PRIME)
    expect(secret).toBe(1234n)
    expect(terms.map(term => [term.x, term.numerator, term.denominator, term.lambda, term.term, term.running])).toEqual([
      [1n, 15n, 8n, 6931n, 4781n, 4781n],
      [3n, 5n, 7915n, 5938n, 737n, 5518n],
      [5n, 3n, 8n, 2970n, 3635n, 1234n],
    ])
    for (const term of terms) expect((term.denominator * term.inverse) % PRIME).toBe(1n)
    expect(lagrangeAtZero([SHARES[1], SHARES[3], SHARES[5]].map(point), PRIME).secret).toBe(1234n)
    expect(lagrangeAtZero(SHARES.slice(0, 4).map(point), PRIME).secret).toBe(1234n)
    expect(() => lagrangeAtZero([point(SHARES[0]), point(SHARES[0])], PRIME)).toThrow(/different x/)
  })
  it('shows that k − 1 shares fit every candidate secret (Python: through shares 1 and 3)', () => {
    const known = [SHARES[0], SHARES[2]].map(point)
    const candidates = candidatePolynomials(known, PRIME, [0n, 1n, 1234n, 7918n, 5000n])
    expect(candidates.map(item => item.coefficients)).toEqual([
      [0n, 4451n, 4962n], [1n, 1810n, 7602n], [1234n, 166n, 94n], [7918n, 7092n, 2322n], [5000n, 424n, 3989n],
    ])
    expect(candidates.every(item => item.consistent)).toBe(true)
    expect(interpolate(SHARES.slice(0, 3).map(point), PRIME)).toEqual(POLY)
  })
  it('works in a 127-bit field (Python: p = 2^127 − 1)', () => {
    const prime = (1n << 127n) - 1n
    const poly = [123456789012345678901234567890n, 98765432109876543210n, 55555555555555555555555n]
    const shares = makeShares(poly, 3, prime)
    expect(shares.map(share => share.y)).toEqual([123456844666666666566666666655n, 123457011432098765343209876530n, 123457289308641975230864197515n])
    expect(lagrangeAtZero(shares, prime).secret).toBe(poly[0])
    expect(evaluate(poly, 0n, prime)).toBe(poly[0])
  })
  it('draws seeded coefficients reproducibly with a non-zero leading coefficient', () => {
    const first = makePolynomial({ secret: 1234n, prime: PRIME, threshold: 4, rng: seeded(9) })
    expect(makePolynomial({ secret: 1234n, prime: PRIME, threshold: 4, rng: seeded(9) })).toEqual(first)
    expect(first).toHaveLength(4)
    expect(first[3]).not.toBe(0n)
    const shares = makeShares(first, 7, PRIME)
    expect(lagrangeAtZero(shares.slice(2, 6), PRIME).secret).toBe(1234n)
  })
  it('validates the field and sizes', () => {
    expect(checkSharing({ secret: 1234n, prime: PRIME, threshold: 3, shares: 5 })).toBeNull()
    expect(checkSharing({ secret: 7919n, prime: PRIME, threshold: 3, shares: 5 })).toMatch(/secret/)
    expect(checkSharing({ secret: 1n, prime: 7917n, threshold: 3, shares: 5 })).toMatch(/not an odd prime/)
    expect(checkSharing({ secret: 1n, prime: 7n, threshold: 3, shares: 7 })).toMatch(/larger than n/)
    expect(checkSharing({ secret: 1n, prime: PRIME, threshold: 5, shares: 4 })).toMatch(/between k/)
  })
})
