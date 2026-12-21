/**
 * Bounded Dolev–Yao protocol search (tool `protocol-analysis`, course 31).
 *
 * Model: symbolic, typed messages; perfect cryptography (no ciphertext is opened without the private
 * key, no MAC is computed without the key). The attacker I controls the network: it reads every
 * message, blocks, replays and redirects them, and builds new ones from what it knows. I is also a
 * legitimate but dishonest agent with its own key pair, so honest agents may start sessions with it.
 *
 * A scenario is a fixed set of role instances (threads, "two sessions"). One search step is one event:
 * an honest thread sends its next message, or receives a message the attacker offers; for a receive,
 * only messages that match the expected pattern and that the attacker can produce are enumerated.
 * Breadth-first search finds a shortest attack. Agreement claims are checked when a thread finishes,
 * secrecy claims in every later state. The search is bounded by depth (events) and by MAX_STATES, so
 * "no attack found" holds for this bound only and is never a proof; type-flaw attacks are outside the
 * typed model.
 */

export const MAX_STATES = 200_000
const HONEST = new Set(['A', 'B'])

// ---------------------------------------------------------------------------------------------
// Terms.

export const agent = v => ({ t: 'agent', v })
export const nonce = v => ({ t: 'nonce', v })
export const constant = v => ({ t: 'const', v })
export const publicKey = v => ({ t: 'pk', v })
export const privateKeyOf = v => ({ t: 'sk', v })
export const sharedKey = (a, b) => ({ t: 'key', v: [a, b].sort().join(',') })
export const tuple = (...items) => ({ t: 'tup', items })
/** {body}pk(to): public-key encryption for agent `to`. */
export const aenc = (to, body) => ({ t: 'aenc', to, body })
/** MAC of `body` under the shared key `key`. */
export const mac = (key, body) => ({ t: 'mac', key, body })
const variable = (name, type, exclude = []) => ({ t: 'var', name, type, exclude })

/** Canonical text of a term: equal terms have equal keys. */
export function termKey(term) {
  switch (term.t) {
    case 'tup': return `<${term.items.map(termKey).join(',')}>`
    case 'aenc': return `{${termKey(term.body)}}pk:${term.to}`
    case 'mac': return `mac(${termKey(term.key)};${termKey(term.body)})`
    case 'var': return `?${term.name}`
    default: return `${term.t}:${term.v}`
  }
}

/** Textbook notation: {Na, A}pk(B), MAC[k(A,B)](A, Nb). */
export function show(term, top = true) {
  switch (term.t) {
    case 'tup': return top ? term.items.map(item => show(item, false)).join(', ') : `⟨${term.items.map(item => show(item, false)).join(', ')}⟩`
    case 'aenc': return `{${show(term.body)}}pk(${term.to})`
    case 'mac': return `MAC[${show(term.key)}](${show(term.body)})`
    case 'pk': return `pk(${term.v})`
    case 'sk': return `sk(${term.v})`
    case 'key': return `k(${term.v})`
    case 'const': return `"${term.v}"`
    default: return term.v
  }
}

// ---------------------------------------------------------------------------------------------
// Protocols: roles as threads with send/receive steps, running signals and end claims.

