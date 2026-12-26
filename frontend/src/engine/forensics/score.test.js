// Rules of the score that a single case does not exercise (docs/DIGITAL_FORENSICS.md §7.1).
import { describe, expect, it } from 'vitest'
import { checkAnswer, emptyState, labTasks, scoreCase, scoreLab } from './score.js'

const manifest = {
  id: 'c', evidence: [{ id: 'EV-001', sha256: 'a'.repeat(64), recordedSha256: 'a'.repeat(64) }],
  tasks: [{ id: 't1', prompt: 'One', group: 'course-a' }, { id: 't2', prompt: 'Two', group: 'peer-review' }],
  claims: [{ id: 'c1', text: 'It happened' }, { id: 'c2', text: 'Ana did it' }], reportSections: [{ id: 'summary', title: 'Summary' }, { id: 'limitations', title: 'Limitations' }],
}
const truth = {
  keyEvidence: [{ ref: 'EV-001#L1', label: 'first' }, { ref: 'EV-001#L2', label: 'second' }], acceptable: ['EV-001#L3'], clocks: [], procedures: [{ label: 'Opened the log', ops: ['records.open'] }], minimumNotes: 1, uncertainty: true,
  timeline: [{ ref: 'EV-001#L1', label: 'start', utc: '2026-03-02T14:00:00Z' }, { ref: 'EV-001#L2', label: 'end', utc: '2026-03-02T15:00:00Z' }],
  answers: { t1: { kind: 'text', accept: ['ana'] }, t2: { kind: 'text', accept: ['no'] } },
  claims: { c1: { classification: 'confirmed', confidence: ['high'], refs: ['EV-001#L1'] }, c2: { classification: 'inconclusive', confidence: ['low', 'medium'], refs: ['EV-001#L2'] } },
}
const state = change => Object.assign(emptyState('c'), change)
const criterion = (result, id) => result.criteria.find(item => item.id === id)

describe('answers', () => {
  it('accepts the usual spellings of one value and nothing else', () => {
    expect(checkAnswer({ kind: 'text', accept: ['srv-01'] }, ' "SRV-01". ')).toBe(true)
    expect(checkAnswer({ kind: 'time', accept: ['2026-03-02T14:05:09Z'], toleranceSeconds: 2 }, '2026-03-02 14:05:10 UTC')).toBe(true)
    expect(checkAnswer({ kind: 'time', accept: ['2026-03-02T14:05:09Z'] }, '2026-03-02T21:05:09+07:00')).toBe(true)
    expect(checkAnswer({ kind: 'time', accept: ['2026-03-02T14:05:09Z'] }, '2026-03-02 21:05:09')).toBe(false)
    expect(checkAnswer({ kind: 'number', accept: ['12345'], tolerance: 1 }, '12,346')).toBe(true)
    expect(checkAnswer({ kind: 'number', accept: ['0'] }, 'none')).toBe(false)
    expect(checkAnswer({ kind: 'hash', accept: ['A'.repeat(64)] }, `sha256: ${'a'.repeat(64)}`)).toBe(true)
    expect(checkAnswer({ kind: 'hash', accept: ['A'.repeat(64)] }, 'aaaa')).toBe(false)
    expect(checkAnswer({ kind: 'ref', accept: ['EV-001#L1'] }, 'EV-001#L1')).toBe(true)
    expect(checkAnswer({ kind: 'text', accept: ['x'] }, '  ')).toBe(false)
  })
})

