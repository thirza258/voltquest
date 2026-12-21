import { constants, createHash, createPublicKey, publicEncrypt, webcrypto } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { bytesToHex, utf8 } from './bytes.js'
import { seeded } from './random.js'
import {
  TOY_SIGNING_KEYS, checkRsaInputs, decrypt, decryptCrt, dictionaryAttack, encrypt, generateRsaPrimes, integerRoot, malleate,
  powerBelow, rsaKey, rsaOaepDecrypt, rsaOaepRun, runToEnd, smallExponentAttack, toyHash, toySign, toyVerify,
} from './rsa.js'

// Expected values were computed independently with plain Python 3 (pow(e, -1, phi), pow(m, e, n),
// hashlib.sha256 and a bisection integer root); none of them come from this module.
const subtle = webcrypto.subtle

/** Independent primality check by trial division (inputs below 2³²). */
const trialPrime = n => {
  if (n < 2n) return false
  for (let d = 2n; d * d <= n; d++) if (n % d === 0n) return false
  return true
}

describe('textbook RSA key generation', () => {
  it('builds the p = 61, q = 53, e = 17 key with the extended-Euclid table and CRT parameters', () => {
    const key = rsaKey({ p: 61n, q: 53n, e: 17n })
    expect(key).toMatchObject({ n: 3233n, phi: 3120n, lambda: 780n, d: 2753n, dLambda: 413n, dP: 53n, dQ: 49n, qInv: 38n, bits: 12 })
    for (const row of key.euclid.rows) expect(row.s * 3120n + row.t * 17n).toBe(row.r)
    expect(key.euclid.rows.map(row => row.r)).toEqual([3120n, 17n, 9n, 8n, 1n, 0n])
    expect((key.e * key.d) % key.phi).toBe(1n)
  })
  it('encrypts and decrypts by square-and-multiply and by the CRT', () => {
    const key = rsaKey({ p: 61n, q: 53n, e: 17n })
    const c = encrypt(65n, key)
    expect(c.value).toBe(2790n)
    expect(c.steps.map(step => step.bit)).toEqual([1, 0, 0, 0, 1])
    expect(decrypt(2790n, key).value).toBe(65n)
    expect(decryptCrt(2790n, key)).toEqual({ m1: 4n, m2: 12n, h: 1n, m: 65n })
  })
  it('matches Python for 64-bit and 256-bit primes', () => {
    const m = 123456789012345678901234567890n
    const small = rsaKey({ p: 2n ** 64n - 59n, q: 2n ** 64n - 83n, e: 65537n })
    expect(small.n).toBe(340282366920938460843936948965011886881n)
    expect(small.d).toBe(196442361873243903843228745541797845217n)
    expect(encrypt(m, small).value).toBe(171832625360274923374745032498120946300n)
    expect(decryptCrt(encrypt(m, small).value, small).m).toBe(m)
    const large = rsaKey({ p: 2n ** 255n - 19n, q: 2n ** 256n - 189n, e: 65537n })
    expect(large.d).toBe(5433336329148656389070097134479009741880113484951901724607204248323277066542349560699029702329417056655383941813941031179966686555303060346651338388986017n)
    expect(encrypt(m, large).value).toBe(4172768532116918123998695308914260127180894500198522811737424019195098954176221577863703619253431250540785929945538102705839427613105104643919075089869762n)
    expect(decrypt(encrypt(m, large).value, large).value).toBe(m)
  })
  it('rejects invalid inputs with the reason', () => {
    expect(checkRsaInputs({ p: '61', q: '53', e: '17', m: '65' })).toBeNull()
    expect(checkRsaInputs({ p: '61', q: '53', e: '3', m: '65' })).toMatch(/gcd\(3, 3120\) = 3.*Try e = 17/)
    expect(checkRsaInputs({ p: '62', q: '53', e: '17' })).toMatch(/p = 62 is not prime/)
    expect(checkRsaInputs({ p: '561', q: '53', e: '17' })).toMatch(/561 is not prime/)
    expect(checkRsaInputs({ p: '61', q: '61', e: '17' })).toMatch(/different/)
    expect(checkRsaInputs({ p: '61', q: '53', e: '17', m: '3233' })).toMatch(/0 ≤ m < n = 3233/)
    expect(checkRsaInputs({ p: (2n ** 256n + 297n).toString(), q: '53', e: '17' })).toMatch(/2²⁵⁶/)
    expect(checkRsaInputs({ p: '61', q: '53', e: '1' })).toMatch(/3 ≤ e/)
    expect(checkRsaInputs({ p: 'abc', q: '53', e: '17' })).toMatch(/whole number/)
  })
  it('generates teaching primes with gcd(e, φ(n)) = 1', () => {
    const random = seeded(11)
    for (const bits of [8, 16, 32]) {
      const { p, q } = generateRsaPrimes({ bits, e: 17n, m: 65n, randomBytes: random.bytes })
      expect(p.toString(2)).toHaveLength(bits)
      expect(q.toString(2)).toHaveLength(bits)
      expect(p).not.toBe(q)
      expect(trialPrime(p) && trialPrime(q)).toBe(true)
      expect(((p - 1n) * (q - 1n)) % 17n).not.toBe(0n)
    }
    expect(() => generateRsaPrimes({ bits: 8, e: 65537n, randomBytes: random.bytes })).toThrow(/too large/)
    expect(() => generateRsaPrimes({ bits: 4, e: 3n, randomBytes: random.bytes })).toThrow(/8-64/)
  })
})

