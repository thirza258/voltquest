// Catalogue consistency (PRD §3.4): one registry, unique ids, resolvable courses, prerequisites and
// routes, no hand-typed counts, and documentation that matches the content.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DIFFICULTY_LEVELS, clientCatalog, readCourseCatalog, trackStats } from './courseCatalog.js'
import { CATALOG_DOC, renderCatalogDoc } from './catalogDoc.js'
import { collectRoutes } from './vite-sitemap.js'
import { loadContentCatalog, getRouteMetadata } from './vite-prerender.js'
import { ALL_COURSES } from './src/features/courses/coursesDirectory.js'
import { TRACKS, trackForPath } from './src/content/tracks.js'
import { resolveClientTitle } from './src/ui/SeoManager.jsx'

const here = path.dirname(fileURLToPath(import.meta.url))
const contentDir = path.resolve(here, '../content')
const catalog = readCourseCatalog(contentDir)
const courses = catalog.tracks.flatMap(track => track.courses.map(course => ({ ...course, track })))
const byId = new Map(courses.map(course => [course.id, course]))
const appSource = fs.readFileSync(path.join(here, 'src/App.jsx'), 'utf8')

describe('course catalogue registry', () => {
  it('lists each track once with a route, label, title and an existing non-empty source', () => {
    const registry = JSON.parse(fs.readFileSync(path.join(contentDir, 'course-catalog.json'), 'utf8'))
    expect(registry.version).toBe(1)
    for (const key of ['id', 'route', 'file']) {
      const values = registry.tracks.map(track => track[key])
      expect(new Set(values).size, `duplicate track ${key}`).toBe(values.length)
    }
    for (const track of registry.tracks) {
      for (const key of ['id', 'title', 'label', 'hubTitle', 'domain', 'route', 'file', 'key']) {
        expect(typeof track[key] === 'string' && track[key].length > 0, `${track.id}.${key}`).toBe(true)
      }
      expect(track.route).toMatch(/^\/[a-z0-9-]+$/)
      expect(fs.existsSync(path.join(contentDir, track.file)), `${track.id}: ${track.file}`).toBe(true)
    }
    for (const track of catalog.tracks) expect(track.courses.length, `${track.id} has no courses`).toBeGreaterThan(0)
  })

  it('has globally unique course ids and complete, gradable courses', () => {
    expect(byId.size).toBe(courses.length)
    for (const course of courses) {
      const where = `${course.track.id}/${course.id}`
      expect(course.id, where).toMatch(/^[a-z0-9][a-z0-9-]*$/)
      expect(typeof course.title === 'string' && course.title.length > 0, `${where} title`).toBe(true)
      expect(Number.isInteger(course.version) && course.version >= 1, `${where} version`).toBe(true)
      expect(Object.keys(DIFFICULTY_LEVELS), `${where} difficulty`).toContain(course.difficulty)
      expect(Array.isArray(course.lessons) && course.lessons.length > 0, `${where} lessons`).toBe(true)
      const lessonIds = course.lessons.map(lesson => lesson.id)
      expect(new Set(lessonIds).size, `${where} lesson ids`).toBe(lessonIds.length)
      const exam = course.exam
      expect(exam?.passPercent, `${where} pass mark`).toBe(80)
      expect(exam?.questions?.length, `${where} exam size`).toBe(5)
      expect(new Set(exam.questions.map(question => question.id)).size, `${where} question ids`).toBe(5)
      for (const question of exam.questions) {
        expect(question.options.map(option => option.id), `${where} ${question.id}`).toContain(question.answerId)
      }
    }
  })

  it('resolves every prerequisite to another course without cycles', () => {
    for (const course of courses) {
      for (const id of course.prerequisites ?? []) {
        expect(byId.has(id), `${course.id} requires unknown ${id}`).toBe(true)
        expect(id, `${course.id} requires itself`).not.toBe(course.id)
      }
    }
    const state = new Map()
    const visit = (id, trail) => {
      if (state.get(id) === 'done') return
      expect(state.get(id), `prerequisite cycle: ${[...trail, id].join(' → ')}`).not.toBe('visiting')
      state.set(id, 'visiting')
      for (const next of byId.get(id)?.prerequisites ?? []) visit(next, [...trail, id])
      state.set(id, 'done')
    }
    for (const course of courses) visit(course.id, [])
  })
})

describe('everything that lists tracks agrees with the registry', () => {
  it('routes every hub and course page in the app', () => {
    for (const track of catalog.tracks) {
      expect(appSource, `${track.route} hub route`).toContain(`path="${track.route}"`)
      expect(appSource.includes(`path="${track.route}/:lessonId"`) || appSource.includes(`path="${track.route}/:courseId"`), `${track.route} course route`).toBe(true)
    }
  })

  it('has one directory card per track, with the same route and counts computed from content', () => {
    const cards = new Map(ALL_COURSES.map(card => [card.id, card]))
    expect([...cards.keys()].sort()).toEqual(catalog.tracks.map(track => track.id).sort())
    for (const track of catalog.tracks) {
      const card = cards.get(track.id)
      expect(card.href).toBe(track.route)
      expect(card.domain).toBe(track.domain)
      expect(card.metrics, `${track.id} metrics must be a template, not typed counts`).not.toMatch(/\d/)
    }
  })

  it('serves the same tracks and counts to the client', () => {
    expect(TRACKS).toEqual(clientCatalog(catalog))
    const programming = TRACKS.find(track => track.id === 'programming-iot')
    expect(programming).toMatchObject(trackStats(catalog.tracks[0]))
    expect(trackForPath('/label-studio/ls-ner')?.id).toBe('label-studio')
    expect(trackForPath('/courses')?.id).toBe('programming-iot')
    expect(trackForPath('/coursesx')).toBeNull()
  })

  it('lists every hub and course in the sitemap and gives each a title', () => {
    const routes = new Set(collectRoutes(contentDir))
    const metadata = loadContentCatalog(contentDir)
    for (const course of courses) {
      const route = `${course.track.route}/${course.id}`
      expect(routes.has(course.track.route), course.track.route).toBe(true)
      expect(routes.has(route), route).toBe(true)
      expect(getRouteMetadata(route, metadata).title).toBe(`${course.title} — ${course.track.label} — VoltQuest`)
      expect(resolveClientTitle(route)).toContain(`— ${course.track.label} — VoltQuest`)
    }
    for (const track of catalog.tracks) expect(resolveClientTitle(track.route)).toBe(track.hubTitle)
  })
})

describe('generated documentation', () => {
  it('keeps docs/CATALOG.md in step with the content (run `npm run catalog:doc`)', () => {
    expect(fs.readFileSync(CATALOG_DOC, 'utf8')).toBe(renderCatalogDoc(catalog))
  })
})
