/**
 * Studio G — Post-Quantum Studio: pq-compare (course 25), lattice (course 26) and pqc-algorithms
 * (course 27). Tool interface and result shape: docs/CRYPTOGRAPHY.md §6.1. @noble/post-quantum is
 * loaded on demand inside pqc-algorithms only.
 */
import { useI18n } from '../../../../i18n/index.jsx'
import { bytesToHex, utf8 } from '../../../../engine/cryptography/bytes.js'
import { SIZES } from '../../../../engine/cryptography/sizes.js'
import { BASELINE, HYBRID_LABEL, NIST_IR_8547, RESOURCE_ESTIMATES, THREATS, compareSizes, groverCost, hybridCombine, hybridIkm, hybridInfo, median, mosca, sizeRows } from '../../../../engine/cryptography/pq.js'
import {
  babaiRound, closestVector, det, gaussReduce, hadamardRatio, latticePointsInWindow, lweFailureSweep, lweRun, norm, parseVector, solveLinear,
} from '../../../../engine/cryptography/lattice.js'

const round = (value, digits = 3) => Number(Number(value).toFixed(digits))
const vec = v => `(${v.map(x => round(x, 4)).join(', ')})`
const hexPreview = (bytes, keep = 24) => (bytes.length <= keep + 8 ? bytesToHex(bytes) : `${bytesToHex(bytes.subarray(0, keep))}…${bytesToHex(bytes.subarray(bytes.length - 8))} (${bytes.length} bytes)`)
const now = () => globalThis.performance?.now?.() ?? Date.now()
const tone = good => (good ? 'good' : 'bad')
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`
const BYTES = n => n.toLocaleString('en-US')

// =============================================================================================
// pq-compare — Classical vs post-quantum (course 25), model
// =============================================================================================

function sizesResult(family) {
  const rows = sizeRows(family)
  const base = rows.find(row => row.algorithm === BASELINE[family])
  const focus = rows.find(row => row.algorithm === (family === 'kem' ? 'ML-KEM-768' : 'ML-DSA-65'))
  const slh = rows.find(row => row.algorithm === 'SLH-DSA-SHA2-128f')
  const object = family === 'kem' ? 'Ciphertext or key share' : 'Signature'
  const findings = family === 'kem'
    ? [
        { tone: 'info', title: `ML-KEM-768 sends ${BYTES(focus.wire)} bytes where X25519 sends ${base.wire}`, detail: `Public key ${BYTES(focus.publicKey)} + ciphertext ${BYTES(focus.object)} bytes against an X25519 key share of 32 bytes each way: ${round(focus.ratio, 1)}× more on the wire. Handshakes, packet sizes and constrained radios feel this.` },
        { tone: 'warn', title: 'Every classical row is broken by Shor', detail: 'X25519, ECDH P-256 and RSA key transport rest on discrete logarithms or factoring. Larger keys raise the quantum cost only polynomially.' },
        { tone: 'info', title: 'RSA rows are simplified', detail: 'The RSA public key and ciphertext are the modulus length; real private keys also store the CRT values.' },
      ]
    : [
        { tone: 'info', title: `ML-DSA-65 needs ${BYTES(focus.wire)} bytes of public key and signature; Ed25519 needs ${base.wire}`, detail: `Public key ${BYTES(focus.publicKey)} + signature ${BYTES(focus.object)} bytes: ${round(focus.ratio, 1)}× Ed25519. For ML-DSA the public key and the signature both grow; certificate chains carry several of each.` },
        { tone: 'info', title: `SLH-DSA-SHA2-128f: a ${slh.publicKey}-byte public key but a ${BYTES(slh.object)}-byte signature`, detail: 'SLH-DSA rests on hash functions only, so its keys stay tiny and its signatures grow most; the "s" variants trade slower signing for smaller signatures.' },
        { tone: 'warn', title: 'Ed25519, ECDSA and RSA-PSS are broken by Shor', detail: 'A forged signature cannot change verifications that already happened, but long-lived trust anchors (firmware roots, certificate hierarchies) take years to replace.' },
      ]
  return {
    summary: family === 'kem'
      ? `Key establishment: ML-KEM-768 has a ${BYTES(focus.publicKey)}-byte public key and a ${BYTES(focus.object)}-byte ciphertext, ${BYTES(focus.wire)} bytes on the wire against ${base.wire} for X25519 (${round(focus.ratio, 1)} times more).`
      : `Signatures: ML-DSA-65 needs ${BYTES(focus.wire)} bytes of public key and signature against ${base.wire} for Ed25519; SLH-DSA-SHA2-128f has a ${slh.publicKey}-byte public key but a ${BYTES(slh.object)}-byte signature.`,
    metrics: [
      { label: `${base.algorithm} public key + ${family === 'kem' ? 'key share' : 'signature'}`, value: base.wire, unit: 'bytes' },
      { label: `${focus.algorithm} public key + ${family === 'kem' ? 'ciphertext' : 'signature'}`, value: focus.wire, unit: 'bytes', tone: 'warn' },
      { label: 'Ratio', value: `${round(focus.ratio, 1)}×` },
      ...(family === 'signature' ? [{ label: 'SLH-DSA-SHA2-128f signature', value: slh.object, unit: 'bytes', tone: 'warn' }] : []),
    ],
    tables: [{
      title: family === 'kem' ? 'Key establishment sizes in bytes (classical and post-quantum)' : 'Signature sizes in bytes (classical and post-quantum)',
      columns: ['Algorithm', 'Standard', 'NIST category', 'Public key', object, 'Secret key', `Public key + ${object.toLowerCase()}`, `× ${base.algorithm}`, 'Hard problem', 'Quantum computer'],
      rows: rows.map(row => [row.algorithm, row.standard, row.category ?? '—', row.publicKey, row.object, row.secretKey, row.wire, round(row.ratio, 1), row.assumption, row.quantumVulnerable ? 'Broken by Shor' : 'No efficient attack known']),
      highlight: rows.map((row, i) => (row.algorithm === focus.algorithm ? i : -1)).filter(i => i >= 0),
    }],
    findings,
    visual: { view: 'sizes', family, rows },
  }
}

function threatsResult() {
  const shor = THREATS.filter(row => row.attack === 'Shor')
  const grover = [128, 192, 256].map(bits => ({ bits, ...groverCost(bits, 40) }))
  return {
    summary: "Shor's algorithm breaks RSA, finite-field Diffie–Hellman and elliptic-curve cryptography; symmetric keys and hash functions only lose margin to Grover's search, which in the ideal model halves their security in bits.",
    metrics: [
      { label: 'Families broken by Shor', value: shor.length, tone: 'bad' },
      { label: 'AES-128 against Grover (ideal model)', value: '≈ 2^64', unit: 'iterations', tone: 'warn' },
      { label: 'Deprecated after', value: NIST_IR_8547.deprecatedAfter },
      { label: 'Disallowed after', value: NIST_IR_8547.disallowedAfter, tone: 'warn' },
    ],
    tables: [
      { title: `Quantum threats and status (${NIST_IR_8547.document})`, columns: ['Algorithm', 'Hard problem', 'Quantum attack', 'Effect', 'NIST status'], rows: THREATS.map(row => [row.algorithm, row.problem, row.attack, row.effect, row.status]), highlight: THREATS.map((row, i) => (row.attack === 'Shor' ? i : -1)).filter(i => i >= 0) },
      { title: "Grover's key search (π/4 factor ignored)", columns: ['Key', 'Classical search (average)', 'Grover, ideal model', 'Grover with at most 2^40 sequential iterations'], rows: grover.map(row => [`AES-${row.bits}`, `2^${row.classicalAverageLog2} trials`, `2^${row.iterationsLog2} iterations`, `2^${row.depthLimited.instancesLog2} instances, 2^${row.depthLimited.totalLog2} iterations in total`]) },
      { title: 'Published resource estimates: engineering estimates under stated assumptions, not predictions', columns: ['Source', 'Target', 'Estimated resources', 'Assumptions'], rows: RESOURCE_ESTIMATES.map(row => [row.source, row.target, row.resources, row.assumptions]) },
    ],
    findings: [
      { tone: 'bad', title: 'Shor breaks RSA, DH, ECDH, ECDSA and EdDSA', detail: 'Order finding with the quantum Fourier transform solves factoring and discrete logarithms in polynomial time; a bigger key changes the price of the attack, not its feasibility.' },
      { tone: 'warn', title: 'Grover halves symmetric security only in the ideal model', detail: 'Its iterations are sequential and run reversibly on error-corrected qubits. Split over S machines the total work grows to about √(N·S), so NIST still places AES-128 in security category 1.' },
      { tone: 'info', title: 'Estimates, not dates', detail: 'Resource estimates depend on gate error rates, cycle times and connectivity, and they have fallen as algorithms improved. Nobody knows when a cryptanalytically relevant quantum computer will exist.' },
      { tone: 'warn', title: NIST_IR_8547.document, detail: 'Quantum-vulnerable public-key algorithms are deprecated after 2030 and disallowed after 2035; ML-KEM, ML-DSA and SLH-DSA (FIPS 203, 204, 205) replace them.' },
    ],
    visual: { view: 'threats' },
  }
}

function moscaResult(params) {
  const m = mosca({ shelfLife: params.shelfLife, migrationYears: params.migrationYears, threatYears: params.threatYears })
  const verdict = m.atRisk
    ? `At risk: x + y = ${m.x} + ${m.y} = ${m.total} > z = ${m.z}, by ${plural(m.margin, 'year')}.`
    : `Not flagged: x + y = ${m.x} + ${m.y} = ${m.total} is not greater than z = ${m.z} (margin ${plural(-m.margin, 'year')}).`
  return {
    summary: verdict,
    metrics: [
      { label: 'Shelf life x', value: m.x, unit: 'years' },
      { label: 'Migration y', value: m.y, unit: 'years' },
      { label: 'x + y', value: m.total, unit: 'years' },
      { label: 'Quantum threat z', value: m.z, unit: 'years (estimate)' },
      { label: 'Verdict', value: m.atRisk ? 'At risk' : 'Not flagged', tone: m.atRisk ? 'bad' : 'good' },
    ],
    outputs: [{ label: "Mosca's inequality", value: verdict, mono: false, tone: m.atRisk ? 'bad' : 'good' }],
    tables: [{ title: 'Timeline in years from now', columns: ['Period', 'From', 'To', 'Beyond z'], rows: [
      ['Migration y', 0, m.y, m.y > m.z ? `${m.y - m.z} years` : 'none'],
      ['Data encrypted today, secret for x years', 0, m.x, m.x > m.z ? `${m.x - m.z} years exposed` : 'none'],
      ['Data encrypted at the end of the migration', m.y, m.total, m.atRisk ? `${m.margin} years exposed` : 'none'],
      ['Quantum threat z (estimate)', m.z, '—', ''],
    ] }],
    findings: [
      m.atRisk
        ? { tone: 'bad', title: 'Already late', detail: m.exposedToday ? `Even data encrypted today must stay secret for ${m.x} years, longer than the assumed ${m.z}: traffic recorded now is exposed (harvest now, decrypt later).` : `Data still encrypted with quantum-vulnerable key establishment after year z − x = ${m.exposedAfterYear} outlives the assumed threat; the last data of the migration stays exposed for ${plural(m.exposureYears, 'year')}.` }
        : { tone: 'good', title: 'Not flagged with this z', detail: `The data expires before the assumed quantum computer, with ${plural(-m.margin, 'year')} to spare. A small margin means a pessimistic z can flip the verdict.` },
      { tone: 'warn', title: 'z is an estimate', detail: 'Test the plan with a pessimistic z as well as a central one, and act on every system that fails either test.' },
      { tone: 'info', title: NIST_IR_8547.document, detail: 'Independently of z, quantum-vulnerable public-key algorithms are deprecated after 2030 and disallowed after 2035.' },
    ],
    trace: [
      { title: `Shelf life x = ${m.x} years`, detail: 'How long the data must stay confidential after it is encrypted.' },
      { title: `Migration time y = ${m.y} years`, detail: 'Until every system uses post-quantum key establishment, data is still encrypted the old way.' },
      { title: `The last old-style data stays secret until year ${m.total}`, detail: `Data encrypted at the end of the migration (year ${m.y}) must stay secret until year ${m.y} + ${m.x} = ${m.total}.` },
      { title: `Compare with z = ${m.z}`, detail: verdict },
    ],
    visual: { view: 'mosca', m },
  }
}

function SizesChart({ visual }) {
  const { t } = useI18n()
  const rows = visual.rows
  const W = 360, rowH = 18, labelX = 122, barX = 126, barW = 170
  const scale = value => barX + (barW * (Math.log10(Math.max(10, value)) - 1)) / 4
  const groups = [{ title: 'Classical (broken by Shor)', rows: rows.filter(row => row.quantumVulnerable) }, { title: 'Post-quantum', rows: rows.filter(row => !row.quantumVulnerable) }]
  const items = []
  let y = 22
  for (const group of groups) {
    items.push({ type: 'group', y: y + 10, title: group.title })
    y += 16
    for (const row of group.rows) { items.push({ type: 'row', y, row }); y += rowH }
    y += 6
  }
  const H = y + 2
  return <div className="cl-visual">
    <svg className="cl-svg" viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={t('Bytes on the wire per algorithm, logarithmic scale: {list}', { list: rows.map(row => `${row.algorithm} ${row.wire}`).join(', ') })}>
      {[10, 100, 1000, 10000, 100000].map(tick => <g key={tick}>
        <line x1={scale(tick)} x2={scale(tick)} y1={14} y2={H - 2} style={{ stroke: 'var(--wb-border)' }} />
        <text x={scale(tick)} y={10} textAnchor="middle">{tick >= 1000 ? `${tick / 1000}k` : tick}</text>
      </g>)}
      {items.map(item => item.type === 'group'
        ? <text key={`g-${item.title}`} x={0} y={item.y} style={{ fontWeight: 600, fill: 'var(--wb-text)' }}>{t(item.title)}</text>
        : <g key={item.row.algorithm}>
          <text x={labelX} y={item.y + 12} textAnchor="end">{item.row.algorithm}</text>
          <rect x={barX} y={item.y + 3} width={Math.max(1, scale(item.row.wire) - barX)} height={rowH - 6} rx={2} style={{ fill: item.row.quantumVulnerable ? 'var(--wb-warning)' : 'var(--wb-accent-fill)' }} />
          <text x={barX + barW + 6} y={item.y + 12}>{BYTES(item.row.wire)}</text>
        </g>)}
    </svg>
    <p className="cl-hint">{t('Public key + {object} in bytes, on a logarithmic scale: each grid line is ten times more bytes. The table below lists every size.', { object: t(visual.family === 'kem' ? 'ciphertext or key share' : 'signature') })}</p>
  </div>
}

function MoscaTimeline({ m }) {
  const { t } = useI18n()
  const W = 360, left = 8, right = 352, H = 144
  const span = Math.max(m.total, m.z, 1) + 2
  const x = year => left + ((right - left) * year) / span
  const rowY = row => 22 + row * 30
  const bars = [
    { label: t('Migration y = {y}', { y: m.y }), from: 0, to: m.y, row: 0 },
    { label: t('Data encrypted today, x = {x}', { x: m.x }), from: 0, to: m.x, row: 1 },
    { label: t('Data encrypted at the end of the migration'), from: m.y, to: m.total, row: 2 },
  ]
  return <div className="cl-visual">
    <svg className="cl-svg" viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={t('Mosca timeline: migration {y} years, shelf life {x} years, x + y = {total}, quantum threat estimate z = {z}: {verdict}', { y: m.y, x: m.x, total: m.total, z: m.z, verdict: t(m.atRisk ? 'at risk' : 'not flagged') })}>
      {bars.map(bar => {
        const exposedFrom = Math.max(bar.from, m.z)
        return <g key={bar.row}>
          <text x={x(bar.from)} y={rowY(bar.row) - 3}>{bar.label}</text>
          <rect x={x(bar.from)} y={rowY(bar.row)} width={Math.max(1, x(bar.to) - x(bar.from))} height={12} rx={2} style={{ fill: bar.row === 0 ? 'var(--wb-accent-fill)' : 'var(--wb-success)', opacity: 0.85 }} />
          {bar.to > m.z && bar.row > 0 && <>
            <rect x={x(exposedFrom)} y={rowY(bar.row)} width={Math.max(1, x(bar.to) - x(exposedFrom))} height={12} style={{ fill: 'var(--wb-danger)' }} />
            <text x={Math.min(x(bar.to) + 3, right - 40)} y={rowY(bar.row) + 10} style={{ fill: 'var(--wb-danger)' }}>{t('exposed {years}', { years: bar.to - exposedFrom })}</text>
          </>}
        </g>
      })}
      <line x1={x(m.z)} x2={x(m.z)} y1={8} y2={H - 14} strokeDasharray="4 3" style={{ stroke: 'var(--wb-danger)', strokeWidth: 1.5 }} />
      <line x1={left} x2={right} y1={H - 36} y2={H - 36} style={{ stroke: 'var(--wb-border-strong)' }} />
      {Array.from({ length: Math.floor(span / 5) + 1 }, (_, i) => i * 5).map(year => <text key={year} x={x(year)} y={H - 22} textAnchor="middle">{year}</text>)}
      <text x={Math.min(Math.max(x(m.z), 50), right - 50)} y={H - 3} textAnchor="middle" style={{ fill: 'var(--wb-danger)' }}>{t('z = {z} (estimate)', { z: m.z })}</text>
    </svg>
    <p className="cl-hint">{t('Years from now. Red segments (labelled "exposed") lie beyond the threat estimate z: data that must still be secret then can be decrypted.')}</p>
  </div>
}

const pqCompare = {
  params: {
    view: { type: 'tabs', label: 'View', default: 'sizes', options: [{ value: 'sizes', label: 'Sizes' }, { value: 'threats', label: 'Quantum threats' }, { value: 'mosca', label: 'Migration timing' }] },
    family: { type: 'select', label: 'Family', default: 'kem', options: [{ value: 'kem', label: 'KEM (key establishment)' }, { value: 'signature', label: 'Signatures' }], when: p => p.view === 'sizes' },
    shelfLife: { type: 'number', label: 'Data shelf life x (years)', default: 10, min: 0, max: 100, when: p => p.view === 'mosca' },
    migrationYears: { type: 'number', label: 'Migration time y (years)', default: 5, min: 0, max: 50, when: p => p.view === 'mosca' },
    threatYears: { type: 'number', label: 'Years until a quantum threat z', default: 12, min: 0, max: 100, hint: 'An estimate with a wide range, not a known date', when: p => p.view === 'mosca' },
  },
  explain: [
    "A large fault-tolerant quantum computer would run Shor's algorithm, which factors integers and computes discrete logarithms in polynomial time. That breaks RSA, finite-field Diffie–Hellman, ECDH, ECDSA and EdDSA whatever the key size. Symmetric ciphers and hash functions face only Grover's generic search: in the ideal model a k-bit key costs about 2^(k/2) sequential iterations, and depth limits and error correction make the real attack far costlier, so AES-128 still meets NIST security category 1.",
    "Mosca's inequality turns this into a deadline. If the years the data must stay secret (x) plus the years the migration takes (y) exceed the years until a cryptanalytically relevant quantum computer exists (z), data protected by quantum-vulnerable key establishment is at risk now, because recorded traffic can be decrypted later (harvest now, decrypt later). z is an estimate with a wide range; test the plan with a pessimistic z as well.",
    'The post-quantum standards (ML-KEM in FIPS 203, ML-DSA in FIPS 204, SLH-DSA in FIPS 205, all August 2024) are larger than what they replace: an ML-KEM-768 public key and ciphertext take 2,272 bytes against 64 for X25519. NIST IR 8547 (final, October 2026) deprecates quantum-vulnerable public-key algorithms after 2030 and disallows them after 2035.',
    'This is a model. It uses the published sizes (checked against OpenSSL in the tests) and quotes resource estimates with their assumptions. It leaves out protocol overheads (certificates, encodings, handshake messages), implementation speed and the uncertainty of every quantum estimate.',
  ],
  formulas: [
    { title: "Mosca's inequality", equation: 'x + y > z  ⇒  data protected today by quantum-vulnerable key establishment is at risk' },
    { title: "Grover's search", equation: 'iterations ≈ (π/4)·√N;  with S parallel instances ≈ (π/4)·√(N/S) each and ≈ (π/4)·√(N·S) in total' },
  ],
  run(params) {
    if (params.view === 'threats') return threatsResult()
    if (params.view === 'mosca') return moscaResult(params)
    return sizesResult(params.family)
  },
  View({ result }) {
    const visual = result.visual
    if (visual?.view === 'sizes') return <SizesChart visual={visual} />
    if (visual?.view === 'mosca') return <MoscaTimeline m={visual.m} />
    return null
  },
}

// =============================================================================================
// lattice — Lattices and LWE (course 26), toy
// =============================================================================================

const BASIS_LIMIT = 20, TARGET_LIMIT = 40, MAX_PLOT_POINTS = 2500
const INTEGER_PAIR = /^\s*\(?\s*-?\d{1,3}\s*,\s*-?\d{1,3}\s*\)?\s*$/
const DECIMAL_PAIR = /^\s*\(?\s*-?\d{1,3}(?:\.\d{1,4})?\s*,\s*-?\d{1,3}(?:\.\d{1,4})?\s*\)?\s*$/

function latticeInputs(params) {
  return {
    b1: parseVector(params.b1, { integer: true, name: 'Basis vector b1' }),
    b2: parseVector(params.b2, { integer: true, name: 'Basis vector b2' }),
    target: parseVector(params.target, { name: 'The target point' }),
  }
}

function plotWindow(points) {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1])
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2
  const half = Math.max(4, (Math.max(...xs) - Math.min(...xs)) / 2 + 1.5, (Math.max(...ys) - Math.min(...ys)) / 2 + 1.5)
  return { xMin: Math.floor(cx - half), xMax: Math.ceil(cx + half), yMin: Math.floor(cy - half), yMax: Math.ceil(cy + half) }
}

const lengthText = v => {
  const squared = v[0] ** 2 + v[1] ** 2
  return Number.isInteger(Math.sqrt(squared)) ? String(Math.sqrt(squared)) : `√${squared}`
}

function babaiTrace(name, basis, target, babai) {
  return [
    { title: `Babai (${name} basis): coordinates of the target`, detail: `Solve t = c₁·b₁ + c₂·b₂ with b₁ = ${vec(basis[0])}, b₂ = ${vec(basis[1])}, t = ${vec(target)}: c₁ = ${round(babai.coefficients[0], 4)}, c₂ = ${round(babai.coefficients[1], 4)} (Cramer's rule, det = ${det(...basis)}).` },
    { title: `Babai (${name} basis): round to (${babai.rounded.join(', ')})`, detail: `Each coefficient goes to the nearest integer (ties round up): ${round(babai.coefficients[0], 4)} → ${babai.rounded[0]}, ${round(babai.coefficients[1], 4)} → ${babai.rounded[1]}.` },
    { title: `Babai (${name} basis): lattice point ${vec(babai.point)}`, detail: `${babai.rounded[0]}·${vec(basis[0])} + ${babai.rounded[1]}·${vec(basis[1])} = ${vec(babai.point)}, at distance ${round(babai.distance, 4)} (squared distance ${round(babai.distance2, 4)}) from the target.` },
  ]
}

