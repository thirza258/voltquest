// @vitest-environment jsdom
// @vitest-environment-options { "url": "http://localhost:5173" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { LocaleProvider } from '../../../i18n/index.jsx'
import { installMemoryStorage } from '../../../test-utils/localStorage.js'
import { downloadJson } from '../../../lib/download.js'
import { createState, dispatch } from '../../../engine/forensics/dispatch.js'
import { referenceState } from '../../../engine/forensics/reference.js'
import ForensicsLabPage from './ForensicsLabPage.jsx'
import { CASE_INDEX, loadManifest, loadTruth } from './packs.js'
import { readResults } from './results.js'
import { caseKey, useLab } from './store.js'
import { treeOf } from './side/EvidenceTree.jsx'

vi.mock('../../../lib/download.js', () => ({ downloadJson: vi.fn(), downloadText: vi.fn(), downloadBlob: vi.fn() }))
const PACKS = path.resolve(process.cwd(), '../content/digital-forensics/packs')
let served
beforeEach(() => {
  installMemoryStorage(); vi.clearAllMocks()
  served = name => fs.readFileSync(path.join(PACKS, name))
  // The browser loads a pack by its address; here the same bytes come from disk.
  vi.stubGlobal('fetch', vi.fn(async url => { const bytes = served(path.basename(String(url).split('?')[0])); return { ok: true, arrayBuffer: async () => new Uint8Array(bytes).buffer } }))
})
afterEach(() => { act(() => useLab.getState().close()); cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

function Where() { const location = useLocation(); return <output data-testid="where">{location.pathname}{location.search}</output> }
const page = (path = '/forensics-lab') => render(<LocaleProvider><MemoryRouter initialEntries={[path]}><Routes><Route path="/forensics-lab" element={<ForensicsLabPage />} /></Routes><Where /></MemoryRouter></LocaleProvider>)
const open = async (id, course = '') => { page(`/forensics-lab?case=${id}${course && `&course=${course}`}`); await waitFor(() => expect(useLab.getState().status).toBe('ready'), { timeout: 5000 }) }
const work = id => JSON.parse(localStorage.getItem(caseKey(id)))

it('lists every case with filters, opens one and backs up all work', async () => {
  page()
  const cards = () => screen.getAllByRole('button', { name: /Open case|Continue/ })
  expect(cards()).toHaveLength(CASE_INDEX.length)
  fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'lab' } })
  expect(cards()).toHaveLength(CASE_INDEX.filter(item => item.kind === 'lab').length)
  fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'case' } })
  fireEvent.change(screen.getByLabelText('Search cases'), { target: { value: 'missing document' } })
  expect(cards()).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: /Back up progress/ }))
  expect(downloadJson.mock.calls[0][0]).toMatchObject({ kind: 'voltquest-forensics-progress', version: 1 })
  fireEvent.click(cards()[0])
  expect(screen.getByTestId('where').textContent).toBe('/forensics-lab?case=missing-document')
  await waitFor(() => expect(useLab.getState().status).toBe('ready'), { timeout: 5000 })
  expect(screen.getByText(/of 4 originals verified/)).toBeTruthy()
})

