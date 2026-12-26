import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SITE_ORIGIN, collectRoutes } from './vite-sitemap.js'
import { readCourseCatalog } from './courseCatalog.js'
import { DEFAULT_LOCALE, LOCALES, LOCALE_PREFIX, OG_LOCALE, alternateLinks, localizePath, localizeTitle } from './localeRoutes.js'
import { CRYPTO_HUB_PAGE, CRYPTO_LEVEL_PAGES } from './src/features/cryptography/seo.js'
import { FORENSICS_HUB_PAGE, FORENSICS_PAGES } from './src/features/forensics/seo.js'

const readJsonSafe = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null)

export function loadContentCatalog(contentDir) {
  const read = (name) => readJsonSafe(path.join(contentDir, name))
  const questDir = path.join(contentDir, 'quests')
  const quests = {}
  if (fs.existsSync(questDir)) {
    for (const file of fs.readdirSync(questDir)) {
      if (file.endsWith('.json')) {
        const q = readJsonSafe(path.join(questDir, file))
        if (q?.id) quests[q.id] = q
      }
    }
  }

  const mapById = (list) => Object.fromEntries((list ?? []).filter(item => item?.id).map(item => [item.id, item]))

  return {
    tutorials: mapById(read('tutorials.json')?.tutorials),
    // One rule per course track in content/course-catalog.json: `<route>/<course id>`.
    sections: readCourseCatalog(contentDir).tracks.map(track => ({
      prefix: `${track.route}/`, items: mapById(track.courses), suffix: ` — ${track.label} — VoltQuest`,
    })),
    paths: mapById(read('paths.json')?.paths),
    quests,
  }
}

const DEFAULT_TITLE = 'VoltQuest — learn electronics by playing'
const DEFAULT_DESCRIPTION = 'Interactive electronics simulator, breadboard circuits, and software engineering courses from Arduino and ESP32 to Qt, Robotics, and HPC.'

