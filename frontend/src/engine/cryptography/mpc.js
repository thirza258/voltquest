/**
 * Secure multi-party computation for the MPC lab (tool `mpc`), semi-honest model:
 * - a private sum/average with additive secret sharing modulo M (2³² by default): shares, the message
 *   log, local sums, reconstruction, each party's view, and what colluding parties learn;
 * - one garbled AND gate (Yao) with point-and-permute, using SHA-256 (sha256.js) as the key derivation
 *   and one-time pad of each row, so the evaluator decrypts exactly one row and holds one label per wire.
 * Teaching code with seeded randomness: no oblivious transfer, no malicious security.
 */
import { mod } from './math.js'
import { concatBytes, xorBytes } from './bytes.js'
import { sha256 } from './sha256.js'

export const MAX_PARTIES = 10
export const MIN_PARTIES = 2
export const MAX_MODULUS_BITS = 128
export const LABEL_BYTES = 16

/**
 * Checks the inputs of the private sum; returns an error string or null. Each value must be an element
 * of Z_M (0 ≤ v < M). A total of M or more is allowed so the lab can show the wrap-around (`sumWraps`).
 */
export function checkSumInputs(inputs, modulus) {
  if (inputs.length < MIN_PARTIES || inputs.length > MAX_PARTIES) return `Give ${MIN_PARTIES}-${MAX_PARTIES} values, one per party.`
  if (modulus < 2n || modulus > 1n << BigInt(MAX_MODULUS_BITS)) return `The share modulus must be 2…2^${MAX_MODULUS_BITS}.`
  for (const value of inputs) {
    if (value < 0n) return 'Values must not be negative.'
    if (value >= modulus) return `Each value must be below the share modulus ${modulus}.`
  }
  return null
}

/** Whether the true total reaches the modulus, so the reconstructed sum is total mod M (wrong). */
export const sumWraps = (inputs, modulus) => inputs.reduce((sum, value) => sum + value, 0n) >= modulus

/**
 * Private sum by additive secret sharing. Party i draws n − 1 uniform shares s_(i,j) (j ≠ i) and keeps
 * s_(i,i) = v_i − Σ_(j≠i) s_(i,j) mod M, so Σ_j s_(i,j) ≡ v_i. Party j adds what it holds into a local
 * sum S_j = Σ_i s_(i,j) mod M and broadcasts it; Σ_j S_j ≡ Σ_i v_i (mod M).
 */
export function privateSum({ inputs, modulus, rng }) {
  const n = inputs.length
  const shares = inputs.map((value, i) => {
    const row = Array(n).fill(0n)
    let drawn = 0n
    for (let j = 0; j < n; j++) {
      if (j === i) continue
      row[j] = rng.bigBelow(modulus)
      drawn += row[j]
    }
    row[i] = mod(value - drawn, modulus)
    return row
  })
  const messages = []
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) messages.push({ phase: 'share', from: i, to: j, value: shares[i][j] })
  const localSums = Array.from({ length: n }, (_, j) => mod(shares.reduce((sum, row) => sum + row[j], 0n), modulus))
  for (let j = 0; j < n; j++) messages.push({ phase: 'broadcast', from: j, to: null, value: localSums[j] })
  const total = mod(localSums.reduce((sum, value) => sum + value, 0n), modulus)
  const views = inputs.map((input, j) => ({
    party: j,
    input,
    kept: shares[j][j],
    sent: shares[j].map((value, k) => ({ to: k, value })).filter(item => item.to !== j),
    received: shares.map((row, i) => ({ from: i, value: row[j] })).filter(item => item.from !== j),
    localSum: localSums[j],
    broadcasts: localSums,
    total,
  }))
  return { parties: n, modulus, inputs, shares, messages, localSums, total, views }
}

/** Exact average numerator/denominator as a decimal string with `digits` decimals (rounded half up). */
export function formatRatio(numerator, denominator, digits = 2) {
  const scale = 10n ** BigInt(digits)
  const scaled = (numerator * scale * 2n + denominator) / (2n * denominator)
  const whole = scaled / scale
  const fraction = (scaled % scale).toString().padStart(digits, '0')
  return digits ? `${whole}.${fraction}` : `${whole}`
}

/**
 * What a coalition learns. The colluders pool their views: their own inputs, every share they received
 * and the output. Shares of an honest party held by the coalition miss at least that party's own share,
 * so they are uniformly random; but output − own inputs = the sum of the honest parties' inputs, which
 * is one input exactly when a single honest party remains.
 */
