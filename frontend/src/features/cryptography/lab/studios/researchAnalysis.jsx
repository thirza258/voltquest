/**
 * Studio H — Advanced Research Studio, part 2: protocol-analysis (course 31) and research (course 32).
 * Tool interface and result shape: docs/CRYPTOGRAPHY.md §6.1. protocol-analysis is a bounded symbolic
 * (Dolev–Yao) search, engine/cryptography/protocol.js; research is a self-assessed planner. Both are
 * `model` tools: nothing here is a proof or a grade.
 */
import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../../../../i18n/index.jsx'
import { downloadText } from '../../../../lib/download.js'
import { MAX_STATES, PROTOCOLS, honestRun, modelFiles, searchAttack } from '../../../../engine/cryptography/protocol.js'
import { TOOL_BY_ID } from '../registry.js'

// ---------------------------------------------------------------------------------------------
// protocol-analysis (course 31).

const PROTOCOL_OPTIONS = [
  { value: 'nspk', label: 'nspk: Needham–Schroeder public key (1978)' },
  { value: 'nsl', label: 'nsl: Needham–Schroeder–Lowe (1995)' },
  { value: 'challenge-response', label: 'challenge-response: without a nonce' },
  { value: 'challenge-response-nonce', label: 'challenge-response-nonce: with a fresh nonce' },
]

const HOW = {
  'to-intruder': 'sent to I',
  intercepted: 'kept by I',
  relayed: 'passed on by I',
  forged: 'built by I',
  replayed: 'replayed by I',
  delivered: 'delivered',
}

function rowDetail(row) {
  const learned = row.learned?.length ? ` I now knows ${row.learned.join(', ')}.` : ''
  switch (row.how) {
    case 'to-intruder': return `${row.from} ${row.peerChoice === 'I' ? 'starts its session with I, a dishonest insider with a registered key pair, and ' : ''}encrypts this for I. I decrypts it with its own private key sk(I).${learned}`
    case 'intercepted': return `${row.from} sends this to ${row.to.slice(2, -1)}; I controls the network and keeps it. It cannot open it without ${row.to.slice(2, -1)}'s private key.${learned}`
    case 'relayed': return `I passes ${row.source}'s message on unchanged, without being able to read it. ${row.to} accepts it because it expects a reply from ${row.from === 'I' ? 'I, its chosen partner' : row.from.slice(2, -1)}.`
    case 'forged': return `I builds this message itself from what it knows and sends it as ${row.from === 'I' ? 'itself' : row.from.slice(2, -1)}. ${row.to} cannot tell who really built it: public-key encryption says who can read a message, not who wrote it.`
    case 'replayed': return `I sends again a message that ${row.source} already sent and had delivered. ${row.to} accepts it as a fresh answer.`
    default: return `Delivered unchanged.${learned}`
  }
}

const rowTitle = (row, index) => `${index + 1}. ${row.from} → ${row.to} : ${row.message}`

function statesTable(result) {
  return { title: 'Search levels', columns: ['Depth (events)', 'New states'], rows: result.levels.filter(level => level.depth > 0).map(level => [level.depth, level.states]) }
}