const STATIC_ROUTES = {
  '/': { title: DEFAULT_TITLE, description: DEFAULT_DESCRIPTION },
  '/campaign': { title: 'Campaign Mode — VoltQuest', description: 'Progress through worlds of electronic circuits, puzzles, and microcontroller challenges.' },
  '/paths': { title: 'Learning Paths — VoltQuest', description: 'Guided learning paths through electronics, embedded systems, networking, AI, cloud, robotics, security, HPC and data analysis courses, with modules, competencies and capstones.' },
  '/certificates': { title: 'Certificates — VoltQuest', description: 'Earn and verify skill certificates in electronics, embedded programming, and systems engineering.' },
  '/tutorials': { title: 'Electronics Tutorials — VoltQuest', description: 'Interactive step-by-step breadboard, microcontroller, and sensor tutorials.' },
  '/courses': { title: 'Engineering Courses — VoltQuest', description: 'Hands-on courses in circuits, embedded systems, robotics, high performance computing, and desktop apps.' },
  '/sandbox': { title: 'Electronics & Systems Sandbox — VoltQuest', description: 'Freeform interactive circuit simulation, robotics testbench, and hardware experimentation.' },
  '/showcase': { title: 'Circuit Showcase — VoltQuest', description: 'Explore community electronics projects, circuits, and breadboard creations.' },
  '/community': { title: 'Community — VoltQuest', description: 'Join the electronics and hardware engineering discussion, showcase creations, and ask questions.' },
  '/leaderboard': { title: 'Player Leaderboard — VoltQuest', description: 'Top electronics players and engineers on VoltQuest.' },
  '/qt': { title: 'Build desktop apps with Qt and C++ — VoltQuest', description: 'Learn Qt Widgets, modern C++, model/view, files, SQLite, networking, and background work.' },
  '/winui': { title: 'WinUI 3 & C++ Desktop Apps — VoltQuest', description: 'Build modern Windows desktop apps with WinUI 3, XAML, and C++.' },
  '/matlab': { title: 'MATLAB & Numerical Computing — VoltQuest', description: 'Learn matrix mathematics, signal processing, and numerical algorithms.' },
  '/hpc': { title: 'High Performance Computing — VoltQuest', description: 'Master modern C++, OpenMP, MPI, and CPU performance optimization.' },
  '/cybersecurity': { title: 'Applied Cybersecurity — VoltQuest', description: 'Hardware security, embedded vulnerabilities, and network protocols.' },
  '/ai-agents': { title: 'AI Agents & Systems — VoltQuest', description: 'Build autonomous AI tools, agents, and tool calling harnesses.' },
  '/computer-architecture': { title: 'Computer Architecture & Assembly — VoltQuest', description: 'Learn CPU architecture, registers, logic gates, and assembly programming.' },
  '/vision': { title: 'Computer Vision & OpenCV — VoltQuest', description: 'Image processing, feature detection, and visual IoT sensors.' },
  '/robotics': { title: 'Robotics & ROS 2 — VoltQuest', description: 'Kinematics, differential drive, ROS 2 nodes, and robot control.' },
  '/cuda': { title: 'CUDA C++ & GPU Computing — VoltQuest', description: 'GPU architecture, CUDA kernels, memory hierarchies, and parallel algorithms.' },
  '/pytorch': { title: 'PyTorch Deep Learning — VoltQuest', description: 'Tensors, neural network layers, autograd, and training loops.' },
  '/kernel': { title: 'Linux Kernel & Drivers — VoltQuest', description: 'Kernel space programming, loadable modules, and character device drivers.' },
  '/loadbalancer': { title: 'Load Balancer Architecture — VoltQuest', description: 'L4 and L7 load balancing, health checks, and high availability.' },
  '/distributed': { title: 'Distributed Systems — VoltQuest', description: 'Consensus, replication, fault tolerance, and distributed architectures.' },
  '/kubernetes': { title: 'Kubernetes Architecture — VoltQuest', description: 'Control plane, pods, services, ingress, and container orchestration.' },
  '/game-modding': { title: 'Game Architecture & Modding — VoltQuest', description: 'Memory manipulation, reverse engineering, hooks, and game engines.' },
  '/iot-c': { title: 'Embedded C for IoT — VoltQuest', description: 'Low-level C programming, memory constraints, and IoT protocols.' },
  '/excel': { title: 'Microsoft Excel & Data Analytics — VoltQuest', description: 'Formulas, VLOOKUP/XLOOKUP, pivot tables, statistical EDA, and executive dashboards with an in-browser Excel simulator.' },
  '/networking': { title: 'Computer Networking & Network Simulator — VoltQuest', description: 'Subnetting, switching and ARP, VLANs, static and OSPF routing, DHCP, DNS, access lists and NAT, practised in an in-browser network simulator.' },
  '/label-studio': { title: 'Data Labeling with Label Studio — VoltQuest', description: 'Label text, images, audio, video, time series and LLM data in Label Studio, measure agreement, export YOLO, COCO and CoNLL, train a model and run active learning.' },
  '/avr': { title: 'AVR Assembly & Architecture — VoltQuest', description: 'AVR registers, assembly instructions, timers, and bare-metal programming.' },
  // Descriptions reuse each hub's own intro, so the locale files already translate them.
  '/pcb-engineering': { title: 'PCB Engineering — VoltQuest', description: "Progress from voltage and current through component selection, analog and digital design, schematic capture, simulation, placement and routing, design rules, signal and power integrity, and manufacturing. Then treat the board as a mechanical product: stiffness, tolerances, enclosures, heat, vibration, shock, solder fatigue, flex and finite elements. Every course has a guided lab in the studio or in a downloadable calculator." },
  '/drone-engineering': { title: 'Drone Engineering — VoltQuest', description: "Learn the complete quadcopter stack: frames, motors and propellers; ESC, battery and power distribution; ESP32 flight-controller architecture; IMU, barometer and receiver integration; 6-DOF flight dynamics; motor mixing; PID tuning; sensor fusion; mission planning; telemetry; fault diagnosis; failsafe and HIL contracts." },
  '/cryptography': CRYPTO_HUB_PAGE,
  ...CRYPTO_LEVEL_PAGES,
  '/digital-forensics': FORENSICS_HUB_PAGE,
  ...FORENSICS_PAGES,
  '/privacy': { title: 'Privacy Policy — VoltQuest', description: 'The VoltQuest privacy policy.' },
  '/terms': { title: 'Terms of Service — VoltQuest', description: 'The VoltQuest terms of service.' },
}

