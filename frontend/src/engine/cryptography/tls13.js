/**
 * TLS 1.3 key schedule (RFC 9846, July 2026, which obsoletes RFC 8446 and keeps its key schedule) on the
 * educational HMAC and HKDF of mac.js, for the `tls` tool (course 21). The schedule is reproduced from
 * the published trace of RFC 8448 §3 "Simple 1-RTT Handshake" (cipher suite TLS_AES_128_GCM_SHA256,
 * key exchange X25519): its inputs are the trace's (EC)DHE shared secret and transcript hashes, copied
 * from the RFC, and every derived value is compared with the value the RFC prints. The handshake
 * messages are included so transcript hashes and Finished values can be recomputed. All values here
 * are a published test vector, never live keys. Verified in tls13.test.js (RFC 8448 and OpenSSL).
 */

import { bytesToHex, concatBytes, hexToBytes, utf8 } from './bytes.js'
import { hkdfExpand, hkdfExtract, hmacSha256 } from './mac.js'
import { sha256 } from './sha256.js'

export const HASH_LENGTH = 32
const EMPTY = new Uint8Array(0)
const ZEROS = new Uint8Array(HASH_LENGTH)

/**
 * The `info` of HKDF-Expand-Label: struct { uint16 length; opaque label<7..255> = "tls13 " + Label;
 * opaque context<0..255>; } HkdfLabel.
 */
export function hkdfLabel(label, context, length) {
  const full = utf8(`tls13 ${label}`)
  if (full.length < 7 || full.length > 255) throw new Error('A TLS 1.3 label is 7-255 bytes including "tls13 ".')
  if (context.length > 255) throw new Error('A TLS 1.3 context is at most 255 bytes.')
  if (!Number.isInteger(length) || length < 1 || length > 65535) throw new Error('HKDF-Expand-Label length must be 1-65535.')
  return concatBytes(Uint8Array.of(length >> 8, length & 255, full.length), full, Uint8Array.of(context.length), context)
}

/** HKDF-Expand-Label(Secret, Label, Context, Length) = HKDF-Expand(Secret, HkdfLabel, Length). */
export const hkdfExpandLabel = (secret, label, context, length) => hkdfExpand(secret, hkdfLabel(label, context, length), length).okm

/** Derive-Secret(Secret, Label, Messages) with the transcript hash already computed. */
export const deriveSecret = (secret, label, transcriptHash) => hkdfExpandLabel(secret, label, transcriptHash, HASH_LENGTH)

/** Transcript-Hash(M1 ‖ … ‖ Mn): SHA-256 over the handshake messages, each with its 4-byte header. */
export const transcriptHash = (...messages) => sha256(concatBytes(...messages))

/** Traffic key and IV of a traffic secret ([sender]_write_key / _iv). */
export const trafficKeys = (secret, keyLength = 16, ivLength = 12) => ({
  key: hkdfExpandLabel(secret, 'key', EMPTY, keyLength),
  iv: hkdfExpandLabel(secret, 'iv', EMPTY, ivLength),
})

/** finished_key = HKDF-Expand-Label(BaseKey, "finished", "", Hash.length). */
export const finishedKey = baseKey => hkdfExpandLabel(baseKey, 'finished', EMPTY, HASH_LENGTH)

/** verify_data = HMAC(finished_key, Transcript-Hash(handshake messages so far)). */
export const finishedVerifyData = (baseKey, transcript) => hmacSha256(finishedKey(baseKey), transcript)

/** Per-record nonce: the 64-bit record sequence number, left-padded to the IV length, XOR the IV. */
export function recordNonce(iv, sequence) {
  const nonce = Uint8Array.from(iv)
  let value = BigInt(sequence)
  for (let i = nonce.length - 1; i >= nonce.length - 8 && value > 0n; i--, value >>= 8n) nonce[i] ^= Number(value & 255n)
  return nonce
}

const hex = bytesToHex
const deepFreeze = value => {
  if (value && typeof value === 'object') for (const item of Object.values(value)) deepFreeze(item)
  return Object.freeze(value)
}
const show = bytes => (bytes.length ? hex(bytes) : '(empty)')

/**
 * The full TLS 1.3 key schedule for a (EC)DHE handshake without PSK (or with `psk`).
 * Transcript hashes: `helloHash` = ClientHello..ServerHello, `certificateVerifyHash` =
 * ClientHello..CertificateVerify (optional, for the server Finished), `serverFinishedHash` =
 * ClientHello..server Finished, `clientFinishedHash` = ClientHello..client Finished (optional).
 * Returns { values, steps }; each step lists its formula, inputs, HkdfLabel info and outputs (hex).
 */
