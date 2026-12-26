import { SITE_ORIGIN } from '../../ui/SeoManager.jsx'
import { localizePath } from '../../../localeRoutes.js'
import { courseHref } from './content.js'

/** schema.org Course for one course page. No rating, price, credential or accreditation is claimed. */
export function courseData(course, locale = 'en') {
  return {
    '@context': 'https://schema.org', '@type': 'Course', name: course.title, description: course.summary, courseCode: course.code,
    url: `${SITE_ORIGIN}${localizePath(courseHref(course.id), locale)}`, inLanguage: ['en', 'id'], educationalLevel: course.level, timeRequired: `PT${course.minutes}M`, isAccessibleForFree: true,
    provider: { '@type': 'Organization', name: 'VoltQuest', sameAs: SITE_ORIGIN },
    hasCourseInstance: { '@type': 'CourseInstance', courseMode: 'online', courseWorkload: `PT${course.minutes}M` },
  }
}
