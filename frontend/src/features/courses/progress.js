import { useCallback, useEffect, useReducer, useState } from 'react'
import { readJson, writeJson } from '../../lib/storage.js'
import { readLearning, recordCourseLearning } from './learningRewards.js'
import { COURSE_PROGRESS_EVENT, pushCourseReads } from './progressSync.js'

export const COURSE_PROGRESS_KEY = 'vq.courses.v1'
const emptyProgress = () => ({ read: [], attempts: 0, bestPercent: null, lastPercent: null })
const score = value => Number.isInteger(value) && value >= 0 && value <= 100 && value % 20 === 0

/** Self-study progress: the browser record, mirrored to the player's account by ./progressSync.js.
 * Deliberately separate from player XP and assessment credentials. */
export function readCourseProgress(course) {
  const saved = readJson(COURSE_PROGRESS_KEY)
  const entry = saved && Object.hasOwn(saved, course.id) ? saved[course.id] : null
  if (!entry || entry.version !== course.version) return emptyProgress()
  const read = Array.isArray(entry.read) ? course.lessons.filter(lesson => entry.read.includes(lesson.id)).map(lesson => lesson.id) : []
  if (!Number.isSafeInteger(entry.attempts) || entry.attempts < 1 || !score(entry.bestPercent)
    || !score(entry.lastPercent) || entry.bestPercent < entry.lastPercent) return { ...emptyProgress(), read }
  return { read, attempts: entry.attempts, bestPercent: entry.bestPercent, lastPercent: entry.lastPercent }
}

export function saveCourseProgress(course, progress) {
  const previous = readCourseProgress(course)
  const learning = readLearning()
  const saved = readJson(COURSE_PROGRESS_KEY)
  const entries = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}
  const ok = writeJson(COURSE_PROGRESS_KEY, { ...entries, [course.id]: { ...progress, version: course.version } })
  const reads = progress.read ?? []
  if (reads.length !== previous.read.length || reads.some(id => !previous.read.includes(id))) pushCourseReads(course, reads)
  return ok && recordCourseLearning(course, previous, progress, learning)
}

function useProgressChanges(onChange) {
  useEffect(() => {
    const refresh = event => {
      if (event?.type === 'storage' && event.key !== COURSE_PROGRESS_KEY && event.key !== null) return
      onChange()
    }
    window.addEventListener(COURSE_PROGRESS_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => { window.removeEventListener(COURSE_PROGRESS_EVENT, refresh); window.removeEventListener('storage', refresh) }
  }, [onChange])
}

/**
 * `[progress, setProgress]` for one course page. It re-reads the browser record when account progress
 * is merged in (or another tab writes it), so a page opened before the merge never saves stale reads
 * over the account's.
 */
export function useCourseProgress(course) {
  const [progress, setProgress] = useState(() => readCourseProgress(course))
  const refresh = useCallback(() => setProgress(readCourseProgress(course)), [course])
  useProgressChanges(refresh)
  return [progress, setProgress]
}

/** Re-render a hub that reads many courses' progress when the browser record changes. */
export function useCourseProgressUpdates() {
  const [, bump] = useReducer(count => count + 1, 0)
  useProgressChanges(bump)
}
