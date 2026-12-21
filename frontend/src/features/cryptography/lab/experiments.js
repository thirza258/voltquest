/**
 * Parameters, saved experiments, exports and the notebook history of the cryptography laboratory.
 *
 * Secret handling (docs/CRYPTOGRAPHY.md §9): saved experiments hold parameters only; exports hold
 * parameters and the public parts of a result. Result items marked `secret: true`, the `visual`
 * field (which may hold CryptoKey objects) and anything that is not plain data never leave the page.
 */

import { readJson, writeJson } from '../../../lib/storage.js'

export const EXPERIMENTS_KEY = 'vq.crypto.experiments.v1'
export const NOTEBOOK_KEY = 'vq.crypto.notebook.v1'
export const MAX_SAVED = 30
export const MAX_NOTEBOOK = 100

/** Default parameter values of a tool. */
export const defaultParams = tool => Object.fromEntries(Object.entries(tool.params ?? {}).map(([key, field]) => [key, field.default]))

/** Whether a field applies to the current parameters (fields may hide themselves with `when`). */
export const fieldVisible = (field, params) => !field.when || field.when(params)

/** Coerces one value to its field type and checks the field's bounds; returns { value, error }. */
export function coerceField(field, raw) {
  switch (field.type) {
    case 'number': {
      const value = typeof raw === 'number' ? raw : Number(String(raw ?? '').trim())
      if (raw === '' || !Number.isFinite(value)) return { value: raw, error: 'Enter a number.' }
      if (field.integer !== false && !Number.isInteger(value)) return { value, error: 'Enter a whole number.' }
      if (field.min !== undefined && value < field.min) return { value, error: `The minimum is ${field.min}.` }
      if (field.max !== undefined && value > field.max) return { value, error: `The maximum is ${field.max}.` }
      return { value }
    }
    case 'checkbox':
      return { value: raw === true || raw === 'true' }
    case 'select':
    case 'tabs': {
      const options = field.options.map(option => (typeof option === 'string' ? option : option.value))
      return options.includes(raw) ? { value: raw } : { value: field.default, error: 'Choose one of the listed options.' }
    }
    case 'mapping':
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? { value: raw } : { value: {}, error: 'Expected letter assignments.' }
    default: {
      const value = String(raw ?? '')
      if (field.maxLength && value.length > field.maxLength) return { value: value.slice(0, field.maxLength), error: `At most ${field.maxLength} characters.` }
      if (field.pattern && value && !field.pattern.test(value)) return { value, error: field.hint ?? 'This value has the wrong format.' }
      if (field.required && !value.trim()) return { value, error: 'This value is required.' }
      return { value }
    }
  }
}

/**
 * Merges defaults, a preset and edits into a clean parameter object (unknown keys dropped) and
 * reports field errors plus the tool's own validation error.
 */
export function resolveParams(tool, ...layers) {
  const params = defaultParams(tool)
  const errors = {}
  for (const layer of layers) {
    for (const [key, value] of Object.entries(layer ?? {})) {
      const field = tool.params?.[key]
      if (!field) continue
      const { value: clean, error } = coerceField(field, value)
      params[key] = clean
      if (error) errors[key] = error
      else delete errors[key]
    }
  }
  if (!Object.keys(errors).length && tool.validate) {
    const message = tool.validate(params)
    if (message) errors._ = message
  }
  return { params, errors }
}

const SECTIONS = ['metrics', 'outputs', 'findings', 'tables']

function plain(value, depth = 0) {
  if (depth > 12) return undefined
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return value
  if (typeof value === 'bigint') return value.toString()
  if (Array.isArray(value)) return value.map(item => plain(item, depth + 1)).filter(item => item !== undefined)
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    if (value.secret === true) return undefined
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item, depth + 1)]).filter(([, item]) => item !== undefined))
  }
  return undefined
}

/** The public part of a result: summary and sections without secret items; never `visual`. */
export function publicResult(result) {
  if (!result) return null
  const base = result.exportData ?? Object.fromEntries([['summary', result.summary], ...SECTIONS.map(key => [key, result[key]])].filter(([, value]) => value !== undefined))
  return plain(base)
}

/** Export document of one experiment. */
export function experimentExport(tool, params, result, notes = '') {
  return {
    format: 'voltquest-cryptography-experiment',
    version: 1,
    tool: tool.id,
    title: tool.title,
    labels: result?.labels ?? tool.labels,
    params: plain(params),
    notes,
    result: publicResult(result),
    exportedAt: new Date().toISOString(),
    notice: 'Settings and public outputs only. Keys generated by the lab are never exported.',
  }
}

/** Reads an exported or saved experiment back; returns { tool, params, notes } or throws. */
export function parseExperiment(text, knownTools) {
  let data
  try { data = JSON.parse(text) } catch { throw new Error('This file is not JSON.') }
  if (data?.format !== 'voltquest-cryptography-experiment' || typeof data.tool !== 'string' || !knownTools.includes(data.tool)) throw new Error('This is not a VoltQuest cryptography experiment.')
  if (!data.params || typeof data.params !== 'object') throw new Error('The experiment has no settings.')
  return { tool: data.tool, params: data.params, notes: typeof data.notes === 'string' ? data.notes.slice(0, 10000) : '' }
}

export const readSaved = () => {
  const list = readJson(EXPERIMENTS_KEY, [])
  return Array.isArray(list) ? list.filter(item => item && typeof item.tool === 'string' && item.params && typeof item.params === 'object') : []
}

/** Saves parameters (never results) under a name; newest first, at most MAX_SAVED. */
export function saveExperiment({ tool, params, name, notes = '' }) {
  const entry = { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, tool, name: String(name || tool).slice(0, 80), params: plain(params), notes: String(notes).slice(0, 10000), savedAt: new Date().toISOString() }
  writeJson(EXPERIMENTS_KEY, [entry, ...readSaved()].slice(0, MAX_SAVED))
  return entry
}

export function deleteSaved(id) {
  writeJson(EXPERIMENTS_KEY, readSaved().filter(item => item.id !== id))
}

export const readNotebook = () => {
  const list = readJson(NOTEBOOK_KEY, [])
  return Array.isArray(list) ? list : []
}

/** Appends a run to the notebook history: tool, parameters and the result summary only. */
export function recordRun({ tool, params, result }) {
  const entry = { at: new Date().toISOString(), tool, params: plain(params), summary: String(result?.summary ?? '').slice(0, 500), labels: result?.labels }
  writeJson(NOTEBOOK_KEY, [entry, ...readNotebook()].slice(0, MAX_NOTEBOOK))
  return entry
}

export const clearNotebook = () => writeJson(NOTEBOOK_KEY, [])

/** Short text of parameters for lists ("algorithm=caesar, shift=3"). */
export function paramSummary(params, limit = 120) {
  const text = Object.entries(params ?? {}).map(([key, value]) => `${key}=${typeof value === 'object' ? JSON.stringify(value) : value}`).join(', ')
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}
