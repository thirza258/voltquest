// Every case, proved from its bytes (docs/DIGITAL_FORENSICS.md §2.8, §7.1): packs match their manifests, every answer
// is what the engine reads from the evidence, every reference resolves, and scoring behaves as documented.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createState, dispatch, pick } from './dispatch.js'
import { referenceLab, referenceState } from './reference.js'
import { checkAnswer, emptyState, scoreCase, scoreLab, PASS_MARK, WEIGHTS } from './score.js'
import { formatRef, parseRef, sameRef, within } from './refs.js'
import { fromIso } from './time.js'
import { evidenceManifest, reportMarkdown } from './report.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../content/digital-forensics')
const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))
const index = read('cases.json').cases
/** While a case is being written: `VQ_CASE=dns-mystery npx vitest run src/engine/forensics/cases.test.js`. */
const only = process.env.VQ_CASE?.split(',') ?? null

function openCase(id) {
  const manifest = read(`cases/${id}.json`), truth = read(`truth/${id}.json`), state = createState()
  dispatch(state, 'case.open', { manifest, pack: new Uint8Array(fs.readFileSync(path.join(root, `packs/${id}.zip`))) })
  return { manifest, truth, state }
}
const copyAll = (state, manifest) => { for (const item of manifest.evidence) dispatch(state, 'evidence.copy', { ref: item.id }) }
const clocksOf = truth => Object.fromEntries(truth.clocks.map(clock => [clock.evidence, clock]))

describe('case index', () => {
  it('lists every case file once with a pack and a truth file', () => {
    const ids = index.map(item => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const folder of ['cases', 'truth']) expect(fs.readdirSync(path.join(root, folder)).map(file => file.replace('.json', '')).sort()).toEqual([...ids].sort())
    expect(fs.readdirSync(path.join(root, 'packs')).map(file => file.replace('.zip', '')).sort()).toEqual([...ids].sort())
  })
})

