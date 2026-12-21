/**
 * Protocol simulator tool key-exchange (course 15): finite-field Diffie–Hellman in teaching groups with
 * a passive observer (bounded discrete logarithm), an active man in the middle and share
 * authentication, plus a real X25519 exchange by Web Crypto. Tool interface: docs/CRYPTOGRAPHY.md §6.1.
 */
import { useI18n } from '../../../../i18n/index.jsx'
import { bytesToHex } from '../../../../engine/cryptography/bytes.js'
import { factorize, formatFactors, modPow, toBigInt } from '../../../../engine/cryptography/math.js'
import {
  DH_GROUPS, MAX_LOG_STEPS, authenticateShares, babyStepGiantStep, bruteForceLog, exchange, groupStructure, manInTheMiddle, residueLeaks,
  secretError, x25519Exchange,
} from '../../../../engine/cryptography/dh.js'

/** Runs an engine generator to the end, pausing between chunks so the page can paint. */
async function drive(generator, ctx) {
  let next = generator.next()
  while (!next.done) {
    await ctx.pause()
    next = generator.next()
  }
  return next.value
}

const GROUP_OPTIONS = [
  { value: 'p23', label: 'p23 (p = 23, g = 5)' },
  { value: 'p2039', label: 'p2039 (p = 2039, g = 7)' },
  { value: 'p1000003', label: 'p1000003 (p = 1,000,003, g = 2)' },
]
const ATTACKERS = [
  { value: 'none', label: 'None' },
  { value: 'passive', label: 'Passive (eavesdropper)' },
  { value: 'active', label: 'Active (man in the middle)' },
]

const powDetail = (steps, base, modulus) => steps.steps.map((step, i) => `bit ${i + 1} = ${step.bit}: ${step.bit ? `${step.squared}·${base}` : `${step.squared}`} → ${step.value}`).join('; ') + ` (mod ${modulus})`
const powers = n => n.toLocaleString('en-US')

function FlowRow({ left, message, right, tone }) {
  return <div className="cl-flow-row"><span>{left}</span><span className={`cl-flow-msg ${tone ? `is-${tone}` : ''}`}>{message}</span><span>{right}</span></div>
}

function ExchangeView({ result }) {
  const { t } = useI18n()
  const flow = result.visual?.flow
  if (!flow) return null
  return <div className="cl-visual" role="group" aria-label={t(flow.label)}>
    <div className="cl-flow">
      <FlowRow left={<strong>{t('Alice')}</strong>} message={t(flow.middle)} right={<strong>{t('Bob')}</strong>} />
      {flow.rows.map((row, index) => <FlowRow key={index} left={t(row.left ?? '')} message={t(row.message)} right={t(row.right ?? '')} tone={row.tone} />)}
    </div>
  </div>
}

