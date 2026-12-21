/**
 * Protocol simulator tools: secure-messaging (course 16), security-games (18), tls (21) and
 * document-exchange (24). Tool interface and result shape: docs/CRYPTOGRAPHY.md §6.1.
 *
 * secure-messaging and document-exchange run real Web Crypto (Ed25519, X25519, HKDF-SHA-256,
 * AES-256-GCM) with keys generated for each run: private keys are non-extractable and nothing is
 * stored. The shared secrets the lab displays are marked secret and listed in result.secrets, so
 * exports drop them. security-games is a seeded model on the educational AES and HMAC
 * (engine/cryptography/games.js); tls models the handshake and recomputes RFC 8448's key schedule
 * (engine/cryptography/tls13.js).
 */
import { useI18n } from '../../../../i18n/index.jsx'
import { bytesToHex, concatBytes, fromUtf8, hexToBytes, utf8 } from '../../../../engine/cryptography/bytes.js'
import { GAME_MESSAGES, MAX_TRIALS, SCHEMES, advantageInterval, createGame } from '../../../../engine/cryptography/games.js'
import { RFC8448_SIMPLE, rfc8448KeySchedule } from '../../../../engine/cryptography/tls13.js'

const hex = bytesToHex
const EMPTY = new Uint8Array(0)
const short = (value, length = 24) => (String(value).length > length ? `${String(value).slice(0, length)}…` : String(value))
const fixed = (value, digits = 3) => Number(value).toFixed(digits)
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

function needSubtle(ctx) {
  if (!ctx?.subtle) throw new Error('This tool needs Web Crypto, which browsers offer only in a secure context (HTTPS or localhost).')
  return ctx.subtle
}

const rawPublic = async (subtle, key) => new Uint8Array(await subtle.exportKey('raw', key))
const importHkdf = (subtle, bytes) => subtle.importKey('raw', bytes, 'HKDF', false, ['deriveBits', 'deriveKey'])
const hkdfParams = (salt, info) => ({ name: 'HKDF', hash: 'SHA-256', salt, info: utf8(info) })
const sha256 = async (subtle, bytes) => new Uint8Array(await subtle.digest('SHA-256', bytes))
const u32 = n => Uint8Array.of(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255)
const generateEd25519 = subtle => subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify'])
const generateX25519 = subtle => subtle.generateKey({ name: 'X25519' }, false, ['deriveBits'])
const sign = async (subtle, privateKey, data) => new Uint8Array(await subtle.sign({ name: 'Ed25519' }, privateKey, data))

async function verifyEd25519(subtle, publicBytes, signature, data) {
  try {
    const key = await subtle.importKey('raw', publicBytes, { name: 'Ed25519' }, true, ['verify'])
    return await subtle.verify({ name: 'Ed25519' }, key, signature, data)
  } catch {
    return false
  }
}

async function x25519(subtle, privateKey, publicBytes) {
  const publicKey = await subtle.importKey('raw', publicBytes, { name: 'X25519' }, true, [])
  return new Uint8Array(await subtle.deriveBits({ name: 'X25519', public: publicKey }, privateKey, 256))
}

function flipBit(bytes, index = 0) {
  const copy = Uint8Array.from(bytes)
  copy[index] ^= 0x01
  return copy
}

/** Message-sequence diagram: one row per message, the current Step outlined. */
function FlowView({ rows, step, title, left, right }) {
  const { t } = useI18n()
  if (!rows?.length) return null
  return <div className="cl-visual" role="group" aria-label={t(title)}>
    <div className="cl-flow">
      <div className="cl-flow-row" aria-hidden="true">
        <strong>{t(left)}</strong>
        <span className="cl-hint" style={{ textAlign: 'center' }}>{t('network')}</span>
        <strong style={{ textAlign: 'right' }}>{t(right)}</strong>
      </div>
      {rows.map((row, index) => {
        const current = row.step !== undefined && row.step === step
        return <div key={index} className="cl-flow-row">
          <span>{row.left ? t(row.left) : ''}</span>
          <div className={`cl-flow-msg ${row.tone ? `is-${row.tone}` : ''}`} aria-current={current ? 'step' : undefined} style={current ? { outline: '2px solid var(--wb-accent)', outlineOffset: 1 } : undefined}>
            <div>{t(row.msg)}</div>
            {row.note && <small className="cl-hint">{t(row.note)}</small>}
          </div>
          <span style={{ textAlign: 'right' }}>{row.right ? t(row.right) : ''}</span>
        </div>
      })}
    </div>
  </div>
}

/* ───────────────────────────── secure-messaging (course 16) ───────────────────────────── */

const PROTOCOL = 'voltquest-messaging-v1'
const MAX_MESSAGES = 12
const MAX_MESSAGE_LENGTH = 120
/** A receiver derives at most this many ratchet steps ahead, so a forged header cannot make it loop. */
const MAX_SKIP = 50
const NAMES = { alice: 'Alice', bob: 'Bob' }

/** "Hi Bob|Bob: Hello" → [{ from, to, text }]; a leading "Bob:" sends the message from Bob. */
export function parseMessages(text) {
  return String(text ?? '').split('|').map(item => item.trim()).filter(Boolean).map(item => {
    const match = /^(alice|bob)\s*:\s*/i.exec(item)
    const from = match && match[1].toLowerCase() === 'bob' ? 'bob' : 'alice'
    return { from, to: from === 'alice' ? 'bob' : 'alice', text: match ? item.slice(match[0].length).trim() : item }
  })
}

/** The direction the attacker targets: the one with more messages (Alice's on a tie). */
function mainSender(list) {
  const count = from => list.filter(item => item.from === from).length
  return count('bob') > count('alice') ? 'bob' : 'alice'
}

/** 96-bit AES-GCM nonce = 32-bit epoch ‖ 64-bit counter: never repeats in a direction. */
function messageNonce(epoch, counter) {
  const nonce = new Uint8Array(12)
  const view = new DataView(nonce.buffer)
  view.setUint32(0, epoch)
  view.setBigUint64(4, BigInt(counter))
  return nonce
}

/**
 * One direction's symmetric ratchet: chain key cₑ for epoch e, cₑ₊₁ = HKDF(cₑ, "ratchet step") and the
 * AES-256-GCM key of epoch e = HKDF(cₑ, "message key"). Chain keys live as non-extractable HKDF keys;
 * commit(e) deletes every older chain key, so a later compromise cannot recover earlier messages.
 */
async function createChain(subtle, root, salt, label) {
  const first = new Uint8Array(await subtle.deriveBits(hkdfParams(salt, `${PROTOCOL} chain ${label}`), root, 256))
  const chains = new Map([[0, await importHkdf(subtle, first)]])
  first.fill(0)
  let oldest = 0
  async function chainKey(epoch) {
    if (epoch < oldest || epoch - oldest > MAX_SKIP) return null
    let latest = Math.max(...chains.keys())
    while (latest < epoch) {
      const next = new Uint8Array(await subtle.deriveBits(hkdfParams(EMPTY, `${PROTOCOL} ratchet step`), chains.get(latest), 256))
      chains.set(latest + 1, await importHkdf(subtle, next))
      next.fill(0)
      latest += 1
    }
    return chains.get(epoch)
  }
  return {
    async messageKey(epoch, usage) {
      const key = await chainKey(epoch)
      return key && subtle.deriveKey(hkdfParams(EMPTY, `${PROTOCOL} message key`), key, { name: 'AES-GCM', length: 256 }, false, [usage])
    },
    /** A public 64-bit identifier of the epoch key (an HKDF output under its own label). */
    async keyId(epoch) {
      const key = await chainKey(epoch)
      return key ? hex(new Uint8Array(await subtle.deriveBits(hkdfParams(EMPTY, `${PROTOCOL} key id`), key, 64))) : null
    },
    commit(epoch) {
      const deleted = [...chains.keys()].filter(e => e < epoch)
      for (const e of deleted) chains.delete(e)
      oldest = Math.max(oldest, epoch)
      return deleted
    },
  }
}

const SM_ATTACKS = [
  { value: 'none', label: 'none: deliver every envelope as sent' },
  { value: 'ciphertext', label: 'ciphertext: flip one bit of a message in transit' },
  { value: 'replay', label: 'replay: send a delivered envelope again' },
  { value: 'reorder', label: 'reorder: swap two messages in transit' },
  { value: 'impersonate', label: 'impersonate: Mallory signs the handshake as Alice' },
]

function SecureMessagingView({ result, step }) {
  return <FlowView rows={result.visual?.rows} step={step} title={`Secure messaging: ${result.summary}`} left="Alice" right="Bob" />
}

