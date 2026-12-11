/**
 * Grounded design review for the PCB studio.
 *
 * This module produces evidence-based findings and *proposals*. It never changes a schematic,
 * footprint or trace by itself: every proposal is returned as data, the interface shows Approve and
 * Reject, and only an approved proposal is applied with applyProposal(). The context builder also
 * supplies the optional live tutor with the same facts, so the assistant cannot invent project
 * state. The deterministic review works without a network or an AI provider.
 */

import { getComponent } from './library.js'
import { addComponent, addLabel, addWire } from './schematic.js'
import { addVia, updateTraceWidth } from './layout.js'

function componentList(project) {
  return project.schematic.sheets.flatMap((sheet) => sheet.components.map((component) => ({ component, sheet })))
}

function netsOf(component, netlist) {
  return getComponent(component.type).pins.map((pin) => ({ pin, net: netlist.pinNets[`${component.id}:${pin.id}`] ?? null }))
}

/** Compact, explicit project snapshot for the optional live tutor (never account data). */
export function assistantContext(project, netlist, { erc = [], drc = [], simulation = null } = {}) {
  const components = componentList(project).map(({ component }) => ({
    reference: component.properties?.reference,
    type: component.type,
    footprint: component.footprint,
    properties: Object.fromEntries(Object.entries(component.properties ?? {}).filter(([key]) => key !== 'datasheet')),
  }))
  return {
    mode: 'sandbox',
    title: `PCB Engineering Studio — ${project.name}`.slice(0, 200),
    board: {
      id: 'pcb',
      name: 'VoltQuest PCB Engineering Studio',
      family: 'pcb-teaching',
      notes: 'Browser MNA teaching solver, not ngspice and not a fabrication certification. SI units internally; layout shown in millimetres.',
    },
    code: '',
    circuit: {
      kind: 'pcb',
      schemaVersion: project.schemaVersion,
      components: components.slice(0, 120),
      totalComponents: components.length,
      nets: netlist.nets.slice(0, 120).map((net) => ({ name: net.name, ground: net.ground, power: net.power, pins: net.pins.map((pin) => `${pin.reference}.${pin.pinId}`) })),
      board: { widthMm: project.layout.board.widthM * 1000, heightMm: project.layout.board.heightM * 1000, layers: project.layout.board.layers, thicknessMm: project.layout.board.thicknessM * 1000 },
      placements: project.layout.placements.slice(0, 120).map((placement) => ({ reference: componentList(project).find(({ component }) => component.id === placement.componentId)?.component.properties?.reference, footprint: placement.footprintId, xMm: placement.x * 1000, yMm: placement.y * 1000, layer: placement.layer, rotation: placement.rotation })),
      traces: project.layout.traces.slice(0, 160).map((trace) => ({ net: trace.net, layer: trace.layer, widthMm: trace.widthM * 1000, points: trace.points.length })),
      vias: project.layout.vias.length,
    },
    selection: [],
    simulation: {
      analysis: simulation?.type ?? null,
      result: simulation?.summary ?? null,
      erc: erc.slice(0, 20).map((finding) => ({ severity: finding.severity, code: finding.code, message: finding.message })),
      drc: drc.slice(0, 20).map((finding) => ({ severity: finding.severity, code: finding.code, message: finding.message })),
      simulationLimits: 'DC, transient, AC, FFT, Monte Carlo, temperature and battery discharge in the browser. No switching-converter internals, semiconductor charge storage, thermal network or noise analysis.',
    },
    lesson: null,
    truncated: [],
  }
}

function decouplingProposal(project, netlist) {
  const groundNet = netlist.ground
  if (!groundNet) return null
  const powerNet = netlist.nets.find((net) => net.power && !net.ground)?.name
  if (!powerNet) return null
  const active = componentList(project).filter(({ component }) => ['opamp', 'timer555', 'logic_nand', 'esp32_module', 'arduino_nano', 'regulator'].includes(component.type))
  if (!active.length) return null
  const hasDecoupling = componentList(project).some(({ component }) => component.type === 'capacitor' && netsOf(component, netlist).some(({ net }) => net === powerNet) && netsOf(component, netlist).some(({ net }) => net === groundNet))
  if (hasDecoupling) return null
  const anchor = active[0].component
  const x = anchor.x + 10.16, y = anchor.y + 7.62
  return {
    kind: 'add_component',
    type: 'capacitor',
    x, y,
    properties: { reference: nextReference(project, 'C'), value: 1e-7, voltageV: 16, tolerance: 0.1 },
    wires: [
      { points: [{ x, y: y - 5.08 }, { x: x + 2.54, y: y - 5.08 }] },
      { points: [{ x, y: y + 5.08 }, { x: x + 2.54, y: y + 5.08 }] },
    ],
    labels: [{ name: powerNet, x: x + 2.54, y: y - 5.08 }, { name: groundNet, x: x + 2.54, y: y + 5.08 }],
    note: `Add a 100 nF decoupling capacitor between ${powerNet} and ${groundNet} next to ${anchor.properties?.reference ?? 'the active device'}.`,
  }
}

