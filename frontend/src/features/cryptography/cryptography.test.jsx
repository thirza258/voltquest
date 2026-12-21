// @vitest-environment jsdom
// @vitest-environment-options { "url": "http://localhost:5173" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { LocaleProvider } from '../../i18n/index.jsx'
import { installMemoryStorage } from '../../test-utils/localStorage.js'
import { COURSE_PROGRESS_KEY } from '../courses/progress.js'
import CryptographyPage from './CryptographyPage.jsx'
import { CRYPTO_COURSES } from './content.js'
import { CHALLENGES_KEY } from './challenges.js'

vi.mock('../../lib/download.js', () => ({ downloadJson: vi.fn(), downloadText: vi.fn(), downloadBlob: vi.fn() }))
beforeEach(() => { installMemoryStorage(); vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

function Where() { const location = useLocation(); return <output data-testid="where">{location.pathname}{location.search}</output> }
function page(path = '/cryptography') {
  return render(<LocaleProvider><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/cryptography" element={<CryptographyPage />} />
    <Route path="/cryptography/:courseId" element={<CryptographyPage />} />
    <Route path="/sandbox" element={<CryptographyPage sandbox />} />
  </Routes><Where /></MemoryRouter></LocaleProvider>)
}
const passAll = ids => localStorage.setItem(COURSE_PROGRESS_KEY, JSON.stringify(Object.fromEntries(ids.map(id => {
  const course = CRYPTO_COURSES.find(item => item.id === id)
  return [id, { version: course.version, read: [], attempts: 1, bestPercent: 100, lastPercent: 100 }]
}))))

it('lands on four levels, a roadmap of 32 courses, badges and the reference library', () => {
  page()
  expect(screen.getByRole('heading', { level: 1, name: 'Cryptography Engineering Academy' })).toBeTruthy()
  const courseLinks = screen.getAllByRole('link').filter(link => /^\/cryptography\/crypto-/.test(link.getAttribute('href')) && link.querySelector('h3'))
  expect(courseLinks).toHaveLength(32)
  expect(screen.getAllByText('Locked until the previous level is complete').length).toBeGreaterThanOrEqual(3)
  expect(screen.getByRole('heading', { name: 'Badges and achievements' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Tamarin Prover' }).getAttribute('href')).toBe('https://tamarin-prover.com/')
  const found = () => screen.getAllByRole('status').find(node => /courses found/.test(node.textContent)).textContent
  fireEvent.change(screen.getByLabelText('Search cryptography courses'), { target: { value: 'lattice' } })
  expect(found()).toMatch(/^[1-9]\d* courses found/)
  fireEvent.change(screen.getByLabelText('Level'), { target: { value: 'beginner' } })
  expect(found()).toMatch(/^0 courses found/)
})

it('unlocks the intermediate level once every beginner exam is passed and earns badges', () => {
  passAll(CRYPTO_COURSES.filter(course => course.level === 'beginner').map(course => course.id))
  page('/cryptography/intermediate')
  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Intermediate')
  expect(screen.getByText('Available')).toBeTruthy()
  cleanup()
  page()
  const badges = screen.getByRole('heading', { name: 'Badges and achievements' }).closest('section')
  expect(within(badges).getAllByText('Earned').length).toBe(2) // Cipher Apprentice and Math Explorer need beginner courses only
})

it('shows a full course: sections, formulas, lab, challenge, exercise, practice, exam and references', async () => {
  const course = CRYPTO_COURSES.find(item => item.id === 'crypto-classical-ciphers')
  page(`/cryptography/${course.id}`)
  expect(screen.getByRole('heading', { level: 1, name: course.title })).toBeTruthy()
  for (const lesson of course.lessons) expect(screen.getByRole('heading', { name: lesson.title })).toBeTruthy()
  for (const name of ['Learning objectives', 'Guided experiment', 'Applied challenge', 'Implementation exercise', 'Practice questions', 'Course exam', 'References']) expect(screen.getByRole('heading', { name })).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Mark section 1 as read'))
  expect(JSON.parse(localStorage.getItem(COURSE_PROGRESS_KEY))[course.id].read).toEqual([`${course.id}-1`])
  const criteria = within(screen.getByRole('group', { name: /Acceptance criteria/ })).getAllByRole('checkbox')
  fireEvent.click(criteria[0])
  expect(JSON.parse(localStorage.getItem(CHALLENGES_KEY))[course.id].checked).toEqual([0])
  expect(await screen.findByRole('heading', { name: course.lab.title }, { timeout: 5000 })).toBeTruthy()
})

it('opens the laboratory on a course preset and switches tools from the catalogue', async () => {
  page('/sandbox?bench=cryptography&lesson=crypto-mathematics')
  expect(await screen.findByRole('navigation', { name: 'Algorithm catalogue' })).toBeTruthy()
  await waitFor(() => expect(document.querySelector('[data-crypto-bench]').getAttribute('data-crypto-bench')).toBe('workbench'))
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Algorithm catalogue' })).getByRole('button', { name: 'Classical cipher playground' }))
  await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('tool=ciphers'))
  expect(screen.getByTestId('where').textContent).not.toContain('lesson=')
  fireEvent.click(screen.getByRole('tab', { name: 'Notebook' }))
  expect(await screen.findByText(/runs in this browser/)).toBeTruthy()
})

it('reports unknown course slugs', () => {
  page('/cryptography/no-such-course')
  expect(screen.getByRole('heading', { name: 'Course not found' })).toBeTruthy()
})
