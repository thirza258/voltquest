/**
 * Studio A — Classical Cipher Studio: compare (course 1), ciphers (course 3), frequency (course 4),
 * toolkit (course 8). Tool interface and result shape: docs/CRYPTOGRAPHY.md §6.1.
 */
import { useI18n } from '../../../../i18n/index.jsx'
import { ALPHABET, affine, caesar, columnOrder, columnar, lettersOnly, railFence, validAffineMultipliers, vigenere } from '../../../../engine/cryptography/classical.js'
import { bytesToHex, fromBase64, fromUtf8, toBase64, utf8 } from '../../../../engine/cryptography/bytes.js'
import { sha256 } from '../../../../engine/cryptography/sha256.js'
import { gcd } from '../../../../engine/cryptography/math.js'
import { FREQUENCY, TOOLKIT } from './classicalAnalysis.jsx'

const LETTERS = /^[A-Za-z]+$/

/** SHA-256 by Web Crypto when available (standard), otherwise the verified teaching implementation. */
export async function digestHex(bytes, ctx) {
  if (ctx?.subtle) return { hex: bytesToHex(new Uint8Array(await ctx.subtle.digest('SHA-256', bytes))), label: 'standard' }
  return { hex: bytesToHex(sha256(bytes)), label: 'toy' }
}

/** Character-by-character view of a substitution: input letter above, output letter below. */
export function CharacterRow({ steps, step, limit = 80 }) {
  const { t } = useI18n()
  if (!steps?.length) return null
  return <div className="cl-visual" aria-label={t('Character transformations')}>
    <div className="cl-chars">{steps.slice(0, limit).map((item, index) => <span key={index} className={`cl-char ${step === index ? 'is-current' : ''}`}>
      <span>{item.input}</span><small>{item.keyLetter ? `+${item.keyLetter}` : item.shift !== undefined ? `+${item.shift}` : '↓'}</small><strong>{item.output}</strong>
    </span>)}</div>
    {steps.length > limit && <p className="cl-hint">{t('Showing the first {count} letters.', { count: limit })}</p>}
  </div>
}

function Grid({ header, rows, order }) {
  const { t } = useI18n()
  return <div className="cl-visual" aria-label={t('Transposition grid')}>
    <table className="cl-table" style={{ width: 'auto' }}>
      {header && <thead><tr>{header.map((letter, i) => <th key={i} scope="col">{letter}<br /><small>{order ? order.indexOf(i) + 1 : ''}</small></th>)}</tr></thead>}
      <tbody>{rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}>{cell}</td>)}</tr>)}</tbody>
    </table>
  </div>
}

function RailView({ pattern, letters, rails }) {
  const { t } = useI18n()
  return <div className="cl-visual" aria-label={t('Rail fence zigzag')}>
    <table className="cl-table" style={{ width: 'auto' }}><tbody>{Array.from({ length: rails }, (_, rail) => <tr key={rail}>{pattern.map((r, i) => <td key={i} style={{ padding: '2px 4px' }}>{r === rail ? letters[i] : '·'}</td>)}</tr>)}</tbody></table>
  </div>
}

function substitutionTrace(steps, describe) {
  return steps.slice(0, 200).map((item, i) => ({ title: `${item.input} → ${item.output}`, detail: describe(item, i) }))
}

