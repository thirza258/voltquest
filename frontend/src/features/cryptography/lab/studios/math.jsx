/**
 * Studio B — Mathematical Workbench: workbench (course 2), number-theory (course 5) and randomness
 * (course 6). Tool interface and result shape: docs/CRYPTOGRAPHY.md §6.1. All integers are BigInt.
 */
import { useI18n } from '../../../../i18n/index.jsx'
import { egcd, formatFactors, mod, sieve } from '../../../../engine/cryptography/math.js'
import { BASES, MAX_VALUE, conversions, divisionSteps, gcdTables, millerRabinRounds, modularOperation, parseInBase, parseInteger, placeValues } from '../../../../engine/cryptography/workbench.js'
import { TRIAL_DIVISION_LIMIT, candidateList, crtSolve, eulerTheorem, factorInfo, fermatSurvey, fermatTest, korselt, parseList, squareAndMultiply, totientByCounting, totientFromFactors, trialDivisionTrace } from '../../../../engine/cryptography/numberTheory.js'
import { CHI2_16_BINS, draw, explainStep, outputs as generatorOutputs, predictNext, recoverClockSeed, recoverSeed, statistics, wordsFromBytes } from '../../../../engine/cryptography/randomnessLab.js'
import { bytesToHex } from '../../../../engine/cryptography/bytes.js'

const paren = value => (value < 0n ? `(−${-value})` : String(value))
const signed = value => (value < 0n ? `−${-value}` : String(value))
const fixed = (value, digits) => Number(value.toFixed(digits))
const thousands = value => Number(value).toLocaleString('en-US')

/** Extended Euclid rows as displayed: row i carries the quotient q that produced it (row i = row i−2 − q × row i−1). */
function extendedTable(rows, a, b) {
  return {
    title: `Extended Euclidean algorithm for a = ${a}, b = ${b}: row i = row i−2 − q × row i−1, and r = s·a + t·b on every row`,
    columns: ['i', 'q', 'r', 's', 't'],
    rows: rows.map((row, i) => [i, i >= 2 ? rows[i - 2].q : '', row.r, signed(row.s), signed(row.t)]),
  }
}

function extendedTrace(rows, a, b) {
  return rows.slice(2).map((row, k) => {
    const i = k + 2
    const q = rows[i - 2].q
    return { title: `Row ${i}: q = ${q}, r = ${row.r}`, detail: `r = ${rows[i - 2].r} − ${q} × ${rows[i - 1].r} = ${row.r}; s = ${signed(rows[i - 2].s)} − ${q} × ${paren(rows[i - 1].s)} = ${signed(row.s)}; t = ${signed(rows[i - 2].t)} − ${q} × ${paren(rows[i - 1].t)} = ${signed(row.t)}; check ${signed(row.s)} × ${a} + ${paren(row.t)} × ${b} = ${row.r}.` }
  })
}

/* ------------------------------------------------------------------ workbench (course 2) */

const PANELS = [
  { value: 'convert', label: 'Convert' },
  { value: 'modular', label: 'Modular arithmetic' },
  { value: 'primes', label: 'Primes' },
  { value: 'gcd', label: 'GCD' },
  { value: 'inverse', label: 'Inverse' },
]
const OPERATIONS = [
  { value: 'add', label: 'Addition a + b' },
  { value: 'sub', label: 'Subtraction a − b' },
  { value: 'mul', label: 'Multiplication a × b' },
  { value: 'pow', label: 'Power a^b' },
  { value: 'div', label: 'Division a ÷ b (a × b⁻¹)' },
]
const SYMBOL = { add: '+', sub: '−', mul: '×', pow: '^', div: '÷' }
const on = (...panels) => params => panels.includes(params.panel)

function convertPanel(params) {
  const value = parseInBase(params.value, params.fromBase)
  const c = conversions(value)
  const division = divisionSteps(value, 2)
  const places = placeValues(value, params.fromBase)
  return {
    summary: `${params.value.trim()} in base ${params.fromBase} is ${c.decimal} in decimal: ${c.bitLength} bits, ${c.byteLength} byte${c.byteLength === 1 ? '' : 's'}.`,
    metrics: [{ label: 'Bit length', value: c.bitLength }, { label: 'Bytes', value: c.byteLength }, { label: 'Input base', value: params.fromBase }],
    outputs: [
      { label: 'Binary (base 2)', value: c.grouped.binary },
      { label: 'Octal (base 8)', value: c.octal },
      { label: 'Decimal (base 10)', value: c.decimal },
      { label: 'Hexadecimal (base 16)', value: c.hex },
      { label: 'Bytes (big-endian hex)', value: c.bytes.join(' ') },
    ],
    tables: [
      { title: `Place values of the input in base ${params.fromBase}`, columns: ['Digit', 'Position', `Weight ${params.fromBase}^position`, 'Digit × weight'], rows: places.slice(0, 64).map(row => [row.digit, row.position, row.weight, row.contribution]) },
      { title: 'Repeated division by 2 (read the remainders from the bottom up for the binary digits)', columns: ['Value', 'Quotient (÷ 2)', 'Remainder'], rows: division.map(row => [row.value, row.quotient, row.remainder]) },
    ],
    findings: [{ tone: 'info', title: 'One number, many spellings', detail: 'Bases change how a number is written, never its value. Each hex digit is exactly 4 bits and each byte 2 hex digits, which is why keys and digests are written in hex.' }],
    trace: division.map(row => ({ title: `${row.value} ÷ 2 = ${row.quotient} remainder ${row.remainder}`, detail: `Binary digit ${row.remainder}; continue with ${row.quotient}.` })),
    visual: { panel: 'convert', bytes: c.bytes },
  }
}

function modularPanel(params) {
  const a = parseInteger(params.a, 'a'), b = parseInteger(params.b, 'b'), m = parseInteger(params.m, 'Modulus m', { min: 2n })
  const r = modularOperation(a, b, m, params.op)
  const expression = params.op === 'pow' ? `${signed(a)}^${signed(b)} mod ${m}` : `${signed(a)} ${SYMBOL[params.op]} ${signed(b)} mod ${m}`
  const tables = [{ title: 'Steps', columns: ['Step', 'Expression', 'Value'], rows: r.steps.map(step => [step.label, step.expression, signed(step.value)]) }]
  if (r.powSteps) tables.push({ title: 'Square-and-multiply (one row per exponent bit, most significant first)', columns: ['Bit', 'After squaring', 'Value after the bit'], rows: r.powSteps.map(step => [step.bit, step.squared, step.value]) })
  if (r.egcd) tables.push(extendedTable(r.egcd.rows, mod(b, m), m))
  const findings = []
  if (r.error) findings.push({ tone: 'bad', title: 'No inverse, so no result', detail: r.error })
  if (params.op === 'div' && !r.error) findings.push({ tone: 'info', title: 'Division is multiplication by the inverse', detail: `${mod(b, m)}⁻¹ ≡ ${r.inverse} (mod ${m}) because ${mod(b, m)} × ${r.inverse} = ${mod(b, m) * r.inverse} ≡ 1. An inverse exists only when gcd(b, m) = 1.` })
  if (params.op === 'pow') findings.push({ tone: 'info', title: 'Reduce after every step', detail: 'Square-and-multiply needs one squaring per exponent bit and one multiplication per 1 bit, and every intermediate value stays below m: this is how RSA and Diffie–Hellman compute with 2048-bit numbers.' })
  return {
    summary: r.error ? `${expression} is undefined: ${r.error}` : `${expression} = ${r.value}.`,
    metrics: [{ label: 'a mod m', value: mod(a, m) }, ...(params.op === 'pow' ? [] : [{ label: 'b mod m', value: mod(b, m) }]), { label: 'Result', value: r.error ? 'none' : r.value, tone: r.error ? 'bad' : 'good' }],
    outputs: [{ label: expression, value: r.error ? r.error : r.value, tone: r.error ? 'bad' : undefined }],
    tables,
    findings,
    trace: r.steps.map(step => ({ title: `${step.label}: ${step.expression} = ${signed(step.value)}` })),
    visual: { panel: 'modular', m, a: mod(a, m), b: params.op === 'pow' ? null : mod(b, m), result: r.error ? null : r.value },
  }
}

