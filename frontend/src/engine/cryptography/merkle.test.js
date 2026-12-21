import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { bytesToHex, hexToBytes, utf8 } from './bytes.js'
import { modPow } from './math.js'
import {
  SALT_BYTES, bruteForceCommitment, buildTree, commit, eglTransfer, freivaldsDetectionRates, freivaldsExperiment,
  inclusionProof, leafHash, otPad, smallValueSpace, splitPoint, tamperBytes, toyRsaKey, verifyInclusion, verifyOpening,
} from './merkle.js'
import { seeded } from './random.js'

// Independent RFC 9162 §2.1 reference built on Node's OpenSSL SHA-256.
const H = (...parts) => {
  const hash = createHash('sha256')
  for (const part of parts) hash.update(part)
  return hash.digest()
}
const B = bytes => Buffer.from(bytes)
const refLeaf = data => H(Buffer.of(0), B(data))
const refNode = (left, right) => H(Buffer.of(1), left, right)
const refSplit = n => 2 ** Math.ceil(Math.log2(n) - 1)
const MTH = leaves => {
  if (!leaves.length) return H(Buffer.alloc(0))
  if (leaves.length === 1) return refLeaf(leaves[0])
  const k = refSplit(leaves.length)
  return refNode(MTH(leaves.slice(0, k)), MTH(leaves.slice(k)))
}
const PATH = (m, leaves) => {
  if (leaves.length === 1) return []
  const k = refSplit(leaves.length)
  return m < k ? [...PATH(m, leaves.slice(0, k)), MTH(leaves.slice(k))] : [...PATH(m - k, leaves.slice(k)), MTH(leaves.slice(0, k))]
}
const hex = bytesToHex

// The eight leaves of the Certificate Transparency (RFC 6962) reference test data, with the roots for
// the first 1-8 leaves and four inclusion proofs; recomputed in Python with hashlib.
const CT_LEAVES = ['', '00', '10', '2021', '3031', '40414243', '5051525354555657', '606162636465666768696a6b6c6d6e6f'].map(hexToBytes)
const CT_ROOTS = [
  '6e340b9cffb37a989ca544e6bb780a2c78901d3fb33738768511a30617afa01d',
  'fac54203e7cc696cf0dfcb42c92a1d9dbaf70ad9e621f4bd8d98662f00e3c125',
  'aeb6bcfe274b70a14fb067a5e5578264db0fa9b51af5e0ba159158f329e06e77',
  'd37ee418976dd95753c1c73862b9398fa2a2cf9b4ff0fdfe8b30cd95209614b7',
  '4e3bbb1f7b478dcfe71fb631631519a3bca12c9aefca1612bfce4c13a86264d4',
  '76e67dadbcdf1e10e1b74ddc608abd2f98dfb16fbce75277b5232a127f2087ef',
  'ddb89be403809e325750d3d263cd78929c2942b7942a34b77e122c9594a74c8c',
  '5dc9da79a70659a9ad559cb701ded9a2ab9d823aad2f4960cfe370eff4604328',
]
const CT_PATHS = [
  { index: 0, size: 8, path: ['96a296d224f285c67bee93c30f8a309157f0daa35dc5b87e410b78630a09cfc7', '5f083f0a1a33ca076a95279832580db3e0ef4584bdff1f54c8a360f50de3031e', '6b47aaf29ee3c2af9af889bc1fb9254dabd31177f16232dd6aab035ca39bf6e4'] },
  { index: 5, size: 8, path: ['bc1a0643b12e4d2d7c77918f44e0f4f79a838b6cf9ec5b5c283e1f4d88599e6b', 'ca854ea128ed050b41b35ffc1b87b8eb2bde461e9e3b5596ece6b9d5975a0ae0', 'd37ee418976dd95753c1c73862b9398fa2a2cf9b4ff0fdfe8b30cd95209614b7'] },
  { index: 2, size: 3, path: ['fac54203e7cc696cf0dfcb42c92a1d9dbaf70ad9e621f4bd8d98662f00e3c125'] },
  { index: 1, size: 5, path: ['6e340b9cffb37a989ca544e6bb780a2c78901d3fb33738768511a30617afa01d', '5f083f0a1a33ca076a95279832580db3e0ef4584bdff1f54c8a360f50de3031e', 'bc1a0643b12e4d2d7c77918f44e0f4f79a838b6cf9ec5b5c283e1f4d88599e6b'] },
]

