/**
 * Shared engineering project schema for the PCB studio.
 *
 * A project is versioned, self-contained and serialisable. Experiments record their seed and exact
 * inputs so a result can be replayed; checkpoints are explicit snapshots; a course submission keeps
 * the exact state that was graded. Import is bounded and validated before anything reaches the
 * editor. See docs/ENGINEERING_STUDIO.md.
 */

import { addComponent, addLabel, addWire, createSchematic, snapGrid, validateSchematic } from './schematic.js'
import { buildNetlist } from './netlist.js'
import { copperLayers, createLayout, DEFAULT_BOARD, syncLayout, movePlacement, LAYOUT_VERSION } from './layout.js'
import { ercSummary } from './erc.js'
import { drcSummary } from './drc.js'
import { uid } from './schematic.js'

export const PCB_PROJECT_VERSION = 1
export const MAX_PROJECT_BYTES = 2_000_000
export const MAX_EXPERIMENTS = 60
export const MAX_CHECKPOINTS = 20

const now = () => new Date().toISOString()
const clone = (value) => JSON.parse(JSON.stringify(value))
const byteSize = (value) => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value)).length

export function createPcbProject(options = {}) {
  const id = options.id ?? `pcb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  let schematic = createSchematic()
  if (options.starter !== false) schematic = starterSchematic(schematic)
  const netlist = safeNetlist(schematic)
  let layout = createLayout(schematic, { board: { ...DEFAULT_BOARD, ...(options.board ?? {}) } })
  layout = syncLayout(layout, schematic, netlist)
  // Give the starter two useful starting positions instead of the automatic grid.
  layout = layout.placements.length >= 2 ? movePlacement(movePlacement(layout, layout.placements[0].id, 0.016, 0.020), layout.placements[1].id, 0.036, 0.020) : layout
  return {
    schemaVersion: PCB_PROJECT_VERSION,
    kind: 'pcb',
    id,
    name: String(options.name ?? 'Untitled PCB').slice(0, 80),
    description: String(options.description ?? '').slice(0, 1000),
    version: 1,
    createdAt: now(),
    updatedAt: now(),
    courseId: options.courseId ?? null,
    laboratoryId: options.laboratoryId ?? null,
    status: 'draft',
    visibility: 'private',
    tags: Array.isArray(options.tags) ? options.tags.slice(0, 12).map(String) : [],
    schematic,
    layout,
    experiments: [],
    validation: { erc: [], drc: [], status: 'not_run', checkedAt: null },
    manufacturing: { exports: [], lastExportedAt: null },
    history: [],
    starter: options.starter !== false,
  }
}

function starterSchematic(schematic) {
  const sheetId = schematic.sheets[0].id
  let next = schematic
  const add = (type, x, y, properties) => { const result = addComponent(next, sheetId, type, { x: snapGrid(x), y: snapGrid(y), properties }); next = result.schematic; return result.component }
  add('vsource', 25.4, 76.2, { reference: 'V1', dc: 5, waveform: 'dc' })
  add('resistor', 50.8, 63.5, { reference: 'R1', value: 330 })
  add('led', 76.2, 63.5, { reference: 'D1', colour: 'red', forwardV: 2 })
  add('ground', 25.4, 95.25, { reference: 'GND1' })
  add('ground', 101.6, 80.01, { reference: 'GND2' })
  next = addWire(next, sheetId, [{ x: 25.4, y: 68.58 }, { x: 25.4, y: 63.5 }, { x: 45.72, y: 63.5 }]).schematic
  next = addWire(next, sheetId, [{ x: 55.88, y: 63.5 }, { x: 71.12, y: 63.5 }]).schematic
  next = addWire(next, sheetId, [{ x: 81.28, y: 63.5 }, { x: 101.6, y: 63.5 }, { x: 101.6, y: 80.01 }]).schematic
  next = addWire(next, sheetId, [{ x: 25.4, y: 83.82 }, { x: 25.4, y: 95.25 }]).schematic
  next = addLabel(next, sheetId, 'LED_A', 60.96, 63.5)
  return next
}

function safeNetlist(schematic) {
  try { return buildNetlist(schematic) } catch { return { nets: [], elements: [], warnings: [], errors: [], ground: null, pinNets: {}, version: 1 } }
}

export function refreshProject(project) {
  const schematic = project.schematic
  const netlist = safeNetlist(schematic)
  const layout = syncLayout(project.layout, schematic, netlist)
  return { ...project, layout, updatedAt: now() }
}

/** Recompute ERC/DRC and store their findings on the project. */
export function storeValidation(project, netlist, ercFindings, drcFindings) {
  const status = ercFindings.some((finding) => finding.severity === 'error') || drcFindings.some((finding) => finding.severity === 'error') ? 'failed' : 'passed'
  return {
    ...project,
    validation: { erc: ercFindings, drc: drcFindings, status, checkedAt: now(), summary: { erc: ercSummary(ercFindings), drc: drcSummary(drcFindings) } },
  }
}

export function addExperiment(project, experiment) {
  if (!experiment || typeof experiment !== 'object') throw new Error('An experiment record needs inputs and a result.')
  if (!Number.isInteger(experiment.seed)) throw new Error('Record a deterministic integer seed with every experiment.')
  const record = {
    id: experiment.id ?? uid('exp'),
    type: experiment.type ?? 'analysis',
    createdAt: now(),
    seed: experiment.seed,
    inputs: clone(experiment.inputs ?? {}),
    summary: clone(experiment.summary ?? {}),
    result: experiment.result === undefined ? null : clone(experiment.result),
  }
  if (byteSize(record) > 400_000) throw new Error('Experiment result is too large to store; keep only the summary and export the full data.')
  return { ...project, experiments: [...(project.experiments ?? []), record].slice(-MAX_EXPERIMENTS) }
}

export function checkpoint(project, label = 'Checkpoint') {
  const state = clone({ name: project.name, description: project.description, schematic: project.schematic, layout: project.layout, experiments: project.experiments, validation: project.validation })
  const entry = { id: uid('checkpoint'), label: String(label).slice(0, 80), at: now(), state }
  return { ...project, history: [...(project.history ?? []), entry].slice(-MAX_CHECKPOINTS) }
}

export function restoreCheckpoint(project, checkpointId) {
  const entry = (project.history ?? []).find((item) => item.id === checkpointId)
  if (!entry) throw new Error('That checkpoint no longer exists.')
  const restored = { ...project, ...clone(entry.state), updatedAt: now() }
  return refreshProject(restored)
}

export function duplicateProject(project, name) {
  const copy = clone(project)
  return {
    ...copy,
    id: `pcb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: String(name ?? `${project.name} copy`).slice(0, 80),
    version: 1,
    createdAt: now(),
    updatedAt: now(),
    status: 'draft',
    history: [],
  }
}

