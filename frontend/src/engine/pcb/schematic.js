/**
 * Schematic document model, geometry and editing operations.
 *
 * Coordinates are millimetres on a 1.27 mm (50 mil) grid, matching the library symbols. The netlist
 * builder converts connectivity to named nets; simulation, ERC and layout consume only that result.
 * Multi-sheet projects connect by matching global labels and power-symbol names, the same rule the
 * studio teaches. See docs/PCB.md.
 */

import { getComponent, PREFIX_BY_TYPE } from './library.js'

export const SCHEMATIC_VERSION = 1
export const GRID_MM = 1.27
export const WIRE_SNAP_MM = 1.27
const EPS = 0.02

export const uid = (prefix = 'id') => `${prefix}_${Math.random().toString(36).slice(2, 10)}`

const round = (value, places = 4) => Number(Number(value).toFixed(places))
export const snapGrid = (value, step = WIRE_SNAP_MM) => round(Math.round(value / step) * step, 4)

export function createSheet(name = 'Sheet 1') {
  return { id: uid('sheet'), name, components: [], wires: [], junctions: [], labels: [] }
}

export function createSchematic() {
  const sheet = createSheet()
  return { version: SCHEMATIC_VERSION, sheets: [sheet], activeSheetId: sheet.id }
}

export function activeSheet(schematic) {
  return schematic.sheets.find((sheet) => sheet.id === schematic.activeSheetId) ?? schematic.sheets[0]
}

export function sheetById(schematic, id) {
  return schematic.sheets.find((sheet) => sheet.id === id) ?? null
}

export function addSheet(schematic, name) {
  const sheet = createSheet(name ?? `Sheet ${schematic.sheets.length + 1}`)
  return { ...schematic, sheets: [...schematic.sheets, sheet], activeSheetId: sheet.id }
}

export function removeSheet(schematic, id) {
  if (schematic.sheets.length <= 1) return schematic
  const sheets = schematic.sheets.filter((sheet) => sheet.id !== id)
  return { ...schematic, sheets, activeSheetId: schematic.activeSheetId === id ? sheets[0].id : schematic.activeSheetId }
}

/** Transform a symbol-local point by mirror, rotation (clockwise degrees) and translation. */
export function transformPoint(point, component) {
  let { x, y } = point
  if (component.mirror) x = -x
  const angle = ((component.rotation ?? 0) % 360 + 360) % 360
  if (angle === 90) [x, y] = [-y, x]
  else if (angle === 180) [x, y] = [-x, -y]
  else if (angle === 270) [x, y] = [y, -x]
  return { x: round(x + (component.x ?? 0)), y: round(y + (component.y ?? 0)) }
}

function rotateDir(dir, angle, mirror) {
  if (mirror) dir = { left: 'right', right: 'left', up: 'up', down: 'down' }[dir] ?? dir
  const order = ['up', 'right', 'down', 'left']
  const index = order.indexOf(dir)
  if (index < 0) return dir
  return order[(index + Math.round(angle / 90)) % 4]
}

/** All pin positions for a component in sheet coordinates. */
export function componentPins(component) {
  const definition = getComponent(component.type)
  return definition.pins.map((pin) => {
    let [x, y] = pin.at
    if (component.mirror) x = -x
    const angle = ((component.rotation ?? 0) % 360 + 360) % 360
    if (angle === 90) [x, y] = [-y, x]
    else if (angle === 180) [x, y] = [-x, -y]
    else if (angle === 270) [x, y] = [y, -x]
    return { ...pin, x: round(x + component.x), y: round(y + component.y), dir: rotateDir(pin.dir, angle, component.mirror) }
  })
}

export function pinPosition(component, pinId) {
  return componentPins(component).find((pin) => pin.id === pinId) ?? null
}

export function nextReference(components, type) {
  const prefix = PREFIX_BY_TYPE[type] ?? 'U'
  const used = new Set(components.map((component) => component.properties?.reference).filter(Boolean))
  let index = 1
  while (used.has(`${prefix}${index}`)) index += 1
  return `${prefix}${index}`
}

