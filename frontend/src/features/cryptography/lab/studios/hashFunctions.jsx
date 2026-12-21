/**
 * Studio E tool hashing (course 7): SHA-256 and SHA3-256 from the verified teaching engine, padded
 * blocks, the SHA-256 schedule and rounds (Step), the avalanche bit map, a birthday search on a
 * truncated digest and local file verification. Tool interface: docs/CRYPTOGRAPHY.md §6.1.
 */
import { useState } from 'react'
import { useI18n } from '../../../../i18n/index.jsx'
import { MAX_COLLISION_BITS, MIN_COLLISION_BITS, SHA3_256_RATE, attemptBudget, avalanche, birthdaySearch, expectedAttempts, paddedBlocks, sha256Rounds, sha3Absorb } from '../../../../engine/cryptography/hashLab.js'
import { K } from '../../../../engine/cryptography/sha256.js'
import { bytesToHex, constantTimeEqual, hexToBytes, printable, utf8 } from '../../../../engine/cryptography/bytes.js'

const MAX_FILE_BYTES = 256 * 1024 * 1024
const hex32 = word => (word >>> 0).toString(16).padStart(8, '0')
const thousands = value => Number(value).toLocaleString('en-US')
const NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
/** A birthday candidate for display: long messages are shortened before their " #i" counter. */
const candidateText = (message, index) => `${message.length > 40 ? `${message.slice(0, 40)}…` : message} #${index}`

function describeBlock(block) {
  const count = role => block.roles.filter(item => item === role).length
  const parts = []
  if (count('message')) parts.push(`${count('message')} message byte${count('message') === 1 ? '' : 's'}`)
  if (count('marker')) parts.push('0x80 (the 1 bit)')
  if (count('suffix')) parts.push('0x06 (SHA-3 suffix 01 and the first pad bit)')
  if (count('suffix-final')) parts.push('0x86 (suffix and final pad bit in one byte)')
  if (count('zero')) parts.push(`${count('zero')} zero byte${count('zero') === 1 ? '' : 's'}`)
  if (count('length')) parts.push('the 64-bit message length')
  if (count('final')) parts.push('0x80 (the final pad bit)')
  return parts.join(', ')
}

function sha256Trace(rounds, pad, bytes, digest) {
  const block = rounds.blocks[0]
  const steps = [
    { title: `Padding: ${bytes.length} bytes → ${pad.blocks.length} block${pad.blocks.length === 1 ? '' : 's'} of 512 bits`, detail: `Append 0x80, then zeros until 8 bytes remain in the block, then the message length ${pad.messageBits} as a 64-bit big-endian number (${bytesToHex(pad.padding.subarray(pad.padding.length - 8))}).` },
    {
      title: 'Message schedule of block 1 (W0 … W63)',
      detail: 'W0–W15 are the 16 big-endian words of the block; each later word is W[t] = σ1(W[t−2]) + W[t−7] + σ0(W[t−15]) + W[t−16] mod 2³².',
      table: { title: 'Message schedule and round constants of block 1', columns: ['t', 'W[t]', 'K[t]', 'Source'], rows: block.schedule.map((word, t) => [t, word, hex32(K[t]), t < 16 ? 'message word' : 'expanded']) },
    },
  ]
  block.rounds.forEach((state, t) => {
    steps.push({ title: `Round ${t}: a = ${state[0]}, e = ${state[4]}`, detail: `T1 = h + Σ1(e) + Ch(e, f, g) + K[${t}] + W[${t}] with K[${t}] = ${hex32(K[t])}, W[${t}] = ${block.schedule[t]}; T2 = Σ0(a) + Maj(a, b, c); then a = T1 + T2, e = d + T1 and the other variables shift down. Now a b c d = ${state.slice(0, 4).join(' ')}, e f g h = ${state.slice(4).join(' ')}.` })
  })
  rounds.blocks.forEach((item, i) => {
    steps.push({ title: `Block ${i + 1} of ${rounds.blocks.length}: new chaining value H${i + 1}`, detail: `H${i + 1} = H${i} + (a, b, …, h) word by word mod 2³²: ${item.before.join(' ')} + working variables → ${item.after.join(' ')}.` })
  })
  steps.push({ title: 'Digest = H0 ‖ H1 ‖ … ‖ H7 of the last chaining value', detail: `Writing the eight 32-bit words big-endian gives the 256-bit digest ${digest}.` })
  return steps
}

