/**
 * Design Rule Check for the PCB Engineering Studio.
 *
 * DRC checks the physical board against the configured rules: edge clearance, trace width, copper
 * clearance, drills, annular rings, overlapping footprints and unrouted nets. The rules are teaching
 * defaults based on common two-layer fabrication capabilities; a real fabricator's capability sheet
 * replaces them. DRC never claims a board is manufacturable by every vendor.
 */

import { getFootprint } from './library.js'
import {
  boardBounds, boardPads, computeAirwires, copperLayers, distancePointSegment, distanceToOutline,
  placementBounds, pointInPolygon, traceSegments,
} from './layout.js'
import { sortFindings } from './erc.js'

function result(severity, code, message, { explanation, recommendation, location = null, target = null, net = null }) {
  return { severity, code, category: 'DRC', message, explanation, recommendation, location, target, net }
}

const padDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

function boxesOverlap(a, b, margin = 0) {
  return a.minX - margin <= b.maxX && a.maxX + margin >= b.minX && a.minY - margin <= b.maxY && a.maxY + margin >= b.minY
}

function segmentDistance(a, b, c, d) {
  return Math.min(
    distancePointSegment(a, c, d), distancePointSegment(b, c, d),
    distancePointSegment(c, a, b), distancePointSegment(d, a, b),
  )
}

function polygonArea(points) {
  let area = 0
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index], b = points[(index + 1) % points.length]
    area += a.x * b.y - b.x * a.y
  }
  return Math.abs(area) / 2
}

