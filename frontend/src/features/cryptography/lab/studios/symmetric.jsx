/**
 * Studio C — Symmetric Encryption Studio: aes (course 9), modes (course 10), mac-kdf (course 13) and
 * key-lifecycle (course 14). Tool interface and result shape: docs/CRYPTOGRAPHY.md §6.1.
 *
 * Toy parts run the verified teaching engine (aes.js, modes.js, sha256.js, mac.js) with published example
 * values; standard parts use Web Crypto (AES-GCM, HMAC, HKDF, PBKDF2, SHA-256) and @noble/hashes (Argon2id)
 * with fresh keys and salts per run. Real keys are non-extractable and never displayed.
 */
import { useI18n } from '../../../../i18n/index.jsx'
import { bytesToHex, concatBytes, constantTimeEqual, hexToBytes, printable, utf8 } from '../../../../engine/cryptography/bytes.js'
import { decryptBlock, encryptBlock, expandKey, stateRows } from '../../../../engine/cryptography/aes.js'
import {
  BLOCK, TEACHING_COUNTER_HEX, TEACHING_IV_HEX, TEACHING_KEY_HEX, aesStepList, blockCounts, cbcBitFlip, cribDrag,
  ctrReuse, ctrXor, differingBytes, imageModes, keyExpansionRows, roundDifferences,
} from '../../../../engine/cryptography/modes.js'
import { lengthExtend, sha256 } from '../../../../engine/cryptography/sha256.js'
import { MAX_PBKDF2_ITERATIONS, hkdf, hmacSha256, hmacTrace, pbkdf2Sha256 } from '../../../../engine/cryptography/mac.js'
import { GCM_RANDOM_NONCE_EXPONENT, KEY_STATES, simulateLifecycle } from '../../../../engine/cryptography/lifecycle.js'

const HEX_CHARS = /^[0-9a-fA-F\s]*$/
const cleanHex = text => String(text ?? '').replace(/\s+/g, '').toLowerCase()
const hex2 = byte => byte.toString(16).padStart(2, '0')
const fmt = value => (Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '∞')
const short = (hex, length = 24) => (hex.length > length ? `${hex.slice(0, length)}…` : hex)
const TEACHING_NOTE = 'teaching value — never a real key'

/** Printable ASCII as text, every other byte (and %) as %XX, as in a URL. */
function escapeBytes(bytes) {
  return Array.from(bytes, byte => (byte >= 0x20 && byte < 0x7f && byte !== 0x25 ? String.fromCharCode(byte) : `%${hex2(byte).toUpperCase()}`)).join('')
}

const now = () => globalThis.performance?.now?.() ?? Date.now()

// ---------------------------------------------------------------------------------------------------------
// Shared view parts

/** One 4×4 AES state (FIPS 197 layout: byte i is row i mod 4, column ⌊i/4⌋). Changed bytes are bold and underlined. */
function StateMatrix({ title, state, compare = null, note = '' }) {
  const rows = stateRows(state)
  return <figure style={{ margin: 0, minWidth: 0 }}>
    <figcaption className="cl-hint">{title}</figcaption>
    <div className="cl-matrix" role="group" aria-label={`${title}: ${rows.map(row => row.map(hex2).join(' ')).join(' / ')}`}>
      {rows.flatMap((row, r) => row.map((byte, c) => {
        const index = r + 4 * c
        const changed = compare !== null && compare[index] !== byte
        return <span key={index} className={changed ? 'is-changed' : ''} style={changed ? { fontWeight: 700, textDecoration: 'underline' } : undefined}>{hex2(byte)}</span>
      }))}
    </div>
    {note && <p className="cl-hint">{note}</p>}
  </figure>
}