describe('case score', () => {
  it('charges for irrelevant bookmarks but not for acceptable ones', () => {
    const mark = refs => criterion(scoreCase(truth, manifest, state({ bookmarks: refs.map(ref => ({ ref, relevance: 'relevant' })) })), 'identification').earned
    expect([mark(['EV-001#L1', 'EV-001#L2']), mark(['EV-001#L1', 'EV-001#L2', 'EV-001#L3']), mark(['EV-001#L1', 'EV-001#L2', 'EV-001#L9']), mark(['EV-001'])]).toEqual([20, 20, 15, 0])
  })

  it('credits a carved or merged file to the evidence it came from', () => {
    const disk = { ...truth, keyEvidence: [{ ref: 'EV-001:/p2:/$Unallocated', label: 'free space' }, { ref: 'EV-001:/p1', label: 'plan', derived: ['b'.repeat(64)] }], acceptable: ['EV-002:/notes.txt'] }
    const origins = {
      'DV-001': { parent: 'EV-001:/p2:/$Unallocated', sha256: 'a'.repeat(64) }, 'DV-002': { parent: 'EV-003', sha256: 'b'.repeat(64) },
      'DV-003': { parent: 'EV-002', sha256: 'c'.repeat(64) }, 'DV-004': { parent: 'DV-003:/old.zip', sha256: 'd'.repeat(64) },
    }
    const mark = refs => criterion(scoreCase(disk, manifest, state({ origins, bookmarks: refs.map(ref => ({ ref, relevance: 'relevant' })) })), 'identification').earned
    // Carved from the key area; named by its hash; the accepted note inside a merged disk; then a file without bearing on the case.
    expect([mark(['DV-001']), mark(['DV-001', 'DV-002']), mark(['DV-001', 'DV-002', 'DV-003:/notes.txt#L2']), mark(['DV-001', 'DV-002', 'DV-004'])]).toEqual([10, 20, 20, 15])
    expect(criterion(scoreCase(disk, manifest, state({ bookmarks: [{ ref: 'DV-001', relevance: 'relevant' }] })), 'identification').earned).toBe(0)
    const cited = scoreCase({ ...truth, claims: { ...truth.claims, c1: { classification: 'confirmed', refs: ['EV-003:/a.log'] } } }, manifest, state({ origins, claims: { c1: { classification: 'confirmed', confidence: 'high', refs: ['DV-002:/a.log#L1'] } } }))
    expect(cited.penalties.filter(item => item.id === 'reference')).toEqual([])
  })

  it('gives a quarter for the right event at the wrong time', () => {
    const at = hours => ({ id: `e${hours}`, ref: 'EV-001#L1', ms: Date.UTC(2026, 2, 2, hours), text: '' })
    const earned = events => criterion(scoreCase(truth, manifest, state({ timeline: events })), 'timeline').earned
    expect([earned([at(14)]), earned([at(21)]), earned([])]).toEqual([7.5, 1.9, 0])
  })

  it('counts a neighbouring classification as half and an overclaim as a penalty', () => {
    const judge = claims => scoreCase(truth, manifest, state({ claims }))
    const exact = judge({ c1: { classification: 'confirmed', confidence: 'high', refs: ['EV-001#L1'] }, c2: { classification: 'inconclusive', confidence: 'low', refs: [] } })
    expect(criterion(exact, 'reasoning').earned).toBe(10)
    expect(criterion(judge({ c1: { classification: 'supported', confidence: 'high', refs: ['EV-001#L1'] } }), 'reasoning').earned).toBe(2.5)
    expect(criterion(judge({ c1: { classification: 'confirmed', confidence: 'low', refs: ['EV-001#L1'] } }), 'reasoning').earned).toBe(3.8)
    const penalties = judge({ c2: { classification: 'confirmed', confidence: 'high', refs: ['EV-002'] } }).penalties.map(item => item.id)
    expect(penalties).toEqual(['unsupported', 'reference', 'uncertainty'])
  })

  it('never calls an unverified item verified and never drops below zero', () => {
    const result = scoreCase(truth, manifest, state({ integrityStatement: { 'EV-001': 'verified' } }))
    expect(result.penalties).toContainEqual(expect.objectContaining({ id: 'integrity', points: 10 }))
    expect(result).toMatchObject({ total: 0, passed: false })
  })

  it('reports the peer review apart from the points', () => {
    expect(scoreCase(truth, manifest, state({ answers: { t1: 'ana' } })).review).toBe(false)
    expect(scoreCase(truth, manifest, state({ answers: { t2: 'No' } })).review).toBe(true)
    expect(scoreCase(truth, { ...manifest, tasks: [manifest.tasks[0]] }, state({})).review).toBeNull()
  })
})

describe('guided labs', () => {
  it('scores the exercise of one course, or every task of a pack without exercises', () => {
    expect(labTasks(manifest, 'course-a').map(task => task.id)).toEqual(['t1'])
    expect(labTasks(manifest, 'course-z')).toHaveLength(2)
    expect(scoreLab(truth, manifest, state({ answers: { t1: 'ANA' } }), 'course-a')).toMatchObject({ correct: 1, total: 1, complete: true })
    expect(scoreLab(truth, manifest, state({ answers: { t1: 'ANA' } }))).toMatchObject({ correct: 1, total: 2, complete: false })
  })
})
