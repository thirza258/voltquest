/**
 * Studio F — Protocol Simulator, part 3: side-channel (course 22) and code-review (course 23).
 * Tool interface and result shape: docs/CRYPTOGRAPHY.md §6.1. Both tools are `model` tools: the side
 * channels are synthetic seeded data (engine/cryptography/sidechannel.js) and the code review is a
 * rule-based reading of source text that never executes it (engine/cryptography/review.js).
 */
import { useEffect, useRef } from 'react'
import { useI18n } from '../../../../i18n/index.jsx'
import { bytesToHex, hexToBytes } from '../../../../engine/cryptography/bytes.js'
import { LIMITS, TIMING_MODEL, TVLA_THRESHOLD, cpaAttack, expectedCorrelation, powerTraces, timingAttack } from '../../../../engine/cryptography/sidechannel.js'
import { MAX_SOURCE, RULES, RULE_IDS, SAMPLES, detectLanguage, hmacKnownAnswer, reviewSource } from '../../../../engine/cryptography/review.js'

const hex2 = value => `0x${value.toString(16).padStart(2, '0')}`
const fixed = (value, digits = 2) => (Number.isFinite(value) ? value.toFixed(digits) : value > 0 ? '∞' : value < 0 ? '−∞' : '—')
const count = value => value.toLocaleString('en-US')

// ---------------------------------------------------------------------------------------------
// Shared chart: one bar per candidate byte (256), drawn in SVG so it scales to any width.

function CandidateChart({ values, highlight, pick, title, unit, baseline = null, describe }) {
  const { t } = useI18n()
  if (!values?.length) return null
  const width = 520, height = 180, left = 46, right = 8, top = 24, bottom = 24
  const plotWidth = width - left - right, plotHeight = height - top - bottom
  const max = Math.max(...values)
  const lowest = Math.min(...values)
  const min = baseline ?? lowest - 0.15 * Math.max(max - lowest, 1e-9)
  const span = max - min || 1
  const barWidth = plotWidth / values.length
  const y = value => top + plotHeight - (Math.max(0, value - min) / span) * plotHeight
  const markerX = index => left + (index + 0.5) * barWidth
  const fill = index => (index === highlight ? 'var(--wb-success)' : index === pick ? 'var(--wb-danger)' : 'var(--wb-accent-fill)')
  const label = `${t(title)}. ${describe}`
  return <figure className="cl-visual" style={{ margin: 0 }}>
    <figcaption className="cl-hint">{t(title)}</figcaption>
    <svg className="cl-svg" viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={label}>
      <line x1={left} y1={top + plotHeight} x2={width - right} y2={top + plotHeight} style={{ stroke: 'var(--wb-border-strong)' }} />
      <line x1={left} y1={top} x2={left} y2={top + plotHeight} style={{ stroke: 'var(--wb-border-strong)' }} />
      {values.map((value, index) => <rect key={index} x={left + index * barWidth} y={y(value)} width={Math.max(barWidth - 0.35, 0.6)} height={top + plotHeight - y(value)} style={{ fill: fill(index) }} />)}
      <text x={left - 4} y={top + 4} textAnchor="end">{fixed(max)}</text>
      <text x={left - 4} y={top + plotHeight} textAnchor="end">{fixed(min)}</text>
      <text x={4} y={12}>{t(unit)}</text>
      {[0, 64, 128, 192, 255].map(index => <text key={index} x={markerX(index)} y={height - 6} textAnchor="middle">{hex2(index)}</text>)}
      {highlight !== null && highlight !== undefined && <text x={Math.min(Math.max(markerX(highlight), left + 30), width - 40)} y={Math.max(y(values[highlight]) - 4, 10)} textAnchor="middle" style={{ fill: 'var(--wb-success)', fontWeight: 600 }}>▼ {hex2(highlight)}</text>}
      {pick !== null && pick !== undefined && pick !== highlight && <text x={Math.min(Math.max(markerX(pick), left + 30), width - 40)} y={Math.max(y(values[pick]) - 14, 10)} textAnchor="middle" style={{ fill: 'var(--wb-danger)', fontWeight: 600 }}>× {hex2(pick)}</text>}
    </svg>
    <p className="cl-hint">{t('▼ green: the right value {right}.', { right: hex2(highlight) })}{pick !== highlight && pick !== null && pick !== undefined ? ` ${t('× red: the attacker picked {pick}.', { pick: hex2(pick) })}` : ''}</p>
  </figure>
}

// ---------------------------------------------------------------------------------------------
// side-channel (course 22).