const rowStyle = { display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start' }

// ---------------------------------------------------------------------------------------------------------
// aes — AES round visualizer (course 9)

const FIPS_197 = {
  '2b7e151628aed2a6abf7158809cf4f3c|3243f6a8885a308d313198a2e0370734': ['Appendix B', '3925841d02dc09fbdc118597196a0b32'],
  '000102030405060708090a0b0c0d0e0f|00112233445566778899aabbccddeeff': ['Appendix C.1 (AES-128)', '69c4e0d86a7b0430d8cdb78070b4c55a'],
  '000102030405060708090a0b0c0d0e0f1011121314151617|00112233445566778899aabbccddeeff': ['Appendix C.2 (AES-192)', 'dda97ca4864cdfe06eaf70a0ec0d7191'],
  '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f|00112233445566778899aabbccddeeff': ['Appendix C.3 (AES-256)', '8ea2b7ca516745bfeafc49904b496089'],
}

const stepTitle = step => (step.round === 0 ? 'Round 0 · AddRoundKey (initial)' : `Round ${step.round} · ${step.operation}`)

function describeStep(step, rounds) {
  const changed = differingBytes(step.before, step.after)
  const state = `State after this step (column by column): ${bytesToHex(step.after)}.`
  switch (step.operation) {
    case 'SubBytes':
      return `Every byte is replaced through the S-box (its inverse in GF(2⁸) followed by an affine map); byte 0 goes ${hex2(step.before[0])} → ${hex2(step.after[0])}. ${changed} of 16 bytes changed. ${state}`
    case 'ShiftRows':
      return `Row r rotates left by r positions (row 0 stays), so the bytes of one column move to four different columns. ${step.round === rounds ? 'The final round has no MixColumns. ' : ''}${state}`
    case 'MixColumns':
      return `Each column is multiplied by the matrix [02 03 01 01; 01 02 03 01; 01 01 02 03; 03 01 01 02] over GF(2⁸): every output byte depends on all four bytes of its column. ${changed} of 16 bytes changed. ${state}`
    default:
      return `The state is XORed with round key ${step.round} = ${bytesToHex(step.roundKey)}.${step.round === rounds ? ' The result is the ciphertext.' : ''} ${state}`
  }
}

const aes = {
  params: {
    keyHex: { type: 'text', label: 'Key (hex)', default: '2b7e151628aed2a6abf7158809cf4f3c', maxLength: 100, pattern: HEX_CHARS, required: true, mono: true, wide: true, hint: '32, 48 or 64 hex digits select AES-128, AES-192 or AES-256 (spaces are ignored)' },
    plaintextHex: { type: 'text', label: 'Plaintext (hex)', default: '3243f6a8885a308d313198a2e0370734', maxLength: 64, pattern: HEX_CHARS, required: true, mono: true, wide: true, hint: 'One 16-byte block: 32 hex digits' },
    flipBit: { type: 'number', label: 'Flip plaintext bit', default: -1, min: -1, max: 127, hint: '−1 = off. Bit 0 is the most significant bit of the first byte, bit 127 the least significant bit of the last.' },
  },
  validate(params) {
    const key = cleanHex(params.keyHex).length, block = cleanHex(params.plaintextHex).length
    if (![32, 48, 64].includes(key)) return `The key has ${key} hex digits; AES needs 32 (AES-128), 48 (AES-192) or 64 (AES-256).`
    if (block !== 32) return `The plaintext has ${block} hex digits; AES encrypts one block of exactly 32 (16 bytes).`
    return null
  },
  explain: [
    'AES (FIPS 197) encrypts one 16-byte block, arranged as a 4×4 matrix of bytes, the state. After an initial AddRoundKey, each round applies SubBytes (a nonlinear byte substitution), ShiftRows (rotates row r by r positions), MixColumns (mixes each column in GF(2⁸)) and AddRoundKey (XOR with the round key). The last round skips MixColumns. AES-128, AES-192 and AES-256 use 10, 12 and 14 rounds.',
    'The key schedule expands the cipher key into one 16-byte round key per round plus one: each new word is the previous word, passed through RotWord, SubWord and a round constant every Nk words, XORed with the word Nk positions back.',
    'Flip one plaintext bit to watch diffusion: after round 1 the difference sits in one column (at most 32 bits), after round 2 it covers all 16 bytes, and from then on about half of the 128 bits differ, as for a random permutation.',
    'This is an educational implementation verified against FIPS 197 and OpenSSL. It is not constant-time: its S-box table lookups leak through cache timing (course 22). Real systems use AES through Web Crypto or a vetted library, normally in an authenticated mode such as GCM.',
  ],
  formulas: [
    { title: 'Round', equation: 'state ← AddRoundKey(MixColumns(ShiftRows(SubBytes(state))), Kᵣ)' },
    { title: 'Key expansion', equation: 'w[i] = w[i−Nk] ⊕ SubWord(RotWord(w[i−1])) ⊕ Rcon[i/Nk]  if i mod Nk = 0,  else w[i−Nk] ⊕ w[i−1]' },
    { title: 'S-box', equation: 'S(a) = A·a⁻¹ ⊕ 0x63  in GF(2⁸) = GF(2)[x]/(x⁸ + x⁴ + x³ + x + 1)' },
  ],
  run(params) {
    const keyHex = cleanHex(params.keyHex), plaintextHex = cleanHex(params.plaintextHex)
    const key = hexToBytes(keyHex), block = hexToBytes(plaintextHex)
    const expanded = expandKey(key)
    const { output, steps } = encryptBlock(key, block, { trace: true, expanded })
    const list = aesStepList(steps)
    const rounds = expanded.rounds, bits = key.length * 8
    const ciphertext = bytesToHex(output)
    const decrypted = bytesToHex(decryptBlock(key, output, { expanded }))
    const schedule = keyExpansionRows(key)
    const diff = params.flipBit >= 0 ? roundDifferences(key, block, params.flipBit) : null
    const vector = FIPS_197[`${keyHex}|${plaintextHex}`]

    const outputs = [
      { label: 'Ciphertext', value: ciphertext },
      { label: 'Decrypted again (inverse cipher)', value: decrypted, tone: decrypted === plaintextHex ? 'good' : 'bad' },
      { label: 'Key', value: `${keyHex} (${TEACHING_NOTE})` },
    ]
    const metrics = [
      { label: 'Key size', value: bits, unit: `bits (AES-${bits})` },
      { label: 'Rounds', value: rounds },
      { label: 'Round keys', value: rounds + 1 },
      { label: 'Transformations', value: list.length },
    ]
    const findings = []
    if (vector) {
      findings.push(vector[1] === ciphertext
        ? { tone: 'good', title: `Matches FIPS 197 ${vector[0]}`, detail: `The published ciphertext is ${vector[1]}; this run reproduces it.` }
        : { tone: 'bad', title: `Does not match FIPS 197 ${vector[0]}`, detail: `Expected ${vector[1]}.` })
    }
    findings.push({ tone: 'info', title: 'Educational AES', detail: 'Verified against FIPS 197 and OpenSSL, but not constant-time: S-box table lookups depend on secret bytes, which cache-timing attacks can observe. Use Web Crypto or a vetted library for real data.' })
    let bars
    if (diff) {
      const final = diff.rounds.at(-1)
      outputs.push(
        { label: `Plaintext with bit ${params.flipBit} flipped`, value: bytesToHex(diff.flipped) },
        { label: 'Ciphertext of the flipped plaintext', value: bytesToHex(diff.modified.output) },
      )
      metrics.push({ label: 'Differing ciphertext bits', value: final.bits, unit: 'of 128', tone: final.bits >= 40 && final.bits <= 88 ? 'good' : 'warn' })
      findings.push({ tone: 'info', title: 'Diffusion', detail: `One flipped bit: ${diff.rounds[0].bits} bit after the initial AddRoundKey, ${diff.rounds[1].bits} bits in ${diff.rounds[1].bytes} bytes (one column) after round 1, ${diff.rounds[2].bits} bits in ${diff.rounds[2].bytes} bytes after round 2, and ${final.bits} of 128 bits in the ciphertext (about 64 expected).` })
      bars = {
        title: 'Differing state bits after each round (R0 = after the initial AddRoundKey)',
        items: diff.rounds.map(round => ({ label: `R${round.round}`, value: round.bits })),
        unit: 'bits',
        reference: diff.rounds.map(() => ({ value: 64 })),
        referenceLabel: 'Half of 128 bits',
      }
    }
    return {
      summary: `AES-${bits} encrypted ${plaintextHex} to ${ciphertext} in ${rounds} rounds (${list.length} transformations); press Step to walk them.`,
      labels: ['toy'],
      metrics,
      outputs,
      findings,
      bars,
      tables: [
        { title: 'Round keys', columns: ['Round', 'Round key (hex)', 'Words'], rows: expanded.roundKeys.map((roundKey, round) => [round, bytesToHex(roundKey), `w[${4 * round}]…w[${4 * round + 3}]`]) },
        { title: 'State per round (FIPS 197 Appendix B layout, hex column by column)', columns: ['Round', 'Start of round', 'After SubBytes', 'After ShiftRows', 'After MixColumns', 'Round key', 'End of round'], rows: steps.map(step => step.round === 0
          ? ['input', bytesToHex(step.start), '', '', '', bytesToHex(step.roundKey), bytesToHex(step.end)]
          : [step.round, bytesToHex(step.start), bytesToHex(step.afterSubBytes), bytesToHex(step.afterShiftRows), step.afterMixColumns ? bytesToHex(step.afterMixColumns) : '—', bytesToHex(step.roundKey), bytesToHex(step.end)]) },
        { title: `Key expansion (FIPS 197 Appendix A layout, Nk = ${schedule.nk})`, columns: ['i', 'temp', 'After RotWord', 'After SubWord', 'Rcon[i/Nk]', 'After XOR with Rcon', 'w[i−Nk]', 'w[i] = temp ⊕ w[i−Nk]'], rows: schedule.rows.map(row => (row.fromKey
          ? [row.i, 'cipher key', '', '', '', '', '', row.word]
          : [row.i, row.temp, row.rotWord ?? '', row.subWord ?? '', row.rcon ?? '', row.afterRcon ?? '', row.previous, row.word])) },
      ],
      trace: list.map(step => ({
        title: stepTitle(step),
        detail: describeStep(step, rounds),
        table: { title: 'State after this step', columns: ['Row', 'c0', 'c1', 'c2', 'c3'], rows: stateRows(step.after).map((row, r) => [`r${r}`, ...row.map(hex2)]) },
      })),
      visual: { list, flipped: diff ? aesStepList(diff.modified.steps) : null, flipBit: params.flipBit },
    }
  },
  View: AesView,
}

function AesView({ result, step }) {
  const { t } = useI18n()
  const visual = result.visual
  if (!visual?.list?.length) return null
  const index = step ?? visual.list.length - 1
  const current = visual.list[index]
  const flipped = visual.flipped?.[index]
  return <div className="cl-visual" aria-label={t('AES state for the selected step')}>
    <p className="cl-hint">{step === null ? t('Showing the last transformation. Press Step to walk all {total}.', { total: visual.list.length }) : t('Transformation {current} of {total}', { current: index + 1, total: visual.list.length })}</p>
    <p style={{ fontSize: 13, margin: '4px 0 8px' }}><strong>{t(stepTitle(current))}</strong></p>
    <div style={rowStyle}>
      <StateMatrix title={t('State before')} state={current.before} />
      {current.roundKey && <StateMatrix title={t('Round key {round}', { round: current.round })} state={current.roundKey} />}
      <StateMatrix title={t('State after')} state={current.after} compare={current.before} note={t('{count} of 16 bytes changed (bold, underlined)', { count: differingBytes(current.before, current.after) })} />
      {flipped && <StateMatrix title={t('Same step, plaintext bit {bit} flipped', { bit: visual.flipBit })} state={flipped.after} compare={current.after} note={t('{count} of 16 bytes differ from the original run (bold, underlined)', { count: differingBytes(current.after, flipped.after) })} />}
    </div>
  </div>
}

// ---------------------------------------------------------------------------------------------------------
// modes — block cipher modes (course 10)

// Option labels start with the option value, which is how course steps name them.
const DEMOS = [
  { value: 'ecb-image', label: 'ecb-image — ECB, CBC and CTR on an image' },
  { value: 'cbc-flip', label: 'cbc-flip — CBC bit flipping' },
  { value: 'ctr-reuse', label: 'ctr-reuse — CTR keystream reuse' },
  { value: 'gcm-tamper', label: 'gcm-tamper — AES-GCM tampering (Web Crypto)' },
]
const IMAGES = [
  { value: 'logo', label: 'logo — padlock', name: 'padlock logo' },
  { value: 'stripes', label: 'stripes — diagonal stripes', name: 'diagonal stripes' },
  { value: 'checker', label: 'checker — checkerboard', name: 'checkerboard' },
]
const TAMPERS = [
  { value: 'none', label: 'none — honest delivery', name: 'nothing' },
  { value: 'ciphertext', label: 'ciphertext', name: 'ciphertext' },
  { value: 'aad', label: 'aad — the receiver\'s associated data', name: 'associated data' },
  { value: 'tag', label: 'tag — authentication tag', name: 'authentication tag' },
  { value: 'nonce', label: 'nonce', name: 'nonce' },
]

const teachingOutputs = (...extra) => [
  { label: 'Teaching key (SP 800-38A example)', value: `${TEACHING_KEY_HEX} (${TEACHING_NOTE})` },
  ...extra,
]
const paddedLength = length => (Math.floor(length / BLOCK) + 1) * BLOCK
const flipCopy = (bytes, index, mask = 0x01) => {
  const copy = Uint8Array.from(bytes)
  copy[index] ^= mask
  return copy
}

function ecbImage(params) {
  const images = imageModes(params.image)
  const plainCounts = blockCounts(images.plaintext.bytes)
  const ecbCounts = new Map(blockCounts(images.ecb.bytes).map(item => [item.hex, item.count]))
  const top = plainCounts[0]
  const name = IMAGES.find(item => item.value === params.image).name
  return {
    summary: `The ${name} (32×32 gray pixels, 64 blocks) encrypted with ECB, CBC and CTR under one teaching key: ECB gives ${images.ecb.distinctBlocks} distinct ciphertext blocks for ${images.plaintext.distinctBlocks} distinct plaintext tiles, CBC and CTR give 64.`,
    labels: ['toy'],
    metrics: [
      { label: 'Blocks in the image', value: 64 },
      { label: 'Distinct plaintext blocks', value: images.plaintext.distinctBlocks },
      { label: 'Distinct ECB blocks', value: images.ecb.distinctBlocks, tone: 'bad' },
      { label: 'Distinct CBC blocks', value: images.cbc.distinctBlocks, tone: 'good' },
      { label: 'Distinct CTR blocks', value: images.ctr.distinctBlocks, tone: 'good' },
    ],
    outputs: teachingOutputs(
      { label: 'CBC IV (SP 800-38A F.2.1)', value: TEACHING_IV_HEX },
      { label: 'CTR initial counter block (SP 800-38A F.5.1)', value: TEACHING_COUNTER_HEX },
    ),
    tables: [{
      title: 'Most repeated plaintext tiles and their ECB ciphertext blocks',
      columns: ['Plaintext block (hex)', 'Times in the image', 'ECB ciphertext block (hex)', 'Times in the ECB ciphertext'],
      rows: plainCounts.slice(0, 6).map(item => {
        const cipher = bytesToHex(images.ecb.bytes.subarray(item.first * BLOCK, (item.first + 1) * BLOCK))
        return [item.hex, item.count, cipher, ecbCounts.get(cipher)]
      }),
    }],
    findings: [
      { tone: 'bad', title: 'ECB keeps the picture', detail: `Equal plaintext blocks encrypt to equal ciphertext blocks under one key. The most common tile occurs ${top.count} times and so does its ciphertext block, so the outline survives encryption.` },
      { tone: 'good', title: 'CBC and CTR: all 64 ciphertext blocks differ', detail: 'CBC XORs each block with the previous ciphertext block before encrypting; CTR XORs each block with a different keystream block. Both need a fresh IV or counter for every message under the same key.' },
      { tone: 'warn', title: 'Confidentiality only', detail: 'ECB, CBC and CTR do not detect changes to the ciphertext. The cbc-flip and gcm-tamper demonstrations show why an authenticated mode is needed.' },
    ],
    trace: [
      { title: 'Serialise the image', detail: 'The 32×32 image has one gray byte per pixel and is stored tile by tile: block i is the 4×4 tile i (8 tiles per row). 1024 bytes = 64 blocks, so no padding is needed.' },
      { title: 'ECB', detail: 'Cᵢ = AES(K, Pᵢ) for every block independently: equal tiles give equal ciphertext blocks.' },
      { title: 'CBC', detail: `C₀ = IV = ${TEACHING_IV_HEX}; Cᵢ = AES(K, Pᵢ ⊕ Cᵢ₋₁): each ciphertext block depends on all earlier blocks.` },
      { title: 'CTR', detail: `Tᵢ = ${TEACHING_COUNTER_HEX} + i − 1; Cᵢ = Pᵢ ⊕ AES(K, Tᵢ): every position gets a different keystream block.` },
      { title: 'Count distinct blocks', detail: `Plaintext ${images.plaintext.distinctBlocks}, ECB ${images.ecb.distinctBlocks}, CBC ${images.cbc.distinctBlocks}, CTR ${images.ctr.distinctBlocks}.` },
    ],
    visual: { demo: 'ecb-image', images: Object.fromEntries(Object.entries(images).map(([key, value]) => [key, { pixels: value.pixels, distinct: value.distinctBlocks }])) },
  }
}

function cbcFlip(params) {
  const key = hexToBytes(TEACHING_KEY_HEX), iv = hexToBytes(TEACHING_IV_HEX)
  const flip = cbcBitFlip(key, iv, utf8(params.message), params.flipByte, 0x01)
  const blocks = flip.padded.length / BLOCK
  const k = flip.block + 1
  const findings = [{ tone: 'bad', title: `Block ${k} decrypts to garbage`, detail: `Pᵢ = D(K, Cᵢ) ⊕ Cᵢ₋₁. Changing one bit of C${k} changes D(K, C${k}) unpredictably: ${flip.garbledBits} of 128 bits of P${k} changed.` }]
  if (flip.nextIndex !== null) {
    const before = flip.padded[flip.nextIndex], after = flip.decrypted[flip.nextIndex]
    findings.push({ tone: 'bad', title: `Block ${k + 1}: exactly the flipped bit changed`, detail: `Byte ${flip.nextIndex} went from ${hex2(before)} ('${printable([before])}') to ${hex2(after)} ('${printable([after])}'), because P${k + 1} = D(K, C${k + 1}) ⊕ C${k}. Knowing the plaintext byte p, an attacker XORs the ciphertext byte with p ⊕ p′ to write any chosen p′, without the key.` })
  } else {
    findings.push({ tone: 'info', title: 'The flipped byte is in the last block', detail: 'There is no next block, so only this block (which holds the padding) is affected.' })
  }
  findings.push(flip.padding.ok
    ? { tone: 'warn', title: 'No error: the receiver accepts the modified message', detail: 'The padding is still valid, so CBC decryption reports nothing. CBC has no integrity: use an AEAD mode such as AES-GCM (see gcm-tamper) or encrypt-then-MAC.' }
    : { tone: 'warn', title: 'Padding error', detail: `${flip.padding.reason} A receiver that reveals padding errors is a padding oracle (Vaudenay, 2002): an attacker can decrypt whole messages one byte at a time by flipping bytes and watching for the error.` })
  return {
    summary: `CBC under the teaching key: flipping bit 0x01 of ciphertext byte ${params.flipByte} garbles plaintext block ${k}${flip.nextIndex !== null ? ` and flips the same bit of byte ${flip.nextIndex} in block ${k + 1}` : ''}; ${flip.padding.ok ? 'the padding stays valid, so no error is reported' : 'the padding check fails'}.`,
    labels: ['toy'],
    metrics: [
      { label: 'Ciphertext', value: flip.ciphertext.length, unit: `bytes (${blocks} blocks)` },
      { label: 'Flipped byte', value: params.flipByte, unit: `in block ${k}` },
      { label: 'Bits changed in the flipped block', value: flip.garbledBits, unit: 'of 128', tone: 'bad' },
      { label: 'Bits changed in the next block', value: flip.nextIndex !== null ? 1 : 0, tone: flip.nextIndex !== null ? 'bad' : undefined },
      { label: 'Receiver error', value: flip.padding.ok ? 'none' : 'padding error', tone: 'warn' },
    ],
    outputs: teachingOutputs(
      { label: 'IV (SP 800-38A F.2.1)', value: TEACHING_IV_HEX },
      { label: 'Plaintext with PKCS#7 padding (hex)', value: bytesToHex(flip.padded) },
      { label: 'Ciphertext (hex)', value: bytesToHex(flip.ciphertext) },
      { label: 'Ciphertext after the bit flip (hex)', value: bytesToHex(flip.tampered), tone: 'warn' },
      { label: 'Decrypted (hex)', value: bytesToHex(flip.decrypted), tone: 'bad' },
      { label: 'Decrypted (text, · = unprintable)', value: printable(flip.decrypted), tone: 'bad' },
    ),
    findings,
    trace: Array.from({ length: blocks }, (_, i) => {
      const changed = flip.changed.filter(index => index >= i * BLOCK && index < (i + 1) * BLOCK)
      return {
        title: `Decrypt block ${i + 1}: P${i + 1} = D(K, C${i + 1}) ⊕ ${i ? `C${i}` : 'IV'}`,
        detail: `${changed.length ? `${changed.length} byte(s) differ from the original: ${changed.join(', ')}.` : 'Unchanged.'} Decrypted: ${printable(flip.decrypted.subarray(i * BLOCK, (i + 1) * BLOCK))}`,
      }
    }),
    visual: { demo: 'cbc-flip', tampered: flip.tampered, decrypted: flip.decrypted, padded: flip.padded, flipByte: params.flipByte, changed: flip.changed },
  }
}

function ctrReuseDemo(params) {
  const key = hexToBytes(TEACHING_KEY_HEX), counter = hexToBytes(TEACHING_COUNTER_HEX)
  const p1 = utf8(params.message), p2 = utf8(params.message2), crib = utf8(params.crib)
  const reuse = ctrReuse(key, counter, p1, p2)
  const rows = cribDrag(reuse.xorCiphertexts, crib)
  const readable = rows.filter(row => row.plausible)
  const best = readable[0] ?? [...rows].sort((a, b) => b.score - a.score)[0]
  const keystream = Uint8Array.from(crib, (byte, i) => byte ^ reuse.c1[best.offset + i])
  return {
    summary: `Both messages were encrypted with the same key and initial counter, so c₁ ⊕ c₂ = p₁ ⊕ p₂ (${bytesToHex(reuse.xorCiphertexts.subarray(0, 6))}…). The crib "${params.crib}" gives readable text at ${readable.length} of ${rows.length} offsets.`,
    labels: ['toy'],
    metrics: [
      { label: 'Compared bytes', value: reuse.length },
      { label: 'c₁ ⊕ c₂ = p₁ ⊕ p₂', value: reuse.equal ? 'yes' : 'no', tone: 'bad' },
      { label: 'Crib offsets tried', value: rows.length },
      { label: 'Readable offsets', value: readable.length },
    ],
    outputs: teachingOutputs(
      { label: 'Initial counter block, used twice (SP 800-38A F.5.1)', value: TEACHING_COUNTER_HEX, tone: 'bad' },
      { label: 'Ciphertext 1 (hex)', value: bytesToHex(reuse.c1) },
      { label: 'Ciphertext 2 (hex)', value: bytesToHex(reuse.c2) },
      { label: 'c₁ ⊕ c₂ (hex)', value: bytesToHex(reuse.xorCiphertexts), tone: 'bad' },
      { label: 'p₁ ⊕ p₂ (hex)', value: bytesToHex(reuse.xorPlaintexts) },
      { label: `Crib at offset ${best.offset} gives`, value: printable(best.candidate) },
    ),
    tables: [{
      title: 'Crib dragging: crib ⊕ (c₁ ⊕ c₂) at each offset',
      columns: ['Offset', 'Candidate text', 'Candidate (hex)', 'Text-like bytes', 'Readable'],
      rows: rows.map(row => [row.offset, printable(row.candidate), bytesToHex(row.candidate), `${Math.round(100 * row.score)}%`, row.plausible ? 'yes' : 'no']),
      highlight: rows.map((row, i) => (row.plausible ? i : -1)).filter(i => i >= 0),
    }],
    findings: [
      { tone: 'bad', title: 'Keystream reused: c₁ ⊕ c₂ = p₁ ⊕ p₂', detail: 'CTR XORs the plaintext with AES(K, counter). The same key and counter give the same keystream, so XORing the two ciphertexts cancels it and leaves the XOR of the plaintexts, without the key.' },
      { tone: 'warn', title: `The crib reads as text at offset${readable.length === 1 ? '' : 's'} ${readable.map(row => `${row.offset} ("${printable(row.candidate)}")`).join(', ') || 'none'}`, detail: 'If the crib is in one message at an offset, crib ⊕ (c₁ ⊕ c₂) there is the other message. Readable candidates are where to look; a person (or a language model) decides which one is right and extends it.' },
      { tone: 'warn', title: 'A correct guess also reveals keystream', detail: `At offset ${best.offset}, c₁ ⊕ crib = ${bytesToHex(keystream)}: keystream bytes ${best.offset}–${best.offset + crib.length - 1} that decrypt the same positions of every message encrypted with this key and counter.` },
      { tone: 'info', title: 'Use each counter block once per key', detail: 'Give every message a unique nonce or counter range (SP 800-38A Appendix B), or use AES-GCM with unique 96-bit nonces, which also authenticates.' },
    ],
    trace: rows.map(row => ({ title: `Crib at offset ${row.offset}: "${printable(row.candidate)}"`, detail: `crib ⊕ (c₁ ⊕ c₂)[${row.offset}…${row.offset + crib.length - 1}] = ${bytesToHex(row.candidate)}: ${row.plausible ? 'readable text, a candidate' : 'not text, so the crib is not here'}.` })),
    visual: { demo: 'ctr-reuse', xor: reuse.xorCiphertexts, crib: params.crib, rows: rows.map(row => ({ offset: row.offset, candidate: printable(row.candidate), plausible: row.plausible })), best: best.offset },
  }
}

async function gcmTamper(params, ctx) {
  const subtle = ctx.subtle
  if (!subtle) throw new Error('This browser has no Web Crypto, which the AES-GCM demonstration needs.')
  const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const nonce = ctx.randomBytes(12)
  const aad = utf8(params.aad), plaintext = utf8(params.message)
  const sealed = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: aad, tagLength: 128 }, key, plaintext))
  const ciphertext = sealed.slice(0, sealed.length - 16), tag = sealed.slice(sealed.length - 16)
  let rNonce = nonce, rAad = aad, rCiphertext = ciphertext, rTag = tag, change = 'Nothing: the receiver gets exactly what was sent.'
  if (params.tamper === 'ciphertext') { rCiphertext = flipCopy(ciphertext, params.flipByte); change = `Bit 0x01 of ciphertext byte ${params.flipByte} flipped.` }
  if (params.tamper === 'aad') { rAad = aad.length ? flipCopy(aad, aad.length - 1) : Uint8Array.of(0x01); change = 'The receiver\'s copy of the associated data changed in its last byte.' }
  if (params.tamper === 'tag') { rTag = flipCopy(tag, 15); change = 'Bit 0x01 of the last tag byte flipped.' }
  if (params.tamper === 'nonce') { rNonce = flipCopy(nonce, 11); change = 'Bit 0x01 of the last nonce byte flipped.' }
  let released = null, failure = null
  try {
    released = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: rNonce, additionalData: rAad, tagLength: 128 }, key, concatBytes(rCiphertext, rTag)))
  } catch (error) {
    failure = error?.name || 'OperationError'
  }
  const accepted = released !== null
  const labels = ['standard']
  const findings = []
  if (accepted) {
    findings.push({ tone: params.tamper === 'none' ? 'good' : 'bad', title: 'Tag verified: plaintext released', detail: `The receiver recomputed the tag over the associated data and the ciphertext and got the same value, so it released "${printable(released)}". The associated data is authenticated, not encrypted: it travels in the clear.` })
  } else {
    findings.push({ tone: 'good', title: 'Tampering detected: no plaintext released', detail: `Decryption failed with ${failure}. GCM checks the tag before releasing any plaintext, so a modified ${{ ciphertext: 'ciphertext', aad: 'associated data', tag: 'tag', nonce: 'nonce' }[params.tamper]} yields nothing to the receiver (and nothing to an attacker probing it).` })
  }
  if (params.tamper === 'ciphertext') {
    const toyCounter = hexToBytes(TEACHING_COUNTER_HEX), toyKey = hexToBytes(TEACHING_KEY_HEX)
    const toyDecrypted = ctrXor(toyKey, toyCounter, flipCopy(ctrXor(toyKey, toyCounter, plaintext), params.flipByte))
    labels.push('toy')
    findings.push({ tone: 'info', title: 'Without the tag (plain CTR) the change would pass', detail: `The same flip on a teaching-key CTR ciphertext decrypts without any error, and plaintext byte ${params.flipByte} silently changes from ${hex2(plaintext[params.flipByte])} to ${hex2(toyDecrypted[params.flipByte])}. GCM is CTR encryption plus a GHASH tag; the tag is what catches it.` })
  }
  findings.push({ tone: 'warn', title: 'Never reuse a nonce under one key', detail: `A repeated GCM nonce leaks p₁ ⊕ p₂ (as in ctr-reuse) and the GHASH key, which lets an attacker forge tags. With random 96-bit nonces SP 800-38D §8.3 allows at most 2^${GCM_RANDOM_NONCE_EXPONENT} messages per key (course 14).` })
  return {
    summary: accepted
      ? `AES-256-GCM (Web Crypto, fresh non-extractable key): the tag verified and the receiver got the plaintext back${params.tamper === 'none' ? '' : ', although the message was modified'}.`
      : `AES-256-GCM (Web Crypto, fresh non-extractable key): the ${TAMPERS.find(item => item.value === params.tamper).name} was modified, authentication failed and no plaintext was released.`,
    labels,
    metrics: [
      { label: 'Key', value: 256, unit: 'bits, non-extractable, new each run' },
      { label: 'Nonce', value: 96, unit: 'bits, random' },
      { label: 'Tag', value: 128, unit: 'bits' },
      { label: 'Tag check', value: accepted ? 'passed' : 'failed', tone: accepted ? (params.tamper === 'none' ? 'good' : 'bad') : 'good' },
    ],
    outputs: [
      { label: 'Nonce (hex)', value: bytesToHex(nonce) },
      { label: 'Associated data (sender)', value: params.aad, mono: false },
      { label: 'Associated data (receiver)', value: params.tamper === 'aad' ? `${printable(rAad)} (${bytesToHex(rAad)})` : params.aad, tone: params.tamper === 'aad' ? 'warn' : undefined, mono: false },
      { label: 'Ciphertext (hex)', value: bytesToHex(ciphertext) },
      { label: 'Authentication tag (hex)', value: bytesToHex(tag) },
      { label: 'What the attacker changed', value: change, tone: params.tamper === 'none' ? undefined : 'warn', mono: false },
      { label: 'Receiver output', value: accepted ? printable(released) : `Rejected (${failure}): no plaintext released`, tone: accepted ? (params.tamper === 'none' ? 'good' : 'bad') : 'good' },
    ],
    findings,
    trace: [
      { title: 'Generate a fresh key', detail: 'crypto.subtle.generateKey AES-GCM, 256 bits, extractable = false: the key stays inside Web Crypto and disappears with this run.' },
      { title: 'Draw a random 96-bit nonce', detail: `crypto.getRandomValues → ${bytesToHex(nonce)}. Public, but it must never repeat under the same key.` },
      { title: 'Encrypt and authenticate', detail: `CTR encryption of ${plaintext.length} bytes, then a GHASH tag over the associated data "${params.aad}" and the ciphertext: ciphertext ‖ 128-bit tag.` },
      { title: params.tamper === 'none' ? 'Deliver unchanged' : `Tamper with the ${TAMPERS.find(item => item.value === params.tamper).name}`, detail: change },
      { title: accepted ? 'Verify: accepted' : 'Verify: rejected', detail: accepted ? 'The recomputed tag matches; the plaintext is released.' : `The recomputed tag differs: ${failure}, and no plaintext is released.` },
    ],
    visual: { demo: 'gcm-tamper', tamper: params.tamper, accepted, failure, released: accepted ? printable(released) : null },
  }
}

