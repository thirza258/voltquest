// Course tracks from content/course-catalog.json (see courseCatalog.js): ids, routes, labels and
// counts computed at build time. Use these instead of typing track lists or course counts.
import { TRACKS } from 'virtual:vq-course-catalog'

export { TRACKS }

const BY_ID = new Map(TRACKS.map(track => [track.id, track]))

export const trackById = id => BY_ID.get(id) ?? null

/** The track whose hub or course pages contain `pathname`, or null. */
export function trackForPath(pathname) {
  const clean = (pathname ?? '').split('?')[0].replace(/\/+$/, '')
  return TRACKS.find(track => clean === track.route || clean.startsWith(`${track.route}/`)) ?? null
}

/** Fill `{courses}`, `{lessons}` and `{exams}` in a card or hub metrics template. */
export const metricsValues = track => (track ? { courses: track.courses, lessons: track.lessons, exams: track.exams } : {})
