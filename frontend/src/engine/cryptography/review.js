/**
 * Rule-based cryptographic code review (tool `code-review`, course 23). The reviewer reads JavaScript
 * or Python source as text: comments are blanked out, then each rule matches patterns line by line
 * with a little context (the enclosing function, numeric constants defined in the file). The code is
 * never executed. Like any linter it has false positives and misses; a human review still decides.
 *
 * The webhook sample's HMAC (HMAC-SHA-256) is checked against the RFC 4231 test cases (case 2 first)
 * with the verified teaching HMAC in mac.js, instead of running the sample.
 */

import { bytesToHex, hexToBytes, utf8 } from './bytes.js'
import { hmacSha256 } from './mac.js'

export const MAX_SOURCE = 20_000
export const PBKDF2_MIN_ITERATIONS = 600_000
export const RSA_MIN_BITS = 2048

export const SEVERITY_ORDER = Object.freeze({ high: 0, medium: 1, low: 2 })

/** Rule catalogue: id → title, default severity, explanation, fix and the standards it rests on. */
export const RULES = Object.freeze({
  'hardcoded-secret': {
    title: 'Hard-coded secret', severity: 'high',
    explanation: 'A key or secret written into the source is readable by everyone with access to the repository, its history, build artefacts and logs, and it cannot be rotated without a new release.',
    fix: 'Load it at run time from a secret manager or the environment, rotate the exposed value, and keep secrets out of version control.',
    reference: 'SP 800-57 Part 1 Rev. 5 (key management)',
  },
  'insecure-random': {
    title: 'Non-cryptographic randomness for secrets', severity: 'high',
    explanation: "Math.random() and Python's random module are fast generators whose internal state can be reconstructed from a few outputs, so tokens, keys, nonces or salts made with them are predictable.",
    fix: 'Use crypto.randomBytes, crypto.getRandomValues or crypto.randomUUID in JavaScript, and secrets.token_bytes, secrets.token_urlsafe or os.urandom in Python.',
    reference: 'SP 800-90A Rev. 1 (random bit generators)',
  },
  'ecb-mode': {
    title: 'ECB mode', severity: 'high',
    explanation: 'ECB encrypts equal 16-byte blocks to equal ciphertext blocks, so repeated values and patterns stay visible (equal names give equal ciphertexts), and it offers no integrity at all.',
    fix: 'Use an AEAD mode such as AES-GCM with a unique nonce per message; if deterministic encryption is really required, use AES-SIV or AES-GCM-SIV.',
    reference: 'SP 800-38A (ECB), SP 800-38D (GCM)',
  },
  'static-iv': {
    title: 'Static or reused IV/nonce', severity: 'high',
    explanation: 'The IV or nonce is a constant, so every message under the key reuses it. With CBC equal plaintext prefixes give equal ciphertext; with CTR or GCM a reused nonce reveals the XOR of the plaintexts and lets an attacker forge GCM tags.',
    fix: 'Generate a fresh random IV (16 bytes for CBC) or a unique 96-bit nonce for GCM for every encryption, and store it next to the ciphertext.',
    reference: 'SP 800-38A Appendix C, SP 800-38D §8',
  },
  'weak-hash': {
    title: 'MD5/SHA-1 for passwords or signatures', severity: 'high',
    explanation: 'MD5 and SHA-1 have practical collision attacks (SHA-1 chosen-prefix collisions since 2020), so they must not back signatures; for passwords they are also fast general-purpose hashes.',
    fix: 'For signatures use SHA-256 or stronger (FIPS 180-4, FIPS 186-5). For passwords use Argon2id (m = 19 MiB, t = 2, p = 1) or PBKDF2-HMAC-SHA-256 with 600,000 iterations and a per-user salt.',
    reference: 'SP 800-131A, SP 800-63B-4, OWASP Password Storage Cheat Sheet',
  },
  'fast-password-hash': {
    title: 'Fast unsalted password hash', severity: 'high',
    explanation: 'A general-purpose hash runs billions of times per second on a GPU, and without a salt equal passwords give equal hashes, so one precomputed table cracks every account at once.',
    fix: 'Use Argon2id (m = 19 MiB, t = 2, p = 1) or PBKDF2-HMAC-SHA-256 with at least 600,000 iterations and a random 16-byte salt per password.',
    reference: 'SP 800-63B-4, OWASP Password Storage Cheat Sheet',
  },
  'non-constant-time-compare': {
    title: 'Non-constant-time tag comparison', severity: 'high',
    explanation: '== / === (and Buffer.equals) stop at the first differing character, so the response time tells an attacker how much of a forged MAC or signature is right, and the tag can be guessed byte by byte (see the side-channel lab).',
    fix: 'Compare with crypto.timingSafeEqual on two equal-length Buffers in Node.js, or hmac.compare_digest in Python.',
    reference: 'RFC 2104 / FIPS 198-1 (HMAC); course 22',
  },
  'unauthenticated-encryption': {
    title: 'Encryption without authentication', severity: 'high',
    explanation: 'CBC and CTR give confidentiality only: an attacker can flip ciphertext bits to change the plaintext (CTR, CBC) or use padding errors as an oracle (CBC), and this code cannot notice.',
    fix: 'Use AES-GCM or ChaCha20-Poly1305 (AEAD), or encrypt-then-MAC with HMAC-SHA-256 over the IV and ciphertext, verified before decrypting.',
    reference: 'SP 800-38D (GCM), RFC 2104 (HMAC)',
  },
  'tls-verification-disabled': {
    title: 'Certificate verification disabled', severity: 'high',
    explanation: 'With certificate verification off, anyone on the network path can present their own certificate and read or change the traffic: TLS then only encrypts to whoever answered.',
    fix: 'Remove the option. For a private certificate authority, pass its certificate (ca in Node.js, cafile or verify="ca.pem" in Python) instead of disabling verification.',
    reference: 'RFC 9846 (TLS 1.3), RFC 5280 (certificate path validation)',
  },
  'rsa-key-too-small': {
    title: 'RSA key below 2048 bits', severity: 'high',
    explanation: 'RSA-1024 gives about 80-bit security and is disallowed for new signatures and key transport; 2048 bits (112-bit security) is the minimum and 3072 bits gives 128-bit security.',
    fix: 'Use at least 2048 bits (3072 for long-lived keys) or X25519/Ed25519, and plan the move to post-quantum algorithms (NIST IR 8547).',
    reference: 'SP 800-57 Part 1 Rev. 5, SP 800-131A, NIST IR 8547',
  },
  'pbkdf2-low-iterations': {
    title: 'PBKDF2 below 600,000 iterations', severity: 'medium',
    explanation: 'The iteration count is what makes each password guess expensive; fewer iterations make an offline guessing attack proportionally cheaper.',
    fix: 'Use at least 600,000 iterations for PBKDF2-HMAC-SHA-256 (OWASP), store the count with each hash so it can be raised later, or switch to Argon2id.',
    reference: 'SP 800-132, RFC 8018, OWASP Password Storage Cheat Sheet',
  },
})

