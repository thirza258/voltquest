import { describe, expect, it } from 'vitest'
import { PROTOCOLS, aenc, agent, derivable, honestRun, initialKnowledge, modelFiles, nonce, searchAttack, show, tuple } from './protocol.js'

const line = row => `${row.from} → ${row.to} : ${row.message}`

describe('terms and attacker deduction', () => {
  it('writes messages in textbook notation and lets I build only what it can', () => {
    expect(show(aenc('B', tuple(nonce('Na'), agent('A'))))).toBe('{Na, A}pk(B)')
    const know = initialKnowledge()
    expect(derivable(know, aenc('B', tuple(nonce('Ni'), agent('A'))))).toBe(true)
    expect(derivable(know, aenc('B', tuple(nonce('Na'), agent('A'))))).toBe(false)
  })
  it('runs every protocol as intended when nobody interferes', () => {
    for (const id of Object.keys(PROTOCOLS)) {
      const run = honestRun(id)
      expect(run.finished, id).toBe(true)
      expect(run.violations, id).toEqual([])
      expect(run.rows.every(row => row.how === 'delivered'), id).toBe(true)
      expect(run.rows.map(row => `${row.from[0]} → ${row.to[0]} : ${row.message}`), id).toEqual(PROTOCOLS[id].notation.map(text => text.replace(/Nb\b/, id.endsWith('nonce') ? 'Nb1' : 'Nb')))
    }
  })
})

describe('bounded Dolev-Yao search', () => {
  it("finds Lowe's 1995 man-in-the-middle attack on Needham-Schroeder public key", async () => {
    const result = await searchAttack('nspk', { maxDepth: 8 })
    expect(result.found).toBe(true)
    expect(result.depth).toBe(6)
    // Lowe, "An attack on the Needham-Schroeder public-key authentication protocol" (IPL 56, 1995):
    // 1.3 A → I: {Na, A}PK(I); 2.3 I(A) → B: {Na, A}PK(B); 2.6 B → I(A): {Na, Nb}PK(A);
    // 1.6 I → A: {Na, Nb}PK(A); 1.7 A → I: {Nb}PK(I); 2.7 I(A) → B: {Nb}PK(B).
    expect(result.rows.map(line)).toEqual([
      'A → I : {Na, A}pk(I)',
      'I(A) → B : {Na, A}pk(B)',
      'B → I(A) : {Na, Nb}pk(A)',
      'I → A : {Na, Nb}pk(A)',
      'A → I : {Nb}pk(I)',
      'I(A) → B : {Nb}pk(B)',
    ])
    expect(result.rows[0].learned).toEqual(['Na'])
    expect(result.rows[4].learned).toEqual(['Nb'])
    expect(result.violations.map(item => item.kind).sort()).toEqual(['agreement', 'secrecy', 'secrecy'])
    expect(result.violations.find(item => item.kind === 'agreement').text).toMatch(/B completed a session it believes is with A .* A was running the protocol with I/)
    expect(result.knowledge).toContain('Nb')
  })
  it('needs six events: a depth bound of 4 or 5 misses the attack without exhausting the scenario', async () => {
    for (const maxDepth of [4, 5]) {
      const result = await searchAttack('nspk', { maxDepth })
      expect(result.found).toBe(false)
      expect(result.exhausted).toBe(false)
      expect(result.truncated).toBe(false)
    }
  })
  it('finds no attack on Needham-Schroeder-Lowe and exhausts the bounded scenario', async () => {
    for (const maxDepth of [6, 8, 10]) {
      const result = await searchAttack('nsl', { maxDepth })
      expect(result.found).toBe(false)
      expect(result.exhausted).toBe(true)
      expect(result.truncated).toBe(false)
      expect(result.states).toBeLessThan(1000)
    }
  })
  it('finds a replay on challenge-response without a nonce and none with a fresh nonce', async () => {
    const replay = await searchAttack('challenge-response', { maxDepth: 8 })
    expect(replay.found).toBe(true)
    expect(replay.violations.map(item => item.kind)).toEqual(['injective-agreement'])
    expect(replay.rows.at(-1)).toMatchObject({ from: 'I(A)', to: 'B2', how: 'replayed', message: 'MAC[k(A,B)](A, "hello")' })
    const fresh = await searchAttack('challenge-response-nonce', { maxDepth: 10 })
    expect(fresh.found).toBe(false)
    expect(fresh.exhausted).toBe(true)
  })
  it('stops at the state cap and reports the search as truncated', async () => {
    const result = await searchAttack('nspk', { maxDepth: 8, maxStates: 20 })
    expect(result).toMatchObject({ found: false, truncated: true, exhausted: false })
    await expect(searchAttack('nspk', { maxDepth: 40 })).rejects.toThrow()
    await expect(searchAttack('kerberos')).rejects.toThrow()
  })
})

describe('Tamarin and ProVerif model files', () => {
  const balanced = text => {
    let depth = 0
    for (const ch of text.replace(/\(\*[\s\S]*?\*\)/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')) {
      if ('({['.includes(ch)) depth++
      if (')}]'.includes(ch)) depth--
      if (depth < 0) return false
    }
    return depth === 0
  }
  it('differ exactly in the responder name of message 2', () => {
    const [nspkTamarin, nspkProverif] = modelFiles('nspk')
    const [nslTamarin, nslProverif] = modelFiles('nsl')
    expect(nspkTamarin.filename).toBe('nspk.spthy')
    expect(nslProverif.filename).toBe('nsl.pv')
    expect(nspkTamarin.text).toContain("m2 = aenc{'2', ni, ~nr}pkI")
    expect(nslTamarin.text).toContain("m2 = aenc{'2', ni, ~nr, $R}pkI")
    expect(nspkProverif.text).toContain('out(c, aenc((NY, Nb), pkY));')
    expect(nslProverif.text).toContain('out(c, aenc((NY, Nb, xB), pkY));')
    expect(nslProverif.text).toContain('let (=Na, NX: nonce, =hostX) = adec(m, skxA) in')
    for (const file of [nspkTamarin, nspkProverif, nslTamarin, nslProverif]) {
      expect(balanced(file.text), file.filename).toBe(true)
      expect(file.text).toMatch(/does not run this file/)
    }
    expect(nspkTamarin.text.trim().endsWith('end')).toBe(true)
    expect(modelFiles('challenge-response')).toEqual([])
  })
})