function verdictText(n, mr) {
  const v = mr.verdict
  if (n < 2n) return 'Neither prime nor composite: primes start at 2.'
  if (v.prime) return v.rounds ? `Prime: ${v.reason.replace('Miller-Rabin', 'Miller–Rabin')}` : `Prime: ${n} is one of the small primes checked first.`
  if (!v.rounds) return `Composite: the small prime ${v.witness} divides ${n} (found by trial division by the first 25 primes, before any Miller–Rabin round).`
  return `Composite: base ${v.witness} is a Miller–Rabin witness.`
}

function primesPanel(params) {
  const n = parseInteger(params.n, 'n', { min: 0n })
  const primes = sieve(params.limit)
  const mr = millerRabinRounds(n)
  const verdict = verdictText(n, mr)
  const crossing = primes.filter(p => p * p <= params.limit)
  const listed = primes.length > 160 ? `${primes.slice(0, 120).join(', ')}, …, ${primes.slice(-20).join(', ')}` : primes.join(', ')
  const tables = []
  if (mr.rounds.length) {
    tables.push({
      title: `Miller–Rabin rounds for n = ${n}: n − 1 = 2^${mr.s} × ${mr.d}; x = a^d mod n, then up to ${mr.s - 1} squarings`,
      columns: ['Base a', 'a^d mod n', 'Squarings', 'Result'],
      rows: mr.rounds.map(round => [round.base, round.sequence[0], round.sequence.slice(1).join(' → ') || '—', round.witness ? `witness: ${n} is composite${round.rootOfOne !== null ? ` (${round.rootOfOne}² ≡ 1, a square root of 1 other than ±1)` : ''}${round.sharesFactor ? ' (a shares a factor with n)' : ''}` : 'passes']),
    })
  }
  const findings = [{ tone: mr.verdict.prime ? 'good' : 'info', title: `n = ${n}: ${mr.verdict.prime ? 'prime' : n < 2n ? 'not prime' : 'composite'}`, detail: verdict }]
  if (!mr.verdict.prime && mr.rounds.some(round => !round.witness)) findings.push({ tone: 'warn', title: 'Some bases lie', detail: `Bases ${mr.rounds.filter(round => !round.witness).map(round => round.base).join(', ')} pass for this composite n; at most a quarter of bases can, so several rounds make an error negligible.` })
  if (n <= BigInt(params.limit) && n >= 2n) findings.push({ tone: 'info', title: 'Sieve cross-check', detail: `${n} is ${primes.includes(Number(n)) ? '' : 'not '}in the sieve's list, ${primes.includes(Number(n)) === mr.verdict.prime ? 'which agrees' : 'which disagrees'} with the verdict.` })
  return {
    summary: `${primes.length} primes up to ${thousands(params.limit)}. ${verdict}`,
    metrics: [
      { label: `Primes ≤ ${thousands(params.limit)}`, value: primes.length },
      { label: 'Estimate limit / ln(limit)', value: fixed(params.limit / Math.log(params.limit), 1) },
      { label: `Verdict for n = ${n}`, value: mr.verdict.prime ? 'prime' : n < 2n ? 'not prime' : 'composite', tone: mr.verdict.prime ? 'good' : undefined },
      ...(mr.s ? [{ label: 'n − 1 = 2^s × d', value: `2^${mr.s} × ${mr.d}` }] : []),
    ],
    outputs: [{ label: `Primes up to ${thousands(params.limit)} (sieve of Eratosthenes)`, value: listed }, { label: `Verdict for n = ${n}`, value: verdict }],
    tables,
    findings,
    trace: [
      ...crossing.map(p => ({ title: `Sieve: cross out the multiples of ${p} from ${p * p}`, detail: `${p} is not crossed out, so it is prime; its multiples ${p * p}, ${p * p + p}, … up to ${thousands(params.limit)} are composite.` })),
      { title: `Sieve done: ${primes.length} primes remain`, detail: `Every composite up to ${thousands(params.limit)} has a prime factor ≤ √${params.limit} ≈ ${Math.floor(Math.sqrt(params.limit))}, so crossing out stops there.` },
      ...mr.rounds.map(round => ({ title: `Miller–Rabin base ${round.base}: ${round.witness ? 'witness' : 'passes'}`, detail: `${round.base}^${mr.d} mod ${n} = ${round.sequence[0]}${round.sequence.length > 1 ? `, squarings: ${round.sequence.slice(1).join(', ')}` : ''}. ${round.witness ? `Neither 1 at the start nor n − 1 = ${n - 1n} appeared, so ${n} is composite.` : 'The sequence is consistent with a prime.'}` })),
    ],
    visual: { panel: 'primes', limit: params.limit, primes: primes.filter(p => p <= 400), n },
  }
}

function gcdPanel(params) {
  const a = parseInteger(params.a, 'a'), b = parseInteger(params.b, 'b')
  const g = gcdTables(a, b)
  const identity = `${signed(a)} × ${paren(g.x)} + ${signed(b)} × ${paren(g.y)} = ${g.gcd}`
  const extended = egcd(a < 0n ? -a : a, b < 0n ? -b : b)
  return {
    summary: `gcd(${signed(a)}, ${signed(b)}) = ${g.gcd}; Bézout's identity: ${identity}.`,
    metrics: [{ label: 'gcd(a, b)', value: g.gcd }, { label: 'Division steps', value: g.euclid.length }, { label: 'Bézout s', value: signed(g.x) }, { label: 'Bézout t', value: signed(g.y) }],
    outputs: [{ label: 'gcd(a, b)', value: g.gcd }, { label: "Bézout's identity", value: identity }],
    tables: [
      { title: 'Euclidean algorithm: a = q × b + r, then (a, b) ← (b, r) until r = 0', columns: ['a', 'b', 'q', 'r'], rows: g.euclid.map(row => [row.a, row.b, row.q, row.r]) },
      extendedTable(extended.rows, a < 0n ? -a : a, b < 0n ? -b : b),
    ],
    findings: [{ tone: 'info', title: `The last non-zero remainder is ${g.gcd}`, detail: g.gcd === 1n ? 'a and b are coprime, so each has an inverse modulo the other.' : `Both numbers are multiples of ${g.gcd}; neither has an inverse modulo the other.` }],
    trace: g.euclid.map(row => ({ title: `${row.a} = ${row.q} × ${row.b} + ${row.r}`, detail: row.r === 0n ? `Remainder 0: gcd = ${row.b}.` : `Continue with (${row.b}, ${row.r}).` })),
    visual: { panel: 'gcd' },
  }
}

function inversePanel(params) {
  const a = parseInteger(params.a, 'a'), m = parseInteger(params.m, 'Modulus m', { min: 2n })
  const ra = mod(a, m)
  const e = egcd(ra, m)
  const inverse = e.gcd === 1n ? mod(e.x, m) : null
  const identity = `${ra} × ${paren(e.x)} + ${m} × ${paren(e.y)} = ${e.gcd}`
  const outputs = [{ label: `Inverse of ${signed(a)} modulo ${m}`, value: inverse === null ? `No inverse because gcd(${signed(a)}, ${m}) = ${e.gcd} ≠ 1` : inverse, tone: inverse === null ? 'bad' : 'good' }, { label: "Bézout's identity", value: identity }]
  if (inverse !== null) outputs.push({ label: 'Check', value: `${ra} × ${inverse} = ${ra * inverse} = ${(ra * inverse) / m} × ${m} + 1` })
  const findings = inverse === null
    ? [{ tone: 'bad', title: `No inverse: gcd(${signed(a)}, ${m}) = ${e.gcd}`, detail: `Every multiple of ${ra} modulo ${m} is a multiple of ${e.gcd}, so none of them is 1.` }]
    : [{ tone: 'good', title: `${signed(a)}⁻¹ ≡ ${inverse} (mod ${m})`, detail: `Bézout's coefficient of a is ${signed(e.x)}${e.x < 0n ? `; adding ${m} gives ${inverse}` : ''}. RSA computes its private exponent d = e⁻¹ mod φ(n) exactly like this.` }]
  if (ra !== a) findings.push({ tone: 'info', title: `a is reduced first: ${signed(a)} mod ${m} = ${ra}` })
  return {
    summary: inverse === null ? `${signed(a)} has no inverse modulo ${m} because gcd(${signed(a)}, ${m}) = ${e.gcd} ≠ 1.` : `${signed(a)}⁻¹ mod ${m} = ${inverse}, from ${identity}.`,
    metrics: [{ label: 'gcd(a, m)', value: e.gcd }, { label: 'Inverse', value: inverse ?? 'none', tone: inverse === null ? 'bad' : 'good' }],
    outputs,
    tables: [extendedTable(e.rows, ra, m)],
    findings,
    trace: extendedTrace(e.rows, ra, m),
    visual: { panel: 'inverse' },
  }
}