it('verifies an original, makes a working copy and opens a file inside it', async () => {
  await open('missing-document')
  const register = screen.getByRole('tab', { name: 'Evidence register' })
  expect(register.getAttribute('aria-selected')).toBe('true')
  // Nothing can be examined before there is a working copy.
  await expect(useLab.getState().call('fs.list', { ref: 'EV-001' })).rejects.toThrow(/working copy/i)
  await act(async () => { await useLab.getState().verify('EV-001'); await useLab.getState().copy('EV-001') })
  expect(work('missing-document').verifications['EV-001'].before.match).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Evidence' }))
  fireEvent.click(await screen.findByRole('button', { name: /Browse the contents of shared-folder\.zip/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Archive' }))
  fireEvent.click(await screen.findByRole('button', { name: '2019' }))
  fireEvent.click(await screen.findByRole('button', { name: /scan-0417\.pdf/ }))
  expect(await screen.findByRole('tab', { name: 'Overview' })).toBeTruthy()
  // The name says PDF; the bytes say otherwise, and the viewer reports both.
  await waitFor(() => expect(screen.getByRole('tabpanel').textContent).toMatch(/Word|DOCX|ZIP/i))
  expect(useLab.getState().active).toBe('EV-001:/Shared/Archive/2019/scan-0417.pdf')
})

it('keeps the open view and its place when an item is saved as derived evidence', async () => {
  await open('missing-document')
  await act(async () => { await useLab.getState().verify('EV-001'); await useLab.getState().copy('EV-001') })
  const file = 'EV-001:/Shared/Archive/2019/scan-0417.pdf'
  act(() => useLab.getState().openRef(file))
  fireEvent.click(await screen.findByRole('tab', { name: 'Hex' }))
  const input = (await screen.findAllByRole('textbox')).at(-1)
  const revision = useLab.getState().revision
  await act(async () => { await useLab.getState().derive('fs.extract', { ref: file }) })
  expect(useLab.getState().revision).toBeGreaterThan(revision)
  act(() => useLab.getState().openRef(file))
  expect(screen.getByRole('tab', { name: 'Hex' }).getAttribute('aria-selected')).toBe('true')
  expect(document.contains(input)).toBe(true)
})

it('runs a correlation rule over two sources with different clocks and links the rows', async () => {
  await open('missing-document')
  await act(async () => { for (const id of ['EV-003', 'EV-004']) { await useLab.getState().verify(id); await useLab.getState().copy(id) } })
  act(() => { useLab.getState().setClock('EV-003', { offsetMinutes: 420, skewSeconds: 0 }); useLab.getState().openRef('EV-004') })
  fireEvent.change(await screen.findByLabelText('Rows that match'), { target: { value: 'event=session.switch account=raka' } })
  fireEvent.change(screen.getByLabelText('At least'), { target: { value: '1' } })
  fireEvent.change(screen.getByLabelText('Within (seconds)'), { target: { value: '120' } })
  fireEvent.change(screen.getByLabelText('Then followed by'), { target: { value: 'action=delete' } })
  fireEvent.click(screen.getByRole('button', { name: 'Run rule' }))
  expect(await screen.findByText(/No group of rows matches this rule/)).toBeTruthy()
  fireEvent.click(screen.getByRole('checkbox', { name: 'EV-003' }))
  fireEvent.click(screen.getByRole('button', { name: 'Run rule' }))
  // 09:43:20 in Jakarta follows 02:42:00 UTC by 80 seconds.
  const hit = await screen.findByRole('button', { name: 'EV-003#L7' })
  expect(hit.closest('td').textContent).toMatch(/02:43:20/)
  fireEvent.click(hit)
  expect(useLab.getState()).toMatchObject({ active: 'EV-003', focus: 'EV-003#L7' })
})

it('refuses a pack whose bytes changed on the way', async () => {
  served = name => { const bytes = new Uint8Array(fs.readFileSync(path.join(PACKS, name))); bytes[2000] ^= 0xff; return bytes }
  page('/forensics-lab?case=missing-document')
  expect((await screen.findByRole('alert', {}, { timeout: 5000 })).textContent).toMatch(/damaged|EV-001/)
  fireEvent.click(screen.getByRole('button', { name: 'Back to all cases' }))
  expect(screen.getByLabelText('Search cases')).toBeTruthy()
})

it('scores a report, keeps the best result and restores the work after a reload', async () => {
  const id = 'missing-document', [manifest, truth] = await Promise.all([loadManifest(id), loadTruth(id)])
  await open(id)
  const engine = createState()
  dispatch(engine, 'case.open', { manifest, pack: new Uint8Array(served(`${id}.zip`)) })
  const solved = referenceState(manifest, truth, engine)
  await act(async () => { useLab.setState({ work: { ...useLab.getState().work, ...solved } }); await useLab.getState().submit() })
  expect(useLab.getState().work.result).toMatchObject({ total: 100, passed: true })
  expect(readResults()[id]).toMatchObject({ best: 100, passed: true })
  expect(screen.getByText('Score 100')).toBeTruthy()
  cleanup(); act(() => useLab.getState().close())
  await open(id)
  expect(useLab.getState().work.result.total).toBe(100)
  expect(screen.getByText('Score 100')).toBeTruthy()
  // Work of another version of the case is never graded against new evidence.
  cleanup(); act(() => useLab.getState().close())
  localStorage.setItem(caseKey(id), JSON.stringify({ ...work(id), caseVersion: 99 }))
  await open(id)
  expect(useLab.getState().work.result).toBeUndefined()
})

it('runs a course exercise with its own questions and result', async () => {
  const course = 'introduction-to-digital-forensics', id = 'lab-file-room', truth = await loadTruth(id)
  await open(id, course)
  expect(screen.getByRole('link', { name: /Back to the course/ }).getAttribute('href')).toBe(`/digital-forensics/${course}`)
  fireEvent.click(screen.getByRole('button', { name: 'Questions' }))
  expect(screen.getByText(/How many files does the shared folder copy/)).toBeTruthy()
  expect(screen.queryByText(/camera time/i)).toBeNull()
  const mine = useLab.getState().manifest.tasks.filter(task => task.group === course)
  const check = async () => { fireEvent.click(screen.getByRole('button', { name: 'Check my work' })); await act(async () => {}) }
  await act(async () => { for (const task of mine) if (task.kind !== 'action') useLab.getState().setAnswer(task.id, truth.answers[task.id].accept[0]) })
  await check()
  // The answers are right, but the evidence was never verified and nothing was bookmarked.
  await waitFor(() => expect(screen.getAllByText('Not yet')).toHaveLength(mine.filter(task => task.kind === 'action').length))
  expect(readResults()[`${id}/${course}`]).toBeUndefined()
  await act(async () => { await useLab.getState().verify('EV-001'); await useLab.getState().copy('EV-001'); useLab.getState().toggleBookmark(truth.answers['101-mark'].conditions[0].ref, 'holiday.jpg') })
  await check()
  await waitFor(() => expect(screen.getByText('Lab complete. The result is saved in this browser.')).toBeTruthy())
  expect(readResults()[`${id}/${course}`]).toMatchObject({ completed: true })
  expect(readResults()[id]).toBeUndefined()
})

it('moves between tools with the keyboard and shows the shortcuts', async () => {
  await open('missing-document')
  const press = (code, extra = {}) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code, altKey: true, bubbles: true, ...extra })) })
  press('Digit2')
  expect(screen.getByRole('tab', { name: 'Timeline' }).getAttribute('aria-selected')).toBe('true')
  press('Digit3', { shiftKey: true })
  expect(screen.getByRole('button', { name: 'Questions' }).getAttribute('aria-pressed')).toBe('true')
  press('Slash')
  expect(within(screen.getByRole('dialog')).getByText('Alt+W')).toBeTruthy()
})

describe('evidence tree', () => {
  const names = node => [...node.children.values()].map(child => [child.name, Boolean(child.entry?.deleted), child.children.size])
  it('hangs the files of a deleted folder under it and keeps it apart from a new folder with the same name', () => {
    const folder = { path: '/Old', id: '81-2', dir: true, deleted: true }, letter = { path: '/Old/letter.txt', id: '82-2', deleted: true }
    expect(names(treeOf([folder, letter]))).toEqual([['Old', true, 1]])
    expect(names(treeOf([letter, folder]))).toEqual([['Old', true, 1]])
    expect(names(treeOf([folder, { path: '/Old', id: '90-1', dir: true }]))).toEqual([['Old', false, 0], ['Old', true, 0]])
  })
})
