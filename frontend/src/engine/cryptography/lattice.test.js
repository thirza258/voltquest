import { describe, expect, it } from 'vitest'
import {
  babaiRound, centered, closestVector, decodeBit, det, gaussReduce, hadamardRatio, latticeCoordinates,
  latticePointsInWindow, lweDecrypt, lweFailureSweep, lweKeygen, lweRun, lweSafeError, parseVector, solveLinear,
} from './lattice.js'
import { seeded } from './random.js'

// Reference values computed independently in Python 3 with fractions.Fraction (exact rationals):
// Lagrange–Gauss with μ = ⌊⟨b1,b2⟩/⟨b1,b1⟩ + 1/2⌋, Babai by Cramer's rule with ties rounded up, and
// the closest vector by testing every integer point near the target for lattice membership.
const CASES = [
  {
    b1: [5, 1], b2: [6, 2], target: [7.3, 4.6], det: 4, reduced: [[1, 1], [2, -2]],
    steps: [[1, [5, 1], [1, 1]], [3, [1, 1], [2, -2]]],
    hadamard: [0.352185653582, 1],
    babaiGiven: { coefficients: [-3.25, 3.925], rounded: [-3, 4], point: [9, 5], distance: 1.746424919657 },
    babaiReduced: { coefficients: [5.95, 0.675], rounded: [6, 1], point: [8, 4], distance: 0.921954445729 },
    closest: { point: [8, 4], distance: 0.921954445729 },
  },
  {
    b1: [17, 5], b2: [13, 4], target: [3.5, -2.25], det: 3, reduced: [[1, 1], [1, -2]],
    steps: [[1, [13, 4], [4, 1]], [3, [4, 1], [1, 1]], [3, [1, 1], [1, -2]]],
    hadamard: [0.111566878757, 0.974003746425],
    babaiGiven: { coefficients: [14.416666666666666, -18.583333333333332], rounded: [14, -19], point: [-9, -6], distance: 13.050383136138 },
    babaiReduced: { coefficients: [1.5833333333333333, 1.9166666666666667], rounded: [2, 2], point: [4, -2], distance: 0.559016994375 },
    closest: { point: [4, -2], distance: 0.559016994375 },
  },
  {
    b1: [-7, 12], b2: [5, -9], target: [10.2, 7.9], det: 3, reduced: [[-1, 0], [0, 3]],
    steps: [[-1, [5, -9], [-2, 3]], [-3, [-2, 3], [-1, 0]], [2, [-1, 0], [0, 3]]],
    hadamard: [0.144825432387, 1],
    babaiGiven: { coefficients: [-43.766666666666666, -59.233333333333334], rounded: [-44, -59], point: [13, 3], distance: 5.643580423809 },
    babaiReduced: { coefficients: [-10.2, 2.6333333333333333], rounded: [-10, 3], point: [10, 9], distance: 1.11803398875 },
    closest: { point: [10, 9], distance: 1.11803398875 },
  },
  {
    b1: [20, 3], b2: [19, 3], target: [-12.6, 30.1], det: 3, reduced: [[1, 0], [0, 3]],
    steps: [[1, [19, 3], [1, 0]], [19, [1, 0], [0, 3]]],
    hadamard: [0.087817156238, 1],
    babaiGiven: { coefficients: [-203.23333333333332, 213.26666666666668], rounded: [-203, 213], point: [-13, 30], distance: 0.412310562562 },
    babaiReduced: { coefficients: [-12.6, 10.033333333333333], rounded: [-13, 10], point: [-13, 30], distance: 0.412310562562 },
    closest: { point: [-13, 30], distance: 0.412310562562 },
  },
]

const expectBabai = (actual, expected) => {
  expect(actual.coefficients[0]).toBeCloseTo(expected.coefficients[0], 9)
  expect(actual.coefficients[1]).toBeCloseTo(expected.coefficients[1], 9)
  expect(actual.rounded).toEqual(expected.rounded)
  expect(actual.point).toEqual(expected.point)
  expect(actual.distance).toBeCloseTo(expected.distance, 9)
  expect(actual.distance2).toBeCloseTo(expected.distance ** 2, 9)
}