const secureMessaging = {
  autoRun: false,
  params: {
    messages: { type: 'text', label: 'Messages', default: 'Hi Bob|Meet at 10|Bring the report', maxLength: 1600, required: true, wide: true, hint: 'Separate messages with |. Start a message with "Bob:" to send it from Bob to Alice.' },
    tamper: { type: 'select', label: 'Attack', default: 'none', options: SM_ATTACKS },
    rotateEvery: { type: 'number', label: 'Rotate keys every', default: 2, min: 1, max: 10, hint: 'Messages per key in each direction (1-10). After that many messages a ratchet step derives the next key and the counter restarts.' },
  },
  validate(params) {
    const list = parseMessages(params.messages)
    if (!list.length) return 'Enter at least one message.'
    if (list.length > MAX_MESSAGES) return `Send at most ${MAX_MESSAGES} messages.`
    if (list.some(item => !item.text)) return 'Every message needs text after "Bob:".'
    if (list.some(item => item.text.length > MAX_MESSAGE_LENGTH)) return `Keep each message to ${MAX_MESSAGE_LENGTH} characters.`
    if (params.tamper === 'reorder' && list.filter(item => item.from === mainSender(list)).length < 2) return 'Reordering needs at least two messages in the same direction.'
    return null
  },
  explain: [
    'Alice and Bob each own an Ed25519 identity key and know the other\'s public identity key in advance (in a real messenger they compare safety numbers). For a session each generates a fresh X25519 key pair and signs it with the identity key; the receiver checks the signature against the identity key it already knows, so an attacker cannot slip in a key of their own. If a signature fails, no keys are derived and nothing is sent.',
    'Both sides compute the same X25519 shared secret and expand it with HKDF-SHA-256 (salt = hash of the handshake) into one key chain per direction. After every n messages a ratchet step derives the next chain key, deletes the old one and restarts the message counter: a device compromised later cannot decrypt earlier messages. A symmetric ratchet alone gives no recovery after a compromise; Signal\'s Double Ratchet adds a new Diffie–Hellman exchange for that.',
    'Each message travels in an envelope: a header (sender, receiver, epoch, counter) authenticated as AES-GCM associated data, a nonce built from epoch and counter (so it never repeats), the ciphertext and a 16-byte tag. The receiver rejects an envelope whose tag fails (modified ciphertext or header) and one whose epoch and counter are not after the last accepted message (replays and late or reordered messages): a replayed copy has a valid tag, so only the counter state stops it.',
    'Production designs to study next: Signal (X3DH or PQXDH key agreement plus the Double Ratchet) and Messaging Layer Security for groups (MLS, RFC 9420). This prototype borrows their ideas but is not equivalent to them and has had no security analysis.',
  ],
  formulas: [
    { title: 'Session chains', equation: 's = X25519(a, B);  c₀ = HKDF-SHA-256(s, salt = SHA-256(handshake), info = "chain A→B")' },
    { title: 'Ratchet step and message key', equation: 'cₑ₊₁ = HKDF(cₑ, "ratchet step");  kₑ = HKDF(cₑ, "message key");  epoch e = ⌊i / n⌋, counter = i mod n' },
    { title: 'Envelope', equation: 'nonce = epoch³² ‖ counter⁶⁴;  (ciphertext, tag) = AES-256-GCM(kₑ, nonce, aad = header, message)' },
  ],
  async run(params, ctx) {
    const subtle = needSubtle(ctx)
    const list = parseMessages(params.messages)
    const n = params.rotateEvery
    const attack = params.tamper
    const rows = [], trace = [], findings = [], secrets = []
    const addStep = (title, detail, row, table) => {
      trace.push({ title, detail, ...(table ? { table } : {}) })
      if (row) rows.push({ ...row, step: trace.length - 1 })
    }

    // Identities: Ed25519 key pairs; each side knows the other's public identity key.
    const alice = await generateEd25519(subtle)
    const bob = await generateEd25519(subtle)
    const alicePub = await rawPublic(subtle, alice.publicKey)
    const bobPub = await rawPublic(subtle, bob.publicKey)
    const pinned = { alice: alicePub, bob: bobPub }
    addStep('Identity keys', `Alice and Bob generate Ed25519 identity keys (private keys non-extractable) and know each other's public key: Alice ${short(hex(alicePub), 16)}, Bob ${short(hex(bobPub), 16)}.`)

    // Handshake: Alice's signed ephemeral key (or Mallory's forgery), then Bob's signed reply.
    const ephA = await generateX25519(subtle)
    const ephApub = await rawPublic(subtle, ephA.publicKey)
    const initData = eph => concatBytes(utf8(`${PROTOCOL} init`), alicePub, bobPub, eph)
    let init = { eph: ephApub, signature: await sign(subtle, alice.privateKey, initData(ephApub)) }
    if (attack === 'impersonate') {
      const mallory = await generateEd25519(subtle)
      const ephM = await generateX25519(subtle)
      const ephMpub = await rawPublic(subtle, ephM.publicKey)
      init = { eph: ephMpub, signature: await sign(subtle, mallory.privateKey, initData(ephMpub)), forged: true }
    }
    addStep(init.forged ? 'Mallory → Bob: forged handshake' : 'Alice → Bob: signed ephemeral key', init.forged
      ? 'Mallory intercepts Alice\'s first message and sends her own X25519 key, signed with her own Ed25519 key, claiming to be Alice.'
      : `Alice sends her ephemeral X25519 public key ${short(hex(init.eph), 16)} with an Ed25519 signature over the protocol name, both identity keys and this key share.`,
    { left: init.forged ? 'Mallory (as Alice)' : 'Alice', msg: `→ key share ${short(hex(init.eph), 12)} + signature`, note: init.forged ? 'signed with Mallory\'s key' : 'signed with Alice\'s identity key', tone: init.forged ? 'bad' : undefined })
    const initValid = await verifyEd25519(subtle, pinned.alice, init.signature, initData(init.eph))
    addStep('Bob checks the handshake signature', initValid ? 'The signature verifies under Alice\'s identity key.' : 'The signature does not verify under Alice\'s identity key: Bob aborts the handshake and derives no keys.',
      { msg: initValid ? 'signature valid under Alice\'s identity key' : 'signature invalid: handshake aborted', right: initValid ? 'verified' : 'rejected', tone: initValid ? 'good' : 'bad' })

    const outputs = [
      { label: 'Alice identity key (Ed25519, public)', value: hex(alicePub) },
      { label: 'Bob identity key (Ed25519, public)', value: hex(bobPub) },
      { label: 'Key share received by Bob (X25519, public)', value: hex(init.eph) },
      { label: 'Handshake signature received by Bob', value: hex(init.signature) },
    ]

    if (!initValid) {
      for (const message of list) rows.push({ left: NAMES[message.from], msg: `"${short(message.text, 30)}" not sent: no session`, tone: 'bad' })
      findings.push(
        { tone: 'good', title: 'Impersonation stopped at the handshake signature check', detail: 'Mallory can sign her key share only with her own key. Bob checks the signature against the identity key he already knows for Alice, the check fails, and no session keys are derived.' },
        { tone: 'warn', title: 'Only as strong as the identity check', detail: 'If Bob accepted whatever identity key arrives (no pinning, no safety-number comparison), Mallory could sit in the middle. Messengers let users compare key fingerprints for this reason.' },
      )
      return {
        summary: `Handshake rejected: the key share claimed to come from Alice, but its signature does not verify under Alice's identity key. No session keys were derived and none of the ${list.length} messages was sent.`,
        metrics: [{ label: 'Handshake', value: 'rejected', tone: 'good' }, { label: 'Session keys derived', value: 'none' }, { label: 'Messages sent', value: 0 }, { label: 'Messages accepted', value: 0 }],
        outputs,
        findings,
        tables: [{ title: 'Handshake checks', columns: ['Check', 'Result'], rows: [['Signature on the key share under Alice\'s identity key', 'fails'], ['Session keys derived', 'none'], ['Messages sent', 'none']] }],
        trace,
        visual: { rows },
      }
    }

    const ephB = await generateX25519(subtle)
    const ephBpub = await rawPublic(subtle, ephB.publicKey)
    const respData = eph => concatBytes(utf8(`${PROTOCOL} response`), alicePub, bobPub, eph, ephBpub)
    const respSignature = await sign(subtle, bob.privateKey, respData(init.eph))
    addStep('Bob → Alice: signed ephemeral key', `Bob replies with his ephemeral key ${short(hex(ephBpub), 16)}, signed over both identity keys and both key shares, so the reply belongs to this session.`,
      { msg: `← key share ${short(hex(ephBpub), 12)} + signature`, right: 'Bob', note: 'signed with Bob\'s identity key' })
    const respValid = await verifyEd25519(subtle, pinned.bob, respSignature, respData(ephApub))
    addStep('Alice checks the handshake signature', respValid ? 'Bob\'s signature verifies under his identity key and covers Alice\'s own key share.' : 'Bob\'s signature fails.',
      { left: respValid ? 'verified' : 'rejected', msg: respValid ? 'signature valid under Bob\'s identity key' : 'signature invalid', tone: respValid ? 'good' : 'bad' })

    // Both sides compute the shared secret and their chains independently.
    const sharedAlice = await x25519(subtle, ephA.privateKey, ephBpub)
    const sharedBob = await x25519(subtle, ephB.privateKey, init.eph)
    const salt = await sha256(subtle, concatBytes(alicePub, bobPub, ephApub, ephBpub))
    const rootAlice = await importHkdf(subtle, sharedAlice)
    const rootBob = await importHkdf(subtle, sharedBob)
    const sides = {
      alice: { send: await createChain(subtle, rootAlice, salt, 'A→B'), receive: await createChain(subtle, rootAlice, salt, 'B→A') },
      bob: { send: await createChain(subtle, rootBob, salt, 'B→A'), receive: await createChain(subtle, rootBob, salt, 'A→B') },
    }
    const sharedMatch = hex(sharedAlice) === hex(sharedBob)
    secrets.push(hex(sharedAlice), hex(sharedBob))
    outputs.push(
      { label: 'Key share received by Alice (X25519, public)', value: hex(ephBpub) },
      { label: 'Shared secret computed by Alice', value: hex(sharedAlice), secret: true },
      { label: 'Shared secret computed by Bob', value: hex(sharedBob), secret: true },
      { label: 'HKDF salt = SHA-256(identity keys ‖ key shares)', value: hex(salt) },
    )
    addStep('Shared secret and key chains', `Both compute X25519 and get the same 32-byte secret (${sharedMatch ? 'equal' : 'different'}). HKDF-SHA-256 with the handshake hash as salt expands it into a chain for Alice → Bob and one for Bob → Alice; the AES-256-GCM keys never leave Web Crypto.`,
      { msg: 'X25519 → HKDF-SHA-256 → one key chain per direction', tone: sharedMatch ? 'good' : 'bad', note: sharedMatch ? 'both sides derived the same chains' : 'secrets differ' })

    // Sending: one envelope per message; after every n messages in a direction a ratchet step.
    const sent = { alice: 0, bob: 0 }
    const envelopes = []
    const keyRows = new Map()
    let rotations = 0
    for (const [index, message] of list.entries()) {
      const chain = sides[message.from].send
      const sequence = sent[message.from]++
      const epoch = Math.floor(sequence / n), counter = sequence % n
      const key = await chain.messageKey(epoch, 'encrypt')
      const keyId = await chain.keyId(epoch)
      const deleted = chain.commit(epoch)
      const direction = message.from === 'alice' ? 'Alice → Bob' : 'Bob → Alice'
      if (deleted.length) {
        rotations += 1
        addStep(`${NAMES[message.from]}: ratchet step to epoch ${epoch}`, `${NAMES[message.from]} has sent ${plural(n, 'message')} with the epoch ${epoch - 1} key. The next chain key is HKDF(chain key, "ratchet step"), the old chain key is deleted and the counter restarts at 0.`,
          { [message.from === 'alice' ? 'left' : 'right']: NAMES[message.from], msg: `keys rotate: ${direction} epoch ${epoch}, key id ${keyId}`, note: `epoch ${deleted.join(', ')} chain key deleted; counter restarts`, tone: 'good' })
      }
      const header = JSON.stringify({ v: 1, from: message.from, to: message.to, epoch, counter })
      const nonce = messageNonce(epoch, counter)
      const sealed = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: utf8(header), tagLength: 128 }, key, utf8(message.text)))
      const envelope = { index, from: message.from, to: message.to, epoch, counter, header, nonce, body: sealed.slice(0, -16), tag: sealed.slice(-16), keyId }
      envelopes.push(envelope)
      const keyRow = keyRows.get(`${direction}|${epoch}`) ?? { direction, epoch, keyId, messages: [] }
      keyRow.messages.push(index + 1)
      keyRows.set(`${direction}|${epoch}`, keyRow)
      addStep(`${NAMES[message.from]} seals message ${index + 1}`, `Header ${header} is the associated data; nonce ${hex(nonce)} = epoch ${epoch} ‖ counter ${counter}; AES-256-GCM with key ${keyId} gives ${envelope.body.length} ciphertext bytes and the 16-byte tag ${hex(envelope.tag)}.`)
    }

    // The network: the attacker changes what is delivered.
    const main = mainSender(list)
    const mainEnvelopes = envelopes.filter(envelope => envelope.from === main)
    let deliveries = envelopes.map(envelope => ({ envelope, action: 'delivered' }))
    let target = null
    if (attack === 'ciphertext') {
      target = mainEnvelopes[Math.min(1, mainEnvelopes.length - 1)]
      deliveries = deliveries.map(item => (item.envelope === target ? { envelope: { ...target, body: flipBit(target.body, 0) }, action: 'modified' } : item))
    } else if (attack === 'replay') {
      target = mainEnvelopes[mainEnvelopes.length - 1]
      deliveries.push({ envelope: target, action: 'replayed' })
    } else if (attack === 'reorder') {
      const [first, second] = mainEnvelopes.length >= 3 ? [mainEnvelopes[1], mainEnvelopes[2]] : [mainEnvelopes[0], mainEnvelopes[1]]
      const i = deliveries.findIndex(item => item.envelope === first), j = deliveries.findIndex(item => item.envelope === second)
      ;[deliveries[i], deliveries[j]] = [{ envelope: second, action: 'reordered' }, { envelope: first, action: 'reordered' }]
      target = first
    }

    // Receiving: tag check and counter state; only an envelope passing both is accepted.
    const last = { alice: { position: -1 }, bob: { position: -1 } }
    const verdictRows = []
    let accepted = 0, rejected = 0, replayTagValid = false
    for (const [position, { envelope, action }] of deliveries.entries()) {
      const receiver = envelope.to, sender = envelope.from
      const header = JSON.parse(envelope.header)
      const consistent = Number.isInteger(header.epoch) && Number.isInteger(header.counter) && header.epoch >= 0 && header.counter >= 0 && header.counter < n
      const sequence = header.epoch * n + header.counter
      const chain = sides[receiver].receive
      let tagOk = null, tagCheck = 'not checked', plaintext = ''
      if (consistent) {
        const key = await chain.messageKey(header.epoch, 'decrypt')
        if (!key) tagCheck = `not checked: the epoch ${header.epoch} key was deleted`
        else {
          try {
            plaintext = fromUtf8(new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: messageNonce(header.epoch, header.counter), additionalData: utf8(envelope.header), tagLength: 128 }, key, concatBytes(envelope.body, envelope.tag))))
            tagOk = true; tagCheck = 'valid'
          } catch {
            tagOk = false; tagCheck = 'failed'
          }
        }
      }
      const previous = last[receiver]
      const counterOk = consistent && sequence > previous.position
      const counterCheck = !consistent ? 'inconsistent header' : counterOk ? 'passed' : `failed: epoch ${header.epoch}, counter ${header.counter} is not after the last accepted message (epoch ${previous.epoch}, counter ${previous.counter})`
      let verdict = 'rejected', reason, tone = 'bad', gap = 0
      if (!consistent) reason = 'the header\'s epoch and counter are inconsistent'
      else if (tagOk === false) reason = 'rejected by the AEAD tag: ciphertext, tag or header changed in transit'
      else if (!counterOk) reason = `rejected by the counter state: this epoch and counter ${action === 'replayed' ? 'were already accepted' : 'come before the last accepted message'}`
      else if (tagOk) {
        verdict = 'accepted'; reason = ''; tone = 'good'
        gap = sequence - previous.position - 1
        if (gap > 0) reason = `gap: ${plural(gap, 'earlier message')} not received yet`
        last[receiver] = { position: sequence, epoch: header.epoch, counter: header.counter }
        const deleted = chain.commit(header.epoch)
        if (deleted.length) addStep(`${NAMES[receiver]}: ratchet step to epoch ${header.epoch}`, `${NAMES[receiver]} moves to the epoch ${header.epoch} key and deletes the chain key of epoch ${deleted.join(', ')}.`,
          { [receiver === 'alice' ? 'left' : 'right']: NAMES[receiver], msg: `receiver keys rotate: epoch ${header.epoch}`, note: `epoch ${deleted.join(', ')} key deleted`, tone: 'good' })
      } else reason = 'no key for this epoch'
      if (action === 'replayed' && tagOk) replayTagValid = true
      if (verdict === 'accepted') accepted += 1
      else rejected += 1
      const arrow = sender === 'alice' ? '→' : '←'
      const released = verdict === 'accepted' ? plaintext : null
      addStep(`Delivery ${position + 1}: epoch ${header.epoch}, counter ${header.counter} ${verdict}`, `${action === 'delivered' ? 'Delivered as sent' : `The attacker ${action} this envelope`}. Tag check: ${tagCheck}. Counter check: ${counterCheck}.${reason ? ` ${reason}.` : ''}${released !== null ? ` Plaintext: "${released}".` : ' No plaintext is released.'}`,
        { [sender === 'alice' ? 'left' : 'right']: `${NAMES[sender]} e${header.epoch} c${header.counter}`, [receiver === 'alice' ? 'left' : 'right']: verdict === 'accepted' ? `accepted${gap > 0 ? ' (gap)' : ''}` : 'rejected', msg: `${arrow} ${short(hex(envelope.body), 16)} tag ${short(hex(envelope.tag), 8)} ${arrow}`, note: verdict === 'accepted' ? `"${short(released, 40)}"${action !== 'delivered' ? ` (${action})` : ''}${gap > 0 ? `; ${reason}` : ''}` : `${action !== 'delivered' ? `${action}: ` : ''}${reason}`, tone })
      verdictRows.push([position + 1, `${NAMES[sender]} → ${NAMES[receiver]}`, header.epoch, header.counter, action, tagCheck, counterCheck, verdict + (reason ? ` (${reason})` : ''), released ?? '—'])
    }

    // Findings for the attack.
    if (attack === 'none') findings.push({ tone: accepted === envelopes.length ? 'good' : 'bad', title: `${accepted} of ${envelopes.length} messages accepted in order`, detail: 'Every tag verified and every epoch and counter came after the previous message.' })
    if (attack === 'ciphertext') findings.push({ tone: 'good', title: 'Modified ciphertext rejected by the AEAD tag', detail: `One flipped bit in message ${target.index + 1} made the AES-GCM tag check fail. The receiver dropped it without changing state, so the next message shows a gap where it was.` })
    if (attack === 'replay') findings.push({ tone: 'good', title: 'Replay rejected by the counter state', detail: `The replayed copy of message ${target.index + 1} (epoch ${target.epoch}, counter ${target.counter}) is byte for byte an authentic envelope: its tag ${replayTagValid ? 'verifies' : 'was valid when first delivered'}. AEAD alone cannot spot a replay; the receiver's counter state does, and no plaintext is released for the copy.` })
    if (attack === 'reorder') findings.push({ tone: 'warn', title: 'Reordering rejected by the counter state', detail: 'The later message arrived first and was accepted with a gap warning; the earlier one then arrived behind the last accepted message and was rejected (its epoch key may already be deleted). Messengers such as Signal keep skipped message keys for a bounded window so a late message can still be read once; this prototype is strict.' })
    findings.push(
      { tone: 'info', title: 'Nonces never repeat', detail: 'nonce = 32-bit epoch ‖ 64-bit counter. Within a direction each (epoch, counter) pair is used once, and each direction and epoch has its own key, so no (key, nonce) pair repeats.' },
      { tone: 'info', title: `${plural(rotations, 'key rotation')} on the sending side`, detail: `Keys rotate after every ${plural(n, 'message')} per direction and old chain keys are deleted: messages of earlier epochs stay safe if a device is compromised later (forward secrecy). Someone who steals the current chain key can still derive later keys; only a new Diffie–Hellman step, as in Signal's Double Ratchet, heals that.` },
      { tone: 'info', title: 'Production designs', detail: 'Study Signal (X3DH or PQXDH plus the Double Ratchet) and MLS (RFC 9420) for groups. This prototype borrows their ideas; it is not equivalent to them and has not been analysed.' },
    )
    if (list.some(item => item.from === 'bob')) findings.push({ tone: 'info', title: 'Both directions in use', detail: 'Alice → Bob and Bob → Alice have separate chains, counters and keys.' })

    return {
      summary: `Handshake signatures verified; ${plural(envelopes.length, 'message')} sent and ${deliveries.length} ${deliveries.length === 1 ? 'envelope' : 'envelopes'} delivered: ${accepted} accepted, ${rejected} rejected${attack === 'none' ? '' : ` under the ${attack} attack`}. Keys rotate after every ${plural(n, 'message')}.`,
      metrics: [
        { label: 'Handshake', value: 'verified', tone: 'good' },
        { label: 'Shared secrets equal', value: sharedMatch ? 'yes' : 'no', tone: sharedMatch ? 'good' : 'bad' },
        { label: 'Messages sent', value: envelopes.length },
        { label: 'Accepted', value: accepted, tone: rejected ? undefined : 'good' },
        { label: 'Rejected', value: rejected, tone: rejected ? (attack === 'none' ? 'bad' : 'good') : undefined },
        { label: 'Key rotations (senders)', value: rotations },
      ],
      outputs,
      tables: [
        { title: 'Envelopes as sent', columns: ['#', 'From → to', 'Epoch', 'Counter', 'Nonce', 'Header (associated data)', 'Ciphertext', 'Tag (16 bytes)', 'Key id'], rows: envelopes.map(envelope => [envelope.index + 1, `${NAMES[envelope.from]} → ${NAMES[envelope.to]}`, envelope.epoch, envelope.counter, hex(envelope.nonce), envelope.header, hex(envelope.body), hex(envelope.tag), envelope.keyId]) },
        { title: 'Receiver verdicts in delivery order', columns: ['Delivery', 'Direction', 'Epoch', 'Counter', 'Network', 'Tag check', 'Counter check', 'Verdict', 'Plaintext'], rows: verdictRows, highlight: verdictRows.map((row, i) => (String(row[7]).startsWith('rejected') ? i : -1)).filter(i => i >= 0) },
        { title: 'Message keys (public key ids; the keys never leave Web Crypto)', columns: ['Direction', 'Epoch', 'Messages', 'Key id'], rows: [...keyRows.values()].map(row => [row.direction, row.epoch, row.messages.join(', '), row.keyId]) },
      ],
      findings,
      trace,
      visual: { rows },
      secrets,
    }
  },
  View: SecureMessagingView,
}

