import { useEffect, useReducer, useState } from 'react'
import { readCourseProgress, useCourseProgressUpdates } from '../courses/progress.js'
import { COURSES, EXERCISES, loadCourse, loadExercises, loadTools } from './content.js'
import { CASE_INDEX } from './lab/packs.js'
import { RESULTS_EVENT, readResults } from './lab/results.js'
import { PYTHON_RESULTS_EVENT, readPythonResults } from './python/results.js'

/** Everything the progress rules in academy.js need, refreshed when an exam, a case or a Python exercise is saved. */
export function useAcademy() {
  const [, refresh] = useReducer(count => count + 1, 0)
  useCourseProgressUpdates()
  useEffect(() => {
    for (const event of [RESULTS_EVENT, PYTHON_RESULTS_EVENT, 'storage']) window.addEventListener(event, refresh)
    return () => { for (const event of [RESULTS_EVENT, PYTHON_RESULTS_EVENT, 'storage']) window.removeEventListener(event, refresh) }
  }, [])
  return { courses: COURSES, cases: CASE_INDEX, exercises: EXERCISES, progress: Object.fromEntries(COURSES.map(course => [course.id, readCourseProgress(course)])), results: readResults(), python: readPythonResults() }
}

/** Loads one lazy content module; `retry` asks again after a failed download. */
function useLazy(key, load) {
  const [state, setState] = useState({ key: null, value: null, failed: false })
  const [attempt, retry] = useReducer(count => count + 1, 0)
  useEffect(() => {
    let live = true
    load(key).then(value => { if (live) setState({ key, value, failed: false }) }, () => { if (live) setState({ key, value: null, failed: true }) })
    return () => { live = false }
  }, [key, load, attempt])
  return state.key === key ? { value: state.value, failed: state.failed, retry } : { value: null, failed: false, retry }
}
export const useCourseBody = id => useLazy(id, loadCourse)
// Fixed functions, so that the effect in useLazy runs once per key.
export const useToolGuides = () => useLazy('tools', loadTools)
export const useExercises = () => useLazy('python', loadExercises)
