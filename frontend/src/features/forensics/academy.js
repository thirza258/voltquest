/**
 * Progress rules of the academy (docs/DIGITAL_FORENSICS.md §8): levels, tiers, competencies and recommendations. Pure
 * functions over saved exam progress, investigation results and Python lab results. Nothing here locks a course.
 */
export const passed = (course, progress) => (progress?.bestPercent ?? -1) >= course.exam.passPercent
export const started = progress => Boolean(progress?.attempts || progress?.read?.length)
const isMission = item => item.kind !== 'lab'

/**
 * Everything the rules look at: `progress` by course id, `results` by case or `case/exercise`, `python` by exercise id
 * (`{ passed, hidden }`).
 */
export function levelProgress(level, { courses, progress, cases, results }) {
  const members = courses.filter(course => course.level === level), missions = cases.filter(item => item.level === level && isMission(item))
  return {
    courses: members.length, passed: members.filter(course => passed(course, progress[course.id])).length,
    lessons: members.reduce((sum, course) => sum + course.lessons.length, 0), read: members.reduce((sum, course) => sum + (progress[course.id]?.read.length ?? 0), 0),
    missions: missions.length, solved: missions.filter(item => results[item.id]?.passed).length,
  }
}

const done = value => ({ value: value ? 1 : 0, total: 1 })
const met = check => check.value >= check.total
const CHECKS = {
  foundation: ({ exams, missions }) => [exams('beginner'), missions('beginner', 1)],
  practitioner: ({ exams, missions, tier }) => [tier('foundation'), exams('intermediate'), missions('intermediate', 3)],
  specialist: ({ domain, solved, tier }) => [tier('practitioner'), domain('advanced'), solved('compromised-infrastructure')],
  'research-expert': ({ exams, solved, code, tier }) => [tier('specialist'), exams('expert'), solved('multi-environment', true), code('expert')],
}

/** Each tier with one `{ text, value, total, met }` per requirement; a tier is earned when all are met. */
export function tierProgress(tiers, context) {
  const { courses, progress, cases, results, python = {}, exercises = [] } = context
  const count = list => ({ value: list.filter(course => passed(course, progress[course.id])).length, total: list.length })
  const earned = {}
  const rules = {
    exams: level => count(courses.filter(course => course.level === level)),
    missions: (level, total) => ({ value: Math.min(total, cases.filter(item => item.level === level && isMission(item) && results[item.id]?.passed).length), total }),
    /** The specialist domain that is closest to complete counts. */
    domain: level => [...new Set(courses.filter(course => course.level === level).map(course => course.domain))]
      .map(id => count(courses.filter(course => course.level === level && course.domain === id)))
      .reduce((best, item) => !best || item.value / item.total > best.value / best.total ? item : best, null) ?? done(false),
    solved: (id, review = false) => done(results[id]?.passed && (!review || results[id].review)),
    code: level => done(exercises.some(item => item.level === level && python[item.id]?.hidden)),
    tier: id => done(earned[id]),
  }
  return tiers.map(tier => {
    const checks = CHECKS[tier.id](rules)
    earned[tier.id] = checks.every(met)
    return { ...tier, requirements: tier.requires.map((text, index) => ({ text, ...checks[index], met: met(checks[index]) })), earned: earned[tier.id] }
  })
}

const practicalDone = (id, { results, python = {} }) => id.startsWith('python/') ? Boolean(python[id.slice(7)]?.passed) : Boolean(results[id]?.passed)

/** A competency needs every listed exam and every listed practical exercise; exams alone are never enough. */
export function competencyProgress(item, context) {
  const exams = item.courses.filter(id => passed(context.courses.find(course => course.id === id), context.progress[id])).length
  const practicals = item.practicals.filter(id => practicalDone(id, context)).length
  return { exams, practicals, demonstrated: exams === item.courses.length && practicals === item.practicals.length, begun: exams + practicals > 0 }
}

/** The first course whose exam is open and whose prerequisites are passed; a started course goes first. */
export function nextCourse(courses, progress) {
  const byId = Object.fromEntries(courses.map(course => [course.id, course]))
  const open = courses.filter(course => !passed(course, progress[course.id]))
  const ready = open.filter(course => course.prerequisites.every(id => !byId[id] || passed(byId[id], progress[id])))
  return ready.find(course => started(progress[course.id])) ?? ready[0] ?? open[0] ?? null
}

export const missingPrerequisites = (course, courses, progress) => course.prerequisites.map(id => courses.find(item => item.id === id)).filter(item => item && !passed(item, progress[item.id]))
export const dependents = (course, courses) => courses.filter(item => item.prerequisites.includes(course.id))

/** Other courses of the same specialist domain, nearest level first. */
export function relatedCourses(course, courses, limit = 4) {
  const taken = new Set([course.id, ...course.prerequisites, ...dependents(course, courses).map(item => item.id)])
  return courses.filter(item => !taken.has(item.id) && item.domain === course.domain).sort((a, b) => Math.abs(a.order - course.order) - Math.abs(b.order - course.order)).slice(0, limit)
}

export const completionOf = (course, progress) => passed(course, progress) ? 'passed' : started(progress) ? 'started' : 'new'
export const DURATIONS = { short: [0, 80], medium: [81, 95], long: [96, Infinity] }

/** Course discovery (PRD §14): every filter is optional and they combine. */
export function filterCourses(courses, progress, filters, textOf = course => `${course.code} ${course.title} ${course.summary}`) {
  const byId = Object.fromEntries(courses.map(course => [course.id, course]))
  const needle = (filters.q ?? '').trim().toLocaleLowerCase()
  const range = DURATIONS[filters.time]
  return courses.filter(course => (!filters.level || course.level === filters.level)
    && (!filters.domain || course.domain === filters.domain)
    && (!filters.os || course.os.includes(filters.os) || (filters.os !== 'any' && course.os.includes('any')))
    && (!filters.tool || course.tools.includes(filters.tool))
    && (!filters.mode || course.mode === filters.mode)
    && (!range || (course.minutes >= range[0] && course.minutes <= range[1]))
    && (!filters.needs || (filters.needs === 'none' ? !course.prerequisites.length : course.prerequisites.every(id => passed(byId[id], progress[id]))))
    && (!filters.status || completionOf(course, progress[course.id]) === filters.status)
    && (!needle || textOf(course).toLocaleLowerCase().includes(needle)))
}