function latticeResult(params) {
  const { b1, b2, target } = latticeInputs(params)
  const area = Math.abs(det(b1, b2))
  const given = babaiRound(b1, b2, target)
  const hadamard = hadamardRatio(b1, b2)
  const reduction = gaussReduce(b1, b2)
  const [r1, r2] = reduction.basis
  const hadamardReduced = hadamardRatio(r1, r2)
  const reduced = params.reduce ? babaiRound(r1, r2, target) : null
  const closest = params.reduce ? closestVector(b1, b2, target) : null
  const metrics = [
    { label: 'Area |det|', value: area },
    { label: 'Hadamard ratio (given basis)', value: round(hadamard, 4), tone: hadamard < 0.5 ? 'warn' : undefined },
    { label: 'Babai, given basis', value: vec(given.point) },
    { label: 'Squared distance (given basis)', value: round(given.distance2, 4), tone: params.reduce && reduced.distance2 < given.distance2 ? 'bad' : undefined },
  ]
  const tables = [{ title: 'Bases (lengths ‖b‖, area |det| and Hadamard ratio)', columns: ['Basis', 'b1', 'b2', '‖b1‖', '‖b2‖', '|det|', 'Hadamard ratio'], rows: [
    ['Given', vec(b1), vec(b2), `${lengthText(b1)} ≈ ${round(norm(b1), 4)}`, `${lengthText(b2)} ≈ ${round(norm(b2), 4)}`, area, round(hadamard, 4)],
    ...(params.reduce ? [['Lagrange–Gauss reduced', vec(r1), vec(r2), `${lengthText(r1)} ≈ ${round(norm(r1), 4)}`, `${lengthText(r2)} ≈ ${round(norm(r2), 4)}`, Math.abs(det(r1, r2)), round(hadamardReduced, 4)]] : []),
  ] }]
  const babaiRow = (name, babai) => [name, `${round(babai.coefficients[0], 4)}, ${round(babai.coefficients[1], 4)}`, babai.rounded.join(', '), vec(babai.point), round(babai.distance, 4), round(babai.distance2, 4)]
  const babaiRows = [babaiRow('Given', given)]
  const findings = []
  let trace
  if (params.reduce) {
    metrics.push(
      { label: 'Hadamard ratio (reduced basis)', value: round(hadamardReduced, 4), tone: 'good' },
      { label: 'Babai, reduced basis', value: vec(reduced.point) },
      { label: 'Squared distance (reduced basis)', value: round(reduced.distance2, 4), tone: 'good' },
    )
    babaiRows.push(babaiRow('Reduced', reduced))
    const found = reduced.point[0] === closest.point[0] && reduced.point[1] === closest.point[1]
    const orthogonal = r1[0] * r2[0] + r1[1] * r2[1] === 0
    findings.push(
      { tone: 'good', title: `Reduction keeps the lattice: area ${Math.abs(det(r1, r2))}, Hadamard ratio ${round(hadamard, 3)} → ${round(hadamardReduced, 3)}`, detail: `Lagrange–Gauss took ${plural(reduction.steps.length, 'step')} and returned ${vec(r1)} and ${vec(r2)} with lengths ${lengthText(r1)} and ${lengthText(r2)}${orthogonal ? ', which are orthogonal, so the Hadamard ratio reaches its maximum of 1' : ''}.` },
      found
        ? { tone: 'good', title: `Babai with the reduced basis finds the closest point ${vec(closest.point)}`, detail: `Squared distance ${round(closest.distance2, 4)}, against ${round(given.distance2, 4)} with the given basis. An exhaustive search of the nearby lattice points confirms it.` }
        : { tone: 'warn', title: `The closest point is ${vec(closest.point)}`, detail: `Babai's rounding is an approximation: with the reduced basis it reached ${vec(reduced.point)} (squared distance ${round(reduced.distance2, 4)}); the exhaustive search found ${round(closest.distance2, 4)}.` },
    )
    trace = [
      ...(reduction.swapped ? [{ title: 'Order the basis: shorter vector first', detail: `‖b2‖ < ‖b1‖, so the vectors swap: b1 = ${vec(b2)}, b2 = ${vec(b1)}.` }] : []),
      ...reduction.steps.map((step, i) => ({ title: `Reduction step ${i + 1}: μ = ${step.mu}`, detail: `μ = round(⟨b1, b2⟩ / ⟨b1, b1⟩) = ${step.mu}; b2 ← b2 − ${step.mu}·b1 = ${vec(step.b2)}. ${i === reduction.steps.length - 1 ? `‖b2‖ ≥ ‖b1‖, so the basis ${vec(step.b1)}, ${vec(step.b2)} is reduced.` : 'Now ‖b2‖ < ‖b1‖, so the vectors swap and the loop repeats.'}`, step: i })),
      ...babaiTrace('reduced', [r1, r2], target, reduced),
    ]
  } else {
    findings.push({ tone: hadamard < 0.5 ? 'warn' : 'info', title: `A ${hadamard < 0.5 ? 'skewed' : 'fairly orthogonal'} basis: Hadamard ratio ${round(hadamard, 3)}`, detail: "Babai rounds the target's coordinates in this basis. A long, skewed basis turns small rounding errors into large steps. Tick Reduce the basis to compare with the Lagrange–Gauss reduced basis." })
    trace = babaiTrace('given', [b1, b2], target, given)
  }
  findings.push({ tone: 'warn', title: 'Two dimensions are a picture, not a cryptosystem', detail: 'Lattice cryptography hides a good basis or a short secret in hundreds of dimensions, where no known algorithm, classical or quantum, finds close lattice points efficiently. Here every problem falls at a glance.' })
  tables.push({ title: "Babai's rounding", columns: ['Basis', 'Coefficients c1, c2', 'Rounded', 'Lattice point', 'Distance', 'Squared distance'], rows: babaiRows })
  const interest = [[0, 0], b1, b2, [b1[0] + b2[0], b1[1] + b2[1]], target, given.point, ...(params.reduce ? [r1, r2, [r1[0] + r2[0], r1[1] + r2[1]], reduced.point] : [])]
  const window = plotWindow(interest)
  const { points, truncated } = latticePointsInWindow(b1, b2, window, { limit: MAX_PLOT_POINTS })
  return {
    summary: params.reduce
      ? `Lagrange–Gauss reduces ${vec(b1)}, ${vec(b2)} to ${vec(r1)}, ${vec(r2)} (area ${area} in both). Babai's rounding of ${vec(target)} gives ${vec(given.point)} (squared distance ${round(given.distance2, 4)}) with the given basis and ${vec(reduced.point)} (squared distance ${round(reduced.distance2, 4)}) with the reduced one.`
      : `The lattice of ${vec(b1)} and ${vec(b2)} has area |det| = ${area} and Hadamard ratio ${round(hadamard, 4)}. Babai's rounding of ${vec(target)} with this basis gives ${vec(given.point)} at squared distance ${round(given.distance2, 4)}.`,
    metrics,
    tables,
    findings,
    trace,
    visual: { panel: 'lattice', b1, b2, target, given, reduce: params.reduce, r1, r2, reduced, closest, window, points, truncated, steps: reduction.steps, area },
  }
}

