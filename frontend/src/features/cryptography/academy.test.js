import { describe, expect, it } from 'vitest'
import { dependents, earnedBadges, levelStatuses, missingPrerequisites, nextCourse, passed, totals } from './academy.js'
import { challengeComplete, checkAnswer, normalizeAnswer } from './challenges.js'

const course = (id, level, prerequisites = [], extra = {}) => ({
  id, level, prerequisites, exam: { passPercent: 80, questions: [1, 2, 3, 4, 5] }, lessons: [1, 2, 3, 4], practice: [1, 2, 3],
  challenge: { acceptance: ['a', 'b'] }, ...extra,
})
const LEVELS = [{ id: 'beginner' }, { id: 'intermediate' }, { id: 'advanced' }, { id: 'expert' }]
const COURSES = [course('b1', 'beginner'), course('b2', 'beginner', ['b1']), course('i1', 'intermediate', ['b2']), course('a1', 'advanced', ['i1']), course('e1', 'expert', ['a1'])]
const score = percent => ({ read: [], attempts: 1, bestPercent: percent, lastPercent: percent })

describe('academy progression', () => {
  it('unlocks a level only when every exam of the level before it is passed', () => {
    const none = levelStatuses(LEVELS, COURSES, {})
    expect(none.map(level => level.status)).toEqual(['available', 'locked', 'locked', 'locked'])
    const partly = levelStatuses(LEVELS, COURSES, { b1: score(100), b2: score(60) })
    expect(partly[0]).toMatchObject({ passedCount: 1, total: 2, status: 'available' })
    expect(partly[1].status).toBe('locked')
    const beginner = levelStatuses(LEVELS, COURSES, { b1: score(100), b2: score(80) })
    expect(beginner.map(level => level.status)).toEqual(['completed', 'available', 'locked', 'locked'])
    // Passing a later exam without the earlier level does not complete the later level.
    const skipped = levelStatuses(LEVELS, COURSES, { i1: score(100) })
    expect(skipped[1]).toMatchObject({ passedCount: 1, completed: false, status: 'locked' })
  })

  it('recommends the first unpassed course of an unlocked level', () => {
    const progress = { b1: score(100) }
    expect(nextCourse(COURSES, levelStatuses(LEVELS, COURSES, progress), progress).id).toBe('b2')
    const all = Object.fromEntries(COURSES.map(item => [item.id, score(90)]))
    expect(nextCourse(COURSES, levelStatuses(LEVELS, COURSES, all), all)).toBeNull()
  })

  it('derives badges, prerequisites, dependents and totals', () => {
    const badges = earnedBadges([{ id: 'x', courses: ['b1', 'b2'] }, { id: 'y', courses: ['e1'] }], COURSES, { b1: score(80), b2: score(95) })
    expect(badges.map(badge => [badge.id, badge.earned, badge.done])).toEqual([['x', true, 2], ['y', false, 0]])
    expect(missingPrerequisites(COURSES[2], COURSES, {}).map(item => item.id)).toEqual(['b2'])
    expect(missingPrerequisites(COURSES[2], COURSES, { b2: score(80) })).toEqual([])
    expect(dependents(COURSES[0], COURSES).map(item => item.id)).toEqual(['b2'])
    expect(passed(COURSES[0], score(79))).toBe(false)
    expect(passed(COURSES[0], undefined)).toBe(false)
    expect(totals(COURSES)).toMatchObject({ courses: 5, lessons: 20, practice: 15, examQuestions: 25 })
  })
})

describe('applied challenges', () => {
  it('needs every criterion and, when there is a check, the matching answer', () => {
    const plain = course('c', 'beginner')
    expect(challengeComplete(plain, { checked: [0] })).toBe(false)
    expect(challengeComplete(plain, { checked: [1, 0] })).toBe(true)
    const checked = course('d', 'beginner', [], { challenge: { acceptance: ['a'], check: { type: 'text', answer: 'ATTACK AT DAWN', normalize: 'letters' } } })
    expect(challengeComplete(checked, { checked: [0] })).toBe(false)
    expect(challengeComplete(checked, { checked: [0], matched: true })).toBe(true)
    expect(challengeComplete(checked, { checked: [0, 0, 5, -1, 'x'], matched: true })).toBe(false)
  })

  it('normalizes answers as the check asks', () => {
    expect(checkAnswer({ type: 'text', answer: 'ATTACK AT DAWN', normalize: 'letters' }, 'attack-at dawn!')).toBe(true)
    expect(checkAnswer({ type: 'text', answer: 'abc', normalize: 'lower' }, '  ABC ')).toBe(true)
    expect(checkAnswer({ type: 'text', answer: 'Abc', normalize: 'trim' }, 'abc')).toBe(false)
    expect(checkAnswer({ type: 'number', answer: '2753' }, ' 2,753 ')).toBe(true)
    expect(checkAnswer({ type: 'number', answer: '2753' }, '02753')).toBe(true)
    expect(checkAnswer({ type: 'number', answer: '2753' }, '2754')).toBe(false)
    expect(checkAnswer({ type: 'number', answer: '17' }, '')).toBe(false)
    expect(normalizeAnswer(' Hi ', 'trim')).toBe('Hi')
  })
})
