import { createCipheriv, createHmac, createPrivateKey, createPublicKey, diffieHellman } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { bytesToHex, concatBytes, hexToBytes, toBase64 } from './bytes.js'
import { RFC8448_SIMPLE, deriveSecret, finishedVerifyData, hkdfExpandLabel, hkdfLabel, keySchedule, recordNonce, rfc8448KeySchedule, rfc8448Transcripts, trafficKeys, transcriptHash } from './tls13.js'

const hex = bytesToHex
const h = hexToBytes
const b64url = bytes => toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

// Values copied from the text of RFC 8448 §3 "Simple 1-RTT Handshake" (independently of tls13.js).
const RFC = {
  clientPrivate: '49af42ba7f7994852d713ef2784bcbcaa7911de26adc5642cb634540e7ea5005',
  clientPublic: '99381de560e4bd43d23d8e435a7dbafeb3c06e51c13cae4d5413691e529aaf2c',
  serverPrivate: 'b1580eeadf6dd589b8ef4f2d5652578cc810e9980191ec8d058308cea216a21e',
  serverPublic: 'c9828876112095fe66762bdbf7c672e156d6cc253b833df1dd69b1b04e751f0f',
  derivedInfo: '00200d746c733133206465726976656420e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b8'
    + '55',
  clientHandshakeTrafficInfo: '002012746c7331332063206873207472616666696320860c06edc07858ee8e78f0e7428c58edd6b43f2ca3e6e95f02ed'
    + '063cf0e1cad8',
  serverApplicationTrafficInfo: '002012746c73313320732061702074726166666963209608102a0f1ccc6db6250b7b7e417b1a000eaada3daae4777a76'
    + '86c9ff83df13',
  exporterInfo: '002010746c73313320657870206d6173746572209608102a0f1ccc6db6250b7b7e417b1a000eaada3daae4777a7686c9'
    + 'ff83df13',
  keyInfo: '001009746c733133206b657900',
  ivInfo: '000c08746c73313320697600',
  finishedInfo: '00200e746c7331332066696e697368656400',
  serverHandshakeRecord: '17030302a2d1ff334a56f5bff6594a07cc87b580233f500f45e489e7f33af35edf7869fcf40aa40aa2b8ea73f848a7ca'
    + '07612ef9f945cb960b4068905123ea78b111b429ba9191cd05d2a389280f526134aadc7fc78c4b729df828b5ecf7b13b'
    + 'd9aefb0e57f271585b8ea9bb355c7c79020716cfb9b1183ef3ab20e37d57a6b9d7477609aee6e122a4cf51427325250c'
    + '7d0e509289444c9b3a648f1d71035d2ed65b0e3cdd0cbae8bf2d0b227812cbb360987255cc744110c453baa4fcd61092'
    + '8d809810e4b7ed1a8fd991f06aa6248204797e36a6a73b70a2559c09ead686945ba246ab66e5edd8044b4c6de3fcf2a8'
    + '9441ac66272fd8fb330ef8190579b3684596c960bd596eea520a56a8d650f563aad27409960dca63d3e688611ea5e22f'
    + '4415cf9538d51a200c27034272968a264ed6540c84838d89f72c24461aad6d26f59ecaba9acbbb317b66d902f4f292a3'
    + '6ac1b639c637ce343117b659622245317b49eeda0c6258f100d7d961ffb138647e92ea330faeea6dfa31c7a84dc3bd7e'
    + '1b7a6c7178af36879018e3f252107f243d243dc7339d5684c8b0378bf30244da8c87c843f5e56eb4c5e8280a2b48052c'
    + 'f93b16499a66db7cca71e4599426f7d461e66f99882bd89fc50800becca62d6c74116dbd2972fda1fa80f85df881edbe'
    + '5a37668936b335583b599186dc5c6918a396fa48a181d6b6fa4f9d62d513afbb992f2b992f67f8afe67f76913fa388cb'
    + '5630c8ca01e0c65d11c66a1e2ac4c85977b7c7a6999bbf10dc35ae69f5515614636c0b9b68c19ed2e31c0b3b66763038'
    + 'ebba42f3b38edc0399f3a9f23faa63978c317fc9fa66a73f60f0504de93b5b845e275592c12335ee340bbc4fddd50278'
    + '4016e4b3be7ef04dda49f4b440a30cb5d2af939828fd4ae3794e44f94df5a631ede42c1719bfdabf0253fe5175be898e'
    + '750edc53370d2b',
  clientFinishedRecord: '170303003575ec4dc238cce60b298044a71e219c56cc77b0517fe9b93c7a4bfc44d87f38f80338ac98fc46deb384bd1c'
    + 'aeacab6867d726c40546',
  clientApplicationRecord: '1703030043a23f7054b62c94d0affafe8228ba55cbefacea42f914aa66bcab3f2b9819a8a5b46b395bd54a9a20441e2b'
    + '62974e1f5a6292a2977014bd1e3deae63aeebb21694915e4',
  serverApplicationRecord: '17030300432e937e11ef4ac740e538ad36005fc4a46932fc3225d05f82aa1b36e30efaf97d90e6dffc602dcb501a59a8'
    + 'fcc49c4bf2e5f0a21c0047c2abf332540dd032e167c2955d',
  applicationPayload: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f202122232425262728292a2b2c2d2e2f'
    + '3031',
}