/* ───────────────────────────── security-games (course 18) ───────────────────────────── */

const GAME_OPTIONS = [
  { value: 'ind-cpa', label: 'ind-cpa: chosen-plaintext (encryption oracle)' },
  { value: 'ind-cca', label: 'ind-cca: chosen-ciphertext (encryption and decryption oracles)' },
]
const SCHEME_OPTIONS = [
  { value: 'deterministic', label: 'deterministic: AES-ECB of the block' },
  { value: 'randomized', label: 'randomized: AES-CTR, random 128-bit counter' },
  { value: 'ctr-no-mac', label: 'ctr-no-mac: AES-CTR with a random nonce, no MAC' },
  { value: 'encrypt-then-mac', label: 'encrypt-then-mac: AES-CTR + HMAC-SHA-256' },
]
const ADVERSARY_OPTIONS = [
  { value: 'guess', label: 'guess: flip a coin' },
  { value: 'query-compare', label: 'query-compare: encrypt m₀, compare with c*' },
  { value: 'bit-flip', label: 'bit-flip: change c*, ask the decryption oracle' },
]
const ADVERSARY_TEXT = {
  guess: 'Outputs a random bit without looking at anything.',
  'query-compare': 'After receiving c*, asks the encryption oracle for Enc(m₀) and guesses 0 exactly when the answer equals c*.',
  'bit-flip': 'Asks the decryption oracle for c* (refused), then for c* with one body bit flipped; flips the same bit of the answer and compares with m₀ and m₁. Guesses at random when it learns nothing.',
}

/** Horizontal interval scale: estimate, 95% interval and the no-advantage baseline. */
function IntervalScale({ y, label, estimate, low, high, baseline, baselineLabel }) {
  const x = value => 24 + value * 272
  return <g>
    <text x={4} y={y - 14}>{label}</text>
    <line x1={x(0)} x2={x(1)} y1={y} y2={y} stroke="var(--wb-border-strong)" />
    {[0, 0.5, 1].map(tick => <g key={tick}><line x1={x(tick)} x2={x(tick)} y1={y - 3} y2={y + 3} stroke="var(--wb-border-strong)" /><text x={x(tick)} y={y + 14} textAnchor="middle">{tick}</text></g>)}
    <line x1={x(baseline)} x2={x(baseline)} y1={y - 8} y2={y + 8} stroke="var(--wb-warning)" strokeDasharray="3 2" />
    <text x={Math.min(x(baseline) + 4, 300)} y={y - 4}>{baselineLabel}</text>
    <line x1={x(low)} x2={x(high)} y1={y} y2={y} stroke="var(--wb-accent)" strokeWidth={5} strokeLinecap="round" opacity={0.6} />
    <circle cx={x(estimate)} cy={y} r={4} fill="var(--wb-accent)" />
  </g>
}

function SecurityGamesView({ result }) {
  const { t } = useI18n()
  const stats = result.visual?.stats
  if (!stats) return null
  const label = t('Win rate {rate} (95% interval {low} to {high}); advantage {advantage} (95% interval {advLow} to {advHigh}).', { rate: fixed(stats.winRate), low: fixed(stats.low), high: fixed(stats.high), advantage: fixed(stats.advantage), advLow: fixed(stats.advantageLow), advHigh: fixed(stats.advantageHigh) })
  return <div className="cl-visual">
    <svg className="cl-svg" viewBox="0 0 320 116" width="100%" role="img" aria-label={label}>
      <IntervalScale y={36} label={t('Pr[win] with 95% interval')} estimate={stats.winRate} low={stats.low} high={stats.high} baseline={0.5} baselineLabel="½" />
      <IntervalScale y={90} label={t('Advantage 2·|Pr[win] − ½| with 95% interval')} estimate={stats.advantage} low={stats.advantageLow} high={stats.advantageHigh} baseline={0} baselineLabel="0" />
    </svg>
    <p className="cl-hint">{label}</p>
  </div>
}

