// @vitest-environment jsdom
// @vitest-environment-options { "url": "http://localhost:5173" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { LocaleProvider } from '../../i18n/index.jsx'
import { installMemoryStorage } from '../../test-utils/localStorage.js'
import { estimateHours, passLabel, pathStanding } from './pathsModel.js'

const client = vi.hoisted(() => ({
  api: {
    paths: { list: vi.fn(), get: vi.fn(), progress: vi.fn(), mine: vi.fn(), enroll: vi.fn(), leave: vi.fn() },
    competencies: { list: vi.fn(), mine: vi.fn() },
  },
}))
vi.mock('../../api/client.js', async importOriginal => ({ ...(await importOriginal()), api: client.api }))

const { usePlayerStore } = await import('../../store/playerStore.js')
const { default: PathsPage } = await import('./PathsPage.jsx')
const { default: PathPage } = await import('./PathPage.jsx')
const { COURSE_PROGRESS_EVENT } = await import('../courses/progressSync.js')

const course = (id, title) => ({ id, title, track: 'networking', path: `/networking/${id}`, difficulty: 'Fundamental', minutes: 60, lessons: 4 })
const SUMMARY = { id: 'network-engineer', version: 1, title: 'Network Engineer', category: 'Networking', summary: 'Build networks.',
  difficulty_from: 'Fundamental', difficulty_to: 'Advanced', estimated_minutes: 600, optional_minutes: 0, module_count: 2,
  course_count: 2, optional_course_count: 0 }
const PATH = { ...SUMMARY, introduction: 'Start with a LAN.', objectives: ['Plan IPv4 addressing.'],
  modules: [
    { id: 'foundations', title: 'Network foundations', summary: 'Models and addressing.', optional: false, requires: [], courses: [course('net-foundations', 'Foundations')] },
    { id: 'routing', title: 'Routing', summary: 'Static routes.', optional: false, requires: ['foundations'], courses: [course('net-routing', 'Routing basics')] },
  ],
  next_steps: [{ id: 'security-engineer', title: 'Application & Network Security' }],
  competencies: [{ id: 'routing', title: 'Routing', description: 'Static routes and OSPF.', difficulty: 'Intermediate', required_skills: [],
    assessment_criteria: 'Pass every related exam.', mastery_threshold: 80, courses: [course('net-routing', 'Routing basics')] }],
}
const progress = (overrides = {}) => ({ path_id: 'network-engineer', path_version: 1, enrolled: false, enrolled_version: null, enrolled_at: null,
  complete: false, verified: false, required_courses: 2, passed_courses: 1, verified_courses: 0, next_course_id: 'net-routing',
  modules: [{ module_id: 'foundations', status: 'completed', passed: 1, total: 1 }, { module_id: 'routing', status: 'available', passed: 0, total: 1 }],
  courses: [{ course_id: 'net-foundations', passed_by: 'self_reported', best_percent: null, imported_best_percent: 100, read: 4, lessons: 4 },
    { course_id: 'net-routing', passed_by: null, best_percent: 60, imported_best_percent: null, read: 2, lessons: 4 }],
  competencies: [{ competency_id: 'routing', state: 'in_progress', mastered_courses: 0, total_courses: 1,
    evidence: [{ course_id: 'net-routing', best_percent: 60, imported_best_percent: null, meets_threshold: false }] }],
  ...overrides,
})

function renderAt(route) {
  return render(<LocaleProvider><MemoryRouter initialEntries={[route]}><Routes>
    <Route path="/paths" element={<PathsPage />} /><Route path="/paths/:pathId" element={<PathPage />} />
  </Routes></MemoryRouter></LocaleProvider>)
}

beforeEach(() => {
  installMemoryStorage()
  for (const group of Object.values(client.api)) for (const fn of Object.values(group)) fn.mockReset()
  usePlayerStore.setState({ player: { id: 'player-1', username: null, display_name: 'Ada' } })
  client.api.paths.list.mockResolvedValue({ paths: [SUMMARY] })
  client.api.paths.mine.mockResolvedValue({ paths: [] })
  client.api.paths.get.mockResolvedValue(PATH)
  client.api.paths.progress.mockResolvedValue(progress())
})
afterEach(cleanup)

describe('path presentation helpers', () => {
  it('labels estimates, passes and standing without deciding any rule', () => {
    expect(estimateHours(600)).toBe('10')
    expect(estimateHours(75)).toBe('1.5')
    expect(estimateHours(0)).toBe('0.5')
    expect(passLabel('server')).toEqual({ label: 'Passed', tone: 'success' })
    expect(passLabel('self_reported').tone).toBe('warning')
    expect(passLabel(null)).toBeNull()
    expect(pathStanding({ complete: true, verified: false })).toMatch(/self-reported/)
    expect(pathStanding({ complete: false })).toBe('{passed} of {required} required courses passed.')
  })
})