const MODEL_NOTE_TIMING = 'Real timing attacks measure real hardware with precise timers or an oscilloscope and need far more samples. This model leaves out caches, branch prediction, interrupts, frequency scaling, network and operating-system jitter, and comparisons that work on whole words.'
const MODEL_NOTE_POWER = 'Real power analysis needs lab equipment (an oscilloscope with a current or EM probe on the device), trace alignment and a search for the point of interest. This model keeps one sample per trace at a known point and leaves out the rest of the chip\'s activity, clock jitter and measurement drift.'

function topTable(values, highlight, pick, unit, limit = 5, absolute = false) {
  const order = Array.from(values.keys()).sort((a, b) => (absolute ? Math.abs(values[b]) - Math.abs(values[a]) : values[b] - values[a]) || a - b)
  const shown = order.slice(0, limit)
  if (!shown.includes(highlight)) shown.push(highlight)
  return {
    title: 'Top candidates', columns: ['Rank', 'Candidate', unit, 'Note'],
    rows: shown.map(candidate => [order.indexOf(candidate) + 1, hex2(candidate), fixed(absolute ? Math.abs(values[candidate]) : values[candidate], absolute ? 3 : 2), candidate === highlight ? (candidate === pick ? 'right value, picked' : 'right value') : candidate === pick ? 'picked' : '']),
    highlight: shown.indexOf(highlight),
  }
}

