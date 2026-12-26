/**
 * Investigation scoring (docs/DIGITAL_FORENSICS.md §7.1). Pure: `scoreCase(truth, manifest, state)`.
 * It grades structured answers. It does not read prose for meaning, and the result says what each point was for.
 */
import { evidenceOf, sameRef, sourcesOf, within } from './refs.js'
import { fromIso } from './time.js'
import { normalizeHash } from './hash.js'
import { verifyCustody } from './custody.js'
import { actionDone } from './actions.js'

export const PASS_MARK = 80
export const WEIGHTS = [
  ['identification', 'Evidence identification', 20],
  ['procedures', 'Correct analytical procedures', 20],
  ['integrity', 'Evidence integrity and documentation', 15],
  ['timeline', 'Timeline accuracy', 15],
  ['technical', 'Technical findings', 15],
  ['reasoning', 'Reasoning and conclusions', 10],
  ['report', 'Report quality', 5],
]
/**
 * Result messages as templates, so the interface can show them in the learner's language: `say` returns `{ text, values }`, and
 * a text value (a label or a question of the case) is translated separately.
 */
export const SCORE_TEXT = {
  found: '{found} of {total} key artifacts marked as relevant',
  noise: '{count} marked as relevant without bearing on the case (each costs half an artifact)',
  item: '{label}',
  verifyFirst: 'Hashes checked before analysis',
  workingCopies: 'Analysis ran on working copies',
  clock: 'Clock setting for {item}',
  procedures: '{done} of {total} procedures recorded',
  before: 'Not verified before analysis: {items}',
  after: 'Not verified after analysis: {items}',
  custody: 'Custody entries for receipt and examination missing: {items}',
  mismatch: 'Hash mismatch not documented: {items}',
  notes: 'Fewer than {count} investigation notes',
  integrity: 'Before {before}%, after {after}%, custody {custody}%, documentation {documentation}%',
  missing: 'Missing: {label}',
  wrongTime: 'Wrong UTC time: {label}',
  extra: 'Timeline entries that do not belong to the incident: {count}',
  timeline: '{credit} of {total} key events placed at the right UTC time',
  technical: '{correct} of {total} questions answered correctly',
  notAssessed: 'Not assessed: {label}',
  classification: 'Classification: {label}',
  confidence: 'Confidence: {label}',
  reasoning: '{credit} of {total} statements judged as the evidence allows',
  sections: '{done} of {total} sections written',
  section: 'Section missing or too short: {label}',
  uncited: 'The report text cites no evidence item',
  unsupported: 'Unsupported conclusion: {label}',
  irrelevant: 'References do not bear on: {label}',
  unreferenced: 'No evidence reference for: {label}',
  falseMatch: '{item} was reported as verified although its hash does not match the acquisition record',
  unverified: '{item} was reported as verified without a verification',
  uncertainty: 'No limitation or alternative explanation is documented',
}
const say = (key, values = {}) => ({ text: SCORE_TEXT[key], values })
const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value))
const percent = value => Math.round(value * 100)
const round = value => Math.round(value * 10) / 10
const hasText = (value, length = 40) => String(value ?? '').trim().length >= length