export function createComponent(type, sheet, options = {}) {
  const definition = getComponent(type)
  const reference = options.properties?.reference ?? nextReference(sheet.components, type)
  const footprint = options.footprint ?? definition.footprints[0] ?? null
  return {
    id: options.id ?? uid('c'),
    type,
    x: snapGrid(options.x ?? 0),
    y: snapGrid(options.y ?? 0),
    rotation: options.rotation ?? 0,
    mirror: Boolean(options.mirror),
    footprint,
    properties: { ...definition.defaults, ...(options.properties ?? {}), reference },
  }
}

export function addComponent(schematic, sheetId, type, options = {}) {
  const sheet = sheetById(schematic, sheetId)
  if (!sheet) throw new Error('Unknown schematic sheet')
  if (sheet.components.length >= 400) throw new Error('A sheet holds at most 400 components in the studio.')
  const component = createComponent(type, sheet, options)
  return {
    schematic: { ...schematic, sheets: schematic.sheets.map((item) => item.id === sheetId ? { ...item, components: [...item.components, component] } : item) },
    component,
  }
}

export function updateComponent(schematic, sheetId, componentId, patch) {
  return {
    ...schematic,
    sheets: schematic.sheets.map((sheet) => sheet.id !== sheetId ? sheet : {
      ...sheet,
      components: sheet.components.map((component) => component.id === componentId ? { ...component, ...patch, properties: { ...component.properties, ...(patch.properties ?? {}) } } : component),
    }),
  }
}

export function removeComponent(schematic, sheetId, componentId) {
  return {
    ...schematic,
    sheets: schematic.sheets.map((sheet) => sheet.id !== sheetId ? sheet : {
      ...sheet,
      components: sheet.components.filter((component) => component.id !== componentId),
    }),
  }
}

export function rotateComponent(schematic, sheetId, componentId, delta = 90) {
  const sheet = sheetById(schematic, sheetId)
  const component = sheet?.components.find((item) => item.id === componentId)
  if (!component) return schematic
  return updateComponent(schematic, sheetId, componentId, { rotation: ((component.rotation + delta) % 360 + 360) % 360 })
}

export function mirrorComponent(schematic, sheetId, componentId) {
  const sheet = sheetById(schematic, sheetId)
  const component = sheet?.components.find((item) => item.id === componentId)
  if (!component) return schematic
  return updateComponent(schematic, sheetId, componentId, { mirror: !component.mirror })
}

/** Normalise a polyline: snap every point and drop collinear interior points. */
export function normaliseWire(points) {
  const snapped = []
  for (const point of points) {
    const next = { x: snapGrid(point.x), y: snapGrid(point.y) }
    const last = snapped[snapped.length - 1]
    if (!last || last.x !== next.x || last.y !== next.y) snapped.push(next)
  }
  const simplified = []
  for (const point of snapped) {
    const a = simplified[simplified.length - 2], b = simplified[simplified.length - 1]
    if (a && b && ((a.x === b.x && b.x === point.x) || (a.y === b.y && b.y === point.y))) simplified[simplified.length - 1] = point
    else simplified.push(point)
  }
  return simplified
}

export function addWire(schematic, sheetId, points) {
  const sheet = sheetById(schematic, sheetId)
  if (!sheet) throw new Error('Unknown schematic sheet')
  const normalised = normaliseWire(points)
  if (normalised.length < 2) throw new Error('A wire needs two different points.')
  if (sheet.wires.length >= 2000) throw new Error('A sheet holds at most 2,000 wires in the studio.')
  const wire = { id: uid('w'), points: normalised }
  return {
    schematic: { ...schematic, sheets: schematic.sheets.map((item) => item.id === sheetId ? { ...item, wires: [...item.wires, wire] } : item) },
    wire,
  }
}

export function removeWire(schematic, sheetId, wireId) {
  return { ...schematic, sheets: schematic.sheets.map((sheet) => sheet.id !== sheetId ? sheet : { ...sheet, wires: sheet.wires.filter((wire) => wire.id !== wireId) }) }
}

export function addJunction(schematic, sheetId, x, y) {
  const sheet = sheetById(schematic, sheetId)
  if (!sheet) throw new Error('Unknown schematic sheet')
  const point = { x: snapGrid(x), y: snapGrid(y) }
  if (sheet.junctions.some((junction) => junction.x === point.x && junction.y === point.y)) return schematic
  return { ...schematic, sheets: schematic.sheets.map((item) => item.id === sheetId ? { ...item, junctions: [...item.junctions, { id: uid('j'), ...point }] } : item) }
}