async function runTiming(params, ctx) {
  const secret = hexToBytes(params.secret)
  const n = secret.length
  const early = params.comparison === 'early-exit'
  const attack = await timingAttack({ secret, comparison: params.comparison, noise: params.noise, samples: params.samples, seed: params.seed, pause: ctx.pause })
  const recovered = bytesToHex(attack.recovered)
  const absT = Math.abs(attack.welch.t)
  const leak = attack.welch.leak
  const first = attack.positions[0]
  const constantTime = TIMING_MODEL.baseNs + TIMING_MODEL.perByteNs * n
  const tText = fixed(absT)

  const summary = !early
    ? `Constant-time comparison: every guess takes the same ${constantTime} ns plus noise, so no byte stands out (Welch's |t| = ${tText} ${leak ? '>' : '<'} ${TVLA_THRESHOLD}) and the recovered bytes ${recovered} are guesses.`
    : attack.success
      ? `Early-exit comparison: the attacker rebuilt the ${n}-byte secret ${recovered} one byte at a time from ${count(attack.measurements)} synthetic timings; Welch's |t| = ${tText} ${leak ? '>' : '≤'} ${TVLA_THRESHOLD} for the first byte.`
      : `Early-exit comparison: ${attack.correctBytes} of ${n} bytes recovered (${recovered}). At ${params.noise} ns of noise, ${params.samples} samples per guess are not enough to separate the right byte; Welch's |t| for the first byte = ${tText}.`

  const findings = []
  if (early && leak) findings.push({ tone: 'bad', title: 'The early-exit comparison leaks how many bytes match', detail: `A right byte lets the loop compare one more byte, ${TIMING_MODEL.perByteNs} ns slower. For byte 1 the matching guess differs from the other 255 with Welch's |t| = ${tText} > ${TVLA_THRESHOLD} (the TVLA threshold), so the leak is detected, and the attacker needs about 256 guesses per byte instead of 256^${n} for the whole secret.` })
  if (early && !leak) findings.push({ tone: 'warn', title: 'Noise hides the leak at this sample size', detail: `|t| = ${tText} ≤ ${TVLA_THRESHOLD} with ${params.samples} samples per guess at ${params.noise} ns of noise. The leak is still there: the standard error of a mean shrinks with √(samples), so more samples per guess reveal it.` })
  if (!early) findings.push({ tone: 'good', title: 'No timing signal', detail: `Every guess compares all ${n} bytes, so the mean times overlap and |t| = ${tText} stays below ${TVLA_THRESHOLD}; the slowest candidate of each byte is noise. In code, compare secrets with crypto.timingSafeEqual (Node.js) or hmac.compare_digest (Python).` })
  if (early) {
    const last = attack.positions[n - 1]
    findings.push({ tone: 'info', title: 'The last byte comes from acceptance, not timing', detail: last.accepted !== null
      ? `Once the first ${n - 1} byte${n === 2 ? ' is' : 's are'} right, every guess compares all ${n} bytes, so the times no longer differ (|t| = ${fixed(Math.abs(last.t))}). The attacker tries the 256 values and keeps the one the server accepts: ${hex2(last.accepted)}.`
      : `Every guess at the last byte compares all ${n} bytes, so timing cannot tell them apart; the attacker keeps the value the server accepts. No value was accepted here because an earlier byte is wrong.` })
  }
  if (early && !attack.success) findings.push({ tone: 'warn', title: 'A wrong byte stops the attack', detail: 'The attacker cannot see that a byte is wrong. After it, every guess stops at that byte, so all later bytes look alike and are random picks. Raise Samples per guess and run again.' })
  findings.push({ tone: 'info', title: 'Synthetic model, not a measurement', detail: `Times are ${TIMING_MODEL.baseNs} ns + ${TIMING_MODEL.perByteNs} ns per byte compared + Gaussian noise (σ = ${params.noise} ns) from seed ${params.seed}. ${MODEL_NOTE_TIMING}` })

  const trace = attack.positions.map(position => {
    const index = position.position
    const prefix = bytesToHex(attack.recovered.slice(0, index))
    const title = position.method === 'accepted'
      ? `Byte ${index + 1} of ${n}: no timing difference, ${hex2(position.pick)} is accepted`
      : `Byte ${index + 1} of ${n}: ${hex2(position.best)} is slowest (${fixed(position.means[position.best])} ns)`
    let detail
    if (!early) detail = `Every guess compares all ${n} bytes (${constantTime} ns + noise). The slowest candidate, ${hex2(position.best)}, is ${fixed(position.zScore, 1)} standard errors above the median: about what the largest of 256 noisy means always shows (2.5–3.5). Welch's t, right value vs the other 255: ${fixed(position.t)}.`
    else if (position.last) detail = `The attacker sends ${prefix || 'the recovered prefix'} followed by each candidate. Every guess compares all ${n} bytes, so the right value is not slower (t = ${fixed(position.t)}). ${position.accepted !== null ? `Trying all 256 values, the server accepts ${hex2(position.accepted)}.` : 'No value is accepted because an earlier byte is wrong; the slowest candidate is a random pick.'}`
    else detail = `The attacker sends ${prefix ? `${prefix} then ` : ''}each candidate (later bytes zero), ${params.samples} times each. A candidate equal to the secret byte lets the loop compare one more byte (+${TIMING_MODEL.perByteNs} ns). ${hex2(position.best)} averages ${fixed(position.means[position.best])} ns against a median of ${fixed(position.median)} ns, ${fixed(position.zScore, 1)} standard errors above it (without a signal the slowest of 256 sits 2.5–3.5 above). Welch's t, right value vs the other 255: ${fixed(position.t)}.${position.correct ? ' Right byte.' : position.prefixCorrect ? ' Wrong byte: from here on every guess stops early, so later bytes carry no signal.' : ' An earlier byte is wrong, so this byte carries no signal.'}`
    return { title, detail, table: topTable(position.means, position.truth, position.pick, 'Mean time (ns)') }
  })

  return {
    summary,
    labels: ['model'],
    metrics: [
      { label: 'Recovered secret', value: recovered, tone: attack.success ? 'bad' : 'good' },
      { label: 'Correct bytes', value: `${attack.correctBytes} / ${n}`, tone: attack.success ? 'bad' : 'good' },
      { label: "Welch's |t| (byte 1, right value vs others)", value: tText, tone: leak ? 'bad' : 'good' },
      { label: 'TVLA threshold', value: TVLA_THRESHOLD },
      { label: 'Slowest guess above the median (byte 1)', value: fixed(first.zScore, 1), unit: 'standard errors' },
      { label: 'Measurements', value: count(attack.measurements) },
    ],
    outputs: [
      { label: 'Timing model', value: `${TIMING_MODEL.baseNs} ns + ${TIMING_MODEL.perByteNs} ns × bytes compared + N(0, ${params.noise}²) ns · ${params.comparison} · seed ${params.seed}`, mono: false },
      { label: 'Secret (teaching value) and recovery', value: `${params.secret.toLowerCase()} → ${recovered}`, tone: attack.success ? 'bad' : undefined },
    ],
    tables: [{
      title: 'Byte-by-byte recovery',
      columns: ['Byte', 'Right value', 'Slowest guess', 'Its mean (ns)', 'Median (ns)', 'Above median (SE)', "Welch's t", 'Recovered by', 'Correct'],
      rows: attack.positions.map(position => [position.position + 1, hex2(position.truth), hex2(position.best), fixed(position.means[position.best]), fixed(position.median), fixed(position.zScore, 1), fixed(position.t), position.method === 'accepted' ? `acceptance (${hex2(position.pick)})` : 'slowest mean', position.correct ? 'yes' : 'no']),
    }],
    findings,
    trace,
    visual: { kind: 'timing', n, positions: attack.positions.map(position => ({ means: Array.from(position.means), truth: position.truth, pick: position.pick, best: position.best, method: position.method })) },
  }
}