function workbenchValidate(params) {
  try {
    switch (params.panel) {
      case 'convert':
        if (!BASES.includes(params.fromBase)) return 'From base must be 2, 8, 10 or 16.'
        parseInBase(params.value, params.fromBase)
        break
      case 'modular': parseInteger(params.a, 'a'); parseInteger(params.b, 'b'); parseInteger(params.m, 'Modulus m', { min: 2n }); break
      case 'primes': parseInteger(params.n, 'n', { min: 0n }); break
      case 'gcd':
        if (parseInteger(params.a, 'a') === 0n && parseInteger(params.b, 'b') === 0n) return 'gcd(0, 0) is not defined: make a or b non-zero.'
        break
      default: parseInteger(params.a, 'a'); parseInteger(params.m, 'Modulus m', { min: 2n })
    }
  } catch (error) {
    return error.message
  }
  return null
}

function ModularClock({ visual }) {
  const { t } = useI18n()
  const m = Number(visual.m)
  if (m > 60) return null
  const point = value => {
    const angle = (2 * Math.PI * Number(value)) / m - Math.PI / 2
    return [100 + 78 * Math.cos(angle), 100 + 78 * Math.sin(angle)]
  }
  const marks = [['a', visual.a, '●'], ['b', visual.b, '■'], ['result', visual.result, '★']].filter(([, value]) => value !== null && value !== undefined)
  const label = t('Clock modulo {m}: {marks}', { m, marks: marks.map(([name, value]) => `${name} = ${value}`).join(', ') })
  return <figure className="cl-visual">
    <svg className="cl-svg" viewBox="0 0 200 200" role="img" aria-label={label} style={{ maxWidth: 260 }}>
      <circle cx="100" cy="100" r="78" fill="none" stroke="var(--wb-border-strong)" />
      {Array.from({ length: m }, (_, i) => {
        const [x, y] = point(i)
        return <g key={i}><circle cx={x} cy={y} r="2" fill="var(--wb-faint)" />{m <= 30 && <text x={100 + 92 * (x - 100) / 78} y={100 + 92 * (y - 100) / 78 + 3} textAnchor="middle">{i}</text>}</g>
      })}
      {marks.map(([name, value, symbol]) => {
        const [x, y] = point(value)
        return <text key={name} x={x} y={y + 4} textAnchor="middle" style={{ fontSize: 13, fill: name === 'result' ? 'var(--wb-success)' : 'var(--wb-accent)' }}>{symbol}</text>
      })}
    </svg>
    <figcaption className="cl-hint">{marks.map(([name, value, symbol]) => `${symbol} ${name} = ${value}`).join('   ')}</figcaption>
  </figure>
}

function SieveGrid({ visual }) {
  const { t } = useI18n()
  const shown = Math.min(visual.limit, 400)
  const primes = new Set(visual.primes)
  return <figure className="cl-visual">
    <div role="img" aria-label={t('Sieve of Eratosthenes for 1 to {shown}: {count} primes (primes in bold, composites crossed out)', { shown, count: visual.primes.length })} style={{ display: 'grid', gridTemplateColumns: 'repeat(10, minmax(0, 1fr))', gap: 2, maxWidth: 360, fontSize: 11 }}>
      {Array.from({ length: shown }, (_, i) => i + 1).map(k => {
        const prime = primes.has(k)
        return <span key={k} aria-hidden="true" className="cl-mono" style={{ textAlign: 'center', borderRadius: 3, padding: '1px 0', fontWeight: prime ? 700 : 400, background: prime ? 'var(--wb-accent-soft)' : 'transparent', color: prime ? 'var(--wb-text)' : 'var(--wb-faint)', textDecoration: prime || k === 1 ? 'none' : 'line-through', outline: BigInt(k) === visual.n ? '1px solid var(--wb-warning)' : 'none' }}>{k}</span>
      })}
    </div>
    <figcaption className="cl-hint">{t('Primes in bold, composites crossed out{more}.', { more: visual.limit > 400 ? t(' (first 400 numbers shown)') : '' })}</figcaption>
  </figure>
}

function ByteBoxes({ bytes }) {
  const { t } = useI18n()
  return <div className="cl-visual" role="group" aria-label={t('Bytes and their bits')}>
    <div className="cl-chars">{bytes.map((hex, i) => <span key={i} className="cl-char"><strong>{hex}</strong><small>{parseInt(hex, 16).toString(2).padStart(8, '0')}</small></span>)}</div>
  </div>
}

function WorkbenchView({ result }) {
  const visual = result.visual
  if (visual?.panel === 'modular') return <ModularClock visual={visual} />
  if (visual?.panel === 'primes') return <SieveGrid visual={visual} />
  if (visual?.panel === 'convert') return <ByteBoxes bytes={visual.bytes} />
  return null
}

const workbench = {
  params: {
    panel: { type: 'tabs', label: 'Panel', default: 'convert', options: PANELS },
    value: { type: 'text', label: 'Value', default: '2026', maxLength: 160, mono: true, when: on('convert'), hint: 'A whole number up to 2¹²⁸ in the base below (0b, 0o or 0x prefixes allowed).' },
    fromBase: { type: 'number', label: 'From base', default: 10, min: 2, max: 16, when: on('convert'), hint: '2, 8, 10 or 16' },
    a: { type: 'text', label: 'a', default: '17', maxLength: 140, mono: true, when: on('modular', 'gcd', 'inverse') },
    b: { type: 'text', label: 'b', default: '5', maxLength: 140, mono: true, when: on('modular', 'gcd') },
    m: { type: 'text', label: 'Modulus m', default: '26', maxLength: 140, mono: true, when: on('modular', 'inverse') },
    op: { type: 'select', label: 'Operation', default: 'add', options: OPERATIONS, when: on('modular') },
    limit: { type: 'number', label: 'Sieve limit', default: 100, min: 2, max: 10000, when: on('primes') },
    n: { type: 'text', label: 'n', default: '97', maxLength: 140, mono: true, when: on('primes'), hint: 'Tested with Miller–Rabin (0 to 2¹²⁸).' },
  },
  validate: workbenchValidate,
  explain: [
    'Every number has one value and many spellings. Base b writes it as digits dᵢ with value Σ dᵢ·bⁱ; converting to binary is repeated division by 2, reading the remainders from the last to the first. Cryptography writes keys and digests in hex because each hex digit is exactly 4 bits and each byte two hex digits.',
    'Modular arithmetic keeps only the remainder after division by m, like a clock with m hours. Addition, subtraction, multiplication and powers work as usual; division by b means multiplying by b⁻¹, the number with b × b⁻¹ ≡ 1 (mod m), and that inverse exists exactly when gcd(b, m) = 1.',
    "Euclid's algorithm finds gcd(a, b) by replacing (a, b) with (b, a mod b) until the remainder is 0. The extended version also tracks s and t with r = s·a + t·b on every row, so the last non-zero row gives Bézout's identity gcd(a, b) = s·a + t·b; when the gcd is 1, s is the inverse of a modulo b.",
    'The sieve of Eratosthenes lists the primes up to a limit by crossing out multiples. For large numbers, Miller–Rabin writes n − 1 = 2^s·d and checks whether a^d mod n reaches 1 or n − 1 under squaring; a base for which it does not is a witness that n is composite. These are teaching implementations: correct, bounded to 2¹²⁸, and not constant-time.',
  ],
  formulas: [
    { title: 'Place value', equation: 'n = Σ dᵢ · baseⁱ' },
    { title: 'Modular inverse', equation: 'b · b⁻¹ ≡ 1 (mod m)  exists ⇔ gcd(b, m) = 1' },
    { title: "Bézout's identity", equation: 'gcd(a, b) = s·a + t·b' },
    { title: 'Miller–Rabin', equation: 'n − 1 = 2^s·d;  n passes base a if a^d ≡ 1 or a^(2^r·d) ≡ −1 (mod n) for some r < s' },
  ],
  run(params) {
    switch (params.panel) {
      case 'convert': return convertPanel(params)
      case 'modular': return modularPanel(params)
      case 'primes': return primesPanel(params)
      case 'gcd': return gcdPanel(params)
      default: return inversePanel(params)
    }
  },
  View: WorkbenchView,
}

/* ------------------------------------------------------------------ number-theory (course 5) */