describe.each(index.filter(item => !only || only.includes(item.id)).map(item => [item.id, item]))('%s', (id, entry) => {
  // Opened when its tests start and released afterwards: all packs together would need a lot of memory.
  let manifest, truth, state, clocks
  beforeAll(() => { ({ manifest, truth, state } = openCase(id)); copyAll(state, manifest); clocks = clocksOf(truth) })
  afterAll(() => { manifest = truth = state = clocks = null })

  it('has a manifest whose hashes and sizes come from the packed bytes', () => {
    expect(manifest.version).toBe(truth.version)
    expect(manifest.synthetic).toBe(true)
    for (const item of manifest.evidence) {
      expect(item.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(dispatch(state, 'evidence.verify', { ref: item.id })).toMatchObject({ sha256: item.sha256, match: item.sha256 === item.recordedSha256 })
      expect(state.store.describe(item.id).size).toBe(item.size)
    }
  })

  it('proves every answer from the evidence', () => {
    for (const proof of truth.proofs) {
      const evidence = proof.args.ref?.slice(0, 6)
      const args = evidence && clocks[evidence] ? { clock: clocks[evidence], year: clocks[evidence].year ?? undefined, ...proof.args } : proof.args
      let actual
      try { actual = pick(dispatch(state, proof.op, args), proof.select) } catch (error) { throw new Error(`${proof.label}: ${error.message}`) }
      const expected = proof.equals
      if (typeof expected === 'string' && fromIso(expected) && fromIso(String(actual))) expect(Math.abs(fromIso(String(actual)).ms - fromIso(expected).ms), proof.label).toBeLessThan(1000)
      else expect(typeof expected === 'string' ? String(actual) : actual, proof.label).toEqual(expected)
    }
    for (const task of manifest.tasks) {
      const key = truth.answers[task.id]
      if (key.kind === 'action') continue
      expect(checkAnswer(key, key.accept[0]), task.id).toBe(true)
      expect(checkAnswer(key, 'certainly not the answer'), task.id).toBe(false)
      if (task.kind === 'choice') for (const option of task.options) expect(checkAnswer(key, option.id), `${task.id} ${option.id}`).toBe(key.accept.includes(option.id))
    }
  })

  it('uses references that resolve', () => {
    const conditions = Object.values(truth.answers).flatMap(key => key.conditions ?? [])
    const refs = [...conditions.flatMap(item => [item.ref, ...(item.also ?? [])]).filter(Boolean), ...truth.keyEvidence.flatMap(key => [key.ref, ...(key.also ?? [])]), ...truth.acceptable, ...truth.timeline.flatMap(event => [event.ref, ...(event.also ?? [])]), ...Object.values(truth.claims).flatMap(claim => claim.refs), ...manifest.guide.flatMap(step => step.ref ? [step.ref] : [])]
    for (const ref of new Set(refs)) {
      const parsed = parseRef(ref)
      expect(parsed, ref).not.toBeNull()
      expect(formatRef(parsed), ref).toBe(ref)
      const target = formatRef({ ...parsed, record: null })
      expect(dispatch(state, 'fs.stat', { ref: target }), ref).toBeTruthy()
      if (parsed.record) expect(recordExists(state, target, ref, clocks), `${ref} exists`).toBe(true)
    }
  })

  if (entry.kind === 'lab') {
    it('completes when every answer is given and every action is done, and not before', () => {
      expect(scoreLab(truth, manifest, emptyState(id))).toMatchObject({ correct: 0, complete: false })
      expect(scoreLab(truth, manifest, referenceLab(manifest, truth, openCase(id).state))).toMatchObject({ correct: manifest.tasks.length, complete: true })
      for (const { id: course } of manifest.exercises) {
        const work = referenceLab(manifest, truth, openCase(id).state, course)
        expect(scoreLab(truth, manifest, work, course).complete, course).toBe(true)
        // Typing the answers without doing the work is not enough, and the other way round.
        expect(scoreLab(truth, manifest, { ...emptyState(id), answers: work.answers }, course).complete, `${course} without actions`).toBe(false)
        expect(scoreLab(truth, manifest, { ...work, answers: {} }, course).complete, `${course} without answers`).toBe(false)
      }
    })

    it('has events that the timeline tool finds at the expected UTC time', () => {
      for (const event of Object.values(truth.answers).flatMap(key => (key.conditions ?? []).filter(item => item.type === 'event'))) expect(eventTimes(state, event, clocks), event.ref).toContain(true)
    })
    return
  }

  it('places every reference event on the timeline at its UTC time', () => {
    for (const event of truth.timeline) expect(eventTimes(state, event, clocks), `${event.label} at ${event.utc}`).toContain(true)
  })

  it('scores the reference solution 100 and browsing alone as a failure', () => {
    const engine = openCase(id).state, solved = referenceState(manifest, truth, engine)
    const best = scoreCase(truth, manifest, solved)
    expect(best.penalties).toEqual([])
    expect(best.criteria.filter(item => item.earned !== item.weight)).toEqual([])
    expect(best.total).toBe(100)

    const browsing = emptyState(id)
    for (const item of manifest.evidence) { browsing.copies[item.id] = 'x'; for (const op of ['fs.list', 'records.open', 'fs.hash', 'fs.stat', 'timeline.collect']) browsing.activity.push({ op, ref: item.id }) }
    browsing.bookmarks = manifest.evidence.map(item => ({ ref: item.id, relevance: 'relevant' }))
    expect(scoreCase(truth, manifest, browsing).total).toBeLessThan(PASS_MARK / 2)

    const weaker = change => { const copy = structuredClone(solved); change(copy); return scoreCase(truth, manifest, copy) }
    const overclaimed = manifest.claims.find(claim => ['inconclusive', 'contradicted'].includes(truth.claims[claim.id].classification))
    expect(weaker(copy => { copy.claims[overclaimed.id].classification = 'confirmed' }).penalties).toContainEqual(expect.objectContaining({ id: 'unsupported', points: 5 }))
    expect(weaker(copy => { copy.claims[manifest.claims[0].id].refs = [] }).penalties).toContainEqual(expect.objectContaining({ id: 'reference', points: 3 }))
    expect(weaker(copy => { delete copy.verifications[manifest.evidence[0].id].before; copy.integrityStatement[manifest.evidence[0].id] = 'verified' }).penalties).toContainEqual(expect.objectContaining({ id: 'integrity', points: 10 }))
    if (truth.uncertainty) expect(weaker(copy => { copy.report.limitations = ''; for (const claim of Object.values(copy.claims)) claim.limitation = '' }).penalties).toContainEqual(expect.objectContaining({ id: 'uncertainty', points: 5 }))
    expect(weaker(copy => { for (const event of copy.timeline) event.ms += 7 * 3600000 }).criteria.find(item => item.id === 'timeline').earned).toBeLessThan(15 * 0.4)
    expect(weaker(copy => { copy.timeline = [] ; copy.answers = {} }).total).toBeLessThan(best.total - 25)
  })

  it('exports a report that keeps evidence, findings and custody apart', () => {
    const engine = openCase(id).state, solved = referenceState(manifest, truth, engine)
    const markdown = reportMarkdown(manifest, solved, { result: scoreCase(truth, manifest, solved) })
    for (const heading of ['Evidence register', 'Timeline', 'Assessed statements', 'Findings', 'Investigation notes', 'Chain of custody']) expect(markdown).toContain(`## ${heading}`)
    expect(markdown).toContain('synthetic')
    for (const key of truth.timeline) expect(markdown).toContain(key.ref)
    expect(evidenceManifest(manifest, solved).original.map(item => item.before.sha256)).toEqual(manifest.evidence.map(item => item.sha256))
  })
})

/** One boolean per timeline event of the artifact: whether it lies at the wanted time. Empty when it yields no event. */
function eventTimes(state, event, clocks) {
  const parsed = parseRef(event.ref)
  const container = parsed.steps.length && !parsed.record ? { ...parsed, steps: parsed.steps.slice(0, -1), entry: null } : { ...parsed, record: null }
  const { events } = dispatch(state, 'timeline.collect', { refs: [formatRef(container)], clocks })
  return events.filter(item => sameRef(item.ref, event.ref) || within(item.ref, event.ref)).map(item => item.ms !== null && Math.abs(item.ms - fromIso(event.utc).ms) <= (event.toleranceSeconds ?? 1) * 1000)
}

function recordExists(state, target, ref, clocks) {
  // Recovered rows have a view of their own, so that they never appear among the existing rows.
  const type = /#recovered\//.test(ref) && dispatch(state, 'fs.stat', { ref: target }).kind.type === 'sqlite' ? 'sqlite-recovered' : undefined
  const view = dispatch(state, 'records.open', { ref: target, limit: 5000, type, year: clocks[target.slice(0, 6)]?.year ?? undefined })
  return Boolean(view?.rows.some(row => sameRef(row.ref, ref)))
}

describe('scoring rules', () => {
  it('uses the weights of the specification', () => {
    expect(WEIGHTS.map(([, , weight]) => weight)).toEqual([20, 20, 15, 15, 15, 10, 5])
    expect(WEIGHTS.reduce((sum, [, , weight]) => sum + weight, 0)).toBe(100)
  })
})
