/**
 * Manufacturing and documentation exports.
 *
 * The exporters consume the same validated layout and netlist as DRC. They produce format-level
 * Gerber RS-274X, Excellon drill, BOM CSV, pick-and-place CSV, a SPICE-style netlist, a small PDF
 * document and a JSON 3D model. A passing DRC is a teaching-rule check, not a fabricator's DFM
 * acceptance; every manifest says so.
 */

import { getComponent, getFootprint } from './library.js'
import { boardBounds, boardPads, copperLayers, placementBounds } from './layout.js'
import { netlistToSpice } from './netlist.js'
import { ercSummary } from './erc.js'
import { drcSummary } from './drc.js'

const mm = (metres) => metres * 1000
const gerberCoord = (metres) => Math.round(mm(metres) * 1e6)
const gerberX = (value) => `X${gerberCoord(value)}`
const gerberY = (value) => `Y${gerberCoord(value)}`
const csv = (value) => {
  const text = String(value ?? '')
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}
const titleCase = (value) => String(value).replace(/(^|[_\s-])([a-z])/g, (_, lead, letter) => `${lead}${letter.toUpperCase()}`)

function gerberHeader(functionName) {
  return [
    '%TF.GenerationSoftware,VoltQuest,PCBStudio,1.0*%',
    `%TF.FileFunction,${functionName}*%`,
    '%FSLAX46Y46*%',
    '%MOMM*%',
    'G04 VoltQuest PCB Engineering Studio*',
  ].join('\n') + '\n'
}

function padAperture(pad, expansion = 0) {
  const w = pad.w + expansion, h = pad.h + expansion
  if (pad.shape === 'circle') return `C,${mm(w).toFixed(6)}`
  return `R,${mm(w).toFixed(6)}X${mm(h).toFixed(6)}`
}

function apertureTable(entries) {
  const unique = [...new Set(entries.map((entry) => entry.definition))]
  const codes = new Map(unique.map((definition, index) => [definition, 10 + index]))
  return { codes, text: unique.map((definition) => `%ADD${codes.get(definition)}${definition}*%`).join('\n') }
}