const MAX_TABLE_ROWS = 8, MAX_TABLE_COLUMNS = 8

function lweResult(params, ctx) {
  const { n, q, samples: m, errorBound, bits, seed } = params
  const run = lweRun({ n, q, m, errorBound, bits, seed, trials: 500 })
  const { key } = run
  const correct = bits - run.failures
  const worst = Math.max(...run.encryptions.map(item => Math.abs(item.noise)))
  const cols = Math.min(n, MAX_TABLE_COLUMNS)
  const findings = [
    { tone: 'bad', title: 'Teaching parameters: no security', detail: `n = ${n} and q = ${q} fall at once to lattice reduction (and small cases to brute force over the ${q}^${n} secrets). ML-KEM works with polynomials of 256 coefficients modulo q = 3329 in module rank k = 2, 3 or 4 (dimension 512 to 1024), structured centered-binomial noise, compression and the Fujisaki–Okamoto transform. Every value here is a teaching value — never a real key.` },
    run.guaranteed
      ? { tone: 'good', title: `m·B = ${run.worstCase} ≤ ${run.safeError}: decryption cannot fail`, detail: `Even if every sample's error had the same sign, the accumulated error would stay within the safe bound, just under q/4 = ${round(q / 4, 2)}.` }
      : { tone: run.estimate.failures ? 'warn' : 'info', title: `m·B = ${run.worstCase} can pass ${run.safeError}: decryption may fail`, detail: `Sums of random errors partly cancel, so failures are rare at first and become common as the accumulated error approaches q/4 = ${round(q / 4, 2)}. Measured: ${run.estimate.failures} failures in ${run.estimate.trials} further bits.` },
  ]
  const empty = run.encryptions.filter(item => item.subset === 0).length
  if (empty) findings.push({ tone: 'bad', title: `${plural(empty, 'ciphertext')} used no samples`, detail: 'An empty subset gives u = 0 and v = bit·⌊q/2⌋: the bit is in the clear. With realistic m this has negligible probability.' })
  const attack = solveLinear(key.A, key.b, q)
  const exact = attack.solved && attack.s.join(',') === key.s.join(',')
  if (errorBound === 0 && attack.solved) findings.push({ tone: 'bad', title: 'Without errors, linear algebra recovers s', detail: `b = A·s is a linear system: Gaussian elimination mod ${q} returned s = (${attack.s.join(', ')}), ${exact ? 'exactly the secret' : 'a solution of the system'}.` })
  else if (attack.solved) findings.push({ tone: 'info', title: 'The error defeats plain elimination', detail: `Solving n = ${n} equations exactly gives s′ = (${attack.s.join(', ')}), ${exact ? 'which happens to match' : 'not the secret'}; the other samples leave residuals up to ${Math.max(...attack.residuals.map(Math.abs))}. Lattice reduction, not elimination, is the real attack.` })
  else findings.push({ tone: 'info', title: 'Elimination not attempted', detail: attack.reason })
  const result = {
    summary: `Toy Regev LWE (n = ${n}, q = ${q}, m = ${m}, ${errorBound ? `errors in [−${errorBound}, ${errorBound}]` : 'no errors'}): ${correct} of ${bits} bits decrypted correctly; ${run.estimate.failures} failures in ${run.estimate.trials} further bits (failure rate ${round(100 * run.estimate.rate, 2)}%). Teaching parameters with no security.`,
    metrics: [
      { label: 'Bits decrypted correctly', value: `${correct}/${bits}`, tone: tone(!run.failures) },
      { label: 'Decryption-failure rate (500 more bits)', value: round(100 * run.estimate.rate, 2), unit: '%', tone: run.estimate.failures ? 'bad' : 'good' },
      { label: 'Largest |E| this run', value: worst },
      { label: 'Worst case m·B', value: run.worstCase, tone: run.guaranteed ? undefined : 'warn' },
      { label: 'q/4', value: round(q / 4, 2) },
      { label: 'Safe bound for |E|', value: run.safeError },
    ],
    outputs: [
      { label: 'Plaintext bits', value: run.message.join('') },
      { label: 'Decrypted bits', value: run.encryptions.map(item => item.decrypted).join(''), tone: tone(!run.failures) },
      { label: 'Secret s (teaching value — never a real key)', value: `(${key.s.join(', ')})` },
    ],
    tables: [
      { title: `Public key: A (first ${Math.min(m, MAX_TABLE_ROWS)} of ${m} rows${n > cols ? `, first ${cols} of ${n} columns` : ''}), b = A·s + e mod ${q}, and the error e (teaching value)`, columns: ['i', ...Array.from({ length: cols }, (_, j) => `a${j}`), ...(n > cols ? ['…'] : []), 'b', 'e'], rows: key.A.slice(0, MAX_TABLE_ROWS).map((row, i) => [i, ...row.slice(0, cols), ...(n > cols ? ['…'] : []), key.b[i], key.e[i]]) },
      { title: `Encrypted bits (q/4 = ${round(q / 4, 2)}; decryption is guaranteed while |E| ≤ ${run.safeError})`, columns: ['Bit', 'Plaintext', 'Samples used', 'Accumulated error E', 'v', 'd = v − ⟨u, s⟩', 'Centered d', 'Decrypted', 'Correct'], rows: run.encryptions.map((item, i) => [i, item.bit, item.subset, item.noise, item.v, item.d, item.centered, item.decrypted, item.ok ? 'yes' : 'NO']), highlight: run.encryptions.map((item, i) => (item.ok ? -1 : i)).filter(i => i >= 0) },
    ],
    findings,
    trace: run.encryptions.map((item, i) => ({
      title: `Bit ${i}: ${item.bit} → ${item.decrypted} ${item.ok ? '✓' : '✗'}`,
      detail: `Samples {${item.r.map((ri, j) => (ri ? j : null)).filter(j => j !== null).join(', ')}} give u = (${item.u.slice(0, MAX_TABLE_COLUMNS).join(', ')}${n > MAX_TABLE_COLUMNS ? ', …' : ''}) and v = ${item.v}. Decryption: d = v − ⟨u, s⟩ mod ${q} = ${item.d} = E + bit·${Math.floor(q / 2)} with E = ${item.noise}; centered ${item.centered}, |${item.centered}| ${4 * Math.abs(item.centered) < q ? '<' : '≥'} q/4 → ${item.decrypted}.`,
    })),
    visual: { panel: 'lwe', q, encryptions: run.encryptions.map(item => ({ bit: item.bit, centered: item.centered, ok: item.ok })) },
  }
  if (ctx.action === 'sweep') {
    const sweep = lweFailureSweep({ n, q, m, seed, trials: 300 })
    result.bars = { title: `Decryption failures by error bound (n = ${n}, q = ${q}, m = ${m}, 300 bits each)`, unit: '% failed', items: sweep.map(row => ({ label: `B=${row.errorBound}`, value: round(100 * row.rate, 1), tone: row.failures ? 'bad' : 'good' })) }
    result.tables.unshift({ title: 'Decryption-failure rate as the error bound grows', columns: ['Error bound B', 'Worst case m·B', `Guaranteed (m·B ≤ ${run.safeError})`, 'Failures', 'Rate'], rows: sweep.map(row => [row.errorBound, row.worstCase, row.guaranteed ? 'yes' : 'no', `${row.failures}/${row.trials}`, `${round(100 * row.rate, 1)}%`]) })
    const firstFailure = sweep.find(row => row.failures)
    result.findings.unshift({ tone: 'info', title: firstFailure ? `Failures start near B = ${firstFailure.errorBound}` : 'No failures in the sweep', detail: `While m·B ≤ ${run.safeError} decryption is guaranteed; beyond that failures grow until, with errors comparable to q/4 = ${round(q / 4, 2)}, about half the bits decrypt wrongly (a coin flip).` })
    result.summary += ` Sweep: ${sweep.length} error bounds from 0 to ${sweep.at(-1).errorBound}.`
  }
  return result
}

