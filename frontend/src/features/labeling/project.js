import { parseTasks } from '../../engine/labeling/tasks.js'
import { presetFor, PRESET_IDS } from '../../engine/labeling/presets.js'

/** Studio notebooks: `voltquest-labeling` v1, saved per course under vq.label-studio.v1.<lesson>. */
export const STORAGE_PREFIX = 'vq.label-studio.v1.'
export const MAX_NOTEBOOK_BYTES = 1572864

export function createProject(lesson = PRESET_IDS[0], variant) {
  const preset = presetFor(lesson, variant)
  return { format: 'voltquest-labeling', version: 1, lesson, variant: preset.variant, config: preset.config, tasks: preset.tasks, notes: '' }
}

export function validateProject(value, expectedLesson) {
  if (!value || value.format !== 'voltquest-labeling' || value.version !== 1 || !PRESET_IDS.includes(value.lesson)) throw new Error('This is not a supported labeling notebook.')
  if (expectedLesson && value.lesson !== expectedLesson) throw new Error('This notebook belongs to another course. Open it in the labeling sandbox.')
  if (typeof value.config !== 'string' || value.config.length > 65536) throw new Error('The notebook configuration must be text within 64 KiB.')
  if (typeof value.notes !== 'string' || value.notes.length > 10000) throw new Error('Keep notes within 10,000 characters.')
  if (!Array.isArray(value.tasks)) throw new Error('The notebook has no task list.')
  const parsed = value.tasks.length ? parseTasks(JSON.stringify(value.tasks)) : { tasks: [], findings: [] }
  if (!parsed.tasks) throw new Error(parsed.findings[0]?.message ?? 'The notebook tasks are not valid.')
  const project = { format: 'voltquest-labeling', version: 1, lesson: value.lesson, variant: typeof value.variant === 'string' ? value.variant : null, config: value.config, tasks: parsed.tasks, notes: value.notes }
  if (new TextEncoder().encode(JSON.stringify(project)).length > MAX_NOTEBOOK_BYTES) throw new Error('Labeling notebooks must fit within 1.5 MiB.')
  return project
}

/** A notebook replaces the whole project; a Label Studio export or Task JSON list replaces only the tasks. */
export function parseImport(text, expectedLesson) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > MAX_NOTEBOOK_BYTES) throw new Error('Imports must fit within 1.5 MiB.')
  let value
  try { value = JSON.parse(text) } catch { throw new Error('The file is not valid JSON.') }
  if (value && !Array.isArray(value) && value.format === 'voltquest-labeling') return { kind: 'notebook', project: validateProject(value, expectedLesson) }
  const parsed = parseTasks(text)
  if (!parsed.tasks) throw new Error(parsed.findings[0]?.message ?? 'The file is neither a labeling notebook nor Label Studio task JSON.')
  return { kind: 'tasks', tasks: parsed.tasks, findings: parsed.findings }
}
