import { createCipheriv, createHmac, randomBytes as nodeRandomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { bytesToHex, concatBytes, hexToBytes } from './bytes.js'
import { GAME_MESSAGES, MAX_TRIALS, SCHEMES, addToCounter, advantageInterval, createGame, runGame } from './games.js'

const hex = bytesToHex
/** A fake generator that hands out fixed bytes, so a scheme's randomness can be replayed in OpenSSL. */
const fixed = bytes => ({ bytes: n => { if (n !== bytes.length) throw new Error(`expected a request for ${bytes.length} bytes`); return bytes } })
const openssl = (name, key, iv, data, autoPadding = true) => {
  const cipher = createCipheriv(name, key, iv)
  cipher.setAutoPadding(autoPadding)
  return hex(Buffer.concat([cipher.update(data), cipher.final()]))
}

describe('game schemes agree with OpenSSL', () => {
  it('deterministic = AES-128-ECB and decrypts', () => {
    for (let i = 0; i < 20; i++) {
      const key = new Uint8Array(nodeRandomBytes(16)), message = new Uint8Array(nodeRandomBytes(32))
      const ciphertext = SCHEMES.deterministic.encrypt({ enc: key }, message)
      expect(hex(ciphertext)).toBe(openssl('aes-128-ecb', key, null, message, false))
      expect(hex(SCHEMES.deterministic.decrypt({ enc: key }, ciphertext).plaintext)).toBe(hex(message))
    }
    // The same message under the same key always gives the same ciphertext: the weakness IND-CPA catches.
    const key = new Uint8Array(16)
    expect(hex(SCHEMES.deterministic.encrypt({ enc: key }, GAME_MESSAGES[0]))).toBe(hex(SCHEMES.deterministic.encrypt({ enc: key }, GAME_MESSAGES[0])))
  })
  it('randomized = r ‖ AES-128-CTR with initial counter r (counter wraps like OpenSSL)', () => {
    for (const r of [nodeRandomBytes(16), Buffer.from('ffffffffffffffffffffffffffffffff', 'hex'), Buffer.from('00000000000000000000000000ffffff', 'hex')]) {
      const key = new Uint8Array(nodeRandomBytes(16)), message = new Uint8Array(nodeRandomBytes(45))
      const ciphertext = SCHEMES.randomized.encrypt({ enc: key }, message, fixed(new Uint8Array(r)))
      expect(hex(ciphertext)).toBe(hex(r) + openssl('aes-128-ctr', key, r, message))
      expect(hex(SCHEMES.randomized.decrypt({ enc: key }, ciphertext).plaintext)).toBe(hex(message))
    }
    expect(hex(addToCounter(hexToBytes('00ff'), 1))).toBe('0100')
    expect(hex(addToCounter(hexToBytes('ffff'), 2))).toBe('0001')
  })
  it('ctr-no-mac = nonce ‖ AES-128-CTR with counter block nonce ‖ 00000001', () => {
    const key = new Uint8Array(nodeRandomBytes(16)), nonce = new Uint8Array(nodeRandomBytes(12)), message = new Uint8Array(nodeRandomBytes(40))
    const ciphertext = SCHEMES['ctr-no-mac'].encrypt({ enc: key }, message, fixed(nonce))
    expect(hex(ciphertext)).toBe(hex(nonce) + openssl('aes-128-ctr', key, concatBytes(nonce, Uint8Array.of(0, 0, 0, 1)), message))
    expect(hex(SCHEMES['ctr-no-mac'].decrypt({ enc: key }, ciphertext).plaintext)).toBe(hex(message))
  })
  it('encrypt-then-mac = the same CTR body plus HMAC-SHA-256(nonce ‖ body), and rejects any change', () => {
    const keys = { enc: new Uint8Array(nodeRandomBytes(16)), mac: new Uint8Array(nodeRandomBytes(32)) }
    const nonce = new Uint8Array(nodeRandomBytes(12)), message = GAME_MESSAGES[1]
    const ciphertext = SCHEMES['encrypt-then-mac'].encrypt(keys, message, fixed(nonce))
    const body = openssl('aes-128-ctr', keys.enc, concatBytes(nonce, Uint8Array.of(0, 0, 0, 1)), message)
    const tag = createHmac('sha256', keys.mac).update(Buffer.from(hex(nonce) + body, 'hex')).digest('hex')
    expect(hex(ciphertext)).toBe(hex(nonce) + body + tag)
    expect(hex(SCHEMES['encrypt-then-mac'].decrypt(keys, ciphertext).plaintext)).toBe(hex(message))
    for (const position of [0, 12, 20, ciphertext.length - 1]) {
      const changed = Uint8Array.from(ciphertext)
      changed[position] ^= 1
      expect(SCHEMES['encrypt-then-mac'].decrypt(keys, changed)).toEqual({ ok: false, reason: 'tag mismatch' })
    }
  })
})

describe('advantage interval', () => {
  it('matches the 95% Wilson score interval computed independently (Python)', () => {
    // python3: z = 1.959963984540054; centre ± z·√(p(1−p)/n + z²/4n²), both divided by 1 + z²/n
    const cases = [[50, 100, 0.4038315304, 0.5961684696], [200, 200, 0.9811546736, 1], [0, 200, 0, 0.0188453264], [117, 200, 0.515739149, 0.6510571455]]
    for (const [wins, trials, low, high] of cases) {
      const result = advantageInterval(wins, trials)
      expect(result.low).toBeCloseTo(low, 9)
      expect(result.high).toBeCloseTo(high, 9)
    }
    expect(advantageInterval(50, 100)).toMatchObject({ advantage: 0, advantageLow: 0 })
    expect(advantageInterval(50, 100).advantageHigh).toBeCloseTo(0.1923369392, 9)
    expect(advantageInterval(200, 200).advantage).toBe(1)
    expect(advantageInterval(200, 200).advantageLow).toBeCloseTo(0.9623093472, 9)
    expect(advantageInterval(117, 200).advantageLow).toBeCloseTo(0.031478298, 8)
    expect(() => advantageInterval(3, 2)).toThrow()
  })
})

describe('IND-CPA and IND-CCA games (seed 7, 1,000 trials)', () => {
  const play = (game, scheme, adversary, trials = 1000) => runGame({ game, scheme, adversary, trials, seed: 7 })
  const nearHalf = result => expect(Math.abs(result.winRate - 0.5), `${result.wins}/${result.trials}`).toBeLessThan(0.05)

  it('a deterministic scheme loses every IND-CPA trial to the query-compare adversary', () => {
    const result = play('ind-cpa', 'deterministic', 'query-compare')
    expect(result.wins).toBe(1000)
    expect(result.advantage).toBe(1)
    expect(result.advantageLow).toBeGreaterThan(0.99)
  })
  it('randomized schemes leave query-compare and guessing at about one half', () => {
    for (const scheme of ['randomized', 'ctr-no-mac', 'encrypt-then-mac']) nearHalf(play('ind-cpa', scheme, 'query-compare'))
    for (const scheme of Object.keys(SCHEMES)) nearHalf(play('ind-cpa', scheme, 'guess'))
    const result = play('ind-cpa', 'randomized', 'query-compare')
    expect(result.advantageLow).toBe(0)
  })
  it('bit flipping needs a decryption oracle: no advantage in IND-CPA', () => {
    const result = play('ind-cpa', 'ctr-no-mac', 'bit-flip')
    nearHalf(result)
    expect(result.decryption).toEqual({ refused: 0, rejected: 0, answered: 0 })
    expect(result.transcripts[0].queries[0].status).toMatch(/no decryption oracle/)
  })
  it('CTR without a MAC is malleable: the bit-flip adversary wins every IND-CCA trial', () => {
    for (const scheme of ['ctr-no-mac', 'randomized']) {
      const result = play('ind-cca', scheme, 'bit-flip')
      expect(result.wins, scheme).toBe(1000)
      expect(result.decryption).toEqual({ refused: 1000, rejected: 0, answered: 1000 })
    }
  })
  it('encrypt-then-MAC rejects every modified ciphertext, so bit flipping falls back to guessing', () => {
    const result = play('ind-cca', 'encrypt-then-mac', 'bit-flip')
    nearHalf(result)
    expect(result.decryption).toEqual({ refused: 1000, rejected: 1000, answered: 0 })
  })
  it('ECB decrypts a flipped block to unrelated bytes, so bit flipping gains nothing there', () => {
    nearHalf(play('ind-cca', 'deterministic', 'bit-flip'))
  })
  it('the decryption oracle refuses the challenge ciphertext itself', () => {
    const trial = createGame({ game: 'ind-cca', scheme: 'encrypt-then-mac', adversary: 'bit-flip', seed: 3 }).play(0)
    expect(trial.queries[0]).toMatchObject({ oracle: 'Dec', status: 'refused: this is the challenge ciphertext' })
    expect(trial.queries[0].input).toBe(trial.challenge)
  })
  it('replays exactly from the seed, keeps the first transcripts and bounds the work', () => {
    const a = runGame({ game: 'ind-cca', scheme: 'randomized', adversary: 'guess', trials: 50, seed: 11 })
    const b = runGame({ game: 'ind-cca', scheme: 'randomized', adversary: 'guess', trials: 50, seed: 11 })
    expect(a.wins).toBe(b.wins)
    expect(a.transcripts).toEqual(b.transcripts)
    expect(a.transcripts).toHaveLength(5)
    expect(a.transcripts[0]).toMatchObject({ index: 0, m0: hex(GAME_MESSAGES[0]), m1: hex(GAME_MESSAGES[1]) })
    // The challenger's bits do not depend on the adversary.
    expect(runGame({ game: 'ind-cpa', scheme: 'deterministic', adversary: 'bit-flip', trials: 20, seed: 11 }).transcripts.map(t => t.b))
      .toEqual(runGame({ game: 'ind-cpa', scheme: 'deterministic', adversary: 'query-compare', trials: 20, seed: 11 }).transcripts.map(t => t.b))
    expect(() => runGame({ game: 'ind-cpa', scheme: 'deterministic', adversary: 'guess', trials: MAX_TRIALS + 1 })).toThrow()
    expect(() => createGame({ game: 'ind-xyz', scheme: 'deterministic', adversary: 'guess' })).toThrow()
  })
})
