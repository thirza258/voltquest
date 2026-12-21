/**
 * Classical ciphers with per-character traces (docs/CRYPTOGRAPHY.md §6, tool `ciphers`). Toys: every
 * one of them falls to the analysis in analysis.js.
 *
 * Caesar, affine and Vigenère shift A-Z and a-z, keep each letter's case and leave other characters
 * unchanged; the Vigenère key (letters only) advances on letters only. Columnar transposition and the
 * rail fence keep only the letters, uppercased.
 */

import { gcd, modInverse } from './math.js'

const A = 'A'.charCodeAt(0)
const a = 'a'.charCodeAt(0)
export const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const MODES = new Set(['encrypt', 'decrypt'])

const mod26 = n => ((n % 26) + 26) % 26

function checkMode(mode) {
  if (!MODES.has(mode)) throw new Error('Mode must be encrypt or decrypt.')
}

function letterIndex(char) {
  const code = char.charCodeAt(0)
  if (code >= A && code < A + 26) return { index: code - A, base: A }
  if (code >= a && code < a + 26) return { index: code - a, base: a }
  return null
}

/** Keeps the letters of `text`, uppercased. */
export const lettersOnly = text => String(text).toUpperCase().replace(/[^A-Z]/g, '')

function substitute(text, transform) {
  const steps = []
  let output = '', letter = 0
  for (const char of String(text)) {
    const found = letterIndex(char)
    if (!found) { output += char; continue }
    const { index: y, detail } = transform(found.index, letter)
    const out = String.fromCharCode(found.base + y)
    steps.push({ position: output.length, input: char, output: out, from: found.index, to: y, ...detail })
    output += out
    letter += 1
  }
  return { output, steps }
}

/** @param {string} text @param {number} shift @param {'encrypt'|'decrypt'} mode */
export function caesar(text, shift, mode = 'encrypt') {
  checkMode(mode)
  if (!Number.isInteger(Number(shift))) throw new Error('The shift must be a whole number.')
  const k = mod26(Number(shift)) * (mode === 'encrypt' ? 1 : -1)
  return substitute(text, x => ({ index: mod26(x + k), detail: { shift: mod26(k) } }))
}

export const validAffineMultipliers = () => Array.from({ length: 26 }, (_, i) => i).filter(i => gcd(BigInt(i), 26n) === 1n)

/** E(x) = (a·x + b) mod 26, D(y) = a⁻¹·(y − b) mod 26; a must be coprime to 26. */
export function affine(text, multiplier, offset, mode = 'encrypt') {
  checkMode(mode)
  const m = Number(multiplier), b = Number(offset)
  if (!Number.isInteger(m) || !Number.isInteger(b)) throw new Error('a and b must be whole numbers.')
  if (gcd(BigInt(mod26(m)), 26n) !== 1n) throw new Error(`a = ${m} shares a factor with 26, so the cipher cannot be decrypted. Valid values: ${validAffineMultipliers().join(', ')}.`)
  const inverse = Number(modInverse(BigInt(mod26(m)), 26n))
  return {
    ...substitute(text, x => ({ index: mode === 'encrypt' ? mod26(m * x + b) : mod26(inverse * (x - b)) })),
    inverse,
  }
}

/** Vigenère with a letters-only key that advances on letters only. */
export function vigenere(text, key, mode = 'encrypt') {
  checkMode(mode)
  const shifts = [...lettersOnly(key)].map(char => char.charCodeAt(0) - A)
  if (!shifts.length) throw new Error('The key needs at least one letter.')
  const sign = mode === 'encrypt' ? 1 : -1
  return substitute(text, (x, i) => {
    const k = shifts[i % shifts.length]
    return { index: mod26(x + sign * k), detail: { keyLetter: ALPHABET[k], shift: k } }
  })
}

/** Column read order for a key: alphabetical order of its letters, ties left to right. */
export function columnOrder(key) {
  const letters = [...lettersOnly(key)]
  if (letters.length < 2) throw new Error('The column key needs at least two letters.')
  return letters.map((letter, column) => ({ letter, column })).sort((x, y) => (x.letter === y.letter ? x.column - y.column : x.letter < y.letter ? -1 : 1)).map(item => item.column)
}

/**
 * Columnar transposition: letters written row by row under the key (last row padded with X), read
 * column by column in key order. Decryption also accepts unpadded (irregular) ciphertext.
 */
export function columnar(text, key, mode = 'encrypt') {
  checkMode(mode)
  const order = columnOrder(key)
  const width = order.length
  const letters = lettersOnly(text)
  if (mode === 'encrypt') {
    const padded = letters + 'X'.repeat((width - (letters.length % width)) % width)
    const rows = []
    for (let i = 0; i < padded.length; i += width) rows.push([...padded.slice(i, i + width)])
    const output = order.map(column => rows.map(row => row[column]).join('')).join('')
    return { output, grid: rows, order, padding: padded.length - letters.length }
  }
  const height = Math.ceil(letters.length / width)
  const fullColumns = letters.length % width || width
  const lengths = Array.from({ length: width }, (_, column) => (column < fullColumns ? height : height - 1))
  const columns = Array(width)
  let offset = 0
  for (const column of order) {
    columns[column] = letters.slice(offset, offset + lengths[column])
    offset += lengths[column]
  }
  const rows = Array.from({ length: height }, (_, r) => columns.map(col => col[r] ?? '').filter(Boolean))
  return { output: rows.map(row => row.join('')).join(''), grid: rows, order, padding: 0 }
}

function railPattern(length, rails) {
  const pattern = []
  let rail = 0, step = 1
  for (let i = 0; i < length; i++) {
    pattern.push(rail)
    if (rails > 1) {
      if (rail === 0) step = 1
      else if (rail === rails - 1) step = -1
      rail += step
    }
  }
  return pattern
}

/** Rail fence: letters written in a zigzag over `rails` rows, read row by row. */
export function railFence(text, rails, mode = 'encrypt') {
  checkMode(mode)
  const n = Number(rails)
  if (!Number.isInteger(n) || n < 2 || n > 20) throw new Error('Use 2-20 rails.')
  const letters = lettersOnly(text)
  const pattern = railPattern(letters.length, n)
  const positions = Array.from({ length: n }, (_, rail) => pattern.map((r, i) => (r === rail ? i : -1)).filter(i => i >= 0)).flat()
  if (mode === 'encrypt') {
    return { output: positions.map(i => letters[i]).join(''), pattern }
  }
  const out = Array(letters.length)
  positions.forEach((position, i) => { out[position] = letters[i] })
  return { output: out.join(''), pattern }
}

/** Alphabet table for Caesar and affine: plain letter → cipher letter. */
export function substitutionAlphabet(transform) {
  return [...ALPHABET].map(letter => ({ plain: letter, cipher: transform(letter) }))
}
