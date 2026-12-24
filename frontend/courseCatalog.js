/**
 * Build-time reader for `content/course-catalog.json`, the one registry of course catalogues.
 *
 * The sitemap, prerendered page metadata and the `virtual:vq-course-catalog` module all derive
 * from it, so adding a course or a track never needs another hand-maintained list or count.
 * `courseCatalog.test.js` validates the registry and every course it lists.
 */
import fs from 'node:fs'
import path from 'node:path'

export const REGISTRY_FILE = 'course-catalog.json'
export const VIRTUAL_ID = 'virtual:vq-course-catalog'
const RESOLVED_ID = '\0' + VIRTUAL_ID

/** Authored difficulty labels on one ordered scale; robotics and vision say "Easy". */
export const DIFFICULTY_LEVELS = { Easy: 1, Fundamental: 1, Intermediate: 2, Advanced: 3, Expert: 4 }

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'))

/** `{ tracks: [{ ...registryEntry, courses: [...] }] }`; a track whose file is absent has no courses. */
export function readCourseCatalog(contentDir) {
  const registry = readJson(path.join(contentDir, REGISTRY_FILE))
  const tracks = (registry.tracks ?? []).map(entry => {
    const file = path.join(contentDir, entry.file)
    const data = fs.existsSync(file) ? readJson(file) : null
    const courses = Array.isArray(data?.[entry.key]) ? data[entry.key].filter(course => course?.id) : []
    return { ...entry, courses }
  })
  return { version: registry.version, tracks }
}

/** Counts shown on cards and hubs, computed from the content instead of typed by hand. */
export function trackStats(track) {
  const courses = track.courses
  return {
    courses: courses.length,
    lessons: courses.reduce((sum, course) => sum + (Array.isArray(course.lessons) ? course.lessons.length : 0), 0),
    exams: courses.filter(course => Array.isArray(course.exam?.questions) && course.exam.questions.length).length,
  }
}

/** The small client-side view: identity, routes, labels and counts, never course bodies. */
export function clientCatalog(catalog) {
  return catalog.tracks.map(track => ({
    id: track.id, title: track.title, label: track.label, hubTitle: track.hubTitle, domain: track.domain,
    route: track.route, ...trackStats(track),
  }))
}

/** Serves `import { TRACKS } from 'virtual:vq-course-catalog'` in the app, tests and builds. */
export function courseCatalogPlugin({ contentDir }) {
  return {
    name: 'voltquest-course-catalog',
    resolveId(id) { return id === VIRTUAL_ID ? RESOLVED_ID : null },
    load(id) {
      if (id !== RESOLVED_ID) return null
      const registry = path.join(contentDir, REGISTRY_FILE)
      const catalog = readCourseCatalog(contentDir)
      this.addWatchFile?.(registry)
      for (const track of catalog.tracks) this.addWatchFile?.(path.join(contentDir, track.file))
      return `export const TRACKS = ${JSON.stringify(clientCatalog(catalog))}\n`
    },
  }
}
