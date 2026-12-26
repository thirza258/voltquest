import { readJson, writeJson } from '../../../lib/storage.js'

export const PYTHON_RESULTS_KEY = 'vq.forensics.python'
export const PYTHON_RESULTS_EVENT = 'vq-forensics-python'

/** `{ [exerciseId]: { passed, hidden } }`: visible tests passed, and hidden checks passed as well. */
export function readPythonResults() { const value = readJson(PYTHON_RESULTS_KEY); return value && typeof value === 'object' && !Array.isArray(value) ? value : {} }
export function savePythonResult(id, entry) {
  const all = readPythonResults(), previous = all[id] ?? {}
  const saved = writeJson(PYTHON_RESULTS_KEY, { ...all, [id]: { passed: Boolean(previous.passed || entry.passed), hidden: Boolean(previous.hidden || entry.hidden) } })
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(PYTHON_RESULTS_EVENT))
  return saved
}