/** Gerber RS-274X for one fabrication layer. */
export function gerberForLayer(project, netlist, layer) {
  const layout = project.layout
  const outline = layout.board.outline
  const pads = boardPads(layout, project.schematic, netlist)
  const isCopper = copperLayers(layout).includes(layer)
  const entries = []
  if (isCopper) {
    for (const trace of layout.traces.filter((item) => item.layer === layer)) entries.push({ kind: 'trace', definition: `C,${mm(trace.widthM).toFixed(6)}`, trace })
    for (const pad of pads) if (pad.side === 'through' || pad.side === layer) entries.push({ kind: 'pad', definition: padAperture(pad), pad })
    for (const via of layout.vias) entries.push({ kind: 'via', definition: `C,${mm(via.diameterM).toFixed(6)}`, via })
    for (const zone of (layout.zones ?? []).filter((item) => item.layer === layer)) entries.push({ kind: 'zone', definition: 'C,0.000000', zone })
  } else if (layer === 'topMask' || layer === 'bottomMask') {
    for (const pad of pads) if (pad.side === 'through' || pad.side === layer.replace('Mask', '')) entries.push({ kind: 'pad', definition: padAperture(pad, 0.00005), pad })
  } else if (layer === 'topSilk' || layer === 'bottomSilk') {
    for (const placement of layout.placements) {
      const footprint = getFootprint(placement.footprintId)
      if (!footprint) continue
      const side = layer.replace('Silk', '')
      if (placement.layer !== side && !footprint.pads.some((pad) => pad.drill)) continue
      entries.push({ kind: 'body', definition: 'C,0.00015', placement, footprint })
    }
  }
  const table = apertureTable(entries.filter((entry) => entry.definition !== 'C,0.000000'))
  const lines = [gerberHeader(isCopper ? `Copper,${layer},VoltQuest` : `${titleCase(layer)},VoltQuest`)]
  if (layer === 'outline') {
    lines.push('%ADD10C,0.000100*%')
    lines.push('D10*')
    lines.push(`${gerberX(outline[0].x)}${gerberY(outline[0].y)}D02*`)
    for (const point of outline.slice(1)) lines.push(`${gerberX(point.x)}${gerberY(point.y)}D01*`)
    lines.push(`${gerberX(outline[0].x)}${gerberY(outline[0].y)}D01*`)
    lines.push('M02*')
    return lines.join('\n') + '\n'
  }
  if (!table.text) lines.push('%ADD10C,0.000100*%')
  else lines.push(table.text)
  lines.push('G01*')
  for (const entry of entries) {
    if (entry.kind === 'trace') {
      const code = table.codes.get(entry.definition) ?? 10
      lines.push(`D${code}*`)
      lines.push(`${gerberX(entry.trace.points[0].x)}${gerberY(entry.trace.points[0].y)}D02*`)
      for (const point of entry.trace.points.slice(1)) lines.push(`${gerberX(point.x)}${gerberY(point.y)}D01*`)
    } else if (entry.kind === 'pad') {
      const code = table.codes.get(entry.definition) ?? 10
      lines.push(`D${code}*`)
      lines.push(`${gerberX(entry.pad.x)}${gerberY(entry.pad.y)}D03*`)
    } else if (entry.kind === 'via') {
      const code = table.codes.get(entry.definition) ?? 10
      lines.push(`D${code}*`)
      lines.push(`${gerberX(entry.via.x)}${gerberY(entry.via.y)}D03*`)
    } else if (entry.kind === 'body') {
      const bounds = placementBounds(entry.placement)
      const code = table.codes.get(entry.definition) ?? 10
      lines.push(`D${code}*`)
      lines.push(`${gerberX(bounds.minX)}${gerberY(bounds.minY)}D02*`)
      lines.push(`${gerberX(bounds.maxX)}${gerberY(bounds.minY)}D01*`)
      lines.push(`${gerberX(bounds.maxX)}${gerberY(bounds.maxY)}D01*`)
      lines.push(`${gerberX(bounds.minX)}${gerberY(bounds.maxY)}D01*`)
      lines.push(`${gerberX(bounds.minX)}${gerberY(bounds.minY)}D01*`)
    } else if (entry.kind === 'zone' && entry.zone.points.length >= 3) {
      lines.push('G36*')
      lines.push(`${gerberX(entry.zone.points[0].x)}${gerberY(entry.zone.points[0].y)}D02*`)
      for (const point of entry.zone.points.slice(1)) lines.push(`${gerberX(point.x)}${gerberY(point.y)}D01*`)
      lines.push(`${gerberX(entry.zone.points[0].x)}${gerberY(entry.zone.points[0].y)}D01*`)
      lines.push('G37*')
    }
  }
  lines.push('M02*')
  return lines.join('\n') + '\n'
}

/** Excellon drill file for through-hole pads and vias. */
export function excellonForBoard(project, netlist) {
  const layout = project.layout
  const holes = []
  for (const pad of boardPads(layout, project.schematic, netlist)) if (pad.drill) holes.push({ x: pad.x, y: pad.y, drill: pad.drill, kind: 'pad', reference: `${pad.reference}.${pad.number}` })
  for (const via of layout.vias) holes.push({ x: via.x, y: via.y, drill: via.drillM, kind: 'via', reference: via.id })
  const tools = [...new Set(holes.map((hole) => hole.drill))].sort((a, b) => a - b)
  const lines = ['M48', '; VoltQuest PCB Engineering Studio drill file', 'METRIC,TZ', 'FMAT,2']
  tools.forEach((drill, index) => lines.push(`T${index + 1}C${mm(drill).toFixed(3)}`))
  lines.push('%', 'G90', 'G05')
  tools.forEach((drill, index) => {
    lines.push(`T${index + 1}`)
    for (const hole of holes.filter((item) => item.drill === drill)) lines.push(`X${mm(hole.x).toFixed(3)}Y${mm(hole.y).toFixed(3)}`)
  })
  lines.push('T0', 'M30')
  return lines.join('\n') + '\n'
}

