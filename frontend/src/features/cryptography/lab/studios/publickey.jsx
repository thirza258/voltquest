/**
 * Studio D — Public-Key Studio: rsa (course 11), signatures (course 12), elliptic-curves (course 17).
 * Tool interface and result shape: docs/CRYPTOGRAPHY.md §6.1. Toy RSA and toy curves use teaching
 * values; real keys (RSA-OAEP, Ed25519, ECDSA P-256, X25519, P-256 ECDH) come from Web Crypto per run,
 * with non-extractable private keys that never enter parameters, results or storage.
 */
import { useState } from 'react'
import { useI18n } from '../../../../i18n/index.jsx'
import { bytesToHex, utf8 } from '../../../../engine/cryptography/bytes.js'
import { bitLength, toBigInt } from '../../../../engine/cryptography/math.js'
import {
  TOY_SIGNING_KEYS, checkRsaInputs, decrypt, decryptCrt, dictionaryAttack, encrypt, generateRsaPrimes, malleate, rsaKey, rsaOaepRun,
  smallExponentAttack, toySign, toyVerify,
} from '../../../../engine/cryptography/rsa.js'
import {
  SIGNATURE_ALGORITHMS, addPoints, curveError, ecdhRun, enumeratePoints, formatPoint, orderDistribution, pointError, pointOrder, realAdd,
  realRoots, rhs, samePoint, scalarMultiply, signBytes, signingKeyPair, subgroup, toyEcdh, verifyBytes,
} from '../../../../engine/cryptography/ecc.js'

const DIGITS = /^\d+$/
const short = (hex, bytes = 16) => (hex.length > 2 * bytes ? `${hex.slice(0, 2 * bytes)}…` : hex)
const compact = value => {
  const text = String(value)
  return text.length > 12 ? `${text.slice(0, 5)}…${text.slice(-4)}` : text
}

/** Runs an engine generator to the end, pausing between chunks so the page can paint. */
async function drive(generator, ctx) {
  let next = generator.next()
  while (!next.done) {
    await ctx.pause()
    next = generator.next()
  }
  return next.value
}

/** Square-and-multiply steps as trace entries (title + detail). */
function powerTrace(steps, { name, base, exponent, modulus, limit = 64 }) {
  const bits = exponent.toString(2)
  const shown = steps.slice(0, limit).map((step, i) => {
    const previous = i === 0 ? 1n : steps[i - 1].value
    return {
      title: `${name}: bit ${i + 1} of ${bits.length} is ${step.bit}`,
      detail: `Square: ${previous}² mod ${modulus} = ${step.squared}.${step.bit ? ` Multiply: ${step.squared} · ${base} mod ${modulus} = ${step.value}.` : ' Bit 0: no multiply.'}`,
    }
  })
  if (steps.length > limit) shown.push({ title: `${name}: ${steps.length - limit} more bits`, detail: `The remaining bits follow the same rule; the result is ${steps.at(-1).value}.` })
  return shown
}

function powerTable(steps, { title, base, limit = 64 }) {
  return { title: steps.length > limit ? `${title} (first ${limit} of ${steps.length} bits)` : title, columns: ['Bit', 'After squaring', `Multiply by ${compact(base)}?`, 'Value'], rows: steps.slice(0, limit).map(step => [step.bit, step.squared, step.bit ? 'yes' : 'no', step.value]) }
}

/** Exponent bits with the running value under each bit; the current Step is highlighted. */
function BitLadder({ ladder, step }) {
  const { t } = useI18n()
  const current = step !== null && step >= ladder.offset && step < ladder.offset + ladder.steps.length ? step - ladder.offset : null
  return <div className="cl-visual" role="group" aria-label={t('Square-and-multiply for {name}: exponent bits {bits}, result {value}', { name: ladder.name, bits: ladder.bits, value: ladder.result })}>
    <p className="cl-hint">{t(ladder.caption)}</p>
    <div className="cl-chars">{ladder.steps.map((item, index) => <span key={index} className={`cl-char ${current === index ? 'is-current' : ''}`}>
      <span>{item.bit}</span><small>{item.bit ? t('square, multiply') : t('square')}</small><strong>{compact(item.value)}</strong>
    </span>)}</div>
    {ladder.truncated && <p className="cl-hint">{t('Showing the first {count} bits.', { count: ladder.steps.length })}</p>}
  </div>
}

function RsaView({ result, params, step, lab }) {
  const { t } = useI18n()
  const visual = result.visual
  if (!visual) return null
  return <>
    {visual.ladders.map(ladder => <BitLadder key={ladder.name} ladder={ladder} step={step} />)}
    {visual.generated && <div className="cl-visual">
      <p className="cl-hint">{t('Generated teaching primes p = {p} and q = {q}. They are not in the settings yet.', visual.generated)}</p>
      <button type="button" className="cl-button" onClick={() => lab.applyParams({ ...params, p: visual.generated.p, q: visual.generated.q })}>{t('Use these primes')}</button>
    </div>}
    {visual.oaep && <div className="cl-visual" role="group" aria-label={t('Textbook RSA ciphertexts compared with RSA-OAEP ciphertexts')}>
      <table className="cl-table">
        <caption>{t('The same message encrypted twice')}</caption>
        <thead><tr><th scope="col">{t('Scheme')}</th><th scope="col">{t('First encryption')}</th><th scope="col">{t('Second encryption')}</th><th scope="col">{t('Same?')}</th></tr></thead>
        <tbody>
          <tr><td>{t('Textbook RSA (toy)')}</td><td>{visual.oaep.toy}</td><td>{visual.oaep.toy}</td><td>{t('yes: deterministic')}</td></tr>
          <tr><td>{t('RSA-OAEP 2048 (Web Crypto)')}</td><td>{visual.oaep.first}</td><td>{visual.oaep.second}</td><td>{t(visual.oaep.same ? 'yes' : 'no: randomized padding')}</td></tr>
        </tbody>
      </table>
    </div>}
  </>
}

const RSA_ATTACKS = [
  { value: 'none', label: 'None' },
  { value: 'deterministic', label: 'Deterministic encryption' },
  { value: 'malleability', label: 'Malleability (c·2ᵉ)' },
  { value: 'small-e', label: 'Small e (integer e-th root)' },
]