export function removeJunction(schematic, sheetId, junctionId) {
  return { ...schematic, sheets: schematic.sheets.map((sheet) => sheet.id !== sheetId ? sheet : { ...sheet, junctions: sheet.junctions.filter((junction) => junction.id !== junctionId) }) }
}

export function addLabel(schematic, sheetId, name, x, y) {
  const sheet = sheetById(schematic, sheetId)
  if (!sheet) throw new Error('Unknown schematic sheet')
  const clean = String(name ?? '').trim()
  if (!clean || clean.length > 40 || !/^[A-Za-z0-9_+\-./#]+$/.test(clean)) throw new Error('A net label needs 1-40 letters, digits or _ + - . / #.')
  const label = { id: uid('l'), name: clean, x: snapGrid(x), y: snapGrid(y) }
  return { ...schematic, sheets: schematic.sheets.map((item) => item.id === sheetId ? { ...item, labels: [...item.labels, label] } : item) }
}

export function removeLabel(schematic, sheetId, labelId) {
  return { ...schematic, sheets: schematic.sheets.map((sheet) => sheet.id !== sheetId ? sheet : { ...sheet, labels: sheet.labels.filter((label) => label.id !== labelId) }) }
}

/** Move a component and drag every wire endpoint that sits on one of its pins. */
export function moveComponent(schematic, sheetId, componentId, x, y) {
  const sheet = sheetById(schematic, sheetId)
  const component = sheet?.components.find((item) => item.id === componentId)
  if (!component) return schematic
  const before = componentPins(component)
  const dx = snapGrid(x) - component.x, dy = snapGrid(y) - component.y
  const pinKeys = new Set(before.map((pin) => `${round(pin.x, 3)},${round(pin.y, 3)}`))
  return {
    ...schematic,
    sheets: schematic.sheets.map((item) => item.id !== sheetId ? item : {
      ...item,
      components: item.components.map((entry) => entry.id === componentId ? { ...entry, x: snapGrid(x), y: snapGrid(y) } : entry),
      wires: item.wires.map((wire) => ({
        ...wire,
        points: wire.points.map((point) => pinKeys.has(`${round(point.x, 3)},${round(point.y, 3)}`) ? { x: round(point.x + dx), y: round(point.y + dy) } : point),
      })),
      labels: item.labels.map((label) => pinKeys.has(`${round(label.x, 3)},${round(label.y, 3)}`) ? { ...label, x: round(label.x + dx), y: round(label.y + dy) } : label),
      junctions: item.junctions.map((junction) => pinKeys.has(`${round(junction.x, 3)},${round(junction.y, 3)}`) ? { ...junction, x: round(junction.x + dx), y: round(junction.y + dy) } : junction),
    }),
  }
}

// ---------------------------------------------------------------------------------------------
// Geometry helpers used by the netlist builder, ERC and the editor.

export function segmentsOf(points) {
  const segments = []
  for (let i = 1; i < points.length; i += 1) segments.push([points[i - 1], points[i]])
  return segments
}

export function pointOnSegment(point, a, b, eps = EPS) {
  const dx = b.x - a.x, dy = b.y - a.y
  const lengthSq = dx * dx + dy * dy
  if (lengthSq === 0) return Math.hypot(point.x - a.x, point.y - a.y) <= eps
  const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq
  if (t < -eps || t > 1 + eps) return false
  const px = a.x + t * dx, py = a.y + t * dy
  return Math.hypot(point.x - px, point.y - py) <= eps
}



export function wireAt(sheet, point, eps = EPS) {
  return sheet.wires.find((wire) => segmentsOf(wire.points).some(([a, b]) => pointOnSegment(point, a, b, eps))) ?? null
}

export function componentAtPin(sheet, point, eps = EPS) {
  for (const component of sheet.components) {
    const pin = componentPins(component).find((candidate) => Math.hypot(candidate.x - point.x, candidate.y - point.y) <= eps)
    if (pin) return { component, pin }
  }
  return null
}

/** A conservative bounding box for selection, zoom-to-fit and PDF export. */
export function schematicBounds(schematic) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const sheet of schematic.sheets) {
    for (const component of sheet.components) {
      const pins = componentPins(component)
      const definition = getComponent(component.type)
      const half = { x: definition.symbol.width / 2 + 5.08, y: definition.symbol.height / 2 + 5.08 }
      for (const point of [{ x: component.x - half.x, y: component.y - half.y }, { x: component.x + half.x, y: component.y + half.y }, ...pins]) {
        minX = Math.min(minX, point.x); minY = Math.min(minY, point.y)
        maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y)
      }
    }
    for (const wire of sheet.wires) for (const point of wire.points) {
      minX = Math.min(minX, point.x); minY = Math.min(minY, point.y)
      maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y)
    }
  }
  if (!Number.isFinite(minX)) return { minX: -20, minY: -20, maxX: 60, maxY: 40, width: 80, height: 60 }
  return { minX, minY, maxX, maxY, width: Math.max(20, maxX - minX), height: Math.max(20, maxY - minY) }
}