function Arrow({ from, to, sx, sy, color, dashed, width = 2 }) {
  const [x1, y1, x2, y2] = [sx(from[0]), sy(from[1]), sx(to[0]), sy(to[1])]
  const angle = Math.atan2(y2 - y1, x2 - x1), size = 7
  const head = [[x2, y2], [x2 - size * Math.cos(angle - 0.4), y2 - size * Math.sin(angle - 0.4)], [x2 - size * Math.cos(angle + 0.4), y2 - size * Math.sin(angle + 0.4)]]
  return <g>
    <line x1={x1} y1={y1} x2={x2} y2={y2} strokeDasharray={dashed ? '5 3' : undefined} style={{ stroke: color, strokeWidth: width }} />
    <polygon points={head.map(p => p.join(',')).join(' ')} style={{ fill: color }} />
  </g>
}

function LatticePlot({ visual, step, trace }) {
  const { t } = useI18n()
  const { window, points, b1, b2, target, given, reduce, r1, r2, reduced, closest } = visual
  const S = 320, pad = 14
  const scale = (S - 2 * pad) / Math.max(window.xMax - window.xMin, window.yMax - window.yMin)
  const sx = x => pad + (x - window.xMin) * scale
  const sy = y => S - pad - (y - window.yMin) * scale
  const poly = (u, v) => [[0, 0], u, [u[0] + v[0], u[1] + v[1]], v].map(p => `${sx(p[0])},${sy(p[1])}`).join(' ')
  const dot = points.length > 900 ? 1.3 : 2.2
  const current = step !== null && step !== undefined ? trace?.[step] : null
  const stepBasis = current?.step !== undefined ? visual.steps[current.step] : null
  const label = reduce
    ? t('Lattice plot: basis b1 {b1} and b2 {b2}, area {area}; target {t}; Babai with the given basis gives {g}, squared distance {gd}; the reduced basis {r1}, {r2} gives {rp}, squared distance {rd}; closest point {c}.', { b1: vec(b1), b2: vec(b2), area: visual.area, t: vec(target), g: vec(given.point), gd: round(given.distance2, 4), r1: vec(r1), r2: vec(r2), rp: vec(reduced.point), rd: round(reduced.distance2, 4), c: vec(closest.point) })
    : t('Lattice plot: basis b1 {b1} and b2 {b2}, area {area}; target {t}; Babai with the given basis gives {g}, squared distance {gd}.', { b1: vec(b1), b2: vec(b2), area: visual.area, t: vec(target), g: vec(given.point), gd: round(given.distance2, 4) })
  return <div className="cl-visual">
    <svg className="cl-svg" viewBox={`0 0 ${S} ${S}`} width="100%" role="img" aria-label={label}>
      {window.xMin <= 0 && window.xMax >= 0 && <line x1={sx(0)} x2={sx(0)} y1={pad} y2={S - pad} style={{ stroke: 'var(--wb-border-strong)' }} />}
      {window.yMin <= 0 && window.yMax >= 0 && <line x1={pad} x2={S - pad} y1={sy(0)} y2={sy(0)} style={{ stroke: 'var(--wb-border-strong)' }} />}
      <polygon points={poly(b1, b2)} style={{ fill: 'var(--wb-accent-soft)', stroke: 'var(--wb-accent)', strokeWidth: 1 }} />
      {reduce && <polygon points={poly(r1, r2)} strokeDasharray="5 3" style={{ fill: 'none', stroke: 'var(--wb-success)', strokeWidth: 1.5 }} />}
      {points.map(p => <circle key={`${p[0]},${p[1]}`} cx={sx(p[0])} cy={sy(p[1])} r={dot} style={{ fill: 'var(--wb-muted)' }} />)}
      <Arrow from={[0, 0]} to={b1} sx={sx} sy={sy} color="var(--wb-accent)" />
      <Arrow from={[0, 0]} to={b2} sx={sx} sy={sy} color="var(--wb-accent)" />
      <text x={sx(b1[0]) + 4} y={sy(b1[1]) - 4} style={{ fill: 'var(--wb-accent)' }}>b1</text>
      <text x={sx(b2[0]) + 4} y={sy(b2[1]) - 4} style={{ fill: 'var(--wb-accent)' }}>b2</text>
      {reduce && <>
        <Arrow from={[0, 0]} to={r1} sx={sx} sy={sy} color="var(--wb-success)" dashed />
        <Arrow from={[0, 0]} to={r2} sx={sx} sy={sy} color="var(--wb-success)" dashed />
        <text x={sx(r1[0]) + 4} y={sy(r1[1]) + 12} style={{ fill: 'var(--wb-success)' }}>b1′</text>
        <text x={sx(r2[0]) + 4} y={sy(r2[1]) + 12} style={{ fill: 'var(--wb-success)' }}>b2′</text>
      </>}
      {stepBasis && <>
        <Arrow from={[0, 0]} to={stepBasis.b1} sx={sx} sy={sy} color="var(--wb-text)" width={2.5} />
        <Arrow from={[0, 0]} to={stepBasis.b2} sx={sx} sy={sy} color="var(--wb-text)" width={2.5} />
      </>}
      <line x1={sx(target[0])} y1={sy(target[1])} x2={sx(given.point[0])} y2={sy(given.point[1])} strokeDasharray="2 2" style={{ stroke: 'var(--wb-warning)', strokeWidth: 1.5 }} />
      <rect x={sx(given.point[0]) - 5} y={sy(given.point[1]) - 5} width={10} height={10} style={{ fill: 'none', stroke: 'var(--wb-warning)', strokeWidth: 2 }} />
      {reduce && <>
        <line x1={sx(target[0])} y1={sy(target[1])} x2={sx(reduced.point[0])} y2={sy(reduced.point[1])} strokeDasharray="2 2" style={{ stroke: 'var(--wb-success)', strokeWidth: 1.5 }} />
        <polygon points={[[0, -7], [7, 0], [0, 7], [-7, 0]].map(([dx, dy]) => `${sx(reduced.point[0]) + dx},${sy(reduced.point[1]) + dy}`).join(' ')} style={{ fill: 'none', stroke: 'var(--wb-success)', strokeWidth: 2 }} />
        <circle cx={sx(closest.point[0])} cy={sy(closest.point[1])} r={10} style={{ fill: 'none', stroke: 'var(--wb-text)', strokeWidth: 1 }} />
      </>}
      <g style={{ stroke: 'var(--wb-danger)', strokeWidth: 2 }}>
        <line x1={sx(target[0]) - 5} y1={sy(target[1]) - 5} x2={sx(target[0]) + 5} y2={sy(target[1]) + 5} />
        <line x1={sx(target[0]) - 5} y1={sy(target[1]) + 5} x2={sx(target[0]) + 5} y2={sy(target[1]) - 5} />
      </g>
      <text x={sx(target[0]) + 7} y={sy(target[1]) + 4} style={{ fill: 'var(--wb-danger)' }}>t</text>
    </svg>
    <p className="cl-hint">
      {t('× target t · □ Babai with the given basis (solid arrows b1, b2 and the shaded fundamental parallelogram) · grey dots: lattice points.')}
      {reduce ? ` ${t('◇ Babai with the reduced basis (dashed arrows b1′, b2′) · ○ closest lattice point.')}` : ''}
      {stepBasis ? ` ${t('Dark arrows: the basis after reduction step {n}.', { n: current.step + 1 })}` : ''}
      {visual.truncated ? ` ${t('Only the first 2,500 lattice points are drawn.')}` : ''}
    </p>
  </div>
}

