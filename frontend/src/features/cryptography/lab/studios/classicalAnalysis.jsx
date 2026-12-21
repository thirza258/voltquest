/**
 * Studio A tools frequency (course 4) and toolkit (course 8). Tool interface and result shape:
 * docs/CRYPTOGRAPHY.md §6.1. classical.jsx spreads FREQUENCY and TOOLKIT into its TOOLS, so nothing
 * here imports classical.jsx (that would be a circular import).
 */
import { useEffect, useState } from 'react'
import { useI18n } from '../../../../i18n/index.jsx'
import { Bars } from '../LabParts.jsx'
import { ALPHABET, lettersOnly } from '../../../../engine/cryptography/classical.js'
import { normalizeMapping } from '../../../../engine/cryptography/analysis.js'
import { ENGLISH, ENGLISH_IOC, ENGLISH_NGRAMS, MAX_CIPHERTEXT, SAMPLES, UNIFORM_IOC, analyseCiphertext } from '../../../../engine/cryptography/frequencyLab.js'
import { LETTER_REJECT_FROM, randomLetters, runPipeline, securityLimitations } from '../../../../engine/cryptography/toolkit.js'
import { bytesToHex, utf8 } from '../../../../engine/cryptography/bytes.js'
import { sha256 } from '../../../../engine/cryptography/sha256.js'

const preview = (text, length = 60) => (text.length > length ? `${text.slice(0, length)}…` : text)
const fixed = (value, digits) => Number(value.toFixed(digits))

/* ------------------------------------------------------------------ frequency (course 4) */

const SAMPLE_OPTIONS = [
  { value: 'caesar', label: 'Caesar sample' },
  { value: 'vigenere', label: 'Vigenère sample' },
  { value: 'substitution', label: 'Substitution sample' },
  { value: 'custom', label: 'Custom ciphertext' },
]
const CIPHER_TYPES = [
  { value: 'caesar', label: 'Caesar' },
  { value: 'vigenere', label: 'Vigenère' },
  { value: 'substitution', label: 'Substitution' },
]
const cipherName = value => CIPHER_TYPES.find(item => item.value === value)?.label ?? value
const NGRAM_NAMES = { 1: 'letters', 2: 'bigrams', 3: 'trigrams' }

function iocFinding(ioc) {
  if (ioc >= 0.058) return { tone: 'info', title: `IoC ${ioc.toFixed(4)}: close to English (≈ ${ENGLISH_IOC})`, detail: 'The letter statistics survived encryption, so one fixed alphabet was used: Caesar, affine, a general substitution, or a transposition that only moved letters.' }
  if (ioc <= 0.048) return { tone: 'info', title: `IoC ${ioc.toFixed(4)}: close to uniform (≈ ${UNIFORM_IOC.toFixed(3)})`, detail: 'The statistics are flattened: typical of a polyalphabetic cipher such as Vigenère (or of random letters). Split the text into columns by key length.' }
  return { tone: 'info', title: `IoC ${ioc.toFixed(4)}: between English and uniform`, detail: 'Short texts and polyalphabetic ciphers with short keys land here. Compare the key-length scores with Cipher type set to Vigenère.' }
}

function caesarSection(analysis) {
  const { ranked, best } = analysis.caesar
  const plausible = best.score < 150
  return {
    metrics: [{ label: 'Best shift', value: `${best.shift} (key ${ALPHABET[best.shift]})`, tone: plausible ? 'good' : 'warn' }, { label: 'χ² of the best shift', value: fixed(best.score, 1) }],
    outputs: [{ label: `Plaintext with shift ${best.shift}`, value: best.plaintext, tone: plausible ? 'good' : undefined }],
    tables: [{ title: 'All 26 shifts ranked by χ² against English (lower is more English-like)', columns: ['Rank', 'Shift', 'Key letter', 'χ²', 'Plaintext (start)'], rows: ranked.map((item, i) => [i + 1, item.shift, ALPHABET[item.shift], fixed(item.score, 1), preview(item.plaintext, 40)]), highlight: 0 }],
    findings: [plausible
      ? { tone: 'bad', title: `Shift ${best.shift} reads as English`, detail: `Its χ² of ${best.score.toFixed(1)} is far below the next candidate (${ranked[1].score.toFixed(1)}). A Caesar cipher has only 25 useful keys, and statistics pick the right one without trying them by eye.` }
      : { tone: 'warn', title: 'No shift looks like English', detail: `Even the best shift scores χ² = ${best.score.toFixed(1)}; English text of a few hundred letters usually scores below 100. This is probably not a Caesar cipher.` }],
    trace: ranked.map((item, i) => ({ title: `Rank ${i + 1}: shift ${item.shift} (${ALPHABET[item.shift]}), χ² = ${item.score.toFixed(1)}`, detail: `Decrypting with shift ${item.shift} gives: ${preview(item.plaintext, 160)}` })),
  }
}