const compare = {
  params: {
    text: { type: 'text', label: 'Message', default: 'MEET ME AT NOON', maxLength: 200, required: true, wide: true },
    shift: { type: 'number', label: 'Caesar shift', default: 3, min: 0, max: 25 },
    columnKey: { type: 'text', label: 'Transposition key', default: 'ZEBRA', maxLength: 10, pattern: /^[A-Za-z]{2,10}$/, hint: '2-10 letters' },
  },
  actions: [{ id: 'wrong-key', label: 'Try the wrong key' }, { id: 'decode-base64', label: 'Decode Base64' }],
  explain: [
    'Encoding changes how data is written (Base64, hexadecimal). Anyone can reverse it: there is no key, so it hides nothing.',
    'Encryption transforms data under a key. Without the key the output should reveal nothing about the message. Caesar (substitution) and columnar transposition are historical toys that show the idea and are broken by hand.',
    'A cryptographic hash maps any input to a fixed-length digest (256 bits for SHA-256). There is no key and no decryption: it is used to detect changes, not to hide data.',
  ],
  formulas: [{ title: 'Caesar cipher', equation: 'c = (p + k) mod 26,  p = (c − k) mod 26' }],
  async run(params, ctx) {
    const bytes = utf8(params.text)
    const base64 = toBase64(bytes)
    const encrypted = caesar(params.text, params.shift)
    const transposed = columnar(params.text, params.columnKey)
    const digest = await digestHex(bytes, ctx)
    const outputs = [
      { label: 'Base64 encoding', value: base64 },
      { label: 'Hex encoding (UTF-8 bytes)', value: bytesToHex(bytes) },
      { label: `Caesar ciphertext (shift ${params.shift})`, value: encrypted.output },
      { label: `Columnar transposition (key ${params.columnKey.toUpperCase()})`, value: transposed.output },
      { label: 'SHA-256 digest', value: digest.hex },
    ]
    const findings = [
      { tone: 'warn', title: 'Encoding is not encryption', detail: `Base64 turned ${bytes.length} bytes into ${base64.length} characters. Anyone can decode it: no key is involved.` },
      { tone: 'info', title: 'Encryption needs the key', detail: `Caesar has only 25 useful keys and transposition keeps every letter, so both fall to simple analysis. Modern ciphers such as AES have 2¹²⁸ or more keys.` },
      { tone: 'info', title: 'Hashing is one-way', detail: 'The digest is always 64 hex digits (256 bits), whatever the input length. It cannot be decrypted; change one character and it changes completely.' },
    ]
    if (ctx.action === 'wrong-key') {
      const wrongShift = (params.shift + 1) % 26
      const wrongKey = params.columnKey.toUpperCase() === 'KEY' ? 'LOCK' : 'KEY'
      outputs.push(
        { label: `Caesar decrypted with shift ${wrongShift}`, value: caesar(encrypted.output, wrongShift, 'decrypt').output, tone: 'bad' },
        { label: `Transposition decrypted with key ${wrongKey}`, value: columnar(transposed.output, wrongKey, 'decrypt').output, tone: 'bad' },
        { label: `Caesar decrypted with the right shift ${params.shift}`, value: caesar(encrypted.output, params.shift, 'decrypt').output, tone: 'good' },
      )
      findings.unshift({ tone: 'good', title: 'The wrong key gives the wrong text', detail: 'Decryption works only with the right key; with a toy cipher an attacker can still try every key.' })
    }
    if (ctx.action === 'decode-base64') {
      outputs.push({ label: 'Base64 decoded (no key needed)', value: fromUtf8(fromBase64(base64)), tone: 'bad' })
      findings.unshift({ tone: 'bad', title: 'Anyone can decode Base64', detail: 'The original message came back without any secret.' })
    }
    return {
      summary: `Three ways to transform "${params.text}": encoding (reversible by anyone), encryption (reversible with the key) and hashing (one-way, fixed length).`,
      labels: digest.label === 'standard' ? ['toy', 'standard'] : ['toy'],
      metrics: [
        { label: 'Message length', value: bytes.length, unit: 'bytes' },
        { label: 'Base64 length', value: base64.length, unit: 'characters' },
        { label: 'Digest length', value: 256, unit: 'bits' },
        { label: 'Caesar keys to try', value: 25 },
      ],
      outputs,
      tables: [{ title: 'Encoding, encryption and hashing', columns: ['Method', 'Needs a key', 'Reversible', 'Output length', 'Hides the message'], rows: [
        ['Base64 / hex encoding', 'No', 'Yes, by anyone', 'Grows with the input', 'No'],
        ['Caesar substitution (toy)', 'Yes', 'With the key', 'Same as the input', 'Barely: 25 keys'],
        ['Columnar transposition (toy)', 'Yes', 'With the key', 'Letters only, padded', 'Barely: letters unchanged'],
        ['SHA-256 hash', 'No', 'No (one-way)', '256 bits always', 'Not its purpose'],
      ] }],
      findings,
      trace: substitutionTrace(encrypted.steps, item => `${item.input} is letter ${item.from}; (${item.from} + ${params.shift}) mod 26 = ${item.to} → ${item.output}.`),
      visual: { steps: encrypted.steps },
    }
  },
  View({ result, step }) {
    return <CharacterRow steps={result.visual?.steps} step={step} />
  },
}

const ALGORITHMS = [
  { value: 'caesar', label: 'Caesar' },
  { value: 'affine', label: 'Affine' },
  { value: 'vigenere', label: 'Vigenère' },
  { value: 'columnar', label: 'Columnar transposition' },
  { value: 'railfence', label: 'Rail fence' },
]

function runCipher(params, algorithm = params.algorithm, mode = params.mode) {
  switch (algorithm) {
    case 'caesar': return caesar(params.text, params.shift, mode)
    case 'affine': return affine(params.text, params.a, params.b, mode)
    case 'vigenere': return vigenere(params.text, params.key, mode)
    case 'columnar': return columnar(params.text, params.columnKey, mode)
    default: return railFence(params.text, params.rails, mode)
  }
}