describe('2-D lattices', () => {
  it.each(CASES.map(item => [`${item.b1} / ${item.b2}`, item]))('basis %s matches the Python reference', (_, item) => {
    expect(det(item.b1, item.b2)).toBe(item.det)
    const reduction = gaussReduce(item.b1, item.b2)
    expect(reduction.basis).toEqual(item.reduced)
    expect(reduction.steps.map(step => [step.mu, step.b1, step.b2])).toEqual(item.steps)
    expect(Math.abs(det(...reduction.basis))).toBe(Math.abs(item.det))
    expect(hadamardRatio(item.b1, item.b2)).toBeCloseTo(item.hadamard[0], 10)
    expect(hadamardRatio(...reduction.basis)).toBeCloseTo(item.hadamard[1], 10)
    expectBabai(babaiRound(item.b1, item.b2, item.target), item.babaiGiven)
    expectBabai(babaiRound(...reduction.basis, item.target), item.babaiReduced)
    const closest = closestVector(item.b1, item.b2, item.target)
    expect(closest.point).toEqual(item.closest.point)
    expect(closest.distance).toBeCloseTo(item.closest.distance, 9)
  })

  it('reports the squared distances of course 26 exactly (3.05 and 0.85)', () => {
    expect(babaiRound([5, 1], [6, 2], [7.3, 4.6]).distance2).toBe(3.05)
    expect(babaiRound([1, 1], [2, -2], [7.3, 4.6]).distance2).toBe(0.85)
    expect(closestVector([5, 1], [6, 2], [7.3, 4.6]).distance2).toBe(0.85)
  })

  it('reduces the Hoffstein–Pipher–Silverman textbook basis exactly', () => {
    // An Introduction to Mathematical Cryptography (2nd ed.), Gaussian lattice reduction example;
    // the reduced basis was recomputed in Python with exact integers.
    const { basis } = gaussReduce([66586820, 65354729], [6513996, 6393464])
    expect(basis).toEqual([[2280, -1001], [-1324, -2376]])
    expect(Math.abs(det(...basis))).toBe(6742604)
  })

  it('parses vectors, rejects dependent bases and finds lattice coordinates', () => {
    expect(parseVector('5,1')).toEqual([5, 1])
    expect(parseVector(' (7.3, -4.6) ')).toEqual([7.3, -4.6])
    expect(() => parseVector('5;1')).toThrow()
    expect(() => parseVector('5.5,1', { integer: true })).toThrow(/whole/)
    expect(() => gaussReduce([2, 4], [1, 2])).toThrow(/dependent/)
    expect(latticeCoordinates([5, 1], [6, 2], [9, 5])).toEqual([-3, 4])
    expect(latticeCoordinates([5, 1], [6, 2], [7, 5])).toBeNull()
  })

  it('lists exactly the lattice points of a window', () => {
    // Lattice of (5,1), (6,2) = {(x, y) : x + y even and x − y ≡ 0 (mod 4)}, checked by brute force.
    const window = { xMin: -6, xMax: 12, yMin: -5, yMax: 9 }
    const { points, truncated } = latticePointsInWindow([5, 1], [6, 2], window)
    const expected = []
    for (let x = window.xMin; x <= window.xMax; x++) {
      for (let y = window.yMin; y <= window.yMax; y++) if ((x + y) % 2 === 0 && (((x - y) % 4) + 4) % 4 === 0) expected.push(`${x},${y}`)
    }
    expect(truncated).toBe(false)
    expect(points.map(p => p.join(',')).sort()).toEqual(expected.sort())
  })
})