export function keySchedule({ psk = null, sharedSecret, helloHash, certificateVerifyHash = null, serverFinishedHash, clientFinishedHash = null, keyLength = 16, ivLength = 12 }) {
  const steps = []
  const values = {}
  const add = (step, outputs) => {
    for (const [id, bytes] of Object.entries(outputs)) values[id] = bytes
    steps.push({ ...step, outputs: Object.entries(outputs).map(([id, bytes]) => ({ id, hex: hex(bytes) })) })
  }
  const emptyHash = sha256(EMPTY)
  const derive = (id, title, secret, secretName, label, transcript, transcriptName) => add({
    id, title, formula: `Derive-Secret(${secretName}, "${label}", ${transcriptName}) = HKDF-Expand-Label(${secretName}, "${label}", Transcript-Hash, 32)`,
    inputs: [{ name: secretName, hex: hex(secret) }, { name: `Transcript-Hash(${transcriptName})`, hex: show(transcript) }],
    info: hex(hkdfLabel(label, transcript, HASH_LENGTH)),
  }, { [id]: deriveSecret(secret, label, transcript) })
  const keys = (id, title, secret, secretName) => {
    const { key, iv } = trafficKeys(secret, keyLength, ivLength)
    add({
      id, title, formula: `key = HKDF-Expand-Label(${secretName}, "key", "", ${keyLength}); iv = HKDF-Expand-Label(${secretName}, "iv", "", ${ivLength})`,
      inputs: [{ name: secretName, hex: hex(secret) }],
      info: `${hex(hkdfLabel('key', EMPTY, keyLength))} · ${hex(hkdfLabel('iv', EMPTY, ivLength))}`,
    }, { [`${id}Key`]: key, [`${id}Iv`]: iv })
  }

  const ikm0 = psk ?? ZEROS
  add({ id: 'earlySecret', title: 'Early Secret', formula: 'HKDF-Extract(salt = 0, IKM = PSK or 0)', inputs: [{ name: 'salt', hex: hex(ZEROS) }, { name: psk ? 'IKM (PSK)' : 'IKM (no PSK: 32 zero bytes)', hex: hex(ikm0) }] }, { earlySecret: hkdfExtract(ZEROS, ikm0) })
  derive('derivedForHandshake', 'Derived secret for the handshake stage', values.earlySecret, 'Early Secret', 'derived', emptyHash, '""')
  add({ id: 'handshakeSecret', title: 'Handshake Secret', formula: 'HKDF-Extract(salt = derived, IKM = (EC)DHE shared secret)', inputs: [{ name: 'salt (derived)', hex: hex(values.derivedForHandshake) }, { name: 'IKM ((EC)DHE shared secret)', hex: hex(sharedSecret) }] }, { handshakeSecret: hkdfExtract(values.derivedForHandshake, sharedSecret) })
  derive('clientHandshakeTraffic', 'client_handshake_traffic_secret', values.handshakeSecret, 'Handshake Secret', 'c hs traffic', helloHash, 'ClientHello..ServerHello')
  derive('serverHandshakeTraffic', 'server_handshake_traffic_secret', values.handshakeSecret, 'Handshake Secret', 's hs traffic', helloHash, 'ClientHello..ServerHello')
  keys('serverHandshake', 'Server handshake write key and IV', values.serverHandshakeTraffic, 'server_handshake_traffic_secret')
  keys('clientHandshake', 'Client handshake write key and IV', values.clientHandshakeTraffic, 'client_handshake_traffic_secret')
  const serverFinished = { serverFinishedKey: finishedKey(values.serverHandshakeTraffic) }
  if (certificateVerifyHash) serverFinished.serverFinishedVerifyData = hmacSha256(serverFinished.serverFinishedKey, certificateVerifyHash)
  add({
    id: 'serverFinished', title: 'Server finished_key and Finished verify_data',
    formula: 'finished_key = HKDF-Expand-Label(server_handshake_traffic_secret, "finished", "", 32); verify_data = HMAC(finished_key, Transcript-Hash(ClientHello..CertificateVerify))',
    inputs: [{ name: 'server_handshake_traffic_secret', hex: hex(values.serverHandshakeTraffic) }, ...(certificateVerifyHash ? [{ name: 'Transcript-Hash(ClientHello..CertificateVerify)', hex: hex(certificateVerifyHash) }] : [])],
    info: hex(hkdfLabel('finished', EMPTY, HASH_LENGTH)),
  }, serverFinished)
  derive('derivedForMaster', 'Derived secret for the main stage', values.handshakeSecret, 'Handshake Secret', 'derived', emptyHash, '""')
  add({ id: 'masterSecret', title: 'Main Secret ("master secret" in RFC 8446 and RFC 8448)', formula: 'HKDF-Extract(salt = derived, IKM = 0)', inputs: [{ name: 'salt (derived)', hex: hex(values.derivedForMaster) }, { name: 'IKM (32 zero bytes)', hex: hex(ZEROS) }] }, { masterSecret: hkdfExtract(values.derivedForMaster, ZEROS) })
  derive('clientApplicationTraffic', 'client_application_traffic_secret_0', values.masterSecret, 'Main Secret', 'c ap traffic', serverFinishedHash, 'ClientHello..server Finished')
  derive('serverApplicationTraffic', 'server_application_traffic_secret_0', values.masterSecret, 'Main Secret', 's ap traffic', serverFinishedHash, 'ClientHello..server Finished')
  derive('exporterMaster', 'exporter_master_secret', values.masterSecret, 'Main Secret', 'exp master', serverFinishedHash, 'ClientHello..server Finished')
  keys('serverApplication', 'Server application write key and IV', values.serverApplicationTraffic, 'server_application_traffic_secret_0')
  keys('clientApplication', 'Client application write key and IV', values.clientApplicationTraffic, 'client_application_traffic_secret_0')
  const clientFinished = { clientFinishedKey: finishedKey(values.clientHandshakeTraffic) }
  clientFinished.clientFinishedVerifyData = hmacSha256(clientFinished.clientFinishedKey, serverFinishedHash)
  add({
    id: 'clientFinished', title: 'Client finished_key and Finished verify_data',
    formula: 'finished_key = HKDF-Expand-Label(client_handshake_traffic_secret, "finished", "", 32); verify_data = HMAC(finished_key, Transcript-Hash(ClientHello..server Finished))',
    inputs: [{ name: 'client_handshake_traffic_secret', hex: hex(values.clientHandshakeTraffic) }, { name: 'Transcript-Hash(ClientHello..server Finished)', hex: hex(serverFinishedHash) }],
    info: hex(hkdfLabel('finished', EMPTY, HASH_LENGTH)),
  }, clientFinished)
  if (clientFinishedHash) derive('resumptionMaster', 'resumption_master_secret', values.masterSecret, 'Main Secret', 'res master', clientFinishedHash, 'ClientHello..client Finished')
  return { values, steps }
}