const rsa = {
  params: {
    p: { type: 'text', label: 'Prime p', default: '61', maxLength: 80, pattern: DIGITS, required: true, mono: true, hint: 'Teaching value: a prime up to 2²⁵⁶' },
    q: { type: 'text', label: 'Prime q', default: '53', maxLength: 80, pattern: DIGITS, required: true, mono: true, hint: 'Teaching value: a prime different from p' },
    e: { type: 'text', label: 'Public exponent e', default: '17', maxLength: 80, pattern: DIGITS, required: true, mono: true, hint: 'Coprime to φ(n); common choices are 3, 17 and 65537' },
    message: { type: 'text', label: 'Message m', default: '65', maxLength: 160, pattern: DIGITS, required: true, mono: true, hint: 'A whole number with 0 ≤ m < n' },
    attack: { type: 'select', label: 'Textbook RSA weakness', default: 'none', options: RSA_ATTACKS },
    bits: { type: 'number', label: 'Prime size (bits)', default: 16, min: 8, max: 64, hint: 'Generate primes draws p and q of this many bits each (8-64); the modulus n has about twice as many.' },
  },
  actions: [{ id: 'generate', label: 'Generate primes' }, { id: 'oaep', label: 'Run real RSA-OAEP' }],
  validate: params => checkRsaInputs({ p: params.p, q: params.q, e: params.e, m: params.message }),
  explain: [
    'Key generation: choose two primes p and q, compute n = p·q and φ(n) = (p − 1)(q − 1), pick e with gcd(e, φ(n)) = 1 and compute the private exponent d = e⁻¹ mod φ(n) with the extended Euclidean algorithm. The public key is (n, e); d, p and q are private. Anyone who factors n can compute d, so security rests on factoring being infeasible: teaching moduli factor instantly, while real keys use at least 2048 bits (SP 800-57 Part 1 Rev. 5).',
    'Encryption is c = mᵉ mod n and decryption m = cᵈ mod n, both by square-and-multiply: one squaring per exponent bit and one multiplication per 1 bit. Implementations decrypt with the Chinese remainder theorem (RFC 8017 §5.1.2): two half-size exponentiations modulo p and q, recombined with qInv, about four times faster.',
    'Textbook RSA is never secure, even with large keys: it is deterministic (equal messages give equal ciphertexts, so guesses can be checked), malleable (c·2ᵉ decrypts to 2m) and, with a small e and a small message, mᵉ never wraps around n, so an integer root recovers m. Real systems use RSA-OAEP for encryption and RSA-PSS for signatures (RFC 8017, FIPS 186-5); RSA key establishment follows SP 800-56B Rev. 2. NIST IR 8547 deprecates quantum-vulnerable RSA after 2030 and disallows it after 2035.',
  ],
  formulas: [
    { title: 'Key generation', equation: 'n = p·q,  φ(n) = (p − 1)(q − 1),  gcd(e, φ(n)) = 1,  d = e⁻¹ mod φ(n)' },
    { title: 'Encryption and decryption', equation: 'c = mᵉ mod n,  m = cᵈ mod n' },
    { title: 'CRT decryption (RFC 8017)', equation: 'm₁ = c^dP mod p,  m₂ = c^dQ mod q,  h = qInv·(m₁ − m₂) mod p,  m = m₂ + h·q' },
    { title: 'Malleability', equation: '(c·kᵉ)ᵈ ≡ k·m (mod n)' },
  ],
  async run(params, ctx) {
    const e = toBigInt(params.e), m = toBigInt(params.message)
    let p = toBigInt(params.p), q = toBigInt(params.q)
    let generated = null
    if (ctx.action === 'generate') {
      generated = generateRsaPrimes({ bits: params.bits, e, m, randomBytes: ctx.randomBytes })
      ;({ p, q } = generated)
    }
    const key = rsaKey({ p, q, e })
    const { n, phi, d } = key
    const enc = encrypt(m, key)
    const c = enc.value
    const dec = decrypt(c, key)
    const crt = decryptCrt(c, key)
    const rows = key.euclid.rows
    const pivot = rows.length - 2
    const outputs = [
      { label: 'Public key (n, e)', value: `(${n}, ${e})` },
      { label: 'Private exponent d (teaching value, never a real key)', value: d },
      { label: 'Ciphertext c = mᵉ mod n', value: c },
      { label: 'Decrypted m = cᵈ mod n', value: dec.value, tone: dec.value === m ? 'good' : 'bad' },
      { label: 'CRT parameters', value: `dP = d mod (p − 1) = ${key.dP}, dQ = d mod (q − 1) = ${key.dQ}, qInv = q⁻¹ mod p = ${key.qInv}` },
      { label: 'CRT decryption', value: `m₁ = c^dP mod p = ${crt.m1}, m₂ = c^dQ mod q = ${crt.m2}, h = qInv·(m₁ − m₂) mod p = ${crt.h}, m = m₂ + h·q = ${crt.m}` },
      { label: 'Carmichael λ(n) = lcm(p − 1, q − 1)', value: `${key.lambda}; d mod λ(n) = ${key.dLambda} also decrypts` },
    ]
    const findings = [
      dec.value === m && crt.m === m
        ? { tone: 'good', title: 'Decryption returns the message', detail: `cᵈ mod n and the CRT both give ${m}.` }
        : { tone: 'bad', title: 'Decryption failed', detail: 'This should not happen for valid inputs.' },
      { tone: 'bad', title: `A ${key.bits}-bit modulus is never secure`, detail: `n = ${n} = ${p < q ? p : q} × ${p < q ? q : p}. Whoever factors n computes d. Teaching moduli factor at once; real RSA keys have at least 2048 bits (about 112-bit security, SP 800-57 Part 1 Rev. 5), and 3072 bits for 128-bit security.` },
      { tone: 'warn', title: 'Textbook RSA needs padding', detail: 'Unpadded RSA is deterministic and malleable. Encrypt with RSA-OAEP and sign with RSA-PSS (RFC 8017); press Run real RSA-OAEP to compare.' },
    ]
    const tables = [
      { title: 'Extended Euclid on φ(n) and e: each row has r = s·φ(n) + t·e', columns: ['Row', 'r', 'q', 's', 't'], rows: rows.slice(0, 200).map((row, i) => [i, row.r, row.q ?? '', row.s, row.t]), highlight: pivot },
      powerTable(enc.steps, { title: 'Square-and-multiply: c = mᵉ mod n', base: m }),
      powerTable(dec.steps, { title: 'Square-and-multiply: m = cᵈ mod n', base: c }),
    ]
    const trace = [
      { title: 'n = p·q', detail: `${p} × ${q} = ${n} (${key.bits} bits).` },
      { title: 'φ(n) = (p − 1)(q − 1)', detail: `${p - 1n} × ${q - 1n} = ${phi}.` },
      ...rows.slice(0, 100).map((row, i) => ({ title: `Euclid row ${i}: r = ${row.r}`, detail: `${row.r} = (${row.s})·${phi} + (${row.t})·${e}${row.q !== null ? `; quotient q = ${row.q}` : ''}.` })),
      { title: 'gcd(e, φ(n)) = 1, so d exists', detail: `The last non-zero remainder is 1 with t = ${rows[pivot].t}: d = ${rows[pivot].t} mod ${phi} = ${d}. Check: e·d mod φ(n) = ${(e * d) % phi}.` },
    ]
    const encOffset = trace.length
    trace.push(...powerTrace(enc.steps, { name: 'Encrypt', base: m, exponent: e, modulus: n }))
    const decOffset = trace.length
    trace.push(...powerTrace(dec.steps, { name: 'Decrypt', base: c, exponent: d, modulus: n }))
    trace.push(
      { title: 'CRT: m₁ = c^dP mod p', detail: `dP = ${key.dP}; ${c}^${key.dP} mod ${p} = ${crt.m1}.` },
      { title: 'CRT: m₂ = c^dQ mod q', detail: `dQ = ${key.dQ}; ${c}^${key.dQ} mod ${q} = ${crt.m2}.` },
      { title: 'CRT: recombine', detail: `h = ${key.qInv}·(${crt.m1} − ${crt.m2}) mod ${p} = ${crt.h}; m = ${crt.m2} + ${crt.h}·${q} = ${crt.m}.` },
    )
    const ladders = [
      { name: 'e', caption: `c = mᵉ mod n: e = ${e} = ${e.toString(2)}₂`, bits: e.toString(2), result: String(c), offset: encOffset, steps: enc.steps.slice(0, 64), truncated: enc.steps.length > 64 },
      { name: 'd', caption: `m = cᵈ mod n: d = ${d} = ${d.toString(2)}₂`, bits: d.toString(2), result: String(dec.value), offset: decOffset, steps: dec.steps.slice(0, 64), truncated: dec.steps.length > 64 },
    ]

    let attackSummary = ''
    if (params.attack === 'deterministic') {
      const again = encrypt(m, key).value
      const search = await drive(dictionaryAttack(c, key), ctx)
      outputs.push(
        { label: 'Encrypting m again', value: `${again} (identical)`, tone: 'bad' },
        { label: 'Attacker: encrypt guesses with the public key', value: search.found ? `m = ${search.m} found after ${search.tries} trial encryptions` : `not among the first ${search.limit} guesses` },
      )
      findings.unshift({ tone: 'bad', title: 'Deterministic: equal messages give equal ciphertexts', detail: search.found ? `The attacker never needs d: encrypting the guesses 0, 1, 2, … with (n, e) matched c = ${c} at m = ${search.m}. Small message spaces (votes, amounts, yes/no) fall at once.` : `The search stopped after ${search.limit} guesses, but any message that can be guessed can be confirmed this way.` })
      attackSummary = search.found ? ` Deterministic weakness: encrypting guesses with the public key found m = ${search.m} after ${search.tries} tries.` : ` Deterministic weakness: m was not among the first ${search.limit} guesses.`
      trace.push({ title: 'Attack: dictionary search', detail: search.found ? `Trial encryption of ${search.m} gives ${c} = c after ${search.tries} guesses.` : `No match among ${search.limit} guesses.` })
    } else if (params.attack === 'malleability') {
      const { cPrime, multiplier } = malleate(c, key)
      const changed = decrypt(cPrime, key).value
      outputs.push(
        { label: 'Attacker sends c′ = c·2ᵉ mod n', value: `${c} · ${multiplier} mod ${n} = ${cPrime}`, tone: 'bad' },
        { label: 'The owner decrypts c′', value: `${changed} = 2·${m} mod ${n}`, tone: 'bad' },
      )
      findings.unshift({ tone: 'bad', title: 'Malleable: the ciphertext was changed meaningfully without the key', detail: `Multiplying c by 2ᵉ doubles the hidden message, because (c·2ᵉ)ᵈ = cᵈ·2 (mod n). Padding (OAEP) destroys this structure; authenticity needs a MAC or signature.` })
      attackSummary = ` Malleability: c′ = c·2ᵉ mod n = ${cPrime} decrypts to ${changed} = 2m mod n.`
      trace.push({ title: 'Attack: c′ = c·2ᵉ mod n', detail: `2^${e} mod ${n} = ${multiplier}; c′ = ${cPrime}; decrypting gives ${changed}.` })
    } else if (params.attack === 'small-e') {
      const attack = smallExponentAttack(c, key, m)
      outputs.push({ label: 'Attacker: integer e-th root of c', value: `⌊c^(1/${e})⌋ = ${attack.root}; rootᵉ = c is ${attack.exact}`, tone: attack.exact ? 'bad' : undefined })
      findings.unshift(attack.exact
        ? { tone: 'bad', title: 'Small e: m recovered without d', detail: `mᵉ < n, so no reduction modulo n happened and c = ${m}^${e} over the integers. The integer root gives m = ${attack.root}. Håstad's broadcast attack extends this to the same message sent to e recipients; OAEP padding prevents both.` }
        : { tone: 'info', title: 'Small-e attack does not apply to these values', detail: `Here mᵉ ≥ n, so c wrapped around n and the integer root (${attack.root}) is not m. Try e = 3 with p = 1019, q = 1031 and m = 65: 65³ = 274,625 is below n = 1,050,589, so the cube root of c is 65.` })
      attackSummary = attack.exact ? ` Small e: mᵉ < n, so the integer e-th root of c recovers m = ${attack.root} without d.` : ' Small e: mᵉ ≥ n here, so the integer root does not recover m.'
      trace.push({ title: 'Attack: integer root', detail: `⌊${c}^(1/${e})⌋ = ${attack.root}; ${attack.exact ? 'its e-th power equals c, so it is m' : 'its e-th power is not c'}.` })
    }

    let labels = ['toy']
    let summary = `Textbook RSA with p = ${p} and q = ${q}: n = ${n}, φ(n) = ${phi}, d = ${d}; m = ${m} encrypts to c = ${c} and decrypts back to ${dec.value}.`
    summary += attackSummary
    let oaep = null
    if (generated) {
      summary = `Generated ${params.bits}-bit teaching primes p = ${p} and q = ${q} (${generated.tries} pair${generated.tries > 1 ? 's' : ''} drawn): n = ${n}, φ(n) = ${phi}, d = ${d}. Press Use these primes to keep them.${attackSummary}`
      outputs.unshift({ label: 'Generated primes (teaching values)', value: `p = ${p}, q = ${q}` })
      findings.unshift({ tone: 'info', title: 'Random teaching primes', detail: `math.js randomPrime drew ${params.bits}-bit candidates from the browser's secure random generator and kept probable primes (Miller-Rabin) with gcd(e, φ(n)) = 1. A ${key.bits}-bit modulus still factors in an instant.` })
    }
    if (ctx.action === 'oaep') {
      const run = await rsaOaepRun(ctx.subtle, utf8(params.message))
      const [first, second] = run.ciphertexts.map(bytesToHex)
      const same = first === second
      const decrypted = run.decrypted.map(bytes => new TextDecoder().decode(bytes))
      outputs.push(
        { label: 'RSA-OAEP key (fresh, private key not extractable)', value: `${run.modulusBits}-bit modulus, e = ${run.publicExponent}, SHA-256` },
        { label: 'RSA-OAEP modulus n (first 16 bytes)', value: short(run.modulusHex) },
        { label: `RSA-OAEP ciphertext 1 (first 16 of ${run.ciphertexts[0].length} bytes)`, value: short(first) },
        { label: `RSA-OAEP ciphertext 2 (first 16 of ${run.ciphertexts[1].length} bytes)`, value: short(second), tone: same ? 'bad' : 'good' },
        { label: 'Both decrypt to', value: `"${decrypted[0]}" and "${decrypted[1]}"`, tone: decrypted.every(text => text === params.message) ? 'good' : 'bad' },
      )
      findings.unshift({ tone: same ? 'bad' : 'good', title: same ? 'The two OAEP ciphertexts are equal' : 'RSA-OAEP is randomized', detail: `OAEP mixes a fresh random seed into every encryption (RFC 8017 §7.1), so encrypting "${params.message}" twice gave two different ${run.ciphertexts[0].length}-byte ciphertexts that both decrypt correctly. Textbook RSA gives ${c} every time. At most ${run.maxMessageBytes} bytes fit in one OAEP block.` })
      trace.push({ title: 'Real RSA-OAEP run', detail: `Web Crypto generated a ${run.modulusBits}-bit key, encrypted the text "${params.message}" twice (${first.slice(0, 8)}… and ${second.slice(0, 8)}…) and decrypted both.` })
      oaep = { toy: String(c), first: short(first, 8), second: short(second, 8), same }
      labels = ['toy', 'standard']
      summary = `${summary} A real 2048-bit RSA-OAEP key encrypted the same message twice into two different ${run.ciphertexts[0].length}-byte ciphertexts.`
    }

    return {
      summary,
      labels,
      metrics: [
        { label: 'Modulus n', value: n, unit: `${key.bits} bits` },
        { label: 'φ(n)', value: phi },
        { label: 'gcd(e, φ(n))', value: 1, tone: 'good' },
        { label: 'Private exponent d', value: d },
        { label: 'Ciphertext c', value: c },
        { label: 'Multiplications (encrypt)', value: enc.multiplications },
      ],
      outputs,
      tables,
      findings,
      trace,
      visual: { ladders, generated: generated ? { p: String(p), q: String(q) } : null, oaep },
    }
  },
  View: RsaView,
}