function nextReference(project, prefix) {
  const used = new Set(componentList(project).map(({ component }) => component.properties?.reference))
  let index = 1
  while (used.has(`${prefix}${index}`)) index += 1
  return `${prefix}${index}`
}

/** Deterministic review. Returns findings with evidence and optional reviewable proposals. */
export function reviewDesign(project, netlist, { erc = [], drc = [], simulation = null } = {}) {
  const findings = []
  const add = (id, severity, title, detail, extra = {}) => findings.push({ id, severity, title, detail, evidence: extra.evidence ?? null, proposal: extra.proposal ?? null, requiresApproval: Boolean(extra.proposal) })

  for (const finding of [...erc, ...drc].filter((item) => item.severity === 'error').slice(0, 10)) {
    add(`violation-${finding.code}-${findings.length}`, 'error', finding.message, finding.explanation, {
      evidence: { category: finding.category, code: finding.code, target: finding.target },
      proposal: finding.code === 'trace_width' && finding.target?.kind === 'trace' ? { kind: 'set_trace_width', traceId: finding.target.id, widthM: 0.0005, note: 'Widen this trace to 0.5 mm, a common teaching width for a few hundred milliamps.' } : null,
    })
  }

  const decoupling = decouplingProposal(project, netlist)
  if (decoupling) add('decoupling', 'warning', 'Add local decoupling', 'Active devices need a short, low-inductance path from their supply pin to ground. A 100 nF capacitor placed next to each supply pin is the usual starting point; it supplies transient current that the regulator cannot deliver quickly.', { evidence: { powerNet: netlist.nets.find((net) => net.power && !net.ground)?.name, activeDevices: componentList(project).filter(({ component }) => ['opamp', 'timer555', 'logic_nand', 'esp32_module', 'arduino_nano', 'regulator'].includes(component.type)).map(({ component }) => component.properties?.reference) }, proposal: decoupling })

  for (const { component } of componentList(project)) {
    if (component.type === 'led') {
      const nets = netsOf(component, netlist)
      const anode = nets.find(({ pin }) => pin.id === '1')?.net
      const cathode = nets.find(({ pin }) => pin.id === '2')?.net
      const current = simulation?.type === 'op' ? simulation.elements?.[component.properties?.reference ?? component.id]?.current : null
      if (anode && netlist.nets.find((net) => net.name === anode)?.power && (!current || current > 0.03)) {
        add(`led-current-${component.id}`, 'warning', `${component.properties?.reference ?? 'LED'} may be over-driven`, `The LED sits on a power net without a verified series resistor${Number.isFinite(current) ? `; the last operating point reports ${(current * 1000).toFixed(1)} mA` : ''}. A red LED is usually kept near 5–15 mA.`, { evidence: { anode, cathode, currentA: current }, proposal: null })
      }
    }
    if (component.type === 'resistor') {
      const power = simulation?.type === 'op' ? simulation.elements?.[component.properties?.reference ?? component.id]?.power : null
      const rating = Number(component.properties?.powerW)
      if (Number.isFinite(power) && Number.isFinite(rating) && Math.abs(power) > rating * 0.8) {
        const next = [0.1, 0.25, 0.5, 1, 2].find((value) => value > Math.abs(power) * 1.5) ?? 2
        add(`resistor-power-${component.id}`, 'warning', `${component.properties?.reference ?? 'Resistor'} is near its power rating`, `The operating point reports ${Math.abs(power).toFixed(3)} W in a ${rating} W part. Keep margin for tolerance and ambient temperature.`, { evidence: { powerW: power, ratingW: rating }, proposal: { kind: 'set_property', componentId: component.id, key: 'powerW', value: next, note: `Raise the rating to ${next} W, or increase the resistance / reduce the voltage across it.` } })
      }
    }
    if (component.type === 'capacitor') {
      const voltage = simulation?.type === 'op' ? Math.abs(simulation.elements?.[component.properties?.reference ?? component.id]?.voltage ?? 0) : 0
      const rating = Number(component.properties?.voltageV)
      if (voltage > rating * 0.8 && rating > 0) add(`capacitor-voltage-${component.id}`, 'warning', `${component.properties?.reference ?? 'Capacitor'} voltage margin is thin`, `The last operating point reports ${voltage.toFixed(2)} V across a ${rating} V part. Ceramic capacitors lose capacitance as they approach their rating.`, { evidence: { voltage, rating }, proposal: { kind: 'set_property', componentId: component.id, key: 'voltageV', value: Math.ceil(voltage * 2 / 5) * 5 || 10, note: 'Choose at least twice the expected DC voltage, and check the dielectric voltage coefficient.' } })
    }
  }

  if (!netlist.nets.some((net) => net.ground)) add('ground', 'error', 'No ground reference', 'Every simulation needs one 0 V reference, and every PCB needs a defined return path.', { evidence: { nets: netlist.nets.length } })
  if (!netlist.elements.some((element) => ['V', 'BAT'].includes(element.kind))) add('source', 'info', 'No supply source', 'The schematic has no voltage source or battery. A passive network can still be analysed, but its absolute voltages are all zero.', { evidence: { elements: netlist.elements.length } })

  for (const component of componentList(project).map(({ component }) => component)) {
    const definition = getComponent(component.type)
    if (definition.simulation.status === 'none' && !findings.some((finding) => finding.id === `unsupported-${component.id}`)) add(`unsupported-${component.id}`, 'info', `${component.properties?.reference ?? component.type} is connectivity-only`, definition.simulation.note ?? 'This component is not simulated by the teaching solver.', { evidence: { type: component.type } })
  }

  if (!simulation) add('run-simulation', 'info', 'Run an operating point', 'ERC says the wires are logically connected; it does not prove the voltages and currents are safe. Run DC, then transient if the circuit changes over time.', { evidence: { erc: erc.length, drc: drc.length }, proposal: { kind: 'run_analysis', analysis: 'op', note: 'Run DC operating point and inspect every node voltage and element power.' } })

  return findings
}