/**
 * RFC 8448 §3 "Simple 1-RTT Handshake": the handshake messages, the inputs of the key schedule
 * (copied from the RFC) and the values the RFC prints (hex, copied from the RFC text).
 */
export const RFC8448_SIMPLE = deepFreeze({
  suite: 'TLS_AES_128_GCM_SHA256',
  group: 'x25519',
  messages: {
    clientHello: '010000c00303cb34ecb1e78163ba1c38c6dacb196a6dffa21a8d9912ec18a2ef6283024dece700000613011303130201'
      + '0000910000000b0009000006736572766572ff01000100000a00140012001d0017001800190100010101020103010400'
      + '230000003300260024001d002099381de560e4bd43d23d8e435a7dbafeb3c06e51c13cae4d5413691e529aaf2c002b00'
      + '03020304000d0020001e040305030603020308040805080604010501060102010402050206020202002d00020101001c'
      + '00024001',
    serverHello: '020000560303a6af06a4121860dc5e6e60249cd34c95930c8ac5cb1434dac155772ed3e2692800130100002e00330024'
      + '001d0020c9828876112095fe66762bdbf7c672e156d6cc253b833df1dd69b1b04e751f0f002b00020304',
    encryptedExtensions: '080000240022000a00140012001d00170018001901000101010201030104001c0002400100000000',
    certificate: '0b0001b9000001b50001b0308201ac30820115a003020102020102300d06092a864886f70d01010b0500300e310c300a'
      + '06035504031303727361301e170d3136303733303031323335395a170d3236303733303031323335395a300e310c300a'
      + '0603550403130372736130819f300d06092a864886f70d010101050003818d0030818902818100b4bb498f8279303d98'
      + '0836399b36c6988c0c68de55e1bdb826d3901a2461eafd2de49a91d015abbc9a95137ace6c1af19eaa6af98c7ced4312'
      + '0998e187a80ee0ccb0524b1b018c3e0b63264d449a6d38e22a5fda430846748030530ef0461c8ca9d9efbfae8ea6d1d0'
      + '3e2bd193eff0ab9a8002c47428a6d35a8d88d79f7f1e3f0203010001a31a301830090603551d1304023000300b060355'
      + '1d0f0404030205a0300d06092a864886f70d01010b05000381810085aad2a0e5b9276b908c65f73a7267170618a54c5f'
      + '8a7b337d2df7a594365417f2eae8f8a58c8f8172f9319cf36b7fd6c55b80f21a03015156726096fd335e5e67f2dbf102'
      + '702e608ccae6bec1fc63a42a99be5c3eb7107c3c54e9b9eb2bd5203b1c3b84e0a8b2f759409ba3eac9d91d402dcc0cc8'
      + 'f8961229ac9187b42b4de10000',
    certificateVerify: '0f000084080400805a747c5d88fa9bd2e55ab085a61015b7211f824cd484145ab3ff52f1fda8477b0b7abc90db78e2d3'
      + '3a5c141a078653fa6bef780c5ea248eeaaa785c4f394cab6d30bbe8d4859ee511f602957b15411ac027671459e46445c'
      + '9ea58c181e818e95b8c3fb0bf3278409d3be152a3da5043e063dda65cdf5aea20d53dfacd42f74f3',
    serverFinished: '140000209b9b141d906337fbd2cbdce71df4deda4ab42c309572cb7fffee5454b78f0718',
    clientFinished: '14000020a8ec436d677634ae525ac1fcebe11a039ec17694fac6e98527b642f2edd5ce61',
  },
  inputs: {
    clientKeyShare: '99381de560e4bd43d23d8e435a7dbafeb3c06e51c13cae4d5413691e529aaf2c',
    serverKeyShare: 'c9828876112095fe66762bdbf7c672e156d6cc253b833df1dd69b1b04e751f0f',
    sharedSecret: '8bd4054fb55b9d63fdfbacf9f04b9f0d35e6d63f537563efd46272900f89492d',
    helloHash: '860c06edc07858ee8e78f0e7428c58edd6b43f2ca3e6e95f02ed063cf0e1cad8',
    serverFinishedHash: '9608102a0f1ccc6db6250b7b7e417b1a000eaada3daae4777a7686c9ff83df13',
    clientFinishedHash: '209145a96ee8e2a122ff810047cc952684658d6049e86429426db87c54ad143d',
  },
  printed: {
    emptyHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    earlySecret: '33ad0a1c607ec03b09e6cd9893680ce210adf300aa1f2660e1b22e10f170f92a',
    derivedForHandshake: '6f2615a108c702c5678f54fc9dbab69716c076189c48250cebeac3576c3611ba',
    handshakeSecret: '1dc826e93606aa6fdc0aadc12f741b01046aa6b99f691ed221a9f0ca043fbeac',
    clientHandshakeTraffic: 'b3eddb126e067f35a780b3abf45e2d8f3b1a950738f52e9600746a0e27a55a21',
    serverHandshakeTraffic: 'b67b7d690cc16c4e75e54213cb2d37b4e9c912bcded9105d42befd59d391ad38',
    serverHandshakeKey: '3fce516009c21727d0f2e4e86ee403bc',
    serverHandshakeIv: '5d313eb2671276ee13000b30',
    clientHandshakeKey: 'dbfaa693d1762c5b666af5d950258d01',
    clientHandshakeIv: '5bd3c71b836e0b76bb73265f',
    serverFinishedKey: '008d3b66f816ea559f96b537e885c31fc068bf492c652f01f288a1d8cdc19fc8',
    serverFinishedVerifyData: '9b9b141d906337fbd2cbdce71df4deda4ab42c309572cb7fffee5454b78f0718',
    derivedForMaster: '43de77e0c77713859a944db9db2590b53190a65b3ee2e4f12dd7a0bb7ce254b4',
    masterSecret: '18df06843d13a08bf2a449844c5f8a478001bc4d4c627984d5a41da8d0402919',
    clientApplicationTraffic: '9e40646ce79a7f9dc05af8889bce6552875afa0b06df0087f792ebb7c17504a5',
    serverApplicationTraffic: 'a11af9f05531f856ad47116b45a950328204b4f44bfb6b3a4b4f1f3fcb631643',
    exporterMaster: 'fe22f881176eda18eb8f44529e6792c50c9a3f89452f68d8ae311b4309d3cf50',
    serverApplicationKey: '9f02283b6c9c07efc26bb9f2ac92e356',
    serverApplicationIv: 'cf782b88dd83549aadf1e984',
    clientApplicationKey: '17422dda596ed5d9acd890e3c63f5051',
    clientApplicationIv: '5b78923dee08579033e523d9',
    clientFinishedKey: 'b80ad01015fb2f0bd65ff7d4da5d6bf83f84821d1f87fdc7d3c75b5a7b42d9c4',
    clientFinishedVerifyData: 'a8ec436d677634ae525ac1fcebe11a039ec17694fac6e98527b642f2edd5ce61',
    resumptionMaster: '7df235f2031d2a051287d02b0241b0bfdaf86cc856231f2d5aba46c434ec196c',
  },
})

