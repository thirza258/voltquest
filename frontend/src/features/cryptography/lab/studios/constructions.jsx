/**
 * Hashing studio tool: constructions (course 30) — RFC 9162 Merkle trees with inclusion proofs, hash
 * commitments, Even–Goldreich–Lempel oblivious transfer with toy RSA and Freivalds' check. Tool
 * interface and result shape: docs/CRYPTOGRAPHY.md §6.1. Everything here is a toy with seeded
 * teaching values.
 */
import { useI18n } from '../../../../i18n/index.jsx'
import { bytesToHex, printable, utf8 } from '../../../../engine/cryptography/bytes.js'
import { seeded } from '../../../../engine/cryptography/random.js'
import {
  SALT_BYTES, bruteForceCommitment, buildTree, commit, eglTransfer, freivaldsDetectionRates, freivaldsExperiment, inclusionProof,
  leafHash, smallValueSpace, verifyInclusion, verifyOpening,
} from '../../../../engine/cryptography/merkle.js'

const MAX_LEAVES = 32, MAX_LEAF_CHARS = 200, MAX_OT_CHARS = 100
const TAMPER_SUFFIX = ' (tampered)'
const short = bytes => bytesToHex(bytes).slice(0, 8)
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : /(s|sh|ch|x)$/.test(word) ? 'es' : 's'}`
const decodeText = bytes => new TextDecoder().decode(bytes)
const leavesText = count => `${count} ${count === 1 ? 'leaf' : 'leaves'}`

/** Leaves are the lines of the text, hashed as UTF-8 without trimming; empty lines are ignored. */
const leafLines = text => String(text ?? '').split('\n').filter(line => line !== '')
const otParts = text => String(text ?? '').split('|')

// ---------------------------------------------------------------------------------------------
// Merkle tree
// ---------------------------------------------------------------------------------------------

function merkleResult(params) {
  const lines = leafLines(params.leaves)
  const n = lines.length
  const data = lines.map(utf8)
  const original = buildTree(data)
  const tamper = params.tamperIndex
  const current = tamper >= 0 ? lines.map((line, i) => (i === tamper ? `${line}${TAMPER_SUFFIX}` : line)) : lines
  const currentData = current.map(utf8)
  const tree = tamper >= 0 ? buildTree(currentData) : original
  const index = params.leafIndex
  const proof = inclusionProof(tree, index)
  const oldProof = inclusionProof(original, index)
  const check = verifyInclusion({ leafIndex: index, treeSize: n, leafHash: leafHash(currentData[index]), proof: proof.map(item => item.hash), root: original.root })
  const height = original.nodes.get(original.rootKey).height
  const changed = new Set(tamper >= 0 ? [...tree.nodes.values()].filter(node => node.start <= tamper && tamper < node.end).map(node => node.key) : [])
  const changedSibling = proof.findIndex(item => changed.has(item.key))
  const nodes = [...tree.nodes.values()].sort((a, b) => b.height - a.height || a.start - b.start)
  const range = node => (node.end - node.start === 1 ? `leaf ${node.start}` : `leaves ${node.start}–${node.end - 1}`)
  const findings = []
  if (tamper < 0) {
    findings.push({ tone: check.ok ? 'good' : 'bad', title: check.ok ? `Leaf ${index} is in the tree: ${plural(proof.length, 'sibling hash')} rebuild the published root` : 'The proof does not verify', detail: `The verifier needs only the leaf, its index, the tree size ${n} and ${proof.length} × 32 = ${proof.length * 32} bytes of proof, not the other ${n - 1} leaves.` })
  } else {
    findings.push({ tone: check.ok ? 'bad' : 'good', title: check.ok ? 'The tampered tree still verified' : `Tampering with leaf ${tamper} breaks the proof for leaf ${index}`, detail: tamper === index
      ? `The leaf now reads "${current[tamper]}", so its hash and every hash above it change. With the same sibling hashes the recomputed root is ${short(check.computed)}…, not the published ${short(original.root)}….`
      : `Every leaf lies under the proven leaf or under one of the proof's siblings. Leaf ${tamper} sits under sibling ${changedSibling + 1}, whose hash changed, so the root recomputed from the server's current proof is ${short(check.computed)}…, not the published ${short(original.root)}…. The old proof would still verify leaf ${index}: a proof only vouches for its own leaf.` })
  }
  findings.push({ tone: 'info', title: 'Domain separation (RFC 9162)', detail: 'Leaves hash as SHA-256(0x00 ‖ data) and interior nodes as SHA-256(0x01 ‖ left ‖ right), so a node can never be passed off as a leaf. Odd sizes split at the largest power of two smaller than the number of leaves.' })
  return {
    summary: tamper >= 0
      ? `Merkle tree of ${leavesText(n)}; leaf ${tamper} was tampered with, so the proof for leaf ${index} ${check.ok ? 'still verifies' : 'no longer verifies against the published root'}.`
      : `Merkle tree of ${leavesText(n)} with root ${short(original.root)}…; the inclusion proof for leaf ${index} has ${plural(proof.length, 'sibling hash')} and ${check.ok ? 'verifies' : 'fails'}.`,
    metrics: [
      { label: 'Leaves', value: n },
      { label: 'Tree height', value: height },
      { label: 'Proof length', value: proof.length, unit: 'hashes' },
      { label: 'Proof size', value: proof.length * 32, unit: 'bytes' },
      { label: 'Proof verifies', value: check.ok ? 'yes' : 'no', tone: tamper >= 0 ? (check.ok ? 'bad' : 'good') : (check.ok ? 'good' : 'bad') },
    ],
    outputs: [
      { label: 'Published Merkle root (SHA-256)', value: bytesToHex(original.root) },
      ...(tamper >= 0 ? [
        { label: `Tampered leaf ${tamper} (" (tampered)" appended)`, value: current[tamper], mono: false, tone: 'bad' },
        { label: 'Root of the tampered tree', value: bytesToHex(tree.root), tone: 'bad' },
      ] : []),
      { label: `Leaf ${index} data`, value: current[index], mono: false },
      { label: `Leaf ${index} hash = SHA-256(0x00 ‖ data)`, value: bytesToHex(leafHash(currentData[index])) },
      { label: 'Root recomputed from the proof', value: bytesToHex(check.computed ?? new Uint8Array(0)), tone: check.ok ? 'good' : 'bad' },
    ],
    tables: [
      { title: 'Nodes, root first (hashes of the current tree)', columns: ['Node', 'Covers', 'Kind', 'Hash'], rows: nodes.map(node => [node.key === tree.rootKey ? 'root' : node.height === 0 ? `L${node.start}` : `N${node.start}-${node.end - 1}`, range(node), node.height === 0 ? 'leaf: SHA-256(0x00 ‖ data)' : 'node: SHA-256(0x01 ‖ left ‖ right)', bytesToHex(node.hash)]), highlight: nodes.map((node, i) => (changed.has(node.key) ? i : -1)).filter(i => i >= 0) },
      { title: `Inclusion proof for leaf ${index} (leaf level first)`, columns: ['Proof hash', 'Covers', 'Side', 'Hash', 'Changed by tampering'], rows: proof.map((item, i) => [`P${i + 1}`, range(item), item.side === 'left' ? 'left of the path' : 'right of the path', bytesToHex(item.hash), bytesToHex(item.hash) === bytesToHex(oldProof[i].hash) ? 'no' : 'yes']) },
    ],
    findings,
    trace: check.steps.map((step, i) => ({
      title: `Level ${i + 1}: P${i + 1} on the ${step.side}`,
      detail: `${step.side === 'left' ? `SHA-256(0x01 ‖ P${i + 1} ‖ r)` : `SHA-256(0x01 ‖ r ‖ P${i + 1})`} = ${bytesToHex(step.result)}${i === check.steps.length - 1 ? `; ${check.ok ? 'equals' : 'differs from'} the published root ${bytesToHex(original.root)}.` : '.'}`,
    })),
    visual: {
      panel: 'merkle', n, index, tamper, ok: check.ok, rootKey: tree.rootKey,
      nodes: nodes.map(node => ({ key: node.key, start: node.start, end: node.end, height: node.height, left: node.left, right: node.right, hash: short(node.hash) })),
      proof: proof.map(item => item.key), changed: [...changed],
    },
  }
}

function MerkleTree({ visual, step }) {
  const { t } = useI18n()
  const { nodes, n, index, tamper, ok, proof, changed, rootKey } = visual
  const byKey = Object.fromEntries(nodes.map(node => [node.key, node]))
  const top = byKey[rootKey].height
  const gap = 48, rowH = 46, boxW = 44, boxH = 20
  const W = Math.max(200, n * gap + 16), H = (top + 1) * rowH + 30
  const position = {}
  const place = key => {
    if (position[key]) return position[key]
    const node = byKey[key]
    const x = node.height === 0 ? 8 + gap * node.start + gap / 2 : (place(node.left).x + place(node.right).x) / 2
    position[key] = { x, y: 14 + (top - node.height) * rowH }
    return position[key]
  }
  nodes.forEach(node => place(node.key))
  const path = nodes.filter(node => node.start <= index && index < node.end).sort((a, b) => a.height - b.height).map(node => node.key)
  const active = step !== null && step !== undefined ? { computed: path[step + 1], sibling: proof[step] } : null
  const changedSet = new Set(changed)
  return <div className="cl-visual">
    <svg className="cl-svg" viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={t('Merkle tree of {n} leaves, root {root}. Inclusion proof for leaf {index}: {count} sibling hashes, {result}.{tampered}', { n, root: byKey[rootKey].hash, index, count: proof.length, result: t(ok ? 'verifies' : 'fails'), tampered: tamper >= 0 ? t(' Leaf {tamper} was tampered with.', { tamper }) : '' })}>
      {nodes.filter(node => node.left).flatMap(node => [node.left, node.right].map(child => {
        const onPath = path.includes(node.key) && path.includes(child)
        return <line key={`${node.key}-${child}`} x1={position[node.key].x} y1={position[node.key].y + boxH / 2} x2={position[child].x} y2={position[child].y - boxH / 2} style={{ stroke: onPath ? 'var(--wb-accent)' : 'var(--wb-border-strong)', strokeWidth: onPath ? 2.5 : 1 }} />
      }))}
      {nodes.map(node => {
        const p = position[node.key]
        const proofIndex = proof.indexOf(node.key)
        const onPath = path.includes(node.key)
        const isChanged = changedSet.has(node.key)
        const isActive = active && (active.computed === node.key || active.sibling === node.key)
        const stroke = isChanged ? 'var(--wb-danger)' : proofIndex >= 0 ? 'var(--wb-warning)' : onPath ? 'var(--wb-accent)' : 'var(--wb-border-strong)'
        return <g key={node.key}>
          <rect x={p.x - boxW / 2} y={p.y - boxH / 2} width={boxW} height={boxH} rx={4} strokeDasharray={proofIndex >= 0 ? '4 2' : undefined} style={{ fill: isActive ? 'var(--wb-accent-soft)' : 'var(--wb-surface)', stroke, strokeWidth: onPath || proofIndex >= 0 || isChanged ? 2 : 1 }} />
          <text x={p.x} y={p.y + 3.5} textAnchor="middle" style={{ fontFamily: 'ui-monospace, monospace', fontSize: 9, fill: 'var(--wb-text)' }}>{node.hash.slice(0, 6)}</text>
          {proofIndex >= 0 && <text x={p.x} y={p.y - boxH / 2 - 3} textAnchor="middle" style={{ fill: 'var(--wb-warning)', fontWeight: 600 }}>{`P${proofIndex + 1}`}</text>}
          {node.key === rootKey && <text x={p.x + boxW / 2 + 4} y={p.y + 4} style={{ fill: ok ? 'var(--wb-success)' : 'var(--wb-danger)', fontWeight: 600 }}>{t(ok ? 'root ✓' : 'root ✗')}</text>}
          {node.height === 0 && <text x={p.x} y={p.y + boxH / 2 + 12} textAnchor="middle" style={{ fill: node.start === index ? 'var(--wb-accent)' : isChanged ? 'var(--wb-danger)' : undefined, fontWeight: node.start === index || isChanged ? 600 : undefined }}>{`${node.start}${node.start === index ? ' ◀' : ''}${isChanged ? ' ✎' : ''}`}</text>}
        </g>
      })}
    </svg>
    <p className="cl-hint">{t('Leaf numbers count from 0. Thick solid boxes: the path from leaf {index} (◀) to the root; dashed boxes P1, P2, …: the proof\'s sibling hashes{tampered}. Boxes show the first hex digits of each hash.', { index, tampered: tamper >= 0 ? t('; red boxes and ✎: hashes changed by tampering with leaf {tamper}', { tamper }) : '' })}</p>
  </div>
}

// ---------------------------------------------------------------------------------------------
// Commitment
// ---------------------------------------------------------------------------------------------

function commitmentResult(params) {
  const value = utf8(params.commitValue)
  const salt = params.salted ? seeded(params.seed).bytes(SALT_BYTES) : null
  const commitment = commit(value, salt)
  const space = smallValueSpace()
  const other = space.find(candidate => candidate !== params.commitValue && candidate.toLowerCase() !== params.commitValue.toLowerCase()) ?? 'tails'
  const otherOpens = verifyOpening(commitment, utf8(other), salt)
  const attack = bruteForceCommitment(commitment, space)
  const leakedSaltAttack = salt ? bruteForceCommitment(commitment, space, { salt }) : null
  const opened = verifyOpening(commitment, value, salt)
  const formula = salt ? 'c = SHA-256(salt ‖ value)' : 'c = SHA-256(value)'
  const findings = [
    { tone: otherOpens ? 'bad' : 'good', title: `Binding: the commitment cannot be opened as "${other}"`, detail: `Recomputing ${formula} with "${other}" gives a different digest; opening to another value would need a SHA-256 collision.` },
    salt
      ? { tone: 'good', title: 'Hiding: the salt defeats the dictionary', detail: `The attacker hashed all ${attack.tries} candidates (heads, tails, yes/no, 0–1000, …) without the ${SALT_BYTES}-byte salt and found no match; guessing the salt too means 2^128 tries.${leakedSaltAttack.found ? ` If the salt leaked before the opening, the same search finds "${leakedSaltAttack.value}" after ${leakedSaltAttack.tries} tries.` : ''}` }
      : attack.found
        ? { tone: 'bad', title: `Not hiding: the attacker found "${attack.value}" after ${plural(attack.tries, 'try').replace('trys', 'tries')}`, detail: 'Without a salt the commitment is a plain hash of the value. When the value comes from a small space such as heads/tails, anyone can hash every candidate and compare: the commitment reveals the value before it is opened.' }
        : { tone: 'warn', title: `Not in the attacker's dictionary of ${attack.tries} values`, detail: 'This value happened to be outside the small value space, but an unsalted hash hides only as much as the value\'s own unpredictability. Use a random salt of at least 128 bits.' },
    { tone: 'info', title: 'Teaching values', detail: 'The salt comes from the lab seed so runs replay; a real commitment takes its salt from a CSPRNG and keeps it secret until the opening.' },
  ]
  return {
    summary: salt
      ? `Committed to "${params.commitValue}" as SHA-256(salt ‖ value) with a ${SALT_BYTES}-byte salt: the opening verifies, and a dictionary attack over ${attack.tries} likely values finds nothing.`
      : `Committed to "${params.commitValue}" as SHA-256(value) without a salt: the opening verifies, but ${attack.found ? `a dictionary attack recovers "${attack.value}" after ${plural(attack.tries, 'try').replace('trys', 'tries')} before any opening` : `the value is only as hidden as it is unpredictable`}.`,
    metrics: [
      { label: 'Opening verifies', value: opened ? 'yes' : 'no', tone: opened ? 'good' : 'bad' },
      { label: `Opens as "${other}"`, value: otherOpens ? 'yes' : 'no', tone: otherOpens ? 'bad' : 'good' },
      { label: 'Attacker recovered the value', value: attack.found ? 'yes' : 'no', tone: attack.found ? 'bad' : 'good' },
      { label: 'Attacker tries', value: attack.tries },
    ],
    outputs: [
      { label: `Commitment ${formula}`, value: bytesToHex(commitment) },
      ...(salt ? [{ label: `Salt (${SALT_BYTES} bytes, teaching value; secret until the opening)`, value: bytesToHex(salt) }] : []),
      { label: 'Opening', value: salt ? `value "${params.commitValue}", salt ${bytesToHex(salt)}` : `value "${params.commitValue}"`, mono: false },
    ],
    tables: [{ title: "The attacker's dictionary search (first candidates)", columns: ['Try', 'Candidate', formula.replace('value', 'candidate').replace('salt', 'salt?'), 'Match'], rows: space.slice(0, Math.min(8, Math.max(attack.found ? attack.tries : 6, 6))).map((candidate, i) => [i + 1, candidate, `${short(commit(utf8(candidate)))}…`, attack.found && i + 1 === attack.tries ? 'yes' : 'no']), highlight: attack.found && attack.tries <= 8 ? [attack.tries - 1] : [] }],
    findings,
    trace: [
      { title: 'Commit: send c', detail: `The committer computes ${formula} = ${bytesToHex(commitment)} and sends only c.` },
      { title: 'Attacker: try likely values', detail: attack.found ? `SHA-256 of each candidate; "${attack.value}" matches after ${attack.tries} tries.` : `${attack.tries} candidates, no match${salt ? ' (the salt is unknown)' : ''}.` },
      { title: `Open: reveal the value${salt ? ' and the salt' : ''}`, detail: `"${params.commitValue}"${salt ? ` and ${bytesToHex(salt)}` : ''}.` },
      { title: `Verify: ${opened ? 'match' : 'mismatch'}`, detail: `The receiver recomputes ${formula} and compares it with c; "${other}" would not match.` },
    ],
    visual: { panel: 'commitment', salted: Boolean(salt), commitment: short(commitment), value: params.commitValue, opened, attack },
  }
}