const modes = {
  params: {
    demo: { type: 'select', label: 'Demonstration', default: 'ecb-image', options: DEMOS },
    image: { type: 'select', label: 'Image', default: 'logo', options: IMAGES, when: p => p.demo === 'ecb-image' },
    message: { type: 'text', label: 'Message', default: 'ATTACK AT DAWN. RETREAT AT DUSK.', maxLength: 64, required: true, wide: true, when: p => p.demo !== 'ecb-image' },
    message2: { type: 'text', label: 'Second message', default: 'MEET AT THE OLD MILL BY NOON!!!!', maxLength: 64, required: true, wide: true, when: p => p.demo === 'ctr-reuse' },
    flipByte: { type: 'number', label: 'Flip ciphertext byte', default: 3, min: 0, max: 31, hint: 'Index of the ciphertext byte whose lowest bit (0x01) is flipped', when: p => p.demo === 'cbc-flip' || (p.demo === 'gcm-tamper' && p.tamper === 'ciphertext') },
    crib: { type: 'text', label: 'Crib', default: 'ATTACK', maxLength: 64, required: true, hint: 'A word you guess is in one of the messages', when: p => p.demo === 'ctr-reuse' },
    tamper: { type: 'select', label: 'Tamper with', default: 'none', options: TAMPERS, when: p => p.demo === 'gcm-tamper' },
    aad: { type: 'text', label: 'Associated data', default: 'header:v1', maxLength: 128, hint: 'Authenticated but not encrypted; sender and receiver both use this value', when: p => p.demo === 'gcm-tamper' },
  },
  // gcm-tamper makes a real key per run, and autoRun is a per-tool switch, so every demonstration runs on Run.
  autoRun: false,
  validate(params) {
    if (params.demo === 'cbc-flip') {
      const length = paddedLength(utf8(params.message).length)
      if (params.flipByte >= length) return `The CBC ciphertext has ${length} bytes (message plus padding): choose a byte from 0 to ${length - 1}.`
    }
    if (params.demo === 'gcm-tamper' && params.tamper === 'ciphertext') {
      const length = utf8(params.message).length
      if (params.flipByte >= length) return `The GCM ciphertext has ${length} bytes, as many as the message: choose a byte from 0 to ${length - 1}.`
    }
    if (params.demo === 'ctr-reuse') {
      const common = Math.min(utf8(params.message).length, utf8(params.message2).length)
      const crib = utf8(params.crib).length
      if (crib > common) return `The crib has ${crib} bytes, but the two messages overlap in only ${common} bytes.`
    }
    return null
  },
  explain: [
    'A block cipher encrypts one 16-byte block; a mode of operation (SP 800-38A) turns it into encryption of whole messages. ECB encrypts every block independently, so equal plaintext blocks give equal ciphertext blocks and patterns survive. CBC XORs each block with the previous ciphertext block (starting from an IV); CTR turns AES into a stream cipher by encrypting a counter and XORing the keystream with the data.',
    'None of these modes protects integrity. In CBC, flipping a ciphertext bit garbles that block and flips the same bit in the next one; in CTR a flipped ciphertext bit flips exactly that plaintext bit. CTR must never reuse a counter block under one key: the keystream cancels and c₁ ⊕ c₂ = p₁ ⊕ p₂, which guessed words (cribs) unravel.',
    'Authenticated encryption with associated data (AEAD) such as AES-GCM (SP 800-38D) adds a tag over the associated data and the ciphertext. The receiver checks the tag before releasing anything, so any change to the ciphertext, associated data, tag or nonce makes decryption fail. GCM still needs a unique nonce per message under each key.',
    'The ECB, CBC and CTR demonstrations use the teaching AES with the published SP 800-38A example key, IV and counter, shown so you can check every value; they are teaching values, never real keys. The GCM demonstration uses Web Crypto with a new non-extractable 256-bit key for every run. Each demonstration runs when you press Run.',
  ],
  formulas: [
    { title: 'ECB', equation: 'Cᵢ = E(K, Pᵢ)' },
    { title: 'CBC', equation: 'Cᵢ = E(K, Pᵢ ⊕ Cᵢ₋₁),  C₀ = IV;   Pᵢ = D(K, Cᵢ) ⊕ Cᵢ₋₁' },
    { title: 'CTR', equation: 'Cᵢ = Pᵢ ⊕ E(K, Tᵢ),  Tᵢ₊₁ = Tᵢ + 1;   same K and T: C₁ ⊕ C₂ = P₁ ⊕ P₂' },
    { title: 'GCM', equation: 'C = CTR(K, J₀ + 1, P),  T = E(K, J₀) ⊕ GHASH_H(A, C),  H = E(K, 0¹²⁸)' },
  ],
  run(params, ctx) {
    switch (params.demo) {
      case 'cbc-flip': return cbcFlip(params)
      case 'ctr-reuse': return ctrReuseDemo(params)
      case 'gcm-tamper': return gcmTamper(params, ctx)
      default: return ecbImage(params)
    }
  },
  View: ModesView,
}