// ---------------------------------------------------------------------------------------------
// Samples (fictional teaching code with seeded flaws).

const TOKEN_SERVICE = `// token-service.js: session tokens for a fictional ticket-booking app (teaching sample).
const crypto = require('crypto')

const SIGNING_SECRET = 'tickets-signing-secret-2019'

function newSessionId() {
  let id = ''
  for (let i = 0; i < 32; i++) id += Math.floor(Math.random() * 16).toString(16)
  return id
}

function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = crypto.createHmac('sha256', SIGNING_SECRET).update(body).digest('base64url')
  return \`\${body}.\${sig}\`
}

function verifyToken(token) {
  const [body, sig] = token.split('.')
  const expected = crypto.createHmac('sha256', SIGNING_SECRET).update(body).digest('base64url')
  if (sig !== expected) return null
  return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
}

module.exports = { newSessionId, signToken, verifyToken }
`

const FILE_VAULT = `# file_vault.py: encrypts uploaded documents for a fictional records office (teaching sample).
from cryptography.hazmat.primitives import hashes, padding as sym_padding
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

IV = b"vault-static-iv!"


def new_master_key():
    return rsa.generate_private_key(public_exponent=65537, key_size=1024)


def encrypt_name(name_key: bytes, file_name: str) -> bytes:
    padder = sym_padding.PKCS7(128).padder()
    data = padder.update(file_name.encode()) + padder.finalize()
    encryptor = Cipher(algorithms.AES(name_key), modes.ECB()).encryptor()
    return encryptor.update(data) + encryptor.finalize()


def encrypt_file(file_key: bytes, data: bytes) -> bytes:
    padder = sym_padding.PKCS7(128).padder()
    padded = padder.update(data) + padder.finalize()
    encryptor = Cipher(algorithms.AES(file_key), modes.CBC(IV)).encryptor()
    return encryptor.update(padded) + encryptor.finalize()


def wrap_file_key(master_key, file_key: bytes) -> bytes:
    oaep = padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()), algorithm=hashes.SHA256(), label=None)
    return master_key.public_key().encrypt(file_key, oaep)
`