// ---------------------------------------------------------------------------------------------
// Oblivious transfer (Even–Goldreich–Lempel)
// ---------------------------------------------------------------------------------------------

function otResult(params) {
  const messages = otParts(params.otMessages)
  const choice = params.otChoice
  const run = eglTransfer({ messages: messages.map(utf8), choice, seed: params.seed })
  const { n, e, d, p, q } = run.key
  const received = decodeText(run.received)
  const otherBytes = run.other
  const findings = [
    { tone: received === messages[choice] ? 'good' : 'bad', title: `The receiver learns message ${choice} only`, detail: `c${choice} ⊕ pad(k) = "${received}". Unmasking c${1 - choice} with the same pad gives ${printable(otherBytes)} (hex ${bytesToHex(otherBytes)}): the other message needs k${1 - choice} = (v − x${1 - choice})^d mod N, and only the sender knows d.` },
    { tone: run.consistent.every(Boolean) ? 'good' : 'bad', title: 'The sender cannot tell which message was chosen', detail: `For the v it received, both k0^e + x0 ≡ v and k1^e + x1 ≡ v (mod N). RSA encryption is a permutation, so v = x_b + k^e is uniformly random whichever b the receiver used.` },
    { tone: 'bad', title: 'Toy RSA: no security', detail: `N = ${n} = ${p} × ${q} uses 16-bit primes; trial division factors it at once, after which the receiver computes d and reads both messages. Real oblivious transfer uses 2048-bit RSA or elliptic-curve or lattice constructions, and OT extension for many transfers. These are teaching values — never a real key.` },
    { tone: 'info', title: 'Padding variant', detail: 'The original EGL protocol adds kᵢ to the message modulo N. Here each message is XORed with a SHA-256-derived pad of kᵢ, so messages longer than the toy modulus fit; the message lengths are visible.' },
  ]
  return {
    summary: `Even–Goldreich–Lempel oblivious transfer with toy RSA (N = ${n}): the receiver chose ${choice} and obtained "${received}", cannot read the other message, and the sender's view is consistent with either choice.`,
    metrics: [
      { label: 'Receiver choice', value: choice },
      { label: 'Receiver obtained', value: received === messages[choice] ? `message ${choice}` : 'wrong message', tone: received === messages[choice] ? 'good' : 'bad' },
      { label: 'Other message readable', value: decodeText(otherBytes) === messages[1 - choice] ? 'yes' : 'no', tone: decodeText(otherBytes) === messages[1 - choice] ? 'bad' : 'good' },
      { label: 'Toy modulus N', value: `${n.toString(2).length} bits` },
    ],
    outputs: [
      { label: `Message received by the receiver (choice ${choice})`, value: received, mono: false, tone: 'good' },
      { label: `c${1 - choice} unmasked with the receiver's pad (unreadable)`, value: printable(otherBytes) },
    ],
    tables: [
      { title: 'Protocol messages (what crosses the wire)', columns: ['Step', 'Direction', 'Values'], rows: [
        [1, 'Sender → receiver', `N = ${n}, e = ${e}, x0 = ${run.x[0]}, x1 = ${run.x[1]}`],
        [2, 'Receiver → sender', `v = (x${choice} + k^e) mod N = ${run.v}`],
        [3, 'Sender → receiver', `c0 = m0 ⊕ pad(k0) = ${bytesToHex(run.ciphertexts[0])}; c1 = m1 ⊕ pad(k1) = ${bytesToHex(run.ciphertexts[1])}`],
      ] },
      { title: 'What each party sees (teaching values)', columns: ['Party', 'Knows', 'Does not learn'], rows: [
        ['Sender', `m0 = "${messages[0]}", m1 = "${messages[1]}", p = ${p}, q = ${q}, d = ${d}, x0, x1, v, k0 = ${run.keys[0]}, k1 = ${run.keys[1]}`, 'the choice b: both k0 and k1 explain v'],
        ['Receiver', `b = ${choice}, k = ${run.k}, N, e, x0, x1, v, c0, c1, m${choice} = "${received}"`, `m${1 - choice}: k${1 - choice} needs the private exponent d`],
      ] },
    ],
    findings,
    trace: [
      { title: 'Sender: toy RSA key and two random values', detail: `p = ${p}, q = ${q}, N = ${n}, e = ${e}, d = e⁻¹ mod φ(N) = ${d}; x0 = ${run.x[0]}, x1 = ${run.x[1]} are sent with (N, e).` },
      { title: `Receiver: blind the choice ${choice}`, detail: `Random k = ${run.k}; v = (x${choice} + k^${e}) mod ${n} = ${run.v}.` },
      { title: 'Sender: derive both keys', detail: `k0 = (v − x0)^d mod N = ${run.keys[0]}, k1 = (v − x1)^d mod N = ${run.keys[1]}; one of them equals k, and the sender cannot tell which.` },
      { title: 'Sender: mask both messages', detail: `cᵢ = mᵢ ⊕ SHA-256-pad(kᵢ): c0 = ${bytesToHex(run.ciphertexts[0])}, c1 = ${bytesToHex(run.ciphertexts[1])}.` },
      { title: `Receiver: unmask c${choice}`, detail: `c${choice} ⊕ pad(k) = "${received}"; c${1 - choice} ⊕ pad(k) is noise.` },
    ],
    visual: { panel: 'ot', choice, n: String(n), v: String(run.v), received },
  }
}