function vigenereSection(analysis) {
  const { scores, length, automatic, key, plaintext, columns } = analysis.vigenere
  const english = scores[length - 1].ioc >= 0.055
  return {
    metrics: [{ label: 'Key length', value: `${length}${automatic ? ' (automatic)' : ''}` }, { label: 'Recovered key', value: key, tone: english ? 'good' : 'warn' }],
    outputs: [{ label: 'Recovered key', value: key }, { label: `Plaintext with key ${key}`, value: plaintext, tone: english ? 'good' : undefined }],
    tables: [
      { title: 'Average column IoC for key lengths 1–12 (English ≈ 0.066, uniform ≈ 0.038)', columns: ['Key length', 'Average column IoC', 'Reading', 'Used'], rows: scores.map(item => [item.length, fixed(item.ioc, 4), item.ioc >= 0.055 ? 'English-like columns' : 'flat', item.length === length ? 'yes' : '']), highlight: length - 1 },
      { title: `Key recovered column by column (each column is a Caesar cipher)`, columns: ['Column', 'Letters', 'Column IoC', 'Best shift', 'Key letter', 'χ²'], rows: columns.map(item => [item.column + 1, item.letters, fixed(item.ioc, 4), item.shift, item.letter, fixed(item.score, 1)]) },
    ],
    findings: [english
      ? { tone: 'bad', title: `Key length ${length}, key ${key}`, detail: `Every ${length}th letter shares one shift, so each column has English statistics (average IoC ${scores[length - 1].ioc.toFixed(4)} against ${scores[0].ioc.toFixed(4)} for the whole text) and falls to the Caesar χ² test.` }
      : { tone: 'warn', title: `Key length ${length} does not give English-like columns`, detail: 'Try other values of Key length, or the text may not be a Vigenère cipher (or is too short for statistics).' }],
    trace: [
      { title: `Key length ${length}${automatic ? ' (smallest length within 10% of the best IoC)' : ' (set by Key length)'}`, detail: scores.map(item => `${item.length}: ${item.ioc.toFixed(4)}`).join(' · ') },
      ...columns.map(item => ({ title: `Column ${item.column + 1}: shift ${item.shift} → key letter ${item.letter}`, detail: `${item.letters} letters, column IoC ${item.ioc.toFixed(4)}; the best Caesar shift scores χ² = ${item.score.toFixed(1)}.` })),
      { title: `Decrypt with key ${key}`, detail: preview(plaintext, 200) },
    ],
    visual: { scores, length },
  }
}