const NT_PANELS = [
  { value: 'factor', label: 'Factor' },
  { value: 'totient', label: 'Totient' },
  { value: 'modpow', label: 'Modular power' },
  { value: 'fermat', label: 'Fermat test' },
  { value: 'euler', label: "Euler's theorem" },
  { value: 'crt', label: 'CRT' },
]

function powerTable(rows, base, exponent, modulus) {
  return {
    title: `Square-and-multiply for ${signed(base)}^${exponent} mod ${modulus}: one row per bit of ${exponent} = ${exponent.toString(2)} (binary)`,
    columns: ['Bit', 'Square', 'Multiply', 'Value'],
    rows: rows.map(row => [row.bit, row.square, row.multiply ?? '—', row.value]),
  }
}

function powerTrace(rows, base, modulus) {
  return rows.map((row, i) => ({
    title: `Bit ${i + 1} of ${rows.length} = ${row.bit}: square → ${row.square}${row.bit ? `, multiply → ${row.multiply}` : ''}`,
    detail: `${i ? `${rows[i - 1].value}` : '1'}² mod ${modulus} = ${row.square}${row.bit ? `; × ${mod(base, modulus)} mod ${modulus} = ${row.multiply}` : '; the bit is 0, so no multiplication'}. Value ${row.value}.`,
  }))
}

const factorText = (n, factors) => (n === 1n ? '1 (no prime factors)' : formatFactors(factors))

function factorPanel(params) {
  const n = parseInteger(params.n, 'n', { min: 1n })
  const info = factorInfo(n)
  const text = factorText(n, info.factors)
  const prime = info.complete && info.factors.length === 1 && info.factors[0].e === 1
  const findings = []
  let trace = []
  let tried = null
  if (info.trial) {
    const td = trialDivisionTrace(n, info.factors)
    tried = td.tried
    trace = td.steps.map(step => {
      if (step.kind === 'skip') return { title: `Try ${candidateList(step.from, step.to, step.count)}: no divisor`, detail: `${thousands(step.count)} candidate${step.count === 1n ? '' : 's'} tried; none divides ${step.rest}.` }
      if (step.kind === 'divide') return { title: `${step.p} divides ${step.before}`, detail: `${step.before} = ${step.p}${step.e > 1 ? `^${step.e}` : ''} × ${step.after}; continue with ${step.after}.` }
      if (step.kind === 'prime') return { title: `${step.p} is prime`, detail: `No candidate d with d² ≤ ${step.p} divides it: the next candidate ${step.stop} has ${step.stop}² = ${step.stop * step.stop} > ${step.p}.` }
      return { title: 'Done', detail: 'Every factor has been divided out.' }
    })
    findings.push({ tone: 'info', title: `${thousands(tried)} trial division${tried === 1n ? '' : 's'}`, detail: 'Trial division tries 2 and then odd candidates while d² ≤ the remaining cofactor. For a 2048-bit RSA modulus that is about 2¹⁰²³ candidates, which is why RSA moduli are factored, if at all, with the number field sieve, and never at 2048 bits so far.' })
  } else {
    findings.push({ tone: 'info', title: 'Beyond 10¹⁵: trial division to 10⁶, then Pollard’s rho', detail: `The explorer shows a full trial-division trace only for n ≤ ${TRIAL_DIVISION_LIMIT.toLocaleString('en-US')}. Larger inputs are factored by math.js (trial division up to 10⁶ and Pollard's rho with a step budget).` })
    if (!info.complete) findings.push({ tone: 'warn', title: 'A cofactor could not be split within the step budget', detail: 'The last factor listed may be composite. Factoring products of two large primes is exactly the hard problem RSA relies on.' })
  }
  if (prime) findings.unshift({ tone: 'good', title: `${n} is prime` })
  else if (n > 1n) findings.unshift({ tone: 'info', title: `${n} is composite`, detail: `${n} = ${text}` })
  return {
    summary: prime ? `${n} is prime: trial division finds no smaller factor.` : `${n} = ${text}${info.complete ? '.' : ' (the last factor could not be split).'}`,
    metrics: [
      { label: 'Distinct primes', value: info.complete ? info.factors.length : `${info.factors.length - 1} + an unsplit cofactor` },
      { label: info.complete ? 'Largest prime factor' : 'Unsplit cofactor', value: info.factors.at(-1)?.p ?? '—' },
      ...(tried !== null ? [{ label: 'Trial divisions', value: thousands(tried) }] : []),
    ],
    outputs: [{ label: 'Prime factorization', value: `${n} = ${text}` }],
    tables: [{ title: 'Prime factors', columns: ['Prime p', 'Exponent e', 'p^e'], rows: info.factors.map(({ p, e }) => [p, e, p ** BigInt(e)]) }],
    findings,
    trace,
    visual: { panel: 'factor', factors: info.factors.map(({ p, e }) => ({ p: String(p), e })) },
  }
}

function needFactors(n) {
  const info = factorInfo(n)
  if (!info.complete) throw new Error(`${n} could not be factored within the step budget, so φ(${n}) is unknown here.`)
  return info.factors
}

function totientPanel(params) {
  const n = parseInteger(params.n, 'n', { min: 1n })
  const factors = needFactors(n)
  const { phi, rows } = totientFromFactors(factors)
  const product = rows.map(row => (row.e === 1 ? `(${row.p} − 1)` : `${row.p}^${row.e - 1}·(${row.p} − 1)`)).join('') || '1'
  const counted = n <= 10_000n ? totientByCounting(n) : null
  return {
    summary: `φ(${n}) = ${product} = ${phi}.`,
    metrics: [{ label: `φ(${n})`, value: phi }, { label: 'Share of residues coprime to n', value: `${fixed((100 * Number(phi)) / Number(n), 2)}%` }, ...(counted !== null ? [{ label: 'Counted directly', value: counted, tone: counted === phi ? 'good' : 'bad' }] : [])],
    outputs: [{ label: `φ(${n}) from the factorization ${factorText(n, factors)}`, value: `${product} = ${phi}` }],
    tables: [{ title: 'φ of each prime power: φ(p^e) = p^(e−1)·(p − 1)', columns: ['Prime power p^e', 'p^(e−1)·(p − 1)', 'φ(p^e)'], rows: rows.map(row => [`${row.p}${row.e > 1 ? `^${row.e}` : ''}`, row.e === 1 ? `${row.p} − 1` : `${row.p}^${row.e - 1} × (${row.p} − 1)`, row.phi]) }],
    findings: [
      { tone: 'info', title: 'φ needs the factorization', detail: 'For an RSA modulus n = p·q, φ(n) = (p − 1)(q − 1) is as secret as the factors: knowing φ(n) and n reveals p and q.' },
      ...(counted !== null ? [{ tone: counted === phi ? 'good' : 'bad', title: `Counting check: ${counted} numbers in 1…${n} are coprime to ${n}` }] : []),
    ],
    trace: rows.map(row => ({ title: `φ(${row.p}${row.e > 1 ? `^${row.e}` : ''}) = ${row.phi}`, detail: `All ${row.power} residues except the ${row.power / row.p} multiples of ${row.p}: ${row.power} − ${row.power / row.p} = ${row.phi}.` })),
    visual: { panel: 'totient' },
  }
}

function modpowPanel(params) {
  const base = parseInteger(params.base, 'Base'), exponent = parseInteger(params.exponent, 'Exponent', { min: 0n }), modulus = parseInteger(params.modulus, 'Modulus', { min: 2n })
  const sm = squareAndMultiply(base, exponent, modulus)
  const ones = sm.rows.filter(row => row.bit).length
  return {
    summary: `${signed(base)}^${exponent} mod ${modulus} = ${sm.value} after ${sm.rows.length} squarings and ${ones} multiplications.`,
    metrics: [{ label: 'Result', value: sm.value }, { label: 'Exponent bits', value: sm.rows.length }, { label: 'Multiplications (squarings + multiplies)', value: sm.multiplications }],
    outputs: [{ label: `${signed(base)}^${exponent} mod ${modulus}`, value: sm.value }, { label: `Exponent ${exponent} in binary`, value: sm.bits }],
    tables: [powerTable(sm.rows, base, exponent, modulus)],
    findings: [{ tone: 'info', title: `${sm.rows.length} squarings instead of ${exponent > 1_000_000n ? 'astronomically many' : thousands(exponent)} multiplications`, detail: 'Square-and-multiply reads the exponent bit by bit: square for every bit, multiply by the base for every 1 bit, and reduce mod m each time. Real implementations also make the sequence independent of the secret bits (constant time); this teaching version does not.' }],
    trace: powerTrace(sm.rows, base, modulus),
    visual: { panel: 'modpow', rows: sm.rows.map(row => ({ bit: row.bit, value: String(row.value) })) },
  }
}

