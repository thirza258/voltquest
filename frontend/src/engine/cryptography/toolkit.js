/**
 * Beginner toolkit pipeline (tool `toolkit`, course 8): encrypt with a classical cipher, attach a keyless
 * SHA-256 digest of the ciphertext as an "integrity tag", let an attacker on the channel act, verify at
 * the receiver, run a frequency attack and list the security limitations the run exposed. A toy
 * pipeline: it exists to show why each part fails, and why HMAC (course 13) and AEAD (course 10) exist.
 */

import { ALPHABET, caesar, lettersOnly, vigenere } from './classical.js'
import { crackVigenere, guessKeyLength, rankCaesarShifts } from './analysis.js'

/** Bytes at or above this value are rejected: 234 = 9 × 26, so each letter keeps exactly 9 byte values. */
export const LETTER_REJECT_FROM = 234

/**
 * Uniform random letters from a byte source by rejection sampling. A byte b < 234 gives letter b mod 26;
 * larger bytes are discarded, so every letter has probability 9/234 = 1/26 exactly (no modulo bias).
 * @param {number} count 1-1,024
 * @param {(length: number) => Uint8Array} randomBytes cryptographically secure byte source
 */
export function randomLetters(count, randomBytes, { maxRounds = 64 } = {}) {
  if (!Number.isInteger(count) || count < 1 || count > 1024) throw new Error('Generate 1-1,024 letters.')
  let letters = ''
  let drawn = 0
  let rejected = 0
  for (let round = 0; round < maxRounds && letters.length < count; round++) {
    const bytes = randomBytes(count - letters.length + 4)
    for (const byte of bytes) {
      if (letters.length === count) break
      drawn += 1
      if (byte >= LETTER_REJECT_FROM) { rejected += 1; continue }
      letters += ALPHABET[byte % 26]
    }
  }
  if (letters.length < count) throw new Error('The random source kept producing rejected bytes.')
  return { letters, drawn, rejected }
}

/** The Caesar shift of a letter key: its first letter (A = 0, B = 1, …, Z = 25). */
export function caesarShift(key) {
  const letters = lettersOnly(key)
  if (!letters) throw new Error('The key needs at least one letter.')
  return letters.charCodeAt(0) - 65
}

/** Encrypts or decrypts with the toolkit's cipher choice. */
export function toolkitCipher(text, cipher, key, mode = 'encrypt') {
  if (cipher === 'caesar') return caesar(text, caesarShift(key), mode).output
  if (cipher === 'vigenere') return vigenere(text, key, mode).output
  throw new Error('The cipher is caesar or vigenere.')
}

/**
 * The attacker's edit of a ciphertext. Digits pass through Caesar and Vigenère unencrypted, so the
 * attacker rewrites the first number in place (its first digit becomes 9, or 8 if it already is 9).
 * Without digits, the attacker shifts the first ciphertext letter by one, which changes one plaintext
 * letter after decryption.
 */
export function tamperCiphertext(ciphertext) {
  const text = String(ciphertext)
  const digit = text.search(/[0-9]/)
  if (digit >= 0) {
    const run = text.slice(digit).match(/^[0-9]+/)[0]
    const replacement = (run[0] === '9' ? '8' : '9') + run.slice(1)
    return { text: text.slice(0, digit) + replacement + text.slice(digit + run.length), position: digit, from: run, to: replacement, kind: 'number' }
  }
  const letter = text.search(/[A-Za-z]/)
  if (letter >= 0) {
    const from = text[letter]
    const upper = from.toUpperCase()
    const next = ALPHABET[(upper.charCodeAt(0) - 64) % 26]
    const to = from === upper ? next : next.toLowerCase()
    return { text: text.slice(0, letter) + to + text.slice(letter + 1), position: letter, from, to, kind: 'letter' }
  }
  return { text: `${text}!`, position: text.length, from: '', to: '!', kind: 'append' }
}