/** Immutable snapshot for a course submission: the exact state used for grading. */
export function submissionSnapshot(project, netlist, findings = {}) {
  return {
    kind: 'pcb-submission',
    schemaVersion: 1,
    projectId: project.id,
    courseId: project.courseId,
    laboratoryId: project.laboratoryId,
    submittedAt: now(),
    project: clone({ ...project, netlist: undefined }),
    netlist: { nets: netlist.nets.map((net) => ({ name: net.name, pins: net.pins.map((pin) => ({ reference: pin.reference, pinId: pin.pinId })) })), elements: netlist.elements.length, ground: netlist.ground },
    validation: { erc: ercSummary(findings.erc ?? []), drc: drcSummary(findings.drc ?? []), findings: clone(findings) },
    note: 'The submitted project, experiments and validation findings are frozen for grading.',
  }
}

export function validatePcbProject(project) {
  if (!project || typeof project !== 'object') throw new Error('Project data is not an object.')
  if (project.schemaVersion !== PCB_PROJECT_VERSION || project.kind !== 'pcb') throw new Error('Unsupported PCB project schema.')
  if (typeof project.id !== 'string' || project.id.length < 1 || project.id.length > 80) throw new Error('Project id is invalid.')
  if (typeof project.name !== 'string' || !project.name.trim() || project.name.length > 80) throw new Error('Project name must be 1-80 characters.')
  if (typeof project.description !== 'string' || project.description.length > 1000) throw new Error('Project description is too long.')
  if (!Number.isInteger(project.version) || project.version < 1) throw new Error('Project version is invalid.')
  validateSchematic(project.schematic)
  validateLayout(project.layout)
  if (byteSize(project) > MAX_PROJECT_BYTES) throw new Error('Project exceeds the 2 MB import limit.')
  if (!Array.isArray(project.experiments) || project.experiments.length > MAX_EXPERIMENTS) throw new Error('Project experiment list is invalid.')
  if (!Array.isArray(project.history) || project.history.length > MAX_CHECKPOINTS) throw new Error('Project checkpoint list is invalid.')
  return true
}