/** English metadata for one route; `localizeMetadata` turns it into another language. */
export function getRouteMetadata(route, catalog, origin = SITE_ORIGIN) {
  const cleanPath = route.split('?')[0].replace(/\/+$/, '') || '/'
  const canonical = `${origin}${cleanPath}`

  if (STATIC_ROUTES[cleanPath]) {
    return {
      title: STATIC_ROUTES[cleanPath].title,
      description: STATIC_ROUTES[cleanPath].description,
      canonical,
    }
  }

  if (cleanPath.startsWith('/play/')) {
    const levelId = cleanPath.slice('/play/'.length)
    const quest = catalog?.quests?.[levelId]
    const title = quest?.title ? `${quest.title} — Level ${levelId} — VoltQuest` : `Level ${levelId} — VoltQuest`
    const description = quest?.description ?? quest?.summary ?? `Play level ${levelId} in the VoltQuest electronics simulator.`
    return { title, description, canonical }
  }

  const sections = [
    { prefix: '/tutorials/', items: catalog?.tutorials, suffix: ' — Tutorial — VoltQuest' },
    { prefix: '/paths/', items: catalog?.paths, suffix: ' — Learning path — VoltQuest' },
    ...(catalog?.sections ?? []),
  ]
  for (const { prefix, items, suffix } of sections) {
    if (cleanPath.startsWith(prefix)) {
      const rest = cleanPath.slice(prefix.length)
      const id = rest.split('/')[0]
      const item = items?.[id]
      const title = item?.title ? `${item.title}${suffix}` : `${id}${suffix}`
      const description = item?.summary ?? item?.description ?? DEFAULT_DESCRIPTION
      return { title, description, canonical }
    }
  }

  return {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    canonical,
  }
}

/**
 * Every English string a prerendered page head can contain: each title segment around ` — ` (the brand
 * and `Level <id>` excepted), each description, and the `Level {id}` template. These are the strings the
 * locale files must translate for language-specific page metadata.
 */
export function routeMetadataStrings(contentDir, catalog = loadContentCatalog(contentDir)) {
  const strings = new Set(['Level {id}'])
  const cleanPaths = new Set(collectRoutes(contentDir).map((r) => r.split('?')[0].replace(/\/+$/, '') || '/'))
  for (const pathname of cleanPaths) {
    const { title, description } = getRouteMetadata(pathname, catalog)
    for (const segment of title.split(' — ')) if (segment !== 'VoltQuest' && !/^Level \S+$/.test(segment)) strings.add(segment)
    strings.add(description)
  }
  return strings
}

/** Reads the locale files (`src/i18n/locales/<locale>.json`); English needs none. */
export function loadDictionaries(localesDir) {
  const dictionaries = { [DEFAULT_LOCALE]: {} }
  for (const locale of LOCALES) {
    const file = path.join(localesDir, `${locale}.json`)
    if (locale !== DEFAULT_LOCALE && fs.existsSync(file)) dictionaries[locale] = JSON.parse(fs.readFileSync(file, 'utf8'))
  }
  return dictionaries
}

/**
 * The page's metadata in `locale`: translated title and description (English where a string has no
 * translation), its own canonical URL, `hreflang` alternates for every language plus `x-default`.
 */
