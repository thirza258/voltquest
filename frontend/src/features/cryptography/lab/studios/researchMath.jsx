/**
 * Studio H — Advanced Research Studio, mathematical tools: zero-knowledge (course 19), secret-sharing
 * (course 20), mpc (course 28), homomorphic (course 29). Tool interface and result shape:
 * docs/CRYPTOGRAPHY.md §6.1. Every tool here is a toy with teaching values (seeded, BigInt); the
 * homomorphic noise panel adds a model (simulated refresh).
 */
import { useI18n } from '../../../../i18n/index.jsx'
import { bitLength, toBigInt } from '../../../../engine/cryptography/math.js'
import { bytesToHex } from '../../../../engine/cryptography/bytes.js'
import { seeded } from '../../../../engine/cryptography/random.js'
import {
  MAX_CHALLENGE_BITS, MAX_ROUNDS, challengeSpace, cheatingProbability, cheatingTrials, checkGroup, extractSecret, fiatShamirProof,
  findReusedPair, runSession, simulateTranscript, verifyTranscript,
} from '../../../../engine/cryptography/zk.js'
import { MAX_SHARES, MAX_THRESHOLD, MIN_THRESHOLD, candidatePolynomials, checkSharing, evaluate, formatPolynomial, lagrangeAtZero, makePolynomial, makeShares } from '../../../../engine/cryptography/shamir.js'
import { LABEL_BYTES, MAX_PARTIES, checkSumInputs, collusion, formatRatio, garbledAnd, privateSum, sumWraps, truthTable } from '../../../../engine/cryptography/mpc.js'
import {
  MAX_NOISE_BITS, MAX_SECRET_BITS, MIN_NOISE_BITS, MIN_SECRET_BITS, checkPaillierPrimes, paillierAdd, paillierDecrypt, paillierEncrypt,
  paillierKeys, paillierScalar, parseOps, powCost, randomUnit, runNoiseCircuit,
} from '../../../../engine/cryptography/homomorphic.js'

const WHOLE = /^\s*\d+\s*$/
const LIST = /^\s*\d+(?:\s*,\s*\d+)*\s*$/
const OPTIONAL_LIST = /^\s*(?:\d+(?:\s*,\s*\d+)*)?\s*$/
const SEED = { type: 'number', label: 'Seed', min: 0, max: 4294967295, hint: 'Replays the same random choices' }
const yesNo = ok => (ok ? 'yes' : 'no')
/** Independent seeded streams from one seed (prover, verifier, simulator, …). */
const stream = (seed, index) => (Number(seed) + Math.imul(index + 1, 0x9e3779b9)) >>> 0
const listOf = text => String(text).split(',').map(item => item.trim()).filter(Boolean)
const plural = (count, word, many = `${word}s`) => `${count} ${count === 1 ? word : many}`
const SUPERSCRIPT = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' }
const sup = value => String(value).replace(/[-\d]/g, char => SUPERSCRIPT[char])
const decimal = value => (value >= 1e-6 ? String(Number(value.toPrecision(2))) : value.toExponential(1))

/** "2⁻¹⁰ ≈ 0.00098" for powers of two, otherwise "1019⁻² ≈ 9.6e-7". */
function probabilityText(space, exponent) {
  const power = (space & (space - 1n)) === 0n ? `2${sup(-(bitLength(space) - 1) * exponent)}` : `${space}${sup(-exponent)}`
  return `${power} ≈ ${decimal(Number(space) ** -exponent)}`
}

function FlowRows({ rows, label, dim = null }) {
  const { t } = useI18n()
  return <div className="cl-flow" role="list" aria-label={label}>
    {rows.map((row, i) => <div key={i} className="cl-flow-row" role="listitem" style={dim && dim(row) ? { opacity: 0.45 } : undefined}>
      <strong>{t(row.from)}</strong><span className={`cl-flow-msg ${row.tone ? `is-${row.tone}` : ''}`}>{t(row.message)}</span><strong>{t(row.to ?? '')}</strong>
    </div>)}
  </div>
}

// ---------------------------------------------------------------- zero-knowledge (course 19)

function parseGroup(params) {
  return checkGroup({ p: toBigInt(params.p, 'p'), q: toBigInt(params.q, 'q'), g: toBigInt(params.g, 'g'), x: toBigInt(params.x, 'x') })
}

const TRIALS = 4096
const BATCH = 512

function ZeroKnowledgeView({ result, step }) {
  const { t } = useI18n()
  const visual = result.visual
  if (!visual?.rounds?.length) return null
  const index = step !== null && step < visual.rounds.length ? step : 0
  const round = visual.rounds[index]
  const passed = visual.rounds.filter(item => item.verified).length
  const rows = [
    { from: 'Prover', to: 'Verifier', message: `commitment t = ${round.t} →` },
    { from: 'Prover', to: 'Verifier', message: `← challenge c = ${round.c}` },
    { from: 'Prover', to: 'Verifier', message: `response s = ${round.s} →` },
    { from: '', to: '', message: `g^s = ${round.lhs} ${round.verified ? '=' : '≠'} t·y^c = ${round.rhs} · ${round.verified ? 'accepted' : 'rejected'}`, tone: round.verified ? 'good' : 'bad' },
  ]
  return <div className="cl-visual">
    <div className="cl-chars" role="list" aria-label={t('Rounds: {passed} of {total} verified', { passed, total: visual.rounds.length })}>
      {visual.rounds.map((item, i) => <span key={i} role="listitem" className={`cl-char ${i === index ? 'is-current' : ''}`} title={t(item.verified ? 'Round {round}: verified' : 'Round {round}: rejected', { round: item.round })}>
        <span>{item.round}</span><small>{t(item.verified ? 'pass' : 'fail')}</small><strong>{item.verified ? '✓' : '✗'}</strong>
      </span>)}
    </div>
    <p className="cl-hint" style={{ margin: '8px 0' }}>{t('Round {round}', { round: round.round })}{visual.prover === 'cheating' ? ` · ${t('the cheater guessed c′ = {guess} and built t from it', { guess: round.guess })}` : ''}</p>
    <FlowRows rows={rows} label={t('Messages of round {round}', { round: round.round })} />
  </div>
}