export function validateLayout(layout) {
  if (!layout || layout.version !== LAYOUT_VERSION || !layout.board || !Array.isArray(layout.placements) || !Array.isArray(layout.traces) || !Array.isArray(layout.vias)) throw new Error('Unsupported PCB layout.')
  const board = layout.board
  if (!Number.isFinite(board.widthM) || !Number.isFinite(board.heightM) || board.widthM <= 0 || board.heightM <= 0 || board.widthM > 1 || board.heightM > 1) throw new Error('Board dimensions are invalid.')
  if (![2, 4].includes(board.layers)) throw new Error('The studio supports two- and four-layer boards.')
  if (!layout.rules || typeof layout.rules !== 'object') throw new Error('The layout is missing its design rules.')
  for (const key of ['traceWidthM', 'minTraceWidthM', 'clearanceM', 'edgeClearanceM', 'viaDiameterM', 'viaDrillM']) if (!Number.isFinite(layout.rules[key]) || layout.rules[key] <= 0) throw new Error(`Design rule ${key} is invalid.`)
  if (!Array.isArray(board.outline) || board.outline.length < 3 || board.outline.length > 64) throw new Error('Board outline is invalid.')
  if (layout.placements.length > 400 || layout.traces.length > 4000 || layout.vias.length > 1000) throw new Error('Layout exceeds the studio limits.')
  const ids = new Set()
  for (const placement of layout.placements) {
    if (!placement || typeof placement.id !== 'string' || ids.has(placement.id)) throw new Error('Layout placements need unique ids.')
    ids.add(placement.id)
    if (!Number.isFinite(placement.x) || !Number.isFinite(placement.y) || Math.abs(placement.x) > 1 || Math.abs(placement.y) > 1) throw new Error('A placement has an invalid position.')
    if (![0, 90, 180, 270].includes(placement.rotation)) throw new Error('A placement has an invalid rotation.')
    if (!['top', 'bottom'].includes(placement.layer)) throw new Error('A placement has an invalid layer.')
  }
  for (const trace of layout.traces) {
    if (!trace || typeof trace.id !== 'string' || !copperLayers(layout).includes(trace.layer)) throw new Error('A trace has an invalid layer or id.')
    if (!Number.isFinite(trace.widthM) || trace.widthM <= 0 || trace.widthM > 0.02) throw new Error('A trace has an invalid width.')
    if (!Array.isArray(trace.points) || trace.points.length < 2 || trace.points.length > 200 || trace.points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) throw new Error('A trace has invalid points.')
  }
  for (const via of layout.vias) {
    if (!via || typeof via.id !== 'string' || !Number.isFinite(via.x) || !Number.isFinite(via.y)) throw new Error('A via is malformed.')
    if (!Number.isFinite(via.diameterM) || !Number.isFinite(via.drillM) || via.diameterM <= 0 || via.drillM <= 0) throw new Error('A via has invalid dimensions.')
  }
  return true
}

export function importPcbProject(text) {
  if (typeof text !== 'string') throw new Error('Import needs a JSON file.')
  if (text.length > MAX_PROJECT_BYTES * 2) throw new Error('The file is larger than the 2 MB import limit.')
  let data
  try { data = JSON.parse(text) } catch { throw new Error('The file is not valid JSON.') }
  validatePcbProject(data)
  return refreshProject({ ...data, updatedAt: now() })
}

export function exportPcbProject(project) {
  const clean = clone({ ...project, netlist: undefined })
  validatePcbProject(clean)
  return JSON.stringify(clean, null, 2)
}

/** Record the manufacturing export manifest on the project. */
export function recordManufacturing(project, manifest) {
  return {
    ...project,
    manufacturing: { exports: [...(project.manufacturing?.exports ?? []), { at: now(), files: manifest.files.length, status: manifest.validation.status }].slice(-20), lastExportedAt: now() },
  }
}

export { clone }