/** Run DRC against the current layout and netlist. */
export function runDrc(project, netlist) {
  const layout = project.layout
  const findings = []
  if (!layout) return [result('error', 'missing_layout', 'There is no PCB layout yet.', { explanation: 'The board, footprints and traces must exist before design rules can be checked.', recommendation: 'Open the Layout tab and place the footprints.', target: { kind: 'board', id: 'layout' } })]

  const section = layout.board
  const outline = section.outline ?? []
  if (outline.length < 3) {
    findings.push(result('error', 'invalid_outline', 'The board outline needs at least three points.', { explanation: 'A board without a closed outline has no fabrication boundary.', recommendation: 'Draw a closed board outline in the Layout tab.', target: { kind: 'board', id: 'outline' } }))
    return findings
  }
  const area = polygonArea(outline)
  if (area < 0.00005) findings.push(result('warning', 'tiny_board', `The board area is only ${(area * 1e4).toFixed(2)} cm².`, { explanation: 'Very small boards are hard to fabricate and assemble with the teaching rules.', recommendation: 'Enlarge the board or verify the dimensions are in millimetres.', target: { kind: 'board', id: 'outline' } }))
  if (section.widthM > 0.5 || section.heightM > 0.5) findings.push(result('warning', 'large_board', 'The board exceeds 500 mm in one dimension.', { explanation: 'The teaching profile covers common prototype boards; large panels need a fabricator-specific quotation.', recommendation: 'Confirm panelisation and fabrication limits with the vendor.', target: { kind: 'board', id: 'outline' } }))
  if (section.thicknessM < 0.0004) findings.push(result('error', 'thin_board', 'Board thickness is below 0.4 mm.', { explanation: 'Thin boards can warp and may not fit standard assembly tooling.', recommendation: 'Use at least 0.8 mm for a two-layer teaching board, or confirm the vendor capability.', target: { kind: 'board', id: 'outline' } }))

  const rules = layout.rules
  const pads = boardPads(layout, project.schematic, netlist)

  // Placements: footprint existence, board fit, edge clearance and overlap.
  for (const placement of layout.placements) {
    const footprint = getFootprint(placement.footprintId)
    const reference = project.schematic.sheets.flatMap((sheet) => sheet.components).find((component) => component.id === placement.componentId)?.properties?.reference ?? placement.componentId
    if (!footprint) {
      findings.push(result('error', 'missing_footprint', `${reference} uses an unknown footprint.`, { explanation: 'The placement names a footprint that is not in the library.', recommendation: 'Assign a supported footprint in the Properties panel.', location: { x: placement.x, y: placement.y }, target: { kind: 'placement', id: placement.id, componentId: placement.componentId } }))
      continue
    }
    const bounds = placementBounds(placement)
    const corners = [{ x: bounds.minX, y: bounds.minY }, { x: bounds.maxX, y: bounds.minY }, { x: bounds.maxX, y: bounds.maxY }, { x: bounds.minX, y: bounds.maxY }]
    if (corners.some((corner) => !pointInPolygon(corner, outline))) {
      findings.push(result('error', 'footprint_outside_board', `${reference} extends outside the board outline.`, { explanation: 'Copper and components outside the fabrication boundary will be cut off.', recommendation: 'Move the footprint inside the board, then rerun DRC.', location: { x: placement.x, y: placement.y }, target: { kind: 'placement', id: placement.id, componentId: placement.componentId } }))
    } else {
      const edge = Math.min(...corners.map((corner) => distanceToOutline(corner, outline)))
      if (edge < rules.edgeClearanceM) findings.push(result('warning', 'footprint_edge_clearance', `${reference} is ${(edge * 1000).toFixed(2)} mm from the board edge.`, { explanation: `The configured footprint-to-edge clearance is ${(rules.edgeClearanceM * 1000).toFixed(2)} mm.`, recommendation: 'Move the footprint inward or reduce the rule only with a documented fabrication reason.', location: { x: placement.x, y: placement.y }, target: { kind: 'placement', id: placement.id, componentId: placement.componentId } }))
    }
    for (const other of layout.placements) {
      if (other.id <= placement.id) continue
      const otherBounds = placementBounds(other)
      if (!boxesOverlap(bounds, otherBounds, 0)) continue
      const overlapX = Math.min(bounds.maxX, otherBounds.maxX) - Math.max(bounds.minX, otherBounds.minX)
      const overlapY = Math.min(bounds.maxY, otherBounds.maxY) - Math.max(bounds.minY, otherBounds.minY)
      if (overlapX > 0.0001 && overlapY > 0.0001) findings.push(result('error', 'footprint_overlap', `${reference} overlaps another footprint.`, { explanation: 'Two component bodies occupy the same board area. Assembly is impossible and pads may short.', recommendation: 'Move one footprint; use the airwires as a routing guide and leave room for assembly.', location: { x: placement.x, y: placement.y }, target: { kind: 'placement', id: placement.id, componentId: placement.componentId } }))
    }
  }

  // Through-hole pads: drill and annular-ring checks.
  for (const pad of pads) {
    if (pad.drill == null) continue
    if (pad.drill < rules.minDrillM || pad.drill > rules.maxDrillM) findings.push(result('error', 'pad_drill', `${pad.reference} pad ${pad.number} drill is ${(pad.drill * 1000).toFixed(2)} mm.`, { explanation: `The teaching drill range is ${(rules.minDrillM * 1000).toFixed(2)}–${(rules.maxDrillM * 1000).toFixed(2)} mm.`, recommendation: 'Choose a standard drill size and confirm it with the fabricator.', location: { x: pad.x, y: pad.y }, target: { kind: 'pad', id: `${pad.componentId}:${pad.number}`, componentId: pad.componentId } }))
    const ring = (Math.min(pad.w, pad.h) - pad.drill) / 2
    if (ring < rules.minAnnularRingM) findings.push(result('error', 'annular_ring', `${pad.reference} pad ${pad.number} has only ${(ring * 1000).toFixed(2)} mm annular ring.`, { explanation: `The configured minimum annular ring is ${(rules.minAnnularRingM * 1000).toFixed(2)} mm. Thin rings can break during drilling.`, recommendation: 'Use a larger pad or a smaller drill.', location: { x: pad.x, y: pad.y }, target: { kind: 'pad', id: `${pad.componentId}:${pad.number}`, componentId: pad.componentId } }))
  }

  // Pad-to-pad copper clearance on the same side (different nets only).
  for (let i = 0; i < pads.length; i += 1) for (let j = i + 1; j < pads.length; j += 1) {
    const a = pads[i], b = pads[j]
    if (!a.net || !b.net || a.net === b.net) continue
    if (a.side !== b.side && a.side !== 'through' && b.side !== 'through') continue
    const gap = padDistance(a, b) - Math.max(a.w, a.h) / 2 - Math.max(b.w, b.h) / 2
    if (gap < rules.clearanceM) findings.push(result('error', 'pad_clearance', `Pads ${a.reference}.${a.number} and ${b.reference}.${b.number} are ${(Math.max(0, gap) * 1000).toFixed(2)} mm apart.`, { explanation: `Different nets need at least ${(rules.clearanceM * 1000).toFixed(2)} mm copper clearance.`, recommendation: 'Move a footprint or use a smaller pad; then reroute the affected traces.', location: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, target: { kind: 'pad', id: `${a.componentId}:${a.number}`, componentId: a.componentId }, net: a.net }))
  }

  const segments = []
  for (const trace of layout.traces) {
    const width = trace.widthM
    if (width < rules.minTraceWidthM) findings.push(result('error', 'trace_width', `Trace on ${trace.net} is ${(width * 1000).toFixed(3)} mm wide.`, { explanation: `The minimum trace width is ${(rules.minTraceWidthM * 1000).toFixed(3)} mm. Thin traces increase resistance and can fail etching.`, recommendation: 'Widen the trace or reduce the current; use a width calculation for power nets.', location: trace.points[0], target: { kind: 'trace', id: trace.id }, net: trace.net }))
    if (width > 0.005) findings.push(result('warning', 'wide_trace', `Trace on ${trace.net} is ${(width * 1000).toFixed(2)} mm wide.`, { explanation: 'Wide traces are valid for power, but they need more routing space and can make soldering difficult.', recommendation: 'Confirm the width is intentional and that clearance to neighbours still passes.', location: trace.points[0], target: { kind: 'trace', id: trace.id }, net: trace.net }))
    for (const point of trace.points) {
      if (!pointInPolygon(point, outline)) findings.push(result('error', 'trace_outside_board', `Trace on ${trace.net} leaves the board.`, { explanation: 'Copper outside the outline is removed during fabrication, so the connection will not exist.', recommendation: 'Move the trace inside the outline and reroute to the pads.', location: point, target: { kind: 'trace', id: trace.id }, net: trace.net }))
      else if (distanceToOutline(point, outline) < rules.edgeClearanceM) findings.push(result('error', 'trace_edge_clearance', `Trace on ${trace.net} is too close to the board edge.`, { explanation: `The edge clearance is ${(rules.edgeClearanceM * 1000).toFixed(2)} mm; copper closer than this can be exposed by routing.`, recommendation: 'Move the trace inward.', location: point, target: { kind: 'trace', id: trace.id }, net: trace.net }))
    }
    for (const [a, b] of traceSegments(trace)) {
      if (a.x === b.x && a.y === b.y) continue
      segments.push({ trace, a, b, layer: trace.layer, minX: Math.min(a.x, b.x) - width / 2, maxX: Math.max(a.x, b.x) + width / 2, minY: Math.min(a.y, b.y) - width / 2, maxY: Math.max(a.y, b.y) + width / 2 })
    }
  }
  for (let i = 0; i < segments.length; i += 1) for (let j = i + 1; j < segments.length; j += 1) {
    const a = segments[i], b = segments[j]
    if (a.layer !== b.layer || a.trace.net === b.trace.net) continue
    if (!boxesOverlap(a, b, rules.clearanceM)) continue
    const gap = segmentDistance(a.a, a.b, b.a, b.b) - a.trace.widthM / 2 - b.trace.widthM / 2
    if (gap < rules.clearanceM) {
      const location = { x: (a.a.x + b.a.x) / 2, y: (a.a.y + b.a.y) / 2 }
      findings.push(result('error', 'trace_clearance', `Traces on ${a.trace.net} and ${b.trace.net} are ${(Math.max(0, gap) * 1000).toFixed(2)} mm apart.`, { explanation: `Different nets need ${(rules.clearanceM * 1000).toFixed(2)} mm copper clearance on the same layer.`, recommendation: 'Move one trace to another layer, reroute around the obstacle, or reduce the width if the current allows.', location, target: { kind: 'trace', id: a.trace.id }, net: a.trace.net }))
    }
  }

  // Vias: size, board fit and clearance to traces/other vias.
  for (const via of layout.vias) {
    if (via.drillM < rules.minDrillM || via.drillM > rules.maxDrillM) findings.push(result('error', 'via_drill', `Via drill is ${(via.drillM * 1000).toFixed(2)} mm.`, { explanation: `The teaching drill range is ${(rules.minDrillM * 1000).toFixed(2)}–${(rules.maxDrillM * 1000).toFixed(2)} mm.`, recommendation: 'Choose a standard via drill and confirm it with the fabricator.', location: via, target: { kind: 'via', id: via.id } }))
    const ring = (via.diameterM - via.drillM) / 2
    if (ring < rules.minAnnularRingM) findings.push(result('error', 'via_annular_ring', `Via annular ring is ${(ring * 1000).toFixed(2)} mm.`, { explanation: `The minimum annular ring is ${(rules.minAnnularRingM * 1000).toFixed(2)} mm.`, recommendation: 'Increase the via diameter or reduce the drill.', location: via, target: { kind: 'via', id: via.id } }))
    if (via.diameterM <= via.drillM) findings.push(result('error', 'via_size', 'Via diameter must exceed its drill.', { explanation: 'A via with no copper ring cannot connect the layers.', recommendation: 'Set a diameter at least the drill plus two annular rings.', location: via, target: { kind: 'via', id: via.id } }))
    if (!pointInPolygon(via, outline)) findings.push(result('error', 'via_outside_board', 'Via is outside the board outline.', { explanation: 'A hole outside the outline is not fabricated.', recommendation: 'Move the via inside the board.', location: via, target: { kind: 'via', id: via.id } }))
    else if (distanceToOutline(via, outline) < rules.edgeClearanceM) findings.push(result('error', 'via_edge_clearance', 'Via is too close to the board edge.', { explanation: `The edge clearance is ${(rules.edgeClearanceM * 1000).toFixed(2)} mm.`, recommendation: 'Move the via inward.', location: via, target: { kind: 'via', id: via.id } }))
    for (const segment of segments) {
      if (segment.trace.net === via.net) continue
      const gap = distancePointSegment(via, segment.a, segment.b) - segment.trace.widthM / 2 - via.diameterM / 2
      if (gap < rules.clearanceM) findings.push(result('error', 'via_trace_clearance', `Via is ${(Math.max(0, gap) * 1000).toFixed(2)} mm from a trace on ${segment.trace.net}.`, { explanation: `Different nets need ${(rules.clearanceM * 1000).toFixed(2)} mm clearance.`, recommendation: 'Move the via or reroute the trace.', location: via, target: { kind: 'via', id: via.id }, net: via.net }))
    }
    for (const other of layout.vias) {
      if (other.id <= via.id) continue
      const gap = Math.hypot(via.x - other.x, via.y - other.y) - via.diameterM / 2 - other.diameterM / 2
      if (via.net !== other.net && gap < rules.clearanceM) findings.push(result('error', 'via_via_clearance', `Vias are ${(Math.max(0, gap) * 1000).toFixed(2)} mm apart.`, { explanation: `Different nets need ${(rules.clearanceM * 1000).toFixed(2)} mm clearance.`, recommendation: 'Separate the vias.', location: via, target: { kind: 'via', id: via.id } }))
    }
  }

  // Zones: at least check that the polygon is inside the board and has area.
  for (const zone of layout.zones ?? []) {
    if (!copperLayers(layout).includes(zone.layer)) findings.push(result('error', 'zone_layer', `Zone uses an unknown copper layer ${zone.layer}.`, { explanation: 'Copper must be placed on a layer that the stack-up contains.', recommendation: 'Choose a copper layer from the layer list.', target: { kind: 'zone', id: zone.id }, net: zone.net }))
    if (zone.points.length < 3 || polygonArea(zone.points) < 1e-8) findings.push(result('error', 'zone_area', 'Zone has no usable area.', { explanation: 'A copper zone needs a closed polygon.', recommendation: 'Draw a larger closed polygon.', target: { kind: 'zone', id: zone.id }, net: zone.net }))
    if (zone.points.some((point) => !pointInPolygon(point, outline))) findings.push(result('warning', 'zone_clipped', 'Zone crosses the board outline.', { explanation: 'Most tools clip copper to the board edge, but the result can differ from the drawn polygon.', recommendation: 'Keep the zone polygon inside the outline or confirm the clipping result.', target: { kind: 'zone', id: zone.id }, net: zone.net }))
  }

  if ((layout.zones ?? []).length) findings.push(result('info', 'zone_fill_not_verified', 'Copper zones are exported as drawn polygons; automatic clearance fill is not simulated.', { explanation: 'A real EDA tool pours copper around pads and traces with a clearance and thermal relief. The studio draws the zone polygon only, so pad-to-zone clearance and island removal must be checked in a full CAD tool.', recommendation: 'Use a full PCB CAD tool for production pour settings and inspect the filled result before fabrication.', target: { kind: 'board', id: 'zones' } }))

  // Unrouted connections: one finding per net, with the actual pad count.
  const airwires = computeAirwires(layout, project.schematic, netlist)
  const byNet = new Map()
  for (const airwire of airwires) {
    if (!byNet.has(airwire.net)) byNet.set(airwire.net, [])
    byNet.get(airwire.net).push(airwire)
  }
  for (const [net, wires] of byNet) findings.push(result('error', 'unrouted_net', `${net} still has ${wires.length} unrouted airwire${wires.length === 1 ? '' : 's'}.`, { explanation: 'A net is not fully connected by copper. Airwires show the remaining logical connections.', recommendation: 'Route each airwire on a copper layer, or add vias to change layer.', location: wires[0].from, target: { kind: 'net', id: net }, net }))

  // Board bounds and a location for every finding.
  const bounds = boardBounds(layout)
  for (const finding of findings) if (!finding.location) finding.location = { x: bounds.minX + bounds.width / 2, y: bounds.minY + bounds.height / 2 }
  return sortFindings(findings)
}

export function drcSummary(findings) {
  return { errors: findings.filter((item) => item.severity === 'error').length, warnings: findings.filter((item) => item.severity === 'warning').length, info: findings.filter((item) => item.severity === 'info').length, total: findings.length }
}

/** Combined validation used by the UI, the assessment engine and the manufacturing gate. */
export function validateDesign(project, netlist, ercFindings, drcFindings) {
  const errors = [...ercFindings, ...drcFindings].filter((finding) => finding.severity === 'error')
  return {
    status: errors.length ? 'failed' : 'passed',
    errors: errors.length,
    warnings: [...ercFindings, ...drcFindings].filter((finding) => finding.severity === 'warning').length,
    erc: ercFindings.length,
    drc: drcFindings.length,
    checkedAt: new Date().toISOString(),
    note: errors.length ? 'Fix every error before treating the design as fabrication-ready.' : 'All configured teaching rules pass. This is not a manufacturer acceptance or a hardware certification.',
  }
}