// --- Digital signatures ------------------------------------------------------------------------

/**
 * Key pairs of the current signatures run, by algorithm: { pair, publicRaw, message, signatureHex }.
 * Module memory only (never parameters, results or storage). Run replaces them; Sign again reuses them.
 */
const signingSessions = new Map()

/** The attacker's edit of a message: append 0 to its first number ("10" → "100"), else add "!". */
function tamperMessage(text) {
  return /\d/.test(text) ? text.replace(/\d+/, digits => `${digits}0`) : `${text}!`
}

const flipped = (bytes, index) => {
  const copy = Uint8Array.from(bytes)
  copy[Math.min(index, copy.length - 1)] ^= 1
  return copy
}

const SIGNATURE_OPTIONS = [
  { value: 'Ed25519', label: 'Ed25519' },
  { value: 'ECDSA-P256', label: 'ECDSA-P256 (SHA-256)' },
  { value: 'RSA-toy', label: 'RSA-toy (hash-then-sign, teaching numbers)' },
]
const TAMPER_OPTIONS = [
  { value: 'none', label: 'Nothing' },
  { value: 'message', label: 'Message' },
  { value: 'signature', label: 'Signature' },
  { value: 'public-key', label: 'Public key' },
]

function SignatureFlow({ result }) {
  const { t } = useI18n()
  const visual = result.visual
  if (!visual) return null
  const verdict = visual.tampered ? visual.tamperedValid : visual.valid
  return <div className="cl-visual" role="group" aria-label={t('Signing and verification flow: verification {verdict}', { verdict: verdict ? t('valid') : t('invalid') })}>
    <div className="cl-flow">
      <div className="cl-flow-row"><strong>{t('Signer')}</strong><span className="cl-hint">{t('sends')}</span><strong>{t('Verifier')}</strong></div>
      <div className="cl-flow-row"><span>{t('private key (stays in this tab)')}</span><span className={`cl-flow-msg ${visual.tampered === 'message' ? 'is-bad' : ''}`}>{t('message')}{visual.tampered === 'message' ? ` · ${t('altered')}` : ''} →</span><span>{t('hash')}</span></div>
      <div className="cl-flow-row"><span>{t('sign')}</span><span className={`cl-flow-msg ${visual.tampered === 'signature' ? 'is-bad' : ''}`}>{t('signature')} ({visual.signatureBytes} {t('bytes')}){visual.tampered === 'signature' ? ` · ${t('altered')}` : ''} →</span><span>{t('verify')}</span></div>
      <div className="cl-flow-row"><span>{t('public key')}</span><span className={`cl-flow-msg ${visual.tampered === 'public-key' ? 'is-bad' : ''}`}>{t('public key')} ({visual.publicKeyBytes} {t('bytes')}){visual.tampered === 'public-key' ? ` · ${t('altered')}` : ''} →</span><span className={`cl-flow-msg ${verdict ? 'is-good' : 'is-bad'}`}>{verdict ? `✓ ${t('valid')}` : `✗ ${t('invalid')}`}</span></div>
      {visual.again && <div className="cl-flow-row"><span>{t('sign again')}</span><span className="cl-flow-msg">{t(visual.again.same ? 'identical signature' : 'different signature')}</span><span>{t(visual.again.valid ? '✓ valid' : '✗ invalid')}</span></div>}
    </div>
  </div>
}