const zeroKnowledge = {
  params: {
    p: { type: 'text', label: 'Prime p', default: '2039', maxLength: 20, pattern: WHOLE, required: true, mono: true, hint: 'A prime with q | p − 1 (at most 64 bits)' },
    q: { type: 'text', label: 'Subgroup order q', default: '1019', maxLength: 20, pattern: WHOLE, required: true, mono: true, hint: 'A prime dividing p − 1' },
    g: { type: 'text', label: 'Generator g', default: '4', maxLength: 20, pattern: WHOLE, required: true, mono: true, hint: 'An element of order q' },
    x: { type: 'text', label: 'Secret x', default: '567', maxLength: 20, pattern: WHOLE, required: true, mono: true, hint: '1 ≤ x < q · teaching value, never a real key' },
    rounds: { type: 'number', label: 'Rounds', default: 10, min: 1, max: MAX_ROUNDS },
    challengeBits: { type: 'number', label: 'Challenge bits', default: 1, min: 1, max: MAX_CHALLENGE_BITS },
    prover: { type: 'select', label: 'Prover', default: 'honest', options: [{ value: 'honest', label: 'Honest (knows x)' }, { value: 'cheating', label: 'Cheating (does not know x)' }] },
    reuseNonce: { type: 'checkbox', label: 'Reuse the commitment nonce', default: false },
    seed: { ...SEED, default: 3 },
  },
  validate(params) {
    try {
      return parseGroup(params).error ?? null
    } catch (error) {
      return error.message
    }
  },
  explain: [
    'Schnorr identification proves knowledge of x with y = g^x mod p without revealing x. In each round the prover commits to t = g^r, the verifier sends a random challenge c, and the prover answers s = r + c·x mod q. The verifier accepts when g^s = t·y^c (mod p). An honest prover always passes (completeness).',
    'Soundness: a prover without x can prepare an answer for only one challenge, so it passes a round with probability 1/|C| = 2^−bits and all rounds with 2^−(bits·rounds). If a prover could answer two different challenges for the same t, x = (s₁ − s₂)/(c₁ − c₂) mod q would follow (special soundness). That is also why reusing the nonce r leaks the secret key, the same failure that has exposed ECDSA keys.',
    'Zero knowledge: choosing c and s first and setting t = g^s·y^(−c) gives transcripts that verify and are distributed exactly like real ones, without x. Whatever the verifier sees it could have produced alone, so the transcripts teach it nothing about x (honest-verifier zero knowledge).',
    'Fiat–Shamir makes the proof non-interactive: the prover derives c = H(public values, t) from a hash instead of asking a verifier. RFC 8235 specifies the non-interactive Schnorr proof. This lab uses an 11-bit teaching group where x falls to brute force at once; real proofs use groups of about 256-bit order, typically elliptic curves.',
  ],
  formulas: [
    { title: 'Commitment, response, verification', equation: 't = g^r mod p,  s = r + c·x mod q,  accept iff g^s ≡ t·y^c (mod p)' },
    { title: 'Simulator (no x)', equation: 'choose c, s;  t = g^s · y^(−c) mod p' },
    { title: 'Extraction from a reused r', equation: 'x = (s₁ − s₂)·(c₁ − c₂)⁻¹ mod q' },
  ],
  async run(params, ctx) {
    const checked = parseGroup(params)
    if (checked.error) throw new Error(checked.error)
    const { group, x, y } = checked
    const { rounds, challengeBits, prover, reuseNonce } = params
    const session = runSession({ group, x, y, rounds, challengeBits, prover, reuseNonce, proverRng: seeded(stream(params.seed, 0)), verifierRng: seeded(stream(params.seed, 1)) })
    const space = challengeSpace(group.q, challengeBits)
    const cheating = prover === 'cheating'
    const bound = probabilityText(space, rounds)
    const findings = []
    const outputs = [{ label: 'Public key y = g^x mod p', value: `y = ${group.g}^${x} mod ${group.p} = ${y}` }]
    const pair = findReusedPair(session.transcripts, group.q)
    const tables = [{
      title: 'Transcripts (t, c, s, verified)',
      columns: ['Round', 'Commitment t', ...(cheating ? ['Guessed c′'] : []), 'Challenge c', 'Response s', 'g^s mod p', 't·y^c mod p', 'Verified'],
      rows: session.transcripts.map(item => [item.round, item.t, ...(cheating ? [item.guess] : []), item.c, item.s, item.lhs, item.rhs, yesNo(item.verified)]),
      highlight: pair ? [pair[0].round - 1, pair[1].round - 1] : session.transcripts.flatMap((item, i) => (item.verified ? [] : [i])),
    }]

    // Simulated transcripts: made without x, checked with the verifier's equation.
    const simulator = seeded(stream(params.seed, 2))
    const simulated = Array.from({ length: Math.min(rounds, 8) }, () => {
      const transcript = simulateTranscript(group, y, simulator.bigBelow(space), simulator.bigBelow(group.q))
      return { ...transcript, verified: verifyTranscript(group, y, transcript).ok }
    })
    const simulatedTable = { title: 'Simulated transcripts (made without x)', columns: ['#', 'Commitment t = g^s·y^(−c)', 'Challenge c', 'Response s', 'Verified'], rows: simulated.map((item, i) => [i + 1, item.t, item.c, item.s, yesNo(item.verified)]) }
    tables.push(simulatedTable)

    if (cheating) {
      findings.push(session.accepted
        ? { tone: 'bad', title: 'The cheating prover was lucky', detail: `It guessed every challenge, which happens with probability ${bound}. Use more rounds or more challenge bits.` }
        : { tone: 'good', title: `The verifier caught the cheater in round ${session.firstFailure}`, detail: `A prover without x passes a round only when the verifier's challenge equals its guess (probability 1/${space}). It passes all ${rounds} rounds with probability ${bound}. A real verifier stops at the first failure; the table plays every round to show the pass rate.` })
    } else {
      findings.push({ tone: 'good', title: 'Every round verified (completeness)', detail: 'The prover knows x, so s = r + c·x satisfies g^s = t·y^c for any challenge.' })
    }
    findings.push({ tone: 'info', title: 'Simulated transcripts verify too', detail: `${simulated.filter(item => item.verified).length} of ${simulated.length} transcripts made without x pass the same check and are distributed like real ones: the conversation leaks nothing about x and convinces no third party.` })

    let extraction = null
    if (reuseNonce && !cheating) {
      if (pair) {
        extraction = extractSecret(group, pair[0], pair[1])
        outputs.push({ label: 'Secret extracted from the reused nonce', value: `x = (${pair[0].s} − ${pair[1].s})·(${pair[0].c} − ${pair[1].c})⁻¹ mod ${group.q} = ${extraction.x}`, tone: 'bad' })
        findings.unshift({ tone: 'bad', title: `Reusing r leaked the secret: x = ${extraction.x}`, detail: `Rounds ${pair[0].round} and ${pair[1].round} share t = ${pair[0].t} but have different challenges, so x = (s₁ − s₂)/(c₁ − c₂) mod q = ${extraction.x}${extraction.x === x ? ', the real secret' : ''}. Never reuse a commitment nonce.` })
      } else {
        findings.unshift({ tone: 'warn', title: 'Same nonce, but no two different challenges yet', detail: 'Every round got the same challenge, so the equations coincide. Add rounds or challenge bits and x falls out.' })
      }
    } else if (reuseNonce && cheating) {
      findings.push({ tone: 'info', title: 'A cheater cannot answer two challenges', detail: 'The cheating prover reused its commitment, but it can answer only the challenge it guessed. Two accepting answers for one t would reveal x (special soundness), which it does not know.' })
    }

    let bars
    if (cheating) {
      const rng = seeded(stream(params.seed, 4))
      const survived = Array(rounds).fill(0)
      for (let done = 0; done < TRIALS; done += BATCH) {
        cheatingTrials({ group, y, rounds, challengeBits, trials: BATCH, rng, survived })
        await ctx.pause()
      }
      bars = {
        title: `Cheating prover: share of ${TRIALS} sessions that pass the first k rounds (bars) and the theory |C|^−k (marks)`,
        unit: '% of sessions',
        items: survived.map((count, k) => ({ label: String(k + 1), value: Number(((100 * count) / TRIALS).toFixed(3)), tone: 'warn' })),
        reference: survived.map((_, k) => ({ value: Number((100 * Number(space) ** -(k + 1)).toPrecision(4)) })),
        referenceLabel: 'Theory (%)',
      }
      findings.push({ tone: 'info', title: `Measured: ${survived[0]} of ${TRIALS} cheating sessions passed round 1, ${survived[rounds - 1]} passed all ${rounds}`, detail: `Expected about ${(TRIALS / Number(space)).toFixed(1)} and ${decimal(TRIALS * cheatingProbability(group.q, challengeBits, rounds))}: every round keeps about 1 in ${space} of the survivors.` })
    }
    if ((1n << BigInt(challengeBits)) > group.q) findings.push({ tone: 'info', title: `Challenge space capped at q = ${group.q}`, detail: `2^${challengeBits} exceeds q, but c and c + q are the same exponent, so challenges are drawn from 0…q − 1.` })

    const fiat = fiatShamirProof(group, x, y, 1n + seeded(stream(params.seed, 3)).bigBelow(group.q - 1n))
    outputs.push({ label: 'Fiat–Shamir proof (non-interactive)', value: `t = ${fiat.t}, c = SHA-256(p, q, g, y, t) mod q = ${fiat.c}, s = ${fiat.s} → ${fiat.verified ? 'verifies' : 'fails'}` })
    findings.push({ tone: 'warn', title: 'Teaching group', detail: `p has ${bitLength(group.p)} bits and q has ${bitLength(group.q)}: x can be found by trying every exponent. Real Schnorr proofs (RFC 8235) use groups of about 256-bit order.` })

    const trace = session.transcripts.map(item => ({
      title: `Round ${item.round}: t = ${item.t}, c = ${item.c}, s = ${item.s} → ${item.verified ? 'accepted' : 'rejected'}`,
      detail: cheating
        ? `The cheater guessed c′ = ${item.guess}, picked s = ${item.s} and sent t = g^s·y^(−c′) mod p = ${item.t}. The verifier sent c = ${item.c}${item.c === item.guess ? ', the guessed value' : `, not ${item.guess}`}. Check: g^s mod p = ${item.lhs}, t·y^c mod p = ${item.rhs}.`
        : `The prover picked r = ${item.r}${reuseNonce && item.round > 1 ? ' (reused)' : ''} and sent t = g^r mod p = ${item.t}. The verifier sent c = ${item.c}. The prover answered s = r + c·x mod q = (${item.r} + ${item.c}·${x}) mod ${group.q} = ${item.s}. Check: g^s mod p = ${item.lhs}, t·y^c mod p = ${item.rhs}.`,
    }))
    trace.push({ title: 'Simulator: accepting transcripts without x', detail: 'Choose c and s at random, then t = g^s·y^(−c) mod p. The check g^s = t·y^c holds by construction.', table: simulatedTable })
    if (extraction) trace.push({ title: `Extraction: x = ${extraction.x}`, detail: `s₁ − s₂ = ${extraction.numerator} (mod q), c₁ − c₂ = ${extraction.denominator}, (c₁ − c₂)⁻¹ = ${extraction.inverse}, x = ${extraction.numerator}·${extraction.inverse} mod ${group.q} = ${extraction.x}.` })
    trace.push({ title: `Fiat–Shamir: c = H(…) mod q = ${fiat.c}`, detail: `SHA-256("${fiat.input}") = ${fiat.hash}; as an integer mod q this is c = ${fiat.c}; s = ${fiat.s}.` })

    return {
      summary: cheating
        ? `A prover without x ${session.accepted ? `passed all ${rounds} rounds by luck` : `was rejected in round ${session.firstFailure} of ${rounds}`}; it passes every round with probability ${bound}.`
        : `An honest prover with y = ${y} convinced the verifier in ${plural(rounds, 'round')}${extraction ? `, but reusing the nonce leaked x = ${extraction.x}` : ''}; simulated transcripts made without x verify the same way.`,
      labels: ['toy'],
      metrics: [
        { label: 'Public key y', value: y },
        { label: 'Challenge space |C|', value: space },
        { label: 'Rounds verified', value: `${session.passed} / ${rounds}` },
        { label: 'Verdict', value: session.accepted ? 'accepted' : 'rejected', tone: session.accepted === !cheating ? 'good' : 'bad' },
        { label: 'Cheater passes all rounds', value: bound },
      ],
      outputs,
      tables,
      bars,
      findings,
      trace,
      visual: { prover, rounds: session.transcripts.map(item => ({ round: item.round, t: String(item.t), c: String(item.c), s: String(item.s), guess: String(item.guess ?? ''), lhs: String(item.lhs), rhs: String(item.rhs), verified: item.verified })) },
    }
  },
  View: ZeroKnowledgeView,
}