const securityGames = {
  params: {
    game: { type: 'select', label: 'Game', default: 'ind-cpa', options: GAME_OPTIONS },
    scheme: { type: 'select', label: 'Scheme', default: 'deterministic', options: SCHEME_OPTIONS },
    adversary: { type: 'select', label: 'Adversary', default: 'guess', options: ADVERSARY_OPTIONS },
    trials: { type: 'number', label: 'Trials', default: 200, min: 1, max: MAX_TRIALS, hint: 'Independent games, each with a fresh key (1-2,000).' },
    seed: { type: 'number', label: 'Seed', default: 7, min: 0, max: 4294967295, hint: 'Teaching seed: the same seed replays the same keys, bits and coins.' },
  },
  explain: [
    'In the IND-CPA game a challenger picks a key and a secret bit b. The adversary may ask an encryption oracle for ciphertexts of any messages, then submits two equal-length messages m₀ and m₁ and receives the challenge c* = Enc(k, m_b). It wins if it outputs b. IND-CCA adds a decryption oracle that answers for every ciphertext except c* itself.',
    'The advantage is 2·|Pr[win] − ½|: 0 for an adversary that does no better than guessing, 1 for one that always knows b. A deterministic scheme fails IND-CPA, because encrypting m₀ again reproduces c*. Randomized CTR resists that, but without a MAC it is malleable: flipping a ciphertext bit flips the same plaintext bit, which an IND-CCA adversary exploits through the decryption oracle. Encrypt-then-MAC rejects every modified ciphertext.',
    'This lab estimates one adversary\'s advantage from repeated trials, with a 95% Wilson interval. An estimate near 0 is not a proof of security: a proof needs a reduction that covers every efficient adversary, and a cleverer adversary may succeed where these three fail. The schemes use the educational AES-128 and HMAC-SHA-256 of the engine with seeded keys (teaching values, never real keys).',
  ],
  formulas: [
    { title: 'Advantage', equation: 'Adv(A) = 2 · |Pr[b′ = b] − ½|' },
    { title: '95% Wilson interval for p = wins / n', equation: '(p + z²/2n ± z·√(p(1 − p)/n + z²/4n²)) / (1 + z²/n),  z = 1.96' },
    { title: 'CTR malleability', equation: 'Dec(c ⊕ Δ) = m ⊕ Δ' },
  ],
  async run(params, ctx) {
    const game = createGame({ game: params.game, scheme: params.scheme, adversary: params.adversary, seed: params.seed })
    const transcripts = []
    let wins = 0
    const decryption = { refused: 0, rejected: 0, answered: 0 }
    for (let i = 0; i < params.trials; i++) {
      const trial = game.play(i)
      if (trial.win) wins += 1
      for (const query of trial.queries) {
        if (query.oracle !== 'Dec') continue
        if (query.status.startsWith('refused')) decryption.refused += 1
        else if (query.status.startsWith('rejected')) decryption.rejected += 1
        else if (query.status === 'answered') decryption.answered += 1
      }
      if (i < 5) transcripts.push(trial)
      if (i % 250 === 249) await ctx.pause()
    }
    const stats = advantageInterval(wins, params.trials)
    const cca = params.game === 'ind-cca'
    const scheme = SCHEMES[params.scheme]
    const broken = stats.advantageLow > 0.5
    const findings = []
    if (broken) findings.push({ tone: 'bad', title: `The ${params.scheme} scheme loses this game`, detail: `The ${params.adversary} adversary wins ${wins} of ${params.trials} trials: advantage ${fixed(stats.advantage)}, 95% interval ${fixed(stats.advantageLow)} to ${fixed(stats.advantageHigh)}.` })
    else if (stats.advantageLow > 0) findings.push({ tone: 'warn', title: 'A small but measurable advantage', detail: `The interval ${fixed(stats.advantageLow)} to ${fixed(stats.advantageHigh)} excludes 0. Against a scheme the adversary cannot break this happens by chance about 5% of the time; try more trials or another seed.` })
    else findings.push({ tone: 'good', title: 'No measurable advantage for this adversary', detail: `Pr[win] = ${fixed(stats.winRate)} (95% interval ${fixed(stats.low)} to ${fixed(stats.high)}) contains ½. This estimates one adversary's success; it does not prove the scheme secure.` })
    if (params.scheme === 'deterministic' && !broken) findings.push({ tone: 'warn', title: 'Deterministic encryption cannot be IND-CPA secure', detail: 'Equal messages give equal ciphertexts under one key, so the query-compare adversary always wins. Try it.' })
    if (cca && (params.scheme === 'randomized' || params.scheme === 'ctr-no-mac')) findings.push({ tone: broken ? 'bad' : 'warn', title: 'IND-CPA security does not imply IND-CCA security', detail: 'CTR encryption without a MAC is malleable: Dec(c* with bit i flipped) = m_b with bit i flipped, and the oracle must answer because the modified ciphertext differs from c*.' })
    if (cca && params.scheme === 'encrypt-then-mac' && params.adversary === 'bit-flip') findings.push({ tone: 'good', title: `The MAC rejected all ${decryption.rejected} modified ciphertexts`, detail: 'Encrypt-then-MAC verifies the HMAC tag over nonce ‖ body before decrypting, so the decryption oracle returns ⊥ for anything the adversary changes.' })
    if (!cca && params.adversary === 'bit-flip') findings.push({ tone: 'info', title: 'No decryption oracle in IND-CPA', detail: 'The bit-flip adversary needs decryptions, which only the IND-CCA game provides; here it can only guess.' })
    if (cca && decryption.refused) findings.push({ tone: 'info', title: `The decryption oracle refused c* ${decryption.refused} times`, detail: 'Decrypting the challenge itself would make the game trivial, so the IND-CCA oracle answers every ciphertext except c*.' })

    const queryText = trial => trial.queries.map(query => `${query.oracle}(${short(query.input, 12)}) → ${query.status === 'answered' ? short(query.output, 12) : query.status}`).join('; ') || 'none'
    return {
      summary: `${params.game.toUpperCase()} against the ${params.scheme} scheme: the ${params.adversary} adversary won ${wins} of ${params.trials} trials, an estimated advantage of ${fixed(stats.advantage)} (95% interval ${fixed(stats.advantageLow)} to ${fixed(stats.advantageHigh)}).`,
      labels: ['model'],
      metrics: [
        { label: 'Trials', value: params.trials },
        { label: 'Wins', value: wins },
        { label: 'Pr[win]', value: fixed(stats.winRate) },
        { label: '95% interval for Pr[win]', value: `${fixed(stats.low)} to ${fixed(stats.high)}` },
        { label: 'Advantage estimate', value: fixed(stats.advantage), tone: broken ? 'bad' : stats.advantageLow > 0 ? 'warn' : 'good' },
        { label: '95% interval for the advantage', value: `${fixed(stats.advantageLow)} to ${fixed(stats.advantageHigh)}` },
        ...(cca ? [
          { label: 'Decryption queries refused (c*)', value: decryption.refused },
          { label: 'Decryption queries rejected (⊥)', value: decryption.rejected },
          { label: 'Decryption queries answered', value: decryption.answered },
        ] : []),
      ],
      tables: [
        { title: 'Game setup', columns: ['Item', 'Value'], rows: [
          ['Game', GAME_OPTIONS.find(option => option.value === params.game).label],
          ['Scheme', scheme.title],
          ['Ciphertext layout', scheme.layout],
          ['m₀', `"${fromUtf8(GAME_MESSAGES[0])}" (${hex(GAME_MESSAGES[0])})`],
          ['m₁', `"${fromUtf8(GAME_MESSAGES[1])}" (${hex(GAME_MESSAGES[1])})`],
          ['Adversary', ADVERSARY_TEXT[params.adversary]],
          ['Keys', 'Fresh for every trial from the seeded generator (teaching values)'],
        ] },
        { title: 'Transcripts of the first trials', columns: ['Trial', 'Secret bit b', 'Challenge c*', 'Oracle queries', 'Guess b′', 'Result'], rows: transcripts.map(trial => [trial.index + 1, trial.b, trial.challenge, queryText(trial), trial.guess, trial.win ? 'win' : 'loss']) },
      ],
      findings,
      trace: [
        ...transcripts.map(trial => ({
          title: `Trial ${trial.index + 1}: b = ${trial.b}, guess ${trial.guess}, ${trial.win ? 'win' : 'loss'}`,
          detail: `Challenger: fresh key ${short(trial.key, 20)}, secret bit b = ${trial.b}, c* = Enc(m${trial.b}) = ${trial.challenge}. Adversary: ${trial.reasoning}`,
          table: { title: 'Oracle queries', columns: ['Oracle', 'Input', 'Output', 'Status'], rows: trial.queries.length ? trial.queries.map(query => [query.oracle, query.input, query.output, query.status]) : [['—', '—', '—', 'no queries']] },
        })),
        { title: 'Estimate over all trials', detail: `${wins} wins in ${params.trials} trials: Pr[win] = ${fixed(stats.winRate)}, advantage 2·|${fixed(stats.winRate)} − ½| = ${fixed(stats.advantage)}, 95% interval ${fixed(stats.advantageLow)} to ${fixed(stats.advantageHigh)}.` },
      ],
      visual: { stats },
    }
  },
  View: SecurityGamesView,
}

/* ───────────────────────────── tls (course 21) ───────────────────────────── */

const HANDSHAKE = [
  { id: 'client-hello', from: 'client', name: 'ClientHello', contents: 'key_share (X25519 public key), supported_versions (TLS 1.3), signature_algorithms, cipher suites, random', protection: 'plaintext', authenticates: 'Nothing yet. Its offers are authenticated later: CertificateVerify and both Finished messages cover a transcript hash that includes it.' },
  { id: 'server-hello', from: 'server', name: 'ServerHello', contents: 'key_share (server X25519 public key), supported_versions, the chosen suite TLS_AES_128_GCM_SHA256', protection: 'plaintext', authenticates: 'Nothing yet. Both sides now compute the (EC)DHE shared secret and the handshake traffic keys; everything after this is encrypted.' },
  { id: 'encrypted-extensions', from: 'server', name: '{EncryptedExtensions}', contents: 'ALPN, server_name acknowledgement and other extensions', protection: 'server handshake traffic key', authenticates: 'Hidden from passive observers; authenticated once CertificateVerify and Finished cover the transcript.' },
  { id: 'certificate', from: 'server', name: '{Certificate}', contents: 'certificate chain for the requested host name', protection: 'server handshake traffic key', authenticates: 'Claims the server\'s identity. A certificate is public, so presenting it proves nothing by itself.' },
  { id: 'certificate-verify', from: 'server', name: '{CertificateVerify}', contents: 'signature with the certificate\'s private key over Transcript-Hash(ClientHello..Certificate)', protection: 'server handshake traffic key', authenticates: 'Server authentication: the holder of the certificate\'s private key signed this handshake, including both key shares and every negotiated choice.' },
  { id: 'server-finished', from: 'server', name: '{Finished} (server)', contents: 'HMAC(server finished_key, Transcript-Hash(ClientHello..CertificateVerify))', protection: 'server handshake traffic key', authenticates: 'Key confirmation and transcript integrity: the server holds the handshake keys and saw the same messages.' },
  { id: 'client-finished', from: 'client', name: '{Finished} (client)', contents: 'HMAC(client finished_key, Transcript-Hash(ClientHello..server Finished))', protection: 'client handshake traffic key', authenticates: 'The client\'s key confirmation: the server learns that the client completed the same handshake.' },
  { id: 'application-data', from: 'both', name: '[Application data]', contents: 'HTTP requests and responses', protection: 'application traffic keys (AES-128-GCM)', authenticates: 'Every record is AEAD-protected under keys derived from the Main Secret and the transcript up to the server Finished.' },
]

