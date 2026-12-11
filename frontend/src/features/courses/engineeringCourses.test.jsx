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

it('has 20 authored PCB and 20 authored drone courses with complete exams', () => {
  expect(pcb.courses).toHaveLength(20)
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
  expect(screen.getAllByText(/20 courses/).length).toBeGreaterThan(0)
  fireEvent.click(screen.getAllByText('1. Electrical Engineering Fundamentals')[0])
  expect(screen.getByText('Studio laboratory')).toBeTruthy()
  expect(screen.getAllByText('Learning objectives').length).toBeGreaterThan(0)
  expect(screen.getByText('Prerequisite knowledge')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Open the studio for this lab' }).getAttribute('href')).toContain('/pcb?course=pcb-fundamentals')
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