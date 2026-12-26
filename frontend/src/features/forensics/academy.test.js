import { describe, expect, it } from 'vitest'
import { competencyProgress, completionOf, dependents, filterCourses, levelProgress, missingPrerequisites, nextCourse, relatedCourses, tierProgress } from './academy.js'
import { TIERS } from './content.js'

const course = (id, level, extra = {}) => ({ id, code: id.toUpperCase(), title: id, summary: '', level, order: 0, domain: 'disk', os: ['any'], tools: [], mode: 'balanced', minutes: 80, prerequisites: [], lessons: [1, 2, 3, 4], exam: { passPercent: 80 }, ...extra })
const COURSES = [course('b1', 'beginner', { order: 1 }), course('b2', 'beginner', { order: 2, prerequisites: ['b1'], os: ['windows'], tools: ['autopsy'] }), course('i1', 'intermediate', { order: 3, prerequisites: ['b2'], mode: 'hands-on', minutes: 95 }), course('a1', 'advanced', { order: 4, prerequisites: ['i1'], domain: 'cloud' }), course('a2', 'advanced', { order: 5, domain: 'mobile' }), course('a3', 'advanced', { order: 6, domain: 'mobile' }), course('e1', 'expert', { order: 7, minutes: 110 })]
const CASES = [{ id: 'm1', level: 'beginner', kind: 'mission' }, { id: 'lab-x', level: 'beginner', kind: 'lab' }, ...['i-1', 'i-2', 'i-3', 'i-4'].map(id => ({ id, level: 'intermediate', kind: 'mission' })), { id: 'compromised-infrastructure', level: 'advanced', kind: 'mission' }, { id: 'multi-environment', level: 'expert', kind: 'mission' }]
const EXERCISES = [{ id: 'easy', level: 'beginner' }, { id: 'parser', level: 'expert' }]
const exam = (...ids) => Object.fromEntries(ids.map(id => [id, { read: [], attempts: 1, bestPercent: 80 }]))
const won = (...ids) => Object.fromEntries(ids.map(id => [id, { passed: true }]))
const context = (progress = {}, results = {}, python = {}) => ({ courses: COURSES, cases: CASES, exercises: EXERCISES, progress, results, python })
const earned = (...args) => tierProgress(TIERS, context(...args)).filter(tier => tier.earned).map(tier => tier.id)

describe('tiers', () => {
  it('asks for exams and investigations, and never skips a tier', () => {
    expect(earned()).toEqual([])
    expect(earned(exam('b1', 'b2'))).toEqual([])
    expect(earned(exam('b1', 'b2'), won('m1'))).toEqual(['foundation'])
    // A finished guided laboratory is practice, not an investigation.
    expect(earned(exam('b1', 'b2'), won('lab-x'))).toEqual([])
    expect(earned(exam('i1'), won('i-1', 'i-2', 'i-3'))).toEqual([])
    expect(earned(exam('b1', 'b2', 'i1'), won('m1', 'i-1', 'i-2'))).toEqual(['foundation'])
    expect(earned(exam('b1', 'b2', 'i1'), won('m1', 'i-1', 'i-2', 'i-3'))).toEqual(['foundation', 'practitioner'])
  })

  it('accepts any one complete specialist domain and needs peer review and code for the last tier', () => {
    const base = exam('b1', 'b2', 'i1'), missions = won('m1', 'i-1', 'i-2', 'i-3', 'compromised-infrastructure')
    expect(earned({ ...base, ...exam('a2') }, missions)).toHaveLength(2)
    expect(earned({ ...base, ...exam('a1') }, missions)).toHaveLength(3)
    const all = { ...base, ...exam('a1', 'e1') }, capstone = { ...missions, 'multi-environment': { passed: true, review: false } }
    expect(earned(all, capstone, { parser: { passed: true, hidden: true } })).toHaveLength(3)
    capstone['multi-environment'].review = true
    expect(earned(all, capstone, { parser: { passed: true, hidden: false }, easy: { passed: true, hidden: true } })).toHaveLength(3)
    expect(earned(all, capstone, { parser: { passed: true, hidden: true } })).toEqual(['foundation', 'practitioner', 'specialist', 'research-expert'])
  })

  it('has one check for each published requirement', () => {
    for (const tier of tierProgress(TIERS, context())) for (const item of tier.requirements) expect(item, `${tier.id}: ${item.text}`).toMatchObject({ value: expect.any(Number), total: expect.any(Number), met: false })
  })
})