export function collusion({ inputs, shares, total }, colluders) {
  const set = new Set(colluders)
  const honest = inputs.map((_, i) => i).filter(i => !set.has(i))
  const known = colluders.reduce((sum, i) => sum + inputs[i], 0n)
  const learnedSum = total - known
  const sharesHeld = honest.map(party => ({ party, held: colluders.map(c => ({ holder: c, value: shares[party][c] })), missing: inputs.length - colluders.length }))
  return { colluders, honest, learnedSum, sharesHeld, revealed: honest.length === 1 ? { party: honest[0], value: learnedSum } : null }
}

/** Random wire labels and permute bits for a gate with wires a, b and out. */
export function garblingKeys(rng) {
  const pair = () => [rng.bytes(LABEL_BYTES), rng.bytes(LABEL_BYTES)]
  return { labels: { a: pair(), b: pair(), out: pair() }, permute: { a: rng.int(2), b: rng.int(2), out: rng.int(2) } }
}

/** One-time pad of a row: the first 17 bytes of SHA-256(labelA ‖ labelB ‖ gate ‖ row). */
export function rowPad(labelA, labelB, gate, row) {
  return sha256(concatBytes(labelA, labelB, Uint8Array.of(gate, row))).slice(0, LABEL_BYTES + 1)
}

/**
 * Garbles AND with point-and-permute. The colour (select bit) of label W_w^v is v ⊕ π_w; the row for
 * inputs (v_a, v_b) sits at index 2·colour_a + colour_b and holds (W_out^(v_a∧v_b) ‖ colour_out) XOR its
 * pad. Rows are therefore ordered by random colours, not by input values.
 */
export function garbleAnd({ labels, permute }, gate = 1) {
  const rows = Array(4)
  for (const va of [0, 1]) {
    for (const vb of [0, 1]) {
      const row = 2 * (va ^ permute.a) + (vb ^ permute.b)
      const out = va & vb
      const plaintext = concatBytes(labels.out[out], Uint8Array.of(out ^ permute.out))
      rows[row] = { row, va, vb, out, ciphertext: xorBytes(plaintext, rowPad(labels.a[va], labels.b[vb], gate, row)) }
    }
  }
  return { gate, table: rows.map(item => item.ciphertext), rows }
}

/** A wire label with its colour, as handed to the evaluator. */
export const heldLabel = (keys, wire, value) => ({ label: keys.labels[wire][value], color: value ^ keys.permute[wire] })

/** Evaluator: decrypts the one row its colours point to and gets one output label with its colour. */
export function evaluateGarbled({ table, gate }, heldA, heldB) {
  const row = 2 * heldA.color + heldB.color
  const plaintext = xorBytes(table[row], rowPad(heldA.label, heldB.label, gate, row))
  return { row, label: plaintext.slice(0, LABEL_BYTES), color: plaintext[LABEL_BYTES] }
}

const sameBytes = (x, y) => x.length === y.length && x.every((byte, i) => byte === y[i])

/**
 * Full garbled AND run for inputs a (garbler) and b (evaluator; its label would come by oblivious
 * transfer). Returns the garbler's keys, the table, the evaluator's view (one label per wire), the
 * decoded output and what the other three rows give under the evaluator's labels (no valid label).
 */
export function garbledAnd({ a, b, rng, gate = 1 }) {
  if (![0, 1].includes(a) || ![0, 1].includes(b)) throw new Error('Inputs are bits: 0 or 1.')
  const keys = garblingKeys(rng)
  const garbled = garbleAnd(keys, gate)
  const heldA = heldLabel(keys, 'a', a)
  const heldB = heldLabel(keys, 'b', b)
  const result = evaluateGarbled(garbled, heldA, heldB)
  const output = result.color ^ keys.permute.out
  const validLabel = sameBytes(result.label, keys.labels.out[a & b])
  const otherRows = [0, 1, 2, 3].filter(row => row !== result.row).map(row => {
    const bytes = xorBytes(garbled.table[row], rowPad(heldA.label, heldB.label, gate, row))
    const label = bytes.slice(0, LABEL_BYTES)
    return { row, bytes, matchesLabel: keys.labels.out.some(candidate => sameBytes(candidate, label)) }
  })
  const view = { a: heldA, b: heldB, table: garbled.table, row: result.row, out: { label: result.label, color: result.color }, decode: keys.permute.out }
  return { a, b, keys, garbled, view, result, output, expected: a & b, validLabel, otherRows }
}

/** Evaluates the gate on all four inputs with the same garbling (a correctness check). */
export function truthTable(keys, gate = 1) {
  const garbled = garbleAnd(keys, gate)
  return [[0, 0], [0, 1], [1, 0], [1, 1]].map(([a, b]) => {
    const result = evaluateGarbled(garbled, heldLabel(keys, 'a', a), heldLabel(keys, 'b', b))
    return { a, b, row: result.row, output: result.color ^ keys.permute.out, validLabel: sameBytes(result.label, keys.labels.out[a & b]) }
  })
}
