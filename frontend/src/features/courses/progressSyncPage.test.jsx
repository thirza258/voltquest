// @vitest-environment jsdom
// @vitest-environment-options { "url": "http://localhost:5173" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { LocaleProvider } from '../../i18n/index.jsx'
import { installMemoryStorage } from '../../test-utils/localStorage.js'

const client = vi.hoisted(() => ({
  token: null,
  api: { courseProgress: { list: vi.fn(), setReads: vi.fn(), attempt: vi.fn(), import: vi.fn() } },
}))
vi.mock('../../api/client.js', async importOriginal => ({ ...(await importOriginal()), api: client.api, getToken: () => client.token }))

const { getCourse } = await import('./content.js')
const { syncCourseProgress } = await import('./progressSync.js')
const { default: CoursePage } = await import('./CoursePage.jsx')

beforeEach(() => {
  installMemoryStorage()
  client.token = 'token'
  for (const fn of Object.values(client.api.courseProgress)) fn.mockReset().mockResolvedValue({})
})
afterEach(() => { cleanup(); vi.useRealTimers() })

it('a course page opened before the account merge never sends stale reads over the account copy', async () => {
  const course = getCourse('ee-circuits')
  const [first, second, third] = course.lessons.map(lesson => lesson.id)
  render(<LocaleProvider><MemoryRouter initialEntries={['/courses/ee-circuits']}><Routes><Route path="/courses/:courseId" element={<CoursePage />} /></Routes></MemoryRouter></LocaleProvider>)
  expect(screen.getByLabelText('Mark lesson 2 as read').checked).toBe(false)

  // The account (from another device) already has lessons 2 and 3.
  client.api.courseProgress.list.mockResolvedValue({ progress: [{ course_id: 'ee-circuits', course_version: course.version,
    read: [second, third], attempts: 0, best_percent: null, last_percent: null, imported_attempts: 0, imported_best_percent: null }] })
  await act(() => syncCourseProgress({ id: 'player-1', username: 'learner' }))
  expect(screen.getByLabelText('Mark lesson 2 as read').checked).toBe(true)

  vi.useFakeTimers()
  fireEvent.click(screen.getByLabelText('Mark lesson 1 as read'))
  vi.runAllTimers()
  const [id, body] = client.api.courseProgress.setReads.mock.calls.at(-1)
  expect(id).toBe('ee-circuits')
  expect(body.course_version).toBe(course.version)
  expect([...body.read].sort()).toEqual([first, second, third].sort())
})