function needhamSchroeder(lowe) {
  const initiator = {
    name: 'A', agent: 'A', role: 'initiator', peers: ['B', 'I'],
    fresh: { na: nonce('Na') },
    steps: [
      { send: s => aenc(s.peer.v, tuple(s.na, agent('A'))), to: s => s.peer.v },
      { recv: s => aenc('A', lowe ? tuple(s.na, variable('nr', 'nonce'), s.peer) : tuple(s.na, variable('nr', 'nonce'))), from: s => s.peer.v },
      { send: s => aenc(s.peer.v, s.nr), to: s => s.peer.v, running: s => ({ claimant: s.peer.v, runner: 'A', tag: 'responder', data: [s.na, s.nr] }) },
    ],
    commit: s => (HONEST.has(s.peer.v) ? { claimant: 'A', peer: s.peer.v, tag: 'initiator', data: [s.na, s.nr] } : null),
    secrets: s => (HONEST.has(s.peer.v) ? [s.na, s.nr] : []),
  }
  const responder = {
    name: 'B', agent: 'B', role: 'responder',
    fresh: { nb: nonce('Nb') },
    steps: [
      { recv: () => aenc('B', tuple(variable('ni', 'nonce'), variable('x', 'agent', ['B']))), from: s => s.x.v },
      { send: s => aenc(s.x.v, lowe ? tuple(s.ni, s.nb, agent('B')) : tuple(s.ni, s.nb)), to: s => s.x.v, running: s => ({ claimant: s.x.v, runner: 'B', tag: 'initiator', data: [s.ni, s.nb] }) },
      { recv: s => aenc('B', s.nb), from: s => s.x.v },
    ],
    commit: s => (HONEST.has(s.x.v) ? { claimant: 'B', peer: s.x.v, tag: 'responder', data: [s.ni, s.nb] } : null),
    secrets: s => (HONEST.has(s.x.v) ? [s.nb, s.ni] : []),
  }
  return [initiator, responder]
}

function challengeResponse(withNonce) {
  const kab = sharedKey('A', 'B')
  const prover = {
    name: 'A', agent: 'A', role: 'prover',
    fresh: {},
    steps: [
      { recv: () => tuple(agent('B'), variable('c', 'challenge')), from: () => 'B' },
      { send: s => mac(kab, tuple(agent('A'), s.c)), to: () => 'B', running: s => ({ claimant: 'B', runner: 'A', tag: 'verifier', data: [s.c] }) },
    ],
    commit: () => null,
    secrets: () => [],
  }
  const verifier = session => ({
    name: `B${session}`, agent: 'B', role: 'verifier', session,
    fresh: { c: withNonce ? nonce(`Nb${session}`) : constant('hello') },
    steps: [
      { send: s => tuple(agent('B'), s.c), to: () => 'A' },
      { recv: s => mac(kab, tuple(agent('A'), s.c)), from: () => 'A' },
    ],
    commit: s => ({ claimant: 'B', peer: 'A', tag: 'verifier', data: [s.c] }),
    secrets: () => [],
  })
  return [prover, verifier(1), verifier(2)]
}

export const PROTOCOLS = Object.freeze({
  nspk: {
    id: 'nspk', title: 'Needham–Schroeder public key (1978)',
    notation: ['A → B : {Na, A}pk(B)', 'B → A : {Na, Nb}pk(A)', 'A → B : {Nb}pk(B)'],
    scenario: 'Two sessions: A runs one session as initiator with a partner of its choice (B, or I, a dishonest insider with its own key pair); B runs one session as responder with whoever the first message names.',
    goals: ['Each side agrees with its honest partner on who they are and on both nonces (injective agreement).', 'Na and Nb stay secret when both partners are honest.'],
    threads: needhamSchroeder(false), honest: [0, 1],
  },
  nsl: {
    id: 'nsl', title: 'Needham–Schroeder–Lowe (1995)',
    notation: ['A → B : {Na, A}pk(B)', 'B → A : {Na, Nb, B}pk(A)', 'A → B : {Nb}pk(B)'],
    scenario: 'The same two sessions as NSPK. Message 2 now names the responder B, and A checks that name against the partner it chose.',
    goals: ['Each side agrees with its honest partner on who they are and on both nonces (injective agreement).', 'Na and Nb stay secret when both partners are honest.'],
    threads: needhamSchroeder(true), honest: [0, 1],
  },
  'challenge-response': {
    id: 'challenge-response', title: 'Challenge–response without a nonce',
    notation: ['B → A : B, "hello"', 'A → B : MAC[k(A,B)](A, "hello")'],
    scenario: 'B runs two verifier sessions with A; A, who shares the key k(A,B) with B, answers one challenge. The challenge is the same constant every time.',
    goals: ['Every session in which B accepts A matches a distinct answer from A (injective agreement).'],
    threads: challengeResponse(false), honest: [0, 1],
  },
  'challenge-response-nonce': {
    id: 'challenge-response-nonce', title: 'Challenge–response with a fresh nonce',
    notation: ['B → A : B, Nb', 'A → B : MAC[k(A,B)](A, Nb)'],
    scenario: 'B runs two verifier sessions with A, each with a fresh nonce (Nb1, Nb2); A answers one challenge.',
    goals: ['Every session in which B accepts A matches a distinct answer from A (injective agreement).'],
    threads: challengeResponse(true), honest: [0, 1],
  },
})

