// @vitest-environment jsdom
// @vitest-environment-options { "url": "http://localhost:5173" }
import { afterEach, beforeEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LocaleProvider } from '../../i18n/index.jsx'
import { installMemoryStorage } from '../../test-utils/localStorage.js'
import DroneLabPage from './DroneLabPage.jsx'

beforeEach(() => installMemoryStorage())
afterEach(() => cleanup())
const lab = () => render(<LocaleProvider><MemoryRouter><DroneLabPage /></MemoryRouter></LocaleProvider>)

it('opens inside the sandbox shell when requested', () => {
  render(<LocaleProvider><MemoryRouter><DroneLabPage sandbox /></MemoryRouter></LocaleProvider>)
  expect(screen.getByRole('complementary', { name: 'All available sandboxes' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'PID lab' })).toBeTruthy()
  expect(screen.getAllByRole('link', { name: 'All drone courses' }).length).toBeGreaterThan(0)
})

it('opens the PID lab with a live response and metrics', () => {
  lab()
  expect(screen.getByText('Drone Engineering Lab')).toBeTruthy()
  expect(screen.getByText('Cascaded PID tuning')).toBeTruthy()
  expect(screen.getByText('Response')).toBeTruthy()
  expect(screen.getByText('Final angle')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Unstable example' }))
  expect(screen.getByText('Unstable')).toBeTruthy()
})

it('runs a sensor-fusion comparison and reports error metrics', () => {
  lab()
  fireEvent.click(screen.getByRole('tab', { name: 'Sensor fusion' }))
  fireEvent.click(screen.getByRole('button', { name: 'Run fusion comparison' }))
  expect(screen.getByText('Orientation estimates')).toBeTruthy()
  expect(screen.getAllByText(/RMSE/).length).toBeGreaterThan(0)
})

it('runs a multi-waypoint mission and shows the state timeline', () => {
  lab()
  fireEvent.click(screen.getByRole('tab', { name: 'Mission planner' }))
  fireEvent.click(screen.getByRole('button', { name: 'Run mission' }))
  expect(screen.getByText('Mission result')).toBeTruthy()
  expect(screen.getByText('State machine and events')).toBeTruthy()
  expect(screen.getByRole('img', { name: 'Planned and flown mission paths' })).toBeTruthy()
})

it('injects a fault, shows evidence and applies a correction', () => {
  lab()
  fireEvent.click(screen.getByRole('tab', { name: 'Diagnostics' }))
  fireEvent.click(screen.getByRole('button', { name: 'Run diagnostic test' }))
  expect(screen.getByText('Diagnostic report')).toBeTruthy()
  expect(screen.getByText('Evidence')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Apply correction and rerun' }))
  expect(screen.getByText('Before and after correction')).toBeTruthy()
})

it('assesses the drone lab from actual experiment evidence', () => {
  lab()
  fireEvent.click(screen.getByRole('tab', { name: 'Assessment' }))
  fireEvent.click(screen.getByRole('button', { name: 'Assess this lab' }))
  expect(screen.getByText('Drone laboratory assessment')).toBeTruthy()
  expect(screen.getByText('Checks and evidence')).toBeTruthy()
})

it('validates a HIL message and keeps hardware disabled', () => {
  lab()
  fireEvent.click(screen.getByRole('tab', { name: 'Hardware-in-the-loop' }))
  expect(screen.getByText(/Hardware integration is disabled by default/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Validate contract' }))
  expect(screen.getByText('Contract valid')).toBeTruthy()
  expect(screen.getByText(/Real hardware compatible/)).toBeTruthy()
})