function LweLine({ visual }) {
  const { t } = useI18n()
  const { q, encryptions } = visual
  const W = 340, left = 62, right = 330, quarter = q / 4
  const x = d => left + ((d + q / 2) / q) * (right - left)
  const failures = encryptions.filter(item => !item.ok).length
  return <div className="cl-visual">
    <svg className="cl-svg" viewBox={`0 0 ${W} 112`} width="100%" role="img" aria-label={t('Decryption values of {count} bits, {failures} decrypted wrongly. Values within q/4 = {quarter} of 0 decrypt to 0, the rest to 1.', { count: encryptions.length, failures, quarter: round(quarter, 2) })}>
      <rect x={left} y={18} width={x(-quarter) - left} height={66} style={{ fill: 'var(--wb-accent-soft)' }} />
      <rect x={x(quarter)} y={18} width={right - x(quarter)} height={66} style={{ fill: 'var(--wb-accent-soft)' }} />
      <text x={(left + x(-quarter)) / 2} y={13} textAnchor="middle">{t('decrypts to 1')}</text>
      <text x={x(0)} y={13} textAnchor="middle">{t('decrypts to 0')}</text>
      <text x={(x(quarter) + right) / 2} y={13} textAnchor="middle">{t('decrypts to 1')}</text>
      <text x={2} y={40}>{t('plaintext 0')}</text>
      <text x={2} y={70}>{t('plaintext 1')}</text>
      {encryptions.map((item, i) => {
        const cx = x(item.centered), cy = item.bit ? 66 : 36
        if (!item.ok) return <g key={i} style={{ stroke: 'var(--wb-danger)', strokeWidth: 2 }}><line x1={cx - 4} y1={cy - 4} x2={cx + 4} y2={cy + 4} /><line x1={cx - 4} y1={cy + 4} x2={cx + 4} y2={cy - 4} /></g>
        return item.bit
          ? <rect key={i} x={cx - 3} y={cy - 3} width={6} height={6} style={{ fill: 'var(--wb-success)', opacity: 0.8 }} />
          : <circle key={i} cx={cx} cy={cy} r={3} style={{ fill: 'var(--wb-success)', opacity: 0.8 }} />
      })}
      <line x1={left} x2={right} y1={90} y2={90} style={{ stroke: 'var(--wb-border-strong)' }} />
      {[[-q / 2, '−q/2'], [-quarter, '−q/4'], [0, '0'], [quarter, 'q/4'], [q / 2, 'q/2']].map(([d, text]) => <g key={text}>
        <line x1={x(d)} x2={x(d)} y1={86} y2={94} style={{ stroke: 'var(--wb-border-strong)' }} />
        <text x={x(d)} y={106} textAnchor="middle">{text}</text>
      </g>)}
    </svg>
    <p className="cl-hint">{t('Centered d = v − ⟨u, s⟩ for each bit: ● plaintext 0, ■ plaintext 1, ✕ decrypted wrongly. Plaintext-1 values sit near ±q/2.')}</p>
  </div>
}

