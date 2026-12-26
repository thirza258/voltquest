// @vitest-environment jsdom
// @vitest-environment-options { "url": "http://localhost:5173" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { LocaleProvider } from '../../i18n/index.jsx'
import { installMemoryStorage } from '../../test-utils/localStorage.js'
import { downloadText } from '../../lib/download.js'
import { COURSE_PROGRESS_KEY } from '../courses/progress.js'
import CoursesPage from '../courses/CoursesPage.jsx'
import ForensicsPage from './ForensicsPage.jsx'
import { COURSES, CORRECTNESS, DISCLAIMER, EXERCISES, LEVELS, TIERS } from './content.js'
import { CASE_INDEX } from './lab/packs.js'
import { saveResult } from './lab/results.js'

vi.mock('../../lib/download.js', () => ({ downloadJson: vi.fn(), downloadText: vi.fn(), downloadBlob: vi.fn() }))
beforeEach(() => { installMemoryStorage(); vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

function Where() { const location = useLocation(); return <output data-testid="where">{location.pathname}{location.search}</output> }
function page(path = '/digital-forensics') {
  return render(<LocaleProvider><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/digital-forensics" element={<ForensicsPage />} />
    <Route path="/digital-forensics/:courseId" element={<ForensicsPage />} />
    <Route path="/digital-forensics/:courseId/:itemId" element={<ForensicsPage />} />
    <Route path="/courses" element={<CoursesPage />} />
  </Routes><Where /></MemoryRouter></LocaleProvider>)
}
const FIRST = 'introduction-to-digital-forensics'
const progress = () => JSON.parse(localStorage.getItem(COURSE_PROGRESS_KEY))
const pass = ids => localStorage.setItem(COURSE_PROGRESS_KEY, JSON.stringify(Object.fromEntries(ids.map(id => [id, { version: 1, read: [], attempts: 1, bestPercent: 80, lastPercent: 80 }]))))
/** A course body arrives in its own chunk. */
const course = async id => { page(`/digital-forensics/${id}`); await screen.findByRole('heading', { level: 2, name: 'Course exam' }, { timeout: 5000 }) }

it('lands on the levels, the cases, the domains, the competencies and the rules', () => {
  page()
  expect(screen.getByRole('heading', { level: 1, name: 'Digital Forensics & Cyber Investigation Academy' })).toBeTruthy()
  for (const name of ['Recommended next course', 'Recently studied', 'Four levels', 'Featured investigations', 'One workbench for every kind of evidence', 'Specialist domains', 'Competencies', 'Self-study achievements', 'Rules this academy holds you to', 'Reference library']) expect(screen.getByRole('heading', { level: 2, name })).toBeTruthy()
  for (const level of LEVELS) expect(screen.getByRole('heading', { level: 3, name: level.title }).closest('a').getAttribute('href')).toBe(`/digital-forensics/${level.id}`)
  for (const rule of Object.values(CORRECTNESS)) expect(screen.getByText(rule)).toBeTruthy()
  expect(screen.getByText(DISCLAIMER)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Start with course 1' }).getAttribute('href')).toBe(`/digital-forensics/${COURSES[0].id}`)
  expect(within(screen.getByRole('heading', { name: 'Self-study achievements' }).closest('section')).queryByText('Earned')).toBeNull()
})

it('shows a level with its courses and investigations and points onward', () => {
  pass([FIRST])
  page('/digital-forensics/beginner')
  const members = COURSES.filter(item => item.level === 'beginner')
  expect(screen.getByRole('heading', { level: 1, name: LEVELS[0].title })).toBeTruthy()
  const list = screen.getByRole('heading', { name: 'Courses in this level' }).closest('section')
  expect(within(list).getAllByRole('listitem')).toHaveLength(members.length)
  expect(screen.getByRole('link', { name: `Continue: ${members[1].title}` })).toBeTruthy()
  expect(screen.getByRole('link', { name: new RegExp(CASE_INDEX.find(item => item.id === 'missing-document').title) }).getAttribute('href')).toBe('/forensics-lab?case=missing-document')
})

it('teaches one course in ten parts and keeps its progress', async () => {
  await course(FIRST)
  for (const name of ['Learning objectives', 'Forensic artifacts', 'From a documented case', 'Guided laboratory', 'Independent challenge', 'Practice questions', 'Course exam', 'Materials and references', 'Related courses']) expect(screen.getByRole('heading', { level: 2, name }), name).toBeTruthy()
  expect(screen.getAllByText(/^Lesson [1-4]$/)).toHaveLength(4)
  expect(screen.getAllByText('Knowledge checkpoint')).toHaveLength(4)
  expect(screen.getAllByText('Example, step by step')).toHaveLength(4)
  expect(screen.getByRole('link', { name: 'Open the lab' }).getAttribute('href')).toBe(`/forensics-lab?case=lab-file-room&course=${FIRST}`)
  fireEvent.click(screen.getByLabelText('Mark lesson 1 as read'))
  expect(progress()[FIRST].read).toEqual([`${FIRST}-1`])
  fireEvent.click(screen.getByRole('button', { name: 'Reference sheet (Markdown)' }))
  const [text, name] = downloadText.mock.calls[0]
  expect(name).toBe('df-101-reference.md')
  expect(text).toContain('# DF-101')
})

it('grades the exam, saves the best score and offers the next course', async () => {
  await course(FIRST)
  const { default: body } = await import('../../../../content/digital-forensics.json'), exam = body.courses.find(item => item.id === FIRST).exam
  const section = screen.getByRole('heading', { level: 2, name: 'Course exam' }).closest('section')
  const answer = right => { for (const question of exam.questions) { const option = question.options.find(item => (item.id === question.answerId) === right); fireEvent.click(within(section).getByRole('radio', { name: option.text })) } fireEvent.click(within(section).getByRole('button', { name: /Submit|Grade|Check/ })) }
  answer(true)
  await waitFor(() => expect(progress()[FIRST]).toMatchObject({ attempts: 1, bestPercent: 100 }))
  cleanup()
  page()
  expect(screen.getByRole('link', { name: `Continue: ${COURSES[1].title}` })).toBeTruthy()
  expect(within(screen.getByRole('heading', { name: 'Recently studied' }).closest('section')).getByRole('link', { name: COURSES[0].title })).toBeTruthy()
})

it('counts a finished laboratory for its own course only', async () => {
  saveResult(`lab-file-room/${FIRST}`, { version: 1, completed: true, best: 100, passed: true })
  await course(FIRST)
  expect(screen.getByRole('link', { name: 'Open the lab again' })).toBeTruthy()
})

it('awards the first tier for all beginner exams and one investigation, never for exams alone', () => {
  const beginner = COURSES.filter(item => item.level === 'beginner').map(item => item.id), tiers = () => within(screen.getByRole('heading', { name: 'Self-study achievements' }).closest('section'))
  pass(beginner)
  page()
  expect(tiers().queryByText('Earned')).toBeNull()
  cleanup()
  saveResult('missing-document', { version: 1, best: 84, passed: true, completed: true })
  page()
  expect(tiers().getByText('Earned').closest('li').textContent).toContain(TIERS[0].title)
})

it('filters the course catalogue through its address', async () => {
  page('/courses?track=digital-forensics')
  expect(await screen.findByRole('heading', { level: 1, name: 'Digital forensics courses' }, { timeout: 5000 })).toBeTruthy()
  const count = () => Number(/^(\d+) courses found/.exec(screen.getAllByRole('status').find(node => /courses found/.test(node.textContent)).textContent)[1])
  expect(count()).toBe(COURSES.length)
  for (const name of ['Difficulty', 'Specialization', 'Operating system', 'Forensic tool', 'Theory or practice', 'Estimated duration', 'Prerequisites', 'Completion']) expect(screen.getByLabelText(name)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Difficulty'), { target: { value: 'beginner' } })
  expect(count()).toBe(COURSES.filter(item => item.level === 'beginner').length)
  expect(screen.getByTestId('where').textContent).toContain('level=beginner')
  fireEvent.change(screen.getByLabelText('Search courses'), { target: { value: 'df-101' } })
  expect(count()).toBe(1)
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(count()).toBe(COURSES.length)
  expect(screen.getByTestId('where').textContent).toBe('/courses?track=digital-forensics')
})

it('lists the external tools and the Python exercises, and explains an unknown address', async () => {
  page('/digital-forensics/tools')
  expect(await screen.findByRole('heading', { level: 1, name: 'External tool guides' }, { timeout: 5000 })).toBeTruthy()
  cleanup()
  page('/digital-forensics/python/hash-manifest')
  expect(await screen.findByRole('heading', { level: 1, name: EXERCISES.find(item => item.id === 'hash-manifest').title }, { timeout: 5000 })).toBeTruthy()
  cleanup()
  page('/digital-forensics/no-such-course')
  expect(screen.getByRole('heading', { name: 'Course not found' })).toBeTruthy()
})