async function analyse(params, ctx) {
  const protocol = PROTOCOLS[params.protocol]
  const files = modelFiles(params.protocol)
  const scope = `${protocol.scenario} Typed messages, perfect cryptography; type-flaw attacks and more sessions are outside this search.`
  const filesNote = files.length ? 'The Tamarin and ProVerif model files below are offered for download; VoltQuest does not run them.' : 'Model files are offered for nspk and nsl.'
  const common = {
    labels: ['model'],
    outputs: [
      { label: 'Protocol', value: protocol.notation.map((line, i) => `${i + 1}. ${line}`).join('\n') },
      { label: 'Scenario and attacker', value: scope, mono: false },
    ],
  }
  if (ctx.action !== 'find-attack') {
    const run = honestRun(params.protocol)
    return {
      ...common,
      summary: `${protocol.title}: the intended run, every message delivered unchanged. Press Find an attack to search up to ${params.maxDepth} events of the Dolev–Yao attacker.`,
      metrics: [{ label: 'Messages', value: protocol.notation.length }, { label: 'Honest run completes', value: run.finished ? 'yes' : 'no', tone: run.finished ? 'good' : 'bad' }, { label: 'Search depth', value: params.maxDepth, unit: 'events' }],
      tables: [{ title: 'Security goals checked by the search', columns: ['Goal'], rows: protocol.goals.map(goal => [goal]) }],
      findings: [{ tone: 'info', title: 'Dolev–Yao attacker', detail: 'The attacker is the network: it reads, blocks, replays and redirects every message and builds new ones from what it knows, but it cannot break the cryptography. It is also a dishonest insider, I, with its own key pair. ' + filesNote }],
      trace: run.rows.map((row, index) => ({ title: rowTitle(row, index), detail: rowDetail(row) })),
      visual: { mode: 'honest', rows: run.rows, files, protocol: params.protocol },
    }
  }
  const result = await searchAttack(params.protocol, { maxDepth: params.maxDepth, maxStates: MAX_STATES, pause: ctx.pause })
  const metrics = [
    { label: 'Result', value: result.found ? 'attack found' : result.truncated ? 'state limit reached' : 'no attack within the bound', tone: result.found ? 'bad' : 'warn' },
    { label: 'States explored', value: result.states.toLocaleString('en-US'), unit: `limit ${MAX_STATES.toLocaleString('en-US')}` },
    { label: result.found ? 'Attack length' : 'Depth searched', value: result.found ? result.depth : result.levels.filter(level => level.states > 0).length - 1, unit: 'events' },
    { label: 'Search depth', value: params.maxDepth, unit: 'events' },
  ]
  if (result.found) {
    const lowe = params.protocol === 'nspk'
    const trace = result.rows.map((row, index) => ({ title: rowTitle(row, index), detail: rowDetail(row) }))
    trace.push({ title: 'Claims violated', detail: result.violations.map(item => item.text).join(' ') })
    return {
      ...common,
      summary: lowe
        ? `Attack found at depth ${result.depth} after ${result.states} states: Lowe's man-in-the-middle on Needham–Schroeder. A runs a session with the insider I, I re-encrypts A's first message for B, B completes a run it believes is with A, and I learns Nb. A bounded symbolic search over two sessions: a model, not a proof.`
        : `Attack found at depth ${result.depth} after ${result.states} states: ${result.violations[0].kind === 'injective-agreement' ? 'a replay of the first session\'s answer into the second' : 'the attacker breaks a claim of the protocol'}. A bounded symbolic search over two sessions: a model, not a proof.`,
      metrics: [...metrics, { label: 'Attacker learned', value: result.knowledge.filter(name => name !== 'Ni').join(', ') || 'nothing new' }],
      tables: [
        { title: 'Attack trace', columns: ['#', 'From', 'To', 'Message', 'What I does'], rows: result.rows.map((row, index) => [index + 1, row.from, row.to, row.message, HOW[row.how]]) },
        { title: 'Violated claims', columns: ['Claim', 'What happened'], rows: result.violations.map(item => [{ agreement: 'Agreement', 'injective-agreement': 'Injective agreement', secrecy: 'Secrecy' }[item.kind], item.text]) },
        statesTable(result),
      ],
      findings: [
        ...result.violations.map(item => ({ tone: 'bad', title: { agreement: 'Authentication fails', 'injective-agreement': 'Replay: authentication is not injective', secrecy: 'Secrecy fails' }[item.kind], detail: item.text })),
        lowe ? { tone: 'info', title: 'The fix (Lowe 1995)', detail: 'Put the responder\'s name into message 2, {Na, Nb, B}pk(A). A then sees that the reply comes from B, not I, and stops: try Protocol nsl.' } : null,
        params.protocol === 'challenge-response' ? { tone: 'info', title: 'The fix', detail: 'A fresh nonce in each challenge makes every answer unique to its session: try challenge-response-nonce.' } : null,
        { tone: 'info', title: 'A bounded model', detail: `${scope} ${filesNote}` },
      ].filter(Boolean),
      trace,
      visual: { mode: 'attack', rows: result.rows, files, protocol: params.protocol },
    }
  }
  const why = result.truncated
    ? `The search stopped at the limit of ${MAX_STATES.toLocaleString('en-US')} states before reaching depth ${params.maxDepth}.`
    : result.exhausted
      ? `Every reachable state of these two sessions was explored (${result.states} states); all sessions finished within ${params.maxDepth} events.`
      : `The depth bound of ${params.maxDepth} events stopped the search while sessions could still continue (${result.states} states explored).`
  return {
    ...common,
    summary: `No attack found within the bound — not a proof. ${why}`,
    metrics,
    tables: [{ title: 'Security goals checked', columns: ['Goal', 'Within this bound'], rows: protocol.goals.map(goal => [goal, 'no violation found']) }, statesTable(result)],
    findings: [
      { tone: 'warn', title: 'No attack found within the bound — not a proof', detail: `${why} An attack may still need more events, more sessions, a different attacker or messages of a different type than this search allows. Tools such as Tamarin and ProVerif search unbounded sessions, and a proof there still holds only for the model written.` },
      { tone: 'info', title: 'A bounded model', detail: `${scope} ${filesNote}` },
    ],
    trace: [{ title: 'Search result', detail: why }],
    visual: { mode: 'none', rows: [], files, protocol: params.protocol },
  }
}