describe('/paths', () => {
  it('lists every path with its computed estimate and the learner’s own paths', async () => {
    client.api.paths.mine.mockResolvedValue({ paths: [{ path: SUMMARY, enrolled_version: 1, enrolled_at: '2026-12-07T09:00:00+00:00',
      complete: false, verified: false, required_courses: 2, passed_courses: 1, next_course: course('net-routing', 'Routing basics') }] })
    renderAt('/paths')
    const list = await screen.findByRole('list', { name: 'All learning paths' })
    expect(within(list).getByRole('link', { name: 'Network Engineer' }).getAttribute('href')).toBe('/paths/network-engineer')
    expect(within(list).getByText('About 10 hours')).toBeTruthy()
    expect((await screen.findByRole('link', { name: 'Continue: Routing basics' })).getAttribute('href')).toBe('/networking/net-routing')
  })

  it('keeps the catalogue reachable when paths cannot be loaded', async () => {
    client.api.paths.list.mockRejectedValue(new Error('offline'))
    renderAt('/paths')
    expect((await screen.findByRole('alert')).textContent).toMatch(/Courses remain available/)
    expect(screen.getByRole('link', { name: 'All courses' }).getAttribute('href')).toBe('/courses')
  })
})

describe('/paths/:pathId', () => {
  it('shows server status per module and course, with open course links', async () => {
    renderAt('/paths/network-engineer')
    expect(await screen.findByRole('heading', { name: 'Network Engineer', level: 1 })).toBeTruthy()
    await screen.findByText('1 of 2 required courses passed.')
    expect(screen.getByText('Completed · 1/1')).toBeTruthy()
    expect(screen.getByText('Available · 0/1')).toBeTruthy()
    expect(screen.getByText('Passed (self-reported)')).toBeTruthy()
    expect(screen.getByText('2 of 4 lessons read')).toBeTruthy()
    for (const link of screen.getAllByRole('link', { name: 'Routing basics' })) expect(link.getAttribute('href')).toBe('/networking/net-routing')
    expect(screen.getByRole('link', { name: 'Continue: Routing basics' })).toBeTruthy()
    expect(screen.getByText('In progress · 0/1')).toBeTruthy()
    // Why the competency is not mastered: the evidence lists the graded score per course.
    expect(screen.getByText('Evidence and criteria')).toBeTruthy()
    expect(screen.getByText('Best 60%')).toBeTruthy()
    expect(screen.getByText(/Mastery threshold: 80%/)).toBeTruthy()
  })

  it('explains that a locked module keeps its courses open', async () => {
    client.api.paths.progress.mockResolvedValue(progress({ modules: [
      { module_id: 'foundations', status: 'available', passed: 0, total: 1 }, { module_id: 'routing', status: 'locked', passed: 0, total: 1 }] }))
    renderAt('/paths/network-engineer')
    expect(await screen.findByText(/Locked in this path\. The courses stay open/)).toBeTruthy()
    expect(screen.getByText('Unlocks after: Network foundations')).toBeTruthy()
  })

  it('follows and stops following a path, and reloads after course progress changes', async () => {
    client.api.paths.enroll.mockResolvedValue(progress({ enrolled: true, enrolled_version: 1, enrolled_at: '2026-12-07T09:00:00+00:00' }))
    client.api.paths.leave.mockResolvedValue(null)
    renderAt('/paths/network-engineer')
    fireEvent.click(await screen.findByRole('button', { name: 'Follow this path' }))
    expect(await screen.findByText('Following since 2026-12-07')).toBeTruthy()
    expect(client.api.paths.enroll).toHaveBeenCalledWith('network-engineer')

    client.api.paths.progress.mockResolvedValue(progress({ passed_courses: 2, complete: true, verified: true, next_course_id: null }))
    fireEvent.click(screen.getByRole('button', { name: 'Stop following this path' }))
    expect(await screen.findByText('Path complete. Every required exam was graded on the server.')).toBeTruthy()
    expect(client.api.paths.leave).toHaveBeenCalledWith('network-engineer')

    const calls = client.api.paths.progress.mock.calls.length
    await act(async () => { window.dispatchEvent(new CustomEvent(COURSE_PROGRESS_EVENT)) })
    expect(client.api.paths.progress.mock.calls.length).toBe(calls + 1)
  })

  it('never shows the previous player’s progress after the player changes', async () => {
    client.api.paths.progress.mockResolvedValue(progress({ enrolled: true, enrolled_version: 1, enrolled_at: '2026-12-07T09:00:00+00:00' }))
    renderAt('/paths/network-engineer')
    expect(await screen.findByText('Following since 2026-12-07')).toBeTruthy()
    await act(async () => { window.dispatchEvent(new CustomEvent(COURSE_PROGRESS_EVENT)) })  // leaves a keep-data reload behind
    expect(screen.getByText('Following since 2026-12-07')).toBeTruthy()

    client.api.paths.progress.mockRejectedValue(new Error('offline'))
    await act(async () => { usePlayerStore.setState({ player: { id: 'player-2', username: 'someone-else', display_name: 'Bo' } }) })
    expect(await screen.findByText('Your progress in this path could not be loaded.')).toBeTruthy()
    expect(screen.queryByText('Following since 2026-12-07')).toBeNull()
    expect(screen.queryByText('1 of 2 required courses passed.')).toBeNull()
  })

  it('reports an unknown path', async () => {
    client.api.paths.get.mockRejectedValue(Object.assign(new Error('Learning path not found'), { status: 404 }))
    renderAt('/paths/nope')
    expect(await screen.findByRole('heading', { name: 'This learning path does not exist.' })).toBeTruthy()
  })
})