function sha3Trace(sponge, pad, bytes, digest) {
  return [
    { title: `Padding: ${bytes.length} bytes → ${pad.blocks.length} block${pad.blocks.length === 1 ? '' : 's'} of ${SHA3_256_RATE * 8} bits (the rate)`, detail: 'Append the SHA-3 domain bits 01 and pad10*1: byte 0x06, zeros, and 0x80 in the last byte of the block (0x86 when only one byte is left).' },
    ...sponge.snapshots.map(snapshot => ({ title: `Absorb block ${snapshot.block + 1}: XOR into the state, then Keccak-f[1600]`, detail: `The block is XORed into the first 1088 of the 1600 state bits (the other 512 bits are the capacity), then 24 rounds of θ, ρ, π, χ, ι mix everything. Lanes 0–4 now: ${snapshot.lanes.slice(0, 5).join(' ')}.` })),
    { title: 'Squeeze: the first 256 bits of the state are the digest', detail: `Lanes 0–3 written as little-endian bytes: ${digest}.` },
  ]
}

async function hashingRun(params, ctx) {
  const bytes = utf8(params.message)
  const sha2 = params.algorithm === 'SHA-256'
  const rounds = sha2 ? sha256Rounds(bytes) : null
  const sponge = sha2 ? null : sha3Absorb(bytes)
  const digest = bytesToHex(sha2 ? rounds.digest : sponge.digest)
  const webCrypto = sha2 && ctx.subtle ? bytesToHex(new Uint8Array(await ctx.subtle.digest('SHA-256', bytes))) : null
  const pad = paddedBlocks(bytes, params.algorithm)
  const av = avalanche(bytes, params.flipBit, params.algorithm)
  const byteIndex = params.flipBit >> 3
  const mask = 0x80 >> (params.flipBit & 7)
  const metrics = [
    { label: 'Digest length', value: 256, unit: 'bits' },
    { label: 'Message', value: bytes.length, unit: 'bytes' },
    { label: 'Padded blocks', value: pad.blocks.length, unit: `× ${pad.blockSize * 8} bits` },
    { label: 'Digest bits changed by the flip', value: `${av.distance} of 256`, tone: Math.abs(av.distance - 128) <= 24 ? 'good' : 'warn' },
  ]
  if (webCrypto) metrics.push({ label: 'Web Crypto SHA-256 agrees', value: webCrypto === digest ? 'yes' : 'no', tone: webCrypto === digest ? 'good' : 'bad' })
  const outputs = [
    { label: `${params.algorithm}("${params.message.length > 60 ? `${params.message.slice(0, 60)}…` : params.message}")`, value: digest },
    { label: `Input with bit ${params.flipBit} flipped (byte ${byteIndex}: ${bytes[byteIndex].toString(16).padStart(2, '0')} → ${av.flipped[byteIndex].toString(16).padStart(2, '0')})`, value: printable(av.flipped.subarray(0, 120)) },
    { label: `${params.algorithm} of the flipped input`, value: bytesToHex(av.flippedDigest) },
  ]
  const tables = [{ title: `Padded message blocks (${pad.blockSize} bytes each)`, columns: ['Block', 'Bytes (hex)', 'Contents'], rows: pad.blocks.slice(0, 16).map(block => [block.index + 1, bytesToHex(block.bytes), describeBlock(block)]) }]
  if (sha2) tables.push({ title: 'Chaining values per block', columns: ['Block', 'H before', 'H after'], rows: rounds.blocks.map((block, i) => [i + 1, block.before.join(' '), block.after.join(' ')]) })
  const findings = [
    { tone: Math.abs(av.distance - 128) <= 24 ? 'good' : 'warn', title: `Avalanche: one flipped input bit changed ${av.distance} of 256 digest bits`, detail: `Bit ${params.flipBit} is mask 0x${mask.toString(16).padStart(2, '0')} of byte ${byteIndex}. A good hash changes each output bit with probability ½: about 128 bits, typically 128 ± 8.` },
    { tone: 'info', title: 'Fixed length, one-way', detail: `Any input gives exactly 256 bits. Finding an input for a given digest (preimage) costs about 2²⁵⁶ tries and finding any two inputs with the same digest (collision) about 2¹²⁸ (${sha2 ? 'FIPS 180-4' : 'FIPS 202'}).` },
  ]
  let summaryExtra = ''
  if (ctx.action === 'collision') {
    const bits = params.collisionBits
    const found = await birthdaySearch({ message: params.message, bits, algorithm: params.algorithm, pause: ctx.pause })
    const expected = expectedAttempts(bits)
    metrics.unshift({ label: `Attempts for a ${bits}-bit collision`, value: thousands(found.attempts), unit: `expected ≈ ${Math.round(expected)}` })
    if (found.found) {
      outputs.push({ label: `Collision, first message (#${found.first.index})`, value: `"${candidateText(params.message, found.first.index)}" → ${found.first.digest}` })
      outputs.push({ label: `Collision, second message (#${found.second.index})`, value: `"${candidateText(params.message, found.second.index)}" → ${found.second.digest}` })
      tables.push({ title: `Birthday collision on the first ${bits} bits of ${params.algorithm}`, columns: ['Candidate', 'Message', 'Full digest', `First ${bits} bits (hex)`], rows: [found.first, found.second].map(item => [item.index, candidateText(params.message, item.index), item.digest, found.prefixHex]) })
      findings.unshift({ tone: 'bad', title: `${bits}-bit collision after ${thousands(found.attempts)} attempts`, detail: `Two of ${thousands(found.attempts)} candidates share the first ${bits} bits (${found.prefixHex}) of their digests, close to √(π/2 · 2^${bits}) ≈ ${Math.round(expected)} and far fewer than the 2^${bits} = ${thousands(2 ** bits)} possible values: the birthday bound. The full digests still differ. For all 256 bits the same search needs about 2¹²⁸ attempts.` })
      summaryExtra = ` Birthday search: ${bits}-bit collision after ${thousands(found.attempts)} attempts (expected ≈ ${Math.round(expected)}).`
    } else {
      findings.unshift({ tone: 'warn', title: `No ${bits}-bit collision in ${thousands(found.attempts)} attempts`, detail: `The search stops after 16 · 2^(${bits}/2) = ${thousands(attemptBudget(bits))} attempts; this is very unlikely.` })
      summaryExtra = ' Birthday search: no collision within the attempt budget.'
    }
  }
  return {
    summary: `${params.algorithm} of ${bytes.length} byte${bytes.length === 1 ? '' : 's'} = ${digest.slice(0, 16)}…; flipping bit ${params.flipBit} changes ${av.distance} of 256 digest bits.${summaryExtra}`,
    labels: webCrypto ? ['toy', 'standard'] : ['toy'],
    metrics,
    outputs,
    tables,
    findings,
    trace: sha2 ? sha256Trace(rounds, pad, bytes, digest) : sha3Trace(sponge, pad, bytes, digest),
    visual: {
      algorithm: params.algorithm,
      blocks: pad.blocks.slice(0, 2).map(block => ({ index: block.index, bytes: Array.from(block.bytes), roles: block.roles })),
      changed: av.changed,
      distance: av.distance,
      rounds: sha2 ? rounds.blocks[0].rounds : null,
      roundStart: 2,
    },
  }
}

