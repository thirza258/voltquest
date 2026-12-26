/**
 * Build-time sitemap for the public site at https://pcb.nevatal.id.
 *
 * The campaign and tutorial catalogues live in `../content` and grow between releases, so the URL
 * list is derived from those files during `vite build` rather than committed as a static document
 * that would silently go stale. Level order mirrors `src/content/index.js`: worlds.json `levelIds`
 * in world order, filtered to the quests that actually exist on disk.
 *
 * Per-player (`/profile`) and user-generated (`/sandbox/:projectId`, `/showcase/:slug`,
 * `/community/:threadId`) routes are deliberately absent — they are not enumerable from content — and are disallowed in
 * `public/robots.txt`, whose `Sitemap:` line must keep pointing at SITE_ORIGIN below.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { prerenderRoutes } from './vite-prerender.js'
import { readCourseCatalog } from './courseCatalog.js'
import { LOCALES, localizePath } from './localeRoutes.js'

/** The one deployed origin. `public/robots.txt` repeats it; a test holds the two in step. */
export const SITE_ORIGIN = 'https://pcb.nevatal.id'

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const readJsonIfExists = (file) => (fs.existsSync(file) ? readJson(file) : null)

/** Campaign levels in campaign order, limited to the ids a quest file actually backs. */
function levelRoutes(contentDir) {
  const questDir = path.join(contentDir, 'quests')
  const authored = new Set(
    fs
      .readdirSync(questDir)
      .filter((file) => file.endsWith('.json'))
      .map((file) => readJson(path.join(questDir, file)).id)
      .filter(Boolean),
  )
  return (readJson(path.join(contentDir, 'worlds.json')).worlds ?? [])
    .slice()
    .sort((a, b) => a.order - b.order)
    .flatMap((world) => world.levelIds ?? [])
    .filter((id) => authored.has(id))
    .map((id) => `/play/${id}`)
}

/** The learning-path hub and each path from `content/paths.json`; nothing when there are no paths. */
function pathRoutes(contentDir) {
  const file = path.join(contentDir, 'paths.json')
  if (!fs.existsSync(file)) return []
  const ids = (readJson(file).paths ?? []).map((item) => item.id).filter(Boolean)
  return ids.length ? ['/paths', ...ids.map((id) => `/paths/${id}`)] : []
}

