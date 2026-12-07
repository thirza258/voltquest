// @vitest-environment jsdom
// @vitest-environment-options { "url": "http://localhost:5173" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { LocaleProvider, translate } from '../../i18n/index.jsx'
import { installMemoryStorage } from '../../test-utils/localStorage.js'
import { downloadBlob, downloadText } from '../../lib/download.js'
import { readCourseProgress } from '../courses/progress.js'
import { CONFIGS } from '../../engine/labeling/presets.js'
import LabelStudioPage, { LABEL_STUDIO_COURSES } from './LabelStudioPage.jsx'
import { getLabFiles } from './companions.js'

vi.mock('../../lib/download.js', () => ({ downloadBlob: vi.fn(() => true), downloadText: vi.fn(() => true), downloadJson: vi.fn(() => true) }))
beforeEach(() => { installMemoryStorage(); vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })
const click = name => fireEvent.click(screen.getByRole('button', { name, exact: true }))
const studio = () => within(screen.getByRole('region', { name: 'Labeling' }))
const panels = () => within(screen.getByRole('region', { name: 'Studio panels' }))
function page(path) {
  return render(<LocaleProvider><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/label-studio" element={<LabelStudioPage />} /><Route path="/label-studio/:lessonId" element={<LabelStudioPage />} />
    <Route path="/sandbox" element={<LabelStudioPage sandbox />} />
  </Routes></MemoryRouter></LocaleProvider>)
}
function choosePreset(id) {
  fireEvent.change(screen.getByLabelText('Practice project'), { target: { value: id } })
  click('Replace')
}

it('lists the path with its stages, filters and honest disclosure', () => {
  page('/label-studio')
  expect(screen.getByRole('heading', { name: 'Label data and train models with Label Studio' })).toBeTruthy()
  expect(screen.getByText('Set up labeling projects')).toBeTruthy()
  expect(screen.getByText(/it is not Label Studio, fetches no external images/)).toBeTruthy()
  expect(screen.getByText(`${LABEL_STUDIO_COURSES.length} courses found`, { exact: false })).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Search Label Studio courses'), { target: { value: 'missing-xyz' } })
  expect(screen.getByRole('heading', { name: 'No courses match' })).toBeTruthy()
})

it('labels a ticket, stores a Label Studio annotation and scores it against gold', () => {
  page('/label-studio/ls-foundations')
  const radio = studio().getByRole('radio', { name: /Battery/ })
  fireEvent.click(panels().getByRole('tab', { name: 'Result JSON' }))
  click('Submit')
  expect(screen.getByRole('alert').textContent).toBe('area is required but has no result.')
  fireEvent.keyDown(radio, { key: '3' })
  expect(studio().getByRole('radio', { name: /Sensor/ }).checked).toBe(true)
  fireEvent.click(radio)
  expect(panels().getByLabelText('Result JSON').textContent).toMatch(/"from_name": "area",[\s\S]*"choices": \[\s+"Battery"\s+\]/)
  click('Submit')
  expect(studio().getByText(/Task 2 of 12/)).toBeTruthy()
  fireEvent.click(panels().getByRole('tab', { name: 'Quality' }))
  expect(panels().getByText('1 / 1')).toBeTruthy()
  fireEvent.click(panels().getByRole('tab', { name: 'Event log' }))
  expect(panels().getByText('ANNOTATION_CREATED')).toBeTruthy()
  expect(panels().getByText(/"completed_by": 1/)).toBeTruthy()
})

it('rejects a broken configuration like Label Studio and renders the repaired one', () => {
  page('/label-studio/ls-config')
  expect(screen.getByText(/The name "ticket" is used more than once/)).toBeTruthy()
  expect(screen.getByText(/toName="tiket" not found/)).toBeTruthy()
  expect(studio().getByText('Fix the configuration errors and select Check configuration to label.')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Labeling configuration'), { target: { value: CONFIGS.tickets } })
  click('Check configuration')
  expect(screen.getByText('Configuration accepted.')).toBeTruthy()
  expect(studio().getByRole('radio', { name: /Connectivity/ })).toBeTruthy()
})

it('explains import mistakes and loads the fixed task list', () => {
  page('/label-studio/ls-import')
  click('Load tasks')
  expect(screen.getByText(/line 7 ends with a trailing comma/)).toBeTruthy()
  const editor = screen.getByLabelText('Task JSON')
  fireEvent.change(editor, { target: { value: editor.value.replace(/,\s*\]$/, ']') } })
  click('Load tasks')
  expect(screen.getByText('Tasks loaded.')).toBeTruthy()
  expect(screen.getByText('Task 3: data.text is missing, so <Text name="ticket"> will be empty.')).toBeTruthy()
  expect(studio().getByText(/Task 1 of 4/)).toBeTruthy()
  fireEvent.click(screen.getByText('Local files path helper'))
  expect(screen.getByText('"image": "/data/local-files/?d=voltquest/scenes/scene-01.svg"')).toBeTruthy()
})