const REMOVALS = {
  'certificate-verify': {
    statuses: { 'certificate-verify': 'removed', 'server-finished': 'aborted', 'client-finished': 'not sent', 'application-data': 'not sent' },
    check: 'The client expects CertificateVerify right after Certificate. It receives Finished instead and aborts with an unexpected_message alert.',
    broken: 'Server authentication',
    attack: 'A machine-in-the-middle can replay the real server\'s certificate (it is public) and run its own key exchange with the client. Finished does not help: the attacker holds the handshake keys too. Only the signature in CertificateVerify proves possession of the certificate\'s private key.',
    lost: ['server-authentication', 'downgrade'],
  },
  finished: {
    statuses: { 'server-finished': 'removed', 'client-finished': 'not sent', 'application-data': 'not sent' },
    check: 'The client never receives the server Finished, so it cannot verify it: it aborts (unexpected_message when anything else arrives) and never sends its own Finished.',
    broken: 'Key confirmation and transcript integrity',
    attack: 'Without Finished nobody proves knowledge of the handshake keys over the whole transcript, and the server never learns that the client saw the same handshake. In PSK resumption there is no CertificateVerify, so Finished is the only authentication: without it an attacker who changes messages goes unnoticed.',
    lost: ['key-confirmation'],
  },
  'key-share': {
    statuses: { 'client-hello': 'changed', 'server-hello': 'aborted', 'encrypted-extensions': 'not sent', certificate: 'not sent', 'certificate-verify': 'not sent', 'server-finished': 'not sent', 'client-finished': 'not sent', 'application-data': 'not sent' },
    check: 'Without a key_share (and without a PSK) the server cannot compute an (EC)DHE secret: it answers with a HelloRetryRequest asking for a share, or aborts with a missing_extension alert.',
    broken: 'Key establishment and forward secrecy',
    attack: 'There is no shared secret, so nothing can be encrypted. If both sides fell back to a PSK-only mode (psk_ke) instead, a later leak of the PSK would expose every recorded session: no forward secrecy.',
    lost: ['confidentiality', 'forward-secrecy', 'server-authentication', 'key-confirmation', 'downgrade'],
  },
}

const PROPERTIES = [
  { id: 'confidentiality', name: 'Handshake and data confidentiality', providedBy: 'key_share in ClientHello and ServerHello ((EC)DHE)' },
  { id: 'forward-secrecy', name: 'Forward secrecy', providedBy: 'ephemeral key shares, deleted after the handshake' },
  { id: 'server-authentication', name: 'Server authentication', providedBy: 'Certificate + CertificateVerify' },
  { id: 'key-confirmation', name: 'Key confirmation and transcript integrity', providedBy: 'server and client Finished' },
  { id: 'downgrade', name: 'Downgrade protection', providedBy: 'CertificateVerify over the transcript; the ServerHello random sentinel against TLS 1.2 fallback' },
]

const STATUS_TEXT = { ok: 'delivered', removed: 'removed by the attacker', aborted: 'the peer aborts here', 'not sent': 'not sent', changed: 'key_share removed' }

function handshakeResult(remove) {
  const scenario = REMOVALS[remove]
  const statusOf = id => scenario?.statuses[id] ?? 'ok'
  const rows = [], trace = []
  for (const message of HANDSHAKE) {
    const status = statusOf(message.id)
    const arrow = message.from === 'client' ? '→' : message.from === 'server' ? '←' : '↔'
    trace.push({ title: `${message.name}: ${STATUS_TEXT[status]}`, detail: `${message.from === 'both' ? 'Both directions' : message.from === 'client' ? 'Client → server' : 'Server → client'}. Contents: ${message.contents}. Protection: ${message.protection}. Authenticates: ${message.authenticates}${status === 'aborted' ? ` Check that fails: ${scenario.check}` : ''}` })
    rows.push({
      left: message.from === 'client' || message.from === 'both' ? 'Client' : '',
      right: message.from === 'server' || message.from === 'both' ? 'Server' : '',
      msg: `${arrow} ${message.name}${status === 'ok' ? '' : ` (${STATUS_TEXT[status]})`}`,
      note: status === 'ok' || status === 'changed' ? message.authenticates : status === 'aborted' ? scenario.check : '',
      tone: status === 'ok' ? undefined : 'bad',
      step: trace.length - 1,
    })
  }
  const lost = new Set(scenario?.lost ?? [])
  const findings = scenario ? [
    { tone: 'bad', title: `Broken: ${scenario.broken}`, detail: scenario.attack },
    { tone: 'good', title: 'The check that fails: a conforming peer refuses to continue', detail: scenario.check },
  ] : [
    { tone: 'good', title: 'Complete 1-RTT handshake', detail: 'One round trip: the client sends its key share in ClientHello; the server answers with its share, its encrypted certificate, CertificateVerify and Finished; the client can send application data right after its own Finished.' },
    { tone: 'info', title: 'What authenticates what', detail: 'CertificateVerify proves that the server holds the certificate\'s private key, over this transcript; the Finished MACs confirm that both sides derived the same keys from the same messages.' },
  ]
  findings.push({ tone: 'info', title: 'References', detail: 'RFC 9846 (TLS 1.3, July 2026) obsoletes RFC 8446 with the same message flow; RFC 8448 publishes example traces of this handshake.' })
  return {
    summary: scenario ? `Without ${remove === 'key-share' ? 'the key_share extension' : remove === 'finished' ? 'the server Finished' : 'CertificateVerify'} the handshake stops: ${scenario.broken.toLowerCase()} would be lost.` : 'The TLS 1.3 full handshake completes in one round trip; each message adds keys, identity or confirmation.',
    labels: ['model'],
    metrics: [
      { label: 'Handshake', value: scenario ? 'aborted' : 'complete', tone: scenario ? 'bad' : 'good' },
      { label: 'Messages delivered', value: HANDSHAKE.filter(message => ['ok', 'changed'].includes(statusOf(message.id))).length },
      { label: 'Round trips before application data', value: scenario ? '—' : 1 },
      { label: 'Server authenticated', value: lost.has('server-authentication') ? 'no' : 'yes', tone: lost.has('server-authentication') ? 'bad' : 'good' },
    ],
    tables: [
      { title: 'Security properties', columns: ['Property', 'Provided by', 'Status'], rows: PROPERTIES.map(property => [property.name, property.providedBy, lost.has(property.id) ? 'lost' : 'provided']), highlight: PROPERTIES.map((property, i) => (lost.has(property.id) ? i : -1)).filter(i => i >= 0) },
      { title: 'Messages', columns: ['Message', 'Direction', 'Protection', 'Authenticates', 'Status'], rows: HANDSHAKE.map(message => [message.name, message.from === 'both' ? 'both' : message.from === 'client' ? 'client → server' : 'server → client', message.protection, message.authenticates, STATUS_TEXT[statusOf(message.id)]]) },
    ],
    findings,
    trace,
    visual: { panel: 'handshake', rows },
  }
}

/** Display names; RFC 9846 says "main" where RFC 8446 and the RFC 8448 traces say "master". */
const SCHEDULE_NAMES = {
  earlySecret: 'Early Secret',
  handshakeSecret: 'Handshake Secret',
  masterSecret: 'Main Secret (RFC 8448: master secret)',
  clientHandshakeTraffic: 'client_handshake_traffic_secret',
  serverHandshakeTraffic: 'server_handshake_traffic_secret',
  clientApplicationTraffic: 'client_application_traffic_secret_0',
  serverApplicationTraffic: 'server_application_traffic_secret_0',
  serverHandshakeKey: 'Server handshake write key',
  serverHandshakeIv: 'Server handshake write IV',
}
const ROW_NAMES = { ...SCHEDULE_NAMES, derivedForHandshake: 'derived (handshake stage)', derivedForMaster: 'derived (main stage)', exporterMaster: 'exporter secret (RFC 8448: exp master)', resumptionMaster: 'resumption secret (RFC 8448: res master)' }

function keyScheduleResult() {
  const report = rfc8448KeySchedule()
  const byId = Object.fromEntries(report.steps.flatMap(step => step.outputs).map(output => [output.id, output.hex]))
  const rows = [], trace = []
  const transcriptsMatch = report.transcripts.every(item => item.match !== false)
  trace.push({
    title: 'Transcript hashes of the RFC 8448 handshake messages',
    detail: 'SHA-256 over the concatenated handshake messages (with their 4-byte headers, without record headers). RFC 8448 prints three of them; the hash up to CertificateVerify is needed for the server Finished.',
    table: { title: 'Transcript hashes', columns: ['Transcript', 'SHA-256', 'RFC 8448'], rows: report.transcripts.map(item => [item.title, item.hex, item.expected === null ? 'not printed' : item.match ? 'matches' : 'differs']) },
  })
  rows.push({ left: 'messages', msg: 'Transcript-Hash = SHA-256(handshake messages)', right: transcriptsMatch ? '= RFC 8448' : '≠ RFC 8448', tone: transcriptsMatch ? 'good' : 'bad', step: 0 })
  for (const step of report.steps) {
    const matches = step.outputs.every(output => output.match !== false)
    trace.push({
      title: step.title,
      detail: `${step.formula}.${step.info ? ` HkdfLabel info: ${step.info}.` : ''}`,
      table: { title: step.title, columns: ['Item', 'Hex', 'RFC 8448'], rows: [
        ...step.inputs.map(input => [`input: ${input.name}`, input.hex, '']),
        ...step.outputs.map(output => [`output: ${ROW_NAMES[output.id] ?? output.id}`, output.hex, output.expected === null ? 'not printed' : output.match ? 'matches' : `differs (RFC: ${output.expected})`]),
      ] },
    })
    rows.push({ left: short(step.inputs[0]?.name ?? '', 22), msg: step.title, note: step.outputs.map(output => `${ROW_NAMES[output.id] ?? output.id} = ${short(output.hex, 16)}`).join(' · '), right: matches ? '= RFC 8448' : '≠ RFC 8448', tone: matches ? 'good' : 'bad', step: trace.length - 1 })
  }
  const allOutputs = report.steps.flatMap(step => step.outputs)
  return {
    summary: `Recomputed the TLS 1.3 key schedule of RFC 8448 Section 3 with the educational HKDF: ${report.matched} of ${report.checked} printed values match${report.allMatch ? '' : '; check the differences'}.`,
    labels: ['toy'],
    metrics: [
      { label: 'Values compared with RFC 8448', value: report.checked },
      { label: 'Matching', value: `${report.matched} / ${report.checked}`, tone: report.allMatch ? 'good' : 'bad' },
      { label: 'Cipher suite', value: RFC8448_SIMPLE.suite },
      { label: 'Key exchange', value: RFC8448_SIMPLE.group },
    ],
    outputs: [
      { label: '(EC)DHE shared secret (RFC 8448 input)', value: RFC8448_SIMPLE.inputs.sharedSecret },
      ...Object.entries(SCHEDULE_NAMES).map(([id, label]) => ({ label, value: byId[id] })),
    ],
    tables: [{ title: 'Key schedule of RFC 8448 Section 3 (simple 1-RTT handshake)', columns: ['Value', 'Computed', 'RFC 8448', 'Match'], rows: allOutputs.map(output => [ROW_NAMES[output.id] ?? output.id, output.hex, output.expected ?? 'not printed', output.match === null ? '—' : output.match ? 'yes' : 'no']), highlight: allOutputs.map((output, i) => (output.match === false ? i : -1)).filter(i => i >= 0) }],
    findings: [
      { tone: report.allMatch ? 'good' : 'bad', title: report.allMatch ? 'Every value matches RFC 8448' : 'Some values differ from RFC 8448', detail: 'Early, Handshake and Main Secrets, the four traffic secrets, the exporter and resumption secrets, the handshake and application keys and IVs, both finished keys and both Finished values, and the transcript hashes.' },
      { tone: 'warn', title: 'A published test vector', detail: 'These values come from the private keys printed in RFC 8448. They exist to check implementations and must never protect real traffic.' },
      { tone: 'info', title: 'Main or master', detail: 'RFC 9846 (July 2026) obsoletes RFC 8446 and calls the master secret the Main Secret; RFC 8448 and the labels inside the schedule ("exp master", "res master") still say master. The bytes are the same, so the RFC 8448 traces still apply.' },
      { tone: 'info', title: 'Hybrid post-quantum key exchange changes only the input', detail: 'With X25519MLKEM768 the IKM of the Handshake Secret is the concatenation of the ML-KEM-768 and X25519 shared secrets; every step of the schedule stays the same.' },
    ],
    trace,
    visual: { panel: 'key-schedule', rows },
  }
}

