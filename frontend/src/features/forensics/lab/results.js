import { readJson, writeJson } from '../../../lib/storage.js'

export const RESULTS_KEY = 'vq.forensics.results'
export const RESULTS_EVENT = 'vq-forensics-results'
/** Results of a guided lab are kept per course exercise, because one evidence pack serves several courses. */
export const resultKey = (id, exercise = null) => exercise ? `${id}/${exercise}` : id

/** Best practical results per case: `{ [caseId]: { version, best, passed, completed, review } }`; `review` is a passed peer review. */
export function readResults() { const value = readJson(RESULTS_KEY); return value && typeof value === 'object' && !Array.isArray(value) ? value : {} }
export function saveResult(id, entry) {
  const all = readResults(), previous = all[id]?.version === entry.version ? all[id] : null
  const next = { version: entry.version, best: Math.max(previous?.best ?? 0, entry.best ?? 0), passed: Boolean(previous?.passed || entry.passed), completed: Boolean(previous?.completed || entry.completed), review: Boolean(previous?.review || entry.review) }
  const saved = writeJson(RESULTS_KEY, { ...all, [id]: next })
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(RESULTS_EVENT))
  return saved
}
