import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installMemoryStorage } from '../../test-utils/localStorage.js'

const client = vi.hoisted(() => ({
  token: null,
  api: { courseProgress: { list: vi.fn(), setReads: vi.fn(), attempt: vi.fn(), import: vi.fn() } },
}))
vi.mock('../../api/client.js', () => ({ api: client.api, getToken: () => client.token }))

const { forgetCourseProgress, mergeServerProgress, pushCourseReads, submitExamAttempt, syncCourseProgress, PENDING_KEY, SYNC_KEY } = await import('./progressSync.js')
const { readCourseProgress, saveCourseProgress, COURSE_PROGRESS_KEY } = await import('./progress.js')

const course = { id: 'sync-course', version: 2, lessons: [{ id: 'one' }, { id: 'two' }, { id: 'three' }], exam: { passPercent: 80 } }
const serverEntry = (patch = {}) => ({ course_id: 'sync-course', course_version: 2, read: [], attempts: 0, best_percent: null,
  last_percent: null, passed: false, imported_attempts: 0, imported_best_percent: null, updated_at: '2026-12-07T00:00:00+00:00', ...patch })

beforeEach(() => {
  installMemoryStorage()
  vi.useFakeTimers()
  client.token = null
  for (const fn of Object.values(client.api.courseProgress)) fn.mockReset().mockResolvedValue({})
})
afterEach(() => vi.useRealTimers())

it('merges server progress: reads combine, counts and best scores take the larger value', () => {
  const local = { 'sync-course': { version: 2, read: ['two'], attempts: 3, bestPercent: 60, lastPercent: 60 }, other: { version: 1, read: ['x'] } }
  const merged = mergeServerProgress(local, [serverEntry({ read: ['one'], attempts: 2, best_percent: 100, last_percent: 80 })])
  expect(merged['sync-course']).toEqual({ version: 2, read: ['two', 'one'], attempts: 3, bestPercent: 100, lastPercent: 60 })
  expect(merged.other).toEqual(local.other)
  localStorage.setItem(COURSE_PROGRESS_KEY, JSON.stringify(merged))
  expect(readCourseProgress(course)).toEqual({ read: ['one', 'two'], attempts: 3, bestPercent: 100, lastPercent: 60 })
})

it('replaces a browser entry at another course version and ignores malformed entries', () => {
  const local = { 'sync-course': { version: 1, read: ['old'], attempts: 4, bestPercent: 100, lastPercent: 100 } }
  const merged = mergeServerProgress(local, [serverEntry({ read: ['one'] }), null, { course_id: 3 }])
  expect(merged['sync-course']).toEqual({ version: 2, read: ['one'], attempts: 0, bestPercent: null, lastPercent: null })
})

it('uses self-reported imported scores for display without inventing a last score above the best', () => {
  const merged = mergeServerProgress({}, [serverEntry({ imported_attempts: 2, imported_best_percent: 80 })])
  expect(merged['sync-course']).toEqual({ version: 2, read: [], attempts: 2, bestPercent: 80, lastPercent: 80 })
})

const guestPlayer = { id: 'player-1', username: null }

it('sends nothing without a session, but keeps exam attempts for the next sync', async () => {
  pushCourseReads(course, ['one'])
  vi.runAllTimers()
  expect(await submitExamAttempt(course, { q: 'a' })).toBeNull()
  expect(await syncCourseProgress(guestPlayer)).toBe(false)
  expect(client.api.courseProgress.setReads).not.toHaveBeenCalled()
  expect(client.api.courseProgress.attempt).not.toHaveBeenCalled()
  expect(client.api.courseProgress.list).not.toHaveBeenCalled()
  expect(JSON.parse(localStorage.getItem(PENDING_KEY))).toEqual([{ courseId: 'sync-course', version: 2, answers: { q: 'a' } }])
})

it('sends changed reads once, debounced, when a lesson is marked', () => {
  client.token = 'token'
  saveCourseProgress(course, { read: ['one'], attempts: 0, bestPercent: null, lastPercent: null })
  saveCourseProgress(course, { read: ['one', 'two'], attempts: 0, bestPercent: null, lastPercent: null })
  saveCourseProgress(course, { read: ['one', 'two'], attempts: 0, bestPercent: null, lastPercent: null })
  vi.runAllTimers()
  expect(client.api.courseProgress.setReads).toHaveBeenCalledTimes(1)
  expect(client.api.courseProgress.setReads).toHaveBeenCalledWith('sync-course', { course_version: 2, read: ['one', 'two'] })
})