/** 32×32 gray pixels as an SVG: one path per gray level. */
function PixelImage({ title, pixels, distinct }) {
  const { t } = useI18n()
  const groups = new Map()
  pixels.forEach((value, i) => {
    if (!groups.has(value)) groups.set(value, [])
    groups.get(value).push(`M${i % 32} ${Math.floor(i / 32)}h1v1h-1z`)
  })
  const caption = t('{title}: {count} distinct blocks of 64', { title, count: distinct })
  return <figure style={{ margin: 0, minWidth: 0 }}>
    <svg className="cl-svg" viewBox="0 0 32 32" width="100%" role="img" aria-label={caption} shapeRendering="crispEdges" style={{ maxWidth: 180, border: '1px solid var(--wb-border)' }}>
      {[...groups].map(([value, d]) => <path key={value} d={d.join('')} fill={`rgb(${value},${value},${value})`} />)}
    </svg>
    <figcaption className="cl-hint">{caption}</figcaption>
  </figure>
}

function ByteRow({ label, bytes, marked, text = false }) {
  const { t } = useI18n()
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
    <span className="cl-hint">{label}</span>
    <div className="cl-chars">{Array.from(bytes, (byte, i) => {
      const isMarked = marked.has(i)
      return <span key={i} className={`cl-char ${isMarked ? 'is-current' : ''}`} title={isMarked ? t('changed') : undefined}>
        <span style={isMarked ? { fontWeight: 700, textDecoration: 'underline' } : undefined}>{hex2(byte)}</span>
        {text && <small>{printable([byte])}</small>}
      </span>
    })}</div>
  </div>
}

function ModesView({ result, step }) {
  const { t } = useI18n()
  const visual = result.visual
  if (!visual) return null
  if (visual.demo === 'ecb-image') {
    const names = { plaintext: 'Plaintext image', ecb: 'ECB ciphertext', cbc: 'CBC ciphertext', ctr: 'CTR ciphertext' }
    return <div className="cl-visual">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 120px), 1fr))', gap: 12 }}>
        {Object.entries(names).map(([key, name]) => <PixelImage key={key} title={t(name)} pixels={visual.images[key].pixels} distinct={visual.images[key].distinct} />)}
      </div>
      <p className="cl-hint">{t('Each ciphertext byte is drawn as a gray level at the position of its plaintext pixel; each 4×4 tile is one AES block.')}</p>
    </div>
  }
  if (visual.demo === 'cbc-flip') {
    const blocks = visual.padded.length / BLOCK
    const changed = new Set(visual.changed)
    return <div className="cl-visual" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {Array.from({ length: blocks }, (_, b) => {
        const range = [b * BLOCK, (b + 1) * BLOCK]
        const local = set => new Set([...set].filter(i => i >= range[0] && i < range[1]).map(i => i - range[0]))
        return <div key={b} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <ByteRow label={t('Ciphertext block {n} as received', { n: b + 1 })} bytes={visual.tampered.subarray(...range)} marked={local(new Set([visual.flipByte]))} />
          <ByteRow label={t('Decrypted block {n} ({count} bytes changed, bold)', { n: b + 1, count: local(changed).size })} bytes={visual.decrypted.subarray(...range)} marked={local(changed)} text />
        </div>
      })}
    </div>
  }
  if (visual.demo === 'ctr-reuse') {
    const offset = step !== null && visual.rows[step] ? visual.rows[step].offset : visual.best
    const row = visual.rows.find(item => item.offset === offset)
    const marked = new Set(Array.from({ length: visual.crib.length }, (_, i) => offset + i))
    return <div className="cl-visual" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <ByteRow label={t('c₁ ⊕ c₂ (crib window bold)')} bytes={visual.xor} marked={marked} />
      <p style={{ fontSize: 13 }}>{t('Crib "{crib}" at offset {offset} → "{candidate}" ({verdict})', { crib: visual.crib, offset, candidate: row?.candidate ?? '', verdict: t(row?.plausible ? 'readable' : 'not text') })}</p>
      <p className="cl-hint">{t('Press Step to drag the crib one offset at a time.')}</p>
    </div>
  }
  const verdict = visual.accepted ? t('accepted: plaintext released') : t('rejected: no plaintext released')
  const tamperName = TAMPERS.find(item => item.value === visual.tamper)?.name ?? ''
  return <div className="cl-visual cl-flow" aria-label={t('AES-GCM message flow')}>
    <div className="cl-flow-row"><strong>{t('Sender')}</strong><span className="cl-flow-msg">{t('nonce ‖ associated data ‖ ciphertext ‖ tag')} →</span><span /></div>
    <div className="cl-flow-row"><strong>{t('Attacker')}</strong><span className={`cl-flow-msg ${visual.tamper === 'none' ? '' : 'is-bad'}`}>{visual.tamper === 'none' ? t('forwards it unchanged') : t('changes the {part}', { part: t(tamperName) })} →</span><span /></div>
    <div className="cl-flow-row"><strong>{t('Receiver')}</strong><span className={`cl-flow-msg ${visual.accepted ? (visual.tamper === 'none' ? 'is-good' : 'is-bad') : 'is-good'}`}>{t('tag check')} {visual.accepted ? '✓' : '✗'} — {verdict}</span><span className="cl-hint">{visual.released ?? visual.failure}</span></div>
  </div>
}