const keyText = (params, algorithm) => ({ caesar: `shift ${params.shift}`, affine: `a = ${params.a}, b = ${params.b}`, vigenere: `key ${params.key.toUpperCase()}`, columnar: `key ${params.columnKey.toUpperCase()}`, railfence: `${params.rails} rails` })[algorithm]

const ciphers = {
  params: {
    algorithm: { type: 'select', label: 'Algorithm', default: 'caesar', options: ALGORITHMS },
    mode: { type: 'select', label: 'Mode', default: 'encrypt', options: [{ value: 'encrypt', label: 'Encrypt' }, { value: 'decrypt', label: 'Decrypt' }] },
    text: { type: 'textarea', label: 'Text', default: 'ATTACK AT DAWN', maxLength: 2000, rows: 3, required: true },
    shift: { type: 'number', label: 'Shift', default: 3, min: 0, max: 25, when: p => p.algorithm === 'caesar' },
    a: { type: 'number', label: 'Multiplier a', default: 5, min: 1, max: 25, when: p => p.algorithm === 'affine', hint: 'Coprime to 26: 1, 3, 5, 7, 9, 11, 15, 17, 19, 21, 23, 25' },
    b: { type: 'number', label: 'Offset b', default: 8, min: 0, max: 25, when: p => p.algorithm === 'affine' },
    key: { type: 'text', label: 'Keyword', default: 'LEMON', maxLength: 30, pattern: LETTERS, hint: 'Letters only', when: p => p.algorithm === 'vigenere' },
    columnKey: { type: 'text', label: 'Column key', default: 'ZEBRA', maxLength: 10, pattern: /^[A-Za-z]{2,10}$/, hint: '2-10 letters', when: p => p.algorithm === 'columnar' },
    rails: { type: 'number', label: 'Rails', default: 3, min: 2, max: 8, when: p => p.algorithm === 'railfence' },
  },
  actions: [{ id: 'compare-all', label: 'Compare all algorithms' }],
  validate(params) {
    if (params.algorithm === 'affine' && gcd(BigInt(params.a), 26n) !== 1n) return `a = ${params.a} shares a factor with 26, so decryption is impossible. Choose one of ${validAffineMultipliers().join(', ')}.`
    if (['columnar', 'railfence'].includes(params.algorithm) && !lettersOnly(params.text)) return 'Transposition ciphers need at least one letter.'
    return null
  },
  explain: [
    'Substitution ciphers replace letters: Caesar adds a fixed shift, affine computes a·x + b mod 26, and Vigenère adds a different shift for each letter of a repeating keyword.',
    'Transposition ciphers move letters without changing them: columnar transposition writes the text in rows under a key and reads the columns in key order; the rail fence writes a zigzag and reads row by row.',
    'All of them are historical toys. Caesar has 25 keys and affine 311; Vigenère falls to the index of coincidence; transposition leaves letter frequencies unchanged. Use them to learn the vocabulary of keys, modes and inverses.',
  ],
  formulas: [
    { title: 'Caesar', equation: 'E(x) = (x + k) mod 26' },
    { title: 'Affine', equation: 'E(x) = (a·x + b) mod 26,  D(y) = a⁻¹·(y − b) mod 26,  gcd(a, 26) = 1' },
    { title: 'Vigenère', equation: 'cᵢ = (pᵢ + k_(i mod m)) mod 26' },
  ],
  run(params, ctx) {
    const result = runCipher(params)
    const name = ALGORITHMS.find(item => item.value === params.algorithm).label
    const verb = params.mode === 'encrypt' ? 'Encrypted' : 'Decrypted'
    const inverse = runCipher({ ...params, text: result.output }, params.algorithm, params.mode === 'encrypt' ? 'decrypt' : 'encrypt')
    const outputs = [
      { label: params.mode === 'encrypt' ? 'Ciphertext' : 'Plaintext', value: result.output },
      { label: params.mode === 'encrypt' ? 'Decrypted again' : 'Encrypted again', value: inverse.output },
    ]
    const tables = []
    const findings = []
    let trace = []
    let keySpace
    if (params.algorithm === 'caesar' || params.algorithm === 'affine') {
      const transform = letter => (params.algorithm === 'caesar' ? caesar(letter, params.shift) : affine(letter, params.a, params.b)).output
      tables.push({ title: 'Cipher alphabet', columns: ['Plain', ...ALPHABET], rows: [['Cipher', ...[...ALPHABET].map(transform)]] })
      keySpace = params.algorithm === 'caesar' ? 25 : 311
      trace = substitutionTrace(result.steps, item => params.algorithm === 'caesar'
        ? `${item.input}: (${item.from} ${params.mode === 'encrypt' ? '+' : '−'} ${params.shift}) mod 26 = ${item.to} → ${item.output}`
        : params.mode === 'encrypt' ? `${item.input}: (${params.a}·${item.from} + ${params.b}) mod 26 = ${item.to} → ${item.output}` : `${item.input}: ${result.inverse}·(${item.from} − ${params.b}) mod 26 = ${item.to} → ${item.output} (a⁻¹ = ${result.inverse})`)
      findings.push({ tone: 'bad', title: `Only ${keySpace} useful keys`, detail: 'An attacker can try every key in moments and keep the result that reads as language.' })
    } else if (params.algorithm === 'vigenere') {
      keySpace = `26^${lettersOnly(params.key).length}`
      trace = substitutionTrace(result.steps, item => `${item.input} ${params.mode === 'encrypt' ? '+' : '−'} key letter ${item.keyLetter} (${item.shift}) → ${item.output}`)
      findings.push({ tone: 'warn', title: 'A repeating key leaks its length', detail: 'Every m-th letter uses the same shift, so the index of coincidence reveals m and each column falls to frequency analysis (course 4).' })
    } else if (params.algorithm === 'columnar') {
      const order = columnOrder(params.columnKey)
      keySpace = `${order.length}! orders`
      trace = order.map((column, i) => ({ title: `Read column ${column + 1} (key letter ${params.columnKey.toUpperCase()[column]}, rank ${i + 1})`, detail: `Letters: ${result.grid.map(row => row[column] ?? '').join('')}` }))
      findings.push({ tone: 'warn', title: 'Letter frequencies are unchanged', detail: 'Transposition only reorders letters, so the ciphertext has exactly the frequencies of English: a clear sign of a transposition.' })
      if (result.padding) findings.push({ tone: 'info', title: `${result.padding} padding letters (X)`, detail: 'The last row was filled with X so every column has the same height.' })
    } else {
      keySpace = 'few'
      trace = Array.from({ length: params.rails }, (_, rail) => ({ title: `Rail ${rail + 1}`, detail: lettersOnly(params.mode === 'encrypt' ? params.text : result.output).split('').filter((_, i) => result.pattern[i] === rail).join('') }))
      findings.push({ tone: 'bad', title: 'Very few keys', detail: 'The key is just the number of rails; trying 2 to 20 rails breaks it at once.' })
    }
    if (inverse.output.replace(/X+$/, '') !== (['columnar', 'railfence'].includes(params.algorithm) ? lettersOnly(params.text) : params.text).replace(/X+$/, '')) {
      findings.push({ tone: 'info', title: 'Round trip changed the text', detail: 'Transposition keeps only letters, uppercased, and columnar decryption keeps the X padding.' })
    }
    if (ctx.action === 'compare-all') {
      tables.unshift({ title: 'All algorithms, current keys (encrypt)', columns: ['Algorithm', 'Key', 'Ciphertext'], rows: ALGORITHMS.filter(item => item.value !== 'affine' || gcd(BigInt(params.a), 26n) === 1n).map(item => [item.label, keyText(params, item.value), runCipher(params, item.value, 'encrypt').output]) })
    }
    return {
      summary: `${verb} ${lettersOnly(params.text).length} letters with the ${name} cipher (${keyText(params, params.algorithm)}).`,
      metrics: [{ label: 'Letters', value: lettersOnly(params.text).length }, { label: 'Key space', value: keySpace }],
      outputs,
      tables,
      findings,
      trace,
      visual: { algorithm: params.algorithm, steps: result.steps, grid: result.grid, order: result.order, pattern: result.pattern, letters: lettersOnly(params.mode === 'encrypt' ? params.text : result.output), key: params.columnKey.toUpperCase() },
    }
  },
  View({ result, params, step }) {
    const visual = result.visual
    if (!visual) return null
    if (visual.algorithm === 'columnar') return <Grid header={[...lettersOnly(visual.key)]} rows={visual.grid} order={visual.order} />
    if (visual.algorithm === 'railfence') return <RailView pattern={visual.pattern} letters={visual.letters} rails={params.rails} />
    return <CharacterRow steps={visual.steps} step={step} />
  },
}

export const TOOLS = { compare, ciphers, ...(FREQUENCY ? { frequency: FREQUENCY } : {}), ...(TOOLKIT ? { toolkit: TOOLKIT } : {}) }