function ProtocolView({ result, step }) {
  const { t } = useI18n()
  const visual = result.visual
  if (!visual) return null
  return <div className="cl-visual">
    {visual.rows.length > 0 && <>
      <p className="cl-hint">{t(visual.mode === 'attack' ? 'Attack trace in Lowe\'s notation: I(A) means I acting as A.' : 'Intended run: every message delivered unchanged.')}</p>
      <ol className="cl-flow" aria-label={t(visual.mode === 'attack' ? 'Attack message sequence' : 'Message sequence')} style={{ listStyle: 'none', margin: '6px 0', padding: 0 }}>
        {visual.rows.map((row, index) => {
          const intruder = row.how !== 'delivered'
          return <li key={index} className="cl-flow-row" aria-current={step === index ? 'step' : undefined} style={step === index ? { outline: '2px solid var(--wb-accent)', borderRadius: 6 } : undefined}>
            <span style={{ textAlign: 'right' }}><strong>{row.from}</strong></span>
            <span className={`cl-flow-msg ${row.how === 'forged' || row.how === 'replayed' ? 'is-bad' : row.how === 'delivered' ? 'is-good' : ''}`}>
              <span className="cl-mono">{index + 1}. {row.message} →</span>
              {intruder && <small style={{ display: 'block' }}>{t(HOW[row.how])}{row.learned?.length ? ` · ${t('I learns {items}', { items: row.learned.join(', ') })}` : ''}</small>}
            </span>
            <span><strong>{row.to}</strong></span>
          </li>
        })}
      </ol>
    </>}
    {visual.files.length > 0 ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 8 }}>
      {visual.files.map(file => <button key={file.filename} type="button" className="cl-button" onClick={() => downloadText(file.text, file.filename, file.mime)}>{file.tool === 'Tamarin' ? t('Download Tamarin model') : t('Download ProVerif model')} ({file.filename})</button>)}
      <p className="cl-hint" style={{ flexBasis: '100%' }}>{t('VoltQuest does not run these files and has not machine-checked them. Run them with Tamarin or ProVerif on your own machine and record the versions, commands and outputs.')}</p>
    </div> : <p className="cl-hint">{t('Tamarin and ProVerif model files are offered for nspk and nsl.')}</p>}
  </div>
}

