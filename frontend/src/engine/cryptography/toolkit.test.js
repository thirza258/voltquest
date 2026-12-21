import { createHash, randomBytes as nodeRandomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { LETTER_REJECT_FROM, caesarShift, frequencyAttack, randomLetters, runPipeline, securityLimitations, tamperCiphertext, toolkitCipher } from './toolkit.js'

// Tags are checked against Node's OpenSSL SHA-256; ciphertexts against a Python re-implementation and
// the course 8 text (DVYXWDOV 100 RY EJSGC, tag 3a6ac6ca…).
const openssl = text => createHash('sha256').update(text, 'utf8').digest('hex')

/** A byte source that counts down 255, 254, …, 0 and wraps: every byte value once per 256 draws. */
function countdown() {
  let next = 255
  return length => Uint8Array.from({ length }, () => {
    const value = next
    next = (next + 255) % 256
    return value
  })
}

describe('randomLetters', () => {
  it('rejects bytes 234-255, so each letter has exactly 9 of the 234 accepted byte values', () => {
    const { letters, drawn, rejected } = randomLetters(234, countdown())
    expect(drawn).toBe(256)
    expect(rejected).toBe(256 - LETTER_REJECT_FROM)
    const counts = Object.values([...letters].reduce((map, letter) => ({ ...map, [letter]: (map[letter] ?? 0) + 1 }), {}))
    expect(counts).toHaveLength(26)
    expect(new Set(counts)).toEqual(new Set([9]))
    // With plain `byte mod 26` the 22 values 234-255 would add a 10th occurrence to A-V.
    expect(234 % 26).toBe(0)
  })
  it('draws uppercase letters from a real CSPRNG and bounds its input', () => {
    const { letters } = randomLetters(64, length => new Uint8Array(nodeRandomBytes(length)))
    expect(letters).toMatch(/^[A-Z]{64}$/)
    expect(() => randomLetters(0, nodeRandomBytes)).toThrow()
    expect(() => randomLetters(5, length => new Uint8Array(length).fill(250))).toThrow(/rejected/)
  })
})

describe('toolkit pipeline', () => {
  it('encrypts like the Python reference and tags with SHA-256', async () => {
    expect(toolkitCipher('TRANSFER 100 TO ALICE', 'vigenere', 'KEY')).toBe('DVYXWDOV 100 RY EJSGC')
    expect(toolkitCipher('TRANSFER 100 TO ALICE', 'caesar', 'KEY')).toBe('DBKXCPOB 100 DY KVSMO')
    expect(caesarShift('key')).toBe(10)
    const run = await runPipeline({ message: 'TRANSFER 100 TO ALICE', cipher: 'vigenere', key: 'KEY', attacker: 'none' }, openssl)
    expect(run.tag).toBe('3a6ac6ca1fcd5e6efe33aad95c41b9c15f8b62dce238a023a6dd07df9be0fd4f')
    expect(run).toMatchObject({ accepted: true, forged: false, delivered: 'TRANSFER 100 TO ALICE', plaintextVisible: true })
    expect(run.accidental.detected).toBe(true)
    expect(run.accidental.digest).toBe(openssl(run.accidental.text))
  })

  it('detects a modified ciphertext but accepts one whose hash was recomputed', async () => {
    const modified = await runPipeline({ message: 'TRANSFER 100 TO ALICE', cipher: 'vigenere', key: 'KEY', attacker: 'modify' }, openssl)
    expect(modified.received).toBe('DVYXWDOV 900 RY EJSGC')
    expect(modified.receivedTag).toBe(modified.tag)
    expect(modified.recomputed).toBe(openssl('DVYXWDOV 900 RY EJSGC'))
    expect(modified.accepted).toBe(false)
    const rehashed = await runPipeline({ message: 'TRANSFER 100 TO ALICE', cipher: 'vigenere', key: 'KEY', attacker: 'modify-and-rehash' }, openssl)
    expect(rehashed.receivedTag).toBe(openssl('DVYXWDOV 900 RY EJSGC'))
    expect(rehashed).toMatchObject({ accepted: true, forged: true, delivered: 'TRANSFER 900 TO ALICE' })
    const limitations = securityLimitations(rehashed)
    expect(limitations[0]).toMatchObject({ limitation: 'The integrity tag has no key', tone: 'bad' })
    expect(limitations.map(row => row.limitation)).toEqual(expect.arrayContaining(['Digits and punctuation are not encrypted', 'The key repeats', 'Deterministic encryption', 'Human-chosen key']))
    expect(securityLimitations(rehashed, { keyGenerated: true }).map(row => row.limitation)).toContain('Key distribution')
    await expect(runPipeline({ message: 'X', cipher: 'caesar', key: 'K', attacker: 'mitm' }, openssl)).rejects.toThrow()
  })

  it('tampers with letters when there are no digits', () => {
    expect(tamperCiphertext('Abc 7 x')).toMatchObject({ text: 'Abc 9 x', kind: 'number' })
    expect(tamperCiphertext('PAY 999')).toMatchObject({ text: 'PAY 899', kind: 'number' })
    expect(tamperCiphertext('zebra')).toMatchObject({ text: 'aebra', kind: 'letter' })
    expect(tamperCiphertext('...')).toMatchObject({ text: '...!', kind: 'append' })
  })

  it('runs the frequency attack honestly on short and long ciphertexts', () => {
    const caesar = frequencyAttack('DBKXCPOB 100 DY KVSMO', 'caesar', 'TRANSFER 100 TO ALICE')
    expect(caesar).toMatchObject({ method: 'caesar', letters: 15, shift: 10, success: true, rankOfTruth: 1 })
    const vigenere = frequencyAttack('DVYXWDOV 100 RY EJSGC', 'vigenere', 'TRANSFER 100 TO ALICE')
    expect(vigenere.success).toBe(false)
    expect(caesarShift('A')).toBe(0)
    expect(() => toolkitCipher('ABC', 'enigma', 'K')).toThrow()
  })
})