// ---------------------------------------------------------------- secret-sharing (course 20)

function parseSharing(params) {
  const secret = toBigInt(params.secret, 'The secret')
  const prime = toBigInt(params.prime, 'The prime')
  const error = checkSharing({ secret, prime, threshold: params.threshold, shares: params.shares })
  if (error) return { error }
  let coefficients = null
  if (String(params.coefficients).trim()) {
    coefficients = listOf(params.coefficients).map(item => toBigInt(item, 'A coefficient'))
    if (coefficients.length !== params.threshold - 1) return { error: `Give k − 1 = ${params.threshold - 1} coefficients (a₁…a_${params.threshold - 1}), or leave Coefficients empty for seeded ones.` }
    if (coefficients.some(a => a >= prime)) return { error: `Every coefficient must be below the prime ${prime}.` }
  }
  const selected = listOf(params.selected).map(Number)
  if (!selected.length) return { error: 'Choose at least one share.' }
  if (selected.some(i => !Number.isInteger(i) || i < 1 || i > params.shares)) return { error: `Share numbers must be 1-${params.shares}.` }
  if (new Set(selected).size !== selected.length) return { error: 'Each share can be used once.' }
  return { secret, prime, coefficients, selected }
}

const fraction = (value, prime) => Number((value * 10000n) / prime) / 10000

function SharesPlot({ visual }) {
  const { t } = useI18n()
  if (!visual?.points?.length) return null
  const { points, prime, secret, used, alternative } = visual
  const n = points.length - 1
  const left = 52, right = 350, top = 12, bottom = 186
  const px = x => left + ((right - left) * x) / Math.max(1, n)
  const py = share => bottom - (bottom - top) * share
  const chosen = new Set(used)
  const description = t('Polynomial over the field of size {prime}: f(0) = {secret} is the secret; shares {shares}; shares used: {used}.', {
    prime, secret, shares: points.slice(1).map(point => `(${point.x}, ${point.y})`).join(', '), used: used.join(', '),
  }) + (alternative ? ` ${t('Dashed squares: another polynomial through the used shares, with f(0) = {other}.', { other: alternative.secret })}` : '')
  return <div className="cl-visual">
    <svg className="cl-svg" viewBox="0 0 360 220" width="100%" role="img" aria-label={description}>
      <line x1={left} y1={bottom} x2={right} y2={bottom} stroke="var(--wb-border-strong)" />
      <line x1={left} y1={top} x2={left} y2={bottom} stroke="var(--wb-border-strong)" />
      <text x={left - 4} y={bottom} textAnchor="end">0</text>
      <text x={left - 4} y={top + 8} textAnchor="end">{visual.maxLabel.length > 8 ? `≈2^${visual.maxBits}` : visual.maxLabel}</text>
      {points.map(point => <text key={point.x} x={px(point.x)} y={bottom + 14} textAnchor="middle">{point.x}</text>)}
      <text x={(left + right) / 2} y={214} textAnchor="middle">{t('x (share number); height = f(x) mod p')}</text>
      {alternative && alternative.points.map(point => <rect key={`alt-${point.x}`} x={px(point.x) - 5} y={py(point.share) - 5} width={10} height={10} fill="none" stroke="var(--wb-warning)" strokeDasharray="2 2"><title>{`f′(${point.x}) = ${point.y}`}</title></rect>)}
      {points.map(point => {
        if (point.x === 0) {
          const cx = px(0), cy = py(point.share)
          return <polygon key="secret" points={`${cx},${cy - 7} ${cx + 7},${cy} ${cx},${cy + 7} ${cx - 7},${cy}`} fill="var(--wb-accent)"><title>{`${t('secret')} f(0) = ${secret}`}</title></polygon>
        }
        const used_ = chosen.has(point.x)
        return <circle key={point.x} cx={px(point.x)} cy={py(point.share)} r={used_ ? 6 : 5} fill={used_ ? 'var(--wb-success)' : 'none'} stroke={used_ ? 'var(--wb-success)' : 'var(--wb-muted)'} strokeWidth="2"><title>{`${t(used_ ? 'share used' : 'share not used')} (${point.x}, ${point.y})`}</title></circle>
      })}
    </svg>
    <p className="cl-hint">{t('◆ secret f(0) · ● share used · ○ share not used')}{alternative ? ` · ${t('□ another polynomial through the used shares')}` : ''}</p>
  </div>
}

const secretSharing = {
  params: {
    secret: { type: 'text', label: 'Secret', default: '1234', maxLength: 39, pattern: WHOLE, required: true, mono: true, hint: '0 ≤ secret < prime · teaching value' },
    prime: { type: 'text', label: 'Prime field', default: '7919', maxLength: 39, pattern: WHOLE, required: true, mono: true, hint: 'A prime larger than the secret and n (at most 128 bits)' },
    threshold: { type: 'number', label: 'Threshold k', default: 3, min: MIN_THRESHOLD, max: MAX_THRESHOLD },
    shares: { type: 'number', label: 'Shares n', default: 5, min: MIN_THRESHOLD, max: MAX_SHARES, hint: 'k-12' },
    coefficients: { type: 'text', label: 'Coefficients', default: '', maxLength: 300, pattern: OPTIONAL_LIST, mono: true, wide: true, hint: 'Empty = seeded random a₁…a_(k−1); or k − 1 comma-separated values, e.g. 166,94' },
    seed: { ...SEED, default: 9 },
    selected: { type: 'text', label: 'Shares used', default: '1,3,5', maxLength: 40, pattern: LIST, required: true, mono: true, hint: 'Share numbers (x values), comma-separated' },
  },
  validate(params) {
    try {
      return parseSharing(params).error ?? null
    } catch (error) {
      return error.message
    }
  },
  explain: [
    "Shamir's scheme hides the secret as the constant term of a random polynomial f of degree k − 1 over a prime field: f(x) = s + a₁x + … + a_(k−1)x^(k−1) mod p. Share i is the point (i, f(i)). Any k points determine the polynomial, so any k shares rebuild the secret.",
    'Reconstruction uses Lagrange interpolation at x = 0: s = Σ y_j·λ_j with λ_j = Π_(m≠j) x_m/(x_m − x_j) mod p. Division is multiplication by a modular inverse, which exists because p is prime.',
    'With k − 1 shares, every possible secret still has exactly one polynomial of degree k − 1 through those points and (0, s′), so the shares say nothing about s: the scheme is information-theoretically secure, not just hard to break.',
    'Shamir alone does not detect a wrong or malicious share: reconstruction silently returns a wrong secret. Verifiable secret sharing (Feldman, Pedersen) adds checks. Threshold cryptography goes further and never rebuilds the key: FROST (RFC 9591) produces Schnorr signatures from t of n key shares.',
  ],
  formulas: [
    { title: 'Dealing', equation: 'f(x) = s + a₁x + … + a_(k−1)x^(k−1) mod p,  share i = (i, f(i))' },
    { title: 'Lagrange at zero', equation: 's = Σ_j y_j · Π_(m≠j) x_m / (x_m − x_j)  (mod p)' },
  ],
  run(params) {
    const parsed = parseSharing(params)
    if (parsed.error) throw new Error(parsed.error)
    const { secret, prime, coefficients, selected } = parsed
    const k = params.threshold
    const poly = makePolynomial({ secret, prime, threshold: k, coefficients, rng: seeded(params.seed) })
    const shares = makeShares(poly, params.shares, prime)
    const used = selected.map(i => shares[i - 1])
    const enough = used.length >= k
    const lagrange = lagrangeAtZero(used, prime)
    const outputs = [
      { label: `Polynomial of degree ${k - 1} (teaching value)`, value: `f(x) = ${formatPolynomial(poly)} mod ${prime}` },
      { label: 'Shares (x, f(x))', value: shares.map(share => `(${share.x}, ${share.y})`).join(', ') },
      enough
        ? { label: `Secret rebuilt from shares ${selected.join(', ')}`, value: lagrange.secret, tone: lagrange.secret === secret ? 'good' : 'bad' }
        : { label: `Value at 0 from only ${plural(used.length, 'share')} (not the secret)`, value: lagrange.secret, tone: 'warn' },
    ]
    const tables = [
      { title: 'Shares', columns: ['Share', 'x', 'f(x) mod p', 'Used'], rows: shares.map(share => [Number(share.x), share.x, share.y, yesNo(selected.includes(Number(share.x)))]), highlight: selected.map(i => i - 1) },
      { title: 'Lagrange interpolation at x = 0', columns: ['x_j', 'y_j', 'Π x_m', 'Π (x_m − x_j)', 'Inverse', 'Weight λ_j', 'y_j·λ_j', 'Running sum'], rows: lagrange.terms.map(term => [term.x, term.y, term.numerator, term.denominator, term.inverse, term.lambda, term.term, term.running]) },
    ]
    const findings = []
    const trace = lagrange.terms.map(term => ({
      title: `Share x = ${term.x}: weight λ = ${term.lambda}, term y·λ = ${term.term}`,
      detail: `λ = Π x_m / Π (x_m − x_j) = ${term.numerator} / ${term.denominator} = ${term.numerator} · ${term.inverse} mod ${prime} = ${term.lambda}. Term y·λ = ${term.y} · ${term.lambda} mod ${prime} = ${term.term}; running sum ${term.running}.`,
    }))
    let alternative = null
    if (enough) {
      findings.push(lagrange.secret === secret
        ? { tone: 'good', title: `${used.length} shares rebuild the secret ${secret}`, detail: `Any ${k} of the ${params.shares} shares work: try another selection in Shares used. The weights change, the secret does not.` }
        : { tone: 'bad', title: 'Reconstruction failed', detail: 'The shares do not lie on one polynomial.' })
    } else {
      const sampler = seeded(stream(params.seed, 1))
      const pool = [0n, 1n, secret, prime - 1n, sampler.bigBelow(prime), sampler.bigBelow(prime), sampler.bigBelow(prime)]
      const candidates = candidatePolynomials(used, prime, [...new Map(pool.map(value => [String(value), value])).values()])
      tables.push({ title: `Every candidate secret fits the ${plural(used.length, 'share')}`, columns: ['Candidate secret', 'Polynomial through (0, candidate) and the shares', 'Passes through every used share'], rows: candidates.map(item => [item.secret, formatPolynomial(item.coefficients), yesNo(item.consistent)]), highlight: candidates.findIndex(item => item.secret === secret) })
      findings.push({ tone: 'good', title: `${used.length} of k = ${k} shares reveal nothing`, detail: `All ${candidates.length} candidate secrets, the real one among them, have a polynomial of degree ≤ ${k - 1} through these shares: every secret in 0…${prime - 1n} remains possible.` })
      findings.push({ tone: 'warn', title: `Interpolating too few shares gives ${lagrange.secret}`, detail: 'That is the value of the lowest-degree polynomial through the chosen points, not the secret.' })
      candidates.forEach(item => trace.push({ title: `Candidate ${item.secret}: f′(x) = ${formatPolynomial(item.coefficients)}`, detail: `f′ passes through ${used.map(point => `(${point.x}, ${point.y})`).join(', ')}: ${yesNo(item.consistent)}.` }))
      const other = candidates.find(item => item.secret !== secret)
      if (other) alternative = { secret: String(other.secret), points: [0n, ...shares.map(point => point.x)].map(x => ({ x: Number(x), y: String(evaluate(other.coefficients, x, prime)), share: fraction(evaluate(other.coefficients, x, prime), prime) })) }
    }
    findings.push({ tone: 'info', title: 'No integrity check', detail: 'A changed share gives a different, wrong secret without any warning. Verifiable secret sharing adds commitments that let holders check their shares.' })
    findings.push({ tone: 'warn', title: 'Teaching values', detail: `Shamir's secrecy does not depend on the field size, but this ${bitLength(prime)}-bit field and the displayed polynomial are teaching values; real systems share random keys over large fields (or byte by byte) and authenticate the shares.` })
    return {
      summary: enough
        ? `${used.length} of ${params.shares} shares (threshold ${k}) rebuild the secret ${lagrange.secret} by Lagrange interpolation over the field of size ${prime}.`
        : `${plural(used.length, 'share')} (threshold ${k}) cannot rebuild the secret: a polynomial fits them for every candidate secret.`,
      labels: ['toy'],
      metrics: [
        { label: 'Threshold k', value: k },
        { label: 'Shares n', value: params.shares },
        { label: 'Shares used', value: used.length, tone: enough ? 'good' : 'warn' },
        { label: 'Field size', value: bitLength(prime), unit: 'bits' },
      ],
      outputs,
      tables,
      findings,
      trace,
      visual: {
        points: [{ x: 0n, y: secret }, ...shares].map(point => ({ x: Number(point.x), y: String(point.y), share: fraction(point.y, prime) })),
        prime: String(prime), maxLabel: String(prime - 1n), maxBits: bitLength(prime - 1n), secret: String(secret), used: selected, alternative,
      },
    }
  },
  View({ result }) {
    return <SharesPlot visual={result.visual} />
  },
}

