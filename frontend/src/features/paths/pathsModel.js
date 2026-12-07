/**
 * Presentation helpers for learning paths. Every rule (module status, completion, verification,
 * competency mastery) is computed on the server (`backend/app/services/paths.py`, CONTRACTS §35);
 * this module only labels what the server returned.
 */

/** "About 12 hours" style estimate from minutes, rounded to the nearest half hour (at least half an hour). */
export function estimateHours(minutes) {
  const value = Math.max(0.5, Math.round((Number(minutes) || 0) / 30) / 2)
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

export const MODULE_STATUS = {
  completed: { label: 'Completed', tone: 'success' },
  available: { label: 'Available', tone: 'brand' },
  locked: { label: 'Locked', tone: 'neutral' },
}

export const COMPETENCY_STATE = {
  mastered: { label: 'Mastered', tone: 'success' },
  in_progress: { label: 'In progress', tone: 'brand' },
  not_started: { label: 'Not started', tone: 'neutral' },
}

/** How a course's pass counts: graded on the server, imported from this browser's history, or not yet. */
export function passLabel(passedBy) {
  if (passedBy === 'server') return { label: 'Passed', tone: 'success' }
  if (passedBy === 'self_reported') return { label: 'Passed (self-reported)', tone: 'warning' }
  return null
}

/** One sentence that explains where the learner stands in a path. */
export function pathStanding(progress) {
  if (!progress) return null
  if (progress.complete && progress.verified) return 'Path complete. Every required exam was graded on the server.'
  if (progress.complete) return 'Path complete. Some passes are self-reported from browser history; take those exams again here to verify the path.'
  return '{passed} of {required} required courses passed.'
}

/** Course references of a path definition, by id. */
export function coursesById(path) {
  return Object.fromEntries((path?.modules ?? []).flatMap(module => module.courses).map(course => [course.id, course]))
}