const ROLE_STYLE = {
  message: { label: 'message', style: {} },
  marker: { label: '0x80 marker', style: { borderColor: 'var(--wb-accent)', fontWeight: 700 } },
  suffix: { label: 'SHA-3 suffix', style: { borderColor: 'var(--wb-accent)', fontWeight: 700 } },
  'suffix-final': { label: 'suffix + final bit', style: { borderColor: 'var(--wb-accent)', fontWeight: 700 } },
  final: { label: 'final pad bit', style: { borderColor: 'var(--wb-accent)', fontWeight: 700 } },
  zero: { label: 'zero padding', style: { color: 'var(--wb-faint)', borderStyle: 'dashed' } },
  length: { label: 'length', style: { borderColor: 'var(--wb-warning)', fontStyle: 'italic' } },
}

function PaddedBlock({ block }) {
  const { t } = useI18n()
  const roles = [...new Set(block.roles)]
  return <figure className="cl-visual">
    <figcaption className="cl-hint">{t('Padded block {index}: {contents}', { index: block.index + 1, contents: describeBlock(block) })}</figcaption>
    <div role="img" aria-label={t('Padded block {index}: {contents}', { index: block.index + 1, contents: describeBlock(block) })} style={{ display: 'grid', gridTemplateColumns: 'repeat(16, minmax(0, 1fr))', gap: 2, maxWidth: 360 }}>
      {block.bytes.map((byte, i) => <span key={i} aria-hidden="true" className="cl-mono" title={ROLE_STYLE[block.roles[i]].label} style={{ fontSize: 10, textAlign: 'center', border: '1px solid var(--wb-border)', borderRadius: 3, ...ROLE_STYLE[block.roles[i]].style }}>{byte.toString(16).padStart(2, '0')}</span>)}
    </div>
    <ul className="cl-hint" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 6 }}>{roles.map(role => <li key={role}><span className="cl-mono" style={{ border: '1px solid var(--wb-border)', borderRadius: 3, padding: '0 3px', ...ROLE_STYLE[role].style }}>xx</span> {t(ROLE_STYLE[role].label)}</li>)}</ul>
  </figure>
}