/** Recomputes the transcript hashes from the RFC's handshake messages. */
export function rfc8448Transcripts() {
  const m = Object.fromEntries(Object.entries(RFC8448_SIMPLE.messages).map(([name, value]) => [name, hexToBytes(value)]))
  const hello = transcriptHash(m.clientHello, m.serverHello)
  const certificateVerify = transcriptHash(m.clientHello, m.serverHello, m.encryptedExtensions, m.certificate, m.certificateVerify)
  const serverFinished = transcriptHash(m.clientHello, m.serverHello, m.encryptedExtensions, m.certificate, m.certificateVerify, m.serverFinished)
  const clientFinished = transcriptHash(m.clientHello, m.serverHello, m.encryptedExtensions, m.certificate, m.certificateVerify, m.serverFinished, m.clientFinished)
  const { inputs, printed } = RFC8448_SIMPLE
  return [
    { id: 'emptyHash', title: 'Transcript-Hash("") (context of "derived")', hex: hex(sha256(EMPTY)), expected: printed.emptyHash, printed: true },
    { id: 'helloHash', title: 'Transcript-Hash(ClientHello..ServerHello)', hex: hex(hello), expected: inputs.helloHash, printed: true },
    { id: 'certificateVerifyHash', title: 'Transcript-Hash(ClientHello..CertificateVerify)', hex: hex(certificateVerify), expected: null, printed: false },
    { id: 'serverFinishedHash', title: 'Transcript-Hash(ClientHello..server Finished)', hex: hex(serverFinished), expected: inputs.serverFinishedHash, printed: true },
    { id: 'clientFinishedHash', title: 'Transcript-Hash(ClientHello..client Finished)', hex: hex(clientFinished), expected: inputs.clientFinishedHash, printed: true },
  ].map(item => ({ ...item, match: item.expected === null ? null : item.hex === item.expected }))
}