function fermatPanel(params) {
  const n = parseInteger(params.n, 'n', { min: 3n }), a = parseInteger(params.base, 'Base')
  const test = fermatTest(a, n)
  const info = factorInfo(n)
  const carmichael = info.complete ? korselt(n, info.factors) : null
  const survey = fermatSurvey(n, 30n)
  const composite = !test.prime
  const findings = []
  if (!test.probablyPrime) findings.push({ tone: 'good', title: `${a}^${n - 1n} mod ${n} = ${test.value} ≠ 1: ${n} is composite`, detail: `Base ${a} is a Fermat witness${test.gcd !== 1n ? `; it shares the factor ${test.gcd} with ${n}` : ''}. A prime p always gives a^(p−1) ≡ 1 for a not divisible by p.` })
  else if (composite) findings.push({ tone: 'bad', title: `Fermat liar: ${n} = ${factorText(n, info.factors)} passes with base ${a}`, detail: `${a}^${n - 1n} ≡ 1 (mod ${n}) although ${n} is composite, so the test reports "probably prime".` })
  else findings.push({ tone: 'good', title: `${n} passes and is prime`, detail: 'Fermat’s little theorem guarantees a^(n−1) ≡ 1 for a prime n; passing alone is not a proof, but here the factorization confirms it.' })
  if (carmichael?.carmichael) findings.push({ tone: 'bad', title: `${n} is a Carmichael number`, detail: `${n} is squarefree and p − 1 divides n − 1 = ${n - 1n} for every prime factor p (Korselt's criterion), so every base coprime to ${n} is a liar. Only bases sharing a factor expose it; Miller–Rabin does not have this blind spot.` })
  const liars = survey.filter(row => row.verdict === 'liar').length
  const tables = [powerTable(test.rows, a, n - 1n, n)]
  if (carmichael && carmichael.composite) tables.push({ title: `Korselt's criterion for ${n}: squarefree ${carmichael.squarefree ? 'yes' : 'no'}, and p − 1 must divide n − 1 = ${n - 1n}`, columns: ['Prime p', 'Exponent', 'p − 1', 'p − 1 divides n − 1'], rows: carmichael.rows.map(row => [row.p, row.e, row.pMinus1, row.divides ? 'yes' : 'no']) })
  tables.push({ title: `Fermat test with every base 2–${survey.length + 1}: ${liars} liar${liars === 1 ? '' : 's'}`, columns: ['Base a', `a^${n - 1n} mod ${n}`, 'gcd(a, n)', 'Verdict'], rows: survey.map(row => [row.base, row.value, row.gcd, row.verdict === 'witness' ? 'composite (witness)' : row.verdict === 'liar' ? 'probably prime (liar)' : 'probably prime']) })
  return {
    summary: `Fermat test: ${a}^${n - 1n} mod ${n} = ${test.value}, so ${test.probablyPrime ? `${n} is "probably prime"` : `${n} is composite`}${test.probablyPrime && composite ? `, although ${n} = ${factorText(n, info.factors)}` : ''}.`,
    metrics: [
      { label: `${a}^(n−1) mod n`, value: test.value, tone: test.probablyPrime && composite ? 'bad' : 'good' },
      { label: 'Fermat verdict', value: test.probablyPrime ? 'probably prime' : 'composite' },
      { label: 'Actually', value: composite ? 'composite' : 'prime' },
      { label: 'gcd(Base, n)', value: test.gcd },
    ],
    outputs: [{ label: `${a}^${n - 1n} mod ${n}`, value: test.value }, { label: 'Fermat verdict', value: test.probablyPrime ? `probably prime${composite ? ' (wrong: a Fermat liar)' : ''}` : `composite (base ${a} is a witness)`, tone: test.probablyPrime && composite ? 'bad' : 'good' }],
    tables,
    findings,
    trace: powerTrace(test.rows, a, n),
    visual: { panel: 'fermat', rows: test.rows.map(row => ({ bit: row.bit, value: String(row.value) })) },
  }
}

function eulerPanel(params) {
  const n = parseInteger(params.n, 'n', { min: 2n }), a = parseInteger(params.base, 'Base')
  const factors = needFactors(n)
  const { phi } = totientFromFactors(factors)
  const e = eulerTheorem(a, n, phi)
  if (!e.applies) {
    return {
      summary: `Euler's theorem does not apply: gcd(${signed(a)}, ${n}) = ${e.gcd} ≠ 1.`,
      metrics: [{ label: 'gcd(Base, n)', value: e.gcd, tone: 'bad' }, { label: `φ(${n})`, value: phi }],
      outputs: [{ label: 'Inverse', value: `No inverse because gcd(${signed(a)}, ${n}) = ${e.gcd} ≠ 1`, tone: 'bad' }],
      findings: [{ tone: 'bad', title: "Euler's theorem needs gcd(a, n) = 1", detail: `${signed(a)} and ${n} share the factor ${e.gcd}, so no power of ${signed(a)} is 1 modulo ${n} and there is no inverse.` }],
      visual: { panel: 'euler' },
    }
  }
  const ra = mod(a, n)
  return {
    summary: `${signed(a)}^${phi} ≡ ${e.power} (mod ${n}) and ${signed(a)}⁻¹ ≡ ${signed(a)}^${phi - 1n} ≡ ${e.inverse} (mod ${n}).`,
    metrics: [{ label: `φ(${n})`, value: phi }, { label: `a^φ(n) mod n`, value: e.power, tone: e.power === 1n ? 'good' : 'bad' }, { label: 'Inverse a^(φ(n)−1) mod n', value: e.inverse }, { label: 'Extended Euclid agrees', value: e.euclid === e.inverse ? 'yes' : 'no', tone: e.euclid === e.inverse ? 'good' : 'bad' }],
    outputs: [
      { label: `${signed(a)}^φ(${n}) = ${signed(a)}^${phi} mod ${n}`, value: e.power },
      { label: `Inverse: ${signed(a)}^${phi - 1n} mod ${n}`, value: e.inverse },
      { label: 'Check', value: `${ra} × ${e.inverse} = ${ra * e.inverse} = ${(ra * e.inverse) / n} × ${n} + ${e.check}` },
    ],
    tables: [powerTable(e.rows, a, phi - 1n, n)],
    findings: [{ tone: 'info', title: "Euler's theorem: a^φ(n) ≡ 1 (mod n) when gcd(a, n) = 1", detail: `Multiplying by a permutes the φ(${n}) residues coprime to ${n}, so a^φ(n) ≡ 1, and a^(φ(n)−1) is the inverse. Computing φ needs the factorization (${factorText(n, factors)}); the extended Euclidean algorithm does not, which is why implementations use it.` }],
    trace: powerTrace(e.rows, a, n),
    visual: { panel: 'euler', rows: e.rows.map(row => ({ bit: row.bit, value: String(row.value) })) },
  }
}