export function bomRows(project) {
  const layout = project.layout
  const components = new Map(project.schematic.sheets.flatMap((sheet) => sheet.components).map((component) => [component.id, component]))
  const placements = new Map(layout.placements.map((placement) => [placement.componentId, placement]))
  const rows = []
  for (const component of components.values()) {
    if (!component.footprint) continue
    const placement = placements.get(component.id) ?? null
    rows.push({
      reference: component.properties?.reference ?? component.id,
      value: component.properties?.value ?? component.properties?.module ?? component.properties?.colour ?? '',
      footprint: component.footprint,
      type: component.type,
      datasheet: component.properties?.datasheet ?? getComponent(component.type).datasheet ?? '',
      layer: placement?.layer ?? '',
      sheet: project.schematic.sheets.find((sheet) => sheet.components.includes(component))?.name ?? '',
    })
  }
  return rows.sort((a, b) => String(a.reference).localeCompare(String(b.reference), undefined, { numeric: true }))
}

export function bomCsv(project) {
  const header = ['Reference', 'Value', 'Footprint', 'Type', 'Layer', 'Sheet', 'Datasheet']
  const rows = bomRows(project).map((row) => [row.reference, row.value, row.footprint, row.type, row.layer, row.sheet, row.datasheet])
  return [header, ...rows].map((row) => row.map(csv).join(',')).join('\n') + '\n'
}

/** Pick-and-place: mid-point of the placement body in millimetres, rotation in degrees. */
export function pickAndPlaceCsv(project) {
  const header = ['Reference', 'Mid X (mm)', 'Mid Y (mm)', 'Layer', 'Rotation', 'Footprint']
  const components = new Map(project.schematic.sheets.flatMap((sheet) => sheet.components).map((component) => [component.id, component]))
  const rows = project.layout.placements.map((placement) => {
    const bounds = placementBounds(placement)
    return [
      components.get(placement.componentId)?.properties?.reference ?? placement.componentId,
      mm((bounds.minX + bounds.maxX) / 2).toFixed(3),
      mm((bounds.minY + bounds.maxY) / 2).toFixed(3),
      placement.layer,
      String(placement.rotation ?? 0),
      placement.footprintId,
    ]
  })
  return [header, ...rows].map((row) => row.map(csv).join(',')).join('\n') + '\n'
}

export function netlistFile(project, netlist) {
  const header = [
    '# VoltQuest PCB Engineering Studio netlist',
    `# Project: ${project.name}`,
    `# Generated: ${new Date().toISOString()}`,
    `# Ground: ${netlist.ground ?? 'none'}`,
    '',
    '# Nets',
    ...netlist.nets.map((net) => `${net.name}: ${net.pins.map((pin) => `${pin.reference}.${pin.pinName ?? pin.pinId}`).join(' ')}`),
    '',
    '# SPICE deck',
    netlistToSpice(netlist),
  ]
  return header.join('\n')
}

// ---------------------------------------------------------------------------------------------
// Minimal PDF writer. It uses only built-in Helvetica and simple vector operators, so the output is
// a real PDF 1.4 file without a dependency; it is documentation, not a printable manufacturing layer.

function pdfEscape(text) {
  return String(text).replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)').replace(/[^\x20-\x7E]/g, '?')
}