const keyExchange = {
  params: {
    group: { type: 'select', label: 'Group', default: 'p23', options: GROUP_OPTIONS },
    a: { type: 'text', label: "Alice's secret a", default: '6', maxLength: 7, pattern: /^\d+$/, required: true, mono: true, hint: 'Teaching value from 1 to p − 2' },
    b: { type: 'text', label: "Bob's secret b", default: '15', maxLength: 7, pattern: /^\d+$/, required: true, mono: true, hint: 'Teaching value from 1 to p − 2' },
    attacker: { type: 'select', label: 'Attacker', default: 'none', options: ATTACKERS },
    authenticate: { type: 'checkbox', label: 'Authenticate the key shares', default: false },
  },
  actions: [{ id: 'real-x25519', label: 'Run real X25519' }],
  validate(params) {
    const { p } = DH_GROUPS[params.group]
    return secretError(params.a, "Alice's secret a", p) ?? secretError(params.b, "Bob's secret b", p)
  },
  explain: [
    'Diffie–Hellman: Alice and Bob agree on a prime p and a base g, keep secret exponents a and b, and exchange A = gᵃ mod p and B = gᵇ mod p. Both compute the same value gᵃᵇ mod p (Bᵃ = Aᵇ) without ever sending it. An eavesdropper sees p, g, A and B and must solve a discrete logarithm, which a teaching group allows in milliseconds.',
    'Real finite-field groups use primes of 2048 bits or more with a large prime-order subgroup (RFC 7919 ffdhe groups, SP 800-56A Rev. 3), and receivers check that each share lies in that subgroup. When g generates the whole group Z_p*, every small factor of p − 1 leaks part of the exponent (the first step of Pohlig–Hellman). Modern protocols use X25519 (RFC 7748), whose discrete logarithm takes about 2¹²⁶ operations.',
    'Unauthenticated Diffie–Hellman falls to an active attacker: Mallory replaces each share with her own and ends up sharing one key with Alice and another with Bob, relaying and reading everything. The fix is authentication: each side signs its share (or the transcript) with a long-term key the other side already trusts, as TLS 1.3 does with CertificateVerify. Signatures stop substitution, not eavesdropping on a weak group.',
  ],
  formulas: [
    { title: 'Key shares', equation: 'A = gᵃ mod p,  B = gᵇ mod p' },
    { title: 'Shared secret', equation: 'K = Bᵃ mod p = Aᵇ mod p = gᵃᵇ mod p' },
    { title: 'Leak through a small factor q of the order n', equation: 'A^(n/q) = (g^(n/q))^(a mod q)' },
    { title: 'Baby-step giant-step', equation: 'm = ⌈√n⌉,  gʲ (j < m) in a table,  h·(g⁻ᵐ)ⁱ until a match,  x = i·m + j' },
  ],
  async run(params, ctx) {
    if (ctx.action === 'real-x25519') return realX25519(params, ctx)
    const { p, g } = DH_GROUPS[params.group]
    const a = toBigInt(params.a), b = toBigInt(params.b)
    const structure = groupStructure(g, p)
    const honest = exchange({ p, g, a, b })
    const { A, B } = honest
    const leakPrimes = structure.smallFactors.filter(q => q * q < structure.order)
    const leaks = residueLeaks(g, A, p, structure.order, leakPrimes)
    const leaksB = residueLeaks(g, B, p, structure.order, leakPrimes)
    const leakText = [...leaks.map(leak => `a mod ${leak.q} = ${leak.residue}`), ...leaksB.map(leak => `b mod ${leak.q} = ${leak.residue}`)].join(', ')
    const outputs = [
      { label: 'Public parameters', value: `p = ${p}, g = ${g}; g has order ${structure.order} = ${formatFactors(factorize(structure.order).factors)}` },
      { label: 'Alice sends A = gᵃ mod p', value: `${g}^${a} mod ${p} = ${A}` },
      { label: 'Bob sends B = gᵇ mod p', value: `${g}^${b} mod ${p} = ${B}` },
    ]
    const findings = []
    const trace = [
      { title: 'Public parameters', detail: `p = ${p} and g = ${g}. The order of g is ${structure.order}${structure.generatesAll ? ' = p − 1: g generates the whole group' : ''}; p − 1 = ${formatFactors(structure.factors)}.` },
      { title: 'Alice computes A = gᵃ mod p', detail: `Square-and-multiply over a = ${a.toString(2)}₂: ${powDetail(honest.steps.A, g, p)}. A = ${A}.` },
      { title: 'Bob computes B = gᵇ mod p', detail: `Square-and-multiply over b = ${b.toString(2)}₂: ${powDetail(honest.steps.B, g, p)}. B = ${B}.` },
    ]
    const rows = [{ left: `a = ${a}`, message: `A = ${A} →`, right: '' }, { left: '', message: `← B = ${B}`, right: `b = ${b}` }]
    let middle = 'public channel'
    let aliceKey = honest.aliceKey, bobKey = honest.bobKey
    let receivedByBob = A, receivedByAlice = B
    let mitm = null

    if (params.attacker === 'active') {
      mitm = manInTheMiddle({ p, g, a, b })
      receivedByBob = mitm.M1
      receivedByAlice = mitm.M2
      middle = 'Mallory sits in the middle'
      rows.splice(0, 2,
        { left: `a = ${a}`, message: `A = ${A} → Mallory → M₁ = ${mitm.M1} →`, right: '', tone: 'bad' },
        { left: '', message: `← M₂ = ${mitm.M2} ← Mallory ← B = ${B}`, right: `b = ${b}`, tone: 'bad' },
      )
      outputs.push({ label: "Mallory's secrets (teaching values)", value: `m₁ = ${mitm.m1} (posing as Alice to Bob), m₂ = ${mitm.m2} (posing as Bob to Alice)` })
      trace.push(
        { title: 'Mallory replaces A', detail: `She keeps A = ${A} and sends Bob M₁ = ${g}^${mitm.m1} mod ${p} = ${mitm.M1}.` },
        { title: 'Mallory replaces B', detail: `She keeps B = ${B} and sends Alice M₂ = ${g}^${mitm.m2} mod ${p} = ${mitm.M2}.` },
      )
      const confined = modPow(p - 1n, a, p)
      findings.push({ tone: 'warn', title: 'Validate received shares', detail: `Mallory could even send p − 1 = ${p - 1n}, an element of order 2: Alice's key would be (p − 1)^a mod p = ${confined}, one of only two values. SP 800-56A Rev. 3 §5.6.2.3 requires 1 < y < p − 1 and, in a prime-order subgroup of order q, y^q ≡ 1.` })
    }

    let auth = null
    if (params.authenticate) {
      auth = authenticateShares({ p, g, A, B, receivedByBob, receivedByAlice })
      outputs.push(
        { label: "Alice's toy signature on A (teaching RSA key, n = 3233)", value: `h = ${auth.aliceSignature.h}, s = ${auth.aliceSignature.s}` },
        { label: "Bob's toy signature on B (teaching RSA key, n = 5609)", value: `h = ${auth.bobSignature.h}, s = ${auth.bobSignature.s}` },
        { label: 'Bob checks the share he received', value: `${receivedByBob}: ${auth.bobCheck.valid ? 'signature valid' : 'signature invalid, exchange rejected'}`, tone: auth.bobCheck.valid ? 'good' : 'bad' },
        { label: 'Alice checks the share she received', value: `${receivedByAlice}: ${auth.aliceCheck.valid ? 'signature valid' : 'signature invalid, exchange rejected'}`, tone: auth.aliceCheck.valid ? 'good' : 'bad' },
      )
      rows.push(
        { left: 'signs A', message: `signature on A → ${auth.bobCheck.valid ? '✓ verified' : '✗ does not match the received share'}`, right: auth.bobCheck.valid ? 'accepts' : 'rejects', tone: auth.bobCheck.valid ? 'good' : 'bad' },
        { left: auth.aliceCheck.valid ? 'accepts' : 'rejects', message: `${auth.aliceCheck.valid ? '✓ verified' : '✗ does not match the received share'} ← signature on B`, right: 'signs B', tone: auth.aliceCheck.valid ? 'good' : 'bad' },
      )
      trace.push(
        { title: 'Alice and Bob sign their shares', detail: `Alice signs "DH share from Alice to Bob: p=${p}, g=${g}, share=${A}" (h = ${auth.aliceSignature.h}, s = ${auth.aliceSignature.s}); Bob signs his share B = ${B} (h = ${auth.bobSignature.h}, s = ${auth.bobSignature.s}).` },
        { title: 'Each side verifies the share it received', detail: `Bob: share ${receivedByBob} → ${auth.bobCheck.valid ? 'valid' : 'invalid'}; Alice: share ${receivedByAlice} → ${auth.aliceCheck.valid ? 'valid' : 'invalid'}.` },
      )
      if (mitm) {
        findings.unshift(auth.bobCheck.valid || auth.aliceCheck.valid
          ? { tone: 'bad', title: 'A toy signature collided', detail: 'The 12-bit toy hash matched by chance, so a substituted share passed: real signatures (Ed25519, RSA-PSS 2048) make this infeasible.' }
          : { tone: 'good', title: 'Substitution detected: the exchange is rejected', detail: `Mallory cannot sign M₁ = ${mitm.M1} as Alice or M₂ = ${mitm.M2} as Bob, so the forwarded signatures do not match the shares they arrived with. Alice and Bob abort instead of using a key Mallory knows. The toy keys only illustrate this: n = 3233 factors instantly, so use Run real X25519 for Ed25519 signatures.` })
      } else {
        findings.push({ tone: 'good', title: 'Both signatures verify', detail: 'Each share arrived unchanged and carries a valid signature from its sender.' })
      }
    }

    const aliceRejects = auth && !auth.aliceCheck.valid
    const bobRejects = auth && !auth.bobCheck.valid
    if (mitm) {
      aliceKey = mitm.aliceKey
      bobKey = mitm.bobKey
      outputs.push(
        { label: "Alice's key M₂ᵃ mod p", value: aliceRejects ? `${aliceKey} (rejected, not used)` : `${aliceKey} (shared with Mallory: A^m₂ = ${mitm.malloryWithAlice})`, tone: 'bad' },
        { label: "Bob's key M₁ᵇ mod p", value: bobRejects ? `${bobKey} (rejected, not used)` : `${bobKey} (shared with Mallory: B^m₁ = ${mitm.malloryWithBob})`, tone: 'bad' },
      )
      if (!auth) findings.unshift({ tone: 'bad', title: 'Two different keys, both known to Mallory', detail: `Alice holds ${aliceKey} and Bob holds ${bobKey} instead of the common ${mitm.honestKey}. Mallory computed both, so she can decrypt, read, re-encrypt and forward every message. Turn on Authenticate the key shares.` })
      trace.push(
        { title: "Alice computes her key", detail: `M₂^a = ${mitm.M2}^${a} mod ${p} = ${aliceKey}; Mallory computes A^m₂ = ${mitm.malloryWithAlice}.` },
        { title: "Bob computes his key", detail: `M₁^b = ${mitm.M1}^${b} mod ${p} = ${bobKey}; Mallory computes B^m₁ = ${mitm.malloryWithBob}.` },
      )
      rows.push({ left: `key ${aliceKey}${aliceRejects ? ' (rejected)' : ''}`, message: `Mallory knows ${mitm.malloryWithAlice} and ${mitm.malloryWithBob}`, right: `key ${bobKey}${bobRejects ? ' (rejected)' : ''}`, tone: 'bad' })
    } else {
      outputs.push(
        { label: "Alice's key Bᵃ mod p", value: `${B}^${a} mod ${p} = ${aliceKey}`, tone: aliceKey === bobKey ? 'good' : 'bad' },
        { label: "Bob's key Aᵇ mod p", value: `${A}^${b} mod ${p} = ${bobKey}`, tone: aliceKey === bobKey ? 'good' : 'bad' },
      )
      trace.push(
        { title: "Alice computes Bᵃ mod p", detail: `${powDetail(honest.steps.alice, B, p)}. Key ${aliceKey}.` },
        { title: "Bob computes Aᵇ mod p", detail: `${powDetail(honest.steps.bob, A, p)}. Key ${bobKey}.` },
      )
      rows.push({ left: `key ${aliceKey}`, message: aliceKey === bobKey ? 'same key on both sides' : 'keys differ', right: `key ${bobKey}`, tone: aliceKey === bobKey ? 'good' : 'bad' })
    }

    const metrics = [
      { label: 'A', value: A },
      { label: 'B', value: B },
      { label: "Alice's key", value: aliceKey, tone: aliceKey === bobKey ? 'good' : 'bad' },
      { label: "Bob's key", value: bobKey, tone: aliceKey === bobKey ? 'good' : 'bad' },
      { label: 'Order of g', value: structure.order },
    ]

    if (params.attacker === 'passive') {
      middle = 'Eve listens'
      const fromA = await drive(bruteForceLog(g, A, p), ctx)
      const fromB = await drive(bruteForceLog(g, B, p), ctx)
      const bsgs = babyStepGiantStep(g, A, p, structure.order)
      const via = fromA.found ? { base: B, x: fromA.x } : fromB.found ? { base: A, x: fromB.x } : null
      const recovered = via ? modPow(via.base, via.x, p) : null
      outputs.push(
        { label: "Observer's brute force on A", value: fromA.found ? `g^x = ${A} at x = ${fromA.x} after ${powers(fromA.steps)} steps` : `not found within ${powers(fromA.limit)} steps` },
        { label: "Observer's brute force on B", value: fromB.found ? `g^x = ${B} at x = ${fromB.x} after ${powers(fromB.steps)} steps` : `not found within ${powers(fromB.limit)} steps` },
        { label: 'Observer computes the shared secret', value: via ? `${via.base}^${via.x} mod ${p} = ${recovered}` : 'not recovered', tone: recovered === honest.aliceKey ? 'bad' : undefined },
        { label: 'Baby-step giant-step on A', value: bsgs.found ? `x = ${bsgs.x} after ${powers(bsgs.steps)} steps (m = ⌈√${structure.order}⌉ = ${bsgs.m})` : 'not found' },
      )
      metrics.push(
        { label: "Observer's search steps", value: Math.min(fromA.steps, fromB.steps), unit: `of ${powers(MAX_LOG_STEPS)} allowed` },
        { label: 'Brute force, worst case', value: powers(structure.order - 1n), unit: 'steps (order of g − 1)' },
        { label: 'Baby-step giant-step, worst case', value: powers(2 * Number(bsgs.m)), unit: 'steps' },
      )
      findings.unshift({ tone: 'bad', title: 'The eavesdropper computed the shared secret', detail: `From the public A = ${A} the observer found a = ${fromA.x ?? '?'} in ${powers(fromA.steps)} steps${fromB.found ? ` (and b = ${fromB.x} from B = ${B} in ${powers(fromB.steps)})` : ''}, then the key ${recovered}. The search is bounded to 2²⁴ = ${powers(MAX_LOG_STEPS)} steps and grows with the group; baby-step giant-step needs only about 2√n = ${powers(2 * Number(bsgs.m))}. Real groups have 2048-bit p or use X25519, where no search is feasible.` })
      trace.push(
        { title: 'Observer: brute-force discrete log of A', detail: `Try x = 1, 2, … until ${g}^x ≡ ${A} (mod ${p}): x = ${fromA.x ?? 'not found'} after ${powers(fromA.steps)} steps (bound ${powers(MAX_LOG_STEPS)}).` },
        { title: 'Observer: the shared secret', detail: `B^x = ${B}^${fromA.x ?? '?'} mod ${p} = ${recovered ?? '?'}, the same key as Alice and Bob.` },
      )
      rows.splice(2, 0, { left: '', message: `Eve recovers a = ${fromA.x ?? '?'} and the key ${recovered ?? '?'}`, right: '', tone: 'bad' })
    }

    findings.push({ tone: leaks.length ? 'warn' : 'info', title: structure.generatesAll ? `g = ${g} generates the whole group of order p − 1 = ${structure.order}` : `g = ${g} has order ${structure.order}`, detail: `p − 1 = ${formatFactors(structure.factors)}${structure.safePrime ? ` (p = 2·${(p - 1n) / 2n} + 1 is a safe prime)` : ''}. Because g is a primitive root rather than a generator of a prime-order subgroup, A = gᵃ leaks its exponent through the small factor${leaks.length > 1 ? 's' : ''} of the order, and so does B = gᵇ (Pohlig–Hellman): A^(n/q) reveals a mod q. Here: ${leakText || 'nothing extra'}. Standard groups use a large prime-order subgroup${structure.safePrime ? `, here generated by g² = ${modPow(g, 2n, p)} of order ${(p - 1n) / 2n}` : ''}.` })
    if (leaks.length) outputs.push({ label: 'Leaked by A and B alone (small factors of the order)', value: leakText })

    const summary = mitm
      ? auth && !auth.aliceCheck.valid && !auth.bobCheck.valid
        ? `In ${params.group} Mallory substituted both shares, but the signed shares did not verify, so Alice and Bob rejected the exchange.`
        : `In ${params.group} Mallory substituted both shares: Alice holds ${aliceKey} and Bob holds ${bobKey}, and Mallory knows both keys.`
      : `In ${params.group} (p = ${p}, g = ${g}) Alice sends A = ${A}, Bob sends B = ${B}, and both compute the shared secret ${aliceKey}.${params.attacker === 'passive' ? ' The passive observer recovered it by brute-force discrete logarithm.' : ''}`
    return {
      summary,
      labels: ['toy'],
      metrics,
      outputs,
      findings,
      tables: [{ title: 'Subgroups and what a share leaks', columns: ['Prime factor q of p − 1', 'Divides the order of g', 'A reveals a mod q'], rows: structure.factors.map(({ p: q }) => [q, structure.order % q === 0n ? 'yes' : 'no', leaks.find(leak => leak.q === q) ? `yes: ${leaks.find(leak => leak.q === q).residue}` : q * q < structure.order ? 'no' : 'not cheaply (large factor)']) }],
      trace,
      visual: { flow: { middle, rows, label: `Key exchange in ${params.group}: ${rows.map(row => [row.left, row.message, row.right].filter(Boolean).join(' ')).join('; ')}` } },
    }
  },
  View: ExchangeView,
}