// ---------------------------------------------------------------- mpc (course 28)

/** Fictional parties (the course's clinics): Alder, Birch, Cedar, … */
const PARTY_NAMES = ['Alder', 'Birch', 'Cedar', 'Dogwood', 'Elm', 'Fir', 'Ginkgo', 'Hazel', 'Ivy', 'Juniper']
const party = i => PARTY_NAMES[i]

function parseAverage(params) {
  const inputs = listOf(params.salaries).map(item => toBigInt(item, 'A salary'))
  const modulus = toBigInt(params.modulus, 'The share modulus')
  const error = checkSumInputs(inputs, modulus)
  if (error) return { error }
  if (params.collude === 'two' && inputs.length < 3) return { error: 'Collusion of two parties needs at least three parties.' }
  return { inputs, modulus }
}

/** "83000" when exact, "39309.33" otherwise. */
const average = (total, n) => (total % n === 0n ? String(total / n) : formatRatio(total, n))

function MpcView({ result, step }) {
  const { t } = useI18n()
  const visual = result.visual
  if (!visual) return null
  if (visual.panel === 'garbled') {
    return <div className="cl-visual">
      <FlowRows rows={visual.flow} label={t('Garbled AND gate message flow')} />
      <table className="cl-table" style={{ marginTop: 10 }}>
        <caption>{t('Garbled table as the evaluator sees it: only one row opens')}</caption>
        <thead><tr><th scope="col">{t('Row')}</th><th scope="col">{t('Ciphertext')}</th><th scope="col">{t('Evaluator')}</th></tr></thead>
        <tbody>{visual.table.map(row => <tr key={row.row} className={row.opened ? 'is-highlight' : ''}><td>{row.row}</td><td>{row.hex}</td><td>{t(row.opened ? 'opened: one output label' : 'locked')}</td></tr>)}</tbody>
      </table>
    </div>
  }
  const focus = step !== null && step < visual.parties ? party(step) : null
  return <div className="cl-visual">
    <FlowRows rows={visual.flow.slice(0, 40)} label={t('Message exchange of the private sum: {count} messages', { count: visual.flow.length })} dim={focus ? row => row.from !== focus : null} />
    {visual.flow.length > 40 && <p className="cl-hint">{t('Showing 40 of {count} messages; the message log table lists all.', { count: visual.flow.length })}</p>}
  </div>
}