const lattice = {
  params: {
    panel: { type: 'tabs', label: 'Panel', default: 'lattice', options: [{ value: 'lattice', label: 'Lattice' }, { value: 'lwe', label: 'Learning with errors' }] },
    b1: { type: 'text', label: 'Basis vector b1', default: '5,1', maxLength: 20, pattern: INTEGER_PAIR, hint: 'Two whole numbers, e.g. 5,1 (each −20 to 20)', mono: true, when: p => p.panel === 'lattice' },
    b2: { type: 'text', label: 'Basis vector b2', default: '6,2', maxLength: 20, pattern: INTEGER_PAIR, hint: 'Two whole numbers, e.g. 6,2 (each −20 to 20)', mono: true, when: p => p.panel === 'lattice' },
    target: { type: 'text', label: 'Target point', default: '7.3,4.6', maxLength: 24, pattern: DECIMAL_PAIR, hint: 'Two numbers, e.g. 7.3,4.6 (each −40 to 40)', mono: true, when: p => p.panel === 'lattice' },
    reduce: { type: 'checkbox', label: 'Reduce the basis', default: false, when: p => p.panel === 'lattice' },
    n: { type: 'number', label: 'Dimension n', default: 8, min: 2, max: 16, when: p => p.panel === 'lwe' },
    q: { type: 'number', label: 'Modulus q', default: 97, min: 5, max: 3329, hint: 'ML-KEM uses q = 3329', when: p => p.panel === 'lwe' },
    errorBound: { type: 'number', label: 'Error bound', default: 2, min: 0, max: 1664, hint: 'Each error is uniform in [−B, B], B ≤ ⌊q/2⌋', when: p => p.panel === 'lwe' },
    samples: { type: 'number', label: 'Samples m', default: 16, min: 1, max: 64, when: p => p.panel === 'lwe' },
    bits: { type: 'number', label: 'Bits to encrypt', default: 16, min: 1, max: 64, when: p => p.panel === 'lwe' },
    seed: { type: 'number', label: 'Seed', default: 5, min: 0, max: 2147483647, when: p => p.panel === 'lwe' },
  },
  actions: [{ id: 'sweep', label: 'Sweep the error bound', when: p => p.panel === 'lwe' }],
  validate(params) {
    if (params.panel === 'lwe') return params.errorBound > Math.floor(params.q / 2) ? `The error bound must be at most ⌊q/2⌋ = ${Math.floor(params.q / 2)}.` : null
    try {
      const { b1, b2, target } = latticeInputs(params)
      if ([...b1, ...b2].some(x => Math.abs(x) > BASIS_LIMIT)) return `Basis coordinates must be between −${BASIS_LIMIT} and ${BASIS_LIMIT}.`
      if (target.some(x => Math.abs(x) > TARGET_LIMIT)) return `Target coordinates must be between −${TARGET_LIMIT} and ${TARGET_LIMIT}.`
      if (det(b1, b2) === 0) return 'b1 and b2 are parallel (determinant 0), so they do not span a 2-D lattice.'
    } catch (error) {
      return error.message
    }
    return null
  },
  explain: [
    'A lattice is every integer combination k₁·b₁ + k₂·b₂ of its basis vectors. Many bases generate the same lattice, and all of them have the same |det|, the area of the fundamental parallelogram. A good basis is short and nearly orthogonal (Hadamard ratio near 1); a bad one is long and skewed (ratio near 0).',
    "Lagrange–Gauss reduction, the two-dimensional case of LLL, turns any basis into a shortest one by repeatedly subtracting the nearest-integer multiple of the shorter vector from the longer one. Babai's rounding writes the target in basis coordinates and rounds them: with a reduced basis it finds the closest lattice point or a point near it, with a skewed basis it can land far away. Lattice cryptography hides a good basis or a short secret behind a bad public description, in hundreds of dimensions where no known algorithm, classical or quantum, recovers it efficiently.",
    'Learning with errors (Regev 2005): the public key is A and b = A·s + e mod q with a small error e. To encrypt a bit, add a random subset of the samples and put the bit into the top half of Z_q: u = Σ aᵢ, v = Σ bᵢ + bit·⌊q/2⌋. Decryption computes v − ⟨u, s⟩ = Σ eᵢ + bit·⌊q/2⌋ and rounds: it is correct while the accumulated error stays below about q/4. Without e, b = A·s is plain linear algebra and Gaussian elimination recovers s.',
    'None of these settings is secure: n ≤ 16 and q ≤ 3329 are teaching values that fall to lattice reduction or brute force at once. ML-KEM (FIPS 203) works with polynomials of 256 coefficients modulo q = 3329 in module rank k = 2, 3 or 4 (lattice dimension 512 to 1024), samples its secret and errors from a centered binomial distribution, compresses its ciphertexts and adds the Fujisaki–Okamoto transform for chosen-ciphertext security.',
  ],
  formulas: [
    { title: 'Determinant and Hadamard ratio', equation: 'det = b1x·b2y − b1y·b2x;  H = (|det| / ∏‖bᵢ‖)^(1/n) with n = 2; H ∈ (0, 1], and H = 1 exactly for an orthogonal basis' },
    { title: 'Lagrange–Gauss step', equation: 'μ = ⌊⟨b1, b2⟩ / ⟨b1, b1⟩⌉,  b2 ← b2 − μ·b1,  swap while ‖b2‖ < ‖b1‖' },
    { title: "Babai's rounding", equation: 't = c1·b1 + c2·b2  ⇒  v = ⌊c1⌉·b1 + ⌊c2⌉·b2' },
    { title: 'Regev LWE', equation: 'b = A·s + e;  u = rᵀA,  v = rᵀb + bit·⌊q/2⌋;  bit′ = 0 if |v − ⟨u, s⟩| < q/4 (centered), else 1' },
  ],
  run(params, ctx) {
    return params.panel === 'lwe' ? lweResult(params, ctx) : latticeResult(params)
  },
  View({ result, step }) {
    const visual = result.visual
    if (visual?.panel === 'lattice') return <LatticePlot visual={visual} step={step} trace={result.trace} />
    if (visual?.panel === 'lwe') return <LweLine visual={visual} />
    return null
  },
}

// =============================================================================================
// pqc-algorithms — ML-KEM, ML-DSA, SLH-DSA (course 27), standard
// =============================================================================================

const PQC = {
  'ML-KEM-512': { kind: 'kem', module: 'ml-kem', name: 'ml_kem512' },
  'ML-KEM-768': { kind: 'kem', module: 'ml-kem', name: 'ml_kem768' },
  'ML-KEM-1024': { kind: 'kem', module: 'ml-kem', name: 'ml_kem1024' },
  'ML-DSA-44': { kind: 'signature', module: 'ml-dsa', name: 'ml_dsa44' },
  'ML-DSA-65': { kind: 'signature', module: 'ml-dsa', name: 'ml_dsa65' },
  'ML-DSA-87': { kind: 'signature', module: 'ml-dsa', name: 'ml_dsa87' },
  'SLH-DSA-SHA2-128f': { kind: 'signature', module: 'slh-dsa', name: 'slh_dsa_sha2_128f' },
}

async function loadPqc(algorithm) {
  const spec = PQC[algorithm]
  const module = spec.module === 'ml-kem'
    ? await import('@noble/post-quantum/ml-kem.js')
    : spec.module === 'ml-dsa' ? await import('@noble/post-quantum/ml-dsa.js') : await import('@noble/post-quantum/slh-dsa.js')
  return module[spec.name]
}

const flipFirstBit = bytes => {
  const copy = Uint8Array.from(bytes)
  copy[0] ^= 1
  return copy
}

const timingRow = (operation, values) => [operation, round(median(values), 3), round(Math.min(...values), 3), round(Math.max(...values), 3), values.length]
const sizeTable = (algorithm, sizes) => ({ title: `Measured sizes against ${SIZES[algorithm].standard} (sizes.js)`, columns: ['Field', 'Measured (bytes)', 'Standard (bytes)', 'Match'], rows: sizes.map(row => [row.field, row.measured, row.expected, row.match ? 'yes' : 'NO']) })

/** AES-256-GCM under the sender's key, opened with the receiver's: shows what a key mismatch does. */
async function sealAndOpen(ctx, senderKey, receiverKey, message) {
  if (!ctx.subtle) return null
  const iv = ctx.randomBytes(12)
  const importKey = raw => ctx.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
  const sealed = await ctx.subtle.encrypt({ name: 'AES-GCM', iv }, await importKey(senderKey), utf8(message))
  try {
    return { ok: true, text: new TextDecoder().decode(await ctx.subtle.decrypt({ name: 'AES-GCM', iv }, await importKey(receiverKey), sealed)) }
  } catch {
    return { ok: false, text: null }
  }
}

async function hybridExchange(ctx, kem768, tamper) {
  const { subtle } = ctx
  const receiver = await subtle.generateKey({ name: 'X25519' }, false, ['deriveBits'])
  const sender = await subtle.generateKey({ name: 'X25519' }, false, ['deriveBits'])
  const receiverPublic = new Uint8Array(await subtle.exportKey('raw', receiver.publicKey))
  const senderPublic = new Uint8Array(await subtle.exportKey('raw', sender.publicKey))
  const keys = kem768.keygen()
  const { cipherText, sharedSecret } = kem768.encapsulate(keys.publicKey)
  const delivered = tamper ? flipFirstBit(cipherText) : cipherText
  const receiverMlkem = kem768.decapsulate(delivered, keys.secretKey)
  const senderEcdh = new Uint8Array(await subtle.deriveBits({ name: 'X25519', public: receiver.publicKey }, sender.privateKey, 256))
  const receiverEcdh = new Uint8Array(await subtle.deriveBits({ name: 'X25519', public: sender.publicKey }, receiver.privateKey, 256))
  // Each side binds the transcript it saw: the receiver hashes the ciphertext as delivered.
  const senderInfo = hybridInfo({ receiverX25519: receiverPublic, senderX25519: senderPublic, encapsulationKey: keys.publicKey, ciphertext: cipherText })
  const receiverInfo = hybridInfo({ receiverX25519: receiverPublic, senderX25519: senderPublic, encapsulationKey: keys.publicKey, ciphertext: delivered })
  const derive = async (ikm, info) => {
    const key = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
    return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info }, key, 256))
  }
  const senderKey = await derive(hybridIkm({ ssMlkem: sharedSecret, ssEcdh: senderEcdh }), senderInfo.info)
  const receiverKey = await derive(hybridIkm({ ssMlkem: receiverMlkem, ssEcdh: receiverEcdh }), receiverInfo.info)
  const teaching = hybridCombine({ ssMlkem: sharedSecret, ssEcdh: senderEcdh, info: senderInfo.info })
  return {
    receiverPublic, senderPublic, senderEcdh, receiverEcdh, senderMlkem: sharedSecret, receiverMlkem, senderKey, receiverKey, senderInfo,
    encapsulationKey: keys.publicKey.length, ciphertext: cipherText.length, decapsulationKey: keys.secretKey,
    teachingMatches: bytesToHex(teaching) === bytesToHex(senderKey),
  }
}

