import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { TRACKS } from '../content/tracks.js'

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

export function resolveClientCanonical(pathname) {
  const cleanPath = pathname.split('?')[0].replace(/\/+$/, '') || '/'
  return `${SITE_ORIGIN}${cleanPath}`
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

export function updateHeadSeo(pathname) {
  const canonicalUrl = resolveClientCanonical(pathname)
  const title = resolveClientTitle(pathname)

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

  useEffect(() => {
    updateHeadSeo(location.pathname)
  }, [location.pathname])

  return null
}