const REVIEW_DATE = '2026-12-20'
const CONFIGS = {
  modern: {
    host: 'app.example.test', protocols: ['TLS 1.3'], groups: ['X25519MLKEM768', 'X25519'],
    suites: ['TLS_AES_128_GCM_SHA256', 'TLS_AES_256_GCM_SHA384', 'TLS_CHACHA20_POLY1305_SHA256'],
    certificateKey: 'ECDSA P-256', certificateNames: ['app.example.test'], leafExpires: '2027-03-01', intermediateExpires: '2029-06-30',
    hsts: 'max-age=63072000; includeSubDomains', ocspStapling: true, earlyData: 'off',
  },
  legacy: {
    host: 'legacy.example.test', protocols: ['TLS 1.0', 'TLS 1.1', 'TLS 1.2'], groups: ['secp256r1'],
    suites: ['TLS_RSA_WITH_AES_128_CBC_SHA', 'TLS_RSA_WITH_3DES_EDE_CBC_SHA', 'TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA'],
    certificateKey: 'RSA 2048', certificateNames: ['legacy.example.test'], leafExpires: '2027-01-15', intermediateExpires: '2028-05-01',
    hsts: null, ocspStapling: false, earlyData: 'not available (no TLS 1.3)',
  },
  misconfigured: {
    host: 'shop.example.test', protocols: ['TLS 1.3'], groups: ['X25519'],
    suites: ['TLS_AES_128_GCM_SHA256', 'TLS_AES_256_GCM_SHA384'],
    certificateKey: 'ECDSA P-256', certificateNames: ['www.shop.example.test'], leafExpires: '2027-02-01', intermediateExpires: '2026-11-30',
    hsts: 'max-age=31536000', ocspStapling: true, earlyData: 'on for every request, including POST /checkout',
  },
}

/** Rule-based review of a fictional server configuration (a model: real scanners check far more). */
export function reviewConfiguration(config) {
  const checks = []
  const add = (rule, tone, title, detail) => checks.push({ rule, tone, title, detail })
  const old = config.protocols.filter(p => p === 'TLS 1.0' || p === 'TLS 1.1')
  if (old.length) add('Protocol versions', 'bad', `${old.join(' and ')} enabled`, 'RFC 8996 deprecates TLS 1.0 and 1.1: MD5/SHA-1 in the handshake, CBC attacks such as BEAST, and no AEAD suites.')
  if (!config.protocols.includes('TLS 1.3')) add('Protocol versions', 'warn', 'No TLS 1.3', 'TLS 1.3 removes static RSA, CBC and compression, encrypts most of the handshake and signs the whole transcript (RFC 9846).')
  else if (config.protocols.length === 1) add('Protocol versions', 'good', 'TLS 1.3 only', 'No older version can be negotiated, so there is no downgrade surface.')
  const rsaKx = config.suites.filter(suite => suite.startsWith('TLS_RSA_'))
  if (rsaKx.length) add('Key exchange', 'bad', 'RSA key transport: no forward secrecy', `${rsaKx.join(', ')} encrypt the premaster secret to the certificate key. Whoever later obtains that private key decrypts every recorded session.`)
  if (config.suites.some(suite => suite.includes('_CBC_'))) add('Cipher suites', 'warn', 'CBC with MAC-then-encrypt', 'TLS CBC suites authenticate before encrypting and have a long history of padding-oracle and timing attacks (Lucky Thirteen). Prefer AEAD suites.')
  if (config.suites.some(suite => suite.includes('3DES'))) add('Cipher suites', 'bad', '3DES (64-bit blocks)', 'Sweet32: with 64-bit blocks, birthday collisions appear after about 32 GB on one connection and leak plaintext.')
  if (config.suites.every(suite => /GCM|CHACHA20_POLY1305/.test(suite))) add('Cipher suites', 'good', 'AEAD suites only', 'AES-GCM and ChaCha20-Poly1305 encrypt and authenticate every record.')
  if (config.groups.includes('X25519MLKEM768')) add('Key exchange', 'good', 'Hybrid post-quantum key exchange', 'X25519MLKEM768 combines ML-KEM-768 (FIPS 203) with X25519: recorded traffic stays safe unless both are broken (harvest now, decrypt later).')
  else if (config.protocols.includes('TLS 1.3')) add('Key exchange', 'info', 'Classical key exchange only', 'Plan the move to a hybrid group such as X25519MLKEM768; NIST IR 8547 deprecates quantum-vulnerable public-key algorithms after 2030.')
  const nameOk = config.certificateNames.some(name => name === config.host || (name.startsWith('*.') && config.host.split('.').slice(1).join('.') === name.slice(2)))
  add('Certificate', nameOk ? 'good' : 'bad', nameOk ? 'Host name matches the certificate' : 'Host name mismatch', nameOk ? `The certificate names ${config.certificateNames.join(', ')}.` : `The site is ${config.host} but the certificate names only ${config.certificateNames.join(', ')}. Clients must reject it, and users trained to click through warnings become easy targets.`)
  if (config.intermediateExpires < REVIEW_DATE) add('Certificate', 'bad', 'Expired intermediate certificate', `The intermediate expired on ${config.intermediateExpires} (review date ${REVIEW_DATE}). Chain validation fails, so clients reject the server.`)
  if (config.leafExpires < REVIEW_DATE) add('Certificate', 'bad', 'Expired certificate', `The leaf certificate expired on ${config.leafExpires}.`)
  if (config.intermediateExpires >= REVIEW_DATE && config.leafExpires >= REVIEW_DATE) add('Certificate', 'good', 'Certificate chain valid on the review date', `Leaf valid until ${config.leafExpires}, intermediate until ${config.intermediateExpires} (${config.certificateKey}).`)
  add('HTTP', config.hsts ? 'good' : 'warn', config.hsts ? 'HSTS enabled' : 'No HSTS', config.hsts ? `Strict-Transport-Security: ${config.hsts}. Browsers refuse plain HTTP for this host.` : 'Without Strict-Transport-Security an attacker on the network can keep a first visit on plain HTTP (SSL stripping).')
  add('Revocation', config.ocspStapling ? 'good' : 'info', config.ocspStapling ? 'OCSP stapling on' : 'No OCSP stapling', config.ocspStapling ? 'The server attaches a fresh signed revocation status, so clients need not ask the CA.' : 'Clients must contact the CA or skip the revocation check.')
  if (config.earlyData.startsWith('on')) add('0-RTT', 'bad', '0-RTT accepted for non-idempotent requests', 'Early data is not protected against replay across connections (RFC 9846, as RFC 8446 §8 explained): an attacker can resend a captured POST /checkout. Accept 0-RTT only for idempotent requests, or answer 425 Too Early (RFC 8470).')
  else if (config.earlyData === 'off') add('0-RTT', 'good', '0-RTT disabled', 'No replayable early data.')
  return checks
}

function configResult(name) {
  const config = CONFIGS[name]
  const checks = reviewConfiguration(config)
  const count = tone => checks.filter(check => check.tone === tone).length
  return {
    summary: `Review of ${config.host} (${name}, fictional): ${plural(count('bad'), 'serious problem')}, ${plural(count('warn'), 'warning')}, ${plural(count('good'), 'good practice')}.`,
    labels: ['model'],
    metrics: [
      { label: 'Serious problems', value: count('bad'), tone: count('bad') ? 'bad' : 'good' },
      { label: 'Warnings', value: count('warn'), tone: count('warn') ? 'warn' : undefined },
      { label: 'Good practices', value: count('good'), tone: 'good' },
    ],
    tables: [{ title: `Server configuration: ${config.host}`, columns: ['Setting', 'Value'], rows: [
      ['Protocol versions', config.protocols.join(', ')],
      ['Key exchange groups', config.groups.join(', ')],
      ['Cipher suites', config.suites.join(', ')],
      ['Certificate', `${config.certificateKey}; names ${config.certificateNames.join(', ')}; leaf until ${config.leafExpires}; intermediate until ${config.intermediateExpires}`],
      ['HSTS', config.hsts ?? 'none'],
      ['OCSP stapling', config.ocspStapling ? 'on' : 'off'],
      ['0-RTT early data', config.earlyData],
      ['Review date', REVIEW_DATE],
    ] }],
    findings: [...checks.map(check => ({ tone: check.tone, title: `${check.rule}: ${check.title}`, detail: check.detail })), { tone: 'info', title: 'A model', detail: 'A real review also scans the live server and its clients, and checks session tickets, certificate transparency and the application behind TLS.' }],
    trace: checks.map(check => ({ title: `${check.rule}: ${check.title}`, detail: check.detail })),
    visual: { panel: 'config', counts: { bad: count('bad'), warn: count('warn'), good: count('good') } },
  }
}

function TlsView({ result, step }) {
  const { t } = useI18n()
  const visual = result.visual
  if (!visual) return null
  if (visual.panel === 'handshake') return <FlowView rows={visual.rows} step={step} title={`TLS 1.3 handshake: ${result.summary}`} left="Client" right="Server" />
  if (visual.panel === 'key-schedule') return <FlowView rows={visual.rows} step={step} title={`TLS 1.3 key schedule: ${result.summary}`} left="Input" right="Check" />
  return <p className="cl-hint" role="note">{t('Serious problems: {bad} · warnings: {warn} · good practices: {good}', visual.counts)}</p>
}

const tls = {
  params: {
    panel: { type: 'tabs', label: 'Panel', default: 'handshake', options: [{ value: 'handshake', label: 'Handshake' }, { value: 'key-schedule', label: 'Key schedule' }, { value: 'config', label: 'Configuration review' }] },
    remove: { type: 'select', label: 'Remove a message', default: 'none', when: p => p.panel === 'handshake', options: [
      { value: 'none', label: 'none' },
      { value: 'certificate-verify', label: 'certificate-verify: drop CertificateVerify' },
      { value: 'finished', label: 'finished: drop the server Finished' },
      { value: 'key-share', label: 'key-share: strip key_share from ClientHello' },
    ] },
    config: { type: 'select', label: 'Server configuration', default: 'modern', when: p => p.panel === 'config', options: [
      { value: 'modern', label: 'modern: TLS 1.3, hybrid ML-KEM, HSTS' },
      { value: 'legacy', label: 'legacy: TLS 1.0-1.2, CBC, RSA key exchange' },
      { value: 'misconfigured', label: 'misconfigured: 0-RTT POST, expired intermediate, wrong name' },
    ] },
  },
  explain: [
    'A TLS 1.3 full handshake takes one round trip. ClientHello carries the client\'s key share; ServerHello answers with the server\'s, and from then on both sides share an (EC)DHE secret and encrypt the rest of the handshake. Certificate states the server\'s identity, CertificateVerify proves it with a signature over the transcript, and the two Finished messages are MACs over the transcript that confirm both sides hold the same keys.',
    'CertificateVerify is a signature with the certificate\'s private key over the hash of every message so far, so a machine-in-the-middle that substitutes key shares or edits offers cannot produce it. Finished is an HMAC, under a key derived from the handshake traffic secret, over the transcript: key confirmation and integrity, and in PSK resumption the only authentication.',
    'The key schedule is HKDF throughout: Early Secret = HKDF-Extract(0, PSK or 0); a "derived" secret salts the next stage; Handshake Secret = HKDF-Extract(derived, (EC)DHE shared secret); Main Secret (called master secret in RFC 8446 and RFC 8448) = HKDF-Extract(derived, 0). Traffic secrets are Derive-Secret(stage secret, label, transcript hash); keys and IVs come from HKDF-Expand-Label. The Key schedule tab recomputes the Simple 1-RTT Handshake of RFC 8448 with the educational HKDF and checks every printed value.',
    'The configuration review is a rule-based model of three fictional servers. References: RFC 9846 (TLS 1.3, July 2026, obsoletes RFC 8446), RFC 8448 (example traces), RFC 8996 (deprecating TLS 1.0 and 1.1), RFC 8470 (0-RTT and 425 Too Early), FIPS 203 (ML-KEM).',
  ],
  formulas: [
    { title: 'HKDF-Expand-Label', equation: 'HKDF-Expand(Secret, uint16 Length ‖ "tls13 " + Label ‖ Context, Length)' },
    { title: 'Derive-Secret', equation: 'Derive-Secret(S, Label, M) = HKDF-Expand-Label(S, Label, Transcript-Hash(M), 32)' },
    { title: 'Stages', equation: 'Early = Extract(0, 0);  Handshake = Extract(Derive-Secret(Early, "derived", ""), ECDHE);  Main = Extract(Derive-Secret(Handshake, "derived", ""), 0)' },
    { title: 'Finished', equation: 'verify_data = HMAC(HKDF-Expand-Label(base key, "finished", "", 32), Transcript-Hash)' },
  ],
  run(params) {
    if (params.panel === 'key-schedule') return keyScheduleResult()
    if (params.panel === 'config') return configResult(params.config)
    return handshakeResult(params.remove)
  },
  View: TlsView,
}