async function runKem(params, ctx, kem) {
  const times = { keygen: [], encaps: [], decaps: [] }
  let last = null
  for (let i = 0; i < params.iterations; i++) {
    const t0 = now()
    const keys = kem.keygen()
    const t1 = now()
    const encapsulated = kem.encapsulate(keys.publicKey)
    const t2 = now()
    const decapsulated = kem.decapsulate(encapsulated.cipherText, keys.secretKey)
    const t3 = now()
    times.keygen.push(t1 - t0); times.encaps.push(t2 - t1); times.decaps.push(t3 - t2)
    last = { keys, encapsulated, decapsulated }
    await ctx.pause()
  }
  const { keys, encapsulated } = last
  const delivered = params.tamper ? flipFirstBit(encapsulated.cipherText) : encapsulated.cipherText
  const receiverSecret = params.tamper ? kem.decapsulate(delivered, keys.secretKey) : last.decapsulated
  const match = bytesToHex(receiverSecret) === bytesToHex(encapsulated.sharedSecret)
  const sealed = await sealAndOpen(ctx, encapsulated.sharedSecret, receiverSecret, params.message)
  const sizes = compareSizes(params.algorithm, { publicKey: keys.publicKey.length, secretKey: keys.secretKey.length, ciphertext: encapsulated.cipherText.length, sharedSecret: encapsulated.sharedSecret.length })
  const outputs = [
    { label: `Encapsulation key (public, ${keys.publicKey.length} bytes)`, value: hexPreview(keys.publicKey) },
    { label: `Ciphertext (${encapsulated.cipherText.length} bytes)${params.tamper ? ' as sent' : ''}`, value: hexPreview(encapsulated.cipherText) },
    ...(params.tamper ? [{ label: 'Ciphertext as received (bit 0 of byte 0 flipped)', value: hexPreview(delivered), tone: 'bad' }] : []),
    { label: `Decapsulation key (${keys.secretKey.length} bytes)`, value: hexPreview(keys.secretKey), secret: true },
    { label: "Sender's shared secret (32 bytes)", value: bytesToHex(encapsulated.sharedSecret), secret: true },
    { label: params.tamper ? "Receiver's key from the tampered ciphertext (32 bytes)" : "Receiver's shared secret (32 bytes)", value: bytesToHex(receiverSecret), secret: true, tone: tone(match) },
  ]
  if (sealed) outputs.push({ label: "Message sealed with AES-256-GCM under the sender's key, opened with the receiver's", value: sealed.ok ? sealed.text : "Decryption failed: the authentication tag does not verify under the receiver's key.", mono: false, tone: tone(sealed.ok) })
  const result = {
    summary: `${params.algorithm}: ${plural(params.iterations, 'run')} of key generation, encapsulation and decapsulation; ${keys.publicKey.length}-byte encapsulation key and ${encapsulated.cipherText.length}-byte ciphertext. ${match ? 'Both sides hold the same 32-byte shared secret.' : 'The tampered ciphertext gave the receiver a different 32-byte key and no error (implicit rejection).'}`,
    metrics: [
      { label: 'Encapsulation key', value: keys.publicKey.length, unit: 'bytes' },
      { label: 'Ciphertext', value: encapsulated.cipherText.length, unit: 'bytes' },
      { label: 'Decapsulation key', value: keys.secretKey.length, unit: 'bytes' },
      { label: 'Shared secret', value: encapsulated.sharedSecret.length, unit: 'bytes' },
      { label: 'Shared secrets match', value: match ? 'yes' : 'no', tone: tone(match) },
      { label: 'Median key generation', value: round(median(times.keygen), 3), unit: 'ms' },
      { label: 'Median encapsulation', value: round(median(times.encaps), 3), unit: 'ms' },
      { label: 'Median decapsulation', value: round(median(times.decaps), 3), unit: 'ms' },
    ],
    outputs,
    tables: [
      sizeTable(params.algorithm, sizes),
      { title: `Timings in this tab (ms, ${plural(params.iterations, 'run')})`, columns: ['Operation', 'Median', 'Min', 'Max', 'Runs'], rows: [timingRow('Key generation', times.keygen), timingRow('Encapsulation', times.encaps), timingRow('Decapsulation', times.decaps)] },
    ],
    bars: { title: `Median time per operation (ms), ${params.algorithm}`, unit: 'ms', items: [{ label: 'KeyGen', value: round(median(times.keygen), 3) }, { label: 'Encaps', value: round(median(times.encaps), 3) }, { label: 'Decaps', value: round(median(times.decaps), 3) }] },
    findings: [
      match
        ? { tone: 'good', title: 'Both sides hold the same 32-byte shared secret', detail: `Decapsulation of the ${encapsulated.cipherText.length}-byte ciphertext recovered the sender's key, which can now key an AEAD such as AES-GCM.` }
        : { tone: 'bad', title: 'Implicit rejection: a different key, no error', detail: "ML-KEM's decapsulation decrypts, re-encrypts and compares. When the ciphertext was changed it returns a pseudorandom key derived from its secret rejection value z and the ciphertext instead of an error (FIPS 203, ML-KEM.Decaps). The sides now hold different keys, so the next authenticated decryption fails, and an attacker learns nothing from an error path." },
      { tone: 'info', title: `Sizes match ${SIZES[params.algorithm].standard}`, detail: `${sizes.map(row => `${row.field} ${row.measured} bytes`).join(', ')}. NIST IR 8547 recommends ML-KEM-768 as the default parameter set.` },
      { tone: 'info', title: 'Timings are this browser, not the algorithm', detail: 'JavaScript in a browser tab with coarsened timers; native implementations are many times faster. Compare parameter sets with each other, not with published benchmarks.' },
    ],
    secrets: [bytesToHex(keys.secretKey), bytesToHex(encapsulated.sharedSecret), bytesToHex(receiverSecret)],
    trace: [
      { title: `Receiver: KeyGen → ${keys.publicKey.length}-byte encapsulation key`, detail: 'The receiver keeps the decapsulation key and publishes the encapsulation key.' },
      { title: `Sender: Encaps → ${encapsulated.cipherText.length}-byte ciphertext and a 32-byte secret`, detail: 'Encapsulation encrypts a fresh random message under the encapsulation key and derives the shared secret from it.' },
      ...(params.tamper ? [{ title: 'Attacker flips one ciphertext bit', detail: 'Bit 0 of byte 0 changes in transit.' }] : []),
      { title: `Receiver: Decaps → ${match ? 'the same secret' : 'a different, pseudorandom key'}`, detail: match ? 'Decryption, re-encryption and comparison succeed.' : 'The re-encrypted ciphertext does not match, so implicit rejection returns J(z ‖ c).' },
    ],
    visual: { kind: 'kem', algorithm: params.algorithm, publicKey: keys.publicKey.length, ciphertext: encapsulated.cipherText.length, tamper: params.tamper, match },
  }
  if (!params.hybrid) return result
  if (!ctx.subtle) {
    result.findings.push({ tone: 'warn', title: 'Hybrid skipped', detail: 'This browser has no Web Crypto, so X25519 and HKDF are unavailable.' })
    return result
  }
  const kem768 = params.algorithm === 'ML-KEM-768' ? kem : (await import('@noble/post-quantum/ml-kem.js')).ml_kem768
  const hybrid = await hybridExchange(ctx, kem768, params.tamper)
  const hybridMatch = bytesToHex(hybrid.senderKey) === bytesToHex(hybrid.receiverKey)
  const labelLength = utf8(HYBRID_LABEL).length
  result.visual.hybrid = { match: hybridMatch }
  result.secrets.push(...[hybrid.decapsulationKey, hybrid.senderMlkem, hybrid.receiverMlkem, hybrid.senderEcdh, hybrid.senderKey, hybrid.receiverKey].map(bytesToHex))
  result.metrics.push(
    { label: 'Hybrid key', value: hybrid.senderKey.length, unit: 'bytes' },
    { label: 'Hybrid keys match', value: hybridMatch ? 'yes' : 'no', tone: tone(hybridMatch) },
    { label: 'Web Crypto HKDF = RFC 5869 teaching HKDF', value: hybrid.teachingMatches ? 'yes' : 'no', tone: tone(hybrid.teachingMatches) },
  )
  result.outputs.push(
    { label: "Receiver's X25519 public key (32 bytes)", value: bytesToHex(hybrid.receiverPublic) },
    { label: "Sender's ephemeral X25519 public key (32 bytes)", value: bytesToHex(hybrid.senderPublic) },
    { label: 'ML-KEM-768 shared secret ss_mlkem (32 bytes)', value: bytesToHex(hybrid.senderMlkem), secret: true },
    { label: 'X25519 shared secret ss_ecdh (32 bytes)', value: bytesToHex(hybrid.senderEcdh), secret: true },
    { label: 'Hybrid derivation inputs', value: `HKDF-SHA-256 with IKM = ss_mlkem ‖ ss_ecdh (32 + 32 = 64 bytes, ML-KEM first as in X25519MLKEM768), salt = empty, info = "${HYBRID_LABEL}" (${labelLength} bytes) ‖ SHA-256(transcript) (32 bytes), output length L = 32 bytes. Transcript: receiver X25519 key, sender X25519 key, ${hybrid.encapsulationKey}-byte encapsulation key and ${hybrid.ciphertext}-byte ciphertext, each with a 2-byte length (${hybrid.senderInfo.transcriptLength} bytes).`, mono: false },
    { label: `HKDF info (${hybrid.senderInfo.info.length} bytes)`, value: bytesToHex(hybrid.senderInfo.info) },
    { label: "Sender's hybrid key (32 bytes)", value: bytesToHex(hybrid.senderKey), secret: true },
    { label: "Receiver's hybrid key (32 bytes)", value: bytesToHex(hybrid.receiverKey), secret: true, tone: tone(hybridMatch) },
  )
  result.findings.push(
    { tone: hybridMatch ? 'good' : 'bad', title: hybridMatch ? 'Hybrid X25519 + ML-KEM-768: both sides derive the same 32-byte key' : 'Hybrid keys differ: the tampering propagates', detail: hybridMatch ? 'The key stays secret while either part holds: X25519 protects against flaws in the young post-quantum scheme and its implementations, ML-KEM-768 against a future quantum computer that breaks X25519 (and against recorded traffic being decrypted later).' : "The receiver's ML-KEM part and transcript differ, so the combined keys differ and the session fails closed." },
    { tone: 'info', title: 'Combiner context: SP 800-227 and X25519MLKEM768', detail: "SP 800-227 (September 2025) describes approved ways to combine KEM shared secrets with a key-derivation function. TLS 1.3 uses the hybrid group X25519MLKEM768 (codepoint 0x11EC, RFC 10024), whose shared secret is the ML-KEM-768 secret followed by the X25519 secret, fed into the TLS key schedule. This lab uses the same order with its own HKDF label and transcript hash; both sides must use exactly the same construction." },
  )
  result.trace.push({ title: 'Hybrid: ss_mlkem ‖ ss_ecdh → HKDF-SHA-256', detail: `ML-KEM-768 and X25519 secrets (32 bytes each) with info binding a ${hybrid.senderInfo.transcriptLength}-byte transcript give a 32-byte key; the keys ${hybridMatch ? 'match' : 'differ'}.` })
  result.summary += ` Hybrid X25519 + ML-KEM-768: the 32-byte keys ${hybridMatch ? 'match' : 'differ'}.`
  return result
}

