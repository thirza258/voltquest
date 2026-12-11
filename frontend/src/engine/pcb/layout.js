/**
 * Two-layer (and optional four-layer) PCB layout geometry.
 *
 * Board and footprint coordinates are metres. The interface shows millimetres, but no physical
 * calculation stores user-facing units. A placement links a schematic component to a footprint;
 * the pad/net map comes from the same netlist the simulator uses, so layout, DRC and manufacturing
 * cannot disagree with the schematic.
 */

import { getComponent, getFootprint } from './library.js'
import { componentPins, uid } from './schematic.js'

export const LAYOUT_VERSION = 1
export const LAYOUT_GRID_M = 0.00001
export const DEFAULT_BOARD = Object.freeze({ widthM: 0.06, heightM: 0.04, thicknessM: 0.0016, layers: 2, cornerRadiusM: 0.002 })
export const LAYER_INFO = {
  top: { id: 'top', name: 'Top copper', short: 'F.Cu', copper: true, colour: '#b45309' },
  bottom: { id: 'bottom', name: 'Bottom copper', short: 'B.Cu', copper: true, colour: '#1d4ed8' },
  inner1: { id: 'inner1', name: 'Inner copper 1', short: 'In1.Cu', copper: true, colour: '#15803d' },
  inner2: { id: 'inner2', name: 'Inner copper 2', short: 'In2.Cu', copper: true, colour: '#7e22ce' },
  topMask: { id: 'topMask', name: 'Top solder mask', short: 'F.Mask', copper: false, colour: '#0f766e' },
  bottomMask: { id: 'bottomMask', name: 'Bottom solder mask', short: 'B.Mask', copper: false, colour: '#0e7490' },
  topSilk: { id: 'topSilk', name: 'Top silkscreen', short: 'F.SilkS', copper: false, colour: '#f8fafc' },
  bottomSilk: { id: 'bottomSilk', name: 'Bottom silkscreen', short: 'B.SilkS', copper: false, colour: '#e2e8f0' },
  outline: { id: 'outline', name: 'Board outline', short: 'Edge.Cuts', copper: false, colour: '#facc15' },
}

export const DEFAULT_RULES = Object.freeze({
  traceWidthM: 0.00025,
  minTraceWidthM: 0.0002,
  clearanceM: 0.0002,
  edgeClearanceM: 0.0003,
  viaDiameterM: 0.0006,
  viaDrillM: 0.0003,
  minDrillM: 0.0002,
  maxDrillM: 0.006,
  minAnnularRingM: 0.0001,
  silkscreenClearanceM: 0.00015,
})

export function copperLayers(layout) {
  return layout.board.layers >= 4 ? ['top', 'inner1', 'inner2', 'bottom'] : ['top', 'bottom']
}

export function layerIsCopper(id) {
  return Boolean(LAYER_INFO[id]?.copper)
}

export function createBoard(options = {}) {
  const widthM = Math.max(0.01, Number(options.widthM ?? DEFAULT_BOARD.widthM))
  const heightM = Math.max(0.01, Number(options.heightM ?? DEFAULT_BOARD.heightM))
  return {
    widthM,
    heightM,
    thicknessM: Math.max(0.0002, Number(options.thicknessM ?? DEFAULT_BOARD.thicknessM)),
    layers: [2, 4].includes(Number(options.layers)) ? Number(options.layers) : 2,
    cornerRadiusM: Math.max(0, Number(options.cornerRadiusM ?? DEFAULT_BOARD.cornerRadiusM)),
    outline: [
      { x: 0, y: 0 }, { x: widthM, y: 0 }, { x: widthM, y: heightM }, { x: 0, y: heightM },
    ],
  }
}

export function createLayout(schematic, options = {}) {
  const board = createBoard(options.board)
  return { version: LAYOUT_VERSION, board, rules: { ...DEFAULT_RULES, ...(options.rules ?? {}) }, placements: [], traces: [], vias: [], zones: [], activeLayer: 'top', visibleLayers: copperLayers({ board }) }
}