// ---------------------------------------------------------------------------------------------
// Attacker knowledge.

/** Adds terms and closes the set under analysis: split tuples, decrypt {m}pk(X) when sk(X) is known. */
function addKnowledge(know, terms) {
  const next = new Map(know)
  const queue = [...terms]
  while (queue.length) {
    const term = queue.pop()
    const key = termKey(term)
    if (next.has(key)) continue
    next.set(key, term)
    if (term.t === 'tup') queue.push(...term.items)
    if (term.t === 'aenc' && next.has(termKey(privateKeyOf(term.to)))) queue.push(term.body)
  }
  return next
}

/** What I knows at the start: names, public keys, its own private key, its nonce, public constants. */
export const initialKnowledge = () => addKnowledge(new Map(), [agent('A'), agent('B'), agent('I'), publicKey('A'), publicKey('B'), publicKey('I'), privateKeyOf('I'), nonce('Ni'), constant('hello'), sharedKey('A', 'I'), sharedKey('B', 'I')])

/** Whether the attacker can produce `term` (known, public, or composed from what it can produce). */
export function derivable(know, term) {
  if (know.has(termKey(term))) return true
  switch (term.t) {
    case 'agent': case 'const': case 'pk': return true
    case 'tup': return term.items.every(item => derivable(know, item))
    case 'aenc': return derivable(know, term.body)
    case 'mac': return derivable(know, term.key) && derivable(know, term.body)
    default: return false
  }
}

function typeMatches(pattern, term) {
  if (pattern.type === 'agent') return term.t === 'agent' && !pattern.exclude.includes(term.v)
  if (pattern.type === 'nonce') return term.t === 'nonce'
  return term.t === 'nonce' || term.t === 'const'
}

/** Matches a pattern against a concrete term; returns the extended bindings or null. */
function match(pattern, term, sigma) {
  if (pattern.t === 'var') {
    if (sigma[pattern.name]) return termKey(sigma[pattern.name]) === termKey(term) ? sigma : null
    return typeMatches(pattern, term) ? { ...sigma, [pattern.name]: term } : null
  }
  if (pattern.t !== term.t) return null
  if (pattern.t === 'tup') {
    if (pattern.items.length !== term.items.length) return null
    let current = sigma
    for (let i = 0; i < pattern.items.length && current; i++) current = match(pattern.items[i], term.items[i], current)
    return current
  }
  if (pattern.t === 'aenc') return pattern.to === term.to ? match(pattern.body, term.body, sigma) : null
  if (pattern.t === 'mac') return termKey(pattern.key) === termKey(term.key) ? match(pattern.body, term.body, sigma) : null
  return termKey(pattern) === termKey(term) ? sigma : null
}

/** Every message matching `pattern` that the attacker can send: composed ones and known ones. */
function candidates(pattern, sigma, know, atoms) {
  if (pattern.t === 'var') return atoms.filter(atom => typeMatches(pattern, atom)).map(atom => [atom, { ...sigma, [pattern.name]: atom }])
  if (pattern.t === 'tup') {
    let partial = [[[], sigma]]
    for (const item of pattern.items) {
      const next = []
      for (const [terms, current] of partial) for (const [term, extended] of candidates(item, current, know, atoms)) next.push([[...terms, term], extended])
      partial = next
    }
    return partial.map(([terms, current]) => [tuple(...terms), current])
  }
  if (pattern.t === 'aenc' || pattern.t === 'mac') {
    const out = new Map()
    if (pattern.t === 'aenc' || derivable(know, pattern.key)) {
      for (const [body, extended] of candidates(pattern.body, sigma, know, atoms)) {
        const term = pattern.t === 'aenc' ? aenc(pattern.to, body) : mac(pattern.key, body)
        out.set(termKey(term), [term, extended])
      }
    }
    for (const known of know.values()) {
      if (known.t !== pattern.t) continue
      const extended = match(pattern, known, sigma)
      if (extended) out.set(termKey(known), [known, extended])
    }
    return [...out.values()]
  }
  return derivable(know, pattern) ? [[pattern, sigma]] : []
}