async function runSignature(params, ctx, signer) {
  const times = { keygen: [], sign: [], verify: [] }
  const message = utf8(params.message)
  let last = null
  for (let i = 0; i < params.iterations; i++) {
    const t0 = now()
    const keys = signer.keygen()
    const t1 = now()
    const signature = signer.sign(message, keys.secretKey)
    const t2 = now()
    const valid = signer.verify(signature, message, keys.publicKey)
    const t3 = now()
    times.keygen.push(t1 - t0); times.sign.push(t2 - t1); times.verify.push(t3 - t2)
    last = { keys, signature, valid }
    await ctx.pause()
  }
  const { keys, signature } = last
  const checked = params.tamper ? flipFirstBit(signature) : signature
  const valid = params.tamper ? signer.verify(checked, message, keys.publicKey) : last.valid
  const expectedTone = params.tamper ? tone(!valid) : tone(valid)
  const sizes = compareSizes(params.algorithm, { publicKey: keys.publicKey.length, secretKey: keys.secretKey.length, signature: signature.length })
  return {
    summary: `${params.algorithm}: ${plural(params.iterations, 'run')} of key generation, signing and verification; ${keys.publicKey.length}-byte public key and ${signature.length}-byte signature. Verification ${valid ? 'succeeded' : 'failed'}${params.tamper ? ' after one signature bit was flipped' : ''}.`,
    metrics: [
      { label: 'Public key', value: keys.publicKey.length, unit: 'bytes' },
      { label: 'Signature', value: signature.length, unit: 'bytes' },
      { label: 'Secret key', value: keys.secretKey.length, unit: 'bytes' },
      { label: 'Signature valid', value: valid ? 'yes' : 'no', tone: expectedTone },
      { label: 'Median key generation', value: round(median(times.keygen), 3), unit: 'ms' },
      { label: 'Median signing', value: round(median(times.sign), 3), unit: 'ms' },
      { label: 'Median verification', value: round(median(times.verify), 3), unit: 'ms' },
    ],
    outputs: [
      { label: 'Message', value: params.message, mono: false },
      { label: `Public key (${keys.publicKey.length} bytes)`, value: hexPreview(keys.publicKey) },
      { label: `Signature (${signature.length} bytes)`, value: hexPreview(signature) },
      ...(params.tamper ? [{ label: 'Signature as verified (bit 0 of byte 0 flipped)', value: hexPreview(checked), tone: 'bad' }] : []),
      { label: `Secret key (${keys.secretKey.length} bytes)`, value: hexPreview(keys.secretKey), secret: true },
      { label: 'Verification', value: valid ? 'valid' : 'invalid', tone: expectedTone },
    ],
    tables: [
      sizeTable(params.algorithm, sizes),
      { title: `Timings in this tab (ms, ${plural(params.iterations, 'run')})`, columns: ['Operation', 'Median', 'Min', 'Max', 'Runs'], rows: [timingRow('Key generation', times.keygen), timingRow('Signing', times.sign), timingRow('Verification', times.verify)] },
    ],
    bars: { title: `Median time per operation (ms), ${params.algorithm}`, unit: 'ms', items: [{ label: 'KeyGen', value: round(median(times.keygen), 3) }, { label: 'Sign', value: round(median(times.sign), 3) }, { label: 'Verify', value: round(median(times.verify), 3) }] },
    findings: [
      params.tamper
        ? { tone: valid ? 'bad' : 'good', title: valid ? 'A tampered signature verified' : 'One flipped bit makes verification fail', detail: 'Verification recomputes the check from the signature, the message and the public key; any change to the signature breaks it.' }
        : { tone: valid ? 'good' : 'bad', title: valid ? 'The signature verifies under the public key' : 'Verification failed', detail: `Signed "${params.message}" with the secret key; anyone with the ${keys.publicKey.length}-byte public key can check it.` },
      params.algorithm.startsWith('SLH')
        ? { tone: 'info', title: 'SLH-DSA: tiny keys, large signatures, slow signing', detail: 'Its security rests on the hash function alone (FIPS 205). The "f" (fast) parameter sets sign faster than the "s" (small) ones but produce signatures more than twice as large.' }
        : { tone: 'info', title: 'ML-DSA: lattice signatures of a few kilobytes', detail: 'FIPS 204, based on Module-LWE and Module-SIS. Signing uses rejection sampling, so its time varies from run to run.' },
      { tone: 'info', title: `Sizes match ${SIZES[params.algorithm].standard}`, detail: `${sizes.map(row => `${row.field} ${row.measured} bytes`).join(', ')}.` },
    ],
    secrets: [bytesToHex(keys.secretKey)],
    trace: [
      { title: `KeyGen → ${keys.publicKey.length}-byte public key`, detail: 'The secret key stays in this tab.' },
      { title: `Sign → ${signature.length}-byte signature`, detail: `Message "${params.message}" (${message.length} bytes).` },
      ...(params.tamper ? [{ title: 'Flip one signature bit', detail: 'Bit 0 of byte 0.' }] : []),
      { title: `Verify → ${valid ? 'valid' : 'invalid'}`, detail: 'Verification uses only the public key, the message and the signature.' },
    ],
    visual: { kind: 'signature', algorithm: params.algorithm, publicKey: keys.publicKey.length, signature: signature.length, tamper: params.tamper, valid },
  }
}

function PqcFlow({ visual }) {
  const { t } = useI18n()
  const flipped = visual.tamper ? t(' (1 bit flipped)') : ''
  const rows = visual.kind === 'kem'
    ? [
        { left: t('Receiver: KeyGen'), msg: t('encapsulation key, {n} bytes →', { n: visual.publicKey }), right: t('Sender') },
        { left: t('Receiver'), msg: t('← ciphertext, {n} bytes{flipped}', { n: visual.ciphertext, flipped }), right: t('Sender: Encaps'), bad: visual.tamper },
        { left: t('Receiver: Decaps'), msg: visual.match ? t('same 32-byte shared secret ✓') : t('different 32-byte key ✗ (no error)'), right: t('Sender: shared secret'), good: visual.match, bad: !visual.match },
        ...(visual.hybrid ? [{ left: t('Receiver: hybrid key'), msg: visual.hybrid.match ? t('HKDF-SHA-256(ss_mlkem ‖ ss_ecdh) keys match ✓') : t('hybrid keys differ ✗'), right: t('Sender: hybrid key'), good: visual.hybrid.match, bad: !visual.hybrid.match }] : []),
      ]
    : [
        { left: t('Signer: KeyGen'), msg: t('public key, {n} bytes →', { n: visual.publicKey }), right: t('Verifier') },
        { left: t('Signer: Sign'), msg: t('message + signature, {n} bytes{flipped} →', { n: visual.signature, flipped }), right: t('Verifier'), bad: visual.tamper },
        { left: t('Signer'), msg: visual.valid ? t('signature valid ✓') : t('signature invalid ✗'), right: t('Verifier: Verify'), good: visual.valid, bad: !visual.valid },
      ]
  return <div className="cl-visual cl-flow" role="list" aria-label={t('What crosses the wire with {algorithm}', { algorithm: visual.algorithm })}>
    {rows.map((row, i) => <div key={i} className="cl-flow-row" role="listitem">
      <span>{row.left}</span>
      <span className={`cl-flow-msg ${row.bad ? 'is-bad' : row.good ? 'is-good' : ''}`}>{row.msg}</span>
      <span style={{ textAlign: 'right' }}>{row.right}</span>
    </div>)}
  </div>
}

const pqcAlgorithms = {
  params: {
    algorithm: { type: 'select', label: 'Algorithm', default: 'ML-KEM-768', options: Object.keys(PQC).map(value => ({ value, label: value })), hint: 'ML-KEM is a KEM (FIPS 203); ML-DSA (FIPS 204) and SLH-DSA (FIPS 205) are signatures' },
    message: { type: 'text', label: 'Message', default: 'pq hello', maxLength: 500, required: true, wide: true },
    tamper: { type: 'checkbox', label: 'Tamper with the ciphertext or signature', default: false },
    hybrid: { type: 'checkbox', label: 'Hybrid with X25519', default: false, when: p => PQC[p.algorithm]?.kind === 'kem' },
    iterations: { type: 'number', label: 'Runs', default: 3, min: 1, max: 10 },
  },
  autoRun: false,
  explain: [
    'ML-KEM (FIPS 203) is a key-encapsulation mechanism: KeyGen gives an encapsulation key and a decapsulation key, Encaps turns the encapsulation key into a ciphertext and a 32-byte shared secret, and Decaps recovers the same secret. If the ciphertext was changed, Decaps reports no error: implicit rejection returns a pseudorandom key derived from a secret value and the ciphertext, so the two sides simply hold different keys and the next authenticated decryption fails.',
    'ML-DSA (FIPS 204) is a lattice signature with keys and signatures of a few kilobytes; SLH-DSA (FIPS 205) builds signatures from hash functions only, with tiny keys but signatures of 7 to 50 kB and slower signing. Changing one bit of a signature makes verification fail.',
    'A hybrid combines a classical and a post-quantum key exchange so the result stays secret if either holds. This lab derives a 32-byte key with HKDF-SHA-256 over ss_mlkem ‖ ss_ecdh (the ML-KEM secret first, the order of X25519MLKEM768) with an empty salt and an info string that binds the transcript (both X25519 public keys, the encapsulation key and the ciphertext). SP 800-227 describes approved ways to combine KEM secrets; TLS 1.3 uses the X25519MLKEM768 group (codepoint 0x11EC, RFC 10024).',
    'Everything runs in this tab with @noble/post-quantum and Web Crypto; keys are generated per run and never saved or exported. noble is a widely used open-source implementation that is not yet independently audited; this repository checks it against OpenSSL 3.6 in its tests. Timings are JavaScript in your browser, which coarsens timers; native implementations are much faster.',
  ],
  formulas: [
    { title: 'KEM', equation: '(ek, dk) ← KeyGen();  (K, c) ← Encaps(ek);  K′ ← Decaps(dk, c),  K′ = K unless c was changed' },
    { title: 'Hybrid combiner (this lab)', equation: 'K = HKDF-SHA-256(IKM = ss_mlkem ‖ ss_ecdh, salt = ∅, info = label ‖ SHA-256(transcript), L = 32)' },
  ],
  async run(params, ctx) {
    const primitive = await loadPqc(params.algorithm)
    return PQC[params.algorithm].kind === 'kem' ? runKem(params, ctx, primitive) : runSignature(params, ctx, primitive)
  },
  View({ result }) {
    return result.visual ? <PqcFlow visual={result.visual} /> : null
  },
}

export const TOOLS = { 'pq-compare': pqCompare, lattice, 'pqc-algorithms': pqcAlgorithms }