// ---------------------------------------------------------------------------------------------
// Freivalds' check
// ---------------------------------------------------------------------------------------------

function freivaldsResult(params, ctx) {
  const run = freivaldsExperiment({ size: params.size, rounds: params.rounds, injectError: params.injectError, seed: params.seed })
  const n = params.size
  const bound = 2 ** -params.rounds
  const vector = v => `(${v.join(', ')})`
  const detections = run.log.filter(entry => !entry.equal).length
  const findings = run.error
    ? [
        { tone: run.detected ? 'good' : 'bad', title: run.detected ? `Error caught in round ${run.firstDetection}; ${detections} of ${params.rounds} rounds caught it` : `The error slipped through all ${params.rounds} rounds`, detail: `C[${run.error.row}][${run.error.col}] is off by ${run.error.delta}. A round catches it exactly when r${run.error.col} = 1, probability 1/2, so ${params.rounds} rounds miss with probability ${bound < 1e-4 ? bound.toExponential(2) : bound} = 2^−${params.rounds}.` },
      ]
    : [{ tone: run.detected ? 'bad' : 'good', title: run.detected ? 'A correct product was rejected' : 'C = A·B passes every round', detail: 'Freivalds never rejects a correct product (perfect completeness); only a wrong C can fail a round.' }]
  findings.push({ tone: 'info', title: `Cost: ${3 * n * n} multiplications per round against ${n ** 3} to recompute`, detail: 'Each round computes B·r, A·(B·r) and C·r, about 3n² operations, against n³ for the product itself. The saving matters for large matrices and for checking work done by someone else (verifiable computation).' })
  const result = {
    summary: run.error
      ? `Freivalds' check of a ${n}×${n} product with one wrong entry: ${run.detected ? `caught in round ${run.firstDetection} (${detections} of ${params.rounds} rounds)` : `missed in all ${params.rounds} rounds`}; a wrong product survives ${params.rounds} rounds with probability at most 2^−${params.rounds}.`
      : `Freivalds' check of a correct ${n}×${n} product: all ${params.rounds} rounds accept, as they always do when C = A·B.`,
    metrics: [
      { label: 'Verdict', value: run.detected ? 'C ≠ A·B detected' : 'accepted', tone: run.error ? (run.detected ? 'good' : 'bad') : (run.detected ? 'bad' : 'good') },
      { label: 'First detecting round', value: run.firstDetection ?? '—' },
      { label: 'Detection probability (wrong C)', value: `≥ 1 − 2^−${params.rounds}` },
      { label: 'Miss probability bound', value: bound < 1e-4 ? bound.toExponential(2) : bound },
      { label: 'Work per round', value: 3 * n * n, unit: 'multiplications' },
    ],
    tables: [{ title: 'Rounds: random r ∈ {0,1}ⁿ, compare A·(B·r) with C·r', columns: ['Round', 'r', 'A·(B·r)', 'C·r', 'Result'], rows: run.log.map((entry, i) => [i + 1, vector(entry.r), vector(entry.ABr), vector(entry.Cr), entry.equal ? 'equal' : 'DIFFERENT: reject']), highlight: run.log.map((entry, i) => (entry.equal ? -1 : i)).filter(i => i >= 0) }],
    findings,
    trace: run.log.map((entry, i) => ({ title: `Round ${i + 1}: r = ${vector(entry.r)} → ${entry.equal ? 'equal' : 'reject'}`, detail: `B·r = ${vector(entry.Br)}, A·(B·r) = ${vector(entry.ABr)}, C·r = ${vector(entry.Cr)}.` })),
    visual: { panel: 'freivalds', A: run.A, B: run.B, C: run.C, error: run.error },
  }
  if (ctx.action === 'estimate') {
    const maxRounds = Math.min(params.rounds, 10)
    const rates = freivaldsDetectionRates({ size: n, seed: params.seed, maxRounds, runs: 1000 })
    result.tables.unshift({ title: 'Detection rate over 1,000 independent runs (same matrices, one wrong entry)', columns: ['Rounds', 'Detected', 'Rate', 'Bound 1 − 2^−rounds'], rows: rates.map(row => [row.rounds, `${row.detected}/${row.runs}`, row.rate.toFixed(3), row.bound.toFixed(4)]) })
    result.bars = { title: 'Detection rate by number of rounds (1,000 runs), with the bound 1 − 2^−rounds', unit: 'detection rate', items: rates.map(row => ({ label: `${row.rounds}`, value: row.rate, tone: row.rate >= row.bound - 0.05 ? 'good' : 'warn' })), reference: rates.map(row => ({ value: row.bound })), referenceLabel: 'Bound 1 − 2^−rounds' }
    result.findings.unshift({ tone: 'info', title: 'The rate follows 1 − 2^−rounds', detail: rates.map(row => `${row.rounds}: ${row.rate.toFixed(3)}`).join(', ') + '.' })
    result.summary += ` Over 1,000 runs: ${rates.map(row => row.rate.toFixed(2)).join(', ')} for 1–${maxRounds} rounds.`
  }
  return result
}