function crtPanel(params) {
  const residues = parseList(params.residues, 'Residues'), moduli = parseList(params.moduli, 'Moduli')
  const r = crtSolve(residues, moduli)
  if (r.error) {
    return { summary: `No CRT solution computed: ${r.error}`, findings: [{ tone: 'bad', title: 'The CRT needs pairwise coprime moduli', detail: r.error }], visual: { panel: 'crt' } }
  }
  const system = r.checks.map(check => `x ≡ ${check.residue} (mod ${check.m})`).join(', ')
  return {
    summary: `${system} ⇒ x ≡ ${r.x} (mod ${r.modulus}).`,
    metrics: [{ label: 'x', value: r.x }, { label: 'M = product of the moduli', value: r.modulus }, { label: 'Congruences', value: r.checks.length }],
    outputs: [{ label: 'Solution', value: `x ≡ ${r.x} (mod ${r.modulus})` }, { label: 'All solutions', value: `x = ${r.x} + k × ${r.modulus}` }],
    tables: [
      { title: 'CRT construction: x = Σ rᵢ·Mᵢ·yᵢ mod M with Mᵢ = M / mᵢ and yᵢ = Mᵢ⁻¹ mod mᵢ', columns: ['i', 'rᵢ', 'mᵢ', 'Mᵢ', 'yᵢ', 'rᵢ·Mᵢ·yᵢ'], rows: r.steps.map((step, i) => [i + 1, step.residue, step.modulus, step.Mi, step.inverse, step.term]) },
      { title: 'Check', columns: ['mᵢ', 'x mod mᵢ', 'rᵢ', 'OK'], rows: r.checks.map(check => [check.m, check.value, check.residue, check.ok ? 'yes' : 'no']) },
    ],
    findings: [{ tone: 'info', title: 'One residue per modulus fixes x modulo the product', detail: 'RSA implementations use the CRT to decrypt modulo p and q separately (about four times faster) and combine the results.' }],
    trace: [
      { title: `M = ${moduli.join(' × ')} = ${r.modulus}` },
      ...r.steps.map((step, i) => ({ title: `Congruence ${i + 1}: M${i + 1} = ${step.Mi}, y${i + 1} = ${step.inverse}`, detail: `M${i + 1} = ${r.modulus} / ${step.modulus} = ${step.Mi}; ${step.Mi} × ${step.inverse} ≡ 1 (mod ${step.modulus}); term ${step.residue} × ${step.Mi} × ${step.inverse} = ${step.term}.` })),
      { title: `x = ${r.steps.map(step => step.term).join(' + ')} mod ${r.modulus} = ${r.x}` },
    ],
    visual: { panel: 'crt' },
  }
}

function numberTheoryValidate(params) {
  try {
    switch (params.panel) {
      case 'factor':
      case 'totient': parseInteger(params.n, 'n', { min: 1n }); break
      case 'modpow': parseInteger(params.base, 'Base'); parseInteger(params.exponent, 'Exponent', { min: 0n }); parseInteger(params.modulus, 'Modulus', { min: 2n }); break
      case 'fermat': {
        const n = parseInteger(params.n, 'n', { min: 3n }), a = parseInteger(params.base, 'Base')
        if (a < 1n || a > n - 1n) return `For the Fermat test choose a Base from 1 to n − 1 = ${n - 1n}.`
        break
      }
      case 'euler': parseInteger(params.n, 'n', { min: 2n }); parseInteger(params.base, 'Base'); break
      default: {
        const residues = parseList(params.residues, 'Residues'), moduli = parseList(params.moduli, 'Moduli')
        if ([...residues, ...moduli].some(value => value > MAX_VALUE || value < -MAX_VALUE)) return 'Residues and Moduli must be between −2¹²⁸ and 2¹²⁸.'
        if (residues.length !== moduli.length) return `Give one residue per modulus (${residues.length} residues, ${moduli.length} moduli).`
      }
    }
  } catch (error) {
    return error.message
  }
  return null
}

function BitStrip({ rows, step }) {
  const { t } = useI18n()
  if (!rows?.length) return null
  return <div className="cl-visual" role="group" aria-label={t('Exponent bits and the running value after each bit')}>
    <div className="cl-chars">{rows.slice(0, 160).map((row, i) => <span key={i} className={`cl-char ${step === i ? 'is-current' : ''}`}>
      <strong>{row.bit}</strong><small>{row.bit ? t('square, multiply') : t('square')}</small><span>{row.value}</span>
    </span>)}</div>
  </div>
}

function NumberTheoryView({ result, step }) {
  const { t } = useI18n()
  const visual = result.visual
  if (visual?.rows) return <BitStrip rows={visual.rows} step={step} />
  if (visual?.panel === 'factor' && visual.factors?.length) {
    return <div className="cl-visual" role="group" aria-label={t('Prime factors')}><div className="cl-chars">{visual.factors.map(item => <span key={item.p} className="cl-char"><strong>{item.p}</strong><small>{t('exponent {e}', { e: item.e })}</small></span>)}</div></div>
  }
  return null
}

const numberTheory = {
  params: {
    panel: { type: 'tabs', label: 'Panel', default: 'factor', options: NT_PANELS },
    n: { type: 'text', label: 'n', default: '3120', maxLength: 140, mono: true, when: on('factor', 'totient', 'fermat', 'euler'), hint: 'A whole number up to 2¹²⁸; full trial-division trace up to 10¹⁵.' },
    base: { type: 'text', label: 'Base', default: '7', maxLength: 140, mono: true, when: on('modpow', 'fermat', 'euler') },
    exponent: { type: 'text', label: 'Exponent', default: '560', maxLength: 140, mono: true, when: on('modpow') },
    modulus: { type: 'text', label: 'Modulus', default: '561', maxLength: 140, mono: true, when: on('modpow') },
    residues: { type: 'text', label: 'Residues', default: '2,3,2', maxLength: 400, mono: true, when: on('crt'), hint: 'Up to 8 whole numbers, comma-separated' },
    moduli: { type: 'text', label: 'Moduli', default: '3,5,7', maxLength: 400, mono: true, when: on('crt'), hint: 'Pairwise coprime, at least 2 each' },
  },
  validate: numberTheoryValidate,
  explain: [
    'Every integer above 1 factors uniquely into primes. Trial division tries 2, 3, 5, 7, … while d² is at most the remaining cofactor; it is instant for small numbers and hopeless for an RSA modulus, whose security rests on factoring being hard.',
    "Euler's totient φ(n) counts the numbers 1 … n coprime to n. For a prime p every number 1 … p − 1 qualifies, so each prime contributes p − 1; for a prime power p^e the multiples of p drop out, leaving p^(e−1)·(p − 1); and φ multiplies over coprime factors. So φ is easy with the factorization and, for RSA moduli, infeasible without it.",
    "Fermat's little theorem says a^(p−1) ≡ 1 (mod p) for a prime p and any a it does not divide. The Fermat test checks this for one base: a result other than 1 proves n composite, but composite numbers can pass. Carmichael numbers such as 561 = 3 × 11 × 17 pass for every base coprime to them, which is why real primality tests use Miller–Rabin. Euler's theorem generalizes the fact to a^φ(n) ≡ 1 (mod n), so a^(φ(n)−1) is the inverse of a.",
    'Modular powers are computed by square-and-multiply: one squaring per exponent bit and one extra multiplication per 1 bit, reducing modulo n each time. The Chinese remainder theorem combines congruences modulo pairwise coprime moduli into one solution modulo their product; RSA uses it to decrypt about four times faster.',
  ],
  formulas: [
    { title: 'Totient', equation: 'φ(n) = Π p^(e−1)·(p − 1)  for n = Π p^e' },
    { title: "Fermat's little theorem", equation: 'a^(p−1) ≡ 1 (mod p)  for prime p ∤ a' },
    { title: "Euler's theorem", equation: 'a^φ(n) ≡ 1 (mod n)  and  a⁻¹ ≡ a^(φ(n)−1)  when gcd(a, n) = 1' },
    { title: 'Korselt (Carmichael numbers)', equation: 'n composite, squarefree, and (p − 1) | (n − 1) for every prime p | n' },
    { title: 'CRT', equation: 'x = Σ rᵢ·Mᵢ·(Mᵢ⁻¹ mod mᵢ) mod M,  M = Π mᵢ,  Mᵢ = M / mᵢ' },
  ],
  run(params) {
    switch (params.panel) {
      case 'factor': return factorPanel(params)
      case 'totient': return totientPanel(params)
      case 'modpow': return modpowPanel(params)
      case 'fermat': return fermatPanel(params)
      case 'euler': return eulerPanel(params)
      default: return crtPanel(params)
    }
  },
  View: NumberTheoryView,
}

/* ------------------------------------------------------------------ randomness (course 6) */

const GENERATOR_OPTIONS = [
  { value: 'lcg', label: 'LCG (linear congruential)' },
  { value: 'time-seeded', label: 'Time-seeded LCG (clock seed)' },
  { value: 'middle-square', label: 'Middle-square (von Neumann)' },
  { value: 'xorshift', label: 'Xorshift32' },
  { value: 'csprng', label: 'CSPRNG (crypto.getRandomValues)' },
]
const usesLcg = params => params.generator === 'lcg' || params.generator === 'time-seeded'
const MAX_LCG = 2 ** 48

function settingsOf(params) {
  return { generator: params.generator, seed: params.seed, samples: params.samples, lcgA: params.lcgA, lcgC: params.lcgC, lcgM: params.lcgM, clockStart: params.clockStart, clockWindow: params.clockWindow }
}