const atomsOf = know => [...know.values()].filter(term => term.t === 'agent' || term.t === 'nonce' || term.t === 'const')

// ---------------------------------------------------------------------------------------------
// States, transitions and claims.

function initialState(protocol) {
  return { threads: protocol.threads.map(spec => ({ pc: 0, sigma: { ...spec.fresh } })), know: initialKnowledge(), events: [], log: [] }
}

function stateKey(state) {
  const threads = state.threads.map(thread => `${thread.pc}|${Object.keys(thread.sigma).sort().map(name => `${name}=${termKey(thread.sigma[name])}`).join(';')}`).join('#')
  return `${threads}@${[...state.know.keys()].sort().join(' ')}`
}

const newAtoms = (before, after) => [...after.values()].filter(term => (term.t === 'nonce' || term.t === 'const') && !before.has(termKey(term))).map(term => term.v)

const PRIORITY = { send: 0, delivered: 1, relayed: 2, replayed: 2, forged: 3 }

/** Successor states, honest steps first, so the search reports the most readable shortest trace. */
function* successors(protocol, state) {
  const children = [...expand(protocol, state)]
  const rank = child => PRIORITY[child.events[child.events.length - 1].kind === 'send' ? 'send' : child.events[child.events.length - 1].how]
  yield* children.map((child, order) => ({ child, order })).sort((a, b) => rank(a.child) - rank(b.child) || a.order - b.order).map(item => item.child)
}

function* expand(protocol, state) {
  for (let index = 0; index < protocol.threads.length; index++) {
    const spec = protocol.threads[index]
    const thread = state.threads[index]
    if (thread.pc >= spec.steps.length) continue
    const step = spec.steps[thread.pc]
    if (step.send) {
      const options = spec.peers && !thread.sigma.peer ? spec.peers.map(peer => ({ ...thread.sigma, peer: agent(peer) })) : [thread.sigma]
      for (const sigma of options) {
        const message = step.send(sigma)
        const know = addKnowledge(state.know, [message])
        const event = { kind: 'send', thread: index, agent: spec.agent, to: step.to(sigma), message, learned: newAtoms(state.know, know), peerChoice: options.length > 1 ? sigma.peer.v : null }
        yield advance(state, index, sigma, know, event, [...state.log, { key: termKey(message), from: index, to: event.to, delivered: false, event: state.events.length }])
      }
    } else {
      const pattern = step.recv(thread.sigma)
      for (const [message, sigma] of candidates(pattern, thread.sigma, state.know, atomsOf(state.know))) {
        const key = termKey(message)
        const from = step.from(sigma)
        const entries = state.log.map((entry, position) => ({ entry, position })).filter(item => item.entry.key === key)
        const honest = entries.find(({ entry }) => !entry.delivered && entry.to === spec.agent && protocol.threads[entry.from].agent === from)
        let how = 'forged'
        let log = state.log
        if (honest) {
          how = 'delivered'
          log = state.log.map((item, position) => (position === honest.position ? { ...item, delivered: true } : item))
        } else if (entries.length) how = entries.every(({ entry }) => entry.delivered) ? 'replayed' : 'relayed'
        const origin = (honest ?? entries[0])?.entry
        yield advance(state, index, sigma, state.know, { kind: 'recv', thread: index, agent: spec.agent, from, message, how, source: origin ? origin.from : null, sendEvent: origin ? origin.event : null }, log)
      }
    }
  }
}

function advance(state, index, sigma, know, event, log) {
  return { threads: state.threads.map((thread, i) => (i === index ? { pc: thread.pc + 1, sigma } : thread)), know, events: [...state.events, event], log }
}

const dataKey = data => data.map(termKey).join(',')