function substitutionSection(analysis) {
  const { order, suggestion, assumed, partial, suggested, decided, unknownLetters } = analysis.substitution
  const byLetter = Object.fromEntries(analysis.table.map(row => [row.letter, row]))
  const count = Object.keys(assumed).length
  return {
    metrics: [{ label: 'Assumptions', value: count }, { label: 'Letters decided', value: `${decided} of ${analysis.letters}`, tone: decided === analysis.letters ? 'good' : undefined }],
    outputs: [
      { label: 'Partial plaintext (your assumptions; unknown letters are ·)', value: partial, mono: true },
      { label: 'Frequency-rank guess (a starting point, not the answer)', value: suggested, mono: true },
    ],
    tables: [{ title: 'Ciphertext letters by frequency with the English letter of the same rank', columns: ['Rank', 'Cipher letter', 'Count', 'Share (%)', 'English letter of that rank', 'Your assumption'], rows: order.map((letter, i) => [i + 1, letter, byLetter[letter].count, fixed(byLetter[letter].percent, 2), suggestion[letter], assumed[letter] ?? '']) }],
    findings: [
      { tone: 'warn', title: '26! ≈ 4 × 10²⁶ keys, yet frequencies leak', detail: 'The key space is far too large to search, but every plaintext letter keeps its frequency and its word patterns. Start with the commonest letters, the commonest trigram (often THE) and one-letter words (A, I).' },
      count ? { tone: 'info', title: `${count} assumption${count === 1 ? '' : 's'}, ${unknownLetters.length} cipher letter${unknownLetters.length === 1 ? '' : 's'} still unknown`, detail: unknownLetters.length ? `Unknown: ${unknownLetters.join(' ')}. Check each new assumption against several words.` : 'Every cipher letter in the text is mapped. Read the partial plaintext.' } : { tone: 'info', title: 'No assumptions yet', detail: 'Use Assume to fix one cipher letter at a time; the partial plaintext fills in and unknown letters stay ·.' },
    ],
    trace: order.map((letter, i) => ({ title: `${letter}: ${byLetter[letter].count}× (${byLetter[letter].percent.toFixed(1)}%), rank ${i + 1} → ${suggestion[letter]} by English rank`, detail: assumed[letter] ? `Your assumption: ${letter} → ${assumed[letter]}.` : 'No assumption for this letter yet.' })),
    visual: { order, suggestion, assumed },
  }
}

function frequencyRun(params) {
  const sample = SAMPLES[params.sample]
  const text = sample ? sample.ciphertext : params.ciphertext
  const letters = lettersOnly(text)
  if (letters.length < 2) {
    return {
      summary: 'Paste or type a ciphertext into Ciphertext: the analysis needs at least 2 letters.',
      findings: [{ tone: 'info', title: 'No ciphertext yet', detail: `Choose a built-in Sample, or keep Sample on custom and paste up to ${MAX_CIPHERTEXT.toLocaleString('en-US')} characters.` }],
      visual: { empty: true },
    }
  }
  const analysis = analyseCiphertext(text, { cipher: params.cipher, ngram: params.ngram, keyLength: params.keyLength, mapping: params.mapping })
  const section = params.cipher === 'caesar' ? caesarSection(analysis) : params.cipher === 'vigenere' ? vigenereSection(analysis) : substitutionSection(analysis)
  const findings = [iocFinding(analysis.ioc), ...section.findings]
  if (sample && sample.cipher !== params.cipher) findings.unshift({ tone: 'info', title: `This sample was encrypted with ${cipherName(sample.cipher)}`, detail: `You are analysing it as ${cipherName(params.cipher)}: compare the results, then set Cipher type to ${cipherName(sample.cipher)} to break it.` })
  if (analysis.letters < 100) findings.push({ tone: 'warn', title: `Only ${analysis.letters} letters`, detail: 'Frequency statistics on fewer than about 100 letters are unreliable; expect wrong guesses.' })
  const english = ENGLISH_NGRAMS[params.ngram]
  return {
    summary: `${cipherName(params.cipher)} analysis of ${analysis.letters} letters${sample ? ` (${sample.title})` : ''}: IoC ${analysis.ioc.toFixed(4)}, χ² ${analysis.chiSquared.toFixed(1)} against English.`,
    metrics: [
      { label: 'Letters', value: analysis.letters },
      { label: 'Index of coincidence', value: fixed(analysis.ioc, 4) },
      { label: 'χ² against English', value: fixed(analysis.chiSquared, 1) },
      ...section.metrics,
    ],
    outputs: [...(sample ? [{ label: 'Ciphertext', value: text }] : []), ...section.outputs],
    bars: { title: 'Letter frequency of the ciphertext (%) with English as the reference line', items: analysis.table.map(row => ({ label: row.letter, value: fixed(row.percent, 2) })), unit: '%', reference: ENGLISH.map(value => ({ value })), referenceLabel: 'English %' },
    tables: [
      { title: `Top ${NGRAM_NAMES[params.ngram]} of the ciphertext`, columns: ['Rank', 'N-gram', 'Count', 'Share (%)', 'Common in English'], rows: analysis.ngrams.map((item, i) => [i + 1, item.gram, item.count, fixed(item.percent, 2), english[i] ?? '']) },
      ...section.tables,
    ],
    findings,
    trace: section.trace,
    visual: { cipher: params.cipher, text: text.slice(0, 600), ...section.visual },
  }
}