function runAverage(params) {
  const parsed = parseAverage(params)
  if (parsed.error) throw new Error(parsed.error)
  const { inputs, modulus } = parsed
  const n = inputs.length
  const run = privateSum({ inputs, modulus, rng: seeded(params.seed) })
  const trueTotal = inputs.reduce((sum, value) => sum + value, 0n)
  const wraps = sumWraps(inputs, modulus)
  const mean = average(run.total, BigInt(n))
  const tables = [
    { title: 'All shares (an omniscient view: no party sees this table)', columns: ['Party', 'Input (private)', ...inputs.map((_, j) => `Share for ${party(j)}`), 'Row sum mod M'], rows: run.shares.map((row, i) => [party(i), inputs[i], ...row, row.reduce((sum, value) => sum + value, 0n) % modulus]) },
    { title: 'Message log', columns: ['#', 'Round', 'From', 'To', 'Value'], rows: run.messages.map((item, i) => [i + 1, item.phase === 'share' ? '1: shares' : '2: local sums', party(item.from), item.to === null ? 'everyone' : party(item.to), item.value]) },
    { title: "Each party's view", columns: ['Party', 'Own input', 'Kept share', 'Shares received', 'Local sum', 'Learns'], rows: run.views.map(view => [party(view.party), view.input, view.kept, view.received.map(item => `${party(item.from)}: ${item.value}`).join(', '), view.localSum, `total ${run.total}, hence the others' sum ${run.total - view.input}`]) },
  ]
  const findings = []
  if (wraps) {
    findings.push({ tone: 'bad', title: `The total wrapped around the modulus: ${trueTotal} mod ${modulus} = ${run.total}`, detail: `Every salary fits below M = ${modulus}, but their sum ${trueTotal} does not, and the shares only determine the sum mod M. The reconstructed average ${mean} is wrong. Choose a modulus above the largest possible total (n × the largest salary).` })
  }
  findings.push({ tone: 'good', title: 'Each received share is uniformly random', detail: `Every value a party receives is uniform in 0…M − 1 (M = ${modulus}), whatever the salary behind it. Only all ${n} shares of one input together mean anything.` })
  findings.push({ tone: 'info', title: 'The output itself reveals something', detail: `Every party learns the total ${run.total}, so each can compute the sum of the others' inputs. MPC hides everything except what the result implies.` })
  const trace = run.shares.map((row, i) => ({
    title: `${party(i)} splits ${inputs[i]} into ${n} shares`,
    detail: `${party(i)} draws ${n - 1} random values mod M, keeps ${row[i]} = input − the others mod M, so ${row.join(' + ')} ≡ ${inputs[i]} (mod ${modulus}). It sends one share to each of the other ${n - 1} parties.`,
  }))
  run.localSums.forEach((sum, j) => trace.push({ title: `${party(j)} adds the shares it holds: local sum ${sum}`, detail: `${run.shares.map(row => row[j]).join(' + ')} mod ${modulus} = ${sum}. It looks random: it mixes one share of every input.` }))
  trace.push({ title: 'Message exchange: every party publishes its local sum', detail: `${run.localSums.map((sum, j) => `${party(j)}: ${sum}`).join(', ')}.` })
  trace.push({ title: `Reconstruction: total ${run.total}, average ${mean}`, detail: `${run.localSums.join(' + ')} mod ${modulus} = ${run.total}; ${run.total} / ${n} = ${mean}.${wraps ? ` The real total ${trueTotal} exceeds the modulus, so this is wrong.` : ''}` })
  const outputs = [
    { label: 'Total (reconstructed from the local sums)', value: run.total, tone: wraps ? 'bad' : 'good' },
    { label: 'Average', value: mean, tone: wraps ? 'bad' : 'good' },
    { label: 'Local sums published in round 2', value: run.localSums.map((sum, j) => `${party(j)}: ${sum}`).join(', ') },
  ]
  if (params.collude === 'two') {
    const coalition = collusion(run, [0, 1])
    tables.push({ title: `What colluding ${party(0)} and ${party(1)} hold`, columns: ['Honest party', `Its shares held by ${party(0)} and ${party(1)}`, 'Shares they miss', 'Learned from the output'], rows: coalition.sharesHeld.map(item => [party(item.party), item.held.map(held => `${party(held.holder)}: ${held.value}`).join(', '), item.missing, coalition.revealed ? `exactly ${coalition.revealed.value}` : 'only the sum of the honest inputs']) })
    outputs.push({ label: `${party(0)} + ${party(1)} compute: total − their own salaries`, value: `${run.total} − ${inputs[0]} − ${inputs[1]} = ${coalition.learnedSum}`, tone: coalition.revealed ? 'bad' : 'warn' })
    findings.unshift(coalition.revealed
      ? { tone: 'bad', title: `${party(0)} and ${party(1)} together learn ${party(coalition.revealed.party)}'s salary: ${coalition.revealed.value}`, detail: `Their shares of ${party(coalition.revealed.party)}'s salary are still random (they miss the share it kept), but the total minus their own salaries is the third salary. No protocol message contained it: with three parties, any two colluders learn the third input from the output alone.` }
      : { tone: 'warn', title: `${party(0)} and ${party(1)} together learn only ${coalition.learnedSum}, the sum of ${coalition.honest.length} honest salaries`, detail: 'Each honest salary stays hidden while at least two honest parties remain; n − 1 colluders would learn the last one.' })
    trace.push({ title: `Collusion of ${party(0)} and ${party(1)}`, detail: `They pool their salaries ${inputs[0]} and ${inputs[1]} with the total ${run.total}: ${run.total} − ${inputs[0]} − ${inputs[1]} = ${coalition.learnedSum}.` })
  }
  findings.push({ tone: 'warn', title: 'Semi-honest model', detail: 'The parties follow the protocol. A party that publishes a wrong local sum changes the result unnoticed; actively secure protocols (for example SPDZ) add MACs to the shares.' })
  const flow = [
    ...run.messages.filter(item => item.phase === 'share').map(item => ({ from: party(item.from), to: party(item.to), message: `share ${item.value} →` })),
    ...run.messages.filter(item => item.phase === 'broadcast').map(item => ({ from: party(item.from), to: 'everyone', message: `local sum ${item.value} →`, tone: 'good' })),
  ]
  return {
    summary: wraps
      ? `The ${n} salaries add up to ${trueTotal}, more than the share modulus ${modulus}, so the reconstructed total wrapped to ${run.total} and the average ${mean} is wrong.`
      : `${n} parties computed their average salary ${mean} from additive shares mod ${modulus}; no party saw another's salary${params.collude === 'two' ? `, but colluding ${party(0)} and ${party(1)} can subtract theirs from the total` : ''}.`,
    labels: ['toy'],
    metrics: [
      { label: 'Parties', value: n },
      { label: 'Messages', value: run.messages.length },
      { label: 'Share modulus', value: bitLength(modulus - 1n), unit: 'bits' },
      { label: 'Average', value: mean, tone: wraps ? 'bad' : 'good' },
    ],
    outputs,
    tables,
    findings,
    trace,
    visual: { panel: 'average', parties: n, flow },
  }
}

function runGarbled(params) {
  const a = params.andA, b = params.andB
  const run = garbledAnd({ a, b, rng: seeded(params.seed) })
  const hex = bytes => bytesToHex(bytes)
  const all = truthTable(run.keys)
  const correct = all.every(row => row.output === (row.a & row.b) && row.validLabel)
  const tables = [
    { title: "Garbler's wire labels (the evaluator never sees the unused ones)", columns: ['Wire', 'Label for 0', 'Label for 1', 'Permute bit π'], rows: ['a', 'b', 'out'].map(wire => [wire, hex(run.keys.labels[wire][0]), hex(run.keys.labels[wire][1]), run.keys.permute[wire]]) },
    { title: 'Garbled rows (garbler only: which inputs each row encodes)', columns: ['Row = 2·colour_a + colour_b', 'a', 'b', 'Holds the label of a AND b =', 'Ciphertext'], rows: run.garbled.rows.map(row => [row.row, row.va, row.vb, row.out, hex(row.ciphertext)]), highlight: run.result.row },
    { title: "Evaluator's view: one label per wire", columns: ['Wire', 'Label held', 'Colour bit', 'Value it stands for'], rows: [['a', hex(run.view.a.label), run.view.a.color, 'unknown to the evaluator'], ['b', hex(run.view.b.label), run.view.b.color, 'unknown to the evaluator'], ['out', hex(run.view.out.label), run.view.out.color, `${run.output} after decoding (π_out = ${run.view.decode})`]] },
    { title: 'Same garbling, all four inputs', columns: ['a', 'b', 'Row opened', 'Output', 'Correct label'], rows: all.map(row => [row.a, row.b, row.row, row.output, yesNo(row.validLabel)]) },
  ]
  const flow = [
    { from: 'Garbler', to: 'Evaluator', message: `garbled table: 4 rows of ${LABEL_BYTES + 1} bytes →` },
    { from: 'Garbler', to: 'Evaluator', message: `label for its input a (colour ${run.view.a.color}) →` },
    { from: 'Garbler', to: 'Evaluator', message: `⇄ oblivious transfer (simulated): label for b (colour ${run.view.b.color})` },
    { from: 'Evaluator', to: '', message: `opens row ${run.result.row} only → output label (colour ${run.view.out.color})`, tone: 'good' },
    { from: 'Evaluator', to: 'Garbler', message: `output colour ${run.view.out.color} → decoded: ${a} AND ${b} = ${run.output}`, tone: run.output === run.expected ? 'good' : 'bad' },
  ]
  const findings = [
    { tone: 'good', title: 'The evaluator holds one label per wire', detail: `Its two input labels open row ${run.result.row} only. Under the same labels the other rows give bytes that match no wire label (${run.otherRows.map(item => `row ${item.row}: ${item.matchesLabel ? 'a label' : 'no label'}`).join(', ')}), so it learns a AND b and nothing about which inputs it held.` },
    { tone: 'info', title: 'Point-and-permute', detail: 'The colour bit of a label is its value XOR a random permute bit, so a row position says nothing about the inputs and the evaluator decrypts one row instead of trying four.' },
    { tone: correct ? 'good' : 'bad', title: correct ? 'AND is correct for all four inputs' : 'The garbled gate is wrong', detail: 'The same garbled table evaluated on 00, 01, 10 and 11 gives 0, 0, 0, 1.' },
    { tone: 'warn', title: 'Simulated oblivious transfer, semi-honest parties', detail: "Here the evaluator's label for b is handed over directly; a real protocol fetches it by oblivious transfer (course 30) so the garbler does not learn b. A garbled circuit is used once: two labels of one wire would expose its values." },
  ]
  const trace = [
    { title: 'Garbler picks two random labels per wire and a permute bit', detail: `Labels are ${LABEL_BYTES} bytes; π_a = ${run.keys.permute.a}, π_b = ${run.keys.permute.b}, π_out = ${run.keys.permute.out}. The colour of label W^v is v ⊕ π.` },
    ...run.garbled.rows.map(row => ({ title: `Garbled row ${row.row}: a = ${row.va}, b = ${row.vb} → label of ${row.out}`, detail: `Row ${row.row} = (W_out^${row.out} ‖ colour ${row.out ^ run.keys.permute.out}) XOR SHA-256(W_a^${row.va} ‖ W_b^${row.vb} ‖ gate ‖ row), first ${LABEL_BYTES + 1} bytes = ${hex(row.ciphertext)}.` })),
    { title: 'Garbler sends the table and the label of its input', detail: `Label for a = ${a} with colour ${run.view.a.color}; the label for b = ${b} arrives by oblivious transfer (simulated here).` },
    { title: `Evaluator opens row ${run.result.row} = 2·${run.view.a.color} + ${run.view.b.color}`, detail: `The permute (colour) bits of its two labels choose the row. It XORs the row with SHA-256 of its two labels and gets label ${hex(run.view.out.label)} with colour ${run.view.out.color}.` },
    { title: `Decoding: colour ${run.view.out.color} ⊕ π_out ${run.view.decode} = ${run.output}`, detail: `a AND b = ${a} AND ${b} = ${run.expected}.` },
  ]
  return {
    summary: `A garbled AND gate evaluated a = ${a}, b = ${b} to ${run.output}: the evaluator opened one of four rows and never held both labels of any wire.`,
    labels: ['toy'],
    metrics: [
      { label: 'a AND b', value: run.output, tone: run.output === run.expected ? 'good' : 'bad' },
      { label: 'Rows opened', value: '1 of 4' },
      { label: 'Label size', value: LABEL_BYTES * 8, unit: 'bits' },
      { label: 'Garbled table', value: 4 * (LABEL_BYTES + 1), unit: 'bytes' },
    ],
    outputs: [
      { label: 'Garbled table (rows 0-3)', value: run.garbled.table.map(hex).join('\n') },
      { label: 'Evaluator decrypts', value: `row ${run.result.row} → label ${hex(run.view.out.label)}, colour ${run.view.out.color}` },
      { label: 'Decoded output', value: `${a} AND ${b} = ${run.output}`, tone: run.output === run.expected ? 'good' : 'bad' },
    ],
    tables,
    findings,
    trace,
    visual: { panel: 'garbled', flow, table: run.garbled.table.map((bytes, row) => ({ row, hex: hex(bytes), opened: row === run.result.row })) },
  }
}