async function toySignatureRun(params, ctx) {
  const key = rsaKey(TOY_SIGNING_KEYS.alice)
  const bytes = utf8(params.message)
  const signed = toySign(bytes, key)
  const check = toyVerify(bytes, signed.s, key)
  const outputs = [
    { label: 'Toy public key (n, e)', value: `(${key.n}, ${key.e}) with n = 61 × 53` },
    { label: 'SHA-256 of the message', value: signed.digestHex },
    { label: 'h = SHA-256 mod n', value: signed.h },
    { label: 'Signature s = hᵈ mod n', value: signed.s },
    { label: 'Verification: sᵉ mod n = h?', value: `${check.recovered} ${check.valid ? '=' : '≠'} ${check.h}: ${check.valid ? 'valid' : 'invalid'}`, tone: check.valid ? 'good' : 'bad' },
  ]
  const findings = [{ tone: 'bad', title: 'Teaching numbers only: never secure', detail: `n = ${key.n} factors instantly, so anyone computes d = ${key.d}; and SHA-256 mod n has only ${key.n} values, so two messages with the same h appear after about √${key.n} ≈ ${Math.round(Math.sqrt(Number(key.n)))} tries. Real RSA signatures use RSA-PSS with 2048-bit or larger keys (RFC 8017, FIPS 186-5).` }]
  const trace = [
    { title: 'Hash the message', detail: `SHA-256("${params.message}") = ${signed.digestHex}; reduced mod ${key.n}: h = ${signed.h}.` },
    { title: 'Sign with the private exponent', detail: `s = ${signed.h}^${key.d} mod ${key.n} = ${signed.s}.` },
    { title: 'Verify with the public exponent', detail: `${signed.s}^${key.e} mod ${key.n} = ${check.recovered}, which ${check.valid ? 'equals' : 'differs from'} h = ${check.h}.` },
  ]
  let tamperedValid = null
  if (params.tamper !== 'none') {
    let tampered
    if (params.tamper === 'message') {
      const text = tamperMessage(params.message)
      tampered = toyVerify(utf8(text), signed.s, key)
      outputs.push({ label: 'Tampered message', value: text, tone: 'bad' })
    } else if (params.tamper === 'signature') {
      const s = (signed.s ^ 1n) < key.n ? signed.s ^ 1n : signed.s - 1n
      tampered = toyVerify(bytes, s, key)
      outputs.push({ label: 'Tampered signature', value: s, tone: 'bad' })
    } else {
      const n = key.n ^ 2n
      tampered = toyVerify(bytes, signed.s, { n, e: key.e })
      outputs.push({ label: 'Tampered public key (n, e)', value: `(${n}, ${key.e})`, tone: 'bad' })
    }
    tamperedValid = tampered.valid
    outputs.push({ label: 'Verification after tampering', value: `${tampered.recovered} ${tampered.valid ? '=' : '≠'} ${tampered.h}: ${tampered.valid ? 'valid' : 'invalid'}`, tone: tampered.valid ? 'bad' : 'good' })
    findings.unshift(tampered.valid
      ? { tone: 'bad', title: 'The toy missed the change', detail: 'The altered input collides modulo the tiny n, so the forgery verifies: exactly why toy sizes are insecure.' }
      : { tone: 'good', title: 'Tampering detected', detail: `Changing the ${params.tamper.replace('-', ' ')} makes sᵉ mod n differ from the hash, so verification fails.` })
    trace.push({ title: `Tamper with the ${params.tamper.replace('-', ' ')}`, detail: `Verification after the change: ${tampered.recovered} vs h = ${tampered.h}: ${tampered.valid ? 'valid' : 'invalid'}.` })
  }
  let again = null
  if (ctx.action === 'sign-again') {
    const second = toySign(bytes, key)
    again = { same: second.s === signed.s, valid: toyVerify(bytes, second.s, key).valid }
    outputs.push({ label: 'Signed again', value: `${second.s} (${again.same ? 'identical: textbook RSA signing is deterministic' : 'different'})` })
  }
  return {
    summary: `Hash-then-sign with toy RSA (n = ${key.n}): h = ${signed.h}, s = ${signed.s}; the signature is ${check.valid ? 'valid' : 'invalid'}${tamperedValid === null ? '' : ` and after tampering with the ${params.tamper.replace('-', ' ')} it is ${tamperedValid ? 'still valid (toy collision)' : 'invalid'}`}.`,
    labels: ['toy'],
    metrics: [{ label: 'Modulus n', value: key.n, unit: `${bitLength(key.n)} bits` }, { label: 'Signature', value: signed.s }, { label: tamperedValid === null ? 'Verification' : 'Verification after tampering', value: (tamperedValid ?? check.valid) ? 'valid' : 'invalid', tone: (tamperedValid ?? check.valid) ? 'good' : 'bad' }],
    outputs,
    findings,
    trace,
    visual: { valid: check.valid, tampered: params.tamper === 'none' ? null : params.tamper, tamperedValid, signatureBytes: Math.ceil(bitLength(key.n) / 8), publicKeyBytes: Math.ceil(bitLength(key.n) / 8) + Math.ceil(bitLength(key.e) / 8), again },
  }
}

