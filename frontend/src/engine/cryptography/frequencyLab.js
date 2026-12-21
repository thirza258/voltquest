/**
 * Frequency-analysis lab (tool `frequency`, course 4): three built-in ciphertexts encrypted with fixed
 * teaching keys, a monoalphabetic substitution cipher, and one function that runs the whole analysis
 * for the selected cipher type on top of analysis.js. Toys: every cipher here falls to counting.
 *
 * The sample plaintexts are original prose written for VoltQuest (400-800 letters each).
 */

import { ALPHABET, caesar, lettersOnly, vigenere } from './classical.js'
import {
  ENGLISH, ENGLISH_IOC, ENGLISH_ORDER, UNIFORM_IOC, applyMapping, chiSquared, crackVigenere, frequencyRankMapping,
  guessKeyLength, indexOfCoincidence, keyLengthScores, letterCounts, ngrams, normalizeMapping, rankCaesarShifts,
} from './analysis.js'

export { ENGLISH, ENGLISH_IOC, UNIFORM_IOC }

export const MAX_CIPHERTEXT = 5000
export const MAX_KEY_LENGTH = 12

/** Frequent English bigrams and trigrams, roughly in order (reference column of the n-gram table). */
export const ENGLISH_NGRAMS = Object.freeze({
  1: [...ENGLISH_ORDER.slice(0, 10)],
  2: ['TH', 'HE', 'IN', 'ER', 'AN', 'RE', 'ND', 'AT', 'ON', 'NT'],
  3: ['THE', 'AND', 'ING', 'ENT', 'ION', 'HER', 'FOR', 'THA', 'NTH', 'INT'],
})

const KEY_PATTERN = /^[A-Z]{26}$/

/** Checks that a substitution key is a permutation of A-Z (key[i] encrypts ALPHABET[i]). */
export function checkSubstitutionKey(key) {
  const upper = String(key).toUpperCase()
  if (!KEY_PATTERN.test(upper) || new Set(upper).size !== 26) throw new Error('A substitution key lists each of the 26 letters exactly once.')
  return upper
}

/**
 * Monoalphabetic substitution: plain letter ALPHABET[i] becomes key[i] (decryption inverts the key).
 * Case and non-letters are kept, like the other classical ciphers.
 */
export function substitution(text, key, mode = 'encrypt') {
  const upper = checkSubstitutionKey(key)
  if (mode !== 'encrypt' && mode !== 'decrypt') throw new Error('Mode must be encrypt or decrypt.')
  const table = new Map()
  for (let i = 0; i < 26; i++) {
    if (mode === 'encrypt') table.set(ALPHABET[i], upper[i])
    else table.set(upper[i], ALPHABET[i])
  }
  return [...String(text)].map(char => {
    const mapped = table.get(char.toUpperCase())
    if (!mapped) return char
    return char === char.toUpperCase() ? mapped : mapped.toLowerCase()
  }).join('')
}

const PLAINTEXTS = Object.freeze({
  caesar: 'THE OLD LIGHTHOUSE ON THE NORTHERN CAPE HAS GUIDED FISHING BOATS HOME FOR MORE THAN A CENTURY. EVERY EVENING THE KEEPER CLIMBS ONE HUNDRED AND TWELVE STEPS, CLEANS THE GREAT GLASS LENS AND CHECKS THE LAMP BEFORE THE SUN GOES DOWN. ON CALM NIGHTS THE BEAM REACHES TWENTY MILES ACROSS THE WATER, AND SAILORS SAY THEY CAN SEE IT LONG BEFORE THEY SEE THE COAST ITSELF. WHEN FOG ROLLS IN FROM THE SEA, THE KEEPER STARTS THE HORN AND SOUNDS IT EVERY THIRTY SECONDS UNTIL MORNING. THE LOGBOOK ON THE DESK RECORDS EACH STORM, EACH SHIP THAT PASSED AND EACH REPAIR TO THE TOWER, WRITTEN IN THE SAME CAREFUL HANDWRITING FOR FORTY YEARS.',
  vigenere: "BEFORE DAWN THE BAKERY ON MARKET STREET IS ALREADY WARM. THE BAKER MIXES FLOUR, WATER, SALT AND A SPOONFUL OF YEAST, THEN LEAVES THE DOUGH TO REST WHILE THE OVENS HEAT UP. BY FIVE O'CLOCK THE FIRST LOAVES ARE SHAPED AND SCORED WITH A SHARP BLADE SO THAT THEY RISE EVENLY. NEIGHBOURS KNOW THE SCHEDULE BY SMELL ALONE: BREAD AT SIX, SWEET ROLLS AT SEVEN AND CINNAMON BUNS JUST BEFORE THE SCHOOL BUS ARRIVES. ON SATURDAYS A LINE FORMS OUTSIDE THE DOOR, AND THE BAKER HANDS A WARM CRUST TO EVERY CHILD WHO WAITS PATIENTLY WITH A PARENT. NOTHING IS WASTED: YESTERDAY'S BREAD BECOMES CRUMBS, PUDDING OR FOOD FOR THE DUCKS IN THE PARK.",
  substitution: 'A RIVER BEGINS AS SNOW HIGH IN THE MOUNTAINS. IN SPRING THE SNOW MELTS INTO SMALL STREAMS THAT JOIN TOGETHER AS THEY RUN DOWNHILL, CARVING A PATH THROUGH ROCK AND FOREST. FARTHER DOWN THE VALLEY THE WATER SLOWS, WIDENS AND CARRIES SAND AND SILT THAT ENRICH THE FIELDS ALONG ITS BANKS. FARMERS HAVE PLANTED WHEAT AND BARLEY THERE FOR GENERATIONS, AND SMALL TOWNS GREW WHERE BRIDGES COULD BE BUILT. BIRDS FOLLOW THE RIVER WHEN THEY MIGRATE, RESTING IN THE REEDS AND MARSHES NEAR THE COAST. AT LAST THE RIVER REACHES THE OCEAN, WHERE FRESH WATER MIXES WITH SALT AND THE LONG JOURNEY FROM THE MOUNTAIN TOP COMES TO AN END.',
})