async function runPower(params, ctx) {
  const key = parseInt(params.keyByte, 16)
  const data = powerTraces({ keyByte: key, traces: params.traces, noise: params.powerNoise, masked: params.masking, seed: params.seed })
  const cpa = await cpaAttack({ ...data, key, pause: ctx.pause })
  const final = Array.from(cpa.correlations)
  const keyRho = Math.abs(final[key])
  let bestWrong = 0
  final.forEach((value, guess) => { if (guess !== key) bestWrong = Math.max(bestWrong, Math.abs(value)) })
  const expected = params.masking ? 0 : expectedCorrelation(params.powerNoise)
  const keyHex = hex2(key)
  const summary = cpa.success
    ? `CPA on ${params.traces} synthetic traces recovers key byte ${keyHex}: its correlation |ρ| = ${fixed(keyRho, 3)} stands above the best wrong guess (${fixed(bestWrong, 3)})${cpa.disclosure ? ` and ranks first from ${cpa.disclosure} traces on` : ''}.`
    : `CPA on ${params.traces} synthetic traces does not recover the key: the best guess is ${hex2(cpa.best)} (|ρ| = ${fixed(Math.abs(final[cpa.best]), 3)}) and ${keyHex} ranks ${cpa.keyRank} with |ρ| = ${fixed(keyRho, 3)}.`
  const findings = []
  if (params.masking) findings.push({ tone: 'good', title: 'Masking removes the first-order leak', detail: `Each trace XORs the S-box output with a fresh random mask, so the power no longer depends on S(p ⊕ k) alone: ${keyHex} correlates at only |ρ| = ${fixed(keyRho, 3)}. Second-order attacks that combine two leakage points remain possible.` })
  else if (cpa.success) findings.push({ tone: 'bad', title: 'The key byte leaks through the S-box output', detail: `The power follows the Hamming weight of S(p ⊕ ${keyHex}), so the right guess correlates at |ρ| = ${fixed(keyRho, 3)} against at most ${fixed(bestWrong, 3)} for the 255 wrong ones. Each of the 16 key bytes of AES-128 falls the same way, one byte (256 guesses) at a time.` })
  else findings.push({ tone: 'warn', title: 'Too few traces for this noise', detail: `With power noise ${params.powerNoise} the right guess can reach at most |ρ| ≈ ${fixed(expected, 3)} even with unlimited traces, and with ${params.traces} traces each estimate wobbles by about 1/√${params.traces} ≈ ${fixed(1 / Math.sqrt(params.traces), 3)}, so wrong guesses can overtake it. Add traces, or change Seed to see how much one data set decides.` })
  if (params.comparison === 'constant-time') findings.push({ tone: 'info', title: 'Constant-time code does not stop power analysis', detail: 'A constant-time comparison removes timing differences, but the power still depends on the data being processed. Masking and hiding are the countermeasures for power and EM leakage.' })
  findings.push({ tone: 'info', title: 'Synthetic model, not a measurement', detail: `Each trace is one sample HW(S(p ⊕ k)${params.masking ? ' ⊕ m' : ''}) + Gaussian noise (σ = ${params.powerNoise}) with a random plaintext byte p, from seed ${params.seed}. ${MODEL_NOTE_POWER}` })

  const trace = cpa.snapshots.map(snapshot => {
    const values = Array.from(snapshot.correlations)
    return {
      title: `${snapshot.traces} traces: best guess ${hex2(snapshot.best)}, ${keyHex} ranks ${snapshot.rank}`,
      detail: `Correlation of the Hamming-weight prediction HW(S(p ⊕ g)) with the measured samples for all 256 guesses g after ${snapshot.traces} traces. ${keyHex}: |ρ| = ${fixed(Math.abs(values[key]), 3)}; best: ${hex2(snapshot.best)} at ${fixed(Math.abs(values[snapshot.best]), 3)}.`,
      table: topTable(values, key, snapshot.best, '|ρ|', 5, true),
    }
  })
  return {
    summary,
    labels: ['model'],
    metrics: [
      { label: 'Best guess', value: hex2(cpa.best), tone: cpa.success ? 'bad' : 'good' },
      { label: `Rank of ${keyHex}`, value: cpa.keyRank, tone: cpa.keyRank === 1 ? 'bad' : 'good' },
      { label: `|ρ| of ${keyHex}`, value: fixed(keyRho, 3) },
      { label: 'Best wrong guess |ρ|', value: fixed(bestWrong, 3) },
      { label: 'Ranked first from', value: cpa.disclosure ?? 'not reached', unit: cpa.disclosure ? 'traces' : undefined },
      { label: 'Expected |ρ| with unlimited traces', value: fixed(expected, 3) },
    ],
    outputs: [{ label: 'Leakage model', value: `power = HW(S(p ⊕ k)${params.masking ? ' ⊕ m' : ''}) + N(0, ${params.powerNoise}²) · ${params.traces} traces · key byte ${keyHex} (teaching value) · seed ${params.seed}`, mono: false }],
    tables: [{
      title: 'Correlation as traces accumulate',
      columns: ['Traces', 'Best guess', '|ρ| of best', `|ρ| of ${keyHex}`, `Rank of ${keyHex}`],
      rows: cpa.snapshots.map(snapshot => [snapshot.traces, hex2(snapshot.best), fixed(Math.abs(snapshot.correlations[snapshot.best]), 3), fixed(Math.abs(snapshot.correlations[key]), 3), snapshot.rank]),
    }],
    findings,
    trace,
    visual: { kind: 'power', key, snapshots: cpa.snapshots.map(snapshot => ({ traces: snapshot.traces, best: snapshot.best, rank: snapshot.rank, values: Array.from(snapshot.correlations, Math.abs) })) },
  }
}

