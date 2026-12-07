import { checkTasks } from './config.js'
import { validateResults } from './results.js'

/**
 * Reads Task JSON the way Label Studio's importer interprets it — a list of `{data, annotations,
 * predictions}` tasks or bare data objects — and also a Label Studio JSON export, which has the
 * same task shape plus server fields. Unknown server fields are dropped; the studio keeps id,
 * data, annotations and predictions. Findings explain what Label Studio would show differently.
 */
export const TASK_LIMITS = Object.freeze({ maxBytes: 1048576, maxTasks: 500, maxAnnotations: 20, maxResults: 300 })

const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/** Line of the first comma directly before ] or }, outside strings (engines word JSON errors differently). */
function trailingCommaLine(text) {
  let inString = false, escaped = false, line = 1, comma = null
  for (const char of text) {
    if (char === '\n') line++
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') { inString = true; comma = null } else if (char === ',') comma = line
    else if ((char === ']' || char === '}') && comma !== null) return comma
    else if (!/\s/.test(char)) comma = null
  }
  return null
}
function jsonError(text, error) {
  const trailing = trailingCommaLine(text)
  if (trailing !== null) return `Task JSON is not valid JSON: line ${trailing} ends with a trailing comma before ] or }, which JSON does not allow.`
  const position = /position (\d+)/.exec(error.message), lineColumn = /line (\d+) column (\d+)/.exec(error.message)
  if (position) return `Task JSON is not valid JSON near line ${text.slice(0, Number(position[1])).split('\n').length}.`
  if (lineColumn) return `Task JSON is not valid JSON near line ${lineColumn[1]}.`
  return 'Task JSON is not valid JSON. Check quotes, commas and brackets.'
}

function normalizeAnnotation(raw, index, findings, where) {
  if (!plain(raw) || !Array.isArray(raw.result)) { findings.push({ level: 'error', message: `${where}: annotation ${index + 1} needs a result list.` }); return null }
  if (raw.result.length > TASK_LIMITS.maxResults) { findings.push({ level: 'error', message: `${where}: annotation ${index + 1} has more than ${TASK_LIMITS.maxResults} results.` }); return null }
  const who = raw.completed_by
  return { id: Number.isSafeInteger(raw.id) ? raw.id : null, completed_by: Number.isSafeInteger(who) || (plain(who) && typeof who.email === 'string') ? who : null,
    result: structuredClone(raw.result), was_cancelled: raw.was_cancelled === true, ground_truth: raw.ground_truth === true,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : null, updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : null,
    lead_time: Number.isFinite(raw.lead_time) ? raw.lead_time : null }
}
function normalizePrediction(raw, index, findings, where) {
  if (!plain(raw) || !Array.isArray(raw.result)) { findings.push({ level: 'error', message: `${where}: prediction ${index + 1} needs a result list.` }); return null }
  if (raw.score !== undefined && !Number.isFinite(raw.score)) findings.push({ level: 'warning', message: `${where}: prediction ${index + 1} score is not a number, so sorting by prediction score ignores it.` })
  return { model_version: typeof raw.model_version === 'string' ? raw.model_version : '', score: Number.isFinite(raw.score) ? raw.score : null, result: structuredClone(raw.result.slice(0, TASK_LIMITS.maxResults)) }
}

/** @returns {{ tasks: object[]|null, findings: {level:'error'|'warning', message:string}[] }} tasks is null on a fatal error */
export function parseTasks(text, report = null) {
  const findings = []
  if (typeof text !== 'string' || !text.trim()) return { tasks: null, findings: [{ level: 'error', message: 'Task JSON is empty.' }] }
  if (new TextEncoder().encode(text).length > TASK_LIMITS.maxBytes) return { tasks: null, findings: [{ level: 'error', message: 'Task JSON must fit within 1 MiB in the studio.' }] }
  let value
  try { value = JSON.parse(text) } catch (error) { return { tasks: null, findings: [{ level: 'error', message: jsonError(text, error) }] } }
  const items = Array.isArray(value) ? value : [value]
  if (items.length > TASK_LIMITS.maxTasks) return { tasks: null, findings: [{ level: 'error', message: `The studio loads at most ${TASK_LIMITS.maxTasks} tasks.` }] }
  const tasks = [], used = new Set()
  items.forEach((item, index) => {
    const where = `Task ${index + 1}`
    if (!plain(item)) { findings.push({ level: 'error', message: `${where} is not a JSON object.` }); return }
    let data, annotations = [], predictions = []
    if (Object.hasOwn(item, 'data')) {
      if (!plain(item.data)) { findings.push({ level: 'error', message: `${where}: "data" must be an object.` }); return }
      data = structuredClone(item.data)
      if (item.annotations !== undefined && !Array.isArray(item.annotations)) findings.push({ level: 'error', message: `${where}: "annotations" must be a list.` })
      if (item.predictions !== undefined && !Array.isArray(item.predictions)) findings.push({ level: 'error', message: `${where}: "predictions" must be a list.` })
      const rawAnnotations = Array.isArray(item.annotations) ? item.annotations : []
      if (rawAnnotations.length > TASK_LIMITS.maxAnnotations) findings.push({ level: 'warning', message: `${where}: only the first ${TASK_LIMITS.maxAnnotations} annotations are kept in the studio.` })
      annotations = rawAnnotations.slice(0, TASK_LIMITS.maxAnnotations).map((raw, i) => normalizeAnnotation(raw, i, findings, where)).filter(Boolean)
      predictions = (Array.isArray(item.predictions) ? item.predictions : []).slice(0, TASK_LIMITS.maxAnnotations).map((raw, i) => normalizePrediction(raw, i, findings, where)).filter(Boolean)
    } else {
      data = structuredClone(item)
      if ('annotations' in item || 'predictions' in item) findings.push({ level: 'warning', message: `${where} has no "data" key, so Label Studio treats every key — including annotations or predictions — as task data. Wrap the fields in "data".` })
    }
    let id = Number.isSafeInteger(item.id) && item.id > 0 && !used.has(item.id) ? item.id : null
    if (id === null) { id = 1; while (used.has(id) || items.some(other => other?.id === id && other !== item)) id++ }
    used.add(id)
    tasks.push({ id, data, annotations, predictions })
  })
  if (findings.some(item => item.level === 'error')) return { tasks: null, findings }
  if (report?.ok) {
    for (const finding of checkTasks(report, tasks)) findings.push({ level: 'warning', message: finding.message })
    tasks.forEach((task, index) => {
      for (const prediction of task.predictions) for (const problem of validateResults({ ...report, controls: report.controls.map(control => ({ ...control, attrs: { ...control.attrs, required: 'false' } })) }, task, prediction.result)) findings.push({ level: 'warning', message: `Task ${index + 1} prediction: ${problem}` })
    })
  }
  return { tasks, findings }
}

/** Learner-facing summary of the URL Label Studio builds for a file under a local-files document root. */
export function localFilesUrl(documentRoot, absolutePath) {
  const root = String(documentRoot).replace(/\/+$/, '')
  const path = String(absolutePath)
  if (!root.startsWith('/') || !path.startsWith('/')) return { ok: false, message: 'Both paths must be absolute (start with /).' }
  if (path === root || !path.startsWith(`${root}/`)) return { ok: false, message: `The file is outside LABEL_STUDIO_LOCAL_FILES_DOCUMENT_ROOT (${root}), so Label Studio will not serve it.` }
  const relative = path.slice(root.length + 1)
  if (relative.split('/').includes('..')) return { ok: false, message: 'Paths with ".." are not allowed.' }
  return { ok: true, url: `/data/local-files/?d=${relative}`, relative }
}