/** Assume / Clear assumptions: edits the `mapping` parameter (cipher letter → plain letter). */
function AssumePanel({ order, suggestion, mapping, setParam }) {
  const { t } = useI18n()
  const [cipherLetter, setCipherLetter] = useState(order[0] ?? 'A')
  const [plainLetter, setPlainLetter] = useState('E')
  const current = order.includes(cipherLetter) ? cipherLetter : order[0]
  const entries = Object.entries(mapping)
  function assume(event) {
    event.preventDefault()
    if (!current) return
    // The newest assumption wins: drop older ones for the same cipher or plain letter, then add it last.
    const rest = Object.fromEntries(entries.filter(([cipher, plain]) => cipher !== current && plain !== plainLetter))
    setParam('mapping', normalizeMapping({ ...rest, [current]: plainLetter }))
  }
  const remove = cipher => setParam('mapping', Object.fromEntries(entries.filter(([key]) => key !== cipher)))
  return <form className="cl-visual" onSubmit={assume} aria-label={t('Substitution assumptions')}>
    <div className="cl-inline-form">
      <label className="cl-field"><span>{t('Ciphertext letter')}</span>
        <select className="cl-input" value={current} onChange={event => setCipherLetter(event.target.value)}>{order.map(letter => <option key={letter} value={letter}>{letter}{mapping[letter] ? ` → ${mapping[letter]}` : ''}</option>)}</select>
      </label>
      <span aria-hidden="true">→</span>
      <label className="cl-field"><span>{t('Plaintext letter')}</span>
        <select className="cl-input" value={plainLetter} onChange={event => setPlainLetter(event.target.value)}>{[...ALPHABET].map(letter => <option key={letter} value={letter}>{letter}</option>)}</select>
      </label>
      <button type="submit" className="cl-button is-primary" disabled={!current}>{t('Assume')}</button>
      <button type="button" className="cl-button" disabled={!entries.length} onClick={() => setParam('mapping', {})}>{t('Clear assumptions')}</button>
    </div>
    <p className="cl-hint">{t('Frequency rank suggests {cipher} → {plain}.', { cipher: current ?? '', plain: (current && suggestion[current]) ?? '' })}</p>
    {entries.length > 0 && <ul className="cl-chars" aria-label={t('Current assumptions')}>{entries.map(([cipher, plain]) => <li key={cipher} className="cl-char">
      <span>{cipher} → {plain}</span>
      <button type="button" className="cl-link" aria-label={t('Remove assumption {cipher} → {plain}', { cipher, plain })} onClick={() => remove(cipher)}>{t('Remove')}</button>
    </li>)}</ul>}
  </form>
}

/** Ciphertext lines with the partial plaintext under each one (unknown letters ·). */
function Cryptogram({ text, mapping }) {
  const { t } = useI18n()
  const words = text.split(/(\s+)/)
  const lines = []
  let line = ''
  for (const word of words) {
    if ((line + word).length > 48 && line.trim()) { lines.push(line); line = word.trimStart() } else line += word
  }
  if (line.trim()) lines.push(line)
  const plain = value => [...value].map(char => {
    const upper = char.toUpperCase()
    if (!/[A-Z]/.test(upper)) return char
    return mapping[upper] ?? '·'
  }).join('')
  return <figure className="cl-visual">
    <figcaption className="cl-hint">{t('Ciphertext (upper line) and your partial plaintext (lower line), first {count} characters', { count: text.length })}</figcaption>
    <pre className="cl-mono" style={{ fontSize: 12, lineHeight: 1.35, margin: 0 }}>{lines.map((item, i) => <span key={i}>{item}{'\n'}<strong>{plain(item)}</strong>{'\n\n'}</span>)}</pre>
  </figure>
}