function SideChannelView({ result, step }) {
  const { t } = useI18n()
  const visual = result.visual
  if (!visual) return null
  if (visual.kind === 'timing') {
    const index = step === null ? 0 : Math.min(step, visual.positions.length - 1)
    const position = visual.positions[index]
    const sorted = [...position.means].sort((a, b) => a - b)
    const describe = t('Mean comparison time of each of the 256 candidates for byte {byte}: the right value {right} averages {mean} ns, the median is {median} ns, the slowest is {slowest} at {max} ns.', { byte: index + 1, right: hex2(position.truth), mean: fixed(position.means[position.truth]), median: fixed(sorted[128]), slowest: hex2(position.best), max: fixed(position.means[position.best]) })
    return <CandidateChart values={position.means} highlight={position.truth} pick={position.pick} unit="ns" title={t('Byte {byte} of {total}: mean time per candidate (Step shows the next byte)', { byte: index + 1, total: visual.n })} describe={describe} />
  }
  const index = step === null ? visual.snapshots.length - 1 : Math.min(step, visual.snapshots.length - 1)
  const snapshot = visual.snapshots[index]
  const describe = t('Absolute correlation of each of the 256 key guesses after {traces} traces: the right key {key} reaches {rho} and ranks {rank}; the best guess is {best} at {bestRho}.', { traces: snapshot.traces, key: hex2(visual.key), rho: fixed(snapshot.values[visual.key], 3), rank: snapshot.rank, best: hex2(snapshot.best), bestRho: fixed(snapshot.values[snapshot.best], 3) })
  return <CandidateChart values={snapshot.values} highlight={visual.key} pick={snapshot.best} baseline={0} unit="|ρ|" title={t('Correlation per key guess after {traces} traces (Step walks the trace counts)', { traces: snapshot.traces })} describe={describe} />
}