const mpc = {
  params: {
    panel: { type: 'tabs', label: 'Computation', default: 'average', options: [{ value: 'average', label: 'Private average' }, { value: 'garbled', label: 'Garbled AND gate' }] },
    salaries: { type: 'text', label: 'Salaries', default: '82000,95000,72000', maxLength: 200, pattern: LIST, required: true, mono: true, wide: true, hint: `2-${MAX_PARTIES} values, one per party (Alder, Birch, Cedar, …), each below the share modulus`, when: p => p.panel === 'average' },
    modulus: { type: 'text', label: 'Share modulus', default: '4294967296', maxLength: 40, pattern: WHOLE, required: true, mono: true, hint: 'M = 2³² by default (2 to 2¹²⁸)', when: p => p.panel === 'average' },
    seed: { ...SEED, default: 4 },
    collude: { type: 'select', label: 'Collusion', default: 'none', options: [{ value: 'none', label: 'None' }, { value: 'two', label: 'Two parties (Alder and Birch)' }], when: p => p.panel === 'average' },
    andA: { type: 'number', label: 'Input a', default: 1, min: 0, max: 1, hint: "Garbler's bit", when: p => p.panel === 'garbled' },
    andB: { type: 'number', label: 'Input b', default: 0, min: 0, max: 1, hint: "Evaluator's bit", when: p => p.panel === 'garbled' },
  },
  validate(params) {
    if (params.panel !== 'average') return null
    try {
      return parseAverage(params).error ?? null
    } catch (error) {
      return error.message
    }
  },
  explain: [
    'Secure multi-party computation lets parties compute a function of their private inputs and learn only the result. Additive secret sharing splits each input v into n random shares that sum to v modulo M; any n − 1 of them are uniformly random and reveal nothing.',
    'For a sum, every party adds the shares it holds and publishes that local sum; the local sums add up to the total modulo M. The modulus must exceed the largest possible total, or the result wraps around. Addition needs no interaction beyond that, which is why linear functions are cheap in MPC; multiplication needs extra machinery (Beaver triples, oblivious transfer).',
    "A garbled circuit (Yao) computes any Boolean circuit for two parties. The garbler gives every wire two random labels (for 0 and 1) and encrypts each gate's truth table under its input labels; the evaluator, holding one label per wire, can open exactly one row per gate and learns the output label only. Point-and-permute adds a colour bit to each label so the evaluator knows which row to open without learning the values.",
    'Security models matter: these toys assume semi-honest parties and leave out oblivious transfer. Collusion is part of the threat model: n − 1 colluders always learn the last input of a sum, because the output reveals it.',
  ],
  formulas: [
    { title: 'Additive shares', equation: 'v = s₁ + s₂ + … + sₙ (mod M),  s₁…s_(n−1) uniform' },
    { title: 'Local sums', equation: 'S_j = Σᵢ s_(i,j) mod M,  Σⱼ S_j ≡ Σᵢ vᵢ (mod M)' },
    { title: 'Garbled row (point-and-permute)', equation: 'row[2·(a⊕π_a) + (b⊕π_b)] = (W_out^(a∧b) ‖ colour) ⊕ H(W_a^a ‖ W_b^b ‖ gate ‖ row)' },
  ],
  run(params) {
    return params.panel === 'garbled' ? runGarbled(params) : runAverage(params)
  },
  View: MpcView,
}

// ---------------------------------------------------------------- homomorphic (course 29)

function parsePaillier(params) {
  const p = toBigInt(params.p, 'p'), q = toBigInt(params.q, 'q')
  const error = checkPaillierPrimes(p, q)
  if (error) return { error }
  const n = p * q
  const m1 = toBigInt(params.m1, 'm₁'), m2 = toBigInt(params.m2, 'm₂'), k = toBigInt(params.k, 'k')
  if (m1 >= n || m2 >= n) return { error: `Messages must be below n = p·q = ${n}.` }
  if (bitLength(k) > 128) return { error: 'The scalar k has at most 128 bits.' }
  return { p, q, m1, m2, k }
}

function NoiseChart({ visual }) {
  const { t } = useI18n()
  const steps = visual.steps
  const maxBits = Math.max(visual.limitBits + 4, ...steps.map(step => step.bits))
  const left = 34, right = 350, top = 10, bottom = 170
  const px = i => left + ((right - left) * i) / Math.max(1, steps.length - 1)
  const py = bits => bottom - ((bottom - top) * Math.min(bits, maxBits)) / maxBits
  const description = t('Noise bits per step: {values}. Decryption fails once |noise| reaches p/2, a {limit}-bit number.', { values: steps.map(step => `${step.op} ${step.bits}`).join(', '), limit: visual.limitBits })
  return <div className="cl-visual">
    <svg className="cl-svg" viewBox="0 0 360 210" width="100%" role="img" aria-label={description}>
      <line x1={left} y1={bottom} x2={right} y2={bottom} stroke="var(--wb-border-strong)" />
      <line x1={left} y1={top} x2={left} y2={bottom} stroke="var(--wb-border-strong)" />
      <line x1={left} y1={py(visual.limitBits)} x2={right} y2={py(visual.limitBits)} stroke="var(--wb-danger)" strokeDasharray="5 3" />
      <text x={right} y={py(visual.limitBits) - 4} textAnchor="end">{t('limit p/2 ({bits} bits)', { bits: visual.limitBits })}</text>
      <text x={left - 4} y={bottom} textAnchor="end">0</text>
      <text x={left - 4} y={top + 8} textAnchor="end">{maxBits}</text>
      <polyline points={steps.map((step, i) => `${px(i)},${py(step.bits)}`).join(' ')} fill="none" stroke="var(--wb-accent)" strokeWidth="1.5" />
      {steps.map((step, i) => <g key={i}>
        {step.op === 'refresh'
          ? <rect x={px(i) - 5} y={py(step.bits) - 5} width={10} height={10} fill="var(--wb-warning)"><title>{`${t('Refresh (simulated)')}: ${step.bits} ${t('bits')}`}</title></rect>
          : step.status === 'ok'
            ? <circle cx={px(i)} cy={py(step.bits)} r={4} fill="var(--wb-success)"><title>{`${step.op}: ${step.bits} ${t('bits')}`}</title></circle>
            : <text x={px(i)} y={py(step.bits) + 4} textAnchor="middle" style={{ fill: 'var(--wb-danger)', fontSize: 13 }}>✗<title>{`${step.op}: ${step.bits} ${t('bits')} · ${t('decryption fails')}`}</title></text>}
        <text x={px(i)} y={bottom + 14} textAnchor="middle">{step.op === 'encrypt' ? 'enc' : step.op === 'refresh' ? 'ref' : step.op}</text>
      </g>)}
      <text x={(left + right) / 2} y={204} textAnchor="middle">{t('noise bits after each step')}</text>
    </svg>
    <p className="cl-hint">{t('● decrypts correctly · ✗ noise at or past p/2 · ■ simulated refresh')}</p>
  </div>
}

function HomomorphicView({ result }) {
  const { t } = useI18n()
  const visual = result.visual
  if (!visual) return null
  if (visual.panel === 'noise') return <NoiseChart visual={visual} />
  return <div className="cl-visual"><FlowRows rows={visual.flow} label={t('Who computes what with Paillier')} /></div>
}