function predictSection(params, settings, data, ctx) {
  let observed, actual
  if (params.generator === 'csprng') {
    observed = wordsFromBytes(data.bytes.subarray(data.bytes.length - 4)).at(-1) ?? 0n
    actual = wordsFromBytes(ctx.randomBytes(20))
  } else {
    observed = data.values.at(-1)
    actual = generatorOutputs(settings, params.samples + 5).values.slice(params.samples)
  }
  const predicted = predictNext(settings, observed, 5)
  const matches = predicted.filter((value, i) => value === actual[i]).length
  const csprng = params.generator === 'csprng'
  return {
    metric: { label: 'Correct predictions', value: `${matches} of 5`, tone: matches === 5 ? 'bad' : 'good' },
    outputs: [{ label: csprng ? 'Observed output (last 32-bit word)' : `Observed output X${params.samples}`, value: observed }, { label: 'Predicted next five', value: predicted.join(', ') }, { label: 'Actual next five', value: actual.join(', '), tone: matches === 5 ? 'bad' : 'good' }],
    table: { title: csprng ? 'Prediction attempt with the LCG formula against fresh CSPRNG words' : 'Prediction from one observed output (the output is the whole state)', columns: ['Output', 'Predicted', 'Actual', 'Match'], rows: predicted.map((value, i) => [csprng ? `word ${i + 1}` : `X${params.samples + i + 1}`, value, actual[i], value === actual[i] ? 'yes' : 'no']) },
    finding: csprng
      ? { tone: 'good', title: `Prediction failed: ${matches} of 5`, detail: 'A CSPRNG never reveals its internal state (hundreds of bits, reseeded from the operating system), so no formula applied to past outputs predicts the next ones; guessing a 32-bit word succeeds with probability 2⁻³².' }
      : { tone: 'bad', title: `Predicted ${matches} of 5 outputs exactly`, detail: `This generator outputs its entire state, so one observed value plus the public algorithm${usesLcg(params) ? ` (a = ${params.lcgA}, c = ${params.lcgC}, m = ${params.lcgM})` : ''} gives every later output. Keys, nonces or tokens drawn from it are known to anyone who sees one output.` },
  }
}

async function recoverSection(params, settings, data, ctx) {
  const first = data.values.slice(0, 2)
  if (params.generator === 'csprng') {
    return { outputs: [], finding: { tone: 'good', title: 'No seed to recover', detail: 'The CSPRNG is seeded by the operating system with at least 256 bits of entropy and reseeds itself; searching 2²⁵⁶ states is infeasible.' } }
  }
  if (params.generator === 'time-seeded') {
    const found = await recoverClockSeed(settings, first, { pause: ctx.pause })
    if (found.seed === null) return { outputs: [{ label: 'Recovered clock seed', value: 'not found in the window' }], metric: { label: 'Candidates tried', value: thousands(found.tried) }, finding: { tone: 'warn', title: 'Seed not in the window', detail: 'Widen the search window or move its start.' } }
    const replay = generatorOutputs({ ...settings, generator: 'lcg', seed: found.seed }, params.samples).values
    const same = replay.every((value, i) => value === data.values[i])
    return {
      outputs: [{ label: 'Recovered clock seed', value: `${found.seed} (${new Date(found.seed * 1000).toISOString().replace('.000Z', 'Z')})`, tone: 'bad' }, { label: 'Replay with the recovered seed', value: same ? `reproduces all ${thousands(params.samples)} outputs` : 'does not reproduce the outputs' }],
      metric: { label: 'Candidates tried', value: `${thousands(found.tried)} of ${thousands(params.clockWindow)}`, tone: 'bad' },
      finding: { tone: 'bad', title: `Seed recovered after ${thousands(found.tried)} guesses`, detail: `A timestamp known to within ${thousands(params.clockWindow)} seconds has only ${thousands(params.clockWindow)} possible values (about ${Math.log2(params.clockWindow).toFixed(1)} bits). Two outputs identify the right second; seeds must come from the operating system's CSPRNG.` },
    }
  }
  const recovered = recoverSeed(settings, first)
  const state = data.state
  const methods = { inverse: 'X₀ = a⁻¹·(X₁ − c) mod m', invert: 'undo the three xorshift steps of X₁', 'brute-force': 'try all 10,000 four-digit seeds' }
  if (!recovered.seeds.length) return { outputs: [{ label: 'Recovered seed', value: recovered.gcd ? `none: a has no inverse mod m (gcd = ${recovered.gcd})` : 'none found' }], finding: { tone: 'warn', title: 'No seed recovered', detail: 'With gcd(a, m) ≠ 1 several seeds give the same output; an attacker still predicts every later output.' } }
  return {
    outputs: [{ label: `Recovered seed (${methods[recovered.method]})`, value: recovered.seeds.join(', '), tone: 'bad' }, { label: 'Actual initial state X₀', value: state }],
    metric: { label: 'Work', value: recovered.method === 'brute-force' ? `${thousands(recovered.tried)} seeds tried` : 'one calculation', tone: 'bad' },
    finding: { tone: 'bad', title: recovered.seeds.includes(state) ? 'Seed recovered' : 'Seed candidates found', detail: recovered.method === 'brute-force' ? `${recovered.seeds.length} of the 10,000 possible seeds produce the first two outputs.` : 'The step function is invertible, so the first output reveals the seed directly.' },
  }
}

function randomnessValidate(params) {
  if (usesLcg(params)) {
    if (params.lcgA >= params.lcgM) return 'LCG multiplier a must be smaller than LCG modulus m.'
    if (params.lcgC >= params.lcgM) return 'LCG increment c must be smaller than LCG modulus m.'
  }
  return null
}

