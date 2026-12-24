// @vitest-environment jsdom
// @vitest-environment-options { "url": "http://localhost:5173" }
import { afterEach, beforeEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { LocaleProvider } from '../../i18n/index.jsx'
import { installMemoryStorage } from '../../test-utils/localStorage.js'
import pcb from '@content/pcb-engineering.json'
import drone from '@content/drone-engineering.json'
import PcbCoursesPage from '../pcb/PcbCoursesPage.jsx'
import DroneCoursesPage from '../drone-lab/DroneCoursesPage.jsx'

beforeEach(() => installMemoryStorage())
afterEach(() => cleanup())

function at(path, element) {
  return render(<LocaleProvider><MemoryRouter initialEntries={[path]}><Routes><Route path="/pcb-engineering" element={element} /><Route path="/pcb-engineering/:lessonId" element={element} /><Route path="/drone-engineering" element={element} /><Route path="/drone-engineering/:lessonId" element={element} /></Routes></MemoryRouter></LocaleProvider>)
}

it('has 36 authored PCB and 20 authored drone courses with complete exams', () => {
  expect(pcb.courses).toHaveLength(36)
  expect(drone.courses).toHaveLength(20)
  for (const track of [pcb, drone]) for (const course of track.courses) {
    expect(course.lessons).toHaveLength(4)
    expect(course.steps).toHaveLength(4)
    expect(course.objectives).toHaveLength(3)
    expect(Array.isArray(course.prerequisites)).toBe(true)
    expect(course.prerequisiteNote).toBeTruthy()
    expect(course.exam.questions).toHaveLength(5)
    expect(course.exam.passPercent).toBe(80)
    expect(course.challenge.acceptance.length).toBeGreaterThanOrEqual(3)
    expect(course.sources.length).toBeGreaterThanOrEqual(2)
  }
})

it('renders the PCB hub, opens a course and links its studio lab', () => {
  at('/pcb-engineering', <PcbCoursesPage />)
  expect(screen.getByText('PCB Engineering Studio Curriculum')).toBeTruthy()
  expect(screen.getAllByText(/36 courses/).length).toBeGreaterThan(0)
  fireEvent.click(screen.getAllByText('1. Electrical Engineering Fundamentals')[0])
  expect(screen.getByText('Studio laboratory')).toBeTruthy()
  expect(screen.getAllByText('Learning objectives').length).toBeGreaterThan(0)
  expect(screen.getByText('Prerequisite knowledge')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Open the studio for this lab' }).getAttribute('href')).toContain('/pcb?course=pcb-fundamentals')
})

it('filters the PCB hub to its Expert and its mechanical courses', () => {
  at('/pcb-engineering?difficulty=Expert', <PcbCoursesPage />)
  expect(screen.getByText(/8 courses found/)).toBeTruthy()
  expect(screen.getByText('29. Modal Analysis and Random Vibration')).toBeTruthy()
  expect(screen.queryByText('28. Connectors, Cables and Press-Fit Mechanics')).toBeNull()
  fireEvent.change(screen.getByLabelText('Difficulty'), { target: { value: '' } })
  fireEvent.click(screen.getByRole('link', { name: 'Show the mechanical courses' }))
  expect(screen.getByText(/16 courses found/)).toBeTruthy()
})

it('explains what the studio does in an equivalent-circuit lab and offers the calculator', () => {
  at('/pcb-engineering/pcb-mech-vibration', <PcbCoursesPage />)
  expect(screen.getByText(/it does not simulate heat, force or vibration in the board itself/)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Get the calculator' }).getAttribute('href')).toBe('#source')
  expect(screen.getByRole('button', { name: 'Download pcb-mech-vibration.py' })).toBeTruthy()
  expect(screen.getByText('PCB content reviewed on 2026-12-24. Equations use SI units; layout dimensions are shown in millimetres for readability.')).toBeTruthy()
})

it('says that a calculator-only lab has no solver in the studio', () => {
  at('/pcb-engineering/pcb-mech-flex', <PcbCoursesPage />)
  expect(screen.getByText(/has no solver for this subject/)).toBeTruthy()
})

it('renders the drone hub, opens a course and links the drone lab', () => {
  at('/drone-engineering', <DroneCoursesPage />)
  expect(screen.getByText('Drone Engineering Studio Curriculum')).toBeTruthy()
  expect(screen.getAllByText(/20 courses/).length).toBeGreaterThan(0)
  fireEvent.click(screen.getAllByText('1. Multirotor Systems')[0])
  expect(screen.getByText('Studio laboratory')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Open the drone lab' }).getAttribute('href')).toBe('/drone-lab')
  expect(screen.getAllByText('Course exam').length).toBeGreaterThan(0)
})