function signals(protocol, state) {
  const running = [], commits = [], secrets = []
  protocol.threads.forEach((spec, index) => {
    const thread = state.threads[index]
    spec.steps.forEach((step, k) => { if (step.running && thread.pc > k) running.push({ ...step.running(thread.sigma), thread: index }) })
    if (thread.pc === spec.steps.length) {
      const commit = spec.commit(thread.sigma)
      if (commit) commits.push({ ...commit, thread: index })
      for (const secret of spec.secrets(thread.sigma)) secrets.push({ secret, thread: index, partner: commit?.peer })
    }
  })
  return { running, commits, secrets }
}

/** Violated claims in `state`: injective agreement for each finished thread, secrecy of its nonces. */
export function violations(protocol, state) {
  const { running, commits, secrets } = signals(protocol, state)
  const found = []
  for (const commit of commits) {
    const same = item => item.claimant === commit.claimant && item.tag === commit.tag && dataKey(item.data) === dataKey(commit.data)
    const matching = running.filter(item => same(item) && item.runner === commit.peer)
    const alike = commits.filter(item => same(item) && item.peer === commit.peer)
    const name = protocol.threads[commit.thread].name
    const data = commit.data.map(term => show(term)).join(', ')
    if (!matching.length) {
      const elsewhere = running.find(item => item.runner === commit.peer)
      found.push({ kind: 'agreement', thread: commit.thread, text: `${name} completed a session it believes is with ${commit.peer} (nonces ${data}), but ${commit.peer} never ran that session with ${commit.claimant}${elsewhere ? `: ${commit.peer} was running the protocol with ${elsewhere.claimant}` : ''}.` })
    } else if (alike.length > matching.length && alike[alike.length - 1].thread === commit.thread) {
      found.push({ kind: 'injective-agreement', thread: commit.thread, text: `${commit.claimant} accepted ${commit.peer} ${alike.length} times on (${data}), but ${commit.peer} answered only ${matching.length} time${matching.length === 1 ? '' : 's'}: the extra acceptance is a replay.` })
    }
  }
  for (const item of secrets.filter(entry => state.know.has(termKey(entry.secret)))) {
    found.push({ kind: 'secrecy', thread: item.thread, text: `I knows ${show(item.secret)}, which ${protocol.threads[item.thread].name} treats as shared only with ${item.partner}.` })
  }
  return found
}

const knowledgeAtoms = know => [...know.values()].filter(term => term.t === 'nonce').map(term => term.v).sort()

/**
 * Breadth-first search for a shortest attack within `maxDepth` events and `maxStates` states.
 * Returns { found, depth, events, rows, violations, knowledge, states, levels, truncated, exhausted }:
 * `truncated` means the state cap stopped the search; `exhausted` means every reachable state of the
 * scenario was explored within the depth bound.
 */
export async function searchAttack(protocolId, { maxDepth = 8, maxStates = MAX_STATES, pause = null } = {}) {
  const protocol = PROTOCOLS[protocolId]
  if (!protocol) throw new Error(`Unknown protocol ${protocolId}.`)
  if (!Number.isInteger(maxDepth) || maxDepth < 1 || maxDepth > 12) throw new Error('The search depth must be 1-12 events.')
  const start = initialState(protocol)
  const seen = new Set([stateKey(start)])
  let frontier = [start]
  let states = 1
  const levels = [{ depth: 0, states: 1 }]
  for (let depth = 1; depth <= maxDepth && frontier.length; depth++) {
    const next = []
    for (const state of frontier) {
      for (const child of successors(protocol, state)) {
        const key = stateKey(child)
        if (seen.has(key)) continue
        seen.add(key)
        states++
        const found = violations(protocol, child)
        if (found.length) {
          levels.push({ depth, states: next.length + 1 })
          return { found: true, depth, events: child.events, rows: rowsFor(protocol, child.events), violations: found, knowledge: knowledgeAtoms(child.know), states, levels, truncated: false, exhausted: false, maxDepth }
        }
        if (states >= maxStates) {
          levels.push({ depth, states: next.length + 1 })
          return { found: false, depth, events: [], rows: [], violations: [], knowledge: [], states, levels, truncated: true, exhausted: false, maxDepth }
        }
        next.push(child)
        if (pause && states % 1000 === 0) await pause()
      }
    }
    levels.push({ depth, states: next.length })
    frontier = next
  }
  const open = frontier.some(state => !successors(protocol, state).next().done)
  return { found: false, depth: levels.length - 1, events: [], rows: [], violations: [], knowledge: [], states, levels, truncated: false, exhausted: !open, maxDepth }
}