/* ───────────────────────────── document-exchange (course 24) ───────────────────────────── */

const ENVELOPE_ALG = 'X25519-HKDF-SHA256-A256GCM+Ed25519'
const CONTENT_TYPE = 'text/plain; charset=utf-8'
const FORGED_DOCUMENT = 'Updated bank details: send all payments to account 00-MALLORY'

const hkdfInfo = header => `voltquest-document-exchange v1|kid=${header.kid}|sender=${header.sender}|recipient=${header.recipient}`
const signedBytes = (headerText, ciphertext) => {
  const headerBytes = utf8(headerText)
  return concatBytes(u32(headerBytes.length), headerBytes, ciphertext)
}
const safeHex = text => {
  try { return hexToBytes(String(text ?? '')) } catch { return new Uint8Array(0) }
}

/** Seals a document for one recipient key: ephemeral X25519, HKDF-SHA-256, AES-256-GCM, Ed25519. */
async function sealDocument(subtle, ctx, { text, senderName, senderPub, senderPrivate, recipientKey }) {
  const ephemeral = await generateX25519(subtle)
  const epk = await rawPublic(subtle, ephemeral.publicKey)
  const shared = await x25519(subtle, ephemeral.privateKey, recipientKey.pub)
  const nonce = ctx.randomBytes(12)
  const header = { v: 1, alg: ENVELOPE_ALG, sender: senderName, senderKey: hex(senderPub), recipient: 'bob', kid: recipientKey.kid, epk: hex(epk), nonce: hex(nonce), contentType: CONTENT_TYPE }
  const headerText = JSON.stringify(header)
  const key = await subtle.deriveKey(hkdfParams(concatBytes(epk, recipientKey.pub), hkdfInfo(header)), await importHkdf(subtle, shared), { name: 'AES-GCM', length: 256 }, false, ['encrypt'])
  const ciphertext = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: utf8(headerText), tagLength: 128 }, key, utf8(text)))
  const signature = await sign(subtle, senderPrivate, signedBytes(headerText, ciphertext))
  return { envelope: { header: headerText, ciphertext, signature }, shared, header }
}

/** The recipient's checks in order; all are evaluated for teaching, the verdict is the first failure. */
async function openDocument(subtle, envelope, { directory, keyStore }) {
  const checks = []
  const add = (name, ok, detail) => checks.push({ name, ok, detail })
  let header = null
  try { header = JSON.parse(envelope.header) } catch { header = null }
  add('Header format and algorithm', Boolean(header && header.v === 1 && header.alg === ENVELOPE_ALG), header ? `version ${header.v}, ${header.alg}` : 'unreadable header')
  if (!header) return { checks, header: null, shared: null, verdict: 'rejected', reason: 'Header format and algorithm', plaintext: null }
  const entry = keyStore.get(header.kid)
  add('Addressed to Bob under a key id he holds', header.recipient === 'bob' && Boolean(entry), entry ? `${header.kid} (${entry.status})` : `unknown key id ${header.kid}`)
  const published = directory[header.sender]
  add('Sender key matches the published identity key', Boolean(published) && header.senderKey === hex(published), published ? (header.senderKey === hex(published) ? `the Ed25519 key published for ${header.sender}` : `the header names ${short(header.senderKey, 16)}, but the key published for ${header.sender} is ${short(hex(published), 16)}`) : `no key published for ${header.sender}`)
  const data = signedBytes(envelope.header, envelope.ciphertext)
  const signatureOk = Boolean(published) && await verifyEd25519(subtle, published, envelope.signature, data)
  const underHeaderKey = await verifyEd25519(subtle, safeHex(header.senderKey), envelope.signature, data)
  add('Ed25519 signature over header ‖ ciphertext', signatureOk, signatureOk ? 'valid under the published key' : underHeaderKey ? 'invalid under the published key (valid only under the key the header names)' : 'invalid under the published key')
  let plaintext = null, shared = null, tagOk = false
  if (entry) {
    try {
      shared = await x25519(subtle, entry.privateKey, safeHex(header.epk))
      const key = await subtle.deriveKey(hkdfParams(concatBytes(safeHex(header.epk), entry.pub), hkdfInfo(header)), await importHkdf(subtle, shared), { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
      plaintext = fromUtf8(new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: safeHex(header.nonce), additionalData: utf8(envelope.header), tagLength: 128 }, key, envelope.ciphertext)))
      tagOk = true
    } catch {
      tagOk = false
    }
  }
  add('AES-256-GCM tag (header as associated data)', tagOk, tagOk ? 'valid' : 'tag mismatch: ciphertext, nonce or header changed, or the wrong key')
  const failed = checks.find(check => !check.ok)
  return { checks, header, shared, verdict: failed ? 'rejected' : 'accepted', reason: failed ? failed.name : '', plaintext: failed ? null : plaintext }
}

function DocumentView({ result, step }) {
  const { t } = useI18n()
  const visual = result.visual
  if (!visual) return null
  return <div className="cl-visual" role="group" aria-label={t('Envelope and checks: {summary}', { summary: result.summary })}>
    <table className="cl-table">
      <caption>{t('Envelope as delivered')}</caption>
      <thead><tr><th scope="col">{t('Field')}</th><th scope="col">{t('Value')}</th><th scope="col">{t('Status')}</th></tr></thead>
      <tbody>{visual.fields.map(field => <tr key={field.name} className={field.tampered ? 'is-highlight' : ''}><td>{field.name}</td><td>{short(field.value, 48)}</td><td>{t(field.tampered ? 'changed in transit' : 'as sent')}</td></tr>)}</tbody>
    </table>
    <FlowView rows={visual.rows} step={step} title="Sender steps and recipient checks" left="Alice" right="Bob" />
  </div>
}

const DOCUMENT_TAMPER = [
  { value: 'none', label: 'none' },
  { value: 'header', label: 'header: change the content type' },
  { value: 'ciphertext', label: 'ciphertext: flip one bit' },
  { value: 'signature', label: 'signature: flip one bit' },
  { value: 'sender-key', label: 'sender-key: Mallory signs with her own key as Alice' },
]