/** A one-character transmission error (the first character is replaced by another), for the accidental-change demo. */
export function accidentalError(ciphertext) {
  const text = String(ciphertext)
  if (!text) return { text: '?', position: 0, from: '', to: '?' }
  const from = text[0]
  const to = from === 'X' ? 'Y' : 'X'
  return { text: to + text.slice(1), position: 0, from, to }
}

/** Frequency attack on the intercepted ciphertext; `success` means the attacker recovered the plaintext. */
export function frequencyAttack(ciphertext, cipher, plaintext) {
  const letters = lettersOnly(ciphertext)
  if (cipher === 'caesar') {
    const ranked = rankCaesarShifts(ciphertext)
    const best = ranked[0]
    return {
      method: 'caesar',
      letters: letters.length,
      guess: ALPHABET[best.shift],
      shift: best.shift,
      score: best.score,
      plaintext: best.plaintext,
      success: best.plaintext === plaintext,
      rankOfTruth: ranked.findIndex(item => item.plaintext === plaintext) + 1,
      candidates: ranked.slice(0, 5).map(item => ({ shift: item.shift, score: item.score, plaintext: item.plaintext })),
    }
  }
  if (letters.length < 2) return { method: 'vigenere', letters: letters.length, guess: '', plaintext: ciphertext, success: false, keyLength: 0 }
  const keyLength = guessKeyLength(ciphertext)
  const crack = crackVigenere(ciphertext, keyLength)
  return { method: 'vigenere', letters: letters.length, guess: crack.key, keyLength, plaintext: crack.plaintext, success: crack.plaintext === plaintext }
}

const hasNonLetters = text => /[^A-Za-z\s]/.test(text) || /[0-9]/.test(text)

/**
 * Runs the pipeline. `digestHex(text)` returns the SHA-256 hex digest of the UTF-8 text (Web Crypto in
 * the lab, any verified implementation in tests).
 * @param {{ message: string, cipher: 'caesar'|'vigenere', key: string, attacker: 'none'|'modify'|'modify-and-rehash' }} params
 * @param {(text: string) => Promise<string>|string} digestHex
 */
export async function runPipeline({ message, cipher, key, attacker }, digestHex) {
  if (!['none', 'modify', 'modify-and-rehash'].includes(attacker)) throw new Error('The attacker is none, modify or modify-and-rehash.')
  const ciphertext = toolkitCipher(message, cipher, key)
  const tag = await digestHex(ciphertext)
  let received = ciphertext
  let receivedTag = tag
  let tamper = null
  if (attacker !== 'none') {
    tamper = tamperCiphertext(ciphertext)
    received = tamper.text
    if (attacker === 'modify-and-rehash') receivedTag = await digestHex(received)
  }
  const recomputed = await digestHex(received)
  const accepted = recomputed === receivedTag
  const delivered = toolkitCipher(received, cipher, key, 'decrypt')
  const error = accidentalError(ciphertext)
  const errorDigest = await digestHex(error.text)
  const attack = frequencyAttack(ciphertext, cipher, message)
  const keyLetters = lettersOnly(key)
  return {
    cipher,
    key: keyLetters,
    shift: cipher === 'caesar' ? caesarShift(key) : null,
    ciphertext,
    tag,
    attacker,
    tamper,
    received,
    receivedTag,
    recomputed,
    accepted,
    delivered,
    forged: accepted && delivered !== message,
    accidental: { ...error, digest: errorDigest, detected: errorDigest !== tag },
    attack,
    messageLetters: lettersOnly(message).length,
    plaintextVisible: hasNonLetters(message),
  }
}

/**
 * The "Security limitations" list generated from one pipeline run: each row names a limitation, the
 * evidence from this run and what fixes it.
 */
