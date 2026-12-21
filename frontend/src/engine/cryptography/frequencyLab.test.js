import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { SAMPLES, SAMPLE_KEYS, analyseCiphertext, checkSubstitutionKey, letterTable, samplePlaintext, substitution } from './frequencyLab.js'

// Expected values were computed independently in Python 3.14 (plain re-implementations of Caesar,
// Vigenère, substitution, IoC and χ² with the Lewand English table), not with this module.
const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex')

const PYTHON = {
  ciphertextSha256: {
    caesar: 'b16607826e9f540ad1f81a67e98766c09f5cb9257f535874ab51be4ebc5b13a9',
    vigenere: '97026b727d32165fe9a2b2e4e2ec783ec87024babcabc9357e1b229cd5b77f4e',
    substitution: '960d6959c13fcbbc65d9157fc95104ac02d69640330b3d9bdb8f3a5f1d89fd40',
  },
  plaintextSha256: {
    caesar: '9d835ce1477a6177e02d210ac2ed00eac26e104818f1df66ad6f8c5af8b3c014',
    vigenere: 'ca6513044f4a54a493aeaf8dfa4055ccd4ccba81ae58e5821027e04affd2ac63',
    substitution: '91ef610b77ec51e5651583b0167eae4e02c2025eb91ab9f49119c7eab9f289bb',
  },
  letters: { caesar: 504, vigenere: 499, substitution: 498 },
  ioc: { caesar: 0.0715, vigenere: 0.042519, substitution: 0.068475 },
  chi: { caesar: 5675.8013, vigenere: 2355.6579, substitution: 7482.2901 },
  vigenereKeyLengthIoc: [0.042519, 0.042616, 0.042853, 0.042267, 0.043584, 0.041659, 0.064254, 0.040346, 0.040674, 0.044983, 0.043051, 0.042939],
  inverseSubstitutionKey: 'PEYWKADRMVGQUICLBXOZFSJTNH',
}

// The course 4 challenge text (content/cryptography.json); Python: 341 letters, K 48, I 43, IoC 0.07309, IWK 14.
const CHALLENGE = 'IWK ZGN GUQWIWZYJK ZO QYGG UJGBON WBJ OZI QYUNKN B JWUL EZS VBOX XKBSJ, RYI IWK PKKLKS JIUGG AGUVRJ IWK JIBUSJ KHKSX KHKOUOQ IZ TUON IWK AGZAP, AGKBO IWK QSKBI GKOJ BON TSUIK B JWZSI OZIK UO IWK GZQRZZP. VZJI OZIKJ NKJASURK IWK TKBIWKS, IWK RUSNJ BON IWK RZBIJ IWBI LBJJ UO IWK NUJIBOAK. ZOK OZIK UJ NUEEKSKOI. UI JBXJ IWBI IWK PKX IZ IWK GZTKS NZZS UJ WUNNKO YONKS IWK IWUSN JIKL, BON IWBI ZOGX B LBIUKOI SKBNKS TUGG KHKS EUON UI.'

describe('frequency lab samples', () => {
  it('are the Python-computed encryptions of original 400-800 letter plaintexts', () => {
    for (const name of ['caesar', 'vigenere', 'substitution']) {
      expect(sha256(SAMPLES[name].ciphertext), name).toBe(PYTHON.ciphertextSha256[name])
      expect(sha256(samplePlaintext(name)), name).toBe(PYTHON.plaintextSha256[name])
      const letters = samplePlaintext(name).replace(/[^A-Z]/g, '').length
      expect(letters).toBe(PYTHON.letters[name])
      expect(letters).toBeGreaterThanOrEqual(400)
      expect(letters).toBeLessThanOrEqual(800)
    }
    expect(SAMPLES.caesar.ciphertext.startsWith('AOL VSK SPNOAOVBZL VU AOL UVYAOLYU')).toBe(true)
    expect(SAMPLE_KEYS).toEqual({ caesar: 7, vigenere: 'HARVEST', substitution: 'FQOGBUKZNWEPIYSALHVXMJDRCT' })
  })

  it('substitution keeps case and non-letters and inverts (Python reference)', () => {
    expect(substitution('Hello, World! 42 zebras.', SAMPLE_KEYS.substitution)).toBe('Zbpps, Dshpg! 42 tbqhfv.')
    expect(substitution('Zbpps, Dshpg! 42 tbqhfv.', SAMPLE_KEYS.substitution, 'decrypt')).toBe('Hello, World! 42 zebras.')
    expect(() => checkSubstitutionKey('ABC')).toThrow(/26 letters/)
    expect(() => checkSubstitutionKey('A'.repeat(26))).toThrow(/exactly once/)
  })
})