export function layoutPdf(project, netlist, findings = {}) {
  const bounds = boardBounds(project.layout)
  const scale = Math.min(460 / Math.max(1, mm(bounds.width)), 460 / Math.max(1, mm(bounds.height)))
  const originX = 70, originY = 310
  const x = (value) => originX + mm(value - bounds.minX) * scale
  const y = (value) => originY + mm(bounds.height - (value - bounds.minY)) * scale
  const content = []
  content.push('0.5 w')
  content.push(`0.1 0.1 0.1 RG`)
  const outline = project.layout.board.outline
  content.push(`${x(outline[0].x).toFixed(2)} ${y(outline[0].y).toFixed(2)} m`)
  for (const point of outline.slice(1)) content.push(`${x(point.x).toFixed(2)} ${y(point.y).toFixed(2)} l`)
  content.push('h S')
  for (const trace of project.layout.traces) {
    content.push(`${trace.layer === 'top' ? '0.70 0.32 0.04' : '0.12 0.29 0.70'} RG`)
    content.push('0.8 w')
    content.push(`${x(trace.points[0].x).toFixed(2)} ${y(trace.points[0].y).toFixed(2)} m`)
    for (const point of trace.points.slice(1)) content.push(`${x(point.x).toFixed(2)} ${y(point.y).toFixed(2)} l`)
    content.push('S')
  }
  for (const pad of boardPads(project.layout, project.schematic, netlist)) {
    content.push('0.1 0.1 0.1 RG')
    const w = Math.max(1.5, mm(pad.w) * scale), h = Math.max(1.5, mm(pad.h) * scale)
    content.push(`${x(pad.x).toFixed(2)} ${y(pad.y).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`)
  }
  const components = new Map(project.schematic.sheets.flatMap((sheet) => sheet.components).map((component) => [component.id, component]))
  for (const placement of project.layout.placements) {
    const reference = components.get(placement.componentId)?.properties?.reference ?? ''
    content.push('0.1 0.1 0.1 rg')
    content.push(`BT /F1 7 Tf ${(x(placement.x) + 2).toFixed(2)} ${(y(placement.y) - 2).toFixed(2)} Td (${pdfEscape(reference)}) Tj ET`)
  }
  const erc = ercSummary(findings.erc ?? [])
  const drc = drcSummary(findings.drc ?? [])
  const lines = [
    `VoltQuest PCB Engineering Studio — ${project.name}`,
    `Board: ${mm(bounds.width).toFixed(1)} × ${mm(bounds.height).toFixed(1)} mm, ${project.layout.board.layers}-layer, ${mm(project.layout.board.thicknessM).toFixed(2)} mm thick`,
    `Components: ${project.layout.placements.length} · Nets: ${netlist.nets.length} · Traces: ${project.layout.traces.length} · Vias: ${project.layout.vias.length}`,
    `ERC: ${erc.errors} errors, ${erc.warnings} warnings · DRC: ${drc.errors} errors, ${drc.warnings} warnings`,
    'Validation is against VoltQuest teaching rules, not a fabricator DFM acceptance.',
  ]
  const text = ['BT', '/F1 14 Tf 50 800 Td', `(${pdfEscape(lines[0])}) Tj`, '/F1 9 Tf 0 -22 Td']
  for (const line of lines.slice(1)) text.push(`(${pdfEscape(line)}) Tj 0 -14 Td`)
  text.push('ET')
  const stream = [...text, ...content].join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${BufferByteLength(stream)} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((object, index) => {
    offsets.push(pdf.length)
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return pdf
}

function BufferByteLength(text) { return new TextEncoder().encode(text).length }

export function threedModel(project, netlist) {
  const bounds = boardBounds(project.layout)
  const components = new Map(project.schematic.sheets.flatMap((sheet) => sheet.components).map((component) => [component.id, component]))
  const pads = boardPads(project.layout, project.schematic, netlist)
  return {
    version: 1,
    board: { widthM: bounds.width, heightM: bounds.height, thicknessM: project.layout.board.thicknessM, layers: project.layout.board.layers, outline: project.layout.board.outline.map((point) => ({ x: point.x - bounds.minX, y: point.y - bounds.minY })) },
    components: project.layout.placements.map((placement) => {
      const footprint = getFootprint(placement.footprintId)
      const component = components.get(placement.componentId)
      const box = placementBounds(placement)
      return {
        id: placement.id,
        reference: component?.properties?.reference ?? placement.componentId,
        type: component?.type ?? 'unknown',
        footprint: placement.footprintId,
        xM: (box.minX + box.maxX) / 2 - bounds.minX,
        yM: (box.minY + box.maxY) / 2 - bounds.minY,
        widthM: box.width,
        heightM: box.height,
        componentHeightM: footprint?.heightM ?? 0.001,
        rotation: placement.rotation ?? 0,
        layer: placement.layer,
      }
    }),
    pads: pads.map((pad) => ({ xM: pad.x - bounds.minX, yM: pad.y - bounds.minY, wM: pad.w, hM: pad.h, drillM: pad.drill, net: pad.net, reference: pad.reference, number: pad.number, side: pad.side })),
    note: 'Illustrative mechanical preview; not a STEP model or an enclosure-fit guarantee.',
  }
}

/** All fabrication/documentation files plus a manifest. */
export function manufacturingPackage(project, netlist, findings = {}) {
  const files = []
  for (const layer of copperLayers(project.layout)) files.push({ name: `${project.id}-${layer}.gbr`, mime: 'text/plain', content: gerberForLayer(project, netlist, layer) })
  files.push({ name: `${project.id}-outline.gbr`, mime: 'text/plain', content: gerberForLayer(project, netlist, 'outline') })
  files.push({ name: `${project.id}-top-mask.gbr`, mime: 'text/plain', content: gerberForLayer(project, netlist, 'topMask') })
  files.push({ name: `${project.id}-bottom-mask.gbr`, mime: 'text/plain', content: gerberForLayer(project, netlist, 'bottomMask') })
  files.push({ name: `${project.id}-top-silk.gbr`, mime: 'text/plain', content: gerberForLayer(project, netlist, 'topSilk') })
  files.push({ name: `${project.id}-bottom-silk.gbr`, mime: 'text/plain', content: gerberForLayer(project, netlist, 'bottomSilk') })
  files.push({ name: `${project.id}.drl`, mime: 'text/plain', content: excellonForBoard(project, netlist) })
  files.push({ name: `${project.id}-bom.csv`, mime: 'text/csv', content: bomCsv(project) })
  files.push({ name: `${project.id}-pick-and-place.csv`, mime: 'text/csv', content: pickAndPlaceCsv(project) })
  files.push({ name: `${project.id}.net`, mime: 'text/plain', content: netlistFile(project, netlist) })
  files.push({ name: `${project.id}.pdf`, mime: 'application/pdf', content: layoutPdf(project, netlist, findings) })
  files.push({ name: `${project.id}-3d.json`, mime: 'application/json', content: JSON.stringify(threedModel(project, netlist), null, 2) })
  const erc = ercSummary(findings.erc ?? [])
  const drc = drcSummary(findings.drc ?? [])
  const manifest = {
    projectId: project.id,
    projectName: project.name,
    generatedAt: new Date().toISOString(),
    files: files.map((file) => ({ name: file.name, mime: file.mime, bytes: new TextEncoder().encode(file.content).length })),
    validation: { erc, drc, status: erc.errors + drc.errors === 0 ? 'passed teaching rules' : 'failed teaching rules' },
    disclaimer: 'Outputs are generated from the current project state. Format-level validity is checked; manufacturer-specific DFM acceptance and electrical certification are not claimed.',
  }
  files.push({ name: `${project.id}-manifest.json`, mime: 'application/json', content: JSON.stringify(manifest, null, 2) })
  return { files, manifest }
}

/** Format-level checks used by tests and the Manufacturing panel. */
export function checkManufacturingOutputs(pkg) {
  const problems = []
  const find = (suffix) => pkg.files.find((file) => file.name.endsWith(suffix))
  const gerbers = pkg.files.filter((file) => file.name.endsWith('.gbr'))
  if (!gerbers.length) problems.push('No Gerber files were generated.')
  for (const file of gerbers) {
    if (!file.content.includes('%FSLAX46Y46*%')) problems.push(`${file.name} lacks the 4.6 coordinate format.`)
    if (!file.content.includes('%MOMM*%')) problems.push(`${file.name} does not declare millimetres.`)
    if (!file.content.trimEnd().endsWith('M02*')) problems.push(`${file.name} does not end with M02*.`)
  }
  const drill = find('.drl')
  if (!drill?.content.includes('M48')) problems.push('Drill file lacks an M48 header.')
  if (!drill?.content.includes('M30')) problems.push('Drill file lacks an M30 terminator.')
  const bom = find('-bom.csv')
  if (!bom?.content.startsWith('Reference,')) problems.push('BOM lacks the expected header.')
  const pick = find('-pick-and-place.csv')
  if (!pick?.content.startsWith('Reference,')) problems.push('Pick-and-place file lacks the expected header.')
  const pdf = find('.pdf')
  if (!pdf?.content.startsWith('%PDF-1.4') || !pdf?.content.includes('%%EOF')) problems.push('PDF documentation is malformed.')
  const model = find('-3d.json')
  try { if (!model || !Array.isArray(JSON.parse(model.content).components)) problems.push('3D model JSON is malformed.') } catch { problems.push('3D model JSON is malformed.') }
  return { ok: problems.length === 0, problems }
}