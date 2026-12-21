/**
 * Academy progression (docs/CRYPTOGRAPHY.md §3): level status, advisory unlocking, derived badges and
 * the recommended next course. Pure functions over course progress, so they are tested without React.
 *
 * Level unlocking is advisory: course pages, exams and certificates stay open (the platform never gates
 * its catalogue). Ordered credit is enforced by the `cryptography-engineer` learning path.
 */

export const LEVEL_IDS = ['beginner', 'intermediate', 'advanced', 'expert']

export const passed = (course, progress) => (progress?.bestPercent ?? -1) >= course.exam.passPercent

/**
 * Status of each level: { id, total, passedCount, unlocked, completed, status } where status is
 * completed, available or locked. A level unlocks when every exam of the previous level is passed,
 * and is completed only when it is unlocked and all its exams are passed.
 */
export function levelStatuses(levels, courses, progressById) {
  let previousComplete = true
  return levels.map(level => {
    const members = courses.filter(course => course.level === level.id)
    const passedCount = members.filter(course => passed(course, progressById[course.id])).length
    const unlocked = previousComplete
    const allPassed = members.length > 0 && passedCount === members.length
    const completed = unlocked && allPassed
    previousComplete = completed
    return { id: level.id, total: members.length, passedCount, unlocked, completed, status: completed ? 'completed' : unlocked ? 'available' : 'locked' }
  })
}

/** Badges earned: every listed course exam passed. */
export function earnedBadges(badges, courses, progressById) {
  const byId = Object.fromEntries(courses.map(course => [course.id, course]))
  return badges.map(badge => ({ ...badge, earned: badge.courses.every(id => byId[id] && passed(byId[id], progressById[id])), done: badge.courses.filter(id => byId[id] && passed(byId[id], progressById[id])).length }))
}

/** The first course, in order, that is not passed and whose level is unlocked; null when all passed. */
export function nextCourse(courses, statuses, progressById) {
  const unlocked = new Set(statuses.filter(status => status.unlocked).map(status => status.id))
  return courses.find(course => unlocked.has(course.level) && !passed(course, progressById[course.id]))
    ?? courses.find(course => !passed(course, progressById[course.id])) ?? null
}

/** Prerequisites of a course that are not passed yet. */
export const missingPrerequisites = (course, courses, progressById) => course.prerequisites.map(id => courses.find(item => item.id === id)).filter(item => item && !passed(item, progressById[item.id]))

/** Courses that list this course as a prerequisite (internal links to later topics). */
export const dependents = (course, courses) => courses.filter(item => item.prerequisites.includes(course.id))

export function totals(courses) {
  const lessons = courses.reduce((sum, course) => sum + course.lessons.length, 0)
  const practice = courses.reduce((sum, course) => sum + course.practice.length, 0)
  const exam = courses.reduce((sum, course) => sum + course.exam.questions.length, 0)
  return { courses: courses.length, lessons, labs: courses.length, challenges: courses.length, practice, examQuestions: exam, exams: courses.length }
}