const PROTOCOL_ANALYSIS = {
  params: {
    protocol: { type: 'select', label: 'Protocol', default: 'nspk', options: PROTOCOL_OPTIONS },
    maxDepth: { type: 'number', label: 'Search depth', default: 8, min: 4, max: 10, hint: 'Maximum number of protocol events: each send or receive by an honest agent is one event.' },
  },
  actions: [{ id: 'find-attack', label: 'Find an attack' }],
  explain: [
    'Symbolic protocol analysis treats messages as terms, {Na, A}pk(B) or MAC[k(A,B)](A, Nb), and cryptography as perfect: a ciphertext opens only with the right private key, a MAC is made only with the key. The attacker of Dolev and Yao (1983) is the network itself: it reads, blocks, replays and redirects every message and builds new ones from what it knows. Here it is also an insider, I, with a key pair of its own.',
    'Find an attack runs a breadth-first search over two sessions: every interleaving of honest sends and receives, and every message the attacker can produce that fits what an agent expects. One send or receive is one event, and Search depth bounds the events. After each step it checks the claims: when an agent finishes, did its partner really run the same session with it, once (injective agreement), and are the nonces it treats as shared still unknown to I (secrecy)? Breadth-first order reports a shortest attack.',
    'On Needham–Schroeder (1978) the search finds the attack Gavin Lowe published in 1995: A talks to the insider I, who re-encrypts A\'s first message for B and passes B\'s reply to A, so B believes it talks to A and I learns Nb. Lowe\'s fix names B in message 2, and the search then finds nothing. A challenge without a nonce lets the attacker replay an old answer; a fresh nonce stops it.',
    'No attack within the bound is not a proof: an attack may need more events, more sessions or messages of another type (this model is typed). Tools such as Tamarin and ProVerif search unbounded sessions; their results hold for the model written, which is why the model files are worth reading line by line.',
  ],
  formulas: [
    { title: 'Needham–Schroeder (1978)', equation: 'A → B: {Na, A}pk(B);  B → A: {Na, Nb}pk(A);  A → B: {Nb}pk(B)' },
    { title: 'Lowe\'s fix (1995)', equation: 'B → A: {Na, Nb, B}pk(A)' },
    { title: 'Injective agreement', equation: 'each Commit(B, A, data) matches its own earlier Running(B, A, data)' },
  ],
  async run(params, ctx) {
    return analyse(params, ctx)
  },
  View: ProtocolView,
}

// ---------------------------------------------------------------------------------------------
// research (course 32).

const DELIVERABLES = [
  { key: 'proposal', label: 'Research proposal', detail: 'The question, why it matters, the scope and how you will know it is answered.' },
  { key: 'literature', label: 'Literature review', detail: 'Standards and papers that define the problem and the known results, each cited with version and date.' },
  { key: 'mathematics', label: 'Mathematical explanation', detail: 'Definitions, the hardness assumption or security notion, and a worked example small enough to recompute by hand.' },
  { key: 'architecture', label: 'Architecture and threat model', detail: 'Components, data flows, trust boundaries, the attacker\'s capabilities and what is out of scope.' },
  { key: 'implementation', label: 'Reproducible implementation', detail: 'Code with pinned versions, fixed seeds and one command that rebuilds every result.' },
  { key: 'results', label: 'Test results', detail: 'Tests against official vectors and attack simulations, with their outputs recorded.' },
  { key: 'performance', label: 'Performance analysis', detail: 'Sizes in bytes and median times over repeated runs, with hardware and versions stated.' },
  { key: 'limitations', label: 'Limitations and future research', detail: 'What the evidence does not show, which parts are toys or models, and the next questions.' },
]