/**
 * Display rows in Lowe's notation: "A → I", "I(A) → B" (I posing as A), "B → I(A)" (meant for A, kept
 * by I). A message delivered unchanged to its intended receiver is one row, "B1 → A".
 */
export function rowsFor(protocol, events) {
  const deliveries = new Map()
  events.forEach((event, i) => { if (event.kind === 'recv' && event.how === 'delivered') deliveries.set(event.sendEvent, i) })
  const rows = []
  events.forEach((event, i) => {
    const name = protocol.threads[event.thread].name
    if (event.kind === 'send') {
      if (deliveries.has(i)) {
        const receive = events[deliveries.get(i)]
        rows.push({ from: name, to: protocol.threads[receive.thread].name, message: show(event.message), how: 'delivered', thread: receive.thread, learned: event.learned, peerChoice: event.peerChoice, events: [i, deliveries.get(i)] })
      } else {
        rows.push({ from: name, to: event.to === 'I' ? 'I' : `I(${event.to})`, message: show(event.message), how: event.to === 'I' ? 'to-intruder' : 'intercepted', thread: event.thread, learned: event.learned, peerChoice: event.peerChoice, events: [i] })
      }
    } else if (event.how !== 'delivered') {
      rows.push({ from: event.from === 'I' ? 'I' : `I(${event.from})`, to: name, message: show(event.message), how: event.how, thread: event.thread, learned: [], source: event.source === null ? null : protocol.threads[event.source].name, events: [i] })
    }
  })
  return rows
}

/** The intended run: A picks B, and every message is delivered unchanged to its receiver. */
export function honestRun(protocolId) {
  const protocol = PROTOCOLS[protocolId]
  if (!protocol) throw new Error(`Unknown protocol ${protocolId}.`)
  let state = initialState(protocol)
  const active = new Set(protocol.honest)
  for (let guard = 0; guard < 20; guard++) {
    let moved = false
    for (const child of successors(protocol, state)) {
      const event = child.events[child.events.length - 1]
      if (!active.has(event.thread) || (event.peerChoice && event.peerChoice !== 'B') || (event.kind === 'recv' && event.how !== 'delivered')) continue
      state = child
      moved = true
      break
    }
    if (!moved) break
  }
  const finished = protocol.honest.every(index => state.threads[index].pc === protocol.threads[index].steps.length)
  return { finished, events: state.events, rows: rowsFor(protocol, state.events), violations: violations(protocol, state), knowledge: knowledgeAtoms(state.know) }
}

// ---------------------------------------------------------------------------------------------
// Model files for Tamarin and ProVerif. The lab offers them for download and never runs them.