function FrequencyView({ result, setParam }) {
  const { t } = useI18n()
  const visual = result.visual
  if (!visual || visual.empty) return null
  if (visual.cipher === 'substitution') {
    return <>
      <AssumePanel order={visual.order} suggestion={visual.suggestion} mapping={visual.assumed} setParam={setParam} />
      <Cryptogram text={visual.text} mapping={visual.assumed} />
    </>
  }
  if (visual.cipher === 'vigenere' && visual.scores) {
    return <Bars chart={{
      title: t('Average column IoC by key length (reference line: English {ioc})', { ioc: ENGLISH_IOC }),
      items: visual.scores.map(item => ({ label: item.length === visual.length ? `${item.length}✓` : String(item.length), value: fixed(item.ioc, 4), tone: item.length === visual.length ? 'good' : undefined })),
      unit: 'IoC',
      reference: visual.scores.map(() => ({ value: ENGLISH_IOC })),
      referenceLabel: 'English IoC',
    }} />
  }
  return null
}

export const FREQUENCY = {
  params: {
    sample: { type: 'select', label: 'Sample', default: 'caesar', options: SAMPLE_OPTIONS },
    ciphertext: { type: 'textarea', label: 'Ciphertext', default: '', maxLength: MAX_CIPHERTEXT, rows: 5, when: p => p.sample === 'custom', hint: 'Up to 5,000 characters; letters A-Z are analysed, everything else is kept as is.' },
    cipher: { type: 'select', label: 'Cipher type', default: 'caesar', options: CIPHER_TYPES },
    ngram: { type: 'number', label: 'N-gram size', default: 1, min: 1, max: 3, hint: '1 = letters, 2 = bigrams, 3 = trigrams' },
    keyLength: { type: 'number', label: 'Key length', default: 0, min: 0, max: 12, hint: '0 = automatic, or 1-12', when: p => p.cipher === 'vigenere' },
    mapping: { type: 'mapping', label: 'Assume', default: {}, hint: 'Ciphertext letter → plaintext letter, e.g. {"Q":"E"}' },
  },
  explain: [
    'Simple substitution ciphers replace each letter by another but keep how often it occurs. In English E, T, A and O are common and Q, X and Z rare, so the histogram of a Caesar or substitution ciphertext is the English histogram with the letters relabelled. Counting is enough to break them, no matter how many keys there are.',
    'The index of coincidence (IoC) is the probability that two letters picked at random from the text are equal: about 0.066 for English and 1/26 ≈ 0.038 for uniformly random letters. A monoalphabetic cipher keeps the English value; Vigenère flattens it. Splitting a Vigenère ciphertext into columns of every k-th letter brings the IoC back to English exactly when k is the key length (or a multiple of it).',
    'The χ² statistic measures the distance between observed letter counts and the counts English would give. For a Caesar cipher, the shift whose decryption has the lowest χ² is almost always the key; for Vigenère the same test runs on every column. For a general substitution, frequency ranks give a first guess, and common words and n-grams (THE, AND, TH, HE) confirm or correct each assumption.',
    'These ciphers are toys. Modern ciphers such as AES produce output whose letter, byte and n-gram statistics are indistinguishable from random, which is why statistical attacks like these do not apply to them.',
  ],
  formulas: [
    { title: 'Index of coincidence', equation: 'IoC = Σ nᵢ(nᵢ − 1) / (N(N − 1))' },
    { title: 'χ² against English', equation: 'χ² = Σ (observedᵢ − expectedᵢ)² / expectedᵢ,  expectedᵢ = N · pᵢ(English)' },
    { title: 'Vigenère column', equation: 'cⱼ = pⱼ + k_(j mod m): letters j, j + m, j + 2m, … share one Caesar shift' },
  ],
  run: frequencyRun,
  View: FrequencyView,
}

/* ------------------------------------------------------------------ toolkit (course 8) */

const ATTACKERS = [
  { value: 'none', label: 'None (honest channel)' },
  { value: 'modify', label: 'Modify the ciphertext' },
  { value: 'modify-and-rehash', label: 'Modify and recompute the hash' },
]

async function sha256Hex(text, ctx) {
  const bytes = utf8(text)
  if (ctx?.subtle) return { hex: bytesToHex(new Uint8Array(await ctx.subtle.digest('SHA-256', bytes))), standard: true }
  return { hex: bytesToHex(sha256(bytes)), standard: false }
}

