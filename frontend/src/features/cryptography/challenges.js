import { readJson, writeJson } from '../../lib/storage.js'

/**
 * Applied-challenge self-assessment (docs/CRYPTOGRAPHY.md §3): the acceptance criteria the learner has
 * ticked and whether an exact-answer check matched. Kept in this browser only; exams remain the
 * graded, synced record.
 */
export const CHALLENGES_KEY = 'vq.crypto.challenges.v1'

const clean = entry => ({
  checked: Array.isArray(entry?.checked) ? [...new Set(entry.checked.filter(index => Number.isInteger(index) && index >= 0 && index < 12))].sort((a, b) => a - b) : [],
  matched: entry?.matched === true,
})

export function readChallenges() {
  const stored = readJson(CHALLENGES_KEY, {})
  return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}
}

export function readChallenge(courseId) {
  return clean(readChallenges()[courseId])
}

export function saveChallenge(courseId, entry) {
  return writeJson(CHALLENGES_KEY, { ...readChallenges(), [courseId]: clean(entry) })
}

/** A challenge is complete when every acceptance criterion is ticked and, if it has a check, the answer matched. */
export function challengeComplete(course, entry) {
  const state = clean(entry)
  return state.checked.length === course.challenge.acceptance.length && (!course.challenge.check || state.matched)
}

export function normalizeAnswer(value, mode) {
  const text = String(value ?? '')
  if (mode === 'letters') return text.toUpperCase().replace(/[^A-Z]/g, '')
  if (mode === 'lower') return text.trim().toLowerCase()
  if (mode === 'trim') return text.trim()
  return text.trim()
}

/** Compares an answer with the challenge check ({ type, answer, normalize }). */
export function checkAnswer(check, value) {
  if (check.type === 'number') {
    const normalized = String(value ?? '').trim().replace(/[\s,_]/g, '')
    return normalized !== '' && /^-?\d+(\.\d+)?$/.test(normalized) && normalized.replace(/^(-?)0+(?=\d)/, '$1') === String(check.answer).replace(/[\s,_]/g, '')
  }
  return normalizeAnswer(value, check.normalize) === normalizeAnswer(check.answer, check.normalize)
}
