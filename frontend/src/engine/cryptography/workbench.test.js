import { checkPrimeSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { MAX_VALUE, conversions, divisionSteps, gcdTables, millerRabinRounds, modularOperation, parseInBase, parseInteger, placeValues } from './workbench.js'
import { egcd } from './math.js'
import { seeded } from './random.js'

// Expected numbers come from Python 3.14 (bin/oct/hex, pow with negative exponents, a hand-written
// extended Euclid and Miller-Rabin) and from OpenSSL's primality test (crypto.checkPrimeSync).

describe('number bases', () => {
  it('parses each base with only its own prefix (Python int(text, base))', () => {
    expect(parseInBase('2026', 10)).toBe(2026n)
    expect(parseInBase('7ea', 16)).toBe(2026n)
    expect(parseInBase('0x7EA', 16)).toBe(2026n)
    expect(parseInBase('0b12', 16)).toBe(2834n) // a hex value starting with the digits 0, b (math.js fromBase strips "0b" here)
    expect(parseInBase('0b111_1110_1010', 2)).toBe(2026n)
    expect(parseInBase('3752', 8)).toBe(2026n)
    expect(() => parseInBase('3852', 8)).toThrow(/"8" is not a octal digit/)
    expect(() => parseInBase('', 10)).toThrow(/Enter a number/)
    expect(() => parseInBase('-5', 10)).toThrow(/non-negative/)
    expect(() => parseInBase('12', 3)).toThrow(/2, 8, 10 or 16/)
    expect(parseInBase((2n ** 128n).toString(16), 16)).toBe(MAX_VALUE)
    expect(() => parseInBase((2n ** 128n + 1n).toString(), 10)).toThrow(/2¹²⁸/)
  })
  it('converts 2026 like Python bin/oct/hex and to big-endian bytes', () => {
    const c = conversions(2026n)
    expect(c).toMatchObject({ binary: '11111101010', octal: '3752', decimal: '2026', hex: '7ea', bytes: ['07', 'ea'], bitLength: 11, byteLength: 2 })
    expect(c.grouped.binary).toBe('111 1110 1010')
    expect(conversions(0n).bytes).toEqual(['00'])
    const steps = divisionSteps(2026n)
    expect(steps.map(row => row.remainder).reverse().join('')).toBe('11111101010')
    expect(placeValues(2026n, 16).map(row => row.contribution)).toEqual([1792n, 224n, 10n])
  })
  it('bounds integer fields to ±2¹²⁸', () => {
    expect(parseInteger('-17', 'a')).toBe(-17n)
    expect(parseInteger('0x10', 'a')).toBe(16n)
    expect(() => parseInteger('1', 'Modulus m', { min: 2n })).toThrow(/at least 2/)
    expect(() => parseInteger((2n ** 129n).toString(), 'a')).toThrow(/2¹²⁸/)
    expect(() => parseInteger('1.5', 'a')).toThrow(/whole number/)
  })
})

describe('modular arithmetic', () => {
  it('matches Python for every operation', () => {
    const value = op => modularOperation(17n, 5n, 26n, op).value
    expect([value('add'), value('sub'), value('mul'), value('pow'), value('div')]).toEqual([22n, 12n, 7n, 23n, 19n])
    expect(modularOperation(17n, 5n, 26n, 'div').inverse).toBe(21n)
    expect(modularOperation(3n, -1n, 7n, 'pow').value).toBe(5n)
    expect(modularOperation(3n, -2n, 7n, 'pow').value).toBe(4n)
    expect(modularOperation(-3n, 5n, 26n, 'add').value).toBe(2n)
    const a = 0xfedcba9876543210fedcba9876543210n, b = 0x0123456789abcdef0123456789abcdefn, m = 2n ** 127n - 1n
    expect(modularOperation(a, b, m, 'add').value).toBe(1n)
    expect(modularOperation(a, b, m, 'sub').value).toBe(167116451310060889873588139007070987298n)
    expect(modularOperation(a, b, m, 'mul').value).toBe(95473989920889085074991373112978965464n)
    expect(modularOperation(a, b, m, 'pow').value).toBe(25474866179845832685338669288218499322n)
    expect(modularOperation(a, b, m, 'div').value).toBe(113921561018797284433026251948604234168n)
  })
  it('reports division and negative powers without an inverse instead of a value', () => {
    const division = modularOperation(17n, 13n, 26n, 'div')
    expect(division.value).toBeNull()
    expect(division.gcd).toBe(13n)
    expect(division.error).toMatch(/gcd\(b, m\) = 13/)
    expect(modularOperation(6n, -1n, 26n, 'pow')).toMatchObject({ value: null, gcd: 2n })
    expect(() => modularOperation(1n, 1n, 1n, 'add')).toThrow(/at least 2/)
  })
})

describe('Euclid and Bézout', () => {
  it('gives Python’s gcd and coefficients', () => {
    const g = gcdTables(1071n, 462n)
    expect(g.gcd).toBe(21n)
    expect([g.x, g.y]).toEqual([-3n, 7n])
    expect(g.euclid.map(row => [row.a, row.b, row.q, row.r])).toEqual([[1071n, 462n, 2n, 147n], [462n, 147n, 3n, 21n], [147n, 21n, 7n, 0n]])
    const inverse = egcd(17n, 3120n)
    expect([inverse.gcd, inverse.x, inverse.y]).toEqual([1n, -367n, 2n])
    expect(gcdTables(240n, 46n)).toMatchObject({ gcd: 2n, x: -9n, y: 47n })
    const negative = gcdTables(-240n, 46n)
    expect(-240n * negative.x + 46n * negative.y).toBe(2n)
  })
})

describe('Miller-Rabin rounds', () => {
  it('match a Python reference on strong pseudoprimes and Carmichael numbers', () => {
    const r561 = millerRabinRounds(561n)
    expect(r561.verdict.prime).toBe(false)
    expect(r561.verdict.witness).toBe(3n) // trial division by 3 decides first (math.js), the rounds illustrate
    expect([r561.s, r561.d]).toEqual([4, 35n])
    expect(r561.rounds[0]).toMatchObject({ base: 2n, sequence: [263n, 166n, 67n, 1n], witness: true, rootOfOne: 67n })
    expect(r561.rounds.find(round => round.base === 13n).sequence).toEqual([208n, 67n, 1n])
    const r2047 = millerRabinRounds(2047n)
    expect(r2047.rounds[0]).toMatchObject({ base: 2n, sequence: [1n], witness: false })
    expect(r2047.rounds[1]).toMatchObject({ base: 3n, sequence: [1565n], witness: true })
    const psp = millerRabinRounds(3215031751n)
    expect(psp.rounds.slice(0, 4).map(round => round.witness)).toEqual([false, false, false, false])
    expect(psp.rounds[4]).toMatchObject({ base: 11n, sequence: [2129160099n], witness: true })
    expect(millerRabinRounds(10n).rounds).toEqual([])
  })
  it('agree with OpenSSL on random odd numbers up to 2¹²⁸', () => {
    const random = seeded(2026)
    for (let i = 0; i < 300; i++) {
      const n = (random.bigBelow(2n ** BigInt(8 + (i % 120))) | 1n) + 6n
      const openssl = checkPrimeSync(n)
      const { verdict, rounds } = millerRabinRounds(n)
      expect(verdict.prime, String(n)).toBe(openssl)
      if (openssl) expect(rounds.every(round => !round.witness), String(n)).toBe(true)
      else if (rounds.length && verdict.rounds) expect(rounds.some(round => round.witness), String(n)).toBe(true)
    }
  })
})
