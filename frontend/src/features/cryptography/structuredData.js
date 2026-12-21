import { useEffect } from 'react'
import { SITE_ORIGIN } from '../../ui/SeoManager.jsx'
import { localizePath } from '../../../localeRoutes.js'

/**
 * schema.org JSON-LD for academy pages (PRD §14): a BreadcrumbList and, on course pages, a Course with
 * its provider. No ratings, prices, credentials or accreditation are claimed.
 */
export function breadcrumbData(items, locale = 'en') {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({ '@type': 'ListItem', position: index + 1, name: item.name, item: `${SITE_ORIGIN}${localizePath(item.path, locale)}` })),
  }
}

export function courseData(course, locale = 'en') {
  return {
    '@context': 'https://schema.org',
    '@type': 'Course',
    name: course.title,
    description: course.summary,
    url: `${SITE_ORIGIN}${localizePath(`/cryptography/${course.id}`, locale)}`,
    inLanguage: 'en',
    educationalLevel: course.level,
    timeRequired: `PT${course.minutes}M`,
    isAccessibleForFree: true,
    teaches: course.objectives,
    provider: { '@type': 'Organization', name: 'VoltQuest', sameAs: SITE_ORIGIN },
    hasCourseInstance: { '@type': 'CourseInstance', courseMode: 'online', courseWorkload: `PT${course.minutes}M` },
  }
}

/** Keeps one JSON-LD script in <head> for the current page and removes it on leave. */
export function useStructuredData(data) {
  const json = JSON.stringify(data)
  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const script = document.createElement('script')
    script.type = 'application/ld+json'
    script.dataset.vqStructured = 'cryptography'
    script.textContent = json.replace(/</g, '\\u003c')
    document.head.appendChild(script)
    return () => script.remove()
  }, [json])
}