function MatrixGrid({ name, matrix, error }) {
  const { t } = useI18n()
  return <table className="cl-table" style={{ width: 'auto' }}>
    <caption>{t(name)}</caption>
    <tbody>{matrix.map((row, i) => <tr key={i}>{row.map((value, j) => {
      const wrong = error && error.row === i && error.col === j
      return <td key={j} className={wrong ? 'is-changed' : undefined} style={wrong ? { background: 'var(--wb-accent-soft)', fontWeight: 600 } : undefined}>{value}{wrong ? '*' : ''}</td>
    })}</tr>)}</tbody>
  </table>
}

function FlowView({ label, rows }) {
  const { t } = useI18n()
  return <div className="cl-visual cl-flow" role="list" aria-label={t(label)}>
    {rows.map((row, i) => <div key={i} className="cl-flow-row" role="listitem">
      <span>{t(row.left)}</span>
      <span className={`cl-flow-msg ${row.tone ? `is-${row.tone}` : ''}`}>{row.msg}</span>
      <span style={{ textAlign: 'right' }}>{t(row.right)}</span>
    </div>)}
  </div>
}

function ConstructionsView({ result, step }) {
  const { t } = useI18n()
  const visual = result.visual
  if (!visual) return null
  if (visual.panel === 'merkle') return <MerkleTree visual={visual} step={step} />
  if (visual.panel === 'commitment') {
    return <FlowView label="Commitment protocol" rows={[
      { left: 'Committer', msg: t('c = {c}… →', { c: visual.commitment }), right: 'Receiver' },
      { left: 'Attacker', msg: visual.attack.found ? t('dictionary search finds "{value}" ✗', { value: visual.attack.value }) : t('dictionary search: no match ✓'), right: 'before the opening', tone: visual.attack.found ? 'bad' : 'good' },
      { left: 'Committer', msg: t(visual.salted ? 'reveal value and salt →' : 'reveal value →'), right: 'Receiver' },
      { left: 'Receiver', msg: visual.opened ? t('recomputed c matches ✓') : t('mismatch ✗'), right: 'verify', tone: visual.opened ? 'good' : 'bad' },
    ]} />
  }
  if (visual.panel === 'ot') {
    return <FlowView label="Even–Goldreich–Lempel oblivious transfer" rows={[
      { left: 'Sender', msg: t('N = {n}, e, x0, x1 →', { n: visual.n }), right: 'Receiver' },
      { left: 'Sender', msg: t('← v = {v} (hides the choice)', { v: visual.v }), right: 'Receiver' },
      { left: 'Sender', msg: t('c0, c1 →'), right: 'Receiver' },
      { left: 'Sender learns nothing', msg: t('receiver reads message {b} only: "{text}" ✓', { b: visual.choice, text: visual.received }), right: 'Receiver', tone: 'good' },
    ]} />
  }
  return <div className="cl-visual" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }} role="group" aria-label={t('Matrices A, B and the claimed product C{error}', { error: visual.error ? t('; the entry marked * is wrong') : '' })}>
    <MatrixGrid name="A" matrix={visual.A} />
    <MatrixGrid name="B" matrix={visual.B} />
    <MatrixGrid name={visual.error ? 'C (claimed A·B; * marks the injected error)' : 'C = A·B'} matrix={visual.C} error={visual.error} />
  </div>
}

