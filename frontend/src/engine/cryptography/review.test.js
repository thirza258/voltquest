import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { MAX_SOURCE, RFC4231_CASE_2, RFC4231_SHA256, RULES, RULE_IDS, SAMPLES, detectLanguage, hmacKnownAnswer, reviewSource, stripComments } from './review.js'

const rulesOf = source => reviewSource(source).findings.map(finding => finding.rule)
const hits = source => reviewSource(source).findings.map(finding => `${finding.rule}@${finding.line}`)

/** One flawed and one repaired fixture per rule (JavaScript and Python where both matter). */
const FIXTURES = {
  'hardcoded-secret': [
    ["const API_SECRET = 'kestrel-api-secret-0042'\nfetch(url, { headers: { authorization: API_SECRET } })", "const API_SECRET = process.env.API_SECRET\nfetch(url, { headers: { authorization: API_SECRET } })"],
    ["import hmac\nHMAC_KEY = b'0123456789abcdef'\n\ndef tag(message):\n    return hmac.new(HMAC_KEY, message, 'sha256').digest()", "import hmac\nimport os\nHMAC_KEY = os.environ['HMAC_KEY'].encode()\n\ndef tag(message):\n    return hmac.new(HMAC_KEY, message, 'sha256').digest()"],
    ["const tag = crypto.createHmac('sha256', 'literal-key-1').update(body).digest('hex')", "const tag = crypto.createHmac('sha256', loadKey()).update(body).digest('hex')"],
  ],
  'insecure-random': [
    ['function resetCode() {\n  return Math.floor(Math.random() * 1e6)\n}', 'function resetCode() {\n  return crypto.randomInt(1e6)\n}'],
    ['import random\n\ndef new_token():\n    return random.getrandbits(128)', 'import secrets\n\ndef new_token():\n    return secrets.token_bytes(16)'],
  ],
  'ecb-mode': [
    ["const cipher = crypto.createCipheriv('aes-256-ecb', key, null)", "const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce)"],
    ['def enc(key):\n    return Cipher(algorithms.AES(key), modes.ECB()).encryptor()', 'def enc(key, nonce):\n    return Cipher(algorithms.AES(key), modes.GCM(nonce)).encryptor()'],
  ],
  'static-iv': [
    ["const iv = Buffer.alloc(16)\nconst cipher = crypto.createCipheriv('aes-256-gcm', key, iv)", "const iv = crypto.randomBytes(12)\nconst cipher = crypto.createCipheriv('aes-256-gcm', key, iv)"],
    ["def enc(key, data):\n    nonce = b'\\x00' * 12\n    return AESGCM(key).encrypt(nonce, data, None)", 'def enc(key, data):\n    nonce = os.urandom(12)\n    return AESGCM(key).encrypt(nonce, data, None)'],
    ["const cipher = crypto.createCipheriv('aes-128-gcm', key, Buffer.from('000102030405060708090a0b', 'hex'))", "const cipher = crypto.createCipheriv('aes-128-gcm', key, crypto.randomBytes(12))"],
  ],
  'weak-hash': [
    ["function storePassword(password) {\n  return crypto.createHash('sha1').update(password).digest('hex')\n}", "async function storePassword(password) {\n  return argon2id(password)\n}"],
    ["const signer = crypto.createSign('RSA-SHA1')", "const signer = crypto.createSign('sha256')"],
  ],
  'fast-password-hash': [
    ['def store(password):\n    return hashlib.sha256(password.encode()).hexdigest()', 'def store(password):\n    salt = os.urandom(16)\n    return salt + hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 600_000)'],
    ["function store(password) {\n  return crypto.createHash('sha512').update(password).digest('hex')\n}", "function store(password, salt) {\n  return crypto.scryptSync(password, salt, 32)\n}"],
  ],
  'non-constant-time-compare': [
    ['function check(mac, expectedMac) {\n  return mac === expectedMac\n}', 'function check(mac, expectedMac) {\n  return mac.length === expectedMac.length && crypto.timingSafeEqual(mac, expectedMac)\n}'],
    ['def check(tag, expected):\n    return tag == expected', 'def check(tag, expected):\n    return hmac.compare_digest(tag, expected)'],
    ['if (receivedSignature.equals(computed)) accept()', 'if (crypto.timingSafeEqual(receivedSignature, computed)) accept()'],
  ],
  'unauthenticated-encryption': [
    ["function seal(key, iv, data) {\n  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv)\n  return Buffer.concat([cipher.update(data), cipher.final()])\n}", "function seal(key, nonce, data) {\n  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce)\n  return Buffer.concat([cipher.update(data), cipher.final(), cipher.getAuthTag()])\n}"],
    ['def seal(key, nonce, data):\n    return Cipher(algorithms.AES(key), modes.CTR(nonce)).encryptor().update(data)', 'def seal(key, nonce, data):\n    return AESGCM(key).encrypt(nonce, data, None)'],
  ],
  'tls-verification-disabled': [
    ["const agent = new https.Agent({ rejectUnauthorized: false })", "const agent = new https.Agent({ ca: partnerCa })"],
    ["response = requests.get(url, verify=False)", "response = requests.get(url, verify='partner-ca.pem')"],
  ],
  'rsa-key-too-small': [
    ["const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 })", "const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 3072 })"],
    ['KEY_BITS = 1536\nkey = rsa.generate_private_key(public_exponent=65537, key_size=KEY_BITS)', 'KEY_BITS = 3072\nkey = rsa.generate_private_key(public_exponent=65537, key_size=KEY_BITS)'],
  ],
  'pbkdf2-low-iterations': [
    ["const ROUNDS = 100000\nconst key = crypto.pbkdf2Sync(password, salt, ROUNDS, 32, 'sha256')", "const ROUNDS = 600000\nconst key = crypto.pbkdf2Sync(password, salt, ROUNDS, 32, 'sha256')"],
    ['kdf = PBKDF2HMAC(\n    algorithm=hashes.SHA256(),\n    length=32,\n    salt=salt,\n    iterations=1_000,\n)', 'kdf = PBKDF2HMAC(\n    algorithm=hashes.SHA256(),\n    length=32,\n    salt=salt,\n    iterations=600_000,\n)'],
    ["const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 1000 }, base, 256)", "const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, base, 256)"],
  ],
}