// ---------------------------------------------------------------------------------------------------------
// mac-kdf — MACs and key derivation (course 13)

const RFC5869_TC1 = { ikm: '0b'.repeat(22), salt: '000102030405060708090a0b0c', info: 'f0f1f2f3f4f5f6f7f8f9', length: 42, prk: '077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5', okm: '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865' }

async function sha256Std(bytes, ctx) {
  return ctx.subtle ? new Uint8Array(await ctx.subtle.digest('SHA-256', bytes)) : sha256(bytes)
}
async function hmacStd(key, message, ctx) {
  if (!ctx.subtle) return hmacSha256(key, message)
  const handle = await ctx.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await ctx.subtle.sign('HMAC', handle, message))
}

async function macPanel(params, ctx) {
  const key = utf8(params.keyText), message = utf8(params.message), extension = utf8(params.extension)
  const naive = sha256(concatBytes(key, message))
  const hmac = hmacSha256(key, message)
  const standard = Boolean(ctx.subtle)
  const naiveStd = await sha256Std(concatBytes(key, message), ctx)
  const hmacCheck = await hmacStd(key, message, ctx)
  const agree = constantTimeEqual(naive, naiveStd) && constantTimeEqual(hmac, hmacCheck)
  const outputs = [
    { label: 'Naive tag SHA-256(key ‖ message)', value: bytesToHex(naive) },
    { label: 'HMAC-SHA256 tag', value: bytesToHex(hmac) },
    { label: 'Key', value: `${params.keyText} (${TEACHING_NOTE})`, mono: false },
  ]
  const metrics = [
    { label: 'Key length', value: key.length, unit: 'bytes' },
    { label: 'Message length', value: message.length, unit: 'bytes' },
    { label: standard ? 'Web Crypto agrees' : 'Teaching implementation only', value: standard ? (agree ? 'yes' : 'no') : '—', tone: standard ? (agree ? 'good' : 'bad') : undefined },
  ]
  if (ctx.action !== 'forge') {
    const steps = hmacTrace(key, message)
    return {
      summary: `Two tags for "${params.message}": the naive SHA-256(key ‖ message) ${short(bytesToHex(naive), 12)} and HMAC-SHA256 ${short(bytesToHex(hmac), 12)}. Press Forge with length extension to attack the naive one.`,
      labels: standard ? ['toy', 'standard'] : ['toy'],
      metrics,
      outputs,
      findings: [
        { tone: 'warn', title: 'SHA-256(key ‖ message) can be extended', detail: 'The tag is the hash\'s internal state after key ‖ message ‖ padding. Anyone who sees it can continue hashing from that state, so they can compute a valid tag for message ‖ padding ‖ anything without the key.' },
        { tone: 'info', title: 'HMAC wraps the hash twice', detail: 'HMAC = H((K ⊕ opad) ‖ H((K ⊕ ipad) ‖ m)) (RFC 2104, FIPS 198-1). The outer hash keyed with K hides the inner state, so length extension does not apply.' },
      ],
      trace: [
        { title: 'Naive tag', detail: `SHA-256(${params.keyText} ‖ ${params.message}) = ${bytesToHex(naive)}` },
        { title: 'HMAC: key block', detail: `The ${key.length}-byte key is zero-padded to 64 bytes${steps.hashedKey ? ' after hashing (longer than a block)' : ''}.` },
        { title: 'HMAC: inner hash', detail: `SHA-256((K ⊕ 0x36…) ‖ message) = ${bytesToHex(steps.inner)}` },
        { title: 'HMAC: outer hash', detail: `SHA-256((K ⊕ 0x5c…) ‖ inner) = ${bytesToHex(steps.tag)}` },
      ],
    }
  }
  // Length extension: the attacker knows the message, the naive tag and the key length, never the key.
  const { glue, digest: forgedTag } = lengthExtend(naive, key.length + message.length, extension)
  const forged = concatBytes(message, glue, extension)
  const naiveVerifier = await sha256Std(concatBytes(key, forged), ctx)
  const naiveAccepts = constantTimeEqual(naiveVerifier, forgedTag)
  const hmacVerifier = await hmacStd(key, forged, ctx)
  const hmacAttempt = lengthExtend(hmac, 64 + message.length, extension).digest
  const hmacRejects = !constantTimeEqual(hmacVerifier, hmacAttempt) && !constantTimeEqual(hmacVerifier, forgedTag)
  return {
    summary: `Length extension: from the naive tag alone the attacker built a ${forged.length}-byte message (${message.length} + ${glue.length} bytes of padding + ${extension.length}) with tag ${short(bytesToHex(forgedTag), 12)}. The naive check ${naiveAccepts ? 'accepts' : 'rejects'} it; HMAC-SHA256 ${hmacRejects ? 'rejects' : 'accepts'} it.`,
    labels: standard ? ['toy', 'standard'] : ['toy'],
    metrics: [
      ...metrics,
      { label: 'Forged message length', value: forged.length, unit: `bytes (${message.length} + ${glue.length} + ${extension.length})` },
      { label: 'Naive check', value: naiveAccepts ? 'accepts the forgery' : 'rejects', tone: naiveAccepts ? 'bad' : 'good' },
      { label: 'HMAC check', value: hmacRejects ? 'rejects the forgery' : 'accepts', tone: hmacRejects ? 'good' : 'bad' },
    ],
    outputs: [
      ...outputs,
      { label: 'Glue: SHA-256 padding of key ‖ message (hex)', value: bytesToHex(glue) },
      { label: 'Forged message (text, %XX = raw byte)', value: escapeBytes(forged) },
      { label: 'Forged message (hex)', value: bytesToHex(forged) },
      { label: 'Forged tag (computed without the key)', value: bytesToHex(forgedTag), tone: 'bad' },
      { label: 'Naive verifier: SHA-256(key ‖ forged message)', value: bytesToHex(naiveVerifier), tone: naiveAccepts ? 'bad' : 'good' },
      { label: 'HMAC verifier: HMAC-SHA256(key, forged message)', value: bytesToHex(hmacVerifier), tone: 'good' },
      { label: 'Attacker\'s best HMAC guess (length extension of the HMAC tag)', value: bytesToHex(hmacAttempt) },
    ],
    findings: [
      naiveAccepts
        ? { tone: 'bad', title: 'The naive MAC accepts the forgery', detail: `The attacker never saw the key, only its length (${key.length} bytes; real attackers try every plausible length). Many parsers keep the last value of a repeated field, so "${params.message}${params.extension}" plus the padding bytes may be read with the extension's values.` }
        : { tone: 'warn', title: 'The forgery failed', detail: 'Unexpected: the verifier did not accept the extended tag.' },
      hmacRejects
        ? { tone: 'good', title: 'HMAC-SHA256 rejects it', detail: 'The HMAC of the forged message differs from both the forged tag and the attacker\'s extension of the HMAC tag: extending the outer hash does not give the HMAC of a longer message.' }
        : { tone: 'bad', title: 'HMAC accepted a forgery', detail: 'Unexpected.' },
      { tone: 'info', title: 'Other fixes', detail: 'SHA-3 and truncated SHA-512/256 are not extendable, but use a standard MAC (HMAC or KMAC) and compare tags in constant time.' },
    ],
    trace: [
      { title: 'Observe a message and its naive tag', detail: `message = "${params.message}", tag = ${bytesToHex(naive)}` },
      { title: 'Rebuild the padding', detail: `key ‖ message is ${key.length + message.length} bytes = ${8 * (key.length + message.length)} bits, so SHA-256 padded it with 0x80, zeros and the 64-bit length: ${bytesToHex(glue)}` },
      { title: 'Resume SHA-256 from the tag', detail: `Load the tag as the eight state words, set the length to ${key.length + message.length + glue.length} bytes and hash "${params.extension}": ${bytesToHex(forgedTag)}` },
      { title: 'Naive verifier recomputes', detail: `SHA-256(key ‖ forged message) = ${bytesToHex(naiveVerifier)} → ${naiveAccepts ? 'equal: accepted' : 'different: rejected'}` },
      { title: 'HMAC verifier recomputes', detail: `HMAC-SHA256(key, forged message) = ${bytesToHex(hmacVerifier)} → ${hmacRejects ? 'different from every tag the attacker can make: rejected' : 'accepted'}` },
    ],
    visual: { panel: 'mac', forged: true, parts: [message.length, glue.length, extension.length], keyLength: key.length, naiveAccepts, hmacRejects },
  }
}