const SIDE_CHANNEL = {
  params: {
    attack: { type: 'select', label: 'Attack', default: 'timing', options: [{ value: 'timing', label: 'Timing (comparison of a secret)' }, { value: 'power', label: 'Power (first-round AES S-box)' }] },
    comparison: { type: 'select', label: 'Comparison', default: 'early-exit', options: [{ value: 'early-exit', label: 'early-exit (stops at the first difference)' }, { value: 'constant-time', label: 'constant-time (compares every byte)' }], when: p => p.attack === 'timing' },
    secret: { type: 'text', label: 'Secret', default: '7f3a9c', mono: true, required: true, maxLength: 2 * LIMITS.secretBytes, pattern: /^(?:[0-9a-fA-F]{2}){1,16}$/, hint: 'Hex, 1-16 bytes. Teaching value — never a real secret.', when: p => p.attack === 'timing' },
    noise: { type: 'number', label: 'Timing noise (ns)', default: 2, min: 0, max: LIMITS.noiseNs, integer: false, step: 0.5, when: p => p.attack === 'timing' },
    samples: { type: 'number', label: 'Samples per guess', default: 50, min: 2, max: LIMITS.samples, when: p => p.attack === 'timing' },
    traces: { type: 'number', label: 'Traces', default: 400, min: 4, max: LIMITS.traces, when: p => p.attack === 'power' },
    keyByte: { type: 'text', label: 'Key byte', default: '2b', mono: true, required: true, maxLength: 2, pattern: /^[0-9a-fA-F]{2}$/, hint: 'One byte as two hex digits. Teaching value — never a real key.', when: p => p.attack === 'power' },
    powerNoise: { type: 'number', label: 'Power noise', default: 1, min: 0, max: LIMITS.powerNoise, integer: false, step: 0.5, when: p => p.attack === 'power' },
    masking: { type: 'checkbox', label: 'Mask the S-box output (countermeasure)', default: false, when: p => p.attack === 'power' },
    seed: { type: 'number', label: 'Seed', default: 11, min: 0, max: 4294967295, hint: 'Same seed, same synthetic data.' },
  },
  explain: [
    'A timing side channel leaks a secret through how long an operation takes. A comparison that stops at the first differing byte takes longer the more leading bytes match, so an attacker who can measure it recovers a secret tag or password one byte at a time: 256 guesses per byte instead of 256ⁿ for the whole value. In this model each byte compared costs 6 ns on top of 40 ns, plus Gaussian noise; the last byte changes no timing and is found by whichever guess the server accepts.',
    'Leakage assessment asks whether measurements depend on secret data at all. Welch\'s t-test compares the timings of the matching guess with the other guesses; |t| above 4.5 (the TVLA threshold) flags a leak with high confidence. A constant-time comparison (crypto.timingSafeEqual, hmac.compare_digest) always compares every byte, so the timings overlap and |t| stays small.',
    'Power analysis uses the current a chip draws. In the first AES round each key byte k meets a plaintext byte p in the S-box, and the power depends on the Hamming weight of S(p ⊕ k). Correlation power analysis predicts that weight for each of the 256 key guesses and correlates it with the measured samples; the right guess correlates best once there are enough traces for the noise. Masking the S-box output with a fresh random value per run removes this first-order leak.',
    'Everything here is synthetic, seeded data: a model, not a measurement. Real attacks need lab equipment (precise timers, an oscilloscope and probes) and many more measurements, and real devices add caches, jitter, other activity and drift that this model leaves out.',
  ],
  formulas: [
    { title: 'Timing model', equation: 'time = 40 ns + 6 ns × bytes compared + N(0, σ²)' },
    { title: "Welch's t-test", equation: 't = (m₁ − m₂) / √(s₁²/n₁ + s₂²/n₂),  leak if |t| > 4.5' },
    { title: 'Power model and CPA', equation: 'power = HW(S(p ⊕ k)) + N(0, σ²);  ρ_g = corr(HW(S(p ⊕ g)), power), k̂ = argmax |ρ_g|' },
    { title: 'Correlation limit', equation: 'ρ_max = 1 / √(1 + σ²/2)' },
  ],
  async run(params, ctx) {
    return params.attack === 'power' ? runPower(params, ctx) : runTiming(params, ctx)
  },
  View: SideChannelView,
}

// ---------------------------------------------------------------------------------------------
// code-review (course 23).

const SEVERITY_TONE = { high: 'bad', medium: 'warn', low: 'info' }
const LANGUAGE_NAME = { javascript: 'JavaScript', python: 'Python' }

/** The text under review: the edited Source, or the selected sample when Source is empty. */
function reviewedText(params) {
  return params.source.trim() ? { text: params.source, origin: 'source' } : { text: SAMPLES[params.sample].source, origin: 'sample' }
}

function describeOrigin(params, origin) {
  return origin === 'sample' ? `the ${params.sample} sample, ${SAMPLES[params.sample].file}` : 'the code in Source'
}