const PROJECTS = {
  A: {
    title: 'Post-Quantum Secure Communication',
    goal: 'Design and evaluate a hybrid key exchange and signature scheme for a messaging or document channel that resists "harvest now, decrypt later" attacks.',
    question: 'Does an X25519 + ML-KEM-768 hybrid with ML-DSA signatures keep the channel secure if either the classical or the post-quantum assumption fails, and what does it cost in bytes and time?',
    standards: 'FIPS 203 (ML-KEM), FIPS 204 (ML-DSA), FIPS 205 (SLH-DSA), SP 800-227 (KEMs), NIST IR 8547 (transition), RFC 9846 (TLS 1.3)',
    tools: [['pq-compare', 'Sizes and Mosca\'s inequality for the migration timeline'], ['lattice', 'Why LWE is hard, and decryption failures'], ['pqc-algorithms', 'Measured ML-KEM/ML-DSA sizes and times, the X25519 hybrid'], ['key-exchange', 'Classical Diffie–Hellman and the active attacker'], ['secure-messaging', 'Handshake, envelopes and key rotation'], ['tls', 'Where the hybrid key share sits in TLS 1.3'], ['document-exchange', 'Recipient keys, key ids and signatures']],
  },
  B: {
    title: 'Privacy-Preserving Analytics',
    goal: 'Compute an aggregate statistic (a sum, mean or count) over several parties\' data without any party revealing its input.',
    question: 'Which combination of secret sharing, multi-party computation and additively homomorphic encryption computes the statistic with the least leakage and cost for a given number of parties and colluders?',
    standards: 'Shamir (1979), Yao (1986), Paillier (1999); SP 800-90A Rev. 1 for the randomness of shares',
    tools: [['secret-sharing', 'Thresholds and what k − 1 shares reveal'], ['mpc', 'Additive shares, the message log and collusion'], ['homomorphic', 'Paillier addition on ciphertexts'], ['randomness', 'Why shares need a CSPRNG'], ['security-games', 'Stating the security notion precisely']],
  },
  C: {
    title: 'Zero-Knowledge Verification',
    goal: 'Prove possession of a secret, or a property of hidden data, without revealing it, and measure soundness and the cost of verification.',
    question: 'How many rounds and how large a challenge does a Schnorr-style proof need for a target soundness error, and what breaks when a commitment nonce is reused?',
    standards: 'Schnorr (1991), Fiat–Shamir (1986), FIPS 186-5 (EdDSA, which reuses the Schnorr structure), RFC 8032',
    tools: [['zero-knowledge', 'Transcripts, cheating provers, simulation and nonce reuse'], ['constructions', 'Commitments and Merkle proofs'], ['hashing', 'Hash functions behind Fiat–Shamir challenges'], ['number-theory', 'Group orders and modular exponentiation'], ['elliptic-curves', 'The curve groups real proofs use']],
  },
  D: {
    title: 'Cryptographic Protocol Analysis',
    goal: 'Model an authentication or key-exchange protocol, find its attacks or argue their absence, and fix it.',
    question: 'Which goals (secrecy, agreement, injectivity) does the protocol meet under a Dolev–Yao attacker, within which bounds, and what is the smallest change that repairs a failing goal?',
    standards: 'Dolev–Yao (1983), Lowe (1995/1996), RFC 9846 (TLS 1.3); the Tamarin and ProVerif manuals',
    tools: [['protocol-analysis', 'Bounded attack search and model files'], ['security-games', 'Computational security notions'], ['tls', 'A real handshake and what each message authenticates'], ['key-exchange', 'Man-in-the-middle on unauthenticated key exchange'], ['secure-messaging', 'Replay, reordering and impersonation']],
  },
  E: {
    title: 'Homomorphic Computation',
    goal: 'Evaluate a small function on encrypted data and measure how noise, parameters and the number of operations limit it.',
    question: 'How many additions and multiplications does a given parameter set allow before decryption fails, and how does that compare with an additively homomorphic scheme or with MPC for the same task?',
    standards: 'Paillier (1999), Gentry (2009), van Dijk–Gentry–Halevi–Vaikuntanathan (2010), Regev (2005) for LWE',
    tools: [['homomorphic', 'Paillier operations and noise growth'], ['lattice', 'LWE, the basis of modern schemes'], ['mpc', 'The interactive alternative'], ['number-theory', 'Modular arithmetic behind Paillier'], ['security-games', 'IND-CPA, the security homomorphic schemes can reach']],
  },
}