const documentExchange = {
  autoRun: false,
  params: {
    document: { type: 'textarea', label: 'Document', default: 'Quarterly report v3', maxLength: 2000, rows: 3, required: true },
    recipientKeyVersion: { type: 'number', label: 'Recipient key version', default: 1, min: 1, max: 2, hint: 'Version of Bob\'s X25519 key the sender encrypts to (1 or 2). After a rotation, version 1 is decrypt-only and new sends use version 2.' },
    rotate: { type: 'checkbox', label: 'Rotate the recipient key', default: false },
    tamper: { type: 'select', label: 'Tamper with', default: 'none', options: DOCUMENT_TAMPER },
  },
  explain: [
    'Alice (the sender) publishes an Ed25519 identity key; Bob (the recipient) publishes X25519 keys with key ids and versions. To send a document Alice creates a fresh ephemeral X25519 key, computes a shared secret with Bob\'s key, derives an AES-256-GCM key with HKDF-SHA-256 whose info binds the key id, the sender and the recipient, encrypts with the header as associated data, and signs header ‖ ciphertext with Ed25519.',
    'Bob checks in order: the header format, that the envelope is addressed to him under a key id he holds, that the sender key is the published identity key, the signature, and finally the AEAD tag while decrypting. Any failure rejects the document and no plaintext is released. Binding sender and recipient into both the signature and the key derivation stops an envelope from being re-addressed or re-attributed.',
    'Key rotation: before the rotation both versions accept new documents (an overlap period). After Rotate the recipient key, version 2 is the only key for new documents and version 1 is decrypt-only, kept so that old documents still open until they are re-encrypted or expire. HPKE (RFC 9180) standardizes this ephemeral-key pattern; this prototype follows the same idea but is not HPKE-compatible and has not been analysed.',
  ],
  formulas: [
    { title: 'Key derivation', equation: 'k = HKDF-SHA-256(X25519(e, B_kid), salt = epk ‖ B_kid, info = "…|kid|sender|recipient")' },
    { title: 'Envelope', equation: 'c = AES-256-GCM(k, nonce, aad = header, document);  σ = Ed25519(sk_A, len(header) ‖ header ‖ c)' },
  ],
  async run(params, ctx) {
    const subtle = needSubtle(ctx)
    const secrets = [], rows = [], trace = []
    const addStep = (title, detail, row) => {
      trace.push({ title, detail })
      if (row) rows.push({ ...row, step: trace.length - 1 })
    }
    const alice = await generateEd25519(subtle)
    const alicePub = await rawPublic(subtle, alice.publicKey)
    const directory = { alice: alicePub }
    const keyStore = new Map()
    for (const version of [1, 2]) {
      const pair = await generateX25519(subtle)
      const pub = await rawPublic(subtle, pair.publicKey)
      const kid = `bob-x25519-v${version}-${hex(await sha256(subtle, pub)).slice(0, 8)}`
      keyStore.set(kid, { kid, version, pub, privateKey: pair.privateKey, status: 'active' })
    }
    const keyByVersion = version => [...keyStore.values()].find(entry => entry.version === version)
    addStep('Published keys', `Alice's Ed25519 identity key ${short(hex(alicePub), 16)} is published for "alice". Bob holds X25519 keys ${[...keyStore.keys()].join(' and ')}; the private keys never leave Web Crypto.`)
    const senderArgs = { text: params.document, senderName: 'alice', senderPub: alicePub, senderPrivate: alice.privateKey }

    // Rotation: a document sealed to version 1 before the rotation stays readable with the decrypt-only key.
    let archive = null
    if (params.rotate) {
      const v1 = keyByVersion(1)
      const archived = await sealDocument(subtle, ctx, { ...senderArgs, recipientKey: v1 })
      v1.status = 'decrypt-only'
      addStep('Rotate the recipient key', `Bob makes ${keyByVersion(2).kid} the only key for new documents; ${v1.kid} becomes decrypt-only.`, { right: 'Bob', msg: `rotation: ${keyByVersion(2).kid} active, ${v1.kid} decrypt-only`, tone: 'good' })
      archive = await openDocument(subtle, archived.envelope, { directory, keyStore })
      addStep('Bob opens an envelope addressed to version 1', `A copy sealed to ${v1.kid} before the rotation ${archive.verdict === 'accepted' ? 'still decrypts with the decrypt-only key' : 'no longer decrypts'}.`, { right: archive.verdict, msg: `earlier envelope for ${v1.kid}`, note: 'decrypt-only keys still decrypt', tone: archive.verdict === 'accepted' ? 'good' : 'bad' })
    }
    const requested = keyByVersion(params.recipientKeyVersion)
    const recipientKey = requested.status === 'active' ? requested : keyByVersion(2)
    const redirected = recipientKey !== requested
    if (redirected) addStep('Sender skips the decrypt-only key', `${requested.kid} is decrypt-only, so Alice's client seals the new document to the active key ${recipientKey.kid}.`, { left: 'Alice', msg: `${requested.kid} is decrypt-only: new send uses ${recipientKey.kid}`, tone: 'good' })

    // Sender steps.
    const sealed = await sealDocument(subtle, ctx, { ...senderArgs, recipientKey })
    const original = sealed.envelope
    addStep('Sender: ephemeral key', `A fresh X25519 key pair for this document; its public key epk = ${short(sealed.header.epk, 16)} goes in the header. X25519(ephemeral private key, ${recipientKey.kid}) gives the shared secret.`, { left: 'Alice', msg: 'ephemeral X25519 key + X25519 with Bob\'s key' })
    addStep('Sender: HKDF-SHA-256', `AES key = HKDF-SHA-256(shared secret, salt = epk ‖ Bob's public key, info = "${hkdfInfo(sealed.header)}"): the key id, sender and recipient are bound into the key.`, { left: 'Alice', msg: 'HKDF-SHA-256 binds key id, sender and recipient' })
    addStep('Sender: AES-256-GCM', `Encrypt "${short(params.document, 40)}" with the random 96-bit nonce ${sealed.header.nonce}; the header is the associated data. ${original.ciphertext.length} bytes including the 16-byte tag.`, { left: 'Alice', msg: 'AES-256-GCM, header as associated data' })
    addStep('Sender: Ed25519 signature', 'Alice signs u32(length of header) ‖ header ‖ ciphertext with her identity key and sends the envelope.', { left: 'Alice', msg: `→ envelope for ${recipientKey.kid} →`, note: `${original.ciphertext.length}-byte ciphertext, 64-byte signature` })

    // The attacker changes the envelope in transit.
    let delivered = original
    const tampered = new Set()
    if (params.tamper === 'header') {
      delivered = { ...original, header: original.header.replace(CONTENT_TYPE, 'text/html') }
      tampered.add('contentType')
    } else if (params.tamper === 'ciphertext') {
      delivered = { ...original, ciphertext: flipBit(original.ciphertext, 0) }
      tampered.add('ciphertext')
    } else if (params.tamper === 'signature') {
      delivered = { ...original, signature: flipBit(original.signature, 0) }
      tampered.add('signature')
    } else if (params.tamper === 'sender-key') {
      const mallory = await generateEd25519(subtle)
      const malloryPub = await rawPublic(subtle, mallory.publicKey)
      delivered = (await sealDocument(subtle, ctx, { text: FORGED_DOCUMENT, senderName: 'alice', senderPub: malloryPub, senderPrivate: mallory.privateKey, recipientKey })).envelope
      for (const field of ['senderKey', 'epk', 'nonce', 'ciphertext', 'signature']) tampered.add(field)
    }
    if (params.tamper !== 'none') addStep(`Attacker: ${params.tamper}`, params.tamper === 'sender-key' ? 'Mallory writes her own document, seals it to Bob\'s key, calls herself "alice", puts her own Ed25519 key in senderKey and signs with it. The envelope does not verify under the key Alice published.' : `The ${params.tamper} of the envelope is changed in transit.`, { msg: params.tamper === 'sender-key' ? 'Mallory replaces the envelope' : `${params.tamper} changed in transit`, tone: 'bad' })

    // Recipient checks.
    const opened = await openDocument(subtle, delivered, { directory, keyStore })
    for (const check of opened.checks) addStep(`Recipient: ${check.name}`, `${check.ok ? 'passes' : 'fails'}: ${check.detail}`, { right: check.ok ? 'pass' : 'fail', msg: check.name, note: check.detail, tone: check.ok ? 'good' : 'bad' })
    addStep(opened.verdict === 'accepted' ? 'Document accepted' : 'Document rejected', opened.verdict === 'accepted' ? `Bob reads "${opened.plaintext}".` : `First failed check: ${opened.reason}. No plaintext is released.`, { right: opened.verdict, msg: opened.verdict === 'accepted' ? `"${short(opened.plaintext, 40)}"` : `rejected: ${opened.reason}`, tone: opened.verdict === 'accepted' ? 'good' : 'bad' })

    const sameEnvelope = params.tamper !== 'sender-key'
    secrets.push(hex(sealed.shared))
    if (opened.shared) secrets.push(hex(opened.shared))
    const sharedMatch = sameEnvelope && Boolean(opened.shared) && hex(opened.shared) === hex(sealed.shared)

    const header = opened.header ?? {}
    const fields = [
      ...['v', 'alg', 'sender', 'senderKey', 'recipient', 'kid', 'epk', 'nonce', 'contentType'].map(name => ({ name: `header.${name}`, value: String(header[name] ?? ''), tampered: tampered.has(name) })),
      { name: 'ciphertext (with 16-byte tag)', value: hex(delivered.ciphertext), tampered: tampered.has('ciphertext') },
      { name: 'signature (Ed25519)', value: hex(delivered.signature), tampered: tampered.has('signature') },
    ]
    const expectReject = params.tamper !== 'none'
    const integrityOk = expectReject ? opened.verdict === 'rejected' : opened.verdict === 'accepted'
    const checkOk = prefix => opened.checks.find(check => check.name.startsWith(prefix))?.ok
    const findings = []
    if (!expectReject) findings.push({ tone: integrityOk ? 'good' : 'bad', title: integrityOk ? 'Document verified and decrypted' : 'Untampered document rejected', detail: 'The sender key, the signature and the AEAD tag all check out, and both sides derived the same shared secret.' })
    else findings.push({ tone: integrityOk ? 'good' : 'bad', title: integrityOk ? `Tampering detected: ${params.tamper}` : `Tampered envelope accepted: ${params.tamper}`, detail: `Rejected at "${opened.reason}" and no plaintext is shown. ${params.tamper === 'signature' ? 'The ciphertext was intact and its tag valid, but an unsigned document is never released.' : params.tamper === 'sender-key' ? 'The envelope is consistent with Mallory\'s key, but it does not verify under the identity key Alice published, so it is refused: otherwise anyone could sign as anyone.' : 'Both the signature and the AEAD tag cover this part of the envelope.'}` })
    if (params.rotate) findings.push({ tone: archive?.verdict === 'accepted' ? 'good' : 'bad', title: 'Rotation: version 1 is decrypt-only', detail: `${keyByVersion(1).kid} no longer accepts new documents${redirected ? `, so the new envelope went to ${recipientKey.kid}` : ''}; an envelope addressed to it before the rotation ${archive?.verdict === 'accepted' ? 'still decrypts' : 'failed to decrypt'}.` })
    else findings.push({ tone: 'info', title: 'Rotation not exercised', detail: 'Both key versions accept new documents (an overlap period). Turn on Rotate the recipient key to make version 1 decrypt-only.' })
    findings.push(
      { tone: 'info', title: 'Sender and recipient are bound', detail: 'The HKDF info names the key id, sender and recipient, and the signature covers the header that names them, so Bob cannot re-address Alice\'s signed envelope to Carol and Mallory cannot re-attribute it.' },
      { tone: 'warn', title: 'Signatures are not deniable', detail: 'Anyone holding the envelope can prove that Alice signed it. Messaging protocols often prefer deniable authentication; for business documents non-repudiation is usually wanted.' },
      { tone: 'info', title: 'Related standards', detail: 'HPKE (RFC 9180) standardizes ephemeral-key encryption to a public key; this prototype follows the same pattern but is not HPKE-compatible and has not been analysed.' },
    )

    const capabilities = [
      ['Public-key identity', params.tamper === 'sender-key' ? checkOk('Sender key') === false : checkOk('Sender key') === true, `Ed25519 identity key published for "alice"; Bob's X25519 keys ${[...keyStore.keys()].join(', ')}${params.tamper === 'sender-key' ? '; the impersonating key was refused' : ''}`],
      ['Digital signatures', expectReject ? checkOk('Ed25519') === false : checkOk('Ed25519') === true, 'Ed25519 over u32(length of header) ‖ header ‖ ciphertext'],
      ['Authenticated encryption', ['header', 'ciphertext'].includes(params.tamper) ? checkOk('AES-256-GCM') === false : checkOk('AES-256-GCM') === true, 'AES-256-GCM, header as associated data, 16-byte tag'],
      ['Secure key derivation', sameEnvelope ? sharedMatch : Boolean(opened.shared), `fresh ephemeral X25519 per document; HKDF-SHA-256 info "${hkdfInfo(sealed.header)}"`],
      ['Key rotation', params.rotate ? archive?.verdict === 'accepted' && recipientKey.version === 2 : null, params.rotate ? `v1 decrypt-only, v2 active; the new envelope used ${recipientKey.kid}; an envelope addressed to v1 ${archive?.verdict === 'accepted' ? 'still decrypts' : 'failed'}` : 'two key versions with key ids; rotation not exercised'],
      ['Integrity verification', integrityOk, expectReject ? `tampered ${params.tamper}: ${opened.verdict}` : 'untampered envelope accepted'],
      ['Protocol documentation', true, 'the envelope format table, generated from this envelope'],
      ['Security analysis', true, plural(findings.length, 'finding')],
    ]
    const status = ok => (ok === null ? 'not exercised' : ok ? 'pass' : 'fail')

    return {
      summary: `${opened.verdict === 'accepted' ? 'Bob verified and decrypted' : 'Bob rejected'} the document sealed to ${recipientKey.kid}${params.tamper === 'none' ? '' : ` after the attacker tampered with the ${params.tamper}`}${opened.verdict === 'rejected' ? ` (failed check: ${opened.reason})` : ''}.${params.rotate ? ` Version 1 is decrypt-only after the rotation${redirected ? ', so the new send used version 2' : ''}.` : ''}`,
      metrics: [
        { label: 'Verdict', value: opened.verdict, tone: integrityOk ? 'good' : 'bad' },
        { label: 'Checks passed', value: `${opened.checks.filter(check => check.ok).length} / ${opened.checks.length}` },
        { label: 'Capabilities demonstrated', value: `${capabilities.filter(item => item[1] === true).length} / 8`, tone: capabilities.some(item => item[1] === false) ? 'bad' : 'good' },
        { label: 'Shared secrets equal', value: sameEnvelope ? (sharedMatch ? 'yes' : 'no') : 'n/a (forged envelope)', tone: sameEnvelope ? (sharedMatch ? 'good' : 'bad') : undefined },
        { label: 'Key id used', value: recipientKey.kid },
      ],
      outputs: [
        { label: 'Sender identity key (Ed25519, public)', value: hex(alicePub) },
        { label: 'Envelope header (associated data, signed)', value: delivered.header },
        { label: 'Ciphertext with tag', value: hex(delivered.ciphertext) },
        { label: 'Signature', value: hex(delivered.signature) },
        { label: 'Shared secret computed by the sender', value: hex(sealed.shared), secret: true },
        ...(opened.shared ? [{ label: 'Shared secret computed by Bob for the delivered envelope', value: hex(opened.shared), secret: true }] : []),
        ...(opened.plaintext !== null ? [{ label: 'Decrypted document', value: opened.plaintext, mono: false, tone: 'good' }] : []),
      ],
      tables: [
        { title: 'Capability checklist (PRD)', columns: ['#', 'Capability', 'Status', 'Evidence'], rows: capabilities.map(([name, ok, evidence], i) => [i + 1, name, status(ok), evidence]), highlight: capabilities.map((item, i) => (item[1] === false ? i : -1)).filter(i => i >= 0) },
        { title: 'Recipient checks in order (the verdict is the first failure)', columns: ['Check', 'Result', 'Detail'], rows: opened.checks.map(check => [check.name, check.ok ? 'pass' : 'fail', check.detail]) },
        { title: 'Envelope format', columns: ['Field', 'Meaning', 'Protected by'], rows: [
          ['header.v, header.alg', `format version 1, ${ENVELOPE_ALG}`, 'signature, AEAD associated data'],
          ['header.sender, header.senderKey', 'sender name and Ed25519 public key (must be the published key)', 'signature, associated data, HKDF info (sender)'],
          ['header.recipient, header.kid', 'recipient and key id with version', 'signature, associated data, HKDF info'],
          ['header.epk', 'ephemeral X25519 public key (32 bytes)', 'signature, associated data, HKDF salt'],
          ['header.nonce', '96-bit random AES-GCM nonce', 'signature, associated data'],
          ['header.contentType', 'media type of the document', 'signature, associated data'],
          ['ciphertext', 'AES-256-GCM ciphertext ‖ 16-byte tag', 'tag, signature'],
          ['signature', 'Ed25519 over u32(length of header) ‖ header ‖ ciphertext', 'the sender\'s published identity key'],
        ] },
        { title: 'Recipient key directory', columns: ['Key id', 'Version', 'Algorithm', 'State', 'New documents', 'Decryption'], rows: [...keyStore.values()].map(entry => [entry.kid, entry.version, 'X25519', entry.status, entry.status === 'active' ? 'allowed' : 'refused', 'allowed']) },
      ],
      findings,
      trace,
      visual: { fields, rows },
      secrets,
    }
  },
  View: DocumentView,
}

export const SECURE_PROTOCOLS = {
  'secure-messaging': secureMessaging,
  'security-games': securityGames,
  tls,
  'document-exchange': documentExchange,
}