/**
 * The key schedule computed from RFC 8448's inputs, each output compared with the RFC's printed value.
 * The ClientHello..CertificateVerify hash (not printed by the RFC) is recomputed from its messages.
 */
export function rfc8448KeySchedule() {
  const { inputs, printed } = RFC8448_SIMPLE
  const transcripts = rfc8448Transcripts()
  const schedule = keySchedule({
    sharedSecret: hexToBytes(inputs.sharedSecret),
    helloHash: hexToBytes(inputs.helloHash),
    certificateVerifyHash: hexToBytes(transcripts.find(item => item.id === 'certificateVerifyHash').hex),
    serverFinishedHash: hexToBytes(inputs.serverFinishedHash),
    clientFinishedHash: hexToBytes(inputs.clientFinishedHash),
  })
  const steps = schedule.steps.map(step => ({ ...step, outputs: step.outputs.map(output => ({ ...output, expected: printed[output.id] ?? null, match: printed[output.id] === undefined ? null : printed[output.id] === output.hex })) }))
  const outputs = steps.flatMap(step => step.outputs)
  const checked = outputs.filter(output => output.match !== null)
  const transcriptChecks = transcripts.filter(item => item.match !== null)
  return {
    steps,
    transcripts,
    checked: checked.length + transcriptChecks.length,
    matched: checked.filter(output => output.match).length + transcriptChecks.filter(item => item.match).length,
    allMatch: checked.every(output => output.match) && transcriptChecks.every(item => item.match),
  }
}