const RUBRIC = [
  ['Research question', 'Specific, answerable, scoped to one system and one threat model.', 'Could someone else tell when it is answered?'],
  ['Sources', 'Standards (FIPS, SP, RFC) and papers, cited with version and date; claims traced to them.', 'Is every number in the report traceable to a source or a run?'],
  ['Mathematics', 'Definitions, assumptions and a worked example that can be recomputed.', 'Could a classmate redo the example by hand?'],
  ['Threat model', 'Assets, attacker capabilities, trust boundaries, explicit exclusions.', 'Does each design choice answer a named threat?'],
  ['Reproducibility', 'Pinned versions, fixed seeds, one command to rebuild, official test vectors.', 'Would a clean machine reproduce every result?'],
  ['Results', 'Every claim backed by a test or run record; negative results reported.', 'Is anything stated that no test shows?'],
  ['Performance', 'Median of repeated runs, sizes in bytes, hardware and versions stated.', 'Are the measurements comparable with each other?'],
  ['Honesty about limits', 'Toy and model components named; what the evidence does not show.', 'Would a reviewer find a limitation you did not list?'],
]

const toolHref = id => `/sandbox?bench=cryptography&tool=${id}`

function planMarkdown(params, project) {
  const done = DELIVERABLES.filter(item => params[item.key]).length
  return [
    `# Research plan: Project ${params.project}, ${project.title}`,
    '',
    '_Self-assessed plan exported from the VoltQuest cryptography laboratory. Not graded, not a credential._',
    '',
    '## Goal',
    project.goal,
    '',
    '## Example research question',
    project.question,
    '',
    '## Standards and sources to start from',
    project.standards,
    '',
    `## Deliverables (${done} of ${DELIVERABLES.length} marked done)`,
    ...DELIVERABLES.map(item => `- [${params[item.key] ? 'x' : ' '}] **${item.label}**: ${item.detail}`),
    '',
    '## Studio tools',
    ...project.tools.map(([id, use]) => `- \`${id}\` (${TOOL_BY_ID[id]?.title ?? id}): ${use}. Lab: ${toolHref(id)}`),
    '',
    '## Self-assessment rubric',
    '| Criterion | Strong evidence | Self-check |',
    '| --- | --- | --- |',
    ...RUBRIC.map(row => `| ${row.join(' | ')} |`),
    '',
    '## Notes',
    params.notes.trim() || '_No notes yet._',
    '',
  ].join('\n')
}

function researchPlan(params, ctx) {
  const project = PROJECTS[params.project]
  const done = DELIVERABLES.filter(item => params[item.key])
  const next = DELIVERABLES.find(item => !params[item.key])
  const exporting = ctx.action === 'export-plan'
  const markdown = planMarkdown(params, project)
  const filename = `research-plan-project-${params.project.toLowerCase()}.md`
  return {
    summary: exporting
      ? `Exported the plan for Project ${params.project}, ${project.title}: ${done.length} of ${DELIVERABLES.length} deliverables marked done (self-assessed). The Markdown is below and downloads as ${filename}.`
      : `Project ${params.project}, ${project.title}: ${done.length} of ${DELIVERABLES.length} deliverables marked done (self-assessed, not graded).`,
    labels: ['model'],
    metrics: [
      { label: 'Deliverables marked done', value: `${done.length} / ${DELIVERABLES.length}`, tone: done.length === DELIVERABLES.length ? 'good' : undefined },
      { label: 'Studio tools', value: project.tools.length },
      { label: 'Notes', value: params.notes.length, unit: 'of 5,000 characters' },
    ],
    outputs: [
      { label: 'Goal', value: project.goal, mono: false },
      { label: 'Example research question', value: project.question, mono: false },
      { label: 'Standards and sources to start from', value: project.standards, mono: false },
      ...(exporting ? [{ label: 'Research plan (Markdown)', value: markdown }] : []),
    ],
    tables: [
      { title: 'Deliverables', columns: ['#', 'Deliverable', 'What it contains', 'Status'], rows: DELIVERABLES.map((item, index) => [index + 1, item.label, item.detail, params[item.key] ? 'marked done' : 'to do']), highlight: DELIVERABLES.map((item, index) => (params[item.key] ? index : -1)).filter(index => index >= 0) },
      { title: 'Self-assessment rubric', columns: ['Criterion', 'Strong evidence', 'Self-check'], rows: RUBRIC },
      { title: 'Studio tools for this project', columns: ['Tool', 'Title', 'Use it for', 'Lab link'], rows: project.tools.map(([id, use]) => [id, TOOL_BY_ID[id]?.title ?? id, use, toolHref(id)]) },
    ],
    findings: [
      next ? { tone: 'info', title: `Next deliverable: ${next.label}`, detail: next.detail } : { tone: 'good', title: 'Every deliverable is marked done', detail: 'Check each against the rubric once more and ask a peer to reproduce one result from your instructions.' },
      { tone: 'info', title: 'Self-assessed, not graded', detail: 'The checkboxes record your own judgement of your evidence. Nothing is uploaded, scored or certified; tick a deliverable only when its evidence exists, and note in Notes where it lives.' },
    ],
    trace: DELIVERABLES.map((item, index) => ({ title: `${index + 1}. ${item.label}: ${params[item.key] ? 'marked done' : 'to do'}`, detail: item.detail })),
    visual: { project: params.project, tools: project.tools.map(([id, use]) => ({ id, use, title: TOOL_BY_ID[id]?.title ?? id })), plan: exporting ? { markdown, filename } : null },
  }
}