const signatures = {
  params: {
    algorithm: { type: 'select', label: 'Algorithm', default: 'Ed25519', options: SIGNATURE_OPTIONS },
    message: { type: 'textarea', label: 'Message', default: 'I owe Bob 10 coins', maxLength: 1000, rows: 2 },
    tamper: { type: 'select', label: 'Tamper with', default: 'none', options: TAMPER_OPTIONS },
  },
  actions: [{ id: 'sign-again', label: 'Sign again' }],
  autoRun: false,
  explain: [
    'A digital signature binds a message to a key pair: the signer computes a signature with the private key, and anyone with the public key can check it. Changing one bit of the message, the signature or the public key makes verification fail. Signatures prove who signed and that nothing changed; they do not hide the message.',
    'Ed25519 (RFC 8032, FIPS 186-5) derives its per-signature nonce from the private key and the message, so signing the same message twice gives the same 64-byte signature. ECDSA P-256 (FIPS 186-5) draws a fresh random nonce k for every signature, so signatures differ; a repeated or biased k reveals the private key, which is why FIPS 186-5 also allows deterministic nonces (RFC 6979).',
    'Hash-then-sign RSA signs h = H(m) with the private exponent: s = hᵈ mod n, checked by sᵉ mod n = h. With teaching numbers it is never secure; real RSA signatures use RSA-PSS (RFC 8017) and at least 2048-bit keys. A valid signature is only as trustworthy as the public key: a verifier must obtain the key from a trusted source such as a certificate.',
  ],
  formulas: [
    { title: 'Hash-then-sign RSA (toy)', equation: 'h = SHA-256(m) mod n,  s = hᵈ mod n,  valid ⇔ sᵉ mod n = h' },
    { title: 'Ed25519 nonce (RFC 8032)', equation: 'r = SHA-512(prefix ‖ M) mod L,  R = rB,  S = r + SHA-512(R ‖ A ‖ M)·s mod L' },
    { title: 'ECDSA (FIPS 186-5)', equation: 'R = kG,  r = R.x mod n,  s = k⁻¹(H(m) + r·d) mod n,  fresh k per signature' },
  ],
  async run(params, ctx) {
    if (params.algorithm === 'RSA-toy') return toySignatureRun(params, ctx)
    const algorithm = params.algorithm
    const spec = SIGNATURE_ALGORITHMS[algorithm]
    const bytes = utf8(params.message)
    let session = ctx.action === 'sign-again' ? signingSessions.get(algorithm) : null
    const fresh = !session
    if (!session) {
      if (ctx.action !== 'sign-again') signingSessions.clear()
      session = { ...(await signingKeyPair(ctx.subtle, algorithm)), message: null, signatureHex: null }
      signingSessions.set(algorithm, session)
    }
    let previousHex = null
    if (ctx.action === 'sign-again') {
      previousHex = session.message === params.message && session.signatureHex ? session.signatureHex : bytesToHex(await signBytes(ctx.subtle, algorithm, session.pair.privateKey, bytes))
    }
    const signature = await signBytes(ctx.subtle, algorithm, session.pair.privateKey, bytes)
    const signatureHex = bytesToHex(signature)
    session.message = params.message
    session.signatureHex = signatureHex
    const check = await verifyBytes(ctx.subtle, algorithm, session.publicRaw, signature, bytes)
    const publicHex = bytesToHex(session.publicRaw)
    const outputs = [
      { label: `Public key (${session.publicRaw.length} bytes${algorithm === 'ECDSA-P256' ? ', uncompressed point 04 ‖ x ‖ y' : ''})`, value: publicHex },
      { label: `Signature (${signature.length} bytes, ${signatureHex.length} hex digits${algorithm === 'ECDSA-P256' ? ', r ‖ s' : ', R ‖ S'})`, value: signatureHex },
      { label: 'Verification', value: check.valid ? 'valid' : 'invalid', tone: check.valid ? 'good' : 'bad' },
    ]
    const findings = []
    const trace = [
      { title: fresh ? 'Generate a key pair' : 'Reuse this run\'s key pair', detail: `${algorithm} key pair from Web Crypto. The private key is not extractable and stays in memory; the public key is ${session.publicRaw.length} bytes.` },
      { title: 'Sign the message', detail: `${algorithm === 'Ed25519' ? 'Ed25519 hashes the message with SHA-512 inside the algorithm' : 'ECDSA hashes the message with SHA-256 and uses a fresh random nonce'}; the signature is ${signature.length} bytes: ${short(signatureHex)}.` },
      { title: 'Verify with the public key', detail: `Result: ${check.valid ? 'valid' : 'invalid'}.` },
    ]
    let tamperedValid = null
    if (params.tamper !== 'none') {
      let tampered
      if (params.tamper === 'message') {
        const text = tamperMessage(params.message)
        tampered = await verifyBytes(ctx.subtle, algorithm, session.publicRaw, signature, utf8(text))
        outputs.push({ label: 'Tampered message', value: text, tone: 'bad' })
      } else if (params.tamper === 'signature') {
        const changed = flipped(signature, 0)
        tampered = await verifyBytes(ctx.subtle, algorithm, session.publicRaw, changed, bytes)
        outputs.push({ label: 'Tampered signature (bit 0 of byte 0 flipped)', value: bytesToHex(changed), tone: 'bad' })
      } else {
        const changed = flipped(session.publicRaw, 1)
        tampered = await verifyBytes(ctx.subtle, algorithm, changed, signature, bytes)
        outputs.push({ label: 'Tampered public key (bit 0 of byte 1 flipped)', value: bytesToHex(changed), tone: 'bad' })
      }
      tamperedValid = tampered.valid
      outputs.push({ label: 'Verification after tampering', value: tampered.valid ? 'valid' : `invalid${tampered.rejected ? ` (${tampered.rejected})` : ''}`, tone: tampered.valid ? 'bad' : 'good' })
      findings.push(tampered.valid
        ? { tone: 'bad', title: 'The change was not detected', detail: 'This should not happen with a standard signature.' }
        : { tone: 'good', title: 'Tampering detected', detail: params.tamper === 'public-key' ? `A different public key does not verify the genuine signature${tampered.rejected ? '; this one is not even a valid curve point, so Web Crypto rejected it on import (public-key validation, SP 800-56A Rev. 3 §5.6.2.3)' : ''}. Conversely, an attacker who swaps in their own key can sign anything, so the key must come from a trusted source.` : `One changed bit in the ${params.tamper} makes the signature equation fail.` })
      trace.push({ title: `Tamper with the ${params.tamper.replace('-', ' ')}`, detail: `Verification after the change: ${tampered.valid ? 'valid' : 'invalid'}${tampered.rejected ? `. ${tampered.rejected}` : ''}.` })
    }
    let again = null
    if (ctx.action === 'sign-again') {
      const same = previousHex === signatureHex
      again = { same, valid: check.valid }
      outputs.push({ label: 'Previous signature of this message (same key pair)', value: previousHex }, { label: 'Same signature?', value: same ? 'identical' : 'different', tone: 'good' })
      findings.unshift(algorithm === 'Ed25519'
        ? { tone: same ? 'good' : 'warn', title: same ? 'Ed25519 is deterministic' : 'Ed25519 gave a different signature', detail: same ? 'The nonce is SHA-512 of a secret prefix and the message (RFC 8032 §5.1.6), so the same key and message always give the same signature, with no random number generator to fail.' : 'RFC 8032 Ed25519 signatures are deterministic; this implementation differs.' }
        : { tone: 'info', title: same ? 'ECDSA gave the same signature' : 'ECDSA signatures are randomized', detail: same ? 'This implementation uses deterministic nonces (RFC 6979).' : 'Each signature uses a fresh random nonce k, so the two signatures differ and both verify. Reusing k for two messages reveals the private key: k = (h₁ − h₂)/(s₁ − s₂).' })
      trace.push({ title: 'Sign again with the same key pair', detail: `The new signature is ${same ? 'identical to' : 'different from'} the previous one.` })
    }
    findings.push({ tone: 'info', title: `${algorithm} (${spec.standard})`, detail: fresh ? 'A fresh key pair was generated for this run, so the public key and signature differ from every earlier run. Sign again reuses it.' : 'Sign again reused the key pair of the last Run; Run generates a new one.' })
    return {
      summary: `${algorithm}: ${fresh ? 'a fresh key pair' : 'the same key pair'} signed "${params.message}" (${signature.length}-byte signature, ${session.publicRaw.length}-byte public key); verification is ${check.valid ? 'valid' : 'invalid'}${tamperedValid === null ? '' : ` and after tampering with the ${params.tamper.replace('-', ' ')} it is ${tamperedValid ? 'valid' : 'invalid'}`}.${again ? ` Signing again gave ${again.same ? 'the identical' : 'a different'} signature.` : ''}`,
      labels: ['standard'],
      metrics: [
        { label: 'Public key', value: session.publicRaw.length, unit: 'bytes' },
        { label: 'Signature', value: signature.length, unit: 'bytes' },
        { label: tamperedValid === null ? 'Verification' : 'Verification after tampering', value: (tamperedValid ?? check.valid) ? 'valid' : 'invalid', tone: (tamperedValid ?? check.valid) ? 'good' : 'bad' },
      ],
      outputs,
      findings,
      trace,
      visual: { valid: check.valid, tampered: params.tamper === 'none' ? null : params.tamper, tamperedValid, signatureBytes: signature.length, publicKeyBytes: session.publicRaw.length, again },
    }
  },
  View: SignatureFlow,
}

// --- Elliptic curves ------------------------------------------------------------------------------

const PLOT = { left: 34, right: 350, top: 12, bottom: 326 }

/** Groups highlighted points that share coordinates so labels merge ("Q = 2P = 7P"). */
function mergeMarks(marks) {
  const byKey = new Map()
  for (const mark of marks) {
    if (!mark.point) continue
    const key = `${mark.point.x},${mark.point.y}`
    const entry = byKey.get(key) ?? { point: mark.point, labels: [] }
    if (!entry.labels.includes(mark.label)) entry.labels.push(mark.label)
    byKey.set(key, entry)
  }
  return [...byKey.values()].map(entry => ({ ...entry, text: entry.labels.join(' = ') }))
}