describe('textbook RSA weaknesses', () => {
  const key = rsaKey({ p: 61n, q: 53n, e: 17n })
  it('is deterministic: a dictionary of guesses finds the message', () => {
    expect(encrypt(65n, key).value).toBe(encrypt(65n, key).value)
    expect(runToEnd(dictionaryAttack(2790n, key))).toMatchObject({ found: true, m: 65n, tries: 66 })
    const big = rsaKey({ p: 2n ** 64n - 59n, q: 2n ** 64n - 83n, e: 65537n })
    const result = runToEnd(dictionaryAttack(encrypt(123456n, big).value, big, { limit: 1000 }))
    expect(result).toMatchObject({ found: false, tries: 1000 })
  })
  it('is malleable: c·2ᵉ decrypts to 2m', () => {
    const { cPrime } = malleate(2790n, key)
    expect(cPrime).toBe(3017n)
    expect(decrypt(cPrime, key).value).toBe(130n)
  })
  it('falls to an integer e-th root when mᵉ < n', () => {
    expect(integerRoot(274625n, 3)).toBe(65n)
    expect(integerRoot(274624n, 3)).toBe(64n)
    expect(integerRoot(2790n, 17)).toBe(1n)
    expect(integerRoot(10n ** 60n, 2)).toBe(10n ** 30n)
    const smallE = rsaKey({ p: 1019n, q: 1031n, e: 3n })
    expect(smallE).toMatchObject({ n: 1050589n, phi: 1048540n, d: 699027n })
    const c = encrypt(65n, smallE).value
    expect(c).toBe(274625n)
    expect(smallExponentAttack(c, smallE, 65n)).toMatchObject({ root: 65n, exact: true, applies: true })
    expect(smallExponentAttack(2790n, key, 65n)).toMatchObject({ root: 1n, exact: false, applies: false })
    expect(powerBelow(65n, 3n, 1050589n)).toBe(true)
    expect(powerBelow(65n, 17n, 3233n)).toBe(false)
    expect(powerBelow(2n, 65537n, 2n ** 512n)).toBe(false)
  })
})

describe('toy hash-then-sign', () => {
  const alice = rsaKey(TOY_SIGNING_KEYS.alice)
  it('signs SHA-256 mod n with the teaching key (values from Python hashlib)', () => {
    const message = utf8('I owe Bob 10 coins')
    const hashed = toyHash(message, alice.n)
    expect(hashed.digestHex).toBe(createHash('sha256').update('I owe Bob 10 coins').digest('hex'))
    expect(hashed.digestHex).toBe('bda116d322afa1b66b845f99f12c2d6cc8e86fbf7208d91a85f81d2df04ff48e')
    expect(hashed.h).toBe(1421n)
    const { s } = toySign(message, alice)
    expect(s).toBe(91n)
    expect(toyVerify(message, s, alice).valid).toBe(true)
  })
  it('fails for a changed message, signature or public key', () => {
    expect(toyVerify(utf8('I owe Bob 100 coins'), 91n, alice)).toMatchObject({ h: 2835n, valid: false })
    expect(toyVerify(utf8('I owe Bob 10 coins'), 90n, alice)).toMatchObject({ recovered: 1668n, valid: false })
    expect(toyVerify(utf8('I owe Bob 10 coins'), 91n, { n: 3235n, e: 17n })).toMatchObject({ recovered: 751n, h: 1689n, valid: false })
    expect(rsaKey(TOY_SIGNING_KEYS.bob)).toMatchObject({ n: 5609n, phi: 5460n, d: 3533n })
  })
})

describe('RSA-OAEP by Web Crypto', () => {
  it('encrypts twice to different 256-byte ciphertexts that both decrypt, and interoperates with OpenSSL', async () => {
    const run = await rsaOaepRun(subtle, utf8('65'))
    expect(run.modulusBits).toBe(2048)
    expect(run.publicExponent).toBe(65537n)
    expect(run.maxMessageBytes).toBe(190)
    expect(run.ciphertexts.map(c => c.length)).toEqual([256, 256])
    expect(bytesToHex(run.ciphertexts[0])).not.toBe(bytesToHex(run.ciphertexts[1]))
    expect(run.decrypted.map(bytes => new TextDecoder().decode(bytes))).toEqual(['65', '65'])
    expect(run.keys.privateKey.extractable).toBe(false)
    // OpenSSL (node:crypto) encrypts with the exported public key; the Web Crypto private key decrypts.
    const spki = Buffer.from(await subtle.exportKey('spki', run.keys.publicKey))
    const nodeKey = createPublicKey({ key: spki, format: 'der', type: 'spki' })
    expect(nodeKey.asymmetricKeyDetails).toMatchObject({ modulusLength: 2048, publicExponent: 65537n })
    expect(Buffer.from(nodeKey.export({ format: 'jwk' }).n, 'base64url').toString('hex')).toBe(run.modulusHex)
    const fromOpenSsl = publicEncrypt({ key: nodeKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from('interop'))
    expect(new TextDecoder().decode(await rsaOaepDecrypt(subtle, run.keys.privateKey, fromOpenSsl))).toBe('interop')
    await expect(rsaOaepRun(null, utf8('65'))).rejects.toThrow(/Web Crypto/)
  })
})