async function hkdfPanel(params, ctx) {
  const ikm = hexToBytes(cleanHex(params.ikmHex)), salt = hexToBytes(cleanHex(params.saltHex)), info = hexToBytes(cleanHex(params.infoHex))
  const { prk, okm, blocks } = hkdf(ikm, salt, info, params.length)
  let webCrypto = null
  if (ctx.subtle) {
    const base = await ctx.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
    webCrypto = new Uint8Array(await ctx.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, base, params.length * 8))
  }
  const agree = webCrypto ? constantTimeEqual(webCrypto, okm) : null
  const isTc1 = cleanHex(params.ikmHex) === RFC5869_TC1.ikm && cleanHex(params.saltHex) === RFC5869_TC1.salt && cleanHex(params.infoHex) === RFC5869_TC1.info && params.length === RFC5869_TC1.length
  const findings = []
  if (isTc1) findings.push(bytesToHex(okm) === RFC5869_TC1.okm && bytesToHex(prk) === RFC5869_TC1.prk
    ? { tone: 'good', title: 'Matches RFC 5869 test case 1', detail: `PRK ${RFC5869_TC1.prk} and the 42-byte OKM are the published values.` }
    : { tone: 'bad', title: 'Does not match RFC 5869 test case 1', detail: `Expected OKM ${RFC5869_TC1.okm}.` })
  findings.push(
    { tone: 'info', title: 'Extract, then expand', detail: 'Extract concentrates the input keying material into a uniform pseudorandom key (PRK) using the salt; Expand stretches the PRK into as many bytes as needed, bound to the info string. Changing info changes the whole OKM but not the PRK.' },
    { tone: 'warn', title: 'HKDF is not for passwords', detail: 'HKDF is fast by design and assumes high-entropy input such as a Diffie–Hellman shared secret. Passwords need a slow, salted function: see Password hashing.' },
  )
  return {
    summary: `HKDF-SHA256 derived ${params.length} bytes in ${blocks.length} block${blocks.length === 1 ? '' : 's'}: PRK ${short(bytesToHex(prk), 16)}, OKM ${short(bytesToHex(okm), 16)}${agree === null ? '' : agree ? ' (Web Crypto agrees)' : ' (Web Crypto disagrees)'}.`,
    labels: webCrypto ? ['toy', 'standard'] : ['toy'],
    metrics: [
      { label: 'IKM', value: ikm.length, unit: 'bytes' },
      { label: 'Salt', value: salt.length || 'empty (32 zero bytes)', unit: salt.length ? 'bytes' : undefined },
      { label: 'Blocks T(i)', value: blocks.length },
      { label: 'Web Crypto HKDF agrees', value: agree === null ? 'not available' : agree ? 'yes' : 'no', tone: agree === null ? undefined : agree ? 'good' : 'bad' },
    ],
    outputs: [
      { label: 'PRK = HMAC(salt, IKM)', value: bytesToHex(prk) },
      ...blocks.slice(0, 4).map((block, i) => ({ label: `T(${i + 1})`, value: bytesToHex(block) })),
      { label: 'OKM', value: bytesToHex(okm) },
    ],
    tables: [{ title: 'Expand blocks', columns: ['i', 'HMAC input', 'T(i)'], rows: blocks.map((block, i) => [i + 1, `${i ? `T(${i}) ‖ ` : ''}info ‖ ${hex2(i + 1)}`, bytesToHex(block)]) }],
    findings,
    trace: [
      { title: 'Extract: PRK = HMAC-SHA256(salt, IKM)', detail: `${salt.length ? `salt = ${bytesToHex(salt)}` : 'empty salt → 32 zero bytes'}; PRK = ${bytesToHex(prk)}` },
      ...blocks.map((block, i) => ({ title: `Expand: T(${i + 1}) = HMAC(PRK, ${i ? `T(${i}) ‖ ` : ''}info ‖ ${hex2(i + 1)})`, detail: bytesToHex(block) })),
      { title: `OKM = first ${params.length} bytes of T(1) ‖ T(2) ‖ …`, detail: bytesToHex(okm) },
    ],
  }
}

/** Times a SHA-256 batch with the teaching implementation: about 20 ms of work, bounded. */
function timePlainSha256(bytes) {
  let count = 0, elapsed = 0
  const start = now()
  while (count < 200_000 && elapsed < 20) {
    for (let i = 0; i < 200; i++) sha256(bytes)
    count += 200
    elapsed = now() - start
  }
  return Math.max(elapsed, 0.001) / count
}

async function passwordPanel(params, ctx) {
  const password = utf8(params.password)
  const salt = ctx.randomBytes(16)
  await ctx.pause()
  const plain = await sha256Std(password, ctx)
  const plainMs = timePlainSha256(password)

  await ctx.pause()
  let pbkdf2, pbkdf2Ms, pbkdf2Engine
  const start = now()
  if (ctx.subtle) {
    const base = await ctx.subtle.importKey('raw', password, 'PBKDF2', false, ['deriveBits'])
    pbkdf2 = new Uint8Array(await ctx.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: params.iterations }, base, 256))
    pbkdf2Engine = 'Web Crypto'
  } else {
    if (params.iterations > MAX_PBKDF2_ITERATIONS) throw new Error(`Without Web Crypto this page computes at most ${MAX_PBKDF2_ITERATIONS} PBKDF2 iterations.`)
    pbkdf2 = pbkdf2Sha256(password, salt, params.iterations, 32)
    pbkdf2Engine = 'teaching code'
  }
  pbkdf2Ms = Math.max(now() - start, 0.001)

  await ctx.pause()
  const { argon2id } = await import('@noble/hashes/argon2.js')
  const argonStart = now()
  const argon = argon2id(password, salt, { t: params.argonTime, m: params.argonMemoryKiB, p: params.argonParallelism, dkLen: 32 })
  const argonMs = Math.max(now() - argonStart, 0.001)

  const rows = [
    { method: 'SHA-256 (no salt)', settings: 'one hash', ms: plainMs, memory: 'none', engine: 'teaching SHA-256 in a JavaScript loop (one core)' },
    { method: 'PBKDF2-HMAC-SHA256', settings: `${fmt(params.iterations)} iterations, 16-byte salt`, ms: pbkdf2Ms, memory: 'none', engine: pbkdf2Engine },
    { method: 'Argon2id', settings: `m = ${fmt(params.argonMemoryKiB)} KiB, t = ${params.argonTime}, p = ${params.argonParallelism}, 16-byte salt`, ms: argonMs, memory: `${fmt(params.argonMemoryKiB)} KiB`, engine: '@noble/hashes (JavaScript, one core)' },
  ]
  const perSecond = ms => 1000 / ms
  const findings = [
    { tone: 'bad', title: 'Plain SHA-256 is far too fast for passwords', detail: `About ${fmt(Math.round(perSecond(plainMs)))} guesses per second on one core of this device in JavaScript; GPUs do billions. With no salt, equal passwords have equal hashes and one precomputed table serves every account.` },
    { tone: 'info', title: 'Salts', detail: `This run's salt ${bytesToHex(salt)} is random and public: it makes each hash unique, so attackers must attack each account separately. It is shown and stored next to the hash; it is not a secret.` },
    { tone: 'good', title: 'Argon2id is memory-hard', detail: `Each guess needs ${fmt(params.argonMemoryKiB)} KiB of memory, which limits how many guesses a GPU or ASIC can run in parallel. PBKDF2 needs almost no memory, so specialised hardware speeds it up far more than Argon2id.` },
    { tone: 'warn', title: 'Estimates are local and single-core', detail: 'Guesses per second here are 1 ÷ (time for one hash on one core of this device). Real attackers use many cores, GPUs or ASICs and optimised native code, so their rates are higher, by orders of magnitude for SHA-256 and PBKDF2.' },
  ]
  if (params.iterations < 600_000) findings.push({ tone: 'warn', title: 'PBKDF2 below the OWASP setting', detail: `${fmt(params.iterations)} iterations is ${fmt(600_000 / params.iterations)}× cheaper for an attacker than the OWASP Password Storage Cheat Sheet's 600,000 for PBKDF2-HMAC-SHA256.` })
  if (params.argonMemoryKiB < 19_456 || params.argonTime < 2) findings.push({ tone: 'warn', title: 'Argon2id below the OWASP minimum', detail: 'OWASP recommends at least m = 19 MiB (19,456 KiB), t = 2, p = 1 (RFC 9106 lists stronger settings).' })
  const secrets = [bytesToHex(plain), bytesToHex(pbkdf2), bytesToHex(argon)]
  return {
    summary: `One guess costs ${fmt(plainMs * 1000)} µs with SHA-256, ${fmt(pbkdf2Ms)} ms with PBKDF2 (${fmt(params.iterations)} iterations) and ${fmt(argonMs)} ms with Argon2id (${fmt(params.argonMemoryKiB)} KiB) on one core of this device.`,
    labels: ['standard', 'toy'],
    metrics: [
      { label: 'SHA-256: guesses per second (this device, one core)', value: Math.round(perSecond(plainMs)), tone: 'bad' },
      { label: 'PBKDF2: guesses per second (this device, one core)', value: Number(perSecond(pbkdf2Ms).toPrecision(3)), tone: params.iterations >= 600_000 ? 'good' : 'warn' },
      { label: 'Argon2id: guesses per second (this device, one core)', value: Number(perSecond(argonMs).toPrecision(3)), tone: 'good' },
      { label: 'PBKDF2 time per guess', value: Number(pbkdf2Ms.toPrecision(4)), unit: 'ms' },
      { label: 'Argon2id time per guess', value: Number(argonMs.toPrecision(4)), unit: 'ms' },
    ],
    outputs: [
      { label: 'Salt (random this run; public, not secret)', value: bytesToHex(salt) },
      { label: 'SHA-256(password), no salt', value: secrets[0], secret: true },
      { label: 'PBKDF2-HMAC-SHA256 (32 bytes)', value: secrets[1], secret: true },
      { label: 'Argon2id (32 bytes)', value: secrets[2], secret: true },
    ],
    bars: { title: 'Milliseconds per guess on one core of this device', items: rows.map(row => ({ label: row.method, value: Number(row.ms.toPrecision(4)), tone: row.method.startsWith('SHA') ? 'bad' : 'good' })), unit: 'ms' },
    tables: [{ title: 'Cost of one password guess (this device, one core, local estimate)', columns: ['Method', 'Settings', 'Time per guess (ms)', 'Guesses per second', 'Memory per guess', 'Computed by'], rows: rows.map(row => [row.method, row.settings, Number(row.ms.toPrecision(4)), Number(perSecond(row.ms).toPrecision(3)), row.memory, row.engine]) }],
    findings,
    trace: [
      { title: 'Draw a salt', detail: `16 random bytes from crypto.getRandomValues: ${bytesToHex(salt)}` },
      { title: 'Plain SHA-256', detail: `One hash, no salt, no work factor; timed over a batch: ${fmt(plainMs * 1000)} µs per hash.` },
      { title: 'PBKDF2-HMAC-SHA256', detail: `${fmt(params.iterations)} chained HMAC computations (${pbkdf2Engine}): ${fmt(pbkdf2Ms)} ms.` },
      { title: 'Argon2id', detail: `${params.argonTime} passes over ${fmt(params.argonMemoryKiB)} KiB with ${params.argonParallelism} lane: ${fmt(argonMs)} ms.` },
    ],
    secrets,
  }
}

const HKDF = p => p.panel === 'hkdf'
const PASSWORD = p => p.panel === 'password'
const MAC = p => p.panel === 'mac'