describe('toy Regev LWE', () => {
  it('decodes with the q/4 rule and the safe-error bounds computed in Python', () => {
    // Python: largest E with every |e| ≤ E decoding both bits correctly under |centered(d)| < q/4.
    expect([5, 7, 16, 17, 97, 3329].map(lweSafeError)).toEqual([0, 1, 3, 3, 23, 831])
    expect(centered(60, 97)).toBe(-37)
    expect(centered(48, 97)).toBe(48)
    expect(decodeBit(24, 97)).toBe(0)
    expect(decodeBit(25, 97)).toBe(1)
    // Course 26 lesson example: s = (5, 12, 33, 71), q = 97, u = (3, 14, 26, 94), v = 6 decrypts to 1.
    expect(lweDecrypt([5, 12, 33, 71], { u: [3, 14, 26, 94], v: 6 }, 97)).toEqual({ d: 51, centered: -46, bit: 1 })
  })

  it('builds b = A·s + e mod q with errors in [−B, B]', () => {
    const key = lweKeygen({ n: 8, q: 97, m: 16, errorBound: 2, rng: seeded(5) })
    expect(key.A).toHaveLength(16)
    for (let i = 0; i < key.m; i++) {
      // Independent recomputation of the sample: (b_i − ⟨a_i, s⟩) mod q, centered, must equal e_i.
      let sum = 0
      for (let j = 0; j < key.n; j++) sum += key.A[i][j] * key.s[j]
      const residual = ((((key.b[i] - sum) % 97) + 97) % 97)
      const error = residual > 48 ? residual - 97 : residual
      expect(error).toBe(key.e[i])
      expect(Math.abs(error)).toBeLessThanOrEqual(2)
    }
  })

  it('always decrypts when m·B stays within the safe bound', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const run = lweRun({ n: 8, q: 97, m: 16, errorBound: 1, bits: 64, seed, trials: 200 })
      expect(run.guaranteed).toBe(true)
      expect(run.failures).toBe(0)
      expect(run.estimate.failures).toBe(0)
      run.encryptions.forEach((item, i) => {
        expect(item.bit).toBe(run.message[i])
        expect(item.decrypted).toBe(run.message[i])
        expect(lweDecrypt(run.key.s, item, 97).bit).toBe(run.message[i])
        expect(Math.abs(item.noise)).toBeLessThanOrEqual(16)
      })
    }
  })

  it('fails once the accumulated error passes q/4', () => {
    const run = lweRun({ n: 8, q: 97, m: 16, errorBound: 24, bits: 64, seed: 5, trials: 2000 })
    expect(run.guaranteed).toBe(false)
    expect(run.estimate.rate).toBeGreaterThan(0.3)
    // Every failure has an accumulated error beyond the safe bound, as the decryption rule requires.
    expect(run.failures).toBeGreaterThan(0)
    run.encryptions.forEach((item, i) => {
      // Plaintext and decrypted bit are reported separately; a failure means they differ.
      expect(item.bit).toBe(run.message[i])
      expect(item.decrypted).toBe(lweDecrypt(run.key.s, item, 97).bit)
      expect(item.ok).toBe(item.decrypted === item.bit)
      // Every failure has an accumulated error beyond the safe bound, as the decryption rule requires.
      if (!item.ok) expect(Math.abs(item.noise)).toBeGreaterThan(23)
    })
    const sweep = lweFailureSweep({ n: 8, q: 97, m: 16, seed: 5, trials: 400 })
    expect(sweep[0]).toMatchObject({ errorBound: 0, failures: 0 })
    expect(sweep.filter(row => row.guaranteed).every(row => row.failures === 0)).toBe(true)
    expect(sweep.at(-1).rate).toBeGreaterThan(0.3)
  })

  it('recovers the secret by elimination only when there is no error', () => {
    const exact = lweKeygen({ n: 8, q: 97, m: 16, errorBound: 0, rng: seeded(3) })
    const solved = solveLinear(exact.A, exact.b, 97)
    expect(solved.solved && solved.consistent).toBe(true)
    expect(solved.s).toEqual(exact.s)
    const noisy = lweKeygen({ n: 8, q: 97, m: 16, errorBound: 2, rng: seeded(3) })
    const attempt = solveLinear(noisy.A, noisy.b, 97)
    expect(attempt.consistent).toBe(false)
    expect(attempt.s).not.toEqual(noisy.s)
    expect(solveLinear(noisy.A, noisy.b, 96).solved).toBe(false)
  })

  it('rejects parameters outside its bounds', () => {
    expect(() => lweKeygen({ n: 0, q: 97, m: 4, errorBound: 1, rng: seeded(1) })).toThrow()
    expect(() => lweKeygen({ n: 4, q: 97, m: 4, errorBound: 60, rng: seeded(1) })).toThrow()
    expect(() => lweRun({ n: 4, q: 97, m: 4, errorBound: 1, bits: 5000, seed: 1 })).toThrow()
  })
})