/** Apply one approved proposal. Returns a new project; never mutates the input. */
export function applyProposal(project, proposal) {
  if (!proposal || typeof proposal !== 'object') throw new Error('No proposal to apply.')
  if (proposal.kind === 'run_analysis') return project
  if (proposal.kind === 'set_property') {
    const sheets = project.schematic.sheets.map((sheet) => ({ ...sheet, components: sheet.components.map((component) => component.id === proposal.componentId ? { ...component, properties: { ...component.properties, [proposal.key]: proposal.value } } : component) }))
    return { ...project, schematic: { ...project.schematic, sheets }, updatedAt: new Date().toISOString() }
  }
  if (proposal.kind === 'set_trace_width') {
    return { ...project, layout: updateTraceWidth(project.layout, proposal.traceId, proposal.widthM), updatedAt: new Date().toISOString() }
  }
  if (proposal.kind === 'add_via') {
    return { ...project, layout: addVia(project.layout, proposal.x, proposal.y, proposal.net, proposal), updatedAt: new Date().toISOString() }
  }
  if (proposal.kind === 'add_component') {
    const sheetId = project.schematic.sheets[0].id
    let result = addComponent(project.schematic, sheetId, proposal.type, { x: proposal.x, y: proposal.y, properties: proposal.properties })
    let schematic = result.schematic
    for (const wire of proposal.wires ?? []) schematic = addWire(schematic, sheetId, wire.points).schematic
    for (const label of proposal.labels ?? []) schematic = addLabel(schematic, sheetId, label.name, label.x, label.y)
    return { ...project, schematic, updatedAt: new Date().toISOString() }
  }
  throw new Error(`Unknown proposal kind: ${proposal.kind}`)
}

/** A grounded, human-readable explanation built only from the supplied project data. */
export function explainCircuit(project, netlist, simulation = null) {
  const components = componentList(project)
  const lines = []
  lines.push(`${project.name} has ${components.length} schematic components on ${project.schematic.sheets.length} sheet${project.schematic.sheets.length === 1 ? '' : 's'}, ${netlist.nets.length} nets, and ${project.layout.placements.length} placed footprints on a ${(project.layout.board.widthM * 1000).toFixed(1)} × ${(project.layout.board.heightM * 1000).toFixed(1)} mm, ${project.layout.board.layers}-layer board.`)
  const sources = netlist.elements.filter((element) => element.kind === 'V' || element.kind === 'BAT')
  if (sources.length) lines.push(`Supplies: ${sources.map((element) => element.reference).join(', ')}. Ground is ${netlist.ground ?? 'not defined'}.`)
  else lines.push('There is no independent supply, so all absolute node voltages will be zero.')
  if (simulation?.type === 'op') {
    const nodes = Object.entries(simulation.nets ?? {}).filter(([name]) => name !== netlist.ground).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 8)
    if (nodes.length) lines.push(`DC operating point: ${nodes.map(([name, value]) => `${name} = ${value.toFixed(3)} V`).join(', ')}.`)
    const power = Object.entries(simulation.elements ?? {}).filter(([, entry]) => Math.abs(entry.power ?? 0) > 0.01).sort((a, b) => Math.abs(b[1].power) - Math.abs(a[1].power)).slice(0, 6)
    if (power.length) lines.push(`Largest element powers: ${power.map(([id, entry]) => `${id} ${Math.abs(entry.power).toFixed(3)} W`).join(', ')}.`)
  } else if (simulation?.type === 'ac') lines.push(`AC sweep: ${simulation.frequencies.length} points from ${simulation.frequencies[0].toFixed(1)} Hz to ${simulation.frequencies.at(-1).toFixed(0)} Hz.`)
  else if (simulation?.type === 'tran') lines.push(`Transient run: ${simulation.time.length} stored samples over ${(simulation.time.at(-1) * 1000).toFixed(2)} ms.`)
  lines.push('ERC checks connectivity and pin types; DRC checks the physical board. Neither proves a circuit is safe, and DRC passing is not a fabricator’s DFM acceptance.')
  return lines.join('\n\n')
}