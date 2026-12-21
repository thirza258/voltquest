import { describe, expect, it } from 'vitest'
import { candidateList, crtSolve, eulerTheorem, factorInfo, fermatSurvey, fermatTest, isqrt, korselt, parseList, squareAndMultiply, totientByCounting, totientFromFactors, trialDivisionTrace } from './numberTheory.js'

// Expected values come from Python 3.14: a literal trial-division loop (d = 2, 3, 5, 7, … while d² ≤ rest)
// that counts every candidate it tries, pow(), math.isqrt, brute-force φ and CRT searches.

const PYTHON_TRIAL = [
  [561n, 6, [['divide', 3n, 1], ['divide', 11n, 1], ['prime', 17n]]],
  [3120n, 3, [['divide', 2n, 4], ['divide', 3n, 1], ['divide', 5n, 1], ['prime', 13n]]],
  [1022117n, 505, [['divide', 1009n, 1], ['prime', 1013n]]],
  [1000003n, 500, [['prime', 1000003n]]],
  [49n, 4, [['divide', 7n, 2]]],
  [999983n ** 2n, 499992, [['divide', 999983n, 2]]],
  [2n, 0, [['prime', 2n]]],
  [1n, 0, []],
  [97n, 5, [['prime', 97n]]],
  [4n, 1, [['divide', 2n, 2]]],
  [9n, 2, [['divide', 3n, 2]]],
  [2n ** 40n, 1, [['divide', 2n, 40]]],
  [600851475143n, 736, [['divide', 71n, 1], ['divide', 839n, 1], ['divide', 1471n, 1], ['prime', 6857n]]],
  [999999999999989n, 15811388, [['prime', 999999999999989n]]],
]

describe('trial division trace', () => {
  it.each(PYTHON_TRIAL)('reproduces the Python loop for %s', (n, tried, events) => {
    const info = factorInfo(n)
    expect(info.complete).toBe(true)
    expect(info.trial).toBe(true)
    const trace = trialDivisionTrace(n, info.factors)
    expect(Number(trace.tried)).toBe(tried)
    expect(trace.steps.filter(step => step.kind === 'divide' || step.kind === 'prime').map(step => (step.kind === 'divide' ? ['divide', step.p, step.e] : ['prime', step.p]))).toEqual(events)
    // The skipped candidates plus the successful divisions add up to the candidates tried.
    const skipped = trace.steps.filter(step => step.kind === 'skip').reduce((sum, step) => sum + step.count, 0n)
    expect(Number(skipped) + trace.steps.filter(step => step.kind === 'divide').length).toBe(tried)
  })
  it('lists skipped candidates and marks inputs beyond 10¹⁵', () => {
    expect(candidateList(5n, 9n, 3n)).toBe('5, 7, 9')
    expect(candidateList(2n, 1007n, 504n)).toBe('2, 3, …, 1007')
    expect(factorInfo(10n ** 15n + 37n).trial).toBe(false)
    expect(isqrt(10n ** 30n + 12345n)).toBe(10n ** 15n)
    expect(isqrt(2n ** 127n - 1n)).toBe(13043817825332782212n)
  })
})

describe('totient, powers and primality tests', () => {
  it('computes φ from the factorization like a brute-force count', () => {
    const python = { 1: 1n, 2: 1n, 36: 12n, 97: 96n, 561: 320n, 3120: 768n, 1000: 400n }
    for (const [n, phi] of Object.entries(python)) {
      expect(totientFromFactors(factorInfo(BigInt(n)).factors).phi, n).toBe(phi)
      expect(totientByCounting(BigInt(n)), n).toBe(phi)
    }
    expect(totientFromFactors(factorInfo(1022117n).factors).phi).toBe(1020096n)
    expect(() => totientByCounting(10001n)).toThrow()
  })
  it('builds the square-and-multiply table of 7^560 mod 561 (Python rows)', () => {
    const table = squareAndMultiply(7n, 560n, 561n)
    expect(table.bits).toBe('1000110000')
    expect(table.rows.map(row => [row.bit, row.square, row.value])).toEqual([[1, 1n, 7n], [0, 49n, 49n], [0, 157n, 157n], [0, 526n, 526n], [1, 103n, 160n], [1, 355n, 241n], [0, 298n, 298n], [0, 166n, 166n], [0, 67n, 67n], [0, 1n, 1n]])
    expect(table.rows.map(row => row.multiply)).toEqual([7n, null, null, null, 160n, 241n, null, null, null, null])
    expect(table.value).toBe(1n)
    expect(squareAndMultiply(7n, 319n, 561n).value).toBe(481n)
    expect(squareAndMultiply(5n, 0n, 7n)).toMatchObject({ value: 1n, rows: [] })
  })
  it('shows Fermat liars, witnesses and Carmichael numbers (Korselt)', () => {
    expect(fermatTest(7n, 561n)).toMatchObject({ value: 1n, probablyPrime: true, prime: false })
    expect(fermatTest(3n, 561n)).toMatchObject({ value: 375n, probablyPrime: false, gcd: 3n })
    const python = [1n, 375n, 1n, 1n, 375n, 1n, 1n, 375n, 1n, 154n, 375n, 1n, 1n, 375n, 1n, 34n, 375n, 1n, 1n, 375n, 154n, 1n, 375n, 1n, 1n, 375n, 1n, 1n, 375n]
    expect(fermatSurvey(561n, 30n).map(row => row.value)).toEqual(python)
    expect(fermatSurvey(561n, 30n).filter(row => row.verdict === 'liar').length).toBe(python.filter(value => value === 1n).length)
    for (const n of [561n, 1105n, 1729n, 2465n, 2821n, 6601n, 8911n]) expect(korselt(n, factorInfo(n).factors).carmichael, String(n)).toBe(true)
    for (const n of [2047n, 15n, 7n, 45n, 341n]) expect(korselt(n, factorInfo(n).factors).carmichael, String(n)).toBe(false)
    expect(fermatSurvey(97n, 5n).every(row => row.verdict === 'prime')).toBe(true)
  })
  it("applies Euler's theorem and finds the inverse", () => {
    expect(eulerTheorem(7n, 561n, 320n)).toMatchObject({ applies: true, power: 1n, inverse: 481n, check: 1n, euclid: 481n })
    expect(eulerTheorem(3n, 561n, 320n)).toMatchObject({ applies: false, gcd: 3n })
  })
})

describe('Chinese remainder theorem', () => {
  it('solves and checks the system like a brute-force search', () => {
    expect(crtSolve([2n, 3n, 2n], [3n, 5n, 7n])).toMatchObject({ x: 23n, modulus: 105n })
    expect(crtSolve([1n, 1n, 1n], [3n, 11n, 17n])).toMatchObject({ x: 1n, modulus: 561n })
    expect(crtSolve([2n, 3n, 2n], [3n, 5n, 7n]).checks.every(check => check.ok)).toBe(true)
    expect(crtSolve([1n, 2n], [4n, 6n]).error).toMatch(/share the factor 2/)
    expect(crtSolve([1n], [4n, 6n]).error).toMatch(/one residue per modulus/)
    expect(crtSolve([1n, 2n], [1n, 6n]).error).toMatch(/at least 2/)
  })
  it('parses residue lists', () => {
    expect(parseList('2, 3;2', 'Residues')).toEqual([2n, 3n, 2n])
    expect(() => parseList('', 'Moduli')).toThrow(/at least one/)
    expect(() => parseList('1,2,3,4,5,6,7,8,9', 'Moduli')).toThrow(/at most 8/)
    expect(() => parseList('1,x', 'Moduli')).toThrow(/whole number/)
  })
})
