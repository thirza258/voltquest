// Content contract for the Cryptography Engineering Academy (docs/CRYPTOGRAPHY.md §4): the generated
// course and code files, every worked-example check replayed through the engine, every exercise run
// through the playground harness, and the SEO strings kept equal to the content.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runCheck } from '../../engine/cryptography/checks.js'
import { runTests } from './playground/harness.js'
import { TOOLS, TOOL_BY_COURSE, loadTool } from './lab/registry.js'
import { CRYPTO_HUB_PAGE, CRYPTO_LEVEL_PAGES } from './seo.js'
import { checkAnswer } from './challenges.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const contentDir = path.resolve(here, '../../../../content')
const academy = JSON.parse(fs.readFileSync(path.join(contentDir, 'cryptography.json'), 'utf8'))
const code = JSON.parse(fs.readFileSync(path.join(contentDir, 'cryptography-code.json'), 'utf8'))
const courses = academy.courses
const LEVELS = ['beginner', 'intermediate', 'advanced', 'expert']
const DIFFICULTY = { beginner: 'Fundamental', intermediate: 'Intermediate', advanced: 'Advanced', expert: 'Advanced' }
const C_COMPANIONS = ['crypto-number-theory', 'crypto-symmetric-encryption', 'crypto-side-channels']

describe('cryptography academy content', () => {
  it('has 32 ordered courses, eight per level, matching the lab registry', () => {
    expect(courses).toHaveLength(32)
    expect(courses.map(course => course.id)).toEqual(TOOLS.map(tool => tool.course))
    expect(new Set(courses.map(course => course.id)).size).toBe(32)
    courses.forEach((course, index) => {
      expect(course.order, course.id).toBe(index + 1)
      expect(course.level, course.id).toBe(LEVELS[Math.floor(index / 8)])
      expect(course.difficulty, course.id).toBe(DIFFICULTY[course.level])
      expect(course.lab.tool, course.id).toBe(TOOL_BY_COURSE[course.id].id)
    })
    expect(academy.levels.map(level => level.id)).toEqual(LEVELS)
    for (const level of academy.levels) expect(level.courses).toEqual(courses.filter(course => course.level === level.id).map(course => course.id))
  })

  it('gives every course the PRD structure with gradable questions', () => {
    for (const course of courses) {
      const where = course.id
      expect(course.lessons.map(lesson => lesson.id), where).toEqual([1, 2, 3, 4].map(n => `${course.id}-${n}`))
      expect(course.practice.map(question => question.id), where).toEqual([1, 2, 3].map(n => `${course.id}-p${n}`))
      expect(course.exam.passPercent, where).toBe(80)
      expect(course.exam.questions.map(question => question.id), where).toEqual([1, 2, 3, 4, 5].map(n => `${course.id}-e${n}`))
      const lessonIds = new Set(course.lessons.map(lesson => lesson.id))
      for (const question of [...course.lessons.map(lesson => lesson.question), ...course.practice, ...course.exam.questions]) {
        expect(question.options.map(option => option.id), question.id).toEqual(['a', 'b', 'c', 'd'])
        expect(['a', 'b', 'c', 'd'], question.id).toContain(question.answerId)
        expect(lessonIds.has(question.lessonId), `${question.id} lessonId`).toBe(true)
        expect(question.explanation.length, question.id).toBeGreaterThanOrEqual(40)
      }
      expect(course.steps.length, where).toBeGreaterThanOrEqual(4)
      expect(course.challenge.acceptance.length, where).toBeGreaterThanOrEqual(3)
      if (course.challenge.check) expect(checkAnswer(course.challenge.check, course.challenge.check.answer), `${where} challenge answer`).toBe(true)
      expect(course.sources.length, where).toBeGreaterThanOrEqual(2)
      for (const source of course.sources) expect(source.url, where).toMatch(/^https:\/\//)
    }
  })

  it('lists prerequisites that come earlier in the curriculum', () => {
    const order = Object.fromEntries(courses.map(course => [course.id, course.order]))
    for (const course of courses) for (const id of course.prerequisites) expect(order[id], `${course.id} needs ${id}`).toBeLessThan(course.order)
  })

  it('keeps badges, library and page metadata in step with the courses', () => {
    const ids = new Set(courses.map(course => course.id))
    expect(academy.badges).toHaveLength(8)
    for (const badge of academy.badges) for (const id of badge.courses) expect(ids.has(id), `${badge.id}: ${id}`).toBe(true)
    for (const entry of academy.library) for (const id of entry.courses) expect(ids.has(id), `${entry.title}: ${id}`).toBe(true)
    for (const level of academy.levels) expect(CRYPTO_LEVEL_PAGES[`/cryptography/${level.id}`]?.description, level.id).toBe(level.summary)
    expect(CRYPTO_HUB_PAGE.title).toBe(JSON.parse(fs.readFileSync(path.join(contentDir, 'course-catalog.json'), 'utf8')).tracks.find(track => track.id === 'cryptography').hubTitle)
  })
})

// Guided steps name controls in **bold**; each must be a control of the course's tool: a field, option
// or action label, a toolbar button, or a label the tool's view renders (found in the studio source).
const TOOLBAR = ['Run', 'Step', 'Reset', 'Compare', 'Stop comparing', 'Save', 'Load', 'Export', 'Import', 'Explain']
const studioSource = fs.readdirSync(path.join(here, 'lab/studios')).map(file => fs.readFileSync(path.join(here, 'lab/studios', file), 'utf8')).join('\n')
describe('guided steps name real lab controls', () => {
  it.each(courses.map(course => [course.id, course]))('%s', async (id, course) => {
    const tool = await loadTool(course.lab.tool)
    const names = new Set(TOOLBAR)
    for (const field of Object.values(tool.params ?? {})) {
      names.add(field.label)
      for (const option of field.options ?? []) names.add(typeof option === 'string' ? option : option.label)
    }
    for (const action of tool.actions ?? []) names.add(action.label)
    const unknown = course.steps.flatMap(step => [...step.matchAll(/\*\*([^*]+)\*\*/g)].map(match => match[1]))
      .filter(name => !names.has(name) && !studioSource.includes(`'${name}'`) && !studioSource.includes(`"${name}"`))
    expect(unknown, `${id}: bold names that are not controls of ${course.lab.tool}`).toEqual([])
  })
})

describe('worked examples match the engine', () => {
  const checks = courses.flatMap(course => course.lessons.flatMap(lesson => (lesson.checks ?? []).map((check, index) => ({ ...check, lesson, label: `${lesson.id} #${index + 1} ${check.fn}` }))))
  it('has checks for the worked examples', () => expect(checks.length).toBeGreaterThan(20))
  it.each(checks.map(check => [check.label, check]))('%s', async (label, check) => {
    expect(String(await runCheck(check.fn, check.args))).toBe(check.expect)
    expect(check.lesson.example).toContain(check.expect)
  })
})

describe('implementation exercises', () => {
  it('exist for every course with one Python companion each, and C only where specified', () => {
    for (const course of courses) {
      const exercise = code.exercises[course.id]
      expect(exercise, course.id).toBeTruthy()
      expect(exercise.tests.length, course.id).toBeGreaterThanOrEqual(3)
      expect(exercise.hiddenTests.length, course.id).toBeGreaterThanOrEqual(2)
      const companions = code.companions[course.id]
      expect(companions.filter(file => file.language === 'python').map(file => file.file), course.id).toEqual([`${course.id}.py`])
      expect(companions.filter(file => file.language === 'c').map(file => file.file), course.id).toEqual(C_COMPANIONS.includes(course.id) ? [`${course.id}.c`] : [])
      for (const file of companions) expect(file.content.trimEnd(), file.file).toMatch(/PASS/)
    }
  })

  it.each(courses.map(course => [course.id]))('%s: the solution passes every test; starter and template do not', async id => {
    const exercise = code.exercises[id]
    const all = [...exercise.tests, ...exercise.hiddenTests]
    const solution = await runTests({ source: exercise.solution, entry: exercise.entry, tests: all })
    expect(solution.compiled, solution.error).toBe(true)
    expect(solution.results.filter(result => !result.passed)).toEqual([])
    for (const mode of ['starter', 'template']) {
      const attempt = await runTests({ source: exercise[mode], entry: exercise.entry, tests: all })
      expect(attempt.compiled ? attempt.passed : 0, `${id} ${mode} must fail at least one test`).toBeLessThan(all.length)
    }
  })
})