it('submits exam answers for server grading; network failures queue the attempt, rejections do not', async () => {
  client.token = 'token'
  client.api.courseProgress.attempt.mockResolvedValueOnce({ percent: 80, passed: true })
    .mockRejectedValueOnce(Object.assign(new Error('offline'), { status: 0, isNetwork: true }))
    .mockRejectedValueOnce(Object.assign(new Error('stale'), { status: 409 }))
  expect(await submitExamAttempt(course, { q1: 'a' })).toEqual({ percent: 80, passed: true })
  expect(client.api.courseProgress.attempt).toHaveBeenCalledWith('sync-course', { course_version: 2, answers: { q1: 'a' } })
  expect(await submitExamAttempt(course, { q1: 'b' })).toBeNull()
  expect(await submitExamAttempt(course, { q1: 'c' })).toBeNull()
  expect(JSON.parse(localStorage.getItem(PENDING_KEY))).toEqual([{ courseId: 'sync-course', version: 2, answers: { q1: 'b' } }])

  client.api.courseProgress.attempt.mockReset().mockResolvedValue({ percent: 60, passed: false })
  client.api.courseProgress.list.mockResolvedValue({ progress: [] })
  await syncCourseProgress(guestPlayer)
  expect(client.api.courseProgress.attempt).toHaveBeenCalledWith('sync-course', { course_version: 2, answers: { q1: 'b' } })
  expect(localStorage.getItem(PENDING_KEY)).toBeNull()
})

it('imports the browser record once per player, then pulls the account copy', async () => {
  client.token = 'token'
  localStorage.setItem(COURSE_PROGRESS_KEY, JSON.stringify({
    'sync-course': { version: 2, read: ['one'], attempts: 1, bestPercent: 80, lastPercent: 80 },
    'Bad Id': { version: 1 },
    broken: 'nope',
  }))
  client.api.courseProgress.list.mockResolvedValue({ progress: [serverEntry({ read: ['one', 'three'], attempts: 1, best_percent: 100, last_percent: 100 })] })
  const events = []
  globalThis.window = { dispatchEvent: event => events.push(event.type) }
  globalThis.CustomEvent ??= class { constructor(type) { this.type = type } }
  try {
    expect(await syncCourseProgress(guestPlayer)).toBe(true)
    expect(client.api.courseProgress.import).toHaveBeenCalledWith({ 'sync-course': { version: 2, read: ['one'], attempts: 1, bestPercent: 80 } })
    expect(JSON.parse(localStorage.getItem(SYNC_KEY))).toEqual({ 'player-1': true })
    expect(readCourseProgress(course)).toEqual({ read: ['one', 'three'], attempts: 1, bestPercent: 100, lastPercent: 80 })
    expect(events).toEqual(['vq:course-progress'])

    await syncCourseProgress(guestPlayer)
    expect(client.api.courseProgress.import).toHaveBeenCalledTimes(1)
    await syncCourseProgress({ id: 'player-2', username: null })
    expect(client.api.courseProgress.import).toHaveBeenCalledTimes(2)
    await syncCourseProgress({ id: 'player-3', username: 'someone_else' })
    expect(client.api.courseProgress.import).toHaveBeenCalledTimes(2)
  } finally {
    delete globalThis.window
  }
})

it('retries the import on the next sync when it fails', async () => {
  client.token = 'token'
  localStorage.setItem(COURSE_PROGRESS_KEY, JSON.stringify({ 'sync-course': { version: 2, read: ['one'] } }))
  client.api.courseProgress.import.mockRejectedValueOnce(new Error('offline'))
  expect(await syncCourseProgress(guestPlayer)).toBe(false)
  expect(localStorage.getItem(SYNC_KEY)).toBeNull()
  client.api.courseProgress.list.mockResolvedValue({ progress: [] })
  expect(await syncCourseProgress(guestPlayer)).toBe(false)
  expect(client.api.courseProgress.import).toHaveBeenCalledTimes(2)
  expect(JSON.parse(localStorage.getItem(SYNC_KEY))).toEqual({ 'player-1': true })
})

it('sends reads the account lacks, as a superset of the account copy', async () => {
  client.token = 'token'
  localStorage.setItem(SYNC_KEY, JSON.stringify({ 'player-1': true }))
  localStorage.setItem(COURSE_PROGRESS_KEY, JSON.stringify({
    'sync-course': { version: 2, read: ['two'] },
    'offline-course': { version: 1, read: ['a'] },
    'in-step': { version: 3, read: ['x'] },
  }))
  client.api.courseProgress.list.mockResolvedValue({ progress: [
    serverEntry({ read: ['one'] }),
    serverEntry({ course_id: 'in-step', course_version: 3, read: ['x', 'y'] }),
  ] })
  await syncCourseProgress(guestPlayer)
  expect(client.api.courseProgress.import).not.toHaveBeenCalled()
  expect(client.api.courseProgress.setReads.mock.calls).toEqual([
    ['sync-course', { course_version: 2, read: ['two', 'one'] }],
    ['offline-course', { course_version: 1, read: ['a'] }],
  ])
})

it('forgets the browser record, sync marks and queued attempts on an identity switch', () => {
  for (const key of [COURSE_PROGRESS_KEY, SYNC_KEY, PENDING_KEY]) localStorage.setItem(key, '{}')
  client.token = 'token'
  pushCourseReads(course, ['one'])
  forgetCourseProgress()
  vi.runAllTimers()
  expect(client.api.courseProgress.setReads).not.toHaveBeenCalled()
  for (const key of [COURSE_PROGRESS_KEY, SYNC_KEY, PENDING_KEY]) expect(localStorage.getItem(key)).toBeNull()
})