async function randomnessRun(params, ctx) {
  const settings = settingsOf(params)
  const data = draw(settings, ctx.randomBytes)
  const stats = statistics(data.bytes)
  const csprng = params.generator === 'csprng'
  const name = GENERATOR_OPTIONS.find(item => item.value === params.generator).label
  const alternating = !csprng && data.lowBits.length > 4 && data.lowBits.every((bit, i) => i === 0 || bit !== data.lowBits[i - 1])
  const metrics = [
    { label: 'Entropy estimate', value: fixed(stats.entropy, 3), unit: 'bits per byte', tone: stats.entropy < 7 ? 'bad' : undefined },
    { label: 'χ² against uniform (16 bins)', value: fixed(stats.chiSquared, 1), tone: stats.chiSquared > CHI2_16_BINS.p001 ? 'bad' : undefined },
    { label: 'Longest run of equal bits', value: stats.longestRun, unit: `expected ≈ ${Math.round(stats.expectedLongestRun)}` },
    { label: 'Repeat / cycle', value: csprng ? 'not applicable' : data.cycle ? `period ${thousands(data.cycle.period)}` : `none in ${thousands(params.samples)}`, tone: data.cycle ? 'bad' : undefined },
  ]
  const outputs = [
    { label: csprng ? 'First bytes' : 'First outputs X₁, X₂, …', value: csprng ? bytesToHex(data.bytes.subarray(0, 24)).match(/../g).join(' ') : data.values.slice(0, 10).join(', ') },
    { label: csprng ? 'Lowest bit of the first bytes' : 'Lowest bit of X₀, X₁, X₂, …', value: data.lowBits.slice(0, 32).join(' ') },
  ]
  if (!csprng) outputs.push({ label: 'First bytes (top 8 bits of each output)', value: bytesToHex(data.bytes.subarray(0, 24)).match(/../g).join(' ') })
  const findings = []
  if (csprng) findings.push({ tone: 'good', title: 'Unpredictable and not reproducible', detail: 'crypto.getRandomValues draws from the operating system CSPRNG (seeded from hardware entropy, SP 800-90A/B/C style). Run again and every value changes; the output is never saved, only the settings.' })
  else if (stats.entropy >= 7.5 && stats.chiSquared <= CHI2_16_BINS.p001) findings.push({ tone: 'bad', title: 'Good-looking statistics, fully predictable', detail: 'Histograms, entropy estimates and χ² measure how the output looks, not whether it can be predicted. Press Predict next outputs and Recover the seed.' })
  else findings.push({ tone: 'bad', title: 'Poor statistics and fully predictable', detail: 'Even the statistical tests reject this output; and since the output is the generator state, Predict next outputs and Recover the seed succeed as well.' })
  if (alternating) findings.push({ tone: 'bad', title: 'The lowest bit alternates 0, 1, 0, 1', detail: `With a power-of-two modulus and odd a and c, the lowest bit has period 2 and the lowest k bits period 2^k: low bits of an LCG are not random at all.` })
  if (data.cycle) findings.push({ tone: 'bad', title: `Repeats after ${thousands(data.cycle.period)} output${data.cycle.period === 1 ? '' : 's'}`, detail: `Output ${data.cycle.start + data.cycle.period + 1} equals output ${data.cycle.start + 1}; because the output is the state, the sequence cycles from there.${params.generator === 'middle-square' ? ' Middle-square collapses into short cycles or sticks at 0.' : ''}` })
  if (params.generator === 'time-seeded') findings.push({ tone: 'warn', title: 'The seed is a timestamp', detail: `It lies somewhere in a ${thousands(params.clockWindow)}-second window starting at ${params.clockStart}. Press Recover the seed to search it.` })
  if (stats.entropy < 7) findings.push({ tone: 'warn', title: `Only ${stats.entropy.toFixed(2)} bits of entropy per byte`, detail: `${stats.distinctBytes} distinct byte values appear; a uniform source would use nearly all 256.` })
  const tables = []
  let summaryExtra = ''
  if (ctx.action === 'predict') {
    const p = predictSection(params, settings, data, ctx)
    metrics.unshift(p.metric); outputs.push(...p.outputs); tables.push(p.table); findings.unshift(p.finding)
    summaryExtra = ` Prediction: ${p.metric.value} correct.`
  }
  if (ctx.action === 'recover') {
    const r = await recoverSection(params, settings, data, ctx)
    if (r.metric) metrics.unshift(r.metric)
    outputs.push(...r.outputs); findings.unshift(r.finding)
    summaryExtra = ` ${r.finding.title}.`
  }
  let trace = []
  if (!csprng) {
    const hidden = params.generator === 'time-seeded'
    const start = hidden ? 1 : 0
    trace = data.values.slice(start, 12).map((value, k) => {
      const i = k + start
      const previous = i === 0 ? data.state : data.values[i - 1]
      return { title: `X${i + 1} = ${value}`, detail: explainStep(settings, previous, value) }
    })
    if (hidden) trace.unshift({ title: `X1 = ${data.values[0]}`, detail: 'Computed from the hidden clock seed X₀ (press Recover the seed to find it).' })
  }
  const pairs = []
  for (let i = 0; i + 1 < data.bytes.length && pairs.length < 1024; i += 2) pairs.push([data.bytes[i], data.bytes[i + 1]])
  return {
    summary: `${name}: ${thousands(params.samples)} samples, entropy ${stats.entropy.toFixed(3)} bits per byte, χ² ${stats.chiSquared.toFixed(1)} (16 bins).${summaryExtra}`,
    labels: csprng ? ['standard'] : ['toy'],
    metrics,
    outputs,
    bars: { title: 'Byte histogram (16 bins) with the uniform expectation as the reference line', items: stats.histogram.map((count, i) => ({ label: `${(i * 16).toString(16)}`, value: count })), unit: 'bytes', reference: stats.histogram.map(() => ({ value: stats.expectedPerBin })), referenceLabel: 'Uniform expectation' },
    tables,
    findings,
    trace,
    visual: { lowBits: data.lowBits, pairs, generator: params.generator },
  }
}

function RandomnessView({ result }) {
  const { t } = useI18n()
  const visual = result.visual
  if (!visual?.pairs) return null
  const distinct = new Set(visual.pairs.map(([x, y]) => x * 256 + y)).size
  return <div className="cl-visual" style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
    <figure style={{ flex: '1 1 220px', maxWidth: 320 }}>
      <svg className="cl-svg" viewBox="0 0 256 256" role="img" aria-label={t('Scatter plot of {count} successive byte pairs with {distinct} distinct points', { count: visual.pairs.length, distinct })}>
        <rect x="0" y="0" width="256" height="256" fill="none" stroke="var(--wb-border-strong)" />
        {visual.pairs.map(([x, y], i) => <rect key={i} x={x} y={255 - y} width="2" height="2" fill="var(--wb-accent)" />)}
      </svg>
      <figcaption className="cl-hint">{t('Successive byte pairs (bᵢ, bᵢ₊₁): {distinct} distinct points of {count}. Structure or few points means predictable output.', { distinct, count: visual.pairs.length })}</figcaption>
    </figure>
    <figure style={{ flex: '1 1 220px' }}>
      <div role="img" aria-label={t('Lowest bits: {bits}', { bits: visual.lowBits.join('') })} style={{ display: 'grid', gridTemplateColumns: 'repeat(16, minmax(0, 1fr))', gap: 2, maxWidth: 320 }}>
        {visual.lowBits.map((bit, i) => <span key={i} aria-hidden="true" className="cl-mono" style={{ textAlign: 'center', fontSize: 11, borderRadius: 3, background: bit ? 'var(--wb-accent-soft)' : 'transparent', border: '1px solid var(--wb-border)' }}>{bit}</span>)}
      </div>
      <figcaption className="cl-hint">{t(visual.generator === 'csprng' ? 'Lowest bit of the first 64 bytes' : 'Lowest bit of X₀ … X₆₃ (a regular pattern is a red flag)')}</figcaption>
    </figure>
  </div>
}

const randomness = {
  params: {
    generator: { type: 'select', label: 'Generator', default: 'lcg', options: GENERATOR_OPTIONS },
    seed: { type: 'number', label: 'Seed', default: 42, min: 0, max: 4294967295, when: params => params.generator !== 'csprng', hint: 'Middle-square uses seed mod 10,000; the clock seed uses seed mod the window.' },
    samples: { type: 'number', label: 'Samples', default: 4096, min: 16, max: 65536 },
    lcgA: { type: 'number', label: 'LCG multiplier a', default: 1103515245, min: 1, max: MAX_LCG, when: usesLcg },
    lcgC: { type: 'number', label: 'LCG increment c', default: 12345, min: 0, max: MAX_LCG, when: usesLcg },
    lcgM: { type: 'number', label: 'LCG modulus m', default: 2147483648, min: 2, max: MAX_LCG, when: usesLcg },
    clockStart: { type: 'number', label: 'Clock window start (Unix time)', default: 1767225600, min: 0, max: 4294967295, when: params => params.generator === 'time-seeded', hint: '1767225600 = 2026-01-01 00:00:00 UTC' },
    clockWindow: { type: 'number', label: 'Clock window (seconds)', default: 3600, min: 1, max: 86400, when: params => params.generator === 'time-seeded', hint: 'The attacker searches every second of this window (at most one day).' },
  },
  actions: [{ id: 'predict', label: 'Predict next outputs' }, { id: 'recover', label: 'Recover the seed' }],
  validate: randomnessValidate,
  explain: [
    'A pseudorandom generator expands a seed into a long sequence. Statistical tests (histograms, entropy estimates, χ², runs) only check that the output looks uniform; cryptography needs more: nobody who sees some outputs may predict the next ones or recover the seed.',
    'A linear congruential generator computes X_(n+1) = (a·X_n + c) mod m and outputs X_(n+1) itself, so one output is the complete state: anyone who knows a, c and m predicts every later value. With m a power of two its low bits are periodic (the lowest bit alternates). Middle-square falls into short cycles; xorshift32 is fast and statistically better but just as predictable, and its step can be inverted to recover the seed.',
    'Seeding with the clock is a classic failure: if the time is known to within an hour there are only 3,600 possible seeds, and two outputs identify the right one by brute force. Real keys, nonces and tokens come from the operating system CSPRNG through crypto.getRandomValues (or getrandom, /dev/urandom), built on designs such as those in NIST SP 800-90A/B/C. Its output cannot be reproduced, so this lab never saves it.',
  ],
  formulas: [
    { title: 'LCG', equation: 'X_(n+1) = (a·X_n + c) mod m,  X₀ = seed' },
    { title: 'Seed from one LCG output', equation: 'X₀ = a⁻¹·(X₁ − c) mod m  (gcd(a, m) = 1)' },
    { title: 'Shannon entropy', equation: 'H = −Σ p(b)·log₂ p(b)  (at most 8 bits per byte)' },
    { title: 'χ² against uniform', equation: 'χ² = Σ (Oᵢ − E)² / E,  E = N / 16; above 37.7 is suspicious at p = 0.001 (15 degrees of freedom)' },
  ],
  run: randomnessRun,
  View: RandomnessView,
}

export const TOOLS = { workbench, 'number-theory': numberTheory, randomness }
