/**
 * Serves `content/digital-forensics.json` to the browser in pieces (docs/DIGITAL_FORENSICS.md §3).
 *
 * The file holds 52 complete courses and is the single copy the server grades from. The client gets a small index with
 * the academy's structure, and every course and the tool guides as lazy chunks, so opening one course never downloads
 * the other 51.
 *
 *   virtual:vq-forensics               index: levels, domains, tiers, competencies, course cards, tool names, paths
 *   virtual:vq-forensics/loaders       COURSE_LOADERS and loadTools: dynamic imports of the modules below
 *   virtual:vq-forensics/course/<id>   one complete course
 *   virtual:vq-forensics/tools         the external tool guides
 */
import fs from 'node:fs'
import path from 'node:path'

export const INDEX_ID = 'virtual:vq-forensics'
export const TRACK_ID = 'digital-forensics'
const COURSE_PREFIX = `${INDEX_ID}/course/`

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'))

/** What a course card, a filter, a prerequisite link and the progress reader need; never the course body. */
const card = course => ({
  id: course.id, code: course.code, version: course.version, order: course.order, level: course.level, title: course.title, summary: course.summary,
  difficulty: course.difficulty, minutes: course.minutes, prerequisites: course.prerequisites, domain: course.domain, os: course.os, tools: course.tools,
  mode: course.mode, competencies: course.competencies, python: course.python, lab: course.lab.pack, challenge: course.challenge.case,
  lessons: course.lessons.map(lesson => ({ id: lesson.id, title: lesson.title })), exam: { passPercent: course.exam.passPercent },
})

export function academyIndex(contentDir) {
  const data = readJson(path.join(contentDir, 'digital-forensics.json'))
  const ids = new Set(data.courses.map(course => course.id))
  const python = readJson(path.join(contentDir, 'digital-forensics-python.json')).exercises
  const pathsFile = path.join(contentDir, 'paths.json')
  const paths = fs.existsSync(pathsFile) ? readJson(pathsFile).paths ?? [] : []
  // A path belongs to the academy when every course in it does.
  const own = paths.map(item => ({ item, courses: (item.modules ?? []).flatMap(module => module.courses) })).filter(({ courses }) => courses.length && courses.every(id => ids.has(id)))
  return {
    title: data.title, reviewedAt: data.reviewedAt, disclaimer: data.disclaimer, levels: data.levels, domains: data.domains, tiers: data.tiers, competencies: data.competencies,
    correctness: data.correctness, library: data.library, tools: data.tools.map(tool => ({ id: tool.id, title: tool.title, use: tool.use, systems: tool.systems })),
    courses: data.courses.map(card), python: python.map(({ id, title, level, minutes, courses }) => ({ id, title, level, minutes, courses })), paths: own.map(({ item, courses }) => ({ id: item.id, title: item.title, summary: item.summary, courses: courses.length })),
  }
}

/** Stable names for the lazy chunks (vite.config.js manualChunks). */
export function forensicsChunkName(id) {
  if (id.startsWith(`\0${COURSE_PREFIX}`)) return `forensics-course-${id.slice(COURSE_PREFIX.length + 1)}`
  return id === `\0${INDEX_ID}/tools` ? 'forensics-tools' : null
}

export function forensicsPlugin({ contentDir }) {
  const file = path.join(contentDir, 'digital-forensics.json')
  const known = id => id === INDEX_ID || id === `${INDEX_ID}/loaders` || id === `${INDEX_ID}/tools` || id.startsWith(COURSE_PREFIX)
  let cached = { mtime: 0, data: null }
  const content = () => {
    const mtime = fs.statSync(file).mtimeMs
    if (cached.mtime !== mtime) cached = { mtime, data: readJson(file) }
    return cached.data
  }
  return {
    name: 'voltquest-forensics',
    resolveId(id) { return known(id) ? `\0${id}` : null },
    load(resolved) {
      if (!resolved.startsWith(`\0${INDEX_ID}`)) return null
      const id = resolved.slice(1)
      this.addWatchFile?.(file)
      if (id === INDEX_ID) { this.addWatchFile?.(path.join(contentDir, 'paths.json')); return `export const ACADEMY = ${JSON.stringify(academyIndex(contentDir))}\n` }
      if (id === `${INDEX_ID}/tools`) return `export default ${JSON.stringify(content().tools)}\n`
      if (id === `${INDEX_ID}/loaders`) {
        const loaders = content().courses.map(course => `  ${JSON.stringify(course.id)}: () => import(${JSON.stringify(COURSE_PREFIX + course.id)}),`)
        return `export const COURSE_LOADERS = {\n${loaders.join('\n')}\n}\nexport const loadTools = () => import(${JSON.stringify(`${INDEX_ID}/tools`)})\n`
      }
      const course = content().courses.find(item => item.id === id.slice(COURSE_PREFIX.length))
      return course ? `export default ${JSON.stringify(course)}\n` : null
    },
  }
}