describe('analyseCiphertext', () => {
  it('matches the Python letter statistics of every sample', () => {
    for (const name of ['caesar', 'vigenere', 'substitution']) {
      const analysis = analyseCiphertext(SAMPLES[name].ciphertext, { cipher: name })
      expect(analysis.letters).toBe(PYTHON.letters[name])
      expect(analysis.ioc).toBeCloseTo(PYTHON.ioc[name], 6)
      expect(analysis.chiSquared).toBeCloseTo(PYTHON.chi[name], 3)
      expect(letterTable(SAMPLES[name].ciphertext).reduce((sum, row) => sum + row.count, 0)).toBe(PYTHON.letters[name])
    }
    expect(analyseCiphertext(SAMPLES.caesar.ciphertext, { ngram: 3 }).ngrams[0]).toMatchObject({ gram: 'AOL', count: 19 })
    expect(analyseCiphertext(SAMPLES.caesar.ciphertext, { ngram: 2 }).ngrams[0]).toMatchObject({ gram: 'AO', count: 23 })
    expect(analyseCiphertext(SAMPLES.substitution.ciphertext, { ngram: 3 }).ngrams[0]).toMatchObject({ gram: 'XZB', count: 17 })
  })

  it('breaks the Caesar and Vigenère samples with their fixed keys', () => {
    const caesar = analyseCiphertext(SAMPLES.caesar.ciphertext, { cipher: 'caesar' }).caesar
    expect(caesar.best.shift).toBe(7)
    expect(caesar.ranked).toHaveLength(26)
    expect(sha256(caesar.best.plaintext)).toBe(PYTHON.plaintextSha256.caesar)
    const vigenere = analyseCiphertext(SAMPLES.vigenere.ciphertext, { cipher: 'vigenere', keyLength: 0 }).vigenere
    expect(vigenere.scores.map(score => Number(score.ioc.toFixed(6)))).toEqual(PYTHON.vigenereKeyLengthIoc)
    expect(vigenere).toMatchObject({ length: 7, automatic: true, key: 'HARVEST' })
    expect(sha256(vigenere.plaintext)).toBe(PYTHON.plaintextSha256.vigenere)
    expect(analyseCiphertext(SAMPLES.vigenere.ciphertext, { cipher: 'vigenere', keyLength: 5 }).vigenere).toMatchObject({ length: 5, automatic: false })
  })

  it('applies substitution assumptions and shows unknown letters as ·', () => {
    const inverse = Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((cipher, i) => [cipher, PYTHON.inverseSubstitutionKey[i]]))
    const full = analyseCiphertext(SAMPLES.substitution.ciphertext, { cipher: 'substitution', mapping: inverse }).substitution
    expect(sha256(full.partial)).toBe(PYTHON.plaintextSha256.substitution)
    expect(full.decided).toBe(498)
    const partial = analyseCiphertext(CHALLENGE, { cipher: 'substitution', ngram: 3, mapping: { I: 'T', w: 'h', K: 'E', Q: '1' } })
    expect(partial.letters).toBe(341)
    expect(partial.ioc).toBeCloseTo(0.07309, 5)
    expect(partial.ngrams[0]).toMatchObject({ gram: 'IWK', count: 14 })
    expect(partial.substitution.order.slice(0, 2)).toEqual(['K', 'I'])
    expect(partial.table.find(row => row.letter === 'K').count).toBe(48)
    expect(partial.substitution.assumed).toEqual({ I: 'T', W: 'H', K: 'E' })
    expect(partial.substitution.partial.startsWith('THE ··· ···HTH···E')).toBe(true)
    expect(partial.substitution.suggestion.K).toBe('E')
  })

  it('rejects oversized input and invalid options', () => {
    expect(() => analyseCiphertext('A'.repeat(5001))).toThrow(/5,000/)
    expect(() => analyseCiphertext('ABC', { ngram: 4 })).toThrow(/n-gram/)
    expect(() => analyseCiphertext('ABC', { cipher: 'vigenere', keyLength: 13 })).toThrow(/key length/)
    expect(() => analyseCiphertext('ABC', { cipher: 'enigma' })).toThrow(/cipher type/)
  })
})