describe('levels, competencies and recommendations', () => {
  it('counts exams, lessons and investigations of a level', () => {
    expect(levelProgress('beginner', context({ b1: { read: ['l1', 'l2'], bestPercent: 100 } }, won('m1', 'lab-x')))).toEqual({ courses: 2, passed: 1, lessons: 8, read: 2, missions: 1, solved: 1 })
  })

  it('does not award a competency for exams alone', () => {
    const skill = { courses: ['b1', 'b2'], practicals: ['lab-x/b1', 'python/easy'] }
    expect(competencyProgress(skill, context(exam('b1', 'b2')))).toEqual({ exams: 2, practicals: 0, demonstrated: false, begun: true })
    expect(competencyProgress(skill, context(exam('b1', 'b2'), won('lab-x/b1'), { easy: { passed: true } })).demonstrated).toBe(true)
    expect(competencyProgress(skill, context(exam('b1'), won('lab-x/b1'), { easy: { passed: true } })).demonstrated).toBe(false)
  })

  it('recommends a started course, then the first one that is ready', () => {
    expect(nextCourse(COURSES, {}).id).toBe('b1')
    expect(nextCourse(COURSES, exam('b1')).id).toBe('b2')
    expect(nextCourse(COURSES, { ...exam('b1'), e1: { read: ['l1'], attempts: 0 } }).id).toBe('e1')
    expect(nextCourse(COURSES, exam(...COURSES.map(item => item.id)))).toBeNull()
    expect(missingPrerequisites(COURSES[2], COURSES, exam('b1')).map(item => item.id)).toEqual(['b2'])
    expect(dependents(COURSES[0], COURSES).map(item => item.id)).toEqual(['b2'])
    expect(relatedCourses(COURSES[4], COURSES).map(item => item.id)).toEqual(['a3'])
    expect([completionOf(COURSES[0], exam('b1').b1), completionOf(COURSES[0], { read: ['x'] }), completionOf(COURSES[0], undefined)]).toEqual(['passed', 'started', 'new'])
  })
})

describe('course discovery', () => {
  const ids = (filters, progress = {}) => filterCourses(COURSES, progress, filters).map(item => item.id)
  it('combines filters and treats a system-neutral course as fitting every system', () => {
    expect(ids({})).toHaveLength(7)
    expect(ids({ level: 'advanced', domain: 'mobile' })).toEqual(['a2', 'a3'])
    expect(ids({ os: 'windows' })).toHaveLength(7)
    expect(ids({ os: 'linux' })).not.toContain('b2')
    expect(ids({ os: 'any' })).not.toContain('b2')
    expect(ids({ tool: 'autopsy' })).toEqual(['b2'])
    expect(ids({ mode: 'hands-on' })).toEqual(['i1'])
    expect([ids({ time: 'short' }).length, ids({ time: 'medium' }), ids({ time: 'long' })]).toEqual([5, ['i1'], ['e1']])
    expect(ids({ q: ' B1 ' })).toEqual(['b1'])
  })
  it('knows prerequisites and completion', () => {
    expect(ids({ needs: 'none' })).toEqual(['b1', 'a2', 'a3', 'e1'])
    expect(ids({ needs: 'ready' }, exam('b1'))).toEqual(['b1', 'b2', 'a2', 'a3', 'e1'])
    expect(ids({ status: 'passed' }, exam('b1'))).toEqual(['b1'])
    expect(ids({ status: 'new' }, exam('b1'))).toHaveLength(6)
  })
})
