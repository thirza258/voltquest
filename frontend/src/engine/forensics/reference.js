/** Builds the complete, correct working state of a case from its ground truth, for the tests. */
import { meetCondition } from './actions.js'
import { appendCustody } from './custody.js'
import { dispatch } from './dispatch.js'
import { emptyState } from './score.js'
import { fromIso } from './time.js'

const FILLER = 'The items were verified, copied and examined as described in the register; see EV-001 and the timeline for the supporting records.'

export function referenceState(manifest, truth, engine) {
  const state = emptyState(manifest.id, manifest.version)
  let clock = Date.UTC(2026, 5, 1)
  const time = () => new Date(clock += 1000).toISOString()
  const log = (op, ref) => state.activity.push({ op, ref, at: time() })
  for (const item of manifest.evidence) {
    state.custody = appendCustody(state.custody, { time: time(), action: 'received', item: item.id, by: 'Examiner', to: 'Examiner', from: item.acquisition.acquiredBy })
    state.verifications[item.id] = { before: { ...dispatch(engine, 'evidence.verify', { ref: item.id }), at: time() } }
    log('evidence.verify', item.id)
    dispatch(engine, 'evidence.copy', { ref: item.id }); state.copies[item.id] = time(); log('evidence.copy', item.id)
    state.integrityStatement[item.id] = item.recordedSha256 === item.sha256 ? 'verified' : 'mismatch'
    if (item.recordedSha256 !== item.sha256) state.mismatchNotes[item.id] = 'The calculated SHA-256 differs from the acquisition record; treated as an exception.'
  }
  for (const setting of truth.clocks) state.clocks[setting.evidence] = { offsetMinutes: setting.offsetMinutes, skewSeconds: setting.skewSeconds, year: setting.year ?? null, note: 'From the acquisition record' }
  for (const step of truth.procedures) log(step.ops[0], step.ref ?? null)
  state.bookmarks = truth.keyEvidence.map(key => ({ ref: key.ref, label: key.label, relevance: 'relevant', note: key.why }))
  state.timeline = truth.timeline.map((event, index) => ({ id: `e${index}`, ref: event.ref, ms: fromIso(event.utc).ms, text: event.label, raw: '' }))
  for (const task of manifest.tasks) state.answers[task.id] = truth.answers[task.id].accept[0]
  for (const claim of manifest.claims) { const key = truth.claims[claim.id]; state.claims[claim.id] = { classification: key.classification, confidence: key.confidence[0], refs: key.refs, limitation: 'Another explanation remains possible.' } }
  state.notes = Array.from({ length: truth.minimumNotes }, (_, index) => ({ id: `n${index}`, kind: 'observation', text: `Observation ${index + 1}: recorded while examining the evidence.` }))
  for (const section of manifest.reportSections) state.report[section.id] = FILLER
  for (const item of manifest.evidence) {
    state.custody = appendCustody(state.custody, { time: time(), action: 'examined', item: item.id, by: 'Examiner' })
    state.verifications[item.id].after = { ...dispatch(engine, 'evidence.verify', { ref: item.id }), at: time() }
  }
  return state
}

/** The same for a guided lab: every answer given and every action done. `exercise` limits it to one course. */
export function referenceLab(manifest, truth, engine, exercise = null) {
  const state = emptyState(manifest.id, manifest.version)
  let clock = Date.UTC(2026, 5, 1)
  const time = () => new Date(clock += 1000).toISOString()
  const tools = {
    log: (op, ref) => state.activity.push({ op, ref, at: time() }),
    verify(id, when) { state.verifications[id] = { ...state.verifications[id], [when]: { ...dispatch(engine, 'evidence.verify', { ref: id }), at: time() } } },
    copy(id) { dispatch(engine, 'evidence.copy', { ref: id }); state.copies[id] = time() },
    custody(action, item) { state.custody = appendCustody(state.custody, { time: time(), action, item, by: 'Examiner', ...(action === 'received' ? { from: manifest.evidence.find(entry => entry.id === item).acquisition.acquiredBy, to: 'Examiner' } : {}) }) },
    clock(id) { const key = truth.clocks.find(entry => entry.evidence === id); state.clocks[id] = { offsetMinutes: key.offsetMinutes, skewSeconds: key.skewSeconds, year: key.year ?? null, note: '' } },
  }
  for (const task of manifest.tasks) {
    if (exercise && task.group !== exercise) continue
    const key = truth.answers[task.id]
    if (key.kind === 'action') for (const condition of key.conditions) meetCondition(condition, state, tools)
    else state.answers[task.id] = key.accept[0]
  }
  return state
}