function codeReview(params, ctx) {
  const restoring = ctx.action === 'restore'
  const { text, origin } = restoring ? { text: SAMPLES[params.sample].source, origin: 'sample' } : reviewedText(params)
  const language = origin === 'sample' ? SAMPLES[params.sample].language : detectLanguage(text)
  const lines = text.replace(/\n$/, '').split('\n')
  const what = describeOrigin(params, origin)
  const base = { labels: ['model'], visual: { lines, findings: [], restore: restoring, language } }
  const sizeMetrics = [
    { label: 'Lines', value: lines.length },
    { label: 'Characters', value: text.length, unit: `of ${count(MAX_SOURCE)}` },
    { label: 'Language', value: LANGUAGE_NAME[language] },
  ]
  if (ctx.action !== 'review') {
    return {
      ...base,
      summary: restoring
        ? `Restored the ${params.sample} sample (${LANGUAGE_NAME[language]}, ${lines.length} lines). Read it, then press Review to list the findings.`
        : `Loaded ${what}: ${LANGUAGE_NAME[language]}, ${lines.length} lines. Read it and note the problems you see, then press Review to run the ${RULE_IDS.length} rules.`,
      metrics: sizeMetrics,
      findings: [{ tone: 'info', title: 'Review runs on demand', detail: `Review reads the text with ${RULE_IDS.length} rules and lists each finding with its line, severity, explanation and fix. The code is never executed.` }],
    }
  }
  const { findings } = reviewSource(text, { language })
  const bySeverity = severity => findings.filter(finding => finding.severity === severity).length
  const categories = new Set(findings.map(finding => finding.rule))
  const metrics = [
    ...sizeMetrics,
    { label: 'Findings', value: findings.length, tone: findings.length ? 'bad' : 'good' },
    { label: 'High severity', value: bySeverity('high'), tone: bySeverity('high') ? 'bad' : 'good' },
    { label: 'Rule categories hit', value: `${categories.size} / ${RULE_IDS.length}` },
  ]
  const outputs = []
  const kat = params.sample === 'webhook-verifier' ? hmacKnownAnswer(text) : null
  if (kat) {
    if (kat.applicable) {
      outputs.push(
        { label: 'RFC 4231 test case 2: expected HMAC-SHA-256', value: kat.expected },
        { label: 'RFC 4231 test case 2: mac.js result', value: kat.computed, tone: kat.pass ? 'good' : 'bad' },
      )
      metrics.push({ label: 'HMAC test vector (RFC 4231 case 2)', value: kat.pass ? 'pass' : 'fail', tone: kat.pass ? 'good' : 'bad' })
    } else {
      metrics.push({ label: 'HMAC test vector (RFC 4231 case 2)', value: kat.found ? 'not applicable' : 'no HMAC found', tone: 'warn' })
    }
  }
  const resultFindings = findings.map(finding => ({
    tone: SEVERITY_TONE[finding.severity],
    title: `Line ${finding.line} · ${finding.title} (${finding.severity})`,
    detail: `${finding.detail ? `${finding.detail} ` : ''}${finding.explanation} Fix: ${finding.fix} Reference: ${finding.reference}.`,
  }))
  if (kat) {
    resultFindings.push(kat.applicable
      ? { tone: kat.pass ? 'good' : 'bad', title: `HMAC known-answer test: ${kat.pass ? 'pass' : 'fail'}`, detail: `Line ${kat.line} computes HMAC-SHA-256. The lab does not run the sample; it runs the verified HMAC-SHA-256 of mac.js on RFC 4231 test case 2 (key "Jefe", data "what do ya want for nothing?") and compares the tag with the RFC. A known-answer test like this belongs in the service's own test suite.` }
      : { tone: 'warn', title: 'HMAC known-answer test not run', detail: kat.found ? `The source uses HMAC-${kat.algorithm.toUpperCase()}; RFC 4231 has vectors for SHA-224/256/384/512 and this lab checks HMAC-SHA-256 only.` : 'No createHmac(…) or hmac.new(…) call was found in the source.' })
  }
  if (!findings.length) resultFindings.unshift({ tone: 'good', title: 'No rule matched', detail: 'None of the eleven rules fired. Rules are heuristics that read text: they miss flaws they have no pattern for, so a clean report is not a proof of security.' })
  resultFindings.push({ tone: 'info', title: 'Rule-based review of text', detail: 'Each rule matches patterns in the source (comments removed); the code is never executed. Expect occasional false positives and misses, and confirm every finding by reading the code.' })
  return {
    ...base,
    summary: `Review of ${what} (${LANGUAGE_NAME[language]}, ${lines.length} lines) found ${findings.length} finding${findings.length === 1 ? '' : 's'} (${bySeverity('high')} high, ${bySeverity('medium')} medium) in ${categories.size} of ${RULE_IDS.length} rule categories. The code was read as text, never run.`,
    metrics,
    outputs,
    tables: [
      { title: 'Findings', columns: ['Line', 'Rule', 'Severity', 'Code', 'Fix'], rows: findings.map(finding => [finding.line, finding.title, finding.severity, finding.code, finding.fix]) },
      { title: 'Rule categories', columns: ['Rule', 'Default severity', 'Findings', 'Standard'], rows: RULE_IDS.map(id => [RULES[id].title, RULES[id].severity, findings.filter(finding => finding.rule === id).length, RULES[id].reference]), highlight: RULE_IDS.map((id, index) => (categories.has(id) ? index : -1)).filter(index => index >= 0) },
    ],
    findings: resultFindings,
    trace: findings.map(finding => ({ title: `Line ${finding.line}: ${finding.title}`, detail: `${finding.code}\n${finding.explanation} Fix: ${finding.fix}` })),
    visual: { ...base.visual, findings: findings.map(finding => ({ line: finding.line, title: finding.title, severity: finding.severity })) },
  }
}

