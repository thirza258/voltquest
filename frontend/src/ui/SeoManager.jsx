import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { TRACKS } from '../content/tracks.js'
import { useI18n } from '../i18n/index.jsx'
import { OG_LOCALE, alternateLinks, localizePath, localizeTitle } from '../../localeRoutes.js'
import { CRYPTO_LEVEL_PAGES } from '../features/cryptography/seo.js'
import { FORENSICS_PAGES } from '../features/forensics/seo.js'

export const SITE_ORIGIN = 'https://pcb.nevatal.id'

const HUB_TITLES = {
  ...Object.fromEntries(TRACKS.map(track => [track.route, track.hubTitle])),
  '/': 'VoltQuest — learn electronics by playing',
  '/campaign': 'Campaign Mode — VoltQuest',
  '/certificates': 'Certificates — VoltQuest',
  '/paths': 'Learning Paths — VoltQuest',
  '/search': 'Search — VoltQuest',
  '/tutorials': 'Electronics Tutorials — VoltQuest',
  '/courses': 'Engineering Courses — VoltQuest',
  '/sandbox': 'Electronics & Systems Sandbox — VoltQuest',
  '/showcase': 'Circuit Showcase — VoltQuest',
  '/community': 'Community — VoltQuest',
  '/leaderboard': 'Player Leaderboard — VoltQuest',
  '/privacy': 'Privacy Policy — VoltQuest',
  '/terms': 'Terms of Service — VoltQuest',
  ...Object.fromEntries(Object.entries({ ...CRYPTO_LEVEL_PAGES, ...FORENSICS_PAGES }).map(([route, page]) => [route, page.title])),
}

const SECTION_LABELS = {
  tutorials: 'Tutorial',
  paths: 'Learning path',
  // One entry per course track, from content/course-catalog.json.
  ...Object.fromEntries(TRACKS.map(track => [track.route.slice(1), track.label])),
}

function formatSlug(slug) {
  return slug
    .split('-')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

/** `pathname` is the app's unprefixed path; the canonical URL is the page in `locale`. */
export function resolveClientCanonical(pathname, locale = 'en') {
  const cleanPath = pathname.split('?')[0].replace(/\/+$/, '') || '/'
  return `${SITE_ORIGIN}${localizePath(cleanPath, locale)}`
}

export function resolveClientTitle(pathname) {
  const cleanPath = pathname.split('?')[0].replace(/\/+$/, '') || '/'
  if (HUB_TITLES[cleanPath]) return HUB_TITLES[cleanPath]

  const parts = cleanPath.split('/').filter(Boolean)
  if (parts.length >= 2) {
    const section = parts[0]
    const slug = parts[1]
    const label = SECTION_LABELS[section]
    if (label) {
      return `${formatSlug(slug)} — ${label} — VoltQuest`
    }
    if (section === 'play') {
      return `Level ${slug.toUpperCase()} — VoltQuest`
    }
  }

  return 'VoltQuest — learn electronics by playing'
}

function upsert(selector, create) {
  let element = document.head.querySelector(selector)
  if (!element) {
    element = create()
    document.head.appendChild(element)
  }
  return element
}

/** Title, canonical URL, `og:url`, `og:locale` and one `hreflang` link per language for the current page. */
export function updateHeadSeo(pathname, locale = 'en', t = text => text) {
  const canonicalUrl = resolveClientCanonical(pathname, locale)
  const title = localizeTitle(resolveClientTitle(pathname), t)
  const cleanPath = pathname.split('?')[0].replace(/\/+$/, '') || '/'

  for (const old of document.head.querySelectorAll('link[rel="alternate"][hreflang]')) old.remove()
  for (const { hreflang, href } of alternateLinks(cleanPath, SITE_ORIGIN)) {
    const link = document.createElement('link')
    link.setAttribute('rel', 'alternate')
    link.setAttribute('hreflang', hreflang)
    link.setAttribute('href', href)
    document.head.appendChild(link)
  }
  upsert('meta[property="og:locale"]', () => {
    const meta = document.createElement('meta')
    meta.setAttribute('property', 'og:locale')
    return meta
  }).setAttribute('content', OG_LOCALE[locale] ?? OG_LOCALE.en)

  if (title) {
    document.title = title
  }

  let canonicalEl = document.querySelector('link[rel="canonical"]')
  if (!canonicalEl) {
    canonicalEl = document.createElement('link')
    canonicalEl.setAttribute('rel', 'canonical')
    document.head.appendChild(canonicalEl)
  }
  canonicalEl.setAttribute('href', canonicalUrl)

  let ogUrl = document.querySelector('meta[property="og:url"]')
  if (!ogUrl) {
    ogUrl = document.createElement('meta')
    ogUrl.setAttribute('property', 'og:url')
    document.head.appendChild(ogUrl)
  }
  ogUrl.setAttribute('content', canonicalUrl)
}

export default function SeoManager() {
  const location = useLocation()
  const { locale, t } = useI18n()

  useEffect(() => {
    updateHeadSeo(location.pathname, locale, t)
  }, [location.pathname, locale, t])

  return null
}
