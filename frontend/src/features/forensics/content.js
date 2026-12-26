/**
 * The academy's structure and its lazy course bodies. The index comes from content/digital-forensics.json at build time
 * (vite-forensics.js); a course body, the tool guides and the evidence packs are separate downloads.
 */
import { ACADEMY } from 'virtual:vq-forensics'
import { COURSE_LOADERS, loadTools as importTools } from 'virtual:vq-forensics/loaders'

export const { title: ACADEMY_TITLE, disclaimer: DISCLAIMER, levels: LEVELS, domains: DOMAINS, tiers: TIERS, competencies: COMPETENCIES, correctness: CORRECTNESS, library: LIBRARY, courses: COURSES, tools: TOOLS, paths: PATHS, python: EXERCISES } = ACADEMY

export const HUB = '/digital-forensics'
export const CATALOG_HREF = '/courses?track=digital-forensics'
export const COURSE_BY_ID = Object.fromEntries(COURSES.map(course => [course.id, course]))
export const LEVEL_BY_ID = Object.fromEntries(LEVELS.map(level => [level.id, level]))
export const DOMAIN_BY_ID = Object.fromEntries(DOMAINS.map(domain => [domain.id, domain]))
export const TOOL_BY_ID = Object.fromEntries(TOOLS.map(tool => [tool.id, tool]))

export const courseHref = id => `${HUB}/${id}`
export const levelHref = courseHref
export const toolHref = (id = null) => `${HUB}/tools${id ? `/${id}` : ''}`
export const pythonHref = (id = null) => `${HUB}/python${id ? `/${id}` : ''}`

export const loadCourse = id => COURSE_LOADERS[id]().then(module => module.default)
export const loadTools = () => importTools().then(module => module.default)
/** Starter code, tests and solutions of the Python lab. */
export const loadExercises = () => import('@content/digital-forensics-python.json').then(module => module.default)

/** Filter vocabularies of track.py, in display order. */
export const SYSTEM_LABELS = { any: 'Any system', windows: 'Windows', linux: 'Linux', macos: 'macOS', android: 'Android', ios: 'iOS', embedded: 'Embedded devices' }
export const MODE_LABELS = { concepts: 'Mostly theory', balanced: 'Theory and practice', 'hands-on': 'Mostly practical' }