const PASSWORD_STORE = `# password_store.py: account passwords for a fictional bike-sharing club (teaching sample).
import hashlib
import os

PBKDF2_ITERATIONS = 10_000


def hash_password_v1(password: str) -> str:
    # accounts created before 2019
    return hashlib.md5(password.encode()).hexdigest()


def hash_password_v2(password: str) -> str:
    return hashlib.sha256(password.encode()).hexdigest()


def hash_password_v3(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, PBKDF2_ITERATIONS)
    return salt.hex() + ":" + digest.hex()
`

const WEBHOOK_VERIFIER = `// webhook-verifier.js: checks signed webhooks from a fictional payments partner (teaching sample).
const crypto = require('crypto')
const https = require('https')

const WEBHOOK_SECRET = 'partner-webhook-secret-7d1f'

function computeSignature(secret, rawBody) {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex')
}

function verifyWebhook(rawBody, signatureHeader) {
  const expected = computeSignature(WEBHOOK_SECRET, rawBody)
  return expected == signatureHeader
}

function fetchEvent(eventId) {
  const agent = new https.Agent({ rejectUnauthorized: false })
  return new Promise((resolve, reject) => {
    https.get(\`https://partner.example/events/\${eventId}\`, { agent }, res => resolve(res.statusCode)).on('error', reject)
  })
}

module.exports = { computeSignature, verifyWebhook, fetchEvent }
`

export const SAMPLES = Object.freeze({
  'token-service': { title: 'Token service', file: 'token-service.js', language: 'javascript', source: TOKEN_SERVICE },
  'file-vault': { title: 'File vault', file: 'file_vault.py', language: 'python', source: FILE_VAULT },
  'password-store': { title: 'Password store', file: 'password_store.py', language: 'python', source: PASSWORD_STORE },
  'webhook-verifier': { title: 'Webhook verifier', file: 'webhook-verifier.js', language: 'javascript', source: WEBHOOK_VERIFIER },
})

// ---------------------------------------------------------------------------------------------
// Lexing helpers.

/** 'python' or 'javascript', from a few unambiguous patterns. */
export function detectLanguage(source) {
  const text = String(source)
  const python = /^\s*def\s+\w+\s*\(.*\)\s*(?:->\s*[^:]+)?:\s*$/m.test(text) || /^\s*(?:from\s+[\w.]+\s+import\s+\w|import\s+[\w.]+(?:\s+as\s+\w+)?\s*$)/m.test(text)
  const javascript = /\b(?:const|let|var|function)\b|=>|require\(|;\s*$/m.test(text)
  return python && !javascript ? 'python' : python && /^\s*def\s/m.test(text) && !/\bfunction\b|=>/.test(text) ? 'python' : 'javascript'
}

/**
 * Replaces comments with spaces (line structure and string literals kept), so a rule never fires on
 * a comment such as "never use Math.random()".
 */
export function stripComments(source, language) {
  const text = String(source)
  let out = ''
  let i = 0
  while (i < text.length) {
    const ch = text[i], next = text[i + 1]
    if (language === 'python') {
      if (ch === '#') {
        while (i < text.length && text[i] !== '\n') { out += ' '; i++ }
        continue
      }
      if ((ch === '"' || ch === "'") && text.slice(i, i + 3) === ch.repeat(3)) {
        const end = text.indexOf(ch.repeat(3), i + 3)
        const stop = end === -1 ? text.length : end + 3
        out += text.slice(i, stop); i = stop
        continue
      }
    } else {
      if (ch === '/' && next === '/') {
        while (i < text.length && text[i] !== '\n') { out += ' '; i++ }
        continue
      }
      if (ch === '/' && next === '*') {
        const end = text.indexOf('*/', i + 2)
        const stop = end === -1 ? text.length : end + 2
        out += text.slice(i, stop).replace(/[^\n]/g, ' '); i = stop
        continue
      }
    }
    if (ch === '"' || ch === "'" || (ch === '`' && language !== 'python')) {
      let j = i + 1
      while (j < text.length && text[j] !== ch && !(text[j] === '\n' && ch !== '`')) j += text[j] === '\\' ? 2 : 1
      out += text.slice(i, Math.min(j + 1, text.length)); i = j + 1
      continue
    }
    out += ch; i++
  }
  return out
}

const FUNCTION_HEADER = {
  python: /^\s*(?:async\s+)?def\s+\w+/,
  javascript: /^\s*(?:export\s+)?(?:async\s+)?function\b|^\s*(?:const|let|var)\s+\w+\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>|^\s*(?:async\s+)?\w+\s*\([^)]*\)\s*\{\s*$/,
}

/** Lines of the function enclosing line `index` (from its header), or a small window at top level. */
function enclosingBlock(code, index, language) {
  for (let start = index; start >= 0; start--) {
    if (FUNCTION_HEADER[language].test(code[start])) {
      let end = index
      while (end + 1 < code.length && !FUNCTION_HEADER[language].test(code[end + 1]) && end - index < 40) end++
      return code.slice(start, end + 1).join('\n')
    }
  }
  return code.slice(Math.max(0, index - 3), index + 4).join('\n')
}

/** Numeric constants defined in the file (NAME = 10_000), for rules that read iterations or sizes. */
function numericConstants(code) {
  const constants = new Map()
  for (const line of code) {
    const match = /^\s*(?:(?:export\s+)?(?:const|let|var)\s+)?([A-Za-z_$][\w$]*)\s*(?::\s*int\s*)?=\s*(\d[\d_]*)\s*;?\s*$/.exec(line)
    if (match) constants.set(match[1], Number(match[2].replace(/_/g, '')))
  }
  return constants
}

function numberValue(token, constants) {
  const clean = String(token ?? '').trim()
  if (/^\d[\d_]*$/.test(clean)) return Number(clean.replace(/_/g, ''))
  if (/^\d+(?:\.\d+)?e\d+$/i.test(clean)) return Number(clean)
  return constants.has(clean) ? constants.get(clean) : null
}

/** Arguments of the call whose "(" is at `open` in `text` (top-level commas only). */
function callArguments(text, open) {
  const args = []
  let depth = 0, current = '', quote = null
  for (let i = open + 1; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      current += ch
      if (ch === '\\') { current += text[i + 1] ?? ''; i++ } else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; current += ch; continue }
    if (ch === '(' || ch === '[' || ch === '{') depth++
    if (ch === ')' || ch === ']' || ch === '}') {
      if (depth === 0) { args.push(current.trim()); return args.filter((arg, k) => arg || k < args.length - 1) }
      depth--
    }
    if (ch === ',' && depth === 0) { args.push(current.trim()); current = ''; continue }
    current += ch
  }
  return null
}