export function localizeMetadata(meta, route, locale, dictionary = {}, origin = SITE_ORIGIN) {
  const cleanPath = route.split('?')[0].replace(/\/+$/, '') || '/'
  const translate = (text, values = {}) => {
    const translated = Object.hasOwn(dictionary, text.trim()) ? dictionary[text.trim()] : text
    return translated.replace(/\{(\w+)\}/g, (match, key) => Object.hasOwn(values, key) ? String(values[key]) : match)
  }
  return {
    ...meta,
    title: locale === DEFAULT_LOCALE ? meta.title : localizeTitle(meta.title, translate),
    description: locale === DEFAULT_LOCALE ? meta.description : translate(meta.description),
    canonical: `${origin}${localizePath(cleanPath, locale)}`,
    locale,
    alternates: alternateLinks(cleanPath, origin),
  }
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function injectHeadMetadata(templateHtml, metadata) {
  const metaTags = [
    `<title>${escapeHtml(metadata.title)}</title>`,
    `<meta name="description" content="${escapeHtml(metadata.description)}" />`,
    `<link rel="canonical" href="${escapeHtml(metadata.canonical)}" />`,
    `<meta property="og:title" content="${escapeHtml(metadata.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(metadata.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(metadata.canonical)}" />`,
    `<meta name="twitter:title" content="${escapeHtml(metadata.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(metadata.description)}" />`,
    ...(metadata.locale ? [`<meta property="og:locale" content="${OG_LOCALE[metadata.locale]}" />`] : []),
    ...(metadata.alternates ?? []).map(({ hreflang, href }) => `<link rel="alternate" hreflang="${hreflang}" href="${escapeHtml(href)}" />`),
  ].join('\n    ')
  const html = !metadata.locale ? templateHtml
    : /<html[^>]*\slang="/.test(templateHtml) ? templateHtml.replace(/(<html[^>]*\slang=")[^"]*"/, `$1${metadata.locale}"`)
      : templateHtml.replace(/<html/, `<html lang="${metadata.locale}"`)

  // If template already has a title tag, replace it and add meta
  if (html.includes('<title>')) {
    return html.replace(/<title>[\s\S]*?<\/title>/, metaTags)
  }
  // Otherwise inject right before </head>
  return html.replace('</head>', `    ${metaTags}\n  </head>`)
}

/**
 * One static HTML file per route and language, so a crawler that does not run JavaScript still gets
 * the right language, title, description, canonical URL and alternates. English pages keep their
 * original paths (`dist/courses.html` and `dist/courses/index.html`); other languages are written under
 * their prefix (`dist/ja/courses.html`, which nginx's `try_files $uri.html` serves for `/ja/courses`), plus
 * `<path>/index.html` where the path has child pages (so `/ja/courses/` is not a 403) and
 * `dist/ja/index.html` for the language's home page.
 */
export function prerenderRoutes({ contentDir, distDir, origin = SITE_ORIGIN, localesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'src/i18n/locales') }) {
  const indexHtmlPath = path.join(distDir, 'index.html')
  if (!fs.existsSync(indexHtmlPath)) return { count: 0 }

  const templateHtml = fs.readFileSync(indexHtmlPath, 'utf8')
  const catalog = loadContentCatalog(contentDir)
  const dictionaries = loadDictionaries(localesDir)
  const allRoutes = collectRoutes(contentDir)

  // Deduplicate routes by clean path so /tutorials/uno-blink and /tutorials/uno-blink?board=uno
  // map to the exact same canonical static page
  const cleanPaths = [...new Set(allRoutes.map((r) => r.split('?')[0].replace(/\/+$/, '') || '/'))]
  const write = (file, html) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, html, 'utf8')
  }

  // Paths with child pages are also directories in dist/<prefix>/. nginx's `try_files $uri/` would match
  // the directory for a trailing-slash URL (`/ja/courses/`) and answer 403 without an index.html in it.
  const parents = new Set(cleanPaths.flatMap(p => p.split('/').slice(1, -1).map((_, i, parts) => `/${parts.slice(0, i + 1).join('/')}`)))

  let count = 0
  for (const locale of LOCALES.filter(code => dictionaries[code])) {
    for (const pathname of cleanPaths) {
      const meta = localizeMetadata(getRouteMetadata(pathname, catalog, origin), pathname, locale, dictionaries[locale], origin)
      const pageHtml = injectHeadMetadata(templateHtml, meta)
      count++
      if (locale === DEFAULT_LOCALE) {
        if (pathname === '/') { write(indexHtmlPath, pageHtml); continue }
        const subPath = pathname.slice(1)
        write(path.join(distDir, subPath, 'index.html'), pageHtml)
        write(`${path.join(distDir, subPath)}.html`, pageHtml)
        continue
      }
      const prefix = LOCALE_PREFIX[locale].slice(1)
      if (pathname === '/') {
        write(path.join(distDir, `${prefix}.html`), pageHtml)
        write(path.join(distDir, prefix, 'index.html'), pageHtml)
        continue
      }
      write(`${path.join(distDir, prefix, pathname.slice(1))}.html`, pageHtml)
      if (parents.has(pathname)) write(path.join(distDir, prefix, pathname.slice(1), 'index.html'), pageHtml)
    }
  }

  return { count }
}