// RFC 8448 §3 printed values, keyed by the schedule output they check.
const PRINTED = {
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
}

/** HKDF-Expand (RFC 5869) written with OpenSSL's HMAC: an implementation independent of mac.js. */
function opensslExpand(prk, info, length) {
  const blocks = []
  let previous = Buffer.alloc(0)
  for (let i = 1; blocks.length * 32 < length; i++) {
    previous = createHmac('sha256', prk).update(Buffer.concat([previous, Buffer.from(info), Buffer.from([i])])).digest()
    blocks.push(previous)
  }
  return new Uint8Array(Buffer.concat(blocks).subarray(0, length))
}

/** TLS 1.3 record protection with OpenSSL's AES-128-GCM: header ‖ AEAD(key, nonce, aad = header, content ‖ type). */
function protectRecord(key, nonce, content, contentType) {
  const length = content.length + 1 + 16
  const header = Uint8Array.of(0x17, 0x03, 0x03, length >> 8, length & 255)
  const cipher = createCipheriv('aes-128-gcm', key, nonce)
  cipher.setAAD(header)
  const body = Buffer.concat([cipher.update(concatBytes(content, Uint8Array.of(contentType))), cipher.final(), cipher.getAuthTag()])
  return hex(concatBytes(header, body))
}

describe('HKDF-Expand-Label (RFC 9846 / RFC 8446 §7.1)', () => {
  it('encodes HkdfLabel exactly as RFC 8448 prints it', () => {
    const emptyHash = h('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(hex(hkdfLabel('derived', emptyHash, 32))).toBe(RFC.derivedInfo)
    expect(hex(hkdfLabel('c hs traffic', h(RFC8448_SIMPLE.inputs.helloHash), 32))).toBe(RFC.clientHandshakeTrafficInfo)
    expect(hex(hkdfLabel('s ap traffic', h(RFC8448_SIMPLE.inputs.serverFinishedHash), 32))).toBe(RFC.serverApplicationTrafficInfo)
    expect(hex(hkdfLabel('exp master', h(RFC8448_SIMPLE.inputs.serverFinishedHash), 32))).toBe(RFC.exporterInfo)
    expect(hex(hkdfLabel('key', new Uint8Array(0), 16))).toBe(RFC.keyInfo)
    expect(hex(hkdfLabel('iv', new Uint8Array(0), 12))).toBe(RFC.ivInfo)
    expect(hex(hkdfLabel('finished', new Uint8Array(0), 32))).toBe(RFC.finishedInfo)
    expect(() => hkdfLabel('x'.repeat(250), new Uint8Array(0), 32)).toThrow()
    expect(() => hkdfLabel('key', new Uint8Array(256), 32)).toThrow()
  })
  it('agrees with an HKDF-Expand built on OpenSSL HMAC for short and multi-block outputs', () => {
    const secret = h(PRINTED.handshakeSecret)
    for (const [label, context, length] of [['c hs traffic', h(RFC8448_SIMPLE.inputs.helloHash), 32], ['key', new Uint8Array(0), 16], ['iv', new Uint8Array(0), 12], ['exporter', h('0102'), 80]]) {
      expect(hex(hkdfExpandLabel(secret, label, context, length))).toBe(hex(opensslExpand(secret, hkdfLabel(label, context, length), length)))
    }
    expect(hex(deriveSecret(secret, 's hs traffic', h(RFC8448_SIMPLE.inputs.helloHash)))).toBe(PRINTED.serverHandshakeTraffic)
  })
})

describe('RFC 8448 §3 simple 1-RTT handshake', () => {
  it('starts from the X25519 shared secret of the RFC key pairs (checked with OpenSSL)', () => {
    const jwk = (d, x) => ({ kty: 'OKP', crv: 'X25519', x: b64url(h(x)), ...(d ? { d: b64url(h(d)) } : {}) })
    const clientShare = diffieHellman({ privateKey: createPrivateKey({ key: jwk(RFC.clientPrivate, RFC.clientPublic), format: 'jwk' }), publicKey: createPublicKey({ key: jwk(null, RFC.serverPublic), format: 'jwk' }) })
    const serverShare = diffieHellman({ privateKey: createPrivateKey({ key: jwk(RFC.serverPrivate, RFC.serverPublic), format: 'jwk' }), publicKey: createPublicKey({ key: jwk(null, RFC.clientPublic), format: 'jwk' }) })
    expect(clientShare.toString('hex')).toBe(RFC8448_SIMPLE.inputs.sharedSecret)
    expect(serverShare.toString('hex')).toBe(RFC8448_SIMPLE.inputs.sharedSecret)
    expect(RFC8448_SIMPLE.inputs.clientKeyShare).toBe(RFC.clientPublic)
    expect(RFC8448_SIMPLE.inputs.serverKeyShare).toBe(RFC.serverPublic)
  })
  it('recomputes the printed transcript hashes from the handshake messages', () => {
    const transcripts = rfc8448Transcripts()
    expect(transcripts.filter(item => item.printed).every(item => item.match)).toBe(true)
    const m = Object.fromEntries(Object.entries(RFC8448_SIMPLE.messages).map(([name, value]) => [name, h(value)]))
    expect(hex(transcriptHash(m.clientHello, m.serverHello))).toBe('860c06edc07858ee8e78f0e7428c58edd6b43f2ca3e6e95f02ed063cf0e1cad8')
    expect(m.clientHello).toHaveLength(196)
    expect(m.serverHello).toHaveLength(90)
    expect(m.certificate).toHaveLength(445)
  })
  it('derives every printed secret, key, IV and Finished value', () => {
    const { values } = keySchedule({
      sharedSecret: h(RFC8448_SIMPLE.inputs.sharedSecret),
      helloHash: h(RFC8448_SIMPLE.inputs.helloHash),
      certificateVerifyHash: h(rfc8448Transcripts().find(item => item.id === 'certificateVerifyHash').hex),
      serverFinishedHash: h(RFC8448_SIMPLE.inputs.serverFinishedHash),
      clientFinishedHash: h(RFC8448_SIMPLE.inputs.clientFinishedHash),
    })
    for (const [id, expected] of Object.entries(PRINTED)) expect(hex(values[id]), id).toBe(expected)
    const report = rfc8448KeySchedule()
    expect(report.allMatch).toBe(true)
    expect(report.matched).toBe(report.checked)
    expect(report.checked).toBeGreaterThanOrEqual(27)
    expect(report.steps.every(step => step.title && step.formula)).toBe(true)
  })
  it('protects the RFC records with the derived keys (OpenSSL AES-128-GCM)', () => {
    const m = Object.fromEntries(Object.entries(RFC8448_SIMPLE.messages).map(([name, value]) => [name, h(value)]))
    const serverHs = trafficKeys(h(PRINTED.serverHandshakeTraffic))
    const flight = concatBytes(m.encryptedExtensions, m.certificate, m.certificateVerify, m.serverFinished)
    expect(protectRecord(serverHs.key, recordNonce(serverHs.iv, 0), flight, 0x16)).toBe(RFC.serverHandshakeRecord)
    const clientHs = trafficKeys(h(PRINTED.clientHandshakeTraffic))
    expect(protectRecord(clientHs.key, recordNonce(clientHs.iv, 0), m.clientFinished, 0x16)).toBe(RFC.clientFinishedRecord)
    const clientAp = trafficKeys(h(PRINTED.clientApplicationTraffic))
    expect(protectRecord(clientAp.key, recordNonce(clientAp.iv, 0), h(RFC.applicationPayload), 0x17)).toBe(RFC.clientApplicationRecord)
    // The server already sent one application-data record (NewSessionTicket), so this is sequence 1.
    const serverAp = trafficKeys(h(PRINTED.serverApplicationTraffic))
    expect(protectRecord(serverAp.key, recordNonce(serverAp.iv, 1), h(RFC.applicationPayload), 0x17)).toBe(RFC.serverApplicationRecord)
  })
  it('builds record nonces as IV XOR the padded sequence number', () => {
    expect(hex(recordNonce(h('5d313eb2671276ee13000b30'), 0))).toBe('5d313eb2671276ee13000b30')
    expect(hex(recordNonce(h('5d313eb2671276ee13000b30'), 1))).toBe('5d313eb2671276ee13000b31')
    expect(hex(recordNonce(h('000000000000000000000000'), 0x0102030405060708n))).toBe('000000000102030405060708')
    expect(hex(finishedVerifyData(h(PRINTED.clientHandshakeTraffic), h(RFC8448_SIMPLE.inputs.serverFinishedHash)))).toBe(PRINTED.clientFinishedVerifyData)
  })
})