async function toolkitRun(params, ctx) {
  let key = params.key
  let generated = null
  if (ctx.action === 'generate-key') {
    const count = params.cipher === 'caesar' ? 1 : Math.min(64, Math.max(1, lettersOnly(params.message).length))
    generated = randomLetters(count, ctx.randomBytes)
    key = generated.letters
  }
  const fromCsprng = Boolean(generated) || (Boolean(params.generatedKey) && params.generatedKey.toUpperCase() === params.key.toUpperCase())
  let standardHash = false
  const run = await runPipeline({ message: params.message, cipher: params.cipher, key, attacker: params.attacker }, async text => {
    const { hex, standard } = await sha256Hex(text, ctx)
    standardHash = standardHash || standard
    return hex
  })
  const limitations = securityLimitations(run, { keyGenerated: fromCsprng })
  const name = params.cipher === 'caesar' ? 'Caesar' : 'Vigenère'
  const keyText = params.cipher === 'caesar' ? `key ${run.key} (shift ${run.shift})` : `key ${run.key}`
  const outputs = [
    { label: `Ciphertext (${name}, ${keyText})`, value: run.ciphertext },
    { label: 'Integrity tag: SHA-256 of the ciphertext', value: run.tag },
  ]
  if (fromCsprng) outputs.unshift({ label: 'Key from the CSPRNG (teaching value — never a real key)', value: run.key })
  if (run.tamper) {
    outputs.push({ label: 'Ciphertext after the attacker', value: run.received, tone: 'bad' })
    outputs.push({ label: run.attacker === 'modify-and-rehash' ? 'Tag recomputed by the attacker' : 'Tag the receiver got (unchanged)', value: run.receivedTag, tone: run.attacker === 'modify-and-rehash' ? 'bad' : undefined })
  }
  outputs.push({ label: 'Receiver recomputes SHA-256 of what arrived', value: run.recomputed })
  outputs.push({ label: 'Receiver delivers', value: run.accepted ? run.delivered : 'Nothing: the tag check failed, so the message is rejected.', tone: run.forged ? 'bad' : 'good' })
  outputs.push({ label: 'Frequency attack on the ciphertext', value: run.attack.success ? `Recovered "${run.attack.plaintext}" (${run.attack.method === 'caesar' ? `shift ${run.attack.shift}` : `key ${run.attack.guess}`})` : `Failed: best guess "${preview(run.attack.plaintext, 60)}"`, tone: run.attack.success ? 'bad' : undefined })

  const findings = []
  if (run.forged) findings.push({ tone: 'bad', title: 'Forgery accepted', detail: `The attacker changed the ciphertext and recomputed SHA-256 without knowing any key. The receiver's check passed and it delivered "${run.delivered}", which the sender never wrote. A keyless hash cannot tell the sender from an attacker: that needs a MAC such as HMAC (course 13).` })
  else if (run.tamper) findings.push({ tone: 'good', title: 'Tampering detected', detail: 'The attacker edited the ciphertext but left the old tag, so the recomputed digest differs and the message is rejected. A keyless hash catches accidental or careless changes only: try "Modify and recompute the hash".' })
  else findings.push({ tone: 'good', title: 'Verification passed on an honest channel', detail: `An accidental error would be caught too: if the first character arrived as "${run.accidental.to}", SHA-256 would give ${run.accidental.digest.slice(0, 16)}… ≠ the tag, and the receiver would reject it.` })
  if (run.plaintextVisible) findings.push({ tone: 'warn', title: 'Digits travel in the clear', detail: 'Classical ciphers shift only the letters A-Z, so the amount and punctuation appear unchanged in the ciphertext and can be edited in place.' })
  if (generated) findings.push({ tone: 'info', title: `${generated.letters.length} key letter${generated.letters.length === 1 ? '' : 's'} from the CSPRNG`, detail: `crypto.getRandomValues supplied ${generated.drawn} bytes; ${generated.rejected} were ${LETTER_REJECT_FROM} or more and were rejected, so each letter has probability exactly 1/26 (no modulo bias). The key is now in the Key field: a random key does not hide the digits or stop the forgery.` })
  findings.push({ tone: 'info', title: 'Why the tag needs a key', detail: 'Integrity against an attacker requires a secret the attacker lacks: HMAC-SHA-256 (course 13) or authenticated encryption such as AES-GCM (course 10).' })

  const attackerStep = run.attacker === 'none'
    ? 'The attacker stays passive: ciphertext and tag arrive unchanged.'
    : `The attacker rewrites ${run.tamper.kind === 'number' ? `the number ${run.tamper.from} as ${run.tamper.to} (digits are not encrypted)` : `the letter ${run.tamper.from} as ${run.tamper.to}`}${run.attacker === 'modify-and-rehash' ? ' and recomputes SHA-256 over the new ciphertext.' : ' but keeps the original tag.'}`
  return {
    summary: run.forged
      ? `The receiver accepted a forged message: "${run.delivered}". A keyless SHA-256 tag does not stop an attacker who recomputes it.`
      : run.accepted
        ? `The message arrived intact and the SHA-256 tag verified; the frequency attack ${run.attack.success ? 'still recovered the plaintext' : 'failed on this short ciphertext'}.`
        : 'The receiver rejected the modified ciphertext because the tag no longer matches.',
    labels: standardHash || fromCsprng ? ['toy', 'standard'] : ['toy'],
    metrics: [
      { label: 'Receiver verification', value: run.accepted ? 'passed' : 'failed', tone: run.forged ? 'bad' : 'good' },
      { label: 'Delivered message', value: !run.accepted ? 'rejected' : run.forged ? 'forged' : 'authentic', tone: run.forged ? 'bad' : 'good' },
      { label: 'Frequency attack', value: run.attack.success ? 'recovered the plaintext' : 'failed', tone: run.attack.success ? 'bad' : 'warn' },
      { label: 'Key space', value: params.cipher === 'caesar' ? '25 useful shifts' : `26^${run.key.length}` },
      { label: 'Ciphertext letters', value: run.attack.letters },
    ],
    outputs,
    tables: [
      { title: 'Security limitations', columns: ['Limitation', 'Evidence from this run', 'Fix'], rows: limitations.map(row => [row.limitation, row.evidence, row.fix]) },
      ...(run.attack.method === 'caesar' ? [{ title: 'Frequency attack: the five best Caesar shifts by χ²', columns: ['Rank', 'Shift', 'χ²', 'Plaintext'], rows: run.attack.candidates.map((item, i) => [i + 1, item.shift, fixed(item.score, 1), item.plaintext]), highlight: run.attack.rankOfTruth ? run.attack.rankOfTruth - 1 : undefined }] : []),
    ],
    findings,
    trace: [
      { title: `Encrypt with ${name}`, detail: `"${params.message}" with ${keyText} → "${run.ciphertext}". Letters are shifted; digits, spaces and punctuation are copied.` },
      { title: 'Compute the integrity tag', detail: `SHA-256("${run.ciphertext}") = ${run.tag}. No key is involved.` },
      { title: 'Transmit ciphertext and tag', detail: 'Both travel over the same open channel: anyone on it can read and change both.' },
      { title: 'Attacker', detail: attackerStep },
      { title: 'Receiver verifies the tag', detail: `SHA-256 of what arrived = ${run.recomputed} ${run.accepted ? '=' : '≠'} received tag → ${run.accepted ? 'accepted' : 'rejected'}.` },
      { title: 'Receiver decrypts', detail: run.accepted ? `"${run.received}" decrypts to "${run.delivered}"${run.forged ? ', which the sender never wrote.' : '.'}` : 'Nothing is decrypted or delivered.' },
      { title: 'Eavesdropper runs a frequency attack', detail: run.attack.success ? `Recovered the plaintext from ${run.attack.letters} letters.` : `Failed on ${run.attack.letters} letters${run.attack.method === 'caesar' && run.attack.rankOfTruth ? `; the true shift ranked ${run.attack.rankOfTruth} of 26, so trying every key still finds it` : ''}.` },
      { title: 'Security limitations', detail: limitations.map(row => row.limitation).join(' · ') },
    ],
    visual: { run, generatedKey: generated?.letters ?? null, limitations },
  }
}

