// Server copy of self-study course progress (docs/API.md "Course progress", PRD VQ-005).
// The browser record (vq.courses.v1, ./progress.js) stays the working copy so courses work offline;
// this module mirrors it to the player's account (a guest account until claimed) when online.
import { api, getToken } from '../../api/client.js'
import { readJson, removeKey, writeJson } from '../../lib/storage.js'

export const SYNC_KEY = 'vq.courses.sync.v1'
export const PENDING_KEY = 'vq.courses.pending.v1'
export const COURSE_PROGRESS_EVENT = 'vq:course-progress'
const PROGRESS_KEY = 'vq.courses.v1'
const READS_DELAY_MS = 800
const IMPORT_CHUNK = 500
const MAX_PENDING = 50
const timers = new Map()

const score = value => Number.isInteger(value) && value >= 0 && value <= 100 && value % 20 === 0
const isRecord = value => value && typeof value === 'object' && !Array.isArray(value)

/** Send the lessons marked as read, debounced per course. Without a session the next sync sends them. */
export function pushCourseReads(course, read) {
  if (!getToken() || !course?.id) return
  clearTimeout(timers.get(course.id))
  timers.set(course.id, setTimeout(() => {
    timers.delete(course.id)
    api.courseProgress.setReads(course.id, { course_version: course.version, read }).catch(() => {})
  }, READS_DELAY_MS))
}

function queueAttempt(attempt) {
  const pending = readJson(PENDING_KEY, [])
  writeJson(PENDING_KEY, [...(Array.isArray(pending) ? pending : []), attempt].slice(-MAX_PENDING))
}

/**
 * Grade an exam attempt on the server. Resolves to the server's result, or null when it could not be
 * sent; attempts made offline or before a session exists are queued and sent by the next sync.
 */
export async function submitExamAttempt(course, answers) {
  if (!course?.id) return null
  const attempt = { courseId: course.id, version: course.version, answers }
  if (!getToken()) { queueAttempt(attempt); return null }
  try {
    return await api.courseProgress.attempt(course.id, { course_version: course.version, answers })
  } catch (error) {
    if (error?.isNetwork || error?.status >= 500 || error?.status === 429) queueAttempt(attempt)
    return null
  }
}

async function flushPendingAttempts() {
  const pending = readJson(PENDING_KEY, [])
  if (!Array.isArray(pending) || !pending.length) return
  const kept = []
  for (const attempt of pending) {
    if (!isRecord(attempt) || typeof attempt.courseId !== 'string' || !isRecord(attempt.answers)) continue
    try {
      await api.courseProgress.attempt(attempt.courseId, { course_version: attempt.version, answers: attempt.answers })
    } catch (error) {
      // Rejected attempts (other version, unknown course) are dropped; transient failures stay queued.
      if (error?.isNetwork || error?.status >= 500 || error?.status === 429) kept.push(attempt)
    }
  }
  if (kept.length) writeJson(PENDING_KEY, kept)
  else removeKey(PENDING_KEY)
}

/**
 * Merge server entries into the browser record. Reads are combined; attempt counts and best scores
 * take the larger value, since each browser attempt is also sent to the server. A server entry at
 * another course version replaces the browser's (the server only reports current versions).
 */
export function mergeServerProgress(local, serverEntries) {
  const merged = isRecord(local) ? { ...local } : {}
  for (const entry of serverEntries ?? []) {
    if (!isRecord(entry) || typeof entry.course_id !== 'string') continue
    const own = isRecord(merged[entry.course_id]) && merged[entry.course_id].version === entry.course_version ? merged[entry.course_id] : null
    const read = [...new Set([...(Array.isArray(own?.read) ? own.read : []), ...(entry.read ?? [])])]
    const attempts = Math.max(Number.isSafeInteger(own?.attempts) ? own.attempts : 0, entry.attempts ?? 0, entry.imported_attempts ?? 0)
    const best = [own?.bestPercent, entry.best_percent, entry.imported_best_percent].filter(score)
    const next = { version: entry.course_version, read, attempts: 0, bestPercent: null, lastPercent: null }
    if (attempts > 0 && best.length) {
      const bestPercent = Math.max(...best)
      const last = [own?.lastPercent, entry.last_percent].find(score) ?? bestPercent
      Object.assign(next, { attempts, bestPercent, lastPercent: Math.min(last, bestPercent) })
    }
    merged[entry.course_id] = next
  }
  return merged
}