function AvalancheGrid({ changed, distance }) {
  const { t } = useI18n()
  return <figure className="cl-visual">
    <div role="img" aria-label={t('Avalanche bit map: {distance} of 256 digest bits differ after flipping one input bit', { distance })} style={{ display: 'grid', gridTemplateColumns: 'repeat(16, minmax(0, 1fr))', gap: 1, maxWidth: 320 }}>
      {changed.map((bit, i) => <span key={i} aria-hidden="true" className="cl-mono" style={{ fontSize: 9, textAlign: 'center', lineHeight: '14px', borderRadius: 2, background: bit ? 'var(--wb-accent-fill)' : 'var(--wb-surface)', color: bit ? '#fff' : 'var(--wb-faint)' }}>{bit ? '1' : '0'}</span>)}
    </div>
    <figcaption className="cl-hint">{t('XOR of the two digests, 16 bits per row: 1 = the bit changed ({distance} of 256, expected about 128).', { distance })}</figcaption>
  </figure>
}

function RoundState({ rounds, round }) {
  const { t } = useI18n()
  const state = rounds[round]
  const previous = round > 0 ? rounds[round - 1] : null
  return <figure className="cl-visual">
    <figcaption className="cl-hint">{t('Working variables after round {round} (changed values highlighted and marked *)', { round })}</figcaption>
    <div className="cl-matrix" role="group" aria-label={t('Working variables after round {round}', { round })}>
      {state.map((value, i) => {
        const changed = previous && previous[i] !== value
        return <span key={i} className={changed ? 'is-changed' : ''}>{NAMES[i]} = {value}{changed ? '*' : ''}</span>
      })}
    </div>
  </figure>
}

function FileVerify() {
  const { t } = useI18n()
  const [file, setFile] = useState(null)
  const [expected, setExpected] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function choose(event) {
    const chosen = event.target.files?.[0]
    event.target.value = ''
    if (!chosen) return
    setError(''); setFile(null)
    if (chosen.size > MAX_FILE_BYTES) { setError(t('Choose a file of at most 256 MiB.')); return }
    const subtle = globalThis.crypto?.subtle
    if (!subtle) { setError(t('This browser has no Web Crypto, so it cannot hash files.')); return }
    setBusy(true)
    try {
      const digest = new Uint8Array(await subtle.digest('SHA-256', await chosen.arrayBuffer()))
      setFile({ name: chosen.name, size: chosen.size, digest })
    } catch (failure) {
      setError(failure?.message ?? String(failure))
    } finally {
      setBusy(false)
    }
  }
  const clean = expected.trim().toLowerCase().replace(/^sha-?256[:=\s]*/, '').split(/\s+/)[0] ?? ''
  const valid = /^[0-9a-f]{64}$/.test(clean)
  const match = file && valid ? constantTimeEqual(file.digest, hexToBytes(clean)) : null
  return <section className="cl-visual" aria-label={t('Local file verification')}>
    <p className="cl-hint">{t('SHA-256 by Web Crypto (Web Crypto has no SHA3-256). The file is read and hashed in this tab; it is never uploaded or saved.')}</p>
    <div className="cl-grid">
      <label className="cl-field"><span>{t('Choose a file')}</span><input className="cl-input" type="file" onChange={choose} disabled={busy} /></label>
      <label className="cl-field is-wide"><span>{t('Expected digest')}</span><input className="cl-input cl-mono" type="text" spellCheck={false} autoComplete="off" maxLength={200} placeholder={t('64 hex digits, e.g. from a download page')} value={expected} onChange={event => setExpected(event.target.value)} aria-invalid={Boolean(expected) && !valid} /></label>
    </div>
    <div role="status" className="cl-outputs" style={{ marginTop: 8 }}>
      {busy && <p className="cl-hint">{t('Hashing…')}</p>}
      {error && <p className="cl-error">{error}</p>}
      {file && <div className="cl-output"><dt>{t('SHA-256 of {name} ({size} bytes)', { name: file.name, size: thousands(file.size) })}</dt><dd className="cl-mono">{bytesToHex(file.digest)}</dd></div>}
      {expected && !valid && <p className="cl-hint">{t('The expected digest must be 64 hexadecimal digits.')}</p>}
      {match !== null && <div className={`cl-output ${match ? 'is-good' : 'is-bad'}`}><dt>{t('Verification')}</dt><dd>{match ? `✓ ${t('Match: the file has exactly the expected SHA-256 digest.')}` : `✗ ${t('Mismatch: the file differs from the one the digest describes (or the digest is for another file).')}`}</dd></div>}
    </div>
  </section>
}