/** Assign footprints to schematic parts and keep existing placements stable. */
export function syncLayout(layout, schematic, netlist) {
  const components = schematic.sheets.flatMap((sheet) => sheet.components)
  const byComponent = new Map(layout.placements.map((placement) => [placement.componentId, placement]))
  const placements = []
  let index = 0
  for (const component of components) {
    if (!component.footprint) continue
    const existing = byComponent.get(component.id)
    if (existing) {
      const definition = getComponent(component.type)
      placements.push({ ...existing, footprintId: component.footprint ?? definition.footprints[0] ?? existing.footprintId })
      continue
    }
    const perRow = Math.max(1, Math.floor((layout.board.widthM - 0.01) / 0.012))
    const column = index % perRow, row = Math.floor(index / perRow)
    const placement = {
      id: uid('place'),
      componentId: component.id,
      footprintId: component.footprint ?? getComponent(component.type).footprints[0],
      x: 0.008 + column * 0.012,
      y: 0.008 + row * 0.012,
      rotation: 0,
      mirror: false,
      layer: 'top',
    }
    placements.push(placement)
    index += 1
  }
  return { ...layout, placements, visibleLayers: copperLayers(layout), vias: layout.vias.filter((via) => Number.isFinite(via.x)), traces: layout.traces.filter((trace) => netlist.nets.some((net) => net.name === trace.net)) }
}

export function movePlacement(layout, placementId, x, y) {
  return { ...layout, placements: layout.placements.map((placement) => placement.id === placementId ? { ...placement, x: snapLayout(x), y: snapLayout(y) } : placement) }
}

export function updatePlacement(layout, placementId, patch) {
  return { ...layout, placements: layout.placements.map((placement) => placement.id === placementId ? { ...placement, ...patch } : placement) }
}

export function setPlacementLayer(layout, placementId, layer) {
  return updatePlacement(layout, placementId, { layer: layer === 'bottom' ? 'bottom' : 'top', mirror: layer === 'bottom' })
}

export function rotatePlacement(layout, placementId, delta = 90) {
  return { ...layout, placements: layout.placements.map((placement) => placement.id === placementId ? { ...placement, rotation: ((placement.rotation + delta) % 360 + 360) % 360 } : placement) }
}

export function mirrorPlacement(layout, placementId) {
  return { ...layout, placements: layout.placements.map((placement) => placement.id === placementId ? { ...placement, layer: placement.layer === 'top' ? 'bottom' : 'top', mirror: !placement.mirror } : placement) }
}

export const snapLayout = (value) => Math.round(value / LAYOUT_GRID_M) * LAYOUT_GRID_M

export function addTrace(layout, net, layer, points, widthM = layout.rules.traceWidthM) {
  if (!copperLayers(layout).includes(layer)) throw new Error('Choose a copper layer for the trace.')
  if (!Array.isArray(points) || points.length < 2) throw new Error('A trace needs at least two points.')
  if (layout.traces.length >= 4000) throw new Error('A board holds at most 4,000 trace segments in the studio.')
  const trace = { id: uid('trace'), net, layer, widthM: Math.max(0.00005, Number(widthM)), points: points.map((point) => ({ x: snapLayout(point.x), y: snapLayout(point.y) })) }
  return { ...layout, traces: [...layout.traces, trace] }
}

export function updateTraceWidth(layout, traceId, widthM) {
  return { ...layout, traces: layout.traces.map((trace) => trace.id === traceId ? { ...trace, widthM: Math.max(0.00005, Number(widthM)) } : trace) }
}

export function removeTrace(layout, traceId) {
  return { ...layout, traces: layout.traces.filter((trace) => trace.id !== traceId) }
}

export function addVia(layout, x, y, net = null, options = {}) {
  if (layout.vias.length >= 1000) throw new Error('A board holds at most 1,000 vias in the studio.')
  const via = { id: uid('via'), x: snapLayout(x), y: snapLayout(y), diameterM: options.diameterM ?? layout.rules.viaDiameterM, drillM: options.drillM ?? layout.rules.viaDrillM, net }
  return { ...layout, vias: [...layout.vias, via] }
}