const validId = id => /^[a-z0-9-]{1,80}$/.test(id)
const cleanReads = read => (Array.isArray(read) ? read.filter(item => typeof item === 'string' && item.length <= 80).slice(0, 100) : [])

function importEntries(local) {
  const entries = {}
  for (const [id, entry] of Object.entries(isRecord(local) ? local : {})) {
    if (!validId(id) || !isRecord(entry) || !Number.isSafeInteger(entry.version) || entry.version < 1) continue
    const attempts = Number.isSafeInteger(entry.attempts) && entry.attempts > 0 ? entry.attempts : 0
    entries[id] = {
      version: entry.version,
      read: cleanReads(entry.read),
      attempts,
      ...(attempts && score(entry.bestPercent) ? { bestPercent: entry.bestPercent } : {}),
    }
  }
  return entries
}

/** Send read sets the account lacks (marked offline, or a send that failed). `merged` already
 * contains the account's reads, so each request sends a superset of what the account has. */
async function pushMissingReads(merged, serverEntries) {
  const server = new Map((serverEntries ?? []).map(entry => [entry.course_id, entry]))
  for (const [id, entry] of Object.entries(merged)) {
    if (!validId(id) || !isRecord(entry) || !Number.isSafeInteger(entry.version)) continue
    const read = cleanReads(entry.read)
    const known = server.get(id)
    const serverRead = known && known.course_version === entry.version ? known.read ?? [] : []
    if (read.every(item => serverRead.includes(item))) continue
    await api.courseProgress.setReads(id, { course_version: entry.version, read }).catch(() => {})
  }
}

/**
 * Bring the browser record and the account together. For a guest, the browser record is first
 * uploaded once (kept as self-reported on the server). Queued exam attempts are sent, the account's
 * progress is merged into the browser, and reads the account lacks are sent. A claimed account never
 * receives an import: on a shared browser the record may belong to someone else (see
 * `forgetCourseProgress`). Returns true when the browser record was refreshed.
 */
export async function syncCourseProgress(player) {
  const playerId = player?.id
  if (!getToken() || !playerId) return false
  try {
    const synced = readJson(SYNC_KEY, {})
    if (!player.username && (!isRecord(synced) || !synced[playerId])) {
      const entries = Object.entries(importEntries(readJson(PROGRESS_KEY, {})))
      for (let index = 0; index < entries.length; index += IMPORT_CHUNK) {
        await api.courseProgress.import(Object.fromEntries(entries.slice(index, index + IMPORT_CHUNK)))
      }
      writeJson(SYNC_KEY, { ...(isRecord(synced) ? synced : {}), [playerId]: true })
    }
    await flushPendingAttempts()
    const { progress } = await api.courseProgress.list()
    const merged = mergeServerProgress(readJson(PROGRESS_KEY, {}), progress)
    const written = progress?.length ? writeJson(PROGRESS_KEY, merged) : false
    if (written && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(COURSE_PROGRESS_EVENT))
    await pushMissingReads(merged, progress)
    return written
  } catch {
    return false
  }
}

/**
 * Forget this browser's course progress when the person changes: logging in to another account or
 * logging out. Mirrors how the campaign store treats an identity switch, so one person's progress is
 * never uploaded into, or shown to, another account.
 */
export function forgetCourseProgress() {
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
  removeKey(PROGRESS_KEY)
  removeKey(SYNC_KEY)
  removeKey(PENDING_KEY)
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') window.dispatchEvent(new CustomEvent(COURSE_PROGRESS_EVENT))
}
