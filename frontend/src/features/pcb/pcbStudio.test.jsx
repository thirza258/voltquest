// @vitest-environment jsdom
// @vitest-environment-options { "url": "http://localhost:5173" }
import { afterEach, beforeEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LocaleProvider } from '../../i18n/index.jsx'
import { installMemoryStorage } from '../../test-utils/localStorage.js'
import PcbStudioPage from './PcbStudioPage.jsx'

beforeEach(() => installMemoryStorage())
afterEach(() => cleanup())

function studio() {
  return render(<LocaleProvider><MemoryRouter><PcbStudioPage /></MemoryRouter></LocaleProvider>)
}

it('opens inside the sandbox shell when requested', () => {
  render(<LocaleProvider><MemoryRouter><PcbStudioPage sandbox /></MemoryRouter></LocaleProvider>)
  expect(screen.getByRole('complementary', { name: 'All available sandboxes' })).toBeTruthy()
  expect(screen.getByRole('application', { name: 'Schematic editor' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'All PCB courses' })).toBeTruthy()
})

it('opens the PCB studio with the starter schematic and local project controls', () => {
  studio()
  expect(screen.getByText('PCB Engineering Studio')).toBeTruthy()
  expect(screen.getByRole('application', { name: 'Schematic editor' })).toBeTruthy()
  expect(screen.getByText('Component library')).toBeTruthy()
  expect(screen.getByText('Local projects')).toBeTruthy()
  expect(screen.getByText(/V1/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'New' })).toBeTruthy()
})

it('adds a part from the library and updates the generated netlist', () => {
  studio()
  const library = screen.getByText('Component library').closest('section')
  fireEvent.click(within(library).getByText('Capacitor'))
  expect(screen.getAllByText(/6 parts/).length).toBeGreaterThan(0)
  // A fresh capacitor has unconnected pins, so ERC should report them.
  fireEvent.click(screen.getByRole('tab', { name: 'Validation' }))
  fireEvent.click(screen.getByRole('button', { name: 'Run both' }))
  expect(screen.getByText('ERC findings')).toBeTruthy()
  expect(screen.getByText('DRC findings')).toBeTruthy()
})

it('switches to the PCB layout and shows unrouted airwires and DRC markers', () => {
  studio()
  fireEvent.click(screen.getByRole('tab', { name: 'PCB layout' }))
  expect(screen.getByRole('application', { name: 'PCB layout editor' })).toBeTruthy()
  expect(screen.getByText('Routing')).toBeTruthy()
  fireEvent.click(screen.getByRole('tab', { name: 'Validation' }))
  fireEvent.click(screen.getByRole('button', { name: 'Run both' }))
  expect(screen.getAllByText(/unrouted airwire/i).length).toBeGreaterThan(0)
})

it('shows the grounded assistant review without requiring a provider', () => {
  studio()
  fireEvent.click(screen.getByRole('tab', { name: 'Assistant' }))
  expect(screen.getByText('Ground project explanation')).toBeTruthy()
  expect(screen.getByText('Design review proposals')).toBeTruthy()
  expect(screen.getByText('No AI required')).toBeTruthy()
  expect(screen.getByText('Live tutor')).toBeTruthy()
})

it('assesses the lab from actual project evidence', () => {
  studio()
  fireEvent.click(screen.getByRole('tab', { name: 'Assessment' }))
  fireEvent.click(screen.getByRole('button', { name: 'Assess this lab' }))
  expect(screen.getByText('PCB laboratory assessment')).toBeTruthy()
  expect(screen.getByText('Checks and evidence')).toBeTruthy()
})

it('runs a DC operating point through the non-worker fallback', async () => {
  studio()
  fireEvent.click(screen.getByRole('tab', { name: 'Simulation' }))
  fireEvent.click(screen.getByRole('button', { name: 'Run analysis' }))
  expect(await screen.findByText(/Node voltages/)).toBeTruthy()
  expect(screen.getByText(/Element operating point/)).toBeTruthy()
})