const macKdf = {
  params: {
    panel: { type: 'tabs', label: 'Panel', default: 'mac', options: [{ value: 'mac', label: 'MAC' }, { value: 'hkdf', label: 'HKDF' }, { value: 'password', label: 'Password hashing' }] },
    message: { type: 'text', label: 'Message', default: 'amount=100&to=alice', maxLength: 200, required: true, wide: true, when: MAC },
    keyText: { type: 'text', label: 'Key', default: 'teaching-key', maxLength: 64, required: true, hint: 'Teaching value — never a real key', when: MAC },
    extension: { type: 'text', label: 'Extension', default: '&to=mallory', maxLength: 100, required: true, when: MAC },
    ikmHex: { type: 'text', label: 'Input keying material (hex)', default: RFC5869_TC1.ikm, maxLength: 512, pattern: HEX_CHARS, required: true, mono: true, wide: true, hint: 'Hex bytes; the default is RFC 5869 test case 1', when: HKDF },
    saltHex: { type: 'text', label: 'Salt (hex)', default: RFC5869_TC1.salt, maxLength: 512, pattern: HEX_CHARS, mono: true, wide: true, hint: 'Hex bytes; empty means 32 zero bytes', when: HKDF },
    infoHex: { type: 'text', label: 'Info (hex)', default: RFC5869_TC1.info, maxLength: 512, pattern: HEX_CHARS, mono: true, wide: true, hint: 'Hex bytes; binds the output to its purpose', when: HKDF },
    length: { type: 'number', label: 'Output length', default: 42, min: 1, max: 8160, hint: 'Bytes, at most 255 × 32 = 8160', when: HKDF },
    password: { type: 'text', label: 'Password', default: 'correct horse battery staple', maxLength: 128, required: true, wide: true, hint: 'Teaching value: do not type a real password (settings are saved with experiments)', when: PASSWORD },
    iterations: { type: 'number', label: 'PBKDF2 iterations', default: 600000, min: 1, max: 2000000, when: PASSWORD },
    argonMemoryKiB: { type: 'number', label: 'Argon2id memory (KiB)', default: 19456, min: 8, max: 65536, when: PASSWORD },
    argonTime: { type: 'number', label: 'Argon2id passes', default: 2, min: 1, max: 4, when: PASSWORD },
    argonParallelism: { type: 'number', label: 'Argon2id parallelism', default: 1, min: 1, max: 1, hint: 'Fixed at one lane (the OWASP setting); this page computes on one core', when: PASSWORD },
  },
  actions: [{ id: 'forge', label: 'Forge with length extension', when: MAC }],
  // Password hashing is slow by design and autoRun is per tool, so every panel runs on Run.
  autoRun: false,
  validate(params) {
    if (params.panel !== 'hkdf') return null
    for (const [name, label] of [['ikmHex', 'Input keying material'], ['saltHex', 'Salt'], ['infoHex', 'Info']]) {
      if (cleanHex(params[name]).length % 2) return `${label} needs whole bytes: an even number of hex digits.`
    }
    if (!cleanHex(params.ikmHex)) return 'Input keying material needs at least one byte.'
    return null
  },
  explain: [
    'A MAC proves that a message comes from someone holding the key and was not changed. The tempting construction SHA-256(key ‖ message) is broken: SHA-256\'s output is its full internal state, so anyone can continue hashing and compute a valid tag for message ‖ padding ‖ extension without the key (length extension). HMAC (RFC 2104, FIPS 198-1) nests two keyed hashes and is not extendable.',
    'HKDF (RFC 5869) turns input keying material such as a Diffie–Hellman secret into keys: Extract computes PRK = HMAC(salt, IKM); Expand computes T(i) = HMAC(PRK, T(i−1) ‖ info ‖ i) and outputs the first L bytes. Different info strings give independent keys from the same PRK.',
    'Passwords have little entropy, so password hashing must be slow and salted: PBKDF2 (RFC 8018, SP 800-132) repeats HMAC many times; Argon2id (RFC 9106) also fills memory, which makes GPU and ASIC attacks expensive. The OWASP Password Storage Cheat Sheet suggests Argon2id with m = 19 MiB, t = 2, p = 1, or PBKDF2-HMAC-SHA256 with 600,000 iterations; SP 800-63B-4 sets the rules for verifiers.',
    'The MAC and HKDF panels run the teaching SHA-256 and HMAC (verified against FIPS 180-4, RFC 4231 and RFC 5869) and check them against Web Crypto. Password hashing uses Web Crypto PBKDF2 and Argon2id from @noble/hashes with a random salt per run; the derived hashes are treated as secrets and never exported. Every panel runs when you press Run.',
  ],
  formulas: [
    { title: 'HMAC', equation: 'HMAC(K, m) = H((K′ ⊕ opad) ‖ H((K′ ⊕ ipad) ‖ m)),  ipad = 0x36…, opad = 0x5c…' },
    { title: 'Length extension', equation: 'H(K ‖ m) → H(K ‖ m ‖ pad(|K| + |m|) ‖ x)  without K' },
    { title: 'HKDF', equation: 'PRK = HMAC(salt, IKM);  T(i) = HMAC(PRK, T(i−1) ‖ info ‖ i);  OKM = first L bytes of T(1) ‖ T(2) ‖ …' },
    { title: 'PBKDF2 (one block)', equation: 'U₁ = HMAC(P, S ‖ INT(1)),  Uⱼ = HMAC(P, Uⱼ₋₁),  T = U₁ ⊕ U₂ ⊕ … ⊕ U_c' },
  ],
  run(params, ctx) {
    if (params.panel === 'hkdf') return hkdfPanel(params, ctx)
    if (params.panel === 'password') return passwordPanel(params, ctx)
    return macPanel(params, ctx)
  },
  View: MacKdfView,
}

function MacKdfView({ result }) {
  const { t } = useI18n()
  const visual = result.visual
  if (visual?.panel !== 'mac' || !visual.forged) return null
  const [message, glue, extension] = visual.parts
  const total = visual.keyLength + message + glue + extension
  const segments = [
    { label: t('key ({n} B, unknown)', { n: visual.keyLength }), size: visual.keyLength, style: { background: 'var(--wb-surface)', borderStyle: 'dashed' } },
    { label: t('message ({n} B)', { n: message }), size: message, style: { background: 'var(--wb-accent-soft)' } },
    { label: t('padding glue ({n} B)', { n: glue }), size: glue, style: { background: 'var(--wb-warning-soft)' } },
    { label: t('extension ({n} B)', { n: extension }), size: extension, style: { background: 'var(--wb-danger-soft)' } },
  ]
  return <div className="cl-visual" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
    <div style={{ display: 'flex', width: '100%', fontSize: 11 }} role="img" aria-label={t('What the verifier hashes: {parts}', { parts: segments.map(item => item.label).join(' ‖ ') })}>
      {segments.map(item => <span key={item.label} style={{ ...item.style, flex: `${item.size} 1 0`, minWidth: 0, border: '1px solid var(--wb-border-strong)', padding: '4px 6px', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }} title={item.label}>{item.label}</span>)}
    </div>
    <p className="cl-hint">{t('The verifier hashes {total} bytes; the attacker controls everything after the key.', { total })}</p>
    <div className="cl-flow">
      <div className="cl-flow-row"><strong>{t('Naive check')}</strong><span className={`cl-flow-msg ${visual.naiveAccepts ? 'is-bad' : 'is-good'}`}>{t(visual.naiveAccepts ? 'SHA-256(key ‖ forged message) equals the forged tag' : 'SHA-256(key ‖ forged message) differs from the forged tag')}</span><span>{t(visual.naiveAccepts ? 'accepted' : 'rejected')}</span></div>
      <div className="cl-flow-row"><strong>{t('HMAC check')}</strong><span className={`cl-flow-msg ${visual.hmacRejects ? 'is-good' : 'is-bad'}`}>{t(visual.hmacRejects ? 'HMAC(key, forged message) differs from every tag the attacker can compute' : 'HMAC(key, forged message) equals an attacker tag')}</span><span>{t(visual.hmacRejects ? 'rejected' : 'accepted')}</span></div>
    </div>
  </div>
}

// ---------------------------------------------------------------------------------------------------------
// key-lifecycle — key lifecycle simulator (course 14)

const STATE_STYLE = {
  'pre-activation': { fill: 'var(--wb-warning-soft)', stroke: 'var(--wb-warning)', dash: '3 2', text: 'pre-activation' },
  active: { fill: 'var(--wb-success-soft)', stroke: 'var(--wb-success)', text: 'active' },
  deactivated: { fill: 'var(--wb-accent-soft)', stroke: 'var(--wb-accent)', text: 'deactivated' },
  compromised: { fill: 'var(--wb-danger-soft)', stroke: 'var(--wb-danger)', text: 'compromised' },
  destroyed: { fill: 'none', stroke: 'var(--wb-faint)', dash: '1 3', text: 'destroyed' },
}
const MAX_TIMELINE_KEYS = 30
const MAX_ROWS = 200

function activeRange(key) {
  if (key.activated === null) return 'never active'
  const end = key.deactivated ?? key.compromised
  return `active days ${key.activated}–${end === null ? 'end' : end - 1}`
}