/** Every crawlable route, ordered the way a new player meets them. */
export function collectRoutes(contentDir) {
  const tutorialsData = readJson(path.join(contentDir, 'tutorials.json'))
  const tutorialList = tutorialsData.tutorials ?? []
  const tutorials = tutorialList
    .map((tutorial) => tutorial.id)
    .filter(Boolean)
  const tutorialBoards = [...new Set(tutorialList.flatMap((t) => t.boards ?? []))]
    .map((board) => `/tutorials?board=${board}`)
  const tutorialTopics = [...new Set(tutorialList.map((t) => t.track).filter(Boolean))]
    .map((topic) => `/tutorials?topic=${topic}`)
  const tutorialVariants = tutorialList.flatMap((t) =>
    (t.boards ?? []).slice(1).map((board) => `/tutorials/${t.id}?board=${board}`)
  )

  // Course tracks come from content/course-catalog.json; only their extra hub/course views are listed here.
  const catalog = readCourseCatalog(contentDir)
  const idsOf = trackId => catalog.tracks.find(track => track.id === trackId)?.courses.map(course => course.id) ?? []
  const courseTracks = (readJson(path.join(contentDir, 'courses.json')).tracks ?? [])
    .map(track => track.id)
    .filter(Boolean)
    .map(id => `/courses?track=${id}`)
  const extraHubRoutes = {
    'programming-iot': courseTracks,
    'ai-agents': ['/ai-agents?view=tutorials'],
    'computer-architecture': ['/computer-architecture?stage=assembly'],
    cryptography: (readJsonIfExists(path.join(contentDir, 'cryptography.json'))?.levels ?? []).map(level => `/cryptography/${level.id}`),
    'digital-forensics': [...(readJsonIfExists(path.join(contentDir, 'digital-forensics.json'))?.levels ?? []).map(level => `/digital-forensics/${level.id}`), '/digital-forensics/tools', '/digital-forensics/python', '/courses?track=digital-forensics', '/forensics-lab'],
  }
  const extraCourseRoutes = { 'ai-agents': id => [`/ai-agents/${id}/tutorial`] }
  const trackRoutes = catalog.tracks.filter(track => track.courses.length).flatMap(track => [
    track.route,
    ...(extraHubRoutes[track.id] ?? []),
    ...track.courses.map(course => `${track.route}/${course.id}`),
    ...(extraCourseRoutes[track.id] ? track.courses.flatMap(course => extraCourseRoutes[track.id](course.id)) : []),
  ])
  const visionLessons = idsOf('vision')
  const roboticsLessons = idsOf('robotics')
  const hpcCourses = idsOf('hpc')
  const matlabCourses = idsOf('matlab')
  const cyberCourses = idsOf('cybersecurity')
  const agentCourses = idsOf('ai-agents')
  const computerCourses = idsOf('computer-architecture')
  const excelCourses = idsOf('excel')
  const networkingCourses = idsOf('networking')
  const labelStudioCourses = idsOf('label-studio')
  const cryptoCourses = idsOf('cryptography')

  const sandboxBenches = ['matlab', 'cybersecurity', 'hpc', 'vision', 'robotics', 'ai-agents', 'computer', 'excel', ...(networkingCourses.length ? ['network'] : []), ...(labelStudioCourses.length ? ['label-studio'] : []), ...(cryptoCourses.length ? ['cryptography'] : [])].map(bench => `/sandbox?bench=${bench}`)
  const sandboxPresets = [
    ...visionLessons.map(id => `/sandbox?bench=vision&lesson=${id}`),
    ...roboticsLessons.map(id => `/sandbox?bench=robotics&lesson=${id}`),
    ...hpcCourses.map(id => `/sandbox?bench=hpc&lesson=${id}`),
    ...matlabCourses.map(id => `/sandbox?bench=matlab&lesson=${id}`),
    ...cyberCourses.map(id => `/sandbox?bench=cybersecurity&lesson=${id}`),
    ...agentCourses.map(id => `/sandbox?bench=ai-agents&lesson=${id}`),
    ...computerCourses.map(id => `/sandbox?bench=computer&lesson=${id}`),
    ...excelCourses.map(id => `/sandbox?bench=excel&lesson=${id}`),
    ...networkingCourses.map(id => `/sandbox?bench=network&lesson=${id}`),
    ...labelStudioCourses.map(id => `/sandbox?bench=label-studio&lesson=${id}`),
    ...cryptoCourses.map(id => `/sandbox?bench=cryptography&lesson=${id}`),
  ]

  return [
    '/',
    '/campaign',
    '/certificates',
    ...levelRoutes(contentDir),
    '/tutorials',
    ...tutorialBoards,
    ...tutorialTopics,
    ...tutorials.map((id) => `/tutorials/${id}`),
    ...tutorialVariants,
    ...trackRoutes,
    ...pathRoutes(contentDir),
    '/sandbox',
    ...sandboxBenches,
    ...sandboxPresets,
    '/showcase',
    '/community',
    '/leaderboard',
    '/privacy',
    '/terms',
  ]
}

const escapeXml = (value) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

/**
 * A sitemaps.org 0.9 document with hreflang alternates. `lastmod`, `changefreq` and `priority` are omitted on
 * purpose: search engines ignore the latter two, and a uniform build-date stamp on every URL
 * tells a crawler nothing about which page actually changed.
 */
export function renderSitemap(routes, origin = SITE_ORIGIN, locales = LOCALES) {
  // Every route in every language. Each <url> lists all language versions (and x-default = English) as
  // xhtml:link alternates, which is how search engines pair translations listed in a sitemap.
  const body = routes.flatMap((route) => {
    const links = locales.length > 1
      ? [...locales.map((locale) => ({ hreflang: locale, href: origin + localizePath(route, locale) })), { hreflang: 'x-default', href: origin + route }]
          .map(({ hreflang, href }) => `\n    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${escapeXml(href)}"/>`).join('')
      : ''
    return locales.map((locale) => `  <url><loc>${escapeXml(origin + localizePath(route, locale))}</loc>${links}${links ? '\n  ' : ''}</url>`)
  }).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${body}\n</urlset>\n`
}

/** Emits `dist/sitemap.xml` alongside the static files Vite copies out of `public/`. */
export function sitemapPlugin({ contentDir, origin = SITE_ORIGIN }) {
  return {
    name: 'voltquest-sitemap',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === '/sitemap.xml') {
          res.setHeader('Content-Type', 'application/xml')
          res.end(renderSitemap(collectRoutes(contentDir), origin))
          return
        }
        next()
      })
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: renderSitemap(collectRoutes(contentDir), origin),
      })
    },
    closeBundle() {
      const here = path.dirname(fileURLToPath(import.meta.url))
      const distDir = path.resolve(here, 'dist')
      if (fs.existsSync(path.join(distDir, 'index.html'))) {
        prerenderRoutes({ contentDir, distDir, origin })
      }
    },
  }
}