async function realX25519(params, ctx) {
  const honest = await x25519Exchange(ctx.subtle, { authenticate: params.authenticate })
  const outputs = [
    { label: "Alice's X25519 public key (32 bytes)", value: bytesToHex(honest.alicePublic) },
    { label: "Bob's X25519 public key (32 bytes)", value: bytesToHex(honest.bobPublic) },
    { label: "Alice's shared secret (32 bytes)", value: bytesToHex(honest.aliceKey), secret: true },
    { label: "Bob's shared secret (32 bytes)", value: bytesToHex(honest.bobKey), secret: true },
  ]
  const secrets = [...honest.secretsHex]
  const findings = [{ tone: honest.match ? 'good' : 'bad', title: honest.match ? 'Both 32-byte shared secrets match' : 'The shared secrets differ', detail: 'X25519 (RFC 7748) ran in Web Crypto with fresh key pairs whose private keys are not extractable. The secrets stay in this tab and are never exported; a protocol derives its keys from them with HKDF (SP 800-56C Rev. 2).' }]
  const trace = [
    { title: 'Generate X25519 key pairs', detail: 'Alice and Bob each generate a fresh key pair; the 32-byte public keys are exchanged.' },
    { title: 'Derive the shared secret', detail: `Each side combines its private key with the other's public key: the secrets ${honest.match ? 'match' : 'differ'}.` },
  ]
  const rows = [
    { left: 'fresh key pair', message: `public key ${bytesToHex(honest.alicePublic).slice(0, 12)}… →`, right: '' },
    { left: '', message: `← public key ${bytesToHex(honest.bobPublic).slice(0, 12)}…`, right: 'fresh key pair' },
    { left: '32-byte secret', message: honest.match ? 'secrets match' : 'secrets differ', right: '32-byte secret', tone: honest.match ? 'good' : 'bad' },
  ]
  if (honest.auth) {
    outputs.push(
      { label: "Alice's Ed25519 identity key (32 bytes)", value: bytesToHex(honest.auth.alicePublic) },
      { label: "Alice's signature on her share (64 bytes)", value: bytesToHex(honest.auth.aliceSignature) },
      { label: "Bob's signature on his share (64 bytes)", value: bytesToHex(honest.auth.bobSignature) },
      { label: 'Signatures verified', value: honest.auth.aliceAccepts && honest.auth.bobAccepts ? 'both valid' : 'rejected', tone: honest.auth.aliceAccepts && honest.auth.bobAccepts ? 'good' : 'bad' },
    )
    trace.push({ title: 'Sign and verify the shares (Ed25519)', detail: 'Each side signs its X25519 public key with a fresh Ed25519 identity key (RFC 8032); the receiver verifies before deriving.' })
  }
  findings.push({ tone: 'good', title: 'No brute-force search is offered', detail: 'The eavesdropper sees both 32-byte public keys, but recovering a private key is a discrete logarithm in a group of order about 2²⁵²: Pollard\'s rho needs about 2¹²⁶ operations, far beyond the 2²⁴-step toy search (and beyond any computer). A large quantum computer running Shor\'s algorithm would break it, which is why hybrid ML-KEM key exchange is being deployed.' })
  let summary = `Real X25519: Alice's and Bob's 32-byte shared secrets ${honest.match ? 'match' : 'differ'}${honest.auth ? ' and both Ed25519-signed shares verified' : ''}.`
  if (params.attacker === 'active') {
    const attacked = await x25519Exchange(ctx.subtle, { attacker: 'active', authenticate: params.authenticate })
    secrets.push(...attacked.secretsHex)
    outputs.push(
      { label: "Mallory's share sent to Bob (32 bytes)", value: bytesToHex(attacked.malloryToBob) },
      { label: "Mallory's share sent to Alice (32 bytes)", value: bytesToHex(attacked.malloryToAlice) },
    )
    if (attacked.auth) {
      outputs.push({ label: 'Under attack: signature checks', value: `Bob ${attacked.auth.bobAccepts ? 'accepts' : 'rejects'}, Alice ${attacked.auth.aliceAccepts ? 'accepts' : 'rejects'}`, tone: attacked.auth.bobAccepts || attacked.auth.aliceAccepts ? 'bad' : 'good' })
      findings.unshift({ tone: attacked.auth.bobAccepts || attacked.auth.aliceAccepts ? 'bad' : 'good', title: 'Ed25519 signatures detect the substitution', detail: 'In a second exchange Mallory replaced both X25519 shares and forwarded the genuine signatures, which do not cover her keys; Alice and Bob reject before deriving any key.' })
      summary += ' A second exchange under attack was rejected: the signatures did not match Mallory\'s shares.'
      rows.push({ left: attacked.auth.aliceAccepts ? 'accepts' : 'rejects', message: 'Mallory substitutes both shares', right: attacked.auth.bobAccepts ? 'accepts' : 'rejects', tone: 'good' })
    } else {
      outputs.push(
        { label: 'Under attack: Alice\'s secret (shared with Mallory)', value: bytesToHex(attacked.aliceKey), secret: true },
        { label: 'Under attack: Bob\'s secret (shared with Mallory)', value: bytesToHex(attacked.bobKey), secret: true },
        { label: 'Under attack: Alice and Bob agree?', value: attacked.match ? 'yes' : 'no: two different keys', tone: attacked.match ? 'good' : 'bad' },
      )
      findings.unshift({ tone: 'bad', title: 'Real X25519 is just as exposed to an active attacker', detail: 'In a second exchange Mallory replaced both shares: Alice and Bob derived two different secrets and Mallory holds both. A strong group does not authenticate anyone: turn on Authenticate the key shares.' })
      summary += ' A second exchange under attack left Alice and Bob with two different secrets, both known to Mallory.'
      rows.push({ left: 'secret shared with Mallory', message: 'Mallory substitutes both shares', right: 'secret shared with Mallory', tone: 'bad' })
    }
    trace.push({ title: 'Second exchange with Mallory in the middle', detail: attacked.auth ? 'The substituted shares fail signature verification.' : 'Each side derives a secret with Mallory instead of with each other.' })
  }
  return {
    summary,
    labels: ['standard'],
    metrics: [
      { label: 'Public key', value: 32, unit: 'bytes' },
      { label: 'Shared secret', value: 32, unit: 'bytes' },
      { label: 'Secrets match', value: honest.match ? 'yes' : 'no', tone: honest.match ? 'good' : 'bad' },
    ],
    outputs,
    findings,
    trace,
    secrets,
    visual: { flow: { middle: params.attacker === 'active' ? 'public channel, then Mallory' : 'public channel', rows, label: `Real X25519 exchange: ${summary}` } },
  }
}

export const KEY_EXCHANGE = { 'key-exchange': keyExchange }