const cleanText = value => String(value ?? '').trim().toLowerCase().replace(/^["'`]+|["'`.]+$/g, '').replace(/\s+/g, ' ')
/** Checks one typed answer against its key: `{ kind, accept, toleranceSeconds, tolerance }`. */
export function checkAnswer(key, value) {
  const given = String(value ?? '').trim()
  if (!given) return false
  if (key.kind === 'time') {
    const stamp = fromIso(given.replace(/\s*(?:UTC|Z)$/i, 'Z').replace(/^(\S+)\s+(\d)/, '$1T$2')) ?? fromIso(given)
    return Boolean(stamp) && key.accept.some(item => Math.abs(fromIso(item).ms - stamp.ms) <= (key.toleranceSeconds ?? 1) * 1000)
  }
  if (key.kind === 'hash') return key.accept.some(item => normalizeHash(item) === normalizeHash(given))
  if (key.kind === 'number') { const number = Number(given.replace(/[,_\s]/g, '')); return Number.isFinite(number) && key.accept.some(item => Math.abs(Number(item) - number) <= (key.tolerance ?? 0)) }
  if (key.kind === 'ref') return key.accept.some(item => sameRef(item, given))
  return key.accept.some(item => cleanText(item) === cleanText(given))
}

/** A file that was carved, extracted or merged counts for the artifact it came from; `derived` names the SHA-256 of expected ones. */
const matches = (target, ref, origins) => sourcesOf(ref, origins).some(one => [target.ref, ...(target.also ?? [])].some(item => sameRef(item, one) || within(one, item)) || (target.derived ?? []).includes(origins?.[one]?.sha256))
const inside = (ref, targets, origins) => sourcesOf(ref, origins).some(one => targets.some(target => within(one, target)))

function identification(truth, state) {
  const relevant = state.bookmarks.filter(item => item.relevance === 'relevant')
  const found = truth.keyEvidence.filter(key => relevant.some(item => matches(key, item.ref, state.origins)))
  const noise = relevant.filter(item => !truth.keyEvidence.some(key => matches(key, item.ref, state.origins)) && !inside(item.ref, truth.acceptable ?? [], state.origins))
  const share = clamp((found.length - noise.length * 0.5) / truth.keyEvidence.length)
  return { share, detail: [say('found', { found: found.length, total: truth.keyEvidence.length }), ...(noise.length ? [say('noise', { count: noise.length })] : [])], missed: truth.keyEvidence.filter(key => !found.includes(key)).map(key => say('item', { label: key.label })) }
}

/** An item was verified before anything else was done to it, then analysed on a copy. */
function firstIndex(activity, test) { const index = activity.findIndex(test); return index < 0 ? Infinity : index }
const ANALYSIS = /^(?!evidence\.|case\.|register\.|custody\.|note\.|clock\.|bookmark\.|report\.)/
function procedures(truth, manifest, state) {
  const activity = state.activity, checks = []
  const used = manifest.evidence.filter(item => activity.some(entry => entry.ref && evidenceOf(entry.ref) === item.id && ANALYSIS.test(entry.op)))
  checks.push([say('verifyFirst'), used.length > 0 && used.every(item => firstIndex(activity, entry => entry.op === 'evidence.verify' && entry.ref === item.id) < firstIndex(activity, entry => entry.ref && evidenceOf(entry.ref) === item.id && ANALYSIS.test(entry.op)))])
  checks.push([say('workingCopies'), used.length > 0 && used.every(item => state.copies[item.id])])
  for (const clock of truth.clocks ?? []) {
    const set = state.clocks[clock.evidence]
    checks.push([say('clock', { item: clock.evidence }), Boolean(set) && Number(set.offsetMinutes) === clock.offsetMinutes && Math.abs((Number(set.skewSeconds) || 0) - (clock.skewSeconds ?? 0)) <= (clock.toleranceSeconds ?? 2)])
  }
  for (const step of truth.procedures) checks.push([say('item', { label: step.label }), activity.some(entry => step.ops.includes(entry.op) && (!step.ref || (entry.ref && inside(entry.ref, [step.ref], state.origins))))])
  const done = checks.filter(([, ok]) => ok).length
  return { share: done / checks.length, detail: [say('procedures', { done, total: checks.length })], missed: checks.filter(([, ok]) => !ok).map(([label]) => label) }
}

function integrity(truth, manifest, state) {
  const items = manifest.evidence, missed = []
  const part = (ids, key) => { if (ids.length) missed.push(say(key, { items: ids.join(', ') })); return 1 - ids.length / items.length }
  const before = part(items.filter(item => !state.verifications[item.id]?.before).map(item => item.id), 'before')
  const after = part(items.filter(item => !state.verifications[item.id]?.after).map(item => item.id), 'after')
  const chain = verifyCustody(state.custody).ok
  const custody = part(items.filter(item => !(chain && ['received', 'examined'].every(action => state.custody.some(entry => entry.item === item.id && entry.action === action)))).map(item => item.id), 'custody')
  const mismatched = items.filter(item => item.recordedSha256 && item.recordedSha256 !== item.sha256)
  const documented = mismatched.filter(item => hasText(state.mismatchNotes[item.id], 20))
  const notes = clamp(state.notes.length / (truth.minimumNotes ?? 2))
  if (documented.length < mismatched.length) missed.push(say('mismatch', { items: mismatched.filter(item => !documented.includes(item)).map(item => item.id).join(', ') }))
  if (notes < 1) missed.push(say('notes', { count: truth.minimumNotes ?? 2 }))
  const documentation = mismatched.length ? (notes + documented.length / mismatched.length) / 2 : notes
  return { share: before * 0.3 + after * 0.25 + custody * 0.25 + documentation * 0.2, detail: [say('integrity', { before: percent(before), after: percent(after), custody: percent(custody), documentation: percent(documentation) })], missed }
}

function timeline(truth, state) {
  const keys = truth.timeline, used = new Set(), missed = []
  let credit = 0
  for (const key of keys) {
    const options = state.timeline.filter(event => matches(key, event.ref, state.origins) && !used.has(event.id))
    const exact = options.find(event => event.ms !== null && Math.abs(event.ms - fromIso(key.utc).ms) <= (key.toleranceSeconds ?? 1) * 1000)
    const event = exact ?? options[0]
    if (!event) { missed.push(say('missing', { label: key.label })); continue }
    used.add(event.id); credit += exact ? 1 : 0.25
    if (!exact) missed.push(say('wrongTime', { label: key.label }))
  }
  const extra = state.timeline.filter(event => !used.has(event.id) && !keys.some(key => matches(key, event.ref, state.origins)) && !inside(event.ref, truth.timelineAcceptable ?? truth.acceptable ?? [], state.origins))
  if (extra.length) missed.push(say('extra', { count: extra.length }))
  return { share: clamp((credit - extra.length * 0.25) / keys.length), detail: [say('timeline', { credit: round(credit), total: keys.length })], missed }
}

function technical(truth, manifest, state) {
  const wrong = manifest.tasks.filter(task => !checkAnswer(truth.answers[task.id], state.answers[task.id]))
  return { share: 1 - wrong.length / manifest.tasks.length, detail: [say('technical', { correct: manifest.tasks.length - wrong.length, total: manifest.tasks.length })], missed: wrong.map(task => say('item', { label: task.prompt })) }
}

const ADJACENT = { confirmed: 'supported', supported: 'confirmed' }
function reasoning(truth, manifest, state) {
  let credit = 0
  const missed = []
  for (const claim of manifest.claims) {
    const key = truth.claims[claim.id], given = state.claims[claim.id]
    if (!given?.classification) { missed.push(say('notAssessed', { label: claim.text })); continue }
    const base = given.classification === key.classification ? 1 : ADJACENT[given.classification] === key.classification ? 0.5 : 0
    const calibrated = !key.confidence || key.confidence.includes(given.confidence)
    credit += Math.max(0, base - (base && !calibrated ? 0.25 : 0))
    if (base < 1) missed.push(say('classification', { label: claim.text }))
    else if (!calibrated) missed.push(say('confidence', { label: claim.text }))
  }
  return { share: credit / manifest.claims.length, detail: [say('reasoning', { credit: round(credit), total: manifest.claims.length })], missed }
}

function report(manifest, state) {
  const sections = manifest.reportSections, empty = sections.filter(section => !hasText(state.report[section.id], section.minimum ?? 40))
  const everything = sections.map(section => state.report[section.id] ?? '').join(' ')
  const cites = /\b(?:EV|DV)-\d{3}\b/.test(everything)
  return { share: (1 - empty.length / sections.length) * 0.7 + (cites ? 0.3 : 0), detail: [say('sections', { done: sections.length - empty.length, total: sections.length })], missed: [...empty.map(section => say('section', { label: section.title })), ...(cites ? [] : [say('uncited')])] }
}

function penalties(truth, manifest, state) {
  const out = []
  let unsupported = 0, unreferenced = 0
  for (const claim of manifest.claims) {
    const key = truth.claims[claim.id], given = state.claims[claim.id]
    if (!given?.classification) continue
    if (['confirmed', 'supported'].includes(given.classification) && ['inconclusive', 'contradicted'].includes(key.classification)) { unsupported++; out.push({ id: 'unsupported', points: unsupported > 4 ? 0 : 5, ...say('unsupported', { label: claim.text }) }) }
    if (given.classification !== 'inconclusive') {
      const refs = given.refs ?? [], valid = refs.filter(ref => sourcesOf(ref, state.origins).some(one => key.refs.some(target => within(one, target) || within(target, one))))
      if (!valid.length) { unreferenced++; out.push({ id: 'reference', points: unreferenced > 4 ? 0 : 3, ...say(refs.length ? 'irrelevant' : 'unreferenced', { label: claim.text }) }) }
    }
  }
  for (const item of manifest.evidence) {
    const mismatch = item.recordedSha256 && item.recordedSha256 !== item.sha256
    if (state.integrityStatement[item.id] === 'verified' && (mismatch || !state.verifications[item.id]?.before)) out.push({ id: 'integrity', points: 10, ...say(mismatch ? 'falseMatch' : 'unverified', { item: item.id }) })
  }
  if (truth.uncertainty && !hasText(state.report.limitations) && !Object.values(state.claims).some(claim => hasText(claim.limitation, 15))) out.push({ id: 'uncertainty', points: 5, ...say('uncertainty') })
  return out.filter(item => item.points > 0)
}

export function emptyState(caseId, version = 1) {
  return {
    version: 1, caseId, caseVersion: version, status: 'open', verifications: {}, copies: {}, clocks: {}, mismatchNotes: {}, integrityStatement: {},
    bookmarks: [], timeline: [], answers: {}, claims: {}, findings: [], notes: [], report: {}, custody: [], activity: [], origins: {},
  }
}

export function scoreCase(truth, manifest, state) {
  const results = {
    identification: identification(truth, state), procedures: procedures(truth, manifest, state), integrity: integrity(truth, manifest, state),
    timeline: timeline(truth, state), technical: technical(truth, manifest, state), reasoning: reasoning(truth, manifest, state), report: report(manifest, state),
  }
  const criteria = WEIGHTS.map(([id, label, weight]) => ({ id, label, weight, earned: round(weight * clamp(results[id].share)), detail: results[id].detail, missed: results[id].missed }))
  const deducted = penalties(truth, manifest, state)
  const subtotal = criteria.reduce((sum, item) => sum + item.earned, 0), lost = deducted.reduce((sum, item) => sum + item.points, 0)
  const total = Math.max(0, Math.round(subtotal - lost))
  // Some investigations end with a peer review: questions of another examiner, answered from the evidence.
  const questions = manifest.tasks.filter(task => task.group === 'peer-review')
  const review = questions.length ? questions.every(task => checkAnswer(truth.answers[task.id], state.answers[task.id])) : null
  return { total, passed: total >= PASS_MARK, passMark: PASS_MARK, criteria, penalties: deducted, review }
}

/** Tasks of one exercise of a guided lab; `exercise` is a course id, and packs without exercises use every task. */
export const labTasks = (manifest, exercise = null) => exercise && manifest.tasks.some(task => task.group === exercise) ? manifest.tasks.filter(task => task.group === exercise) : manifest.tasks

/** Progress of a guided lab: typed answers, and actions read from the saved work. */
export function scoreLab(truth, manifest, state, exercise = null) {
  const done = (key, id) => key.kind === 'action' ? actionDone(key, { state, truth }) : checkAnswer(key, state.answers[id])
  const results = labTasks(manifest, exercise).map(task => ({ id: task.id, correct: done(truth.answers[task.id], task.id) }))
  const correct = results.filter(item => item.correct).length
  return { correct, total: results.length, complete: correct === results.length, results }
}