/** Fixed teaching keys of the built-in samples (teaching values, never real keys). */
export const SAMPLE_KEYS = Object.freeze({ caesar: 7, vigenere: 'HARVEST', substitution: 'FQOGBUKZNWEPIYSALHVXMJDRCT' })

/** Built-in samples: ciphertext and the cipher that produced it. */
export const SAMPLES = Object.freeze({
  caesar: Object.freeze({ cipher: 'caesar', title: 'Caesar sample (lighthouse log)', ciphertext: caesar(PLAINTEXTS.caesar, SAMPLE_KEYS.caesar).output }),
  vigenere: Object.freeze({ cipher: 'vigenere', title: 'Vigenère sample (bakery morning)', ciphertext: vigenere(PLAINTEXTS.vigenere, SAMPLE_KEYS.vigenere).output }),
  substitution: Object.freeze({ cipher: 'substitution', title: 'Substitution sample (river journey)', ciphertext: substitution(PLAINTEXTS.substitution, SAMPLE_KEYS.substitution) }),
})

/** The plaintexts behind the samples (used by tests and challenge authors). */
export const samplePlaintext = name => PLAINTEXTS[name]

const columnsOf = (letters, length) => Array.from({ length }, (_, c) => [...letters].filter((_, i) => i % length === c).join(''))

/** Letters of the ciphertext ordered by count (ties alphabetical), with counts and percentages. */
export function letterTable(text) {
  const { counts, total } = letterCounts(text)
  return [...ALPHABET].map((letter, i) => ({ letter, count: counts[i], percent: total ? (100 * counts[i]) / total : 0, english: ENGLISH[i] }))
}

/**
 * Runs the analysis for one cipher type.
 * @param {string} ciphertext
 * @param {{ cipher?: 'caesar'|'vigenere'|'substitution', ngram?: number, keyLength?: number, mapping?: object }} options
 */
export function analyseCiphertext(ciphertext, { cipher = 'caesar', ngram = 1, keyLength = 0, mapping = {} } = {}) {
  const text = String(ciphertext)
  if (text.length > MAX_CIPHERTEXT) throw new Error(`Analyse at most ${MAX_CIPHERTEXT.toLocaleString('en-US')} characters.`)
  if (![1, 2, 3].includes(ngram)) throw new Error('The n-gram size is 1, 2 or 3.')
  const letters = lettersOnly(text)
  const table = letterTable(text)
  const base = {
    letters: letters.length,
    table,
    ioc: indexOfCoincidence(text),
    chiSquared: chiSquared(text),
    ngrams: ngrams(text, ngram, 10).map(item => ({ ...item, percent: letters.length >= ngram ? (100 * item.count) / (letters.length - ngram + 1) : 0 })),
  }
  if (cipher === 'caesar') {
    const ranked = rankCaesarShifts(text)
    return { ...base, cipher, caesar: { ranked, best: ranked[0] } }
  }
  if (cipher === 'vigenere') {
    if (!Number.isInteger(keyLength) || keyLength < 0 || keyLength > MAX_KEY_LENGTH) throw new Error('The key length is 0 (automatic) or 1-12.')
    const scores = keyLengthScores(text, MAX_KEY_LENGTH)
    const length = keyLength || (letters.length >= 2 ? guessKeyLength(text, MAX_KEY_LENGTH) : 1)
    const crack = crackVigenere(text, length)
    const columns = columnsOf(letters, length)
    return {
      ...base,
      cipher,
      vigenere: {
        scores,
        length,
        automatic: !keyLength,
        key: crack.key,
        plaintext: crack.plaintext,
        columns: crack.columns.map((column, i) => ({ ...column, letters: columns[i].length, ioc: indexOfCoincidence(columns[i]) })),
      },
    }
  }
  if (cipher !== 'substitution') throw new Error('The cipher type is caesar, vigenere or substitution.')
  const suggestion = frequencyRankMapping(text)
  const assumed = normalizeMapping(mapping)
  const order = table.filter(row => row.count).sort((x, y) => y.count - x.count || (x.letter < y.letter ? -1 : 1)).map(row => row.letter)
  const decided = [...letters].filter(letter => assumed[letter]).length
  return {
    ...base,
    cipher,
    substitution: {
      order,
      suggestion,
      assumed,
      partial: applyMapping(text, assumed),
      suggested: applyMapping(text, suggestion),
      decided,
      unknownLetters: order.filter(letter => !assumed[letter]),
    },
  }
}