function tamarinModel(lowe) {
  return `theory ${lowe ? 'NSLPK3' : 'NSPK3'}
begin

/*
  ${lowe ? 'Needham-Schroeder-Lowe public-key protocol (Lowe 1995/1996), three-message version.' : 'Needham-Schroeder public-key protocol (1978), three-message version without the key server.'}
  Written for the VoltQuest protocol-analysis lab (course 31). VoltQuest does not run this file and
  did not machine-check it: run it yourself with Tamarin, for example
      tamarin-prover --prove ${lowe ? 'nsl' : 'nspk'}.spthy
  The structure follows the classic NSLPK3 example distributed with Tamarin.

    1. I -> R : {'1', ni, I}pk(R)
    2. R -> I : {'2', ni, nr${lowe ? ', R' : ''}}pk(I)
    3. I -> R : {'3', nr}pk(R)

  Expected: ${lowe ? 'nonce_secrecy and injective_agree are verified.' : "nonce_secrecy and injective_agree are falsified (Lowe's man-in-the-middle attack)."}
  The tags '1', '2', '3' keep this untyped model free of type confusion.
*/

builtins: asymmetric-encryption

// Public key infrastructure
rule Register_pk:
    [ Fr(~ltkA) ]
  -->
    [ !Ltk($A, ~ltkA), !Pk($A, pk(~ltkA)), Out(pk(~ltkA)) ]

rule Reveal_ltk:
    [ !Ltk(A, ltkA) ] --[ RevLtk(A) ]-> [ Out(ltkA) ]

rule I_1:
  let m1 = aenc{'1', ~ni, $I}pkR
  in
    [ Fr(~ni), !Pk($R, pkR) ]
  --[ OUT_I_1(m1) ]->
    [ Out(m1), St_I_1($I, $R, ~ni) ]

rule R_1:
  let m1 = aenc{'1', ni, I}pk(ltkR)
      m2 = ${lowe ? "aenc{'2', ni, ~nr, $R}pkI" : "aenc{'2', ni, ~nr}pkI"}
  in
    [ !Ltk($R, ltkR), In(m1), !Pk(I, pkI), Fr(~nr) ]
  --[ IN_R_1_ni(ni, m1), OUT_R_1(m2), Running(I, $R, <'init', ni, ~nr>) ]->
    [ Out(m2), St_R_1($R, I, ni, ~nr) ]

rule I_2:
  let m2 = ${lowe ? "aenc{'2', ni, nr, R}pk(ltkI)" : "aenc{'2', ni, nr}pk(ltkI)"}
      m3 = aenc{'3', nr}pkR
  in
    [ St_I_1(I, R, ni), !Ltk(I, ltkI), In(m2), !Pk(R, pkR) ]
  --[ IN_I_2_nr(nr, m2), Commit(I, R, <'init', ni, nr>), Running(R, I, <'resp', ni, nr>) ]->
    [ Out(m3), Secret(I, R, nr), Secret(I, R, ni) ]

rule R_2:
    [ St_R_1(R, I, ni, nr), !Ltk(R, ltkR), In(aenc{'3', nr}pk(ltkR)) ]
  --[ Commit(R, I, <'resp', ni, nr>) ]->
    [ Secret(R, I, nr), Secret(R, I, ni) ]

rule Secrecy_claim:
    [ Secret(A, B, m) ] --[ Secret(A, B, m) ]-> []

// Nonce secrecy from the point of view of both roles.
lemma nonce_secrecy:
  " not(
      Ex A B s #i.
        Secret(A, B, s) @ i
      & (Ex #j. K(s) @ j)
      & not (Ex #r. RevLtk(A) @ r)
      & not (Ex #r. RevLtk(B) @ r)
    )"

// Injective agreement from the point of view of both roles.
lemma injective_agree:
  " All actor peer params #i.
      Commit(actor, peer, params) @ i
    ==>
      (Ex #j. Running(actor, peer, params) @ j & j < i
        & not(Ex actor2 peer2 #i2.
                Commit(actor2, peer2, params) @ i2 & not(#i = #i2)))
      | (Ex #r. RevLtk(actor) @ r)
      | (Ex #r. RevLtk(peer) @ r)
  "

// Sanity check: honest agents can complete a session.
lemma session_key_setup_possible:
  exists-trace
  " Ex A B s #i.
      Secret(A, B, s) @ i
    & not (Ex #r. RevLtk(A) @ r)
    & not (Ex #r. RevLtk(B) @ r)
  "

end
`
}