describe('review rules', () => {
  it('has a fixture pair for every rule, each with a title, severity, explanation and fix', () => {
    expect(Object.keys(FIXTURES).sort()).toEqual([...RULE_IDS].sort())
    for (const id of RULE_IDS) {
      expect(RULES[id].title && RULES[id].explanation && RULES[id].fix && RULES[id].reference, id).toBeTruthy()
      expect(['high', 'medium', 'low']).toContain(RULES[id].severity)
    }
  })
  it.each(Object.entries(FIXTURES))('%s fires on its fixtures and not on the repaired ones', (id, pairs) => {
    for (const [flawed, repaired] of pairs) {
      expect(rulesOf(flawed), `${id} on:\n${flawed}`).toContain(id)
      expect(rulesOf(repaired), `${id} on repaired:\n${repaired}`).not.toContain(id)
      expect(rulesOf(repaired), `repaired fixture is clean:\n${repaired}`).toEqual([])
    }
  })
  it('ignores comments and ordinary comparisons', () => {
    expect(rulesOf("// Never use Math.random() or 'aes-128-ecb' here.\nconst x = 1")).toEqual([])
    expect(rulesOf('# random.random() is not for keys\nx = 1')).toEqual([])
    expect(rulesOf("if (token === null) return\nif (typeof sig === 'string') ok()\nif (sig.length !== 64) fail()")).toEqual([])
    expect(stripComments("const a = '// kept' // dropped", 'javascript')).toBe("const a = '// kept'           ")
    expect(stripComments("a = '# kept'  # dropped", 'python')).toBe("a = '# kept'           ")
  })
  it('detects the language and bounds the input', () => {
    expect(detectLanguage(SAMPLES['file-vault'].source)).toBe('python')
    expect(detectLanguage(SAMPLES['token-service'].source)).toBe('javascript')
    expect(() => reviewSource('x'.repeat(MAX_SOURCE + 1))).toThrow()
  })
  it('only reads the text: code with side effects is reported, not run', () => {
    const findings = reviewSource("process.exit(1)\nthrow new Error('boom')\nconst iv = Buffer.alloc(16)\ncrypto.createCipheriv('aes-256-cbc', key, iv)").findings
    expect(findings.map(f => f.rule)).toEqual(['static-iv', 'unauthenticated-encryption'])
  })
})