it('draws a box by coordinates and exports it as YOLO in the sandbox bench', () => {
  page('/sandbox?bench=label-studio')
  choosePreset('ls-boxes')
  fireEvent.click(studio().getByRole('button', { name: 'Drone' }))
  for (const [label, value] of [['X (px)', '176'], ['Y (px)', '120'], ['Width (px)', '272'], ['Height (px)', '196']]) fireEvent.change(studio().getByLabelText(label), { target: { value } })
  click('Add box')
  expect(studio().getByText('Drone: x 176, y 120, 272 × 196 px')).toBeTruthy()
  click('Submit')
  fireEvent.click(panels().getByRole('tab', { name: 'Export' }))
  fireEvent.change(panels().getByLabelText('Export format'), { target: { value: 'YOLO' } })
  fireEvent.change(panels().getByLabelText('Export file'), { target: { value: 'labels/scene-01.txt' } })
  // Label Studio writes one file per image; the newest annotation (yours) is converted first and the
  // gold reviewer's file overwrites it, exactly like its converter does for a task with two annotations.
  expect(panels().getByLabelText('Export preview').textContent).toMatch(/^1 0\.4875 0\.454166\d* 0\.425 0\.408333\d*\n/)
  click('Download export')
  expect(downloadBlob).toHaveBeenLastCalledWith(expect.any(Blob), 'ls-boxes-yolo.zip')
  fireEvent.click(panels().getByRole('tab', { name: 'Quality' }))
  expect(panels().getByText(/precision 100\.0%/)).toBeTruthy()
})

it('trains the text model, finds suspicious labels and ranks uncertain tasks', () => {
  page('/sandbox?bench=label-studio')
  choosePreset('ls-training')
  fireEvent.click(panels().getByRole('tab', { name: 'Model' }))
  click('Train model')
  expect(panels().getByText(/trained on 40 tasks/)).toBeTruthy()
  expect(panels().getByRole('heading', { name: 'Labels to re-check' })).toBeTruthy()
  click('Predict unlabeled tasks')
  fireEvent.click(panels().getByLabelText('Use predictions to prelabel tasks'))
  click('Label most uncertain task')
  expect(screen.getByText('Opened the selected task.')).toBeTruthy()
  expect(studio().getByText(/Prediction studio-nb-v1/)).toBeTruthy()
  expect(panels().queryByText('Simulate learning curve')).toBeTruthy()
  click('Simulate learning curve')
  expect(panels().getByRole('img', { name: 'Learning curve: macro-F1 by number of labeled tickets' })).toBeTruthy()
})

it('saves and reloads the notebook and keeps work across a language switch', () => {
  page('/label-studio/ls-foundations')
  fireEvent.click(studio().getByRole('radio', { name: /Sensor/ }))
  fireEvent.change(screen.getByLabelText('Language / Bahasa'), { target: { value: 'id' } })
  expect(within(screen.getByRole('region', { name: translate('id', 'Labeling') })).getByRole('radio', { name: /Sensor/ }).checked).toBe(true)
  expect(screen.getByText(translate('id', 'Label Studio course narratives, questions, lab files and studio messages are currently in English. Interface controls and learning rewards support Indonesian.'))).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Language / Bahasa'), { target: { value: 'en' } })
  click('Submit')
  click('Save notebook')
  expect(screen.getByText('Labeling notebook saved in this browser.')).toBeTruthy()
  click('Restore example')
  click('Replace')
  click('Load saved notebook')
  click('Replace')
  fireEvent.click(panels().getByRole('tab', { name: 'Quality' }))
  expect(panels().getByText('0 / 1')).toBeTruthy()
  expect(panels().getByText('You · task 1: chose Sensor, gold is Battery')).toBeTruthy()
})

it('offers exact lab files and a ZIP for each course', () => {
  const course = LABEL_STUDIO_COURSES[0], files = getLabFiles(course)
  page(`/label-studio/${course.id}`)
  expect(Object.keys(files)).toEqual(expect.arrayContaining(['README.md', 'label_config.xml', 'tasks.json', 'guidelines.md']))
  fireEvent.change(screen.getByLabelText('Lab file'), { target: { value: 'label_config.xml' } })
  expect(screen.getByLabelText('Lab file contents').textContent).toBe(files['label_config.xml'])
  click('Download file')
  expect(downloadText).toHaveBeenLastCalledWith(files['label_config.xml'], 'label_config.xml')
  click('Download lab ZIP')
  expect(downloadBlob).toHaveBeenLastCalledWith(expect.any(Blob), `${course.id}-lab.zip`)
  expect(JSON.parse(files['tasks.json']).every(task => !task.annotations?.some(annotation => 'completed_by' in annotation))).toBe(true)
})

it('grades the course exam once and persists the best score', () => {
  const course = LABEL_STUDIO_COURSES[0]
  page(`/label-studio/${course.id}`)
  const form = screen.getByRole('form', { name: 'Course exam' })
  course.exam.questions.forEach(question => fireEvent.click(within(form).getByLabelText(question.options.find(option => option.id === question.answerId).text)))
  fireEvent.submit(form)
  fireEvent.submit(form)
  expect(readCourseProgress(course)).toMatchObject({ attempts: 1, bestPercent: 100 })
  expect(translate('id', 'Labeling practice studio')).not.toBe('')
})