export function removeVia(layout, viaId) {
  return { ...layout, vias: layout.vias.filter((via) => via.id !== viaId) }
}

export function addZone(layout, net, layer, points) {
  if (!copperLayers(layout).includes(layer)) throw new Error('Choose a copper layer for the zone.')
  const zone = { id: uid('zone'), net, layer, points: points.map((point) => ({ x: snapLayout(point.x), y: snapLayout(point.y) })) }
  return { ...layout, zones: [...layout.zones, zone] }
}

/** Transform a footprint-local point by the placement. */
export function placementPoint(placement, point) {
  let x = point.x, y = point.y
  if (placement.mirror) x = -x
  const angle = ((placement.rotation ?? 0) % 360 + 360) % 360
  if (angle === 90) [x, y] = [-y, x]
  else if (angle === 180) [x, y] = [-x, -y]
  else if (angle === 270) [x, y] = [y, -x]
  return { x: placement.x + x, y: placement.y + y }
}

export function placementPads(placement) {
  const footprint = getFootprint(placement.footprintId)
  if (!footprint) return []
  return footprint.pads.map((pad) => {
    const point = placementPoint(placement, pad)
    return { ...pad, x: point.x, y: point.y, side: pad.drill ? 'through' : placement.layer }
  })
}

/** Pads joined to schematic pins and named nets. */
export function boardPads(layout, schematic, netlist) {
  const components = new Map(schematic.sheets.flatMap((sheet) => sheet.components).map((component) => [component.id, component]))
  const pads = []
  for (const placement of layout.placements) {
    const component = components.get(placement.componentId)
    if (!component) continue
    const pins = componentPins(component)
    for (const pad of placementPads(placement)) {
      const pin = pins.find((candidate) => String(candidate.number) === String(pad.number))
      const net = pin ? netlist.pinNets[`${component.id}:${pin.id}`] ?? null : null
      pads.push({ ...pad, componentId: component.id, reference: component.properties?.reference ?? component.id, pinId: pin?.id ?? null, pinName: pin?.name ?? null, net, placementId: placement.id })
    }
  }
  return pads
}

export function placementBounds(placement) {
  const footprint = getFootprint(placement.footprintId)
  if (!footprint) return { minX: placement.x, minY: placement.y, maxX: placement.x, maxY: placement.y, width: 0, height: 0 }
  const halfW = footprint.body.w / 2, halfH = footprint.body.h / 2
  const corners = [{ x: -halfW, y: -halfH }, { x: halfW, y: -halfH }, { x: halfW, y: halfH }, { x: -halfW, y: halfH }].map((point) => placementPoint(placement, point))
  const xs = corners.map((point) => point.x), ys = corners.map((point) => point.y)
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}

export function boardBounds(layout) {
  if (!layout.board.outline?.length) return { minX: 0, minY: 0, maxX: layout.board.widthM, maxY: layout.board.heightM, width: layout.board.widthM, height: layout.board.heightM }
  const xs = layout.board.outline.map((point) => point.x), ys = layout.board.outline.map((point) => point.y)
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}

export function pointInPolygon(point, polygon) {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i], b = polygon[j]
    if (((a.y > point.y) !== (b.y > point.y)) && (point.x < (b.x - a.x) * (point.y - a.y) / ((b.y - a.y) || 1e-15) + a.x)) inside = !inside
  }
  return inside
}

export function distancePointSegment(point, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y
  const lengthSq = dx * dx + dy * dy
  if (lengthSq === 0) return Math.hypot(point.x - a.x, point.y - a.y)
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq))
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy))
}

export function segmentsIntersectOrClose(a, b, c, d, tolerance = 0) {
  return Math.min(distancePointSegment(a, c, d), distancePointSegment(b, c, d), distancePointSegment(c, a, b), distancePointSegment(d, a, b)) <= tolerance
}

export function distanceToOutline(point, outline) {
  let minimum = Infinity
  for (let index = 0; index < outline.length; index += 1) minimum = Math.min(minimum, distancePointSegment(point, outline[index], outline[(index + 1) % outline.length]))
  return pointInPolygon(point, outline) ? minimum : -minimum
}