const panel = name => p => p.panel === name

const constructions = {
  params: {
    panel: { type: 'tabs', label: 'Panel', default: 'merkle', options: [{ value: 'merkle', label: 'Merkle tree' }, { value: 'commitment', label: 'Commitment' }, { value: 'ot', label: 'Oblivious transfer' }, { value: 'freivalds', label: 'Freivalds check' }] },
    leaves: { type: 'textarea', label: 'Leaves', default: 'doc-001\ndoc-002\ndoc-003\ndoc-004', rows: 5, maxLength: MAX_LEAVES * (MAX_LEAF_CHARS + 1), required: true, hint: 'One leaf per line (1-32 lines of at most 200 characters); empty lines are ignored', when: panel('merkle') },
    leafIndex: { type: 'number', label: 'Prove leaf', default: 2, min: 0, max: MAX_LEAVES - 1, hint: 'Leaf number, counting from 0', when: panel('merkle') },
    tamperIndex: { type: 'number', label: 'Tamper with leaf', default: -1, min: -1, max: MAX_LEAVES - 1, hint: 'Leaf number counting from 0, −1 for none; " (tampered)" is appended to its text', when: panel('merkle') },
    commitValue: { type: 'text', label: 'Value', default: 'heads', maxLength: 100, required: true, when: panel('commitment') },
    salted: { type: 'checkbox', label: 'Use a salt', default: true, when: panel('commitment') },
    otMessages: { type: 'text', label: 'Sender messages', default: 'left secret|right secret', maxLength: 2 * MAX_OT_CHARS + 1, required: true, wide: true, hint: 'Two messages separated by |', when: panel('ot') },
    otChoice: { type: 'number', label: 'Receiver choice', default: 0, min: 0, max: 1, hint: '0 or 1: the message the receiver wants', when: panel('ot') },
    size: { type: 'number', label: 'Matrix size', default: 3, min: 2, max: 6, when: panel('freivalds') },
    rounds: { type: 'number', label: 'Rounds', default: 10, min: 1, max: 30, when: panel('freivalds') },
    injectError: { type: 'checkbox', label: 'Inject an error', default: true, when: panel('freivalds') },
    seed: { type: 'number', label: 'Seed', default: 12, min: 0, max: 2147483647, when: p => p.panel !== 'merkle' },
  },
  actions: [{ id: 'estimate', label: 'Estimate over 1,000 runs', when: p => p.panel === 'freivalds' && p.injectError }],
  validate(params) {
    if (params.panel === 'merkle') {
      const lines = leafLines(params.leaves)
      if (!lines.length) return 'Enter at least one leaf (one per line).'
      if (lines.length > MAX_LEAVES) return `At most ${MAX_LEAVES} leaves.`
      if (lines.some(line => line.length > MAX_LEAF_CHARS)) return `Each leaf has at most ${MAX_LEAF_CHARS} characters.`
      if (params.leafIndex >= lines.length) return `Prove leaf must be 0-${lines.length - 1} (leaves count from 0).`
      if (params.tamperIndex >= lines.length) return `Tamper with leaf must be −1 or 0-${lines.length - 1}.`
    }
    if (params.panel === 'ot') {
      const parts = otParts(params.otMessages)
      if (parts.length !== 2) return 'Enter exactly two messages separated by one |.'
      if (parts.some(part => !part.length || part.length > MAX_OT_CHARS)) return `Each message has 1-${MAX_OT_CHARS} characters.`
    }
    return null
  },
  explain: [
    'A Merkle tree commits to a list with one 32-byte root. RFC 9162 hashes each leaf as SHA-256(0x00 ‖ data) and each interior node as SHA-256(0x01 ‖ left ‖ right), and splits n leaves at the largest power of two below n. An inclusion proof lists the sibling hashes on the way from a leaf to the root, about log₂ n of them; the verifier rebuilds the root from the leaf and compares. Every other leaf lies under one of those siblings, so changing any leaf changes the root.',
    'A commitment is a sealed envelope: binding (it cannot be opened to another value) and hiding (it reveals nothing before the opening). SHA-256(salt ‖ value) with a random salt is both, under standard assumptions about the hash. Without the salt it is only binding: when the value comes from a small set such as heads or tails, anyone can hash each candidate and compare.',
    'Oblivious transfer lets a receiver obtain one of two messages without the sender learning which, and without learning the other. In Even–Goldreich–Lempel the sender publishes an RSA key and two random values x0, x1; the receiver returns v = x_b + k^e, which looks random whatever b is; the sender derives k0 and k1 from v with its private exponent and masks each message with one of them, and only k_b is known to the receiver. OT is a building block of secure multi-party computation.',
    "Freivalds' check verifies a claimed product C = A·B with random 0/1 vectors: a wrong C fails a round with probability at least 1/2, so k rounds miss it with probability at most 2^−k while costing about 3n² operations each instead of n³. All values here are toys: seeded teaching values, 16-bit RSA primes and small matrices.",
  ],
  formulas: [
    { title: 'RFC 9162 Merkle tree hash', equation: 'MTH({d}) = SHA-256(0x00 ‖ d);  MTH(D[n]) = SHA-256(0x01 ‖ MTH(D[0:k]) ‖ MTH(D[k:n])), k the largest power of 2 < n' },
    { title: 'Hash commitment', equation: 'c = SHA-256(salt ‖ value);  open: reveal (value, salt), check c' },
    { title: 'EGL oblivious transfer', equation: 'v = x_b + kᵉ mod N;  kᵢ = (v − xᵢ)ᵈ mod N;  cᵢ = mᵢ ⊕ pad(kᵢ);  m_b = c_b ⊕ pad(k)' },
    { title: "Freivalds' check", equation: 'accept if A·(B·r) = C·r for r ∈ {0,1}ⁿ;  Pr[accept | C ≠ A·B] ≤ 2^−rounds' },
  ],
  run(params, ctx) {
    if (params.panel === 'commitment') return commitmentResult(params)
    if (params.panel === 'ot') return otResult(params)
    if (params.panel === 'freivalds') return freivaldsResult(params, ctx)
    return merkleResult(params)
  },
  View: ConstructionsView,
}

export const CONSTRUCTIONS = { constructions }