function CodeReviewView({ result, params, step, setParam }) {
  const { t } = useI18n()
  const previous = useRef({ sample: params.sample, source: params.source })
  const handled = useRef(null)
  // Choosing another Sample (without editing Source at the same time) loads that sample.
  useEffect(() => {
    const before = previous.current
    previous.current = { sample: params.sample, source: params.source }
    if (before.sample !== params.sample && before.source === params.source && params.source !== '') setParam('source', '')
  }, [params.sample, params.source, setParam])
  // Restore sample: clear Source so the selected sample is reviewed again.
  useEffect(() => {
    if (!result?.visual?.restore || handled.current === result) return
    handled.current = result
    if (params.source !== '') setParam('source', '')
  }, [result, params.source, setParam])
  const visual = result.visual
  if (!visual?.lines) return null
  const marks = new Map()
  for (const finding of visual.findings) marks.set(finding.line, [...(marks.get(finding.line) ?? []), finding])
  const current = step !== null ? visual.findings[step]?.line : null
  return <div className="cl-visual" role="region" aria-label={t('Code under review with finding markers')}>
    <div className="cl-hint" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', marginBottom: 6 }}>
      <span>{params.source.trim() ? t('Reviewing the code in Source.') : t('Reviewing the {sample} sample ({file}). Source is empty, so the sample is used.', { sample: params.sample, file: SAMPLES[params.sample].file })}</span>
      {!params.source.trim() && <button type="button" className="cl-link" onClick={() => setParam('source', SAMPLES[params.sample].source)}>{t('Edit this sample in Source')}</button>}
    </div>
    <ol className="cl-mono" style={{ margin: 0, padding: 0, listStyle: 'none', fontSize: 12, lineHeight: 1.55 }}>
      {visual.lines.map((text, index) => {
        const line = index + 1
        const found = marks.get(line)
        const background = line === current ? 'var(--wb-accent-soft)' : found ? (found.some(item => item.severity === 'high') ? 'var(--wb-danger-soft)' : 'var(--wb-warning-soft)') : undefined
        return <li key={line} style={{ display: 'grid', gridTemplateColumns: '3em minmax(0, 1fr)', background }} aria-current={line === current ? 'step' : undefined}>
          <span aria-hidden="true" style={{ color: 'var(--wb-faint)', textAlign: 'right', paddingRight: 8, userSelect: 'none' }}>{line}</span>
          <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{text || ' '}{found && <strong style={{ display: 'block', fontFamily: 'inherit', color: 'var(--wb-text)' }}>⚠ {t('Line {line}', { line })}: {found.map(item => `${t(item.title)} (${t(item.severity)})`).join('; ')}</strong>}</span>
        </li>
      })}
    </ol>
  </div>
}

const CODE_REVIEW = {
  params: {
    sample: { type: 'select', label: 'Sample', default: 'token-service', options: Object.entries(SAMPLES).map(([value, sample]) => ({ value, label: `${value} (${sample.file})` })) },
    source: { type: 'textarea', label: 'Source', default: '', rows: 12, maxLength: MAX_SOURCE, hint: 'Empty means the selected sample. Paste or edit JavaScript or Python here (up to 20,000 characters): it is read as text and never run.' },
  },
  actions: [{ id: 'review', label: 'Review' }, { id: 'restore', label: 'Restore sample' }],
  explain: [
    'Most cryptographic failures in practice are not broken algorithms but misused ones: a key committed to the repository, a token from Math.random(), ECB mode, a reused nonce, a fast hash for passwords, a tag compared with ===, encryption without authentication, certificate checks switched off, keys that are too small and password hashing with too few iterations.',
    'This reviewer reads JavaScript or Python as text. It removes comments, then eleven rules look for those patterns with a little context: the enclosing function (is the MD5 next to a password? is there a MAC in the function that encrypts?) and numeric constants defined in the file (iterations, key sizes). Each finding has a line, a severity, an explanation, a fix and the standard behind it. The code is never executed.',
    'A rule-based review is a first pass, like a linter: it finds the common mistakes quickly but has false positives and misses anything it has no pattern for. Confirm each finding by reading the code, fix it, and add tests, such as known-answer tests against official vectors (the webhook sample\'s HMAC is checked against RFC 4231 test case 2).',
  ],
  formulas: [
    { title: 'Password storage (OWASP)', equation: 'Argon2id m = 19 MiB, t = 2, p = 1  or  PBKDF2-HMAC-SHA-256 ≥ 600,000 iterations, random 16-byte salt' },
    { title: 'Tag check', equation: 'accept ⇔ timingSafeEqual(HMAC(k, m), tag)  (never tag === expected)' },
  ],
  run(params, ctx) {
    return codeReview(params, ctx)
  },
  View: CodeReviewView,
}

export const PROTOCOL_REVIEW = { 'side-channel': SIDE_CHANNEL, 'code-review': CODE_REVIEW }