function runPaillier(params) {
  const parsed = parsePaillier(params)
  if (parsed.error) throw new Error(parsed.error)
  const { p, q, m1, m2, k } = parsed
  const keys = paillierKeys(p, q)
  const rng = seeded(params.seed)
  const r1 = randomUnit(keys.n, rng), r2 = randomUnit(keys.n, rng), r3 = randomUnit(keys.n, rng)
  const e1 = paillierEncrypt(keys, m1, r1), e2 = paillierEncrypt(keys, m2, r2)
  const again = paillierEncrypt(keys, m1, r3)
  const sum = paillierAdd(keys, e1.c, e2.c)
  const scaled = paillierScalar(keys, e1.c, k)
  const d1 = paillierDecrypt(keys, e1.c), dSum = paillierDecrypt(keys, sum), dScaled = paillierDecrypt(keys, scaled)
  const expectedSum = (m1 + m2) % keys.n, expectedScaled = (k * m1) % keys.n
  const nBits = bitLength(keys.n), cBits = bitLength(keys.n2)
  const messageBits = Math.max(1, bitLength(m1))
  const costs = { encrypt: powCost(m1, keys.n2) + powCost(keys.n, keys.n2) + 1, add: 1, scalar: powCost(k, keys.n2), decrypt: powCost(keys.lambda, keys.n2) + 1 }
  const findings = [
    { tone: dSum.m === expectedSum ? 'good' : 'bad', title: `Enc(${m1})·Enc(${m2}) decrypts to ${dSum.m}`, detail: `Multiplying ciphertexts adds plaintexts: ${m1} + ${m2}${m1 + m2 >= keys.n ? ` wraps modulo n to ${expectedSum}` : ` = ${expectedSum}`}. Whoever multiplies needs no key.` },
    { tone: dScaled.m === expectedScaled ? 'good' : 'bad', title: `Enc(${m1})^${k} decrypts to ${dScaled.m}`, detail: 'Raising a ciphertext to k multiplies its plaintext by k (mod n). Paillier cannot multiply two encrypted values: it is additively homomorphic only.' },
    { tone: 'info', title: 'Randomized encryption', detail: `Encrypting ${m1} again with another r gives a different ciphertext (${again.c}), so equal plaintexts cannot be spotted.` },
    { tone: 'warn', title: 'Malleable by design', detail: 'Anyone can change an encrypted value without the key, so Paillier is not IND-CCA secure; protocols add proofs or signatures. ISO/IEC 18033-6 standardizes Paillier encryption.' },
    { tone: 'warn', title: 'Teaching primes', detail: `n has ${nBits} bits and factors at once; real Paillier keys use n of 2048 bits or more, so ciphertexts are 4096-bit numbers.` },
  ]
  const trace = [
    { title: `Keys: n = ${keys.n}, g = n + 1, λ = ${keys.lambda}, μ = ${keys.mu}`, detail: `n = ${p}·${q} = ${keys.n}, n² = ${keys.n2}. λ = lcm(${p - 1n}, ${q - 1n}) = ${keys.lambda}. g^λ mod n² = ${keys.u} = 1 + ${keys.L}·n, so L = ${keys.L} and μ = L⁻¹ mod n = ${keys.mu}.` },
    { title: `Encrypt m₁ = ${m1}: c₁ = ${e1.c}`, detail: `r₁ = ${r1} (coprime to n). g^m = 1 + m·n = ${e1.gm}; r^n mod n² = ${e1.rn}; c₁ = ${e1.gm}·${e1.rn} mod n² = ${e1.c}.` },
    { title: `Encrypt m₂ = ${m2}: c₂ = ${e2.c}`, detail: `r₂ = ${r2}. g^m = ${e2.gm}; r^n mod n² = ${e2.rn}; c₂ = ${e2.c}.` },
    { title: `Decrypt c₁: L(u)·μ = ${d1.m}`, detail: `u = c₁^λ mod n² = ${d1.u}; L(u) = (u − 1)/n = ${d1.L}; m = ${d1.L}·${keys.mu} mod n = ${d1.m}.` },
    { title: `Add: c₁·c₂ mod n² = ${sum} → ${dSum.m}`, detail: `u = ${dSum.u}; L(u) = ${dSum.L}; m = L(u)·μ mod n = ${dSum.m} = ${m1} + ${m2} mod n.` },
    { title: `Scale: c₁^${k} mod n² = ${scaled} → ${dScaled.m}`, detail: `u = ${dScaled.u}; L(u) = ${dScaled.L}; m = ${dScaled.m} = ${k}·${m1} mod n.` },
  ]
  return {
    summary: `Paillier with n = ${keys.n}: multiplying Enc(${m1}) and Enc(${m2}) gave Enc(${dSum.m}) and Enc(${m1})^${k} gave Enc(${dScaled.m}), computed without the private key.`,
    labels: ['toy'],
    metrics: [
      { label: 'Plaintext space n', value: nBits, unit: 'bits' },
      { label: 'Ciphertext size n²', value: cBits, unit: 'bits' },
      { label: `Expansion for m₁ (${messageBits} bits)`, value: `${(cBits / messageBits).toFixed(1)}×` },
      { label: 'Encrypt', value: costs.encrypt, unit: 'multiplications mod n²' },
      { label: 'Homomorphic add', value: costs.add, unit: 'multiplication mod n²' },
      { label: `Scalar ×${k}`, value: costs.scalar, unit: 'multiplications mod n²' },
      { label: 'Decrypt', value: costs.decrypt, unit: 'multiplications' },
    ],
    outputs: [
      { label: 'Public key (n, g = n + 1)', value: `n = ${keys.n}, g = ${keys.g}, n² = ${keys.n2}` },
      { label: 'Private key λ, μ (teaching value derived from p and q)', value: `λ = ${keys.lambda}, μ = ${keys.mu}` },
      { label: `c₁ = Enc(${m1}; r = ${r1})`, value: e1.c },
      { label: `c₂ = Enc(${m2}; r = ${r2})`, value: e2.c },
      { label: 'c₁·c₂ mod n²', value: sum },
      { label: 'Decrypt(c₁·c₂)', value: `${dSum.m} (expected ${expectedSum})`, tone: dSum.m === expectedSum ? 'good' : 'bad' },
      { label: `c₁^${k} mod n²`, value: scaled },
      { label: `Decrypt(c₁^${k})`, value: `${dScaled.m} (expected ${expectedScaled})`, tone: dScaled.m === expectedScaled ? 'good' : 'bad' },
    ],
    tables: [{ title: 'Computational overhead', columns: ['Operation', 'On plaintexts', 'On Paillier ciphertexts'], rows: [
      ['Size of a value', `${messageBits} bits (m₁)`, `${cBits} bits (mod n²)`],
      ['Add', '1 addition', `1 multiplication mod n² of ${cBits}-bit numbers`],
      [`Multiply by ${k}`, '1 multiplication', `${costs.scalar} multiplications mod n² (square-and-multiply)`],
      ['Encrypt / decrypt', 'none', `${costs.encrypt} / ${costs.decrypt} multiplications`],
      ['Multiply two encrypted values', '1 multiplication', 'impossible (additive scheme only)'],
    ] }],
    findings,
    trace,
    visual: { panel: 'paillier', flow: [
      { from: 'Client', to: 'Server', message: `Enc(${m1}), Enc(${m2}) and the public key n →` },
      { from: '', to: 'Server', message: `computes c₁·c₂ and c₁^${k} mod n² without the private key` },
      { from: 'Client', to: 'Server', message: '← two result ciphertexts', tone: 'good' },
      { from: 'Client', to: '', message: `decrypts with λ, μ: ${dSum.m} and ${dScaled.m}`, tone: 'good' },
    ] },
  }
}

const STATUS = { ok: 'correct', lucky: 'correct by chance (noise ≥ p/2)', failed: 'wrong bit: decryption failed' }

