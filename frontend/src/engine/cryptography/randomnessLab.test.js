import { randomBytes as nodeRandomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { bytesFromValues, draw, explainStep, hiddenClockSeed, outputs, predictNext, recoverClockSeed, recoverSeed, statistics, wordsFromBytes, xorshiftPrevious } from './randomnessLab.js'

// Expected values come from Python 3.14 re-implementations (LCG, middle-square with zfill(8), xorshift32
// (13, 17, 5), ⌊v·256/m⌋ bytes, Shannon entropy, χ² over 16 bins, longest bit run, seed brute force).

const LCG = { generator: 'lcg', seed: 42, samples: 4096, lcgA: 1103515245, lcgC: 12345, lcgM: 2147483648, clockStart: 1767225600, clockWindow: 3600 }
const secure = length => new Uint8Array(nodeRandomBytes(length))

describe('generators', () => {
  it('produce the Python sequences', () => {
    expect(outputs(LCG, 5).values).toEqual([1250496027n, 1116302264n, 1000676753n, 1668674806n, 908095735n])
    expect(hiddenClockSeed(LCG)).toBe(1767225642)
    expect(outputs({ ...LCG, generator: 'time-seeded' }, 3).values).toEqual([1483133723n, 435965112n, 2115824273n])
    expect(outputs({ ...LCG, generator: 'middle-square' }, 4).values).toEqual([17n, 2n, 0n, 0n])
    expect(outputs({ ...LCG, generator: 'middle-square', seed: 1234 }, 3).values).toEqual([5227n, 3215n, 3362n])
    expect(outputs({ ...LCG, generator: 'xorshift' }, 3).values).toEqual([11355432n, 2836018348n, 476557059n])
    expect(outputs({ ...LCG, lcgA: 5, lcgC: 3, lcgM: 16, seed: 7 }, 17).values.map(Number)).toEqual([6, 1, 8, 11, 10, 5, 12, 15, 14, 9, 0, 3, 2, 13, 4, 7, 6])
    expect(Array.from(bytesFromValues([6n, 1n, 8n, 11n], 16n))).toEqual([96, 16, 128, 176])
    expect(Array.from(bytesFromValues([5227n, 3215n, 3362n, 9999n], 10000n))).toEqual([133, 82, 86, 255])
    expect(explainStep(LCG, 42n, 1250496027n)).toBe('(1103515245 × 42 + 12345) mod 2147483648 = 46347652635 mod 2147483648 = 1250496027')
  })

  it('compute the Python statistics of the default LCG bytes', () => {
    const data = draw(LCG)
    const stats = statistics(data.bytes)
    expect(stats.histogram).toEqual([251, 259, 242, 258, 245, 255, 265, 247, 293, 262, 249, 247, 261, 245, 251, 266])
    expect(stats.entropy).toBeCloseTo(7.95513, 5)
    expect(stats.chiSquared).toBeCloseTo(9.078125, 6)
    expect(stats.longestRun).toBe(15)
    expect(data.cycle).toBeNull()
    expect(data.lowBits.slice(0, 6)).toEqual([0, 1, 0, 1, 0, 1])
    const small = draw({ ...LCG, lcgA: 5, lcgC: 3, lcgM: 16, seed: 7 })
    expect(small.cycle).toEqual({ start: 0, period: 16 })
    expect(statistics(small.bytes).entropy).toBe(4)
    expect(draw({ ...LCG, generator: 'middle-square' }).cycle).toEqual({ start: 2, period: 1 })
  })

  it('draw CSPRNG bytes only from the injected source', () => {
    const data = draw({ ...LCG, generator: 'csprng', samples: 64 }, secure)
    expect(data.bytes).toHaveLength(64)
    expect(data.cycle).toBeNull()
    expect(() => draw({ ...LCG, generator: 'csprng' })).toThrow(/secure random/)
    expect(wordsFromBytes(Uint8Array.from([1, 2, 3, 4, 255, 255, 255, 255]))).toEqual([0x01020304n, 0xffffffffn])
    expect(() => draw({ ...LCG, samples: 65537 })).toThrow()
  })
})

describe('attacks', () => {
  it('predict the next five outputs from one observed output', () => {
    const observed = outputs(LCG, 4096).values.at(-1)
    expect(observed).toBe(1931587626n)
    expect(predictNext(LCG, observed)).toEqual([864091675n, 523934648n, 1337363857n, 1594008822n, 1319592183n])
    expect(predictNext({ ...LCG, generator: 'xorshift' }, 1707954804n)).toEqual([1073021717n, 1835693854n, 1388150170n, 1556488381n, 2196264565n])
    expect(predictNext({ ...LCG, generator: 'middle-square' }, 5227n, 2)).toEqual([3215n, 3362n])
  })

  it('recover seeds: algebra for the LCG and xorshift, brute force for middle-square', () => {
    expect(recoverSeed(LCG, [1250496027n, 1116302264n]).seeds).toEqual([42n])
    for (const [state, output] of [[1390851128, 140457736], [4071050724, 2019806537], [647892279, 2837451], [1695753998, 1068374295], [2795742288, 2534434244]]) {
      expect(xorshiftPrevious(output)).toBe(state)
    }
    expect(recoverSeed({ ...LCG, generator: 'xorshift' }, [11355432n, 2836018348n]).seeds).toEqual([42n])
    expect(recoverSeed({ ...LCG, generator: 'middle-square' }, [5227n, 3215n]).seeds).toEqual([723n, 1234n, 5052n])
    expect(recoverSeed({ ...LCG, lcgA: 4, lcgM: 16 }, [3n, 7n])).toMatchObject({ seeds: [], gcd: 4n })
    expect(() => recoverSeed({ ...LCG, generator: 'csprng' }, [1n])).toThrow()
  })

  it('brute-force the clock window in chunks, pausing between them', async () => {
    let pauses = 0
    const pause = async () => { pauses += 1 }
    const found = await recoverClockSeed({ ...LCG, generator: 'time-seeded' }, [1483133723n, 435965112n], { pause })
    expect(found).toEqual({ seed: 1767225642, tried: 43, window: 3600 })
    const late = { ...LCG, generator: 'time-seeded', seed: 86399, clockWindow: 86400 }
    const lateFound = await recoverClockSeed(late, outputs(late, 2).values, { pause, chunk: 8192 })
    expect(lateFound).toEqual({ seed: 1767311999, tried: 86400, window: 86400 })
    expect(pauses).toBe(10)
    const missing = await recoverClockSeed({ ...LCG, clockWindow: 10 }, [1483133723n, 435965112n])
    expect(missing.seed).toBeNull()
    await expect(recoverClockSeed({ ...LCG, clockWindow: 86401 }, [1n, 2n])).rejects.toThrow(/86,400/)
  })
})