/** Words of an identifier chain (camelCase, snake_case, kebab strings): "signatureHeader" → signature, header. */
const words = text => String(text).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)

const SECRET_NAME = /secret|password|passwd|passphrase|apikey|privatekey|signingkey|hmackey|enckey|encryptionkey|masterkey|authtoken|accesstoken|credential/
const NOT_SECRET_SUFFIX = /(?:header|name|id|len|length|size|bits|alg|algorithm|field|path|env|url|type|prefix|format|version|file|dir|label|count)$/i
const isSecretName = name => (SECRET_NAME.test(name.toLowerCase().replace(/[-_$]/g, '')) || /^key$/i.test(name) || /(?:_key|_KEY|Key)$/.test(name)) && !NOT_SECRET_SUFFIX.test(name)
const isIvName = name => /^(?:iv|nonce)$/i.test(name) || /(?:^|_)(?:iv|nonce)(?:$|_)/i.test(name) || /(?:Iv|IV|Nonce|NONCE)$/.test(name) || /^(?:iv|nonce)[A-Z0-9]/.test(name)
const MAC_WORDS = new Set(['mac', 'tag', 'hmac', 'sig', 'signature', 'signatures', 'digest', 'hash', 'hashed', 'token', 'checksum', 'authtag', 'mic'])
const NON_SECRET_OPERANDS = /^(?:null|undefined|None|True|False|true|false|NaN|this)$/
const STRING_LITERAL = String.raw`[rbuRBUfF]{0,2}(?:'[^'\n]*'|"[^"\n]*"|\`[^\`]*\`)`
const STATIC_VALUE = new RegExp(String.raw`^(?:${STRING_LITERAL}|Buffer\.(?:alloc|allocUnsafe)\s*\(\s*\d+|Buffer\.from\s*\(\s*(?:${STRING_LITERAL}|\[[\d\s,x]*\])|new\s+Uint8Array\s*\(\s*(?:\d+|\[[\d\s,x]*\])|Uint8Array\.(?:of|from)\s*\(\s*[\d\[]|bytes\s*\(\s*(?:\d+|\[)|bytearray\s*\(\s*\d+|bytes\.fromhex\s*\(\s*${STRING_LITERAL}|${STRING_LITERAL}\s*\*\s*\d+|\[0\]\s*\*\s*\d+|\d+\s*\*\s*${STRING_LITERAL})`)
const SECRET_LITERAL = new RegExp(String.raw`^(?:${STRING_LITERAL}|Buffer\.from\s*\(\s*${STRING_LITERAL}|bytes\.fromhex\s*\(\s*${STRING_LITERAL}|new\s+TextEncoder\(\)\.encode\s*\(\s*${STRING_LITERAL})`)
const literalLength = value => (/(['"`])([^'"`]*)\1/.exec(value)?.[2] ?? '').length
const MAC_IN_BLOCK = /createHmac|hmac\.new|\bHMAC\b|hmac\.HMAC|Poly1305|\bGCM\b|\bCCM\b|AESGCM|aes-\d+-gcm|aes-\d+-ccm|AES-GCM|chacha20-poly1305|ChaCha20Poly1305|\bSIV\b|getAuthTag|setAuthTag|encrypt_then_mac|encryptThenMac/i

// ---------------------------------------------------------------------------------------------
// Rules. Each returns [{ line (1-based), detail?, severity? }].

function assignments(line, language) {
  const found = []
  const patterns = language === 'python'
    ? [/^\s*(?:self\.)?([A-Za-z_]\w*)\s*(?::\s*[\w[\], ]+)?\s*=\s*(?!=)(.+)$/]
    : [/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?!=)(.+)$/, /^\s*(?:this\.|[\w$]+\.)?([A-Za-z_$][\w$]*)\s*=\s*(?!=)(.+)$/]
  for (const pattern of patterns) {
    const match = pattern.exec(line)
    if (match) { found.push({ name: match[1], value: match[2].trim() }); break }
  }
  for (const match of line.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*((?:['"`])[^'"`\n]*['"`])/g)) found.push({ name: match[1], value: match[2], property: true })
  if (language === 'python') for (const match of line.matchAll(/\b([A-Za-z_]\w*)\s*=\s*((?:[rbuRBU]{0,2})(?:'[^'\n]*'|"[^"\n]*"))/g)) found.push({ name: match[1], value: match[2], keyword: true })
  return found
}

const RULE_CHECKS = {
  'hardcoded-secret'(ctx) {
    const hits = []
    ctx.code.forEach((line, i) => {
      for (const { name, value } of assignments(line, ctx.language)) {
        if (isSecretName(name) && SECRET_LITERAL.test(value) && literalLength(value) >= 6) hits.push({ line: i + 1, detail: `${name} is set to a literal value.` })
      }
      const keyArgument = /\b(?:createHmac|createCipheriv|createDecipheriv)\s*\(\s*[^,]+,\s*((?:Buffer\.from\s*\(\s*)?['"`][^'"`]{4,}['"`])/.exec(line)
        || /\bhmac\.new\s*\(\s*([rbuRBU]{0,2}['"][^'"]{4,}['"])/.exec(line)
        || /\bjwt\.(?:sign|verify)\s*\([^,]+,\s*(['"`][^'"`]{4,}['"`])/.exec(line)
      if (keyArgument) hits.push({ line: i + 1, detail: 'A literal is passed as the key.' })
    })
    return hits
  },

  'insecure-random'(ctx) {
    const hits = []
    ctx.code.forEach((line, i) => {
      const js = /\bMath\.random\s*\(/.test(line)
      const py = ctx.language === 'python' && (/\brandom\.(?!SystemRandom)(?:random|randint|randrange|choice|choices|getrandbits|randbytes|sample|shuffle|uniform)\s*\(/.test(line) || /\bnp\.random\.\w+\s*\(/.test(line))
      if (!js && !py) return
      const block = ctx.block(i)
      const secretContext = /token|secret|key|nonce|salt|\biv\b|passw|session|otp|\bcode\b|\bid\b|uuid|reset|invite|csrf/i.test(block)
      hits.push({ line: i + 1, severity: secretContext ? 'high' : 'medium', detail: secretContext ? 'The value is used for a token, key, nonce, salt or identifier.' : 'If this value must be unpredictable, it is not.' })
    })
    return hits
  },

  'ecb-mode'(ctx) {
    const hits = []
    ctx.code.forEach((line, i) => {
      if (/['"`](?:aes|AES)-(?:128|192|256)-ecb['"`]|['"`]id-aes\d+-ECB['"`]|\bmodes\.ECB\s*\(|\bMODE_ECB\b|\bmode\s*[:=]\s*['"`]ECB['"`]|['"`]AES\/ECB/i.test(line)) hits.push({ line: i + 1 })
    })
    return hits
  },

  'static-iv'(ctx) {
    const hits = []
    ctx.code.forEach((line, i) => {
      for (const { name, value } of assignments(line, ctx.language)) {
        if (!isIvName(name) || !STATIC_VALUE.test(value)) continue
        const used = ctx.code.some((other, k) => k !== i && new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}(?![\\w$])`).test(other))
        if (used) hits.push({ line: i + 1, detail: `${name} is a constant and is used for encryption.` })
      }
      const direct = /\bcreate(?:Cipheriv|Decipheriv)\s*\(\s*[^,]+,\s*[^,]+,\s*([^)]+)\)/.exec(line)
      if (direct && STATIC_VALUE.test(direct[1].trim())) hits.push({ line: i + 1, detail: 'A constant is passed as the IV.' })
      const pyMode = /\bmodes\.(?:CBC|CTR|GCM|CFB|CFB8|OFB)\s*\(\s*([^)]+)\)/.exec(line)
      if (pyMode && STATIC_VALUE.test(pyMode[1].trim())) hits.push({ line: i + 1, detail: 'A constant is passed as the IV or nonce.' })
      const aead = /\b(?:AESGCM|ChaCha20Poly1305|AESCCM)\s*\([^)]*\)\.(?:en|de)crypt\s*\(\s*([^,]+),/.exec(line)
      if (aead && STATIC_VALUE.test(aead[1].trim())) hits.push({ line: i + 1, detail: 'A constant nonce is passed to the AEAD.' })
    })
    return hits
  },

  'weak-hash'(ctx) {
    const hits = []
    ctx.code.forEach((line, i) => {
      const signer = /\bcreateSign\s*\(\s*['"`](?:RSA-)?(?:md5|sha1)['"`]|['"`](?:RSA-SHA1|sha1WithRSAEncryption|md5WithRSAEncryption)['"`]/i.test(line)
      const weak = signer || /\bcreateHash\s*\(\s*['"`](?:md5|sha1|sha-1)['"`]/i.test(line) || /\bhashlib\.(?:md5|sha1)\s*\(|\bhashlib\.new\s*\(\s*['"](?:md5|sha1)['"]|\bhashes\.(?:MD5|SHA1)\s*\(|\b(?:MD5|SHA1)\.new\s*\(|['"`](?:SHA-1|MD5)['"`]/i.test(line)
      if (!weak) return
      const block = ctx.block(i)
      const password = /passw|\bpwd\b|passphrase/i.test(block)
      const signature = signer || /\bsign|signature|verify|certificate/i.test(block)
      if (password || signature) hits.push({ line: i + 1, detail: password ? 'The hash protects a password.' : 'The hash is used in a signature.' })
    })
    return hits
  },

  'fast-password-hash'(ctx) {
    const hits = []
    ctx.code.forEach((line, i) => {
      const fast = /\bcreateHash\s*\(/.test(line) || /\bhashlib\.(?:md5|sha1|sha224|sha256|sha384|sha512|sha3_\d+|blake2[bs]|new)\s*\(/.test(line) || /\bhashes\.Hash\s*\(/.test(line) || /\bsubtle\.digest\s*\(/.test(line)
      if (!fast || /pbkdf2|scrypt|bcrypt|argon2/i.test(line)) return
      if (!/passw|\bpwd\b|passphrase/i.test(line)) return
      const salted = /salt|pepper/i.test(line)
      hits.push({ line: i + 1, detail: salted ? 'The password is salted but still hashed with a fast hash.' : 'The password is hashed once, without a salt.' })
    })
    return hits
  },

  'non-constant-time-compare'(ctx) {
    const hits = []
    const operandBefore = /([A-Za-z_$][\w$]*(?:\s*(?:\.[A-Za-z_$][\w$]*|\([^()]*\)|\[[^\]]*\]))*)\s*$/
    const operandAfter = /^\s*([A-Za-z_$][\w$]*(?:\s*(?:\.[A-Za-z_$][\w$]*|\([^()]*\)|\[[^\]]*\]))*)/
    const macLike = operand => !/\.(?:length|size|byteLength|type|status|statusCode)$/.test(operand) && !NON_SECRET_OPERANDS.test(operand) && words(operand).some(word => MAC_WORDS.has(word))
    ctx.code.forEach((line, i) => {
      for (const match of line.matchAll(/(?<![=!<>])(===|!==|==|!=)(?!=)/g)) {
        const left = operandBefore.exec(line.slice(0, match.index))?.[1]
        const right = operandAfter.exec(line.slice(match.index + match[0].length))?.[1]
        if (!left || !right || NON_SECRET_OPERANDS.test(left) || NON_SECRET_OPERANDS.test(right)) continue
        if (/\btypeof\s+$/.test(line.slice(0, match.index - left.length))) continue
        if (/\.(?:length|size|byteLength)$/.test(left) || /\.(?:length|size|byteLength)$/.test(right)) continue
        if (macLike(left) || macLike(right)) { hits.push({ line: i + 1, detail: `${left} ${match[1]} ${right}` }); break }
      }
      const equals = /([A-Za-z_$][\w$.]*)\.equals\s*\(\s*([A-Za-z_$][\w$.]*)/.exec(line)
      if (equals && (macLike(equals[1]) || macLike(equals[2]))) hits.push({ line: i + 1, detail: `${equals[1]}.equals(${equals[2]})` })
    })
    return hits
  },

  'unauthenticated-encryption'(ctx) {
    const hits = []
    ctx.code.forEach((line, i) => {
      const cipher = /['"`](?:aes|AES)-(?:128|192|256)-(?:cbc|ctr|cfb|cfb8|ofb)['"`]|\bmodes\.(?:CBC|CTR|CFB|CFB8|OFB)\s*\(|\bMODE_(?:CBC|CTR|CFB|OFB)\b|name\s*:\s*['"`]AES-(?:CBC|CTR)['"`]/.exec(line)
      if (!cipher) return
      if (!/encrypt|cipher|Cipher/.test(ctx.block(i)) && !/createCipheriv|Cipher\(|AES-/.test(line)) return
      if (MAC_IN_BLOCK.test(ctx.block(i))) return
      hits.push({ line: i + 1, detail: `${cipher[0].replace(/['"`]/g, '')} with no MAC in the same function.` })
    })
    return hits
  },

  'tls-verification-disabled'(ctx) {
    const hits = []
    ctx.code.forEach((line, i) => {
      if (/rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED['"`\]]*\s*=\s*['"`]?0|\bverify\s*=\s*False\b|_create_unverified_context|check_hostname\s*=\s*False|\bCERT_NONE\b|InsecureSkipVerify\s*:\s*true|checkServerIdentity\s*:\s*\(\s*\)\s*=>\s*(?:undefined|null|\{\s*\})/.test(line)) hits.push({ line: i + 1 })
    })
    return hits
  },

  'rsa-key-too-small'(ctx) {
    const hits = []
    ctx.code.forEach((line, i) => {
      for (const pattern of [/\bmodulusLength\s*:\s*([\w_]+)/, /\bkey_size\s*=\s*([\w_]+)/, /\bRSA\.generate\s*\(\s*([\w_]+)/, /\brsa\.newkeys\s*\(\s*([\w_]+)/]) {
        const match = pattern.exec(line)
        if (!match) continue
        const bits = numberValue(match[1], ctx.constants)
        if (pattern.source.includes('key_size') && !/rsa|RSA/.test(ctx.block(i))) continue
        if (bits !== null && bits < RSA_MIN_BITS) hits.push({ line: i + 1, detail: `${bits}-bit RSA key.` })
      }
    })
    return hits
  },

  'pbkdf2-low-iterations'(ctx) {
    const hits = []
    ctx.code.forEach((line, i) => {
      let token = null
      const window = ctx.code.slice(i, i + 8).join('\n')
      const js = /\bpbkdf2(?:Sync)?\s*\(/.exec(line)
      const py = /\bpbkdf2_hmac\s*\(/.exec(line)
      const pyClass = /\bPBKDF2HMAC\s*\(/.exec(line)
      const webCrypto = /name\s*:\s*['"`]PBKDF2['"`]/.test(line)
      if (js || py) {
        const call = js ?? py
        const args = callArguments(window, call.index + call[0].length - 1)
        const keyword = args?.find(arg => /^iterations\s*=/.test(arg))
        token = keyword ? keyword.split('=')[1] : args?.[js ? 2 : 3]
      } else if (pyClass) {
        token = /iterations\s*=\s*([\w_]+)/.exec(window.slice(pyClass.index))?.[1]
      } else if (webCrypto) {
        token = /iterations\s*:\s*([\w_]+)/.exec(ctx.code.slice(Math.max(0, i - 4), i + 5).join('\n'))?.[1]
      }
      if (token === null || token === undefined) return
      const iterations = numberValue(token, ctx.constants)
      if (iterations !== null && iterations < PBKDF2_MIN_ITERATIONS) hits.push({ line: i + 1, detail: `${iterations.toLocaleString('en-US')} iterations.` })
    })
    return hits
  },
}

export const RULE_IDS = Object.freeze(Object.keys(RULES))

/**
 * Reviews `source` (≤ MAX_SOURCE characters). Returns the language, the original lines and the
 * findings sorted by line: { rule, line, severity, title, explanation, fix, reference, detail, code }.
 */
export function reviewSource(source, { language = null } = {}) {
  const text = String(source ?? '')
  if (text.length > MAX_SOURCE) throw new Error(`The source is limited to ${MAX_SOURCE.toLocaleString('en-US')} characters.`)
  const lang = language ?? detectLanguage(text)
  const lines = text.split('\n')
  const code = stripComments(text, lang).split('\n')
  const blocks = new Map()
  const ctx = {
    language: lang, code,
    constants: numericConstants(code),
    block(index) {
      if (!blocks.has(index)) blocks.set(index, enclosingBlock(code, index, lang))
      return blocks.get(index)
    },
  }
  const findings = []
  const seen = new Set()
  for (const id of RULE_IDS) {
    for (const hit of RULE_CHECKS[id](ctx)) {
      const key = `${id}:${hit.line}`
      if (seen.has(key)) continue
      seen.add(key)
      const rule = RULES[id]
      findings.push({ rule: id, line: hit.line, severity: hit.severity ?? rule.severity, title: rule.title, explanation: rule.explanation, fix: rule.fix, reference: rule.reference, detail: hit.detail ?? '', code: lines[hit.line - 1].trim() })
    }
  }
  findings.sort((a, b) => a.line - b.line || SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || RULE_IDS.indexOf(a.rule) - RULE_IDS.indexOf(b.rule))
  return { language: lang, lines, findings }
}

// ---------------------------------------------------------------------------------------------
// Known-answer test of the webhook sample's HMAC.

/** RFC 4231 §4.3, test case 2 (HMAC-SHA-256). */
export const RFC4231_CASE_2 = Object.freeze({
  keyText: 'Jefe',
  dataText: 'what do ya want for nothing?',
  hmacSha256: '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
})

const repeat = (byte, length) => bytesToHex(new Uint8Array(length).fill(byte))
const ascii = text => bytesToHex(utf8(text))

/** RFC 4231 §4.2-4.8, the full-length HMAC-SHA-256 cases (case 5 truncates its output and is left out). */
export const RFC4231_SHA256 = Object.freeze([
  { case: 1, keyHex: repeat(0x0b, 20), dataHex: ascii('Hi There'), tag: 'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7' },
  { case: 2, keyHex: ascii(RFC4231_CASE_2.keyText), dataHex: ascii(RFC4231_CASE_2.dataText), tag: RFC4231_CASE_2.hmacSha256 },
  { case: 3, keyHex: repeat(0xaa, 20), dataHex: repeat(0xdd, 50), tag: '773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe' },
  { case: 4, keyHex: bytesToHex(Uint8Array.from({ length: 25 }, (_, i) => i + 1)), dataHex: repeat(0xcd, 50), tag: '82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b' },
  { case: 6, keyHex: repeat(0xaa, 131), dataHex: ascii('Test Using Larger Than Block-Size Key - Hash Key First'), tag: '60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54' },
  { case: 7, keyHex: repeat(0xaa, 131), dataHex: ascii('This is a test using a larger than block-size key and a larger than block-size data. The key needs to be hashed before being used by the HMAC algorithm.'), tag: '9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2' },
])

/**
 * Finds the HMAC the source computes (createHmac('…'), hmac.new(…, hashlib.…) or hmac.HMAC(…)) and,
 * for HMAC-SHA-256, runs the verified mac.js HMAC on the RFC 4231 test cases (case 2 first). The
 * sample itself is not executed.
 */
export function hmacKnownAnswer(source) {
  const lines = String(source ?? '').split('\n')
  let algorithm = null, line = null
  for (let i = 0; i < lines.length && !algorithm; i++) {
    const match = /\bcreateHmac\s*\(\s*['"`]([\w-]+)['"`]/.exec(lines[i]) || /\bhmac\.new\s*\([^)]*?(?:hashlib\.|['"])(\w+)/.exec(lines[i]) || /\bhmac\.HMAC\s*\([^)]*hashes\.(\w+)/.exec(lines[i])
    if (match) { algorithm = match[1].toLowerCase().replace(/-/g, ''); line = i + 1 }
  }
  if (!algorithm) return { found: false, applicable: false, pass: false, line: null, algorithm: null, cases: [] }
  if (algorithm !== 'sha256') return { found: true, applicable: false, pass: false, line, algorithm, cases: [] }
  const ordered = [RFC4231_SHA256[1], ...RFC4231_SHA256.filter(item => item.case !== 2)]
  const cases = ordered.map(item => {
    const computed = bytesToHex(hmacSha256(hexToBytes(item.keyHex), hexToBytes(item.dataHex)))
    return { case: item.case, expected: item.tag, computed, pass: computed === item.tag }
  })
  return { found: true, applicable: true, line, algorithm, cases, expected: cases[0].expected, computed: cases[0].computed, pass: cases.every(item => item.pass) }
}