export function componentBounds(component) {
  const definition = getComponent(component.type)
  const halfW = definition.symbol.width / 2, halfH = definition.symbol.height / 2
  return { minX: component.x - halfW, minY: component.y - halfH, maxX: component.x + halfW, maxY: component.y + halfH }
}

/** Validate the persisted schematic shape before a project is opened or imported. */
export function validateSchematic(schematic) {
  if (!schematic || schematic.version !== SCHEMATIC_VERSION || !Array.isArray(schematic.sheets) || !schematic.sheets.length) throw new Error('Unsupported schematic document.')
  const componentIds = new Set(), references = new Set()
  let count = 0
  for (const sheet of schematic.sheets) {
    if (!sheet || typeof sheet.id !== 'string' || !Array.isArray(sheet.components) || !Array.isArray(sheet.wires) || !Array.isArray(sheet.junctions) || !Array.isArray(sheet.labels)) throw new Error('A schematic sheet is malformed.')
    for (const component of sheet.components) {
      count += 1
      if (count > 1600) throw new Error('The studio holds at most 1,600 components.')
      if (!component || typeof component.id !== 'string' || componentIds.has(component.id)) throw new Error('Component ids must be unique.')
      componentIds.add(component.id)
      getComponent(component.type)
      if (!Number.isFinite(component.x) || !Number.isFinite(component.y) || Math.abs(component.x) > 1e5 || Math.abs(component.y) > 1e5) throw new Error('A component has an invalid position.')
      if (![0, 90, 180, 270].includes(component.rotation)) throw new Error('A component has an invalid rotation.')
      if (!component.properties || typeof component.properties !== 'object') throw new Error('A component is missing its properties.')
      const reference = component.properties.reference
      if (reference) {
        if (references.has(reference)) throw new Error(`Reference ${reference} is used twice.`)
        references.add(reference)
      }
      if (component.footprint && !getComponent(component.type).footprints.includes(component.footprint)) throw new Error(`${component.type} cannot use footprint ${component.footprint}.`)
    }
    for (const wire of sheet.wires) {
      if (!wire || !Array.isArray(wire.points) || wire.points.length < 2) throw new Error('A wire is malformed.')
      if (wire.points.length > 200) throw new Error('A wire has too many points.')
      if (wire.points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) throw new Error('A wire has an invalid point.')
    }
    if (sheet.wires.length > 2000 || sheet.components.length > 400) throw new Error('The sheet exceeds the studio limits.')
  }
  return true
}

/** Human-readable BOM rows from the schematic (one row per reference). */
export function schematicBom(schematic) {
  const rows = []
  for (const sheet of schematic.sheets) for (const component of sheet.components) {
    const definition = getComponent(component.type)
    if (!definition.footprints.length) continue
    rows.push({
      reference: component.properties.reference,
      type: component.type,
      name: definition.name,
      value: component.properties.value ?? component.properties.colour ?? component.properties.module ?? '',
      footprint: component.footprint ?? definition.footprints[0] ?? '',
      sheet: sheet.name,
      datasheet: definition.datasheet,
    })
  }
  return rows.sort((a, b) => String(a.reference).localeCompare(String(b.reference), undefined, { numeric: true }))
}