function FieldPlot({ visual, step, onPick }) {
  const { t } = useI18n()
  const { p } = visual
  const sx = x => PLOT.left + (x * (PLOT.right - PLOT.left)) / (p - 1)
  const sy = y => PLOT.bottom - (y * (PLOT.bottom - PLOT.top)) / (p - 1)
  const radius = p <= 100 ? 2.6 : p <= 400 ? 1.8 : 1.2
  const inGroup = new Set(visual.subgroupKeys)
  const marks = mergeMarks(visual.marks)
  const current = step !== null && step >= visual.stepOffset && step < visual.stepOffset + visual.stepPoints.length ? visual.stepPoints[step - visual.stepOffset] : undefined
  const label = t('Points of y² = x³ + {a}x + {b} over F_{p}: {count} points with O. Marked: {marks}.', { a: visual.a, b: visual.b, p, count: visual.order, marks: marks.map(mark => `${mark.text} ${formatPoint(mark.point)}`).join('; ') })
  return <svg className="cl-svg" viewBox="0 0 360 360" width="100%" role="img" aria-label={label}>
    <line x1={PLOT.left} y1={PLOT.bottom} x2={PLOT.right} y2={PLOT.bottom} stroke="var(--wb-border-strong)" />
    <line x1={PLOT.left} y1={PLOT.bottom} x2={PLOT.left} y2={PLOT.top} stroke="var(--wb-border-strong)" />
    <text x={PLOT.left} y={PLOT.bottom + 14} textAnchor="middle">0</text>
    <text x={PLOT.right} y={PLOT.bottom + 14} textAnchor="end">{p - 1}</text>
    <text x={(PLOT.left + PLOT.right) / 2} y={PLOT.bottom + 26} textAnchor="middle">x</text>
    <text x={PLOT.left - 6} y={PLOT.top + 8} textAnchor="end">{p - 1}</text>
    <text x={PLOT.left - 10} y={(PLOT.top + PLOT.bottom) / 2} textAnchor="end">y</text>
    {visual.points.map(point => <circle key={`${point.x},${point.y}`} cx={sx(point.x)} cy={sy(point.y)} r={inGroup.has(`${point.x},${point.y}`) ? radius + 0.8 : radius}
      fill={inGroup.has(`${point.x},${point.y}`) ? 'var(--wb-accent)' : 'var(--wb-faint)'} style={onPick ? { cursor: 'pointer' } : undefined} onClick={onPick ? () => onPick(point) : undefined}>
      <title>{formatPoint(point)}</title>
    </circle>)}
    {marks.map(mark => <g key={mark.text}>
      <circle cx={sx(mark.point.x)} cy={sy(mark.point.y)} r={6} fill="none" stroke="var(--wb-accent)" strokeWidth={1.5} />
      <text x={Math.min(sx(mark.point.x) + 8, 300)} y={Math.max(sy(mark.point.y) - 6, 20)} style={{ fill: 'var(--wb-text)' }}>{mark.text} {formatPoint(mark.point)}</text>
    </g>)}
    {current && <g>
      <circle cx={sx(current.x)} cy={sy(current.y)} r={9} fill="none" stroke="var(--wb-warning)" strokeWidth={2} strokeDasharray="3 2" />
      <text x={Math.min(sx(current.x) + 10, 300)} y={Math.min(sy(current.y) + 16, PLOT.bottom - 4)} style={{ fill: 'var(--wb-warning)' }}>{t('R (this step)')}</text>
    </g>}
  </svg>
}

/** Real-number picture: points chosen on the curve over ℝ, chord through P and Q, tangent at P. */
function realPicture(a, b, P) {
  const f = x => x ** 3 + a * x + b
  const roots = realRoots(a, b)
  const right = roots.at(-1)
  const unit = Math.max(1, Math.cbrt(Math.abs(b)), Math.sqrt(Math.abs(a)))
  const exact = P.y !== 0 && P.y * P.y === f(P.x) && P.x > right && P.x - right <= 8 * unit
  const px = exact ? P.x : right + 2.5 * unit
  const Pr = { x: px, y: exact ? P.y : Math.sqrt(f(px)) }
  const qx = right + 0.25 * (Pr.x - right)
  const Qr = { x: qx, y: Math.sqrt(Math.max(0, f(qx))) }
  const chord = realAdd(Pr, Qr, a)
  const tangent = realAdd(Pr, Pr, a)
  const special = [Pr, Qr, chord.point, chord.third, tangent.point, tangent.third].filter(Boolean)
  const xs = [...special.map(point => point.x), roots[0]]
  let xmin = Math.min(...xs), xmax = Math.max(...xs)
  const pad = 0.12 * (xmax - xmin) + 0.3
  xmin -= pad; xmax += pad
  const ymax = Math.max(1, ...special.map(point => Math.abs(point.y))) * 1.2 + 0.3
  const samples = []
  for (let i = 0; i <= 300; i++) samples.push(xmin + ((xmax - xmin) * i) / 300)
  for (const root of roots) if (root > xmin && root < xmax) samples.push(root)
  samples.sort((u, v) => u - v)
  const segments = []
  let currentSegment = null
  for (const x of samples) {
    const isRoot = roots.some(root => Math.abs(root - x) < 1e-12)
    const value = isRoot ? 0 : f(x)
    if (value >= 0) {
      currentSegment ??= []
      currentSegment.push({ x, y: Math.sqrt(value) })
    } else if (currentSegment) {
      segments.push(currentSegment)
      currentSegment = null
    }
  }
  if (currentSegment) segments.push(currentSegment)
  return { a, b, P: Pr, Q: Qr, exact, chord, tangent, roots, window: { xmin, xmax, ymin: -ymax, ymax }, segments }
}

function RealPlot({ picture }) {
  const { t } = useI18n()
  const { xmin, xmax, ymin, ymax } = picture.window
  const sx = x => PLOT.left + ((x - xmin) * (PLOT.right - PLOT.left)) / (xmax - xmin)
  const sy = y => PLOT.bottom - ((y - ymin) * (PLOT.bottom - PLOT.top)) / (ymax - ymin)
  const fmt = point => `(${point.x.toFixed(2)}, ${point.y.toFixed(2)})`
  const path = segment => [...segment, ...segment.slice().reverse().map(point => ({ x: point.x, y: -point.y }))].map((point, i) => `${i ? 'L' : 'M'}${sx(point.x).toFixed(1)},${sy(point.y).toFixed(1)}`).join(' ')
  const line = (point, slope) => ({ x1: sx(xmin), y1: sy(point.y + slope * (xmin - point.x)), x2: sx(xmax), y2: sy(point.y + slope * (xmax - point.x)) })
  const { chord, tangent, P, Q } = picture
  const marks = [
    { point: P, text: 'P' }, { point: Q, text: 'Q' },
    { point: chord.third, text: '−(P + Q)' }, { point: chord.point, text: 'P + Q' },
    { point: tangent.third, text: '−2P' }, { point: tangent.point, text: '2P' },
  ].filter(mark => mark.point)
  const label = t('Real-number curve y² = x³ + {a}x + {b}. The chord through P {P} and Q {Q} meets the curve again at {R}; its mirror image is P + Q = {S}. The tangent at P gives 2P = {D}.', { a: picture.a, b: picture.b, P: fmt(P), Q: fmt(Q), R: chord.third ? fmt(chord.third) : 'O', S: chord.point ? fmt(chord.point) : 'O', D: tangent.point ? fmt(tangent.point) : 'O' })
  return <svg className="cl-svg" viewBox="0 0 360 360" width="100%" role="img" aria-label={label}>
    <defs><clipPath id="cl-real-clip"><rect x={PLOT.left} y={PLOT.top} width={PLOT.right - PLOT.left} height={PLOT.bottom - PLOT.top} /></clipPath></defs>
    {ymin < 0 && ymax > 0 && <line x1={PLOT.left} y1={sy(0)} x2={PLOT.right} y2={sy(0)} stroke="var(--wb-border-strong)" />}
    {xmin < 0 && xmax > 0 && <line x1={sx(0)} y1={PLOT.top} x2={sx(0)} y2={PLOT.bottom} stroke="var(--wb-border-strong)" />}
    <g clipPath="url(#cl-real-clip)">
      {picture.segments.map((segment, i) => <path key={i} d={path(segment)} fill="none" stroke="var(--wb-accent)" strokeWidth={1.8} />)}
      {chord.point && <line {...line(P, chord.lambda)} stroke="var(--wb-text)" strokeWidth={1} />}
      {tangent.point && <line {...line(P, tangent.lambda)} stroke="var(--wb-warning)" strokeWidth={1} strokeDasharray="5 3" />}
      {chord.point && <line x1={sx(chord.third.x)} y1={sy(chord.third.y)} x2={sx(chord.point.x)} y2={sy(chord.point.y)} stroke="var(--wb-faint)" strokeDasharray="2 2" />}
      {tangent.point && <line x1={sx(tangent.third.x)} y1={sy(tangent.third.y)} x2={sx(tangent.point.x)} y2={sy(tangent.point.y)} stroke="var(--wb-faint)" strokeDasharray="2 2" />}
    </g>
    {marks.map(mark => <g key={mark.text}>
      <circle cx={sx(mark.point.x)} cy={sy(mark.point.y)} r={3.5} fill="var(--wb-text)" />
      <text x={Math.min(sx(mark.point.x) + 6, 320)} y={Math.max(sy(mark.point.y) - 6, 20)} style={{ fill: 'var(--wb-text)' }}>{mark.text}</text>
    </g>)}
    <text x={PLOT.left + 4} y={PLOT.bottom - 6}>{t('solid: chord through P and Q · dashed: tangent at P')}</text>
  </svg>
}

function CurveView({ result, params, step, lab }) {
  const { t } = useI18n()
  const [target, setTarget] = useState(null)
  const visual = result.visual
  if (!visual) return null
  if (params.view === 'real' && visual.real) {
    return <div className="cl-visual">
      <RealPlot picture={visual.real} />
      <p className="cl-hint">{t(visual.real.exact ? 'P = ({x}, {y}) lies on the real curve too, so it is used here; Q is chosen on the same branch.' : 'The finite-field points are not on the real curve, so this picture uses P and Q chosen on the real curve.', { x: params.px, y: params.py })}</p>
    </div>
  }
  const pick = target ? point => lab.applyParams({ ...params, [target === 'P' ? 'px' : 'qx']: point.x, [target === 'P' ? 'py' : 'qy']: point.y }) : null
  return <div className="cl-visual">
    <div className="cl-toolbar" role="group" aria-label={t('Choose a point by clicking it')}>
      <span className="cl-hint">{t('Click a point to set')}</span>
      {['P', 'Q'].map(name => <button key={name} type="button" className="cl-button" aria-pressed={target === name} onClick={() => setTarget(current => (current === name ? null : name))}>{name === 'P' ? t('P') : t('Q')}</button>)}
    </div>
    <FieldPlot visual={visual} step={step} onPick={pick} />
    <p className="cl-hint">{t('Larger accent dots: the multiples of P (the subgroup ⟨P⟩). Rings mark P, Q, P + Q, 2P and kP; a dashed ring marks the double-and-add value of the current step.')}</p>
  </div>
}

const SUBSCRIPT = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉' }
const field = p => `F${String(p).replace(/\d/g, digit => SUBSCRIPT[digit])}`
const term = (coefficient, text) => (coefficient === 0 ? '' : ` + ${coefficient === 1 ? '' : coefficient}${text}`)
const curveName = ({ p, a, b }) => `y² = x³${term(a, 'x')}${b ? ` + ${b}` : ''} over ${field(p)}`
const minus = n => (n < 0 ? `−${-n}` : String(n))

function slopeDetail(result, P, Q, curve) {
  if (result.case === 'inverse') return 'the line is vertical (Q = −P), so the sum is O'
  if (result.case === 'vertical-tangent') return 'the tangent is vertical (y = 0), so 2P = O'
  if (result.case === 'identity') return 'one input is O'
  if (result.case === 'double') return `λ = (3·${P.x}² + ${curve.a})·(2·${P.y})⁻¹ = ${result.numerator}·${result.denominator}⁻¹ = ${result.numerator}·${result.inverse} ≡ ${result.lambda} (mod ${curve.p})`
  return `λ = (${Q.y} − ${P.y})·(${Q.x} − ${P.x})⁻¹ = ${result.numerator}·${result.denominator}⁻¹ = ${result.numerator}·${result.inverse} ≡ ${result.lambda} (mod ${curve.p})`
}

function coordinates(result, P, Q, curve) {
  if (!result.point || result.lambda === undefined) return ''
  const R = result.point
  return `; x₃ = λ² − x₁ − x₂ = ${result.lambda}² − ${P.x} − ${Q.x} ≡ ${R.x}, y₃ = λ(x₁ − x₃) − y₁ = ${result.lambda}·(${P.x} − ${R.x}) − ${P.y} ≡ ${R.y} (mod ${curve.p})`
}

