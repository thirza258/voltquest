/**
 * Action tasks of guided labs: the learner does something in the workbench instead of typing an answer. Each condition reads
 * the saved work. `reference` states what a correct learner does, so tests can complete every lab the same way.
 */
import { custodyGaps, verifyCustody } from './custody.js'
import { findingProblems } from './findings.js'
import { evidenceOf, sameRef, sourcesOf, within } from './refs.js'
import { fromIso } from './time.js'

const written = (value, length) => String(value ?? '').trim().length >= length
const targets = condition => [condition.ref, ...(condition.also ?? [])]
/** A record or a file inside the wanted artifact also counts, and so does a file taken out of it; its container does not. */
export const pointsAt = (condition, ref, origins) => sourcesOf(ref, origins).some(one => targets(condition).some(item => sameRef(item, one) || within(one, item)))

const CONDITIONS = {
  verified: ({ ref }, { state }) => Boolean(state.verifications[ref]?.before),
  'verified-after': ({ ref }, { state }) => Boolean(state.verifications[ref]?.after),
  copied: ({ ref }, { state }) => Boolean(state.copies[ref]),
  /** Every action is logged for the item, the hash chain is intact and nobody is missing between two holders. */
  custody: ({ ref, actions }, { state }) => verifyCustody(state.custody).ok && !custodyGaps(state.custody, ref).length && actions.every(action => state.custody.some(entry => entry.item === ref && entry.action === action)),
  mismatch: ({ ref }, { state }) => state.integrityStatement[ref] === 'mismatch' && written(state.mismatchNotes[ref], 20),
  clock({ ref }, { state, truth }) {
    const key = truth.clocks.find(clock => clock.evidence === ref), set = state.clocks[ref]
    return Boolean(key && set) && Number(set.offsetMinutes) === key.offsetMinutes && Math.abs((Number(set.skewSeconds) || 0) - (key.skewSeconds ?? 0)) <= 2 && (!key.year || Number(set.year) === key.year)
  },
  bookmark: (condition, { state }) => state.bookmarks.some(item => item.relevance === 'relevant' && pointsAt(condition, item.ref, state.origins)),
  event: (condition, { state }) => state.timeline.some(item => pointsAt(condition, item.ref, state.origins) && item.ms !== null && Math.abs(item.ms - fromIso(condition.utc).ms) <= (condition.toleranceSeconds ?? 1) * 1000),
  /** One of these operations ran, on this artifact when a reference is given. */
  used: ({ ops, ref }, { state }) => state.activity.some(entry => ops.includes(entry.op) && (!ref || (entry.ref && pointsAt({ ref }, entry.ref, state.origins)))),
  notes: ({ count }, { state }) => state.notes.filter(note => written(note.text, 15)).length >= count,
  /** A complete finding cites the artifact and does not claim more than the evidence allows. */
  finding: (condition, { state }) => state.findings.some(item => !findingProblems(item).length && item.evidenceReferences.some(ref => pointsAt(condition, ref, state.origins)) && condition.classification.includes(item.classification)),
  /** The named sections are written and the text cites evidence. */
  report: ({ sections }, { state }) => sections.every(id => written(state.report[id], 40)) && /\b(?:EV|DV)-\d{3}\b/.test(sections.map(id => state.report[id]).join(' ')),
}
export const CONDITION_TYPES = Object.keys(CONDITIONS)
export const actionDone = (key, context) => key.conditions.every(condition => CONDITIONS[condition.type](condition, context))

/** What a correct learner adds to `state` to meet one condition; `tools` come from reference.js. */
export function meetCondition(condition, state, tools) {
  const { ref } = condition, id = ref && evidenceOf(ref)
  const steps = {
    verified: () => tools.verify(id, 'before'),
    copied: () => tools.copy(id),
    'verified-after': () => tools.verify(id, 'after'),
    custody: () => { for (const action of condition.actions) tools.custody(action, id) },
    mismatch: () => { state.integrityStatement[id] = 'mismatch'; state.mismatchNotes[id] = 'The calculated SHA-256 differs from the acquisition record; treated as an exception.' },
    clock: () => tools.clock(id),
    bookmark: () => state.bookmarks.push({ ref, label: ref, relevance: 'relevant', note: '' }),
    event: () => state.timeline.push({ id: `a${state.timeline.length}`, ref, ms: fromIso(condition.utc).ms, text: ref, raw: '' }),
    used: () => tools.log(condition.ops[0], ref ?? null),
    notes: () => { while (state.notes.length < condition.count) state.notes.push({ id: `n${state.notes.length}`, kind: 'observation', text: `Observation ${state.notes.length + 1}: recorded while examining the evidence.` }) },
    finding: () => state.findings.push({ id: `f${state.findings.length}`, title: 'What the artifact shows', description: 'The artifact shows the described content at the cited place.', evidenceReferences: [ref], classification: condition.classification[0], confidence: 'medium', methodology: 'Examined on a working copy in the workbench.', limitations: ['Another explanation remains possible.'] }),
    report: () => { for (const section of condition.sections) state.report[section] = 'Described from the examined working copies; see EV-001 for the supporting records.' },
  }
  steps[condition.type]()
}
