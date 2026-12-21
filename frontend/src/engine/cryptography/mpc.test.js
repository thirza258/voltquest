import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { bytesToHex, hexToBytes } from './bytes.js'
import { seeded } from './random.js'
import { checkSumInputs, collusion, evaluateGarbled, formatRatio, garbleAnd, garbledAnd, heldLabel, privateSum, rowPad, sumWraps, truthTable } from './mpc.js'

// Expected values computed independently in Python 3 (integer arithmetic mod 2^32, hashlib.sha256).
const M = 1n << 32n

/** A generator that returns fixed values, to replay the Python computation exactly. */
const fixed = ({ big = [], bytes = [], ints = [] }) => ({
  bigBelow: () => big.shift(),
  bytes: () => hexToBytes(bytes.shift()),
  int: () => ints.shift(),
})

describe('additive secret sharing (private sum)', () => {
  it('splits, sums locally and reconstructs (Python: fixed draws)', () => {
    const rng = fixed({ big: [4000000000n, 123456789n, 3000000000n, 999n, 17n, 4294967295n] })
    const run = privateSum({ inputs: [82000n, 95000n, 71000n], modulus: M, rng })
    expect(run.shares).toEqual([[171592507n, 4000000000n, 123456789n], [3000000000n, 1295061297n, 999n], [17n, 4294967295n, 70984n]])
    expect(run.localSums).toEqual([3171592524n, 1000094000n, 123528772n])
    expect(run.total).toBe(248000n)
    expect(formatRatio(run.total, 3n)).toBe('82666.67')
    expect(run.messages.filter(item => item.phase === 'share')).toHaveLength(6)
    expect(run.messages.filter(item => item.phase === 'broadcast')).toHaveLength(3)
    // Party 1 (index 0) sees its input, the shares sent to it and the broadcast sums only.
    expect(run.views[0].received).toEqual([{ from: 1, value: 3000000000n }, { from: 2, value: 17n }])
  })
  it('reconstructs any inputs with seeded shares and every share row sums to its input', () => {
    const inputs = [5n, 0n, 429496729n, 1234567n, 99n]
    const run = privateSum({ inputs, modulus: M, rng: seeded(4) })
    expect(run.total).toBe(inputs.reduce((sum, value) => sum + value, 0n))
    run.shares.forEach((row, i) => expect(row.reduce((sum, value) => sum + value, 0n) % M).toBe(inputs[i]))
  })
  it('lets two colluders of three recover the third input from the output', () => {
    const run = privateSum({ inputs: [82000n, 95000n, 71000n], modulus: M, rng: seeded(4) })
    const result = collusion(run, [0, 1])
    expect(result.revealed).toEqual({ party: 2, value: 71000n })
    // With four parties, two colluders learn only the sum of the other two inputs.
    const four = privateSum({ inputs: [82000n, 95000n, 71000n, 60000n], modulus: M, rng: seeded(4) })
    const pair = collusion(four, [0, 1])
    expect(pair.revealed).toBeNull()
    expect(pair.learnedSum).toBe(131000n)
  })
  it('checks the inputs and shows a total that wraps around a small modulus (Python: 249000 mod 131072 = 117928)', () => {
    expect(checkSumInputs([82000n, 95000n, 71000n], M)).toBeNull()
    expect(checkSumInputs([M, 1n, 1n], M)).toMatch(/below the share modulus/)
    expect(checkSumInputs([1n], M)).toMatch(/2-10/)
    expect(checkSumInputs([1n, -1n], M)).toMatch(/negative/)
    const inputs = [82000n, 95000n, 72000n]
    expect(checkSumInputs(inputs, 131072n)).toBeNull()
    expect(sumWraps(inputs, 131072n)).toBe(true)
    expect(sumWraps(inputs, M)).toBe(false)
    expect(privateSum({ inputs, modulus: 131072n, rng: seeded(4) }).total).toBe(117928n)
    expect(privateSum({ inputs, modulus: M, rng: seeded(4) }).total).toBe(249000n)
  })
})

describe('garbled AND gate with point-and-permute', () => {
  const KEYS = {
    bytes: ['00112233445566778899aabbccddeeff', '0f1e2d3c4b5a69788796a5b4c3d2e1f0', 'ffeeddccbbaa99887766554433221100', 'a0a1a2a3a4a5a6a7a8a9aaabacadaeaf', '5555555555555555aaaaaaaaaaaaaaaa', '1234567890abcdef1234567890abcdef'],
    ints: [1, 0, 1],
  }
  const keysFrom = () => {
    const rng = fixed({ bytes: [...KEYS.bytes], ints: [...KEYS.ints] })
    const pair = () => [rng.bytes(), rng.bytes()]
    return { labels: { a: pair(), b: pair(), out: pair() }, permute: { a: rng.int(), b: rng.int(), out: rng.int() } }
  }
  it('derives row pads with SHA-256 (Python hashlib and Node crypto agree)', () => {
    const keys = keysFrom()
    const pad = rowPad(keys.labels.a[0], keys.labels.b[0], 1, 2)
    expect(bytesToHex(pad)).toBe('fe7eb78f945ca371af81dc34e32ec44426')
    const node = createHash('sha256').update(Buffer.concat([Buffer.from(keys.labels.a[0]), Buffer.from(keys.labels.b[0]), Buffer.from([1, 2])])).digest('hex')
    expect(bytesToHex(pad)).toBe(node.slice(0, 34))
  })
  it('produces the garbled table of the Python reference', () => {
    const garbled = garbleAnd(keysFrom(), 1)
    expect(garbled.table.map(bytesToHex)).toEqual([
      '20946bebc959af8f17f47027a2349700d5', 'edd6200872019e550f66b54032816586a0',
      'ab2be2dac109f624052b769e49846eee27', '2a7086c4228a05e2a89f4dd8f891995873',
    ])
    const result = evaluateGarbled(garbled, heldLabel(keysFrom(), 'a', 1), heldLabel(keysFrom(), 'b', 1))
    expect(bytesToHex(result.label)).toBe('1234567890abcdef1234567890abcdef')
  })
  it('evaluates AND correctly for all four inputs, decrypting one row each', () => {
    for (const seed of [1, 4, 99]) {
      const rows = truthTable(garbledAnd({ a: 0, b: 0, rng: seeded(seed) }).keys)
      expect(rows.map(row => row.output)).toEqual([0, 0, 0, 1])
      expect(rows.every(row => row.validLabel)).toBe(true)
      expect(new Set(rows.map(row => row.row)).size).toBe(4)
    }
    for (const [a, b] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
      const run = garbledAnd({ a, b, rng: seeded(4) })
      expect(run.output).toBe(a & b)
      expect(run.validLabel).toBe(true)
      // The evaluator's labels open no other row: they give bytes that are not a wire label.
      expect(run.otherRows.every(row => !row.matchesLabel)).toBe(true)
    }
  })
})