describe('Merkle trees (RFC 9162 §2.1)', () => {
  it('uses the largest power of two below n as the split', () => {
    expect([2, 3, 4, 5, 7, 8, 9, 32, 33].map(splitPoint)).toEqual([1, 2, 2, 4, 4, 4, 8, 16, 32])
  })

  it('matches the Certificate Transparency reference roots and proofs', () => {
    for (let n = 1; n <= 8; n++) expect(hex(buildTree(CT_LEAVES.slice(0, n)).root), `${n} leaves`).toBe(CT_ROOTS[n - 1])
    for (const { index, size, path } of CT_PATHS) {
      const tree = buildTree(CT_LEAVES.slice(0, size))
      expect(inclusionProof(tree, index).map(item => hex(item.hash))).toEqual(path)
    }
    expect(hex(buildTree([]).root)).toBe(createHash('sha256').digest('hex'))
  })

  it('has the RFC 9162 structure for 1-7 leaves', () => {
    const data = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(utf8)
    const L = data.map(refLeaf)
    const expected = [
      L[0],
      refNode(L[0], L[1]),
      refNode(refNode(L[0], L[1]), L[2]),
      refNode(refNode(L[0], L[1]), refNode(L[2], L[3])),
      refNode(refNode(refNode(L[0], L[1]), refNode(L[2], L[3])), L[4]),
      refNode(refNode(refNode(L[0], L[1]), refNode(L[2], L[3])), refNode(L[4], L[5])),
      refNode(refNode(refNode(L[0], L[1]), refNode(L[2], L[3])), refNode(refNode(L[4], L[5]), L[6])),
    ]
    for (let n = 1; n <= 7; n++) {
      const tree = buildTree(data.slice(0, n))
      expect(hex(tree.root), `${n} leaves`).toBe(expected[n - 1].toString('hex'))
      expect(hex(tree.root)).toBe(MTH(data.slice(0, n)).toString('hex'))
      expect(hex(leafHash(data[0]))).toBe(L[0].toString('hex'))
    }
  })

  it('produces and verifies every inclusion proof for 1-33 leaves', () => {
    for (let n = 1; n <= 33; n++) {
      const data = Array.from({ length: n }, (_, i) => utf8(`leaf ${i}`))
      const tree = buildTree(data)
      for (let m = 0; m < n; m++) {
        const proof = inclusionProof(tree, m)
        expect(proof.map(item => hex(item.hash))).toEqual(PATH(m, data).map(item => item.toString('hex')))
        const check = verifyInclusion({ leafIndex: m, treeSize: n, leafHash: leafHash(data[m]), proof: proof.map(item => item.hash), root: tree.root })
        expect(check.ok, `${m} of ${n}`).toBe(true)
        expect(verifyInclusion({ leafIndex: m, treeSize: n, leafHash: leafHash(tamperBytes(data[m])), proof: proof.map(item => item.hash), root: tree.root }).ok).toBe(false)
        if (proof.length) expect(verifyInclusion({ leafIndex: m, treeSize: n, leafHash: leafHash(data[m]), proof: proof.slice(1).map(item => item.hash), root: tree.root }).ok).toBe(false)
      }
    }
  })

  it('fails the proof whichever leaf is tampered with', () => {
    const data = Array.from({ length: 7 }, (_, i) => utf8(`tx ${i}`))
    const trusted = buildTree(data).root
    for (let tamper = 0; tamper < 7; tamper++) {
      const changed = data.map((item, i) => (i === tamper ? tamperBytes(item) : item))
      const tree = buildTree(changed)
      for (let m = 0; m < 7; m++) {
        const proof = inclusionProof(tree, m).map(item => item.hash)
        expect(verifyInclusion({ leafIndex: m, treeSize: 7, leafHash: leafHash(changed[m]), proof, root: trusted }).ok).toBe(false)
      }
    }
    expect(hex(tamperBytes(utf8('pays 7')))).toBe(hex(utf8('pays 6')))
  })
})

