/**
 * Statistical cryptanalysis of classical ciphers (tool `frequency`): letter frequencies, the index of
 * coincidence, chi-squared scoring, n-grams, Caesar and Vigenère key recovery and substitution helpers.
 */

import { ALPHABET, caesar, lettersOnly, vigenere } from './classical.js'

/** Relative frequency (%) of letters in English text (Lewand, "Cryptological Mathematics", 2000). */
export const ENGLISH = Object.freeze([
  8.167, 1.492, 2.782, 4.253, 12.702, 2.228, 2.015, 6.094, 6.966, 0.153, 0.772, 4.025, 2.406,
  6.749, 7.507, 1.929, 0.095, 5.987, 6.327, 9.056, 2.758, 0.978, 2.36, 0.15, 1.974, 0.074,
])
export const ENGLISH_IOC = 0.0667
export const UNIFORM_IOC = 1 / 26
export const ENGLISH_ORDER = 'ETAOINSHRDLCUMWFGYPBVKJXQZ'

export function letterCounts(text) {
  const counts = Array(26).fill(0)
  for (const char of lettersOnly(text)) counts[char.charCodeAt(0) - 65] += 1
  return { counts, total: counts.reduce((sum, n) => sum + n, 0) }
}

/** Probability that two letters drawn without replacement are equal. */
export function indexOfCoincidence(text) {
  const { counts, total } = letterCounts(text)
  if (total < 2) return 0
  return counts.reduce((sum, n) => sum + n * (n - 1), 0) / (total * (total - 1))
}

/** χ² distance of observed letter counts from English (lower = more English-like). */
export function chiSquared(text) {
  const { counts, total } = letterCounts(text)
  if (!total) return Infinity
  return counts.reduce((sum, observed, i) => {
    const expected = (ENGLISH[i] / 100) * total
    return sum + (observed - expected) ** 2 / expected
  }, 0)
}

/** Most common n-grams of the letters (overlapping). */
export function ngrams(text, n = 2, top = 10) {
  const letters = lettersOnly(text)
  const counts = new Map()
  for (let i = 0; i + n <= letters.length; i++) {
    const gram = letters.slice(i, i + n)
    counts.set(gram, (counts.get(gram) ?? 0) + 1)
  }
  return [...counts].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, top).map(([gram, count]) => ({ gram, count }))
}

/** All 26 Caesar shifts ranked by χ² against English. */
export function rankCaesarShifts(ciphertext) {
  return Array.from({ length: 26 }, (_, shift) => {
    const plaintext = caesar(ciphertext, shift, 'decrypt').output
    return { shift, score: chiSquared(plaintext), plaintext }
  }).sort((x, y) => x.score - y.score)
}

/** Average index of coincidence of the columns for each candidate Vigenère key length. */
export function keyLengthScores(ciphertext, maxLength = 12) {
  const letters = lettersOnly(ciphertext)
  const scores = []
  for (let length = 1; length <= maxLength; length++) {
    const columns = Array.from({ length }, (_, c) => [...letters].filter((_, i) => i % length === c).join(''))
    const usable = columns.filter(column => column.length > 1)
    const ioc = usable.length ? usable.reduce((sum, column) => sum + indexOfCoincidence(column), 0) / usable.length : 0
    scores.push({ length, ioc })
  }
  return scores
}

/**
 * Picks the key length: the smallest length whose average column IoC is within 10% of the best one
 * (multiples of the true length score as well, so the smallest such length is preferred).
 */
export function guessKeyLength(ciphertext, maxLength = 12) {
  const scores = keyLengthScores(ciphertext, maxLength)
  const best = Math.max(...scores.map(score => score.ioc))
  return scores.find(score => score.ioc >= best * 0.9 && score.ioc > 0.055)?.length ?? scores.reduce((x, y) => (y.ioc > x.ioc ? y : x)).length
}

/** Recovers a Vigenère key of known length column by column (each column is a Caesar cipher). */
export function crackVigenere(ciphertext, keyLength) {
  const letters = lettersOnly(ciphertext)
  const columns = Array.from({ length: keyLength }, (_, c) => [...letters].filter((_, i) => i % keyLength === c).join(''))
  const perColumn = columns.map(column => rankCaesarShifts(column)[0])
  const key = perColumn.map(best => ALPHABET[best.shift]).join('')
  return { key, columns: perColumn.map((best, i) => ({ column: i, shift: best.shift, letter: ALPHABET[best.shift], score: best.score })), plaintext: vigenere(ciphertext, key, 'decrypt').output }
}

/** Starting guess for a monoalphabetic substitution: cipher letters mapped by frequency rank. */
export function frequencyRankMapping(ciphertext) {
  const { counts } = letterCounts(ciphertext)
  const ranked = [...ALPHABET].map((letter, i) => ({ letter, count: counts[i] })).filter(item => item.count).sort((x, y) => y.count - x.count || (x.letter < y.letter ? -1 : 1))
  return Object.fromEntries(ranked.map((item, i) => [item.letter, ENGLISH_ORDER[i]]))
}

/**
 * Applies a substitution guess (cipher letter → plain letter). Unmapped letters become `·`; case
 * and non-letters are kept.
 */
export function applyMapping(ciphertext, mapping) {
  return [...String(ciphertext)].map(char => {
    const upper = char.toUpperCase()
    if (!/[A-Z]/.test(upper)) return char
    const plain = mapping[upper]
    if (!plain) return '·'
    return char === upper ? plain.toUpperCase() : plain.toLowerCase()
  }).join('')
}

/** Normalizes a learner's mapping: uppercase single letters, last assignment of a plain letter wins. */
export function normalizeMapping(mapping) {
  const out = {}
  const used = new Map()
  for (const [cipher, plain] of Object.entries(mapping ?? {})) {
    const c = String(cipher).toUpperCase(), p = String(plain).toUpperCase()
    if (!/^[A-Z]$/.test(c) || !/^[A-Z]$/.test(p)) continue
    if (used.has(p)) delete out[used.get(p)]
    out[c] = p
    used.set(p, c)
  }
  return out
}