function ResearchView({ result }) {
  const { t } = useI18n()
  const downloaded = useRef(null)
  const plan = result.visual?.plan
  // Export plan saves the Markdown file once per export.
  useEffect(() => {
    if (!plan || downloaded.current === plan) return
    downloaded.current = plan
    downloadText(plan.markdown, plan.filename, 'text/markdown;charset=utf-8')
  }, [plan])
  if (!result.visual) return null
  return <div className="cl-visual">
    <p className="cl-hint">{t('Studio tools for Project {project}: each link opens the tool in the cryptography sandbox.', { project: result.visual.project })}</p>
    <ul style={{ display: 'flex', flexDirection: 'column', gap: 4, margin: '6px 0 0', padding: 0, listStyle: 'none', fontSize: 13 }}>
      {result.visual.tools.map(tool => <li key={tool.id}><Link className="cl-link" to={toolHref(tool.id)}>{t(tool.title)}</Link> <span className="cl-hint">({tool.id}) · {t(tool.use)}</span></li>)}
    </ul>
    {plan && <p style={{ marginTop: 8 }}><button type="button" className="cl-button" onClick={() => downloadText(plan.markdown, plan.filename, 'text/markdown;charset=utf-8')}>{t('Download the plan again')} ({plan.filename})</button></p>}
  </div>
}

const RESEARCH = {
  params: {
    project: { type: 'select', label: 'Project', default: 'A', options: Object.entries(PROJECTS).map(([value, project]) => ({ value, label: `${value}: ${project.title}` })) },
    ...Object.fromEntries(DELIVERABLES.map(item => [item.key, { type: 'checkbox', label: item.label, default: false }])),
    notes: { type: 'textarea', label: 'Notes', default: '', maxLength: 5000, rows: 6, hint: 'Research question, threat model and where each piece of evidence lives (file, commit, run record). Up to 5,000 characters; saved only with Save or Export.' },
  },
  actions: [{ id: 'export-plan', label: 'Export plan' }],
  explain: [
    'The expert capstone is a small research project: choose one of five topics, ask a precise question, and support the answer with evidence another person can check. The planner lists the eight deliverables every project needs, a rubric for judging your own evidence, and the studio tools that produce the measurements each project relies on.',
    'Tick a deliverable only when its evidence exists, and use Notes for the research question, the threat model and where each piece of evidence lives. Export plan writes the project, the deliverables with their state, the tools, the rubric and your notes as a Markdown file; Save and Export in the toolbar keep the same settings as JSON.',
    'This is a self-assessed evidence checklist, not graded research and not a credential. Results from toy and model tools in this lab are teaching evidence: say so in the limitations, and use standard implementations for anything you claim about real security.',
  ],
  run(params, ctx) {
    return researchPlan(params, ctx)
  },
  View: ResearchView,
}

export const RESEARCH_ANALYSIS = { 'protocol-analysis': PROTOCOL_ANALYSIS, research: RESEARCH }