const keyLifecycle = {
  params: {
    scenario: { type: 'select', label: 'Scenario', default: 'routine', options: [{ value: 'routine', label: 'routine — scheduled rotation' }, { value: 'compromise', label: 'compromise — the active key leaks' }, { value: 'nonce-budget', label: 'nonce-budget — GCM nonce budget' }] },
    days: { type: 'number', label: 'Simulated days', default: 365, min: 1, max: 1095 },
    cryptoperiodDays: { type: 'number', label: 'Cryptoperiod (days)', default: 90, min: 1, max: 730, hint: 'How long one key version may encrypt (originator-usage period)' },
    messagesPerDay: { type: 'number', label: 'Messages per day', default: 1000000, min: 0, max: 1e12 },
    nonceLimitExponent: { type: 'number', label: 'Random-nonce limit (2^n)', default: 32, min: 8, max: 64, hint: 'SP 800-38D §8.3: at most 2^32 messages per key with random 96-bit nonces' },
    compromiseDay: { type: 'number', label: 'Compromise on day', default: 200, min: 0, max: 1094, when: p => p.scenario === 'compromise' },
    rotate: { type: 'select', label: 'Rotation', default: 'schedule', options: [{ value: 'schedule', label: 'schedule — every cryptoperiod' }, { value: 'never', label: 'never' }] },
    rewrap: { type: 'checkbox', label: 'Re-wrap old data on rotation', default: false },
  },
  validate(params) {
    if (params.scenario === 'compromise' && params.compromiseDay >= params.days) return `Compromise on day must be a simulated day: 0 to ${params.days - 1}.`
    return null
  },
  explain: [
    'SP 800-57 Part 1 Rev. 5 describes the states of a key: pre-activation (generated and distributed, not yet used), active (may protect new data), deactivated (no longer protects new data but still processes what it protected), compromised (known or suspected to be exposed) and destroyed. A cryptoperiod limits how long a key is used, which bounds the data at risk if it leaks and the amount of ciphertext an attacker can collect.',
    'Usage limits matter as much as time limits. With random 96-bit nonces, SP 800-38D §8.3 allows at most 2³² AES-GCM encryptions per key, keeping the chance of a repeated nonce below about 2⁻³²; a repeated nonce reveals plaintext XORs and lets attackers forge tags. A high message rate can exhaust that budget well before the cryptoperiod ends.',
    'After a compromise the key is replaced at once (emergency rotation) and the data it protects should be re-encrypted. Re-wrapping old data on every rotation means retired keys protect nothing and can be destroyed, but it also means the current key protects all stored data; copies of ciphertext taken before a re-wrap remain readable with the old key.',
    'This is a deterministic model, not a key manager. It leaves out the suspended state, the delay between a compromise and its discovery, distribution failures, varying traffic, backups and escrow, and a separate recipient-usage period. Every new version is generated 7 days before it becomes active (less for short cryptoperiods); emergency keys start at once.',
  ],
  formulas: [
    { title: 'Nonce budget', equation: 'messages per key = messages per day × days active ≤ 2ⁿ' },
    { title: 'Random-nonce collision (birthday bound)', equation: 'P(repeat) ≈ q(q − 1) / 2⁹⁷ for q messages with 96-bit nonces' },
  ],
  run(params) {
    const sim = simulateLifecycle(params)
    const { keys, checks, budget } = sim
    const days = params.days
    const findings = []
    for (const item of checks.cryptoperiod.slice(0, 3)) {
      findings.push({ tone: 'bad', title: `${item.kid} used past its cryptoperiod`, detail: `${item.kid} encrypted for ${item.activeDays} days, ${item.overBy} days longer than the ${params.cryptoperiodDays}-day cryptoperiod (from day ${item.day} on), performing ${fmt(keys.find(key => key.kid === item.kid).encryptions)} encryptions.` })
    }
    if (checks.cryptoperiod.length > 3) findings.push({ tone: 'bad', title: `${checks.cryptoperiod.length - 3} more keys used past their cryptoperiod` })
    const perPeriod = checks.perPeriodMessages
    if (checks.budget.length || checks.policyExceedsBudget) {
      const first = checks.budget[0]
      findings.push({ tone: 'bad', title: 'Nonce budget exceeded', detail: `${perPeriod !== null ? `The policy lets one key encrypt ${fmt(params.cryptoperiodDays)} days × ${fmt(params.messagesPerDay)} messages = ${fmt(perPeriod)} messages, more than 2^${params.nonceLimitExponent} = ${fmt(budget)}.` : `Without rotation one key encrypts ${fmt(params.messagesPerDay)} messages per day × ${fmt(params.days)} days = ${fmt(params.messagesPerDay * params.days)} messages against 2^${params.nonceLimitExponent} = ${fmt(budget)}.`}${first ? ` ${first.kid} passed the budget on day ${first.day}${checks.budget.length > 1 ? `, and ${checks.budget.length - 1} more version(s) did too` : ''}.` : ' The simulated days end before any key reaches it.'} At ${fmt(params.messagesPerDay)} messages per day the budget lasts ${fmt(checks.daysPerBudget)} days: shorten the cryptoperiod below that, rotate by usage, or use a construction with longer nonces (SP 800-38D §8.3).` })
    }
    const exposure = checks.exposure
    if (exposure) {
      if (exposure.stillProtected > 0) {
        findings.push({ tone: 'bad', title: `Data still protected only by compromised ${exposure.kid}`, detail: `${fmt(exposure.stillProtected)} messages (everything ${exposure.kid} encrypted before day ${exposure.day}) remain under the compromised key. Anyone with a copy of that stored ciphertext and ${exposure.kid} can read it; re-encrypt it under an uncompromised key.` })
      } else {
        findings.push({ tone: 'warn', title: `Stored data re-wrapped off compromised ${exposure.kid}`, detail: `No stored message depends on ${exposure.kid} any more: on day ${exposure.day} its data was re-encrypted under the new key and ${exposure.kid} was destroyed. But ${exposure.kid} protected ${fmt(exposure.exposedAtCompromise)} messages when it leaked (re-wrapping on earlier rotations had moved older data under it), and ciphertext an attacker copied before day ${exposure.day} stays readable with ${exposure.kid}.` })
      }
    }
    const maxKey = keys.reduce((best, key) => (key.encryptions > best.encryptions ? key : best), keys[0])
    const retained = checks.retainedKeys
    const policyRows = [
      ['Cryptoperiod', checks.cryptoperiod.length ? 'violated' : 'ok', checks.cryptoperiod.length ? `${checks.cryptoperiod.map(item => item.kid).join(', ')} encrypted longer than ${params.cryptoperiodDays} days` : `every version stopped encrypting within ${params.cryptoperiodDays} days`],
      ['Nonce budget (SP 800-38D §8.3)', checks.budget.length || checks.policyExceedsBudget ? 'violated' : 'ok', `busiest key ${maxKey.kid}: ${fmt(maxKey.encryptions)} of 2^${params.nonceLimitExponent} = ${fmt(budget)} (${fmt(100 * checks.maxBudgetUsage)}%); estimated nonce-repeat probability 2^${Number.isFinite(maxKey.collisionLog2) ? maxKey.collisionLog2.toFixed(1) : '−∞'}`],
      ['Compromise exposure', exposure ? (exposure.stillProtected ? 'violated' : 're-wrapped') : 'no compromise', exposure ? `${exposure.kid}: ${fmt(exposure.stillProtected)} messages still only under it; ${fmt(exposure.exposedAtCompromise)} under it when it leaked` : 'no key was compromised'],
      ['Old keys kept for decryption', retained.length ? `${retained.length}` : 'none', retained.length ? `${retained.join(', ')} still decrypt stored data: losing them loses data, leaking them exposes it` : 'retired keys protect no data'],
    ]
    const summary = `${keys.length} key version${keys.length === 1 ? '' : 's'} over ${days} days (${params.rotate === 'schedule' ? `rotating every ${params.cryptoperiodDays} days` : 'no scheduled rotation'}${params.rewrap ? ', re-wrapping old data' : ''}): ${fmt(sim.totalMessages)} messages, ${findings.length ? `${findings.length} policy finding${findings.length === 1 ? '' : 's'}` : 'no policy findings'}.`
    const timeline = keys.slice(0, 10).map(key => `${key.kid}: ${activeRange(key)}, ${key.state} at the end`).join('; ')
    return {
      summary,
      labels: ['model'],
      metrics: [
        { label: 'Key versions', value: keys.length },
        { label: 'Messages encrypted', value: sim.totalMessages },
        { label: 'Busiest key: share of the nonce budget', value: Number((100 * checks.maxBudgetUsage).toPrecision(3)), unit: '%', tone: checks.maxBudgetUsage > 1 ? 'bad' : undefined },
        { label: 'Days of traffic per nonce budget', value: Number.isFinite(checks.daysPerBudget) ? Number(checks.daysPerBudget.toPrecision(4)) : '∞' },
        { label: 'Keys kept for decryption', value: retained.length },
        ...(exposure ? [
          { label: 'Messages still only under the compromised key', value: exposure.stillProtected, tone: exposure.stillProtected ? 'bad' : 'good' },
          { label: 'Messages under the compromised key when it leaked', value: exposure.exposedAtCompromise, tone: 'warn' },
        ] : []),
      ],
      outputs: [{ label: 'Model', value: 'Deterministic SP 800-57 state model; leaves out the suspended state, detection delay, distribution failures, varying traffic, backups and a separate recipient-usage period.', mono: false }],
      findings,
      bars: {
        title: `Share of the 2^${params.nonceLimitExponent} nonce budget used by each key version`,
        items: keys.slice(0, 40).map(key => ({ label: key.kid, value: Number((100 * key.budgetUsage).toPrecision(4)), tone: key.budgetUsage > 1 ? 'bad' : undefined })),
        unit: '% of budget',
        reference: keys.slice(0, 40).map(() => ({ value: 100 })),
        referenceLabel: 'Budget (100%)',
      },
      tables: [
        { title: 'Policy checks', columns: ['Check', 'Result', 'Detail'], rows: policyRows },
        {
          title: keys.length > MAX_ROWS ? `Key metadata (first ${MAX_ROWS} of ${keys.length} versions)` : 'Key metadata',
          columns: ['kid', 'Algorithm', 'Generated', 'Activated', 'Deactivated', 'Compromised', 'Destroyed', `State on day ${days - 1}`, 'Encryptions', 'Messages it alone protects'],
          rows: keys.slice(0, MAX_ROWS).map(key => [key.kid, key.algorithm, key.generated, key.activated ?? '—', key.deactivated ?? '—', key.compromised ?? '—', key.destroyed ?? '—', key.state, key.encryptions, key.protectedMessages]),
          highlight: keys.slice(0, MAX_ROWS).map((key, i) => (key.state === 'compromised' || key.cryptoperiodExceededDay !== null || key.budgetExceededDay !== null ? i : -1)).filter(i => i >= 0),
        },
        {
          title: sim.events.length > MAX_ROWS ? `Event log (first ${MAX_ROWS} of ${sim.events.length} events)` : 'Event log',
          columns: ['Day', 'kid', 'Event', 'State change', 'Detail'],
          rows: sim.events.slice(0, MAX_ROWS).map(event => [event.day, event.kid ?? '', event.type, event.from || event.to ? `${event.from ?? '—'} → ${event.to ?? '—'}` : '', event.detail]),
        },
      ],
      trace: sim.events.slice(0, 150).map(event => ({ title: `Day ${event.day} · ${event.kid ?? ''} ${event.type}`.replace(/\s+/g, ' '), detail: event.detail })),
      visual: {
        days,
        compromiseDay: exposure ? exposure.day : null,
        keys: keys.slice(0, MAX_TIMELINE_KEYS).map(key => ({ kid: key.kid, segments: key.segments.filter(segment => segment.to > segment.from) })),
        total: keys.length,
        description: `Timeline of ${keys.length} key versions over ${days} days. ${timeline}${keys.length > 10 ? '; …' : ''}.`,
      },
    }
  },
  View: LifecycleView,
}

function LifecycleView({ result }) {
  const { t } = useI18n()
  const visual = result.visual
  if (!visual?.keys) return null
  const width = 640, left = 34, right = 8, top = 18, lane = 18
  const scale = (width - left - right) / visual.days
  const height = top + visual.keys.length * lane + 6
  const x = day => left + day * scale
  const step = [7, 30, 90, 180, 365].find(value => visual.days / value <= 8) ?? 365
  const ticks = Array.from({ length: Math.floor(visual.days / step) + 1 }, (_, i) => i * step)
  return <div className="cl-visual">
    <svg className="cl-svg" style={{ maxWidth: 'none' }} viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label={visual.description}>
      {ticks.map(day => <g key={day}>
        <line x1={x(day)} x2={x(day)} y1={top - 4} y2={height - 4} style={{ stroke: 'var(--wb-border)' }} />
        <text x={x(day)} y={top - 6} textAnchor="middle">{day}</text>
      </g>)}
      {visual.keys.map((key, row) => <g key={key.kid}>
        <text x={2} y={top + row * lane + 12}>{key.kid}</text>
        {key.segments.map(segment => {
          const style = STATE_STYLE[segment.state]
          const segmentWidth = (segment.to - segment.from) * scale
          const name = t(style.text)
          const label = segmentWidth >= name.length * 5 + 6 ? name : segmentWidth >= 10 ? name[0] : ''
          return <g key={`${segment.state}-${segment.from}`}>
            <rect x={x(segment.from)} y={top + row * lane + 2} width={Math.max(segmentWidth, 1)} height={lane - 5} rx={2} style={{ fill: style.fill, stroke: style.stroke, strokeDasharray: style.dash }}>
              <title>{t('{kid}: {state}, days {from}–{to}', { kid: key.kid, state: name, from: segment.from, to: segment.to - 1 })}</title>
            </rect>
            {label && <text x={x(segment.from) + 3} y={top + row * lane + 12} style={{ fontSize: 9, fill: 'var(--wb-text)' }}>{label}</text>}
          </g>
        })}
      </g>)}
      {visual.compromiseDay !== null && <line x1={x(visual.compromiseDay)} x2={x(visual.compromiseDay)} y1={top - 4} y2={height - 4} style={{ stroke: 'var(--wb-danger)', strokeWidth: 1.5, strokeDasharray: '4 2' }} />}
    </svg>
    <ul className="cl-hint" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', marginTop: 6 }}>
      {KEY_STATES.map(state => <li key={state} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <span aria-hidden="true" style={{ display: 'inline-block', width: 14, height: 10, borderRadius: 2, background: STATE_STYLE[state].fill === 'none' ? 'transparent' : STATE_STYLE[state].fill, border: `1px ${STATE_STYLE[state].dash ? 'dashed' : 'solid'} ${STATE_STYLE[state].stroke}` }} />{t(state)}
      </li>)}
      {visual.compromiseDay !== null && <li>{t('dashed red line: compromise on day {day}', { day: visual.compromiseDay })}</li>}
      <li>{t('x axis: day')}</li>
    </ul>
    {visual.total > visual.keys.length && <p className="cl-hint">{t('Showing the first {shown} of {total} key versions; the tables list them all.', { shown: visual.keys.length, total: visual.total })}</p>}
  </div>
}

export const TOOLS = { aes, modes, 'mac-kdf': macKdf, 'key-lifecycle': keyLifecycle }