function runNoise(params) {
  const ops = parseOps(params.ops)
  const refresh = Boolean(params.refresh)
  const run = runNoiseCircuit({ ops, secretBits: params.secretBits, noiseBits: params.noiseBits, rng: seeded(params.seed), refreshRng: seeded(stream(params.seed, 1)), refresh })
  const statusText = step => (step.op === 'refresh' ? 'refreshed (simulated)' : STATUS[step.status])
  const failed = run.steps.find(step => step.status === 'failed')
  const broken = run.steps.find(step => step.status !== 'ok')
  const ciphertextBits = bitLength(run.keys.x0)
  const findings = []
  if (broken && broken.index === 0) {
    findings.push({ tone: 'bad', title: 'Even a fresh ciphertext does not decrypt reliably', detail: `Fresh noise of ${broken.noiseBits} bits already reaches p/2 (${run.limitBits} bits), so no refresh can help. Increase Secret size (bits) or reduce Fresh noise (bits); a multiplication needs about twice the fresh noise bits.` })
  } else if (broken) {
    findings.push({ tone: 'bad', title: `Decryption breaks at step ${broken.index} (${broken.op})`, detail: `The noise reached ${broken.noiseBits} bits, past the limit p/2 (${run.limitBits} bits). From here the decrypted bit is ${failed ? `unreliable (first wrong bit at step ${failed.index})` : 'right only by chance'}. ${refresh ? 'A refresh must come before the noise overflows: refreshing a ciphertext that no longer decrypts correctly cannot repair it.' : 'Switch on Refresh to rerun with a simulated refresh before the overflow.'}` })
  } else {
    findings.push({ tone: 'good', title: `Every step decrypts correctly (peak noise ${run.peakBits} of ${run.limitBits} bits)`, detail: `Additions add noise (about +1 bit); multiplications multiply it (about +${params.noiseBits + 1} bits with a fresh operand). Add more mul operations to exhaust the budget.` })
  }
  if (refresh) {
    findings.push({ tone: 'warn', title: 'Refresh is a simulation, not bootstrapping', detail: `VoltQuest decrypted the ciphertext with the secret key and encrypted the same bit again with fresh noise (${plural(run.refreshes, 'time')}). Bootstrapping (Gentry, 2009) reaches the same fresh noise level without the key, by evaluating the decryption circuit homomorphically on an encrypted secret key.` })
  }
  findings.push({ tone: 'info', title: 'Real FHE libraries', detail: 'OpenFHE (BGV, BFV, CKKS, FHEW/TFHE), Microsoft SEAL (BFV, BGV, CKKS) and TFHE-rs implement lattice-based schemes with real noise management and bootstrapping. VoltQuest does not run them; this panel only shows why noise forces those designs.' })
  findings.push({ tone: 'warn', title: 'Toy sizes', detail: `A ${params.secretBits}-bit secret p falls at once to brute force or approximate-GCD attacks. For security level λ, DGHV needs noise of λ bits, a secret of about λ² bits and ciphertexts of about λ⁵ bits.` })
  const trace = run.steps.map(step => ({
    title: `Step ${step.index} ${step.op}: noise ${step.noiseBits} bits, ${statusText(step)}`,
    detail: step.op === 'encrypt'
      ? `Encrypt bit ${step.plain}: c = m + 2r + p·q′ mod x₀ with r = ${step.r}; noise e = 2r + m = ${step.noise}.`
      : step.op === 'refresh'
        ? `Simulated refresh: decrypt (bit ${step.plain}) and encrypt again; the noise drops to ${step.noise} (${step.noiseBits} bits).`
        : `${step.op === 'add' ? 'c + c′' : 'c · c′'} mod x₀ with a fresh encryption of ${step.operandBit} (noise ${step.operandNoise}); the noise ${step.op === 'add' ? 'adds' : 'multiplies'} to ${step.noise}. Decryption: c mod p (centred) = ${step.remainder}, mod 2 = ${step.decrypted}; expected ${step.plain}.`,
  }))
  return {
    summary: broken
      ? `The noise grew from ${run.steps[0].noiseBits} to ${run.peakBits} bits and passed the limit p/2 (${run.limitBits} bits) at step ${broken.index}; decryption is no longer reliable.`
      : `After ${plural(ops.length, 'operation')} the noise is ${run.final.noiseBits} bits of a ${run.limitBits}-bit budget and the result decrypts to ${run.final.decrypted}${refresh ? `, with ${plural(run.refreshes, 'simulated refresh', 'simulated refreshes')}` : ''}.`,
    labels: refresh ? ['toy', 'model'] : ['toy'],
    metrics: [
      { label: 'Noise limit p/2', value: run.limitBits, unit: 'bits' },
      { label: 'Fresh noise', value: run.steps[0].noiseBits, unit: 'bits' },
      { label: 'Peak noise', value: run.peakBits, unit: 'bits', tone: run.peakBits > run.limitBits ? 'bad' : run.peakBits > run.limitBits - params.noiseBits - 1 ? 'warn' : 'good' },
      { label: 'Operations', value: `${run.counts.add} add · ${run.counts.mul} mul` },
      { label: 'Refreshes (simulated)', value: run.refreshes },
      { label: 'Ciphertext size for 1 bit', value: ciphertextBits, unit: 'bits' },
    ],
    outputs: [
      { label: 'Secret p (teaching value)', value: run.keys.p },
      { label: 'Public x₀ = p·q₀', value: run.keys.x0 },
      { label: 'Final ciphertext', value: run.final.c },
      { label: 'Final result', value: `decrypts to ${run.final.decrypted}, expected ${run.final.plain}`, tone: run.final.decrypted === run.final.plain && run.final.within ? 'good' : 'bad' },
    ],
    tables: [
      { title: 'Noise growth', columns: ['Step', 'Operation', 'Operand bit', 'Expected bit', 'Decrypted bit', 'Noise bits', 'Budget left (bits)', 'Status'], rows: run.steps.map(step => [step.index, step.op, step.operandBit ?? '—', step.plain, step.decrypted, step.noiseBits, run.limitBits - step.noiseBits, statusText(step)]), highlight: run.steps.flatMap((step, i) => (step.status !== 'ok' ? [i] : [])) },
      { title: 'Computational overhead', columns: ['Quantity', 'Plaintext', 'Ciphertext'], rows: [
        ['Size of one value', '1 bit', `${ciphertextBits} bits (${ciphertextBits}× larger)`],
        ['XOR / AND', '1 bit operation', `1 addition / 1 multiplication of ${ciphertextBits}-bit integers, then reduction mod x₀`],
        ['Operations in this run', String(ops.length), `${ops.length} big-integer operations + ${plural(run.refreshes, 'refresh', 'refreshes')}`],
      ] },
    ],
    bars: { title: 'Noise bits after each step (bars) and the limit p/2 (marks)', unit: 'bits', items: run.steps.map(step => ({ label: `${step.index} ${step.op}`, value: step.noiseBits, tone: step.op === 'refresh' ? 'warn' : step.status === 'ok' ? 'good' : 'bad' })), reference: run.steps.map(() => ({ value: run.limitBits })), referenceLabel: 'Limit (bits)' },
    findings,
    trace,
    visual: { panel: 'noise', limitBits: run.limitBits, steps: run.steps.map(step => ({ op: step.op, bits: step.noiseBits, status: step.status })) },
  }
}

const homomorphic = {
  params: {
    panel: { type: 'tabs', label: 'Scheme', default: 'paillier', options: [{ value: 'paillier', label: 'Paillier' }, { value: 'noise', label: 'Noise growth' }] },
    p: { type: 'text', label: 'Prime p', default: '293', maxLength: 20, pattern: WHOLE, required: true, mono: true, hint: 'Teaching prime (at most 64 bits)', when: p => p.panel === 'paillier' },
    q: { type: 'text', label: 'Prime q', default: '433', maxLength: 20, pattern: WHOLE, required: true, mono: true, hint: 'Another prime of similar size', when: p => p.panel === 'paillier' },
    m1: { type: 'text', label: 'm₁', default: '42', maxLength: 39, pattern: WHOLE, required: true, mono: true, hint: '0 ≤ m₁ < n', when: p => p.panel === 'paillier' },
    m2: { type: 'text', label: 'm₂', default: '58', maxLength: 39, pattern: WHOLE, required: true, mono: true, hint: '0 ≤ m₂ < n', when: p => p.panel === 'paillier' },
    k: { type: 'text', label: 'Scalar k', default: '3', maxLength: 39, pattern: WHOLE, required: true, mono: true, when: p => p.panel === 'paillier' },
    ops: { type: 'text', label: 'Operations', default: 'add,mul,mul,mul', maxLength: 120, pattern: /^\s*(?:add|mul)(?:\s*,\s*(?:add|mul))*\s*$/i, required: true, mono: true, wide: true, hint: 'Comma-separated add and mul, at most 20', when: p => p.panel === 'noise' },
    secretBits: { type: 'number', label: 'Secret size (bits)', default: 24, min: MIN_SECRET_BITS, max: MAX_SECRET_BITS, when: p => p.panel === 'noise' },
    noiseBits: { type: 'number', label: 'Fresh noise (bits)', default: 4, min: MIN_NOISE_BITS, max: MAX_NOISE_BITS, when: p => p.panel === 'noise' },
    seed: { ...SEED, default: 8 },
    refresh: { type: 'checkbox', label: 'Refresh', default: false, when: p => p.panel === 'noise' },
  },
  validate(params) {
    try {
      if (params.panel === 'noise') {
        parseOps(params.ops)
        return null
      }
      return parsePaillier(params).error ?? null
    } catch (error) {
      return error.message
    }
  },
  explain: [
    'Homomorphic encryption lets someone compute on ciphertexts without the key. Paillier (1999) is additively homomorphic: with g = n + 1, Enc(m) = g^m·r^n mod n², the product of two ciphertexts decrypts to the sum of the plaintexts and Enc(m)^k decrypts to k·m (mod n). Decryption computes u = c^λ mod n², L(u) = (u − 1)/n and m = L(u)·μ mod n.',
    'Fully homomorphic encryption (FHE) also multiplies encrypted values, so it can evaluate any circuit. Every known scheme hides the message under noise. In the integer scheme of van Dijk, Gentry, Halevi and Vaikuntanathan (DGHV, 2010) a bit is encrypted as c = m + 2r + p·q′: decryption takes c mod p (centred) and then mod 2, which works while the noise 2r + m stays below p/2.',
    'Adding ciphertexts adds their noise; multiplying multiplies it. After enough multiplications the noise passes p/2 and decryption returns garbage. Bootstrapping (Gentry, 2009) evaluates the decryption circuit homomorphically to produce a fresh-noise ciphertext of the same bit; the Refresh switch here only simulates its effect by decrypting and re-encrypting with the secret key before an operation would overflow (or once at the end).',
    'Real FHE uses lattice problems (LWE, RLWE): BGV and BFV for exact integers, CKKS for approximate numbers, TFHE and FHEW for fast bootstrapping of bits. Use OpenFHE, Microsoft SEAL or TFHE-rs for real work; expect ciphertexts thousands of times larger than the data and operations many orders of magnitude slower.',
  ],
  formulas: [
    { title: 'Paillier (g = n + 1)', equation: 'c = g^m · r^n mod n²,  m = L(c^λ mod n²)·μ mod n,  L(u) = (u − 1)/n' },
    { title: 'Homomorphic properties', equation: 'Dec(c₁·c₂ mod n²) = m₁ + m₂,  Dec(c^k mod n²) = k·m  (mod n)' },
    { title: 'DGHV-style bit encryption', equation: 'c = m + 2r + p·q′,  m = (c mod p) mod 2  while |2r + m| < p/2' },
  ],
  run(params) {
    return params.panel === 'noise' ? runNoise(params) : runPaillier(params)
  },
  View: HomomorphicView,
}

export const RESEARCH_MATH = { 'zero-knowledge': zeroKnowledge, 'secret-sharing': secretSharing, mpc, homomorphic }