/** The pipeline as a flow; after Generate random key it also copies the new key into the Key field. */
function ToolkitView({ result, params, lab }) {
  const { t } = useI18n()
  const visual = result.visual
  const generated = visual?.generatedKey
  useEffect(() => {
    if (generated && lab?.applyParams && params.key !== generated) lab.applyParams({ ...params, key: generated, generatedKey: generated })
    // Apply each generated key once, when its result arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generated])
  if (!visual?.run) return null
  const { run } = visual
  return <div className="cl-visual cl-flow" role="group" aria-label={t('Message pipeline')}>
    <div className="cl-flow-row"><strong>{t('Sender')}</strong><span className="cl-flow-msg cl-mono">{run.ciphertext} · {t('tag')} {run.tag.slice(0, 12)}…</span><span>{t('Channel')}</span></div>
    <div className="cl-flow-row"><strong>{t('Attacker')}</strong><span className={`cl-flow-msg cl-mono ${run.tamper ? 'is-bad' : ''}`}>{run.tamper ? `${run.received} · ${t('tag')} ${run.receivedTag.slice(0, 12)}…` : t('passive: nothing changed')}</span><span>{run.tamper ? t(run.attacker === 'modify-and-rehash' ? 'edits and re-hashes' : 'edits only') : ''}</span></div>
    <div className="cl-flow-row"><strong>{t('Receiver')}</strong><span className={`cl-flow-msg ${run.forged ? 'is-bad' : 'is-good'}`}>{run.accepted ? `✓ ${t('tag matches')} → "${run.delivered}"` : `✗ ${t('tag mismatch → rejected')}`}</span><span>{run.forged ? t('forgery accepted') : run.accepted ? t('authentic') : t('attack caught')}</span></div>
    <div className="cl-flow-row"><strong>{t('Eavesdropper')}</strong><span className={`cl-flow-msg ${run.attack.success ? 'is-bad' : ''}`}>{run.attack.success ? `${t('frequency attack recovered')} "${run.attack.plaintext}"` : t('frequency attack failed on this short text')}</span><span>{run.attack.letters} {t('letters')}</span></div>
  </div>
}

export const TOOLKIT = {
  params: {
    message: { type: 'text', label: 'Message', default: 'TRANSFER 100 TO ALICE', maxLength: 200, required: true, wide: true },
    cipher: { type: 'select', label: 'Cipher', default: 'caesar', options: [{ value: 'caesar', label: 'Caesar' }, { value: 'vigenere', label: 'Vigenère' }] },
    key: { type: 'text', label: 'Key', default: 'KEY', maxLength: 64, pattern: /^[A-Za-z]{1,64}$/, required: true, mono: true, hint: 'Letters only. Caesar uses the first letter as its shift (A = 0, K = 10).' },
    attacker: { type: 'select', label: 'Attacker', default: 'none', options: ATTACKERS },
    // Set by Generate random key so later runs know the key came from the CSPRNG (not shown as a field).
    generatedKey: { type: 'text', label: 'Generated key', default: '', maxLength: 64, pattern: /^[A-Za-z]*$/, hidden: true },
  },
  actions: [{ id: 'generate-key', label: 'Generate random key' }],
  validate(params) {
    if (!lettersOnly(params.message)) return 'The message needs at least one letter.'
    return null
  },
  explain: [
    'The pipeline encrypts the message with a classical cipher, sends a SHA-256 digest of the ciphertext along as an integrity tag, lets an attacker on the channel act, and has the receiver recompute the digest before decrypting. Each stage is real; the combination is still insecure, and the run shows where.',
    'A hash detects change but has no key: anyone can compute SHA-256 of any data. It therefore catches transmission errors and an attacker who forgets to update it, but an attacker who edits the ciphertext and recomputes the digest is accepted. Integrity against an attacker needs a secret: a MAC such as HMAC-SHA-256 (course 13) or authenticated encryption such as AES-GCM (course 10).',
    'Caesar and Vigenère leave digits and punctuation unencrypted and keep letter statistics. Generate random key draws letters from the CSPRNG by rejection sampling (bytes 234-255 are discarded, so every letter has probability exactly 1/26). A random key fixes guessable keys, not a weak cipher, a keyless tag, or the missing replay protection.',
  ],
  formulas: [
    { title: 'Toy pipeline', equation: 'c = E_k(m),  tag = SHA-256(c);  receiver accepts if SHA-256(c′) = tag′' },
    { title: 'What it should be', equation: 'tag = HMAC-SHA-256(k_mac, c)  or  (c, tag) = AES-GCM_k(nonce, m)' },
    { title: 'Unbiased letters', equation: 'b ← random byte; reject b ≥ 234; letter = b mod 26 (234 = 9 × 26)' },
  ],
  run: toolkitRun,
  View: ToolkitView,
}