describe('hash commitments', () => {
  it('match Node SHA-256 with and without a salt', () => {
    const salt = seeded(12).bytes(SALT_BYTES)
    expect(hex(commit(utf8('heads'), salt))).toBe(H(B(salt), Buffer.from('heads')).toString('hex'))
    expect(hex(commit(utf8('heads')))).toBe(H(Buffer.from('heads')).toString('hex'))
    expect(verifyOpening(commit(utf8('heads'), salt), utf8('heads'), salt)).toBe(true)
    expect(verifyOpening(commit(utf8('heads'), salt), utf8('tails'), salt)).toBe(false)
  })

  it('are brute-forced over a small value space only without a salt', () => {
    const space = smallValueSpace()
    expect(space).toContain('tails')
    expect(bruteForceCommitment(commit(utf8('tails')), space)).toEqual({ found: true, value: 'tails', tries: space.indexOf('tails') + 1 })
    const salt = seeded(3).bytes(SALT_BYTES)
    expect(bruteForceCommitment(commit(utf8('tails'), salt), space)).toMatchObject({ found: false, tries: space.length })
  })
})

describe('Even–Goldreich–Lempel oblivious transfer', () => {
  it('uses a valid toy RSA key', () => {
    const key = toyRsaKey(seeded(12))
    expect(key.p).not.toBe(key.q)
    expect((key.e * key.d) % key.phi).toBe(1n)
    for (const m of [2n, 12345n, key.n - 2n]) expect(modPow(modPow(m, key.e, key.n), key.d, key.n)).toBe(m)
  })

  it('delivers exactly the chosen message', () => {
    const messages = ['left secret', 'right secret'].map(utf8)
    for (let seed = 1; seed <= 25; seed++) {
      for (const choice of [0, 1]) {
        const run = eglTransfer({ messages, choice, seed })
        const { n, e, d } = run.key
        // Recomputed with plain BigInt square-and-multiply, independent of math.js.
        const pow = (base, exp) => { let r = 1n, b = base % n, x = exp; while (x > 0n) { if (x & 1n) r = (r * b) % n; b = (b * b) % n; x >>= 1n } return r }
        expect(run.v).toBe((run.x[choice] + pow(run.k, e)) % n)
        expect(run.keys[choice]).toBe(run.k)
        expect(run.keys[1 - choice]).toBe(pow(((run.v - run.x[1 - choice]) % n + n) % n, d))
        expect(run.keys[1 - choice]).not.toBe(run.k)
        expect(run.consistent).toEqual([true, true])
        expect(Buffer.from(run.received).toString()).toBe(choice ? 'right secret' : 'left secret')
        expect(hex(run.other)).not.toBe(hex(messages[1 - choice]))
      }
    }
  })

  it('derives pads as SHA-256(I2OSP(k) ‖ counter)', () => {
    const n = 3233n
    const pad = otPad(1234n, n, 40)
    const block = counter => H(Buffer.from('04d2', 'hex'), Buffer.from([0, 0, 0, counter]))
    expect(hex(pad)).toBe(Buffer.concat([block(0), block(1)]).subarray(0, 40).toString('hex'))
  })
})

describe("Freivalds' check", () => {
  it('computes C = A·B and never rejects a correct product', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const run = freivaldsExperiment({ size: 4, rounds: 10, injectError: false, seed })
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        let sum = 0
        for (let k = 0; k < 4; k++) sum += run.A[i][k] * run.B[k][j]
        expect(run.C[i][j]).toBe(sum)
      }
      expect(run.detected).toBe(false)
    }
  })

  it('detects an injected error with probability at least 1 − 2^−rounds over seeds', () => {
    const seeds = 3000
    for (const rounds of [1, 2, 3, 5]) {
      let detected = 0
      for (let seed = 1; seed <= seeds; seed++) if (freivaldsExperiment({ size: 3, rounds, injectError: true, seed }).detected) detected += 1
      const bound = 1 - 2 ** -rounds
      const sigma = Math.sqrt((bound * (1 - bound)) / seeds)
      expect(detected / seeds, `${rounds} rounds`).toBeGreaterThanOrEqual(bound - 4 * sigma)
    }
    const rates = freivaldsDetectionRates({ size: 3, seed: 12, maxRounds: 4, runs: 2000 })
    expect(rates.map(row => row.rounds)).toEqual([1, 2, 3, 4])
    for (const row of rates) expect(row.rate).toBeGreaterThanOrEqual(row.bound - 4 * Math.sqrt((row.bound * (1 - row.bound)) / 2000))
  })
})