export function securityLimitations(run, { keyGenerated = false } = {}) {
  const rows = []
  const tagEvidence = run.attacker === 'modify-and-rehash'
    ? `The attacker changed the ciphertext and recomputed SHA-256 without any key; the receiver ${run.accepted ? 'accepted' : 'rejected'} it${run.forged ? ` and decrypted "${run.delivered}"` : ''}.`
    : run.attacker === 'modify'
      ? `The edit was detected only because the attacker did not recompute the digest, which needs no key (choose "modify-and-rehash").`
      : 'Anyone who can change the ciphertext can also recompute its SHA-256 digest: no secret is involved.'
  rows.push({ limitation: 'The integrity tag has no key', evidence: tagEvidence, fix: 'A MAC with a shared secret key, such as HMAC-SHA-256 (course 13), or authenticated encryption such as AES-GCM (course 10).', tone: run.forged ? 'bad' : 'warn' })
  if (run.plaintextVisible) {
    rows.push({ limitation: 'Digits and punctuation are not encrypted', evidence: 'Caesar and Vigenère shift only the letters A-Z; numbers such as the amount travel in the clear and can be edited in place.', fix: 'A modern cipher that encrypts every byte (AES-GCM, ChaCha20-Poly1305).', tone: 'bad' })
  }
  if (run.cipher === 'caesar') {
    rows.push({ limitation: 'Only 25 useful keys', evidence: `The key letter ${run.key[0]} is a shift of ${run.shift}; trying the 25 non-zero shifts reads any message without statistics${run.key.length > 1 ? `, and the other ${run.key.length - 1} key letters are ignored` : ''}.`, fix: 'A cipher with at least 2¹²⁸ keys (AES-128 or larger).', tone: 'bad' })
  } else if (run.key.length < run.messageLetters) {
    rows.push({ limitation: 'The key repeats', evidence: `A ${run.key.length}-letter key covers ${run.messageLetters} letters, so it repeats every ${run.key.length} letters; long messages fall to the index of coincidence (course 4).`, fix: 'A modern cipher; never reuse a short key stream.', tone: 'warn' })
  } else {
    rows.push({ limitation: 'A one-time key is impractical', evidence: `The key is as long as the message (${run.key.length} letters): this is a one-time pad, secret only if the key is random and never reused, and it still gives no integrity.`, fix: 'Short keys with a modern cipher; key exchange instead of shipping pads (course 15).', tone: 'info' })
  }
  rows.push({
    limitation: 'Frequency attack',
    evidence: run.attack.success
      ? `The attacker recovered the plaintext from ${run.attack.letters} letters of ciphertext (${run.attack.method === 'caesar' ? `shift ${run.attack.shift}` : `key ${run.attack.guess}`}).`
      : `With ${run.attack.letters} letters the statistics were too weak this time (best guess ${run.attack.guess || 'none'}${run.attack.method === 'caesar' && run.attack.rankOfTruth ? `; the true shift ranked ${run.attack.rankOfTruth} of 26, so trying all keys still finds it` : ''}). Longer messages make it reliable.`,
    fix: 'Ciphers whose output looks uniformly random (AES).',
    tone: run.attack.success ? 'bad' : 'warn',
  })
  rows.push({ limitation: 'Deterministic encryption', evidence: 'The same message and key always give the same ciphertext and tag, so an eavesdropper sees repeats and can replay an old message.', fix: 'A fresh nonce per message and sequence numbers or timestamps checked by the receiver.', tone: 'warn' })
  rows.push({
    limitation: keyGenerated ? 'Key distribution' : 'Human-chosen key',
    evidence: keyGenerated
      ? 'The key came from the CSPRNG, but both sides still need it in advance over a secure channel; a random key does not repair a weak cipher.'
      : `"${run.key}" was typed by a person; short dictionary words are guessed first. Use Generate random key for a CSPRNG key.`,
    fix: keyGenerated ? 'Key exchange such as Diffie-Hellman (course 15) and key management (course 14).' : 'Keys from a CSPRNG (crypto.getRandomValues) and key exchange (course 15).',
    tone: 'warn',
  })
  rows.push({ limitation: 'No sender authentication', evidence: 'The receiver cannot tell who produced the ciphertext and tag; anyone on the channel can send a valid pair.', fix: 'A MAC with a shared key, or a digital signature (course 12).', tone: 'warn' })
  return rows
}