export function traceSegments(trace) {
  const segments = []
  for (let index = 1; index < trace.points.length; index += 1) segments.push([trace.points[index - 1], trace.points[index]])
  return segments
}

/**
 * Airwires: a nearest-neighbour tree over unrouted pads on the same net. A trace joins a pad when
 * one of its endpoints is within 0.35 mm of the pad centre. This is a teaching aid, not a router:
 * it shows what is still electrically unconnected without claiming an optimal path.
 */
export function computeAirwires(layout, schematic, netlist) {
  const pads = boardPads(layout, schematic, netlist).filter((pad) => pad.net)
  const groupsByNet = new Map()
  for (const pad of pads) {
    if (!groupsByNet.has(pad.net)) groupsByNet.set(pad.net, [])
    groupsByNet.get(pad.net).push(pad)
  }
  const airwires = []
  for (const [net, netPads] of groupsByNet) {
    if (netPads.length < 2) continue
    // Nodes: one per pad, one per trace endpoint, one per via on this net. Traces and coincident
    // endpoints are unioned, so a route split across several segments and layers still counts.
    const nodes = netPads.map((pad) => ({ x: pad.x, y: pad.y, kind: 'pad' }))
    const parent = nodes.map((_, index) => index)
    const find = (index) => { while (parent[index] !== index) { parent[index] = parent[parent[index]]; index = parent[index] } return index }
    const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra }
    const addNode = (point, kind) => { nodes.push({ ...point, kind }); parent.push(nodes.length - 1); return nodes.length - 1 }
    const netTraces = layout.traces.filter((trace) => trace.net === net)
    for (const trace of netTraces) {
      const first = addNode(trace.points[0], 'trace')
      const last = addNode(trace.points.at(-1), 'trace')
      union(first, last)
    }
    for (const via of layout.vias) if (via.net === net) addNode(via, 'via')
    // Coincident or nearly coincident endpoints and vias connect; this is how a trace changes layer.
    const tolerance = 0.00035
    for (let i = 0; i < nodes.length; i += 1) for (let j = i + 1; j < nodes.length; j += 1) {
      if (nodes[i].kind === 'pad' && nodes[j].kind === 'pad') continue
      if (Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y) <= tolerance) union(i, j)
    }
    // Pads join a route when a trace endpoint or via lands on the pad.
    for (let padIndex = 0; padIndex < netPads.length; padIndex += 1) {
      for (let nodeIndex = netPads.length; nodeIndex < nodes.length; nodeIndex += 1) if (Math.hypot(nodes[padIndex].x - nodes[nodeIndex].x, nodes[padIndex].y - nodes[nodeIndex].y) <= tolerance) union(padIndex, nodeIndex)
    }
    // Kruskal over pad pairs, skipping pairs already connected by copper.
    const pairs = []
    for (let i = 0; i < netPads.length; i += 1) for (let j = i + 1; j < netPads.length; j += 1) pairs.push({ i, j, distance: Math.hypot(netPads[i].x - netPads[j].x, netPads[i].y - netPads[j].y) })
    pairs.sort((a, b) => a.distance - b.distance)
    for (const pair of pairs) {
      if (find(pair.i) === find(pair.j)) continue
      union(pair.i, pair.j)
      airwires.push({ id: `${net}:${airwires.length}`, net, from: netPads[pair.i], to: netPads[pair.j], lengthM: pair.distance })
    }
  }
  return airwires
}

/** Net-aware pad list grouped by net; used by reports and the manufacturing BOM. */
export function connectivityReport(layout, schematic, netlist) {
  const pads = boardPads(layout, schematic, netlist)
  const byNet = new Map()
  for (const pad of pads) {
    if (!pad.net) continue
    if (!byNet.has(pad.net)) byNet.set(pad.net, [])
    byNet.get(pad.net).push(pad)
  }
  return [...byNet.entries()].map(([net, netPads]) => ({ net, pads: netPads.length, references: [...new Set(netPads.map((pad) => pad.reference))].sort() })).sort((a, b) => a.net.localeCompare(b.net))
}