function proverifModel(lowe) {
  return `(* ${lowe ? 'nsl.pv: Needham-Schroeder-Lowe public-key protocol (Lowe 1995/1996).' : 'nspk.pv: Needham-Schroeder public-key protocol (1978), three-message core without the key server.'}
   Written for the VoltQuest protocol-analysis lab (course 31). VoltQuest does not run this file and
   did not machine-check it: run it yourself with ProVerif 2.x:   proverif ${lowe ? 'nsl' : 'nspk'}.pv

     1. A -> B : {Na, A}pk(B)
     2. B -> A : {Na, Nb${lowe ? ', B' : ''}}pk(A)
     3. A -> B : {Nb}pk(B)

   Expected: ${lowe ? 'every query below holds.' : "the responder's queries fail (attacker(secretBNa), attacker(secretBNb) and the endBparam correspondence): Lowe's attack. The initiator's queries hold."} *)

set ignoreTypes = false.

free c: channel.

type host.
type nonce.
type skey.
type pkey.

(* Public-key encryption *)
fun pk(skey): pkey.
fun aenc(bitstring, pkey): bitstring.
reduc forall m: bitstring, k: skey; adec(aenc(m, pk(k)), k) = m.

(* A nonce sent alone in message 3 *)
fun nonce_to_bitstring(nonce): bitstring [data, typeConverter].

(* Symmetric encryption, used only to test nonce secrecy *)
fun senc(bitstring, nonce): bitstring.
reduc forall m: bitstring, k: nonce; sdec(senc(m, k), k) = m.

(* Two honest hosts; the attacker may register keys for any other host name. *)
free A, B: host.
table keys(host, pkey).

(* Each secret is sent encrypted under one nonce at the end of a session between honest hosts,
   so the attacker learns it exactly when it learns that nonce. *)
free secretANa, secretANb, secretBNa, secretBNb: bitstring [private].
query attacker(secretANa);
      attacker(secretANb);
      attacker(secretBNa);
      attacker(secretBNb).

(* Authentication: injective agreement on the host names *)
event beginBparam(host, host).
event endBparam(host, host).
event beginAparam(host, host).
event endAparam(host, host).

query x: host, y: host; inj-event(endBparam(x, y)) ==> inj-event(beginBparam(x, y)).
query x: host, y: host; inj-event(endAparam(x, y)) ==> inj-event(beginAparam(x, y)).

(* Initiator: the attacker chooses the identity xA (A or B) and the partner hostX (any host). *)
let processInitiator(skA: skey, skB: skey) =
    in(c, (xA: host, hostX: host));
    if xA = A || xA = B then
    let skxA = if xA = A then skA else skB in
    get keys(=hostX, pkX: pkey) in
    event beginBparam(xA, hostX);
    new Na: nonce;
    out(c, aenc((Na, xA), pkX));
    in(c, m: bitstring);
    let (=Na, NX: nonce${lowe ? ', =hostX' : ''}) = adec(m, skxA) in
    out(c, aenc(nonce_to_bitstring(NX), pkX));
    if hostX = A || hostX = B then
    event endAparam(xA, hostX);
    out(c, senc(secretANa, Na));
    out(c, senc(secretANb, NX)).

(* Responder: the attacker chooses the identity xB (A or B). *)
let processResponder(skA: skey, skB: skey) =
    in(c, xB: host);
    if xB = A || xB = B then
    let skxB = if xB = A then skA else skB in
    in(c, m: bitstring);
    let (NY: nonce, hostY: host) = adec(m, skxB) in
    get keys(=hostY, pkY: pkey) in
    event beginAparam(hostY, xB);
    new Nb: nonce;
    out(c, aenc((NY, Nb${lowe ? ', xB' : ''}), pkY));
    in(c, m3: bitstring);
    if nonce_to_bitstring(Nb) = adec(m3, skxB) then
    if hostY = A || hostY = B then
    event endBparam(hostY, xB);
    out(c, senc(secretBNa, NY));
    out(c, senc(secretBNb, Nb)).

(* Key registration for dishonest hosts *)
let processK =
    in(c, (h: host, k: pkey));
    if h <> A && h <> B then insert keys(h, k).

process
    new skA: skey; let pkA = pk(skA) in out(c, pkA); insert keys(A, pkA);
    new skB: skey; let pkB = pk(skB) in out(c, pkB); insert keys(B, pkB);
    (
      (!processInitiator(skA, skB)) |
      (!processResponder(skA, skB)) |
      (!processK)
    )
`
}

/** Tamarin (.spthy) and ProVerif (.pv) models of NSPK and NSL for download (not run by the lab). */
export function modelFiles(protocolId) {
  if (protocolId !== 'nspk' && protocolId !== 'nsl') return []
  const lowe = protocolId === 'nsl'
  return [
    { tool: 'Tamarin', filename: `${protocolId}.spthy`, mime: 'text/plain;charset=utf-8', text: tamarinModel(lowe) },
    { tool: 'ProVerif', filename: `${protocolId}.pv`, mime: 'text/plain;charset=utf-8', text: proverifModel(lowe) },
  ]
}