const ellipticCurves = {
  params: {
    p: { type: 'number', label: 'Field prime p', default: 97, min: 5, max: 1009, hint: 'A prime from 5 to 1,009' },
    a: { type: 'number', label: 'a', default: 2, min: 0, max: 1008, hint: 'Curve coefficient, 0 to p − 1' },
    b: { type: 'number', label: 'b', default: 3, min: 0, max: 1008, hint: 'Curve coefficient, 0 to p − 1' },
    px: { type: 'number', label: 'P (x)', default: 3, min: 0, max: 1008, hint: 'x coordinate of P' },
    py: { type: 'number', label: 'P (y)', default: 6, min: 0, max: 1008, hint: 'y coordinate of P' },
    qx: { type: 'number', label: 'Q (x)', default: 80, min: 0, max: 1008, hint: 'x coordinate of Q' },
    qy: { type: 'number', label: 'Q (y)', default: 10, min: 0, max: 1008, hint: 'y coordinate of Q' },
    k: { type: 'number', label: 'Scalar k', default: 7, min: 1, max: 1000000 },
    aliceSecret: { type: 'number', label: "Alice's secret", default: 13, min: 1, max: 1000000, hint: 'Teaching value for the toy ECDH' },
    bobSecret: { type: 'number', label: "Bob's secret", default: 29, min: 1, max: 1000000, hint: 'Teaching value for the toy ECDH' },
    view: { type: 'select', label: 'View', default: 'field', options: [{ value: 'field', label: 'field (points over F_p)' }, { value: 'real', label: 'real (chord and tangent over ℝ)' }] },
  },
  actions: [{ id: 'real-ecdh', label: 'Run real ECDH' }],
  validate(params) {
    const curve = { p: params.p, a: params.a, b: params.b }
    return curveError(curve) ?? pointError('P', { x: params.px, y: params.py }, curve) ?? pointError('Q', { x: params.qx, y: params.qy }, curve)
  },
  explain: [
    'An elliptic curve in short Weierstrass form is the set of points with y² = x³ + ax + b plus a point at infinity O, where 4a³ + 27b² ≠ 0. Points add by the chord-and-tangent rule: the line through P and Q meets the curve in a third point, and P + Q is its mirror image; doubling uses the tangent. Over a prime field F_p the same formulas run modulo p, the picture becomes a scattered set of points, and the Hasse bound gives |#E − (p + 1)| ≤ 2√p.',
    'Scalar multiplication kP uses double-and-add: one doubling per bit of k and one addition per 1 bit. The order of P is the smallest n with nP = O and divides the group order (Lagrange). Recovering k from kP is the elliptic-curve discrete logarithm problem: trivial on a toy curve where P has order 5, about 2¹²⁸ operations for the 256-bit curves P-256 (SP 800-186, FIPS 186-5) and Curve25519 (RFC 7748).',
    'ECDH: Alice publishes A = aG, Bob B = bG, and both compute abG. X25519 (RFC 7748) and P-256 ECDH (SP 800-56A Rev. 3) are the standard versions run here by Web Crypto; implementations must validate received points (invalid-curve attacks), use constant-time scalar multiplication and feed the shared secret through a KDF (SP 800-56C Rev. 2). Toy curves are teaching values only.',
  ],
  formulas: [
    { title: 'Curve', equation: 'y² = x³ + ax + b (mod p),  4a³ + 27b² ≢ 0' },
    { title: 'Addition (chord)', equation: 'λ = (y₂ − y₁)(x₂ − x₁)⁻¹,  x₃ = λ² − x₁ − x₂,  y₃ = λ(x₁ − x₃) − y₁' },
    { title: 'Doubling (tangent)', equation: 'λ = (3x₁² + a)(2y₁)⁻¹,  x₃ = λ² − 2x₁,  y₃ = λ(x₁ − x₃) − y₁' },
    { title: 'Hasse bound', equation: '|#E(F_p) − (p + 1)| ≤ 2√p' },
  ],
  async run(params, ctx) {
    const curve = { p: params.p, a: params.a, b: params.b }
    const P = { x: params.px, y: params.py }
    const Q = { x: params.qx, y: params.qy }
    const enumeration = enumeratePoints(curve)
    const distribution = orderDistribution(curve, enumeration)
    const sum = addPoints(P, Q, curve)
    const doubled = addPoints(P, P, curve)
    const multiple = scalarMultiply(params.k, P, curve)
    const order = pointOrder(P, curve)
    const multiples = subgroup(P, curve, order)
    const ecdh = toyEcdh(P, params.aliceSecret, params.bobSecret, curve)
    const qIndex = multiples.findIndex(point => samePoint(point, Q))
    let logSteps = null
    for (let j = 0; j < multiples.length; j++) if (samePoint(multiples[j], ecdh.A)) { logSteps = j + 1; break }
    const name = curveName(curve)
    const kBits = params.k.toString(2)
    const outputs = [
      { label: 'Curve', value: `${name}: ${enumeration.order} points (${enumeration.points.length} affine points plus O)` },
      { label: 'P + Q', value: `${formatPoint(sum.point)}: ${slopeDetail(sum, P, Q, curve)}`, mono: false },
      { label: '2P', value: `${formatPoint(doubled.point)}: ${slopeDetail(doubled, P, P, curve)}`, mono: false },
      { label: `${params.k}P by double-and-add`, value: `${formatPoint(multiple.point)} (k = ${kBits}₂: after the leading 1, ${kBits.length - 1} doublings and ${multiple.additions - 1} additions)` },
      { label: 'Order of P', value: `${order}: ${[...multiples.map((_, i) => (i ? `${i + 1}P` : 'P')), `${order}P = O`].slice(0, 8).join(', ')}${order > 7 ? ', …' : ''}` },
      { label: "Alice's public point A = aP", value: `${params.aliceSecret}P = ${formatPoint(ecdh.A)}` },
      { label: "Bob's public point B = bP", value: `${params.bobSecret}P = ${formatPoint(ecdh.B)}` },
      { label: 'Toy shared point', value: `a·B = ${formatPoint(ecdh.aliceShared)}, b·A = ${formatPoint(ecdh.bobShared)}`, tone: samePoint(ecdh.aliceShared, ecdh.bobShared) ? 'good' : 'bad' },
    ]
    const findings = [
      { tone: 'info', title: `#E = ${enumeration.order} lies in the Hasse interval [${enumeration.hasse.low}, ${enumeration.hasse.high}]`, detail: `p + 1 − #E = ${minus(enumeration.trace)} (the trace of Frobenius). ${distribution.cyclic ? 'Some point has order #E, so the group is cyclic.' : `The largest point order is ${distribution.maxOrder}, so the group is not cyclic.`}` },
      { tone: 'bad', title: `P has order ${order}: the toy ECDH is trivial to break`, detail: `Only ${order} multiples of P exist (O included), so the shared point is one of ${order} values. Trying jP for j = 1, 2, … finds Alice's secret modulo ${order}${logSteps ? `: ${logSteps}P = A after ${logSteps} additions (${params.aliceSecret} ≡ ${logSteps} mod ${order})` : ''}. Standard curves use base points of prime order near 2²⁵², where this search is infeasible.` },
    ]
    if (qIndex >= 0) findings.push({ tone: 'info', title: `Q = ${qIndex + 1}P`, detail: `Q lies in the subgroup generated by P${samePoint(doubled.point, Q) ? ', so 2P is Q itself and P + Q = 3P' : ''}.` })
    if (params.k >= order) findings.push({ tone: 'info', title: `${params.k}P = ${params.k % order}P`, detail: `Because P has order ${order}, ${params.k} ≡ ${params.k % order} (mod ${order}).` })
    const tables = [
      { title: `Multiples of P (the subgroup ⟨P⟩ of order ${order})`, columns: ['k', 'kP'], rows: [...multiples.slice(0, 60).map((point, i) => [i + 1, formatPoint(point)]), ...(order <= 60 ? [[order, 'O']] : [])] },
      { title: 'Number of points of each order', columns: ['Order', 'Points'], rows: distribution.counts.map(entry => [entry.order, entry.points]) },
    ]
    const byX = new Map()
    for (const point of enumeration.points) byX.set(point.x, [...(byX.get(point.x) ?? []), point.y])
    const pointRows = [...byX].slice(0, 200).map(([x, ys]) => [x, rhs(x, curve), ys.join(', ')])
    tables.push({ title: byX.size > 200 ? `Points of the curve (first 200 of ${byX.size} x values)` : `Points of the curve (${byX.size} x values have points)`, columns: ['x', 'x³ + ax + b mod p', 'y'], rows: pointRows })
    const trace = [
      { title: 'Count the points', detail: `For each x, x³ + ${curve.a}x + ${curve.b} mod ${curve.p} is a square for ${byX.size} values of x; with O there are ${enumeration.order} points.` },
      { title: 'P + Q (chord)', detail: `${slopeDetail(sum, P, Q, curve)}${coordinates(sum, P, Q, curve)}; P + Q = ${formatPoint(sum.point)}.` },
      { title: '2P (tangent)', detail: `${slopeDetail(doubled, P, P, curve)}${coordinates(doubled, P, P, curve)}; 2P = ${formatPoint(doubled.point)}.` },
    ]
    const stepOffset = trace.length
    multiple.steps.forEach((item, i) => trace.push({ title: `${params.k}P: bit ${i + 1} of ${kBits} is ${item.bit}`, detail: `Double: 2R = ${formatPoint(item.doubled)}.${item.bit ? ` Add P: ${formatPoint(item.doubled)} + P = ${formatPoint(item.value)}.` : ' Bit 0: no addition.'} R = ${formatPoint(item.value)}.` }))
    trace.push(
      { title: 'Order of P', detail: `Adding P repeatedly reaches O after ${order} steps, and ${order} divides #E = ${enumeration.order}.` },
      { title: 'Toy ECDH: public points', detail: `A = ${params.aliceSecret}P = ${formatPoint(ecdh.A)}, B = ${params.bobSecret}P = ${formatPoint(ecdh.B)}.` },
      { title: 'Toy ECDH: shared point', detail: `Alice computes ${params.aliceSecret}·B = ${formatPoint(ecdh.aliceShared)}; Bob computes ${params.bobSecret}·A = ${formatPoint(ecdh.bobShared)}.` },
    )
    const visual = {
      p: curve.p, a: curve.a, b: curve.b, order: enumeration.order,
      points: enumeration.points,
      subgroupKeys: multiples.map(point => `${point.x},${point.y}`),
      marks: [{ label: 'P', point: P }, { label: 'Q', point: Q }, { label: 'P + Q', point: sum.point }, { label: '2P', point: doubled.point }, { label: `${params.k}P`, point: multiple.point }],
      stepOffset,
      stepPoints: multiple.steps.map(item => item.value),
      real: realPicture(curve.a, curve.b, P),
    }
    let summary = `${name} has ${enumeration.order} points (O included). P + Q = ${formatPoint(sum.point)}${sum.lambda !== undefined ? ` (λ = ${sum.lambda})` : ''}, 2P = ${formatPoint(doubled.point)}${doubled.lambda !== undefined ? ` (λ = ${doubled.lambda})` : ''}, ${params.k}P = ${formatPoint(multiple.point)}; P has order ${order}.`
    let labels = ['toy']
    const metrics = [
      { label: 'Points #E (with O)', value: enumeration.order },
      { label: 'Order of P', value: order },
      { label: 'Cofactor #E / ord(P)', value: enumeration.order / order },
      { label: `${params.k}P`, value: formatPoint(multiple.point) },
    ]
    const secrets = []
    if (ctx.action === 'real-ecdh') {
      for (const curveName of ['X25519', 'P-256']) {
        const run = await ecdhRun(ctx.subtle, curveName)
        const aliceHex = bytesToHex(run.aliceShared), bobHex = bytesToHex(run.bobShared)
        secrets.push(aliceHex, bobHex)
        outputs.push(
          { label: `${curveName}: Alice's public key (${run.alicePublic.length} bytes)`, value: bytesToHex(run.alicePublic) },
          { label: `${curveName}: Bob's public key (${run.bobPublic.length} bytes)`, value: bytesToHex(run.bobPublic) },
          { label: `${curveName}: Alice's shared secret`, value: aliceHex, secret: true },
          { label: `${curveName}: Bob's shared secret`, value: bobHex, secret: true },
        )
        metrics.push({ label: `${curveName} secrets match`, value: run.match ? 'yes' : 'no', tone: run.match ? 'good' : 'bad' })
        trace.push({ title: `Real ${curveName} ECDH`, detail: `Fresh key pairs with non-extractable private keys; each side derived 32 bytes from its private key and the other's public key; the secrets ${run.match ? 'match' : 'differ'}.` })
      }
      findings.unshift({ tone: 'good', title: 'Real ECDH: both shared secrets match', detail: 'X25519 (RFC 7748) and P-256 ECDH (SP 800-56A Rev. 3) ran in Web Crypto with fresh keys, so the values change on every run. The shared secrets stay in this tab and are never exported; a protocol passes them through a KDF such as HKDF before use.' })
      labels = ['toy', 'standard']
      summary = `${summary} Real X25519 and P-256 ECDH with fresh keys produced matching 32-byte shared secrets.`
    }
    return { summary, labels, metrics, outputs, tables, findings, trace, visual, ...(secrets.length ? { secrets } : {}) }
  },
  View: CurveView,
}

export const TOOLS = { rsa, signatures, 'elliptic-curves': ellipticCurves }