function HashView({ result, step }) {
  const visual = result.visual
  if (!visual) return null
  const round = visual.rounds && step !== null && step >= visual.roundStart && step < visual.roundStart + 64 ? step - visual.roundStart : null
  return <>
    {round !== null && <RoundState rounds={visual.rounds} round={round} />}
    {visual.blocks.slice(0, 1).map(block => <PaddedBlock key={block.index} block={block} />)}
    <AvalancheGrid changed={visual.changed} distance={visual.distance} />
    <FileVerify />
  </>
}

const hashing = {
  params: {
    message: { type: 'textarea', label: 'Message', default: 'abc', maxLength: 1000, rows: 2, required: true },
    algorithm: { type: 'select', label: 'Algorithm', default: 'SHA-256', options: [{ value: 'SHA-256', label: 'SHA-256' }, { value: 'SHA3-256', label: 'SHA3-256' }] },
    flipBit: { type: 'number', label: 'Flip input bit', default: 0, min: 0, max: 31999, hint: 'Bit 0 is the most significant bit of the first byte.' },
    collisionBits: { type: 'number', label: 'Truncated collision bits', default: 16, min: MIN_COLLISION_BITS, max: MAX_COLLISION_BITS, hint: '8-24 bits; about 2^(bits/2) attempts' },
  },
  actions: [{ id: 'collision', label: 'Search for a collision' }],
  validate(params) {
    const bits = utf8(params.message).length * 8
    if (!bits) return 'Enter a message to hash.'
    if (params.flipBit >= bits) return `Flip input bit must be 0-${bits - 1} for this ${bits / 8}-byte message.`
    return null
  },
  explain: [
    'A cryptographic hash maps any input to a fixed-length digest (256 bits here) so that nobody can find an input for a given digest (preimage resistance), a second input with the same digest as a given one (second-preimage resistance), or any two inputs with equal digests (collision resistance). There is no key and no way back.',
    'SHA-256 (FIPS 180-4) pads the message with a 1 bit, zeros and the 64-bit message length to a multiple of 512 bits. Each block is expanded into 64 schedule words W[t] and mixed into eight 32-bit working variables a … h over 64 rounds; the variables are then added to the chaining value H. After the last block, the chaining value H0 … H7 written as big-endian bytes is the digest.',
    'SHA3-256 (FIPS 202) is a sponge: the padded input is XORed into a 1600-bit state 1088 bits at a time and stirred by the Keccak-f permutation, then 256 bits are squeezed out. A different design with the same fixed length and the same avalanche: flipping one input bit flips each digest bit with probability ½, about 128 bits.',
    'The birthday bound: among k random n-bit values a repeat is expected after about √(π/2 · 2ⁿ) ≈ 1.25 · 2^(n/2). A 16-bit truncated digest collides after a few hundred tries; the full 256-bit digest needs about 2¹²⁸. File verification compares a downloaded file’s SHA-256 with the published digest; it proves integrity only if the published digest itself is trustworthy (signed or fetched securely).',
  ],
  formulas: [
    { title: 'SHA-256 padding', equation: 'M ‖ 1 ‖ 0^k ‖ ⟨len(M)⟩₆₄,  (len(M) + 1 + k) ≡ 448 (mod 512)' },
    { title: 'SHA-256 round', equation: 'T1 = h + Σ1(e) + Ch(e, f, g) + K_t + W_t,  T2 = Σ0(a) + Maj(a, b, c),  a ← T1 + T2,  e ← d + T1' },
    { title: 'Birthday bound', equation: 'E[attempts] ≈ √(π/2 · 2ⁿ) ≈ 1.25 · 2^(n/2)' },
  ],
  run: hashingRun,
  View: HashView,
}

export const HASH_FUNCTIONS = { hashing }