describe('samples', () => {
  it('report their seeded flaws with line numbers', () => {
    expect(hits(SAMPLES['token-service'].source)).toEqual(['hardcoded-secret@4', 'insecure-random@8', 'non-constant-time-compare@21'])
    expect(hits(SAMPLES['file-vault'].source)).toEqual(['static-iv@6', 'rsa-key-too-small@10', 'ecb-mode@16', 'unauthenticated-encryption@23'])
    expect(hits(SAMPLES['password-store'].source)).toEqual(['weak-hash@10', 'fast-password-hash@10', 'fast-password-hash@14', 'pbkdf2-low-iterations@19'])
    expect(hits(SAMPLES['webhook-verifier'].source)).toEqual(['hardcoded-secret@5', 'non-constant-time-compare@13', 'tls-verification-disabled@17'])
    const covered = new Set(Object.values(SAMPLES).flatMap(sample => rulesOf(sample.source)))
    expect([...covered].sort()).toEqual([...RULE_IDS].sort())
    for (const sample of Object.values(SAMPLES)) {
      const { findings, lines } = reviewSource(sample.source)
      for (const finding of findings) expect(finding.code).toBe(lines[finding.line - 1].trim())
    }
  })
  it('are clean once repaired', () => {
    const tokenService = SAMPLES['token-service'].source
      .replace("'tickets-signing-secret-2019'", 'process.env.TOKEN_SIGNING_SECRET')
      .replace("for (let i = 0; i < 32; i++) id += Math.floor(Math.random() * 16).toString(16)", "id = crypto.randomBytes(16).toString('hex')")
      .replace('if (sig !== expected) return null', 'const a = Buffer.from(sig), b = Buffer.from(expected)\n  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null')
    expect(hits(tokenService)).toEqual([])
    const fileVault = SAMPLES['file-vault'].source
      .replace('IV = b"vault-static-iv!"', 'from cryptography.hazmat.primitives.ciphers.aead import AESGCM')
      .replace('key_size=1024', 'key_size=3072')
      .replace('encryptor = Cipher(algorithms.AES(name_key), modes.ECB()).encryptor()\n    return encryptor.update(data) + encryptor.finalize()', 'nonce = os.urandom(12)\n    return nonce + AESGCM(name_key).encrypt(nonce, data, None)')
      .replace('encryptor = Cipher(algorithms.AES(file_key), modes.CBC(IV)).encryptor()\n    return encryptor.update(padded) + encryptor.finalize()', 'nonce = os.urandom(12)\n    return nonce + AESGCM(file_key).encrypt(nonce, padded, None)')
    expect(hits(fileVault)).toEqual([])
    const passwordStore = SAMPLES['password-store'].source
      .replace('PBKDF2_ITERATIONS = 10_000', 'PBKDF2_ITERATIONS = 600_000')
      .replace('return hashlib.md5(password.encode()).hexdigest()', 'return hash_password_v3(password)')
      .replace('return hashlib.sha256(password.encode()).hexdigest()', 'return hash_password_v3(password)')
    expect(hits(passwordStore)).toEqual([])
    const webhook = SAMPLES['webhook-verifier'].source
      .replace("'partner-webhook-secret-7d1f'", 'process.env.WEBHOOK_SECRET')
      .replace('return expected == signatureHeader', "const a = Buffer.from(expected, 'hex'), b = Buffer.from(signatureHeader, 'hex')\n  return a.length === b.length && crypto.timingSafeEqual(a, b)")
      .replace('new https.Agent({ rejectUnauthorized: false })', 'new https.Agent({ ca: partnerCa })')
    expect(hits(webhook)).toEqual([])
  })
})

describe('webhook HMAC known-answer test', () => {
  it('runs mac.js HMAC-SHA-256 on RFC 4231 test case 2, whose tag Node/OpenSSL confirms', () => {
    expect(createHmac('sha256', RFC4231_CASE_2.keyText).update(RFC4231_CASE_2.dataText).digest('hex')).toBe(RFC4231_CASE_2.hmacSha256)
    const result = hmacKnownAnswer(SAMPLES['webhook-verifier'].source)
    expect(result).toMatchObject({ found: true, applicable: true, algorithm: 'sha256', line: 8, pass: true, computed: RFC4231_CASE_2.hmacSha256 })
    expect(result.cases.map(item => item.case)).toEqual([2, 1, 3, 4, 6, 7])
    for (const item of RFC4231_SHA256) {
      expect(createHmac('sha256', Buffer.from(item.keyHex, 'hex')).update(Buffer.from(item.dataHex, 'hex')).digest('hex'), `case ${item.case}`).toBe(item.tag)
    }
    expect(result.cases.every(item => item.pass && item.computed === item.expected)).toBe(true)
  })
  it('reports other hashes as not covered and sources without an HMAC as not found', () => {
    expect(hmacKnownAnswer(SAMPLES['webhook-verifier'].source.replace("createHmac('sha256'", "createHmac('sha1'"))).toMatchObject({ found: true, applicable: false, algorithm: 'sha1', pass: false })
    expect(hmacKnownAnswer('def tag(k, m):\n    return hmac.new(k, m, hashlib.sha256).digest()')).toMatchObject({ applicable: true, pass: true })
    expect(hmacKnownAnswer('const x = 1')).toMatchObject({ found: false, pass: false })
  })
})
