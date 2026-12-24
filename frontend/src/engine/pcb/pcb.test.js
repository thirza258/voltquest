import { describe, expect, it } from 'vitest'
import { COMPONENT_LIST, getFootprint } from './library.js'
import { addComponent, addLabel, addWire, componentPins, createSchematic, pinPosition } from './schematic.js'
import { buildNetlist, netlistToSpice } from './netlist.js'
import { runAc, runMonteCarlo, runOperatingPoint, runTransient, spectrum, responseMetrics } from './simulate.js'
import { runErc } from './erc.js'
import { addTrace, addVia, boardPads, createLayout, movePlacement, syncLayout } from './layout.js'
import { runDrc } from './drc.js'
import { checkManufacturingOutputs, manufacturingPackage } from './manufacturing.js'
import { addExperiment, checkpoint, createPcbProject, importPcbProject, exportPcbProject, restoreCheckpoint, submissionSnapshot, validatePcbProject } from './project.js'
import { applyProposal, explainCircuit, reviewDesign } from './assistant.js'

const pair = (kind, a, b, extra = {}) => ({ id: `${kind}_${a}_${b}`, reference: `${kind}${a}${b}`, kind, nodes: [a, b], ...extra })

function dividerNetlist() {
  return { ground: 'GND', nets: [], elements: [pair('V', 'VIN', 'GND', { dc: 12, waveform: 'dc', acMag: 1 }), pair('R', 'VIN', 'OUT', { value: 10000 }), pair('R', 'OUT', 'GND', { value: 4700 })] }
}

function rcNetlist() {
  return { ground: 'GND', nets: [], elements: [pair('V', 'VIN', 'GND', { dc: 0, amplitude: 5, waveform: 'step', frequency: 1, duty: 0.5, rise: 1e-6, acMag: 1 }), pair('R', 'VIN', 'OUT', { value: 1000 }), pair('C', 'OUT', 'GND', { value: 100e-9 })] }
}

describe('PCB component library', () => {
  it('has unique types with symbol pins and compatible footprints', () => {
    expect(new Set(COMPONENT_LIST.map((component) => component.type)).size).toBe(COMPONENT_LIST.length)
    for (const component of COMPONENT_LIST) {
      expect(component.pins.length).toBeGreaterThan(0)
      expect(component.datasheet).toBeTruthy()
      expect(component.symbol.shapes.length || component.symbol.pins.length).toBeGreaterThan(0)
      for (const footprintId of component.footprints) {
        const footprint = getFootprint(footprintId)
        expect(footprint, `${component.type} footprint ${footprintId}`).toBeTruthy()
        const padNumbers = new Set(footprint.pads.map((pad) => String(pad.number)))
        for (const pin of component.pins) expect(padNumbers.has(String(pin.number)), `${component.type} pin ${pin.number} → ${footprintId}`).toBe(true)
      }
    }
  })

  it('defines a model or an explicit unsupported reason for every part', () => {
    for (const component of COMPONENT_LIST) {
      expect(['supported', 'behavioral', 'none']).toContain(component.simulation.status)
      if (component.simulation.status === 'none') expect(component.simulation.note.length).toBeGreaterThan(10)
      expect(component.simulation.model).toBeTruthy()
    }
  })
})

describe('schematic and netlist', () => {
  it('builds the starter LED nets with labels and joined ground symbols', () => {
    const project = createPcbProject({ name: 'LED' })
    const netlist = buildNetlist(project.schematic)
    const names = netlist.nets.map((net) => net.name)
    expect(names).toContain('GND')
    expect(names).toContain('LED_A')
    expect(netlist.ground).toBe('GND')
    const ground = netlist.nets.find((net) => net.name === 'GND')
    expect(ground.pins.map((pin) => `${pin.reference}.${pin.pinId}`)).toEqual(expect.arrayContaining(['V1.-', 'D1.2', 'GND1.1', 'GND2.1']))
    const ledA = netlist.nets.find((net) => net.name === 'LED_A')
    expect(ledA.pins.map((pin) => `${pin.reference}.${pin.pinId}`).sort()).toEqual(['D1.1', 'R1.2'])
    expect(netlist.elements.map((element) => element.reference).sort()).toEqual(['D1', 'R1', 'V1'])
  })

  it('connects a T junction and keeps a crossing without a junction separate', () => {
    let schematic = createSchematic()
    const sheetId = schematic.sheets[0].id
    schematic = addWire(schematic, sheetId, [{ x: 25.4, y: 20.32 }, { x: 25.4, y: 30.48 }]).schematic
    schematic = addWire(schematic, sheetId, [{ x: 20.32, y: 25.4 }, { x: 33.02, y: 25.4 }]).schematic
    schematic = addLabel(schematic, sheetId, 'A', 25.4, 22.86)
    schematic = addLabel(schematic, sheetId, 'B', 30.48, 25.4)
    // Without a junction the crossing wires are separate, so the two labels do not conflict.
    expect(buildNetlist(schematic).errors.some((error) => error.code === 'net_name_conflict')).toBe(false)
    // A junction at the crossing deliberately joins them; two labels with different names then
    // describe the same copper and ERC must say so rather than choose one silently.
    schematic = { ...schematic, sheets: schematic.sheets.map((sheet) => ({ ...sheet, junctions: [{ id: 'j1', x: 25.4, y: 25.4 }] })) }
    expect(buildNetlist(schematic).errors.some((error) => error.code === 'net_name_conflict')).toBe(true)
  })

  it('flags a net-name conflict instead of silently picking one', () => {
    let schematic = createSchematic()
    const sheetId = schematic.sheets[0].id
    schematic = addComponent(schematic, sheetId, 'resistor', { x: 25.4, y: 25.4, properties: { reference: 'R1' } }).schematic
    schematic = addWire(schematic, sheetId, [{ x: 20.32, y: 25.4 }, { x: 30.48, y: 25.4 }]).schematic
    schematic = addLabel(schematic, sheetId, 'A', 25.4, 25.4)
    schematic = addLabel(schematic, sheetId, 'B', 30.48, 25.4)
    const netlist = buildNetlist(schematic)
    expect(netlist.errors.some((error) => error.code === 'net_name_conflict')).toBe(true)
  })

  it('maps component pins through rotation and mirroring', () => {
    const schematic = createSchematic()
    const { component } = addComponent(schematic, schematic.sheets[0].id, 'resistor', { x: 25.4, y: 25.4, rotation: 90 })
    const pins = componentPins(component)
    expect(pins[0].x).toBeCloseTo(25.4)
    expect(pins[0].y).toBeCloseTo(20.32)
    expect(pinPosition(component, '2').y).toBeCloseTo(30.48)
  })

  it('exports a SPICE deck with the ground node as 0', () => {
    const netlist = buildNetlist(createPcbProject({ name: 'LED' }).schematic)
    const deck = netlistToSpice(netlist)
    expect(deck).toContain('* VoltQuest PCB Engineering Studio netlist')
    expect(deck).toContain(' 0 ')
  })
})

describe('circuit simulation', () => {
  it('solves a divider at the expected operating point', () => {
    const result = runOperatingPoint(dividerNetlist())
    expect(result.nets.OUT).toBeCloseTo(12 * 4700 / 14700, 6)
    expect(result.nets.VIN).toBeCloseTo(12, 9)
  })

  it('integrates an RC step to 63.2% after one time constant', () => {
    const result = runTransient(rcNetlist(), { dt: 1e-6, stopTime: 500e-6 })
    const index = result.time.findIndex((time) => time >= 100e-6)
    expect(result.time[index]).toBeCloseTo(100e-6, 5)
    expect(result.nets.OUT[index]).toBeGreaterThan(3.14)
    expect(result.nets.OUT[index]).toBeLessThan(3.20)
    expect(result.nets.OUT.at(-1)).toBeGreaterThan(4.9)
  })

  it('shows the RC low-pass corner and phase in an AC sweep', () => {
    const result = runAc(rcNetlist(), { startHz: 10, stopHz: 100000, pointsPerDecade: 20 })
    const corner = result.frequencies.findIndex((frequency) => frequency >= 1591.5)
    expect(result.frequencies[corner]).toBeLessThan(1800)
    expect(result.nets.OUT.mag[corner]).toBeGreaterThan(0.6)
    expect(result.nets.OUT.mag[corner]).toBeLessThan(0.8)
    expect(result.nets.OUT.phase[corner]).toBeLessThan(-35)
    expect(result.nets.OUT.mag[0]).toBeGreaterThan(0.95)
  })

  it('solves a diode clipper and an LED at a sane current', () => {
    const diode = { ground: 'GND', nets: [], elements: [pair('V', 'VIN', 'GND', { dc: 5, waveform: 'dc' }), pair('R', 'VIN', 'A', { value: 1000 }), { id: 'd', reference: 'D1', kind: 'D', nodes: ['A', 'GND'], isA: 2.52e-9, n: 1.752, rsOhm: 0.568 }] }
    const result = runOperatingPoint(diode)
    expect(result.nets.A).toBeGreaterThan(0.55)
    expect(result.nets.A).toBeLessThan(0.75)
    expect(result.elements.D1.current).toBeGreaterThan(0.003)
    expect(result.elements.D1.current).toBeLessThan(0.006)
    const project = createPcbProject({ name: 'LED' })
    const led = runOperatingPoint(buildNetlist(project.schematic))
    expect(led.elements.D1.current).toBeGreaterThan(0.001)
    expect(led.elements.D1.current).toBeLessThan(0.02)
  })

  it('amplifies with an inverting op-amp and reports the rail limit', () => {
    const opamp = {
      ground: 'GND', nets: [], elements: [
        pair('V', 'VIN', 'GND', { dc: 0, waveform: 'dc', acMag: 1 }),
        pair('R', 'VIN', 'SUM', { value: 1000 }),
        pair('R', 'SUM', 'OUT', { value: 10000 }),
        { id: 'u1', reference: 'U1', kind: 'OPAMP', nodes: ['OUT', 'GND', 'SUM'], gain: 1e5, vcc: 15, vee: -15, outputA: 0.04 },
      ],
    }
    const result = runAc(opamp, { startHz: 100, stopHz: 100, pointsPerDecade: 1 })
    expect(result.nets.OUT.mag[0]).toBeGreaterThan(9.5)
    expect(result.nets.OUT.mag[0]).toBeLessThan(10.5)
    expect(Math.abs(result.nets.OUT.phase[0])).toBeGreaterThan(175)
  })

  it('switches a BJT and a MOSFET', () => {
    const bjt = {
      ground: 'GND', nets: [], elements: [
        pair('V', 'VCC', 'GND', { dc: 5, waveform: 'dc' }),
        pair('R', 'VCC', 'C', { value: 470 }),
        pair('R', 'VCC', 'B', { value: 470000 }),
        { id: 'q1', reference: 'Q1', kind: 'Q', nodes: ['C', 'B', 'GND'], isA: 6.7e-15, bf: 200, br: 5, earlyV: 75 },
      ],
    }
    const q = runOperatingPoint(bjt)
    expect(q.elements.Q1.current).toBeGreaterThan(0.001)
    expect(q.nets.C).toBeGreaterThan(1)
    expect(q.nets.C).toBeLessThan(4.9)
    const mos = {
      ground: 'GND', nets: [], elements: [
        pair('V', 'VDD', 'GND', { dc: 5, waveform: 'dc' }),
        pair('V', 'VG', 'GND', { dc: 5, waveform: 'dc' }),
        pair('R', 'VDD', 'D', { value: 10 }),
        { id: 'm1', reference: 'M1', kind: 'M', nodes: ['D', 'VG', 'GND'], vth: 2.1, k: 0.15, lambda: 0.01 },
      ],
    }
    const m = runOperatingPoint(mos)
    expect(m.elements.M1.current).toBeGreaterThan(0.05)
    expect(m.nets.D).toBeLessThan(4.9)
  })

  it('finds a 1 kHz tone with the FFT', () => {
    const netlist = { ground: 'GND', nets: [], elements: [pair('V', 'VIN', 'GND', { dc: 0, amplitude: 1, frequency: 1000, waveform: 'sine' }), pair('R', 'VIN', 'OUT', { value: 1000 }), pair('C', 'OUT', 'GND', { value: 1e-7 })] }
    const result = runTransient(netlist, { dt: 10e-6, stopTime: 0.01 })
    const fft = spectrum(result, 'OUT', { maxPoints: 1024 })
    const peak = fft.magnitudes.indexOf(Math.max(...fft.magnitudes))
    expect(fft.frequencies[peak]).toBeGreaterThan(900)
    expect(fft.frequencies[peak]).toBeLessThan(1100)
  })

  it('is reproducible with a seed and perturbs passives in Monte Carlo', () => {
    const netlist = dividerNetlist()
    const a = runMonteCarlo(netlist, { runs: 12, seed: 7 })
    const b = runMonteCarlo(netlist, { runs: 12, seed: 7 })
    expect(a.summary.OUT).toEqual(b.summary.OUT)
    const c = runMonteCarlo(netlist, { runs: 12, seed: 8 })
    expect(c.summary.OUT.mean).not.toBe(a.summary.OUT.mean)
    expect(a.summary.OUT.stdDev).toBeGreaterThan(0)
  })

  it('injects a short and reports the changed node', () => {
    const result = runOperatingPoint(dividerNetlist(), { faults: [{ kind: 'short', netA: 'OUT', netB: 'GND' }] })
    expect(Math.abs(result.nets.OUT)).toBeLessThan(0.01)
  })

  it('discharges a battery over time', () => {
    const netlist = { ground: 'GND', nets: [], elements: [{ id: 'b1', reference: 'BT1', kind: 'BAT', nodes: ['VBAT', 'GND'], cells: 2, capacityAh: 0.5, nominalV: 7.4, internalOhm: 0.1, soc: 1 }, pair('R', 'VBAT', 'GND', { value: 10 })] }
    const result = runTransient(netlist, { dt: 0.01, stopTime: 5 })
    expect(result.elements.BT1.soc[0]).toBeCloseTo(1, 3)
    expect(result.elements.BT1.soc.at(-1)).toBeLessThan(0.999)
    expect(result.elements.BT1.current[0]).toBeGreaterThan(0.5)
  })

  it('computes response metrics for a step', () => {
    const time = [0, 1, 2, 3, 4, 5]
    const signal = [0, 0.5, 1.2, 1.05, 1, 1]
    const metrics = responseMetrics(time, signal, 1)
    expect(metrics.overshoot).toBeCloseTo(20, 5)
    expect(metrics.riseTime).toBeCloseTo(1, 5)
    expect(metrics.settlingTime).toBe(4)
  })
})

describe('ERC and DRC', () => {
  it('reports unconnected pins, output conflicts and power conflicts', () => {
    let schematic = createSchematic()
    const sheetId = schematic.sheets[0].id
    const add = (type, x, y, reference) => { const result = addComponent(schematic, sheetId, type, { x, y, properties: { reference } }); schematic = result.schematic; return result.component }
    add('resistor', 25.4, 25.4, 'R1')
    add('resistor', 25.4, 50.8, 'R2')
    add('vsource', 50.8, 25.4, 'V1')
    add('vsource', 76.2, 25.4, 'V2')
    const project = { schematic, layout: createLayout(schematic) }
    const netlist = buildNetlist(schematic)
    const findings = runErc(project, netlist)
    expect(findings.some((finding) => finding.code === 'unconnected_pin')).toBe(true)
    // Two ideal sources share no net here, so the conflict rules are exercised by joining them.
    schematic = addWire(schematic, sheetId, [{ x: 50.8, y: 17.78 }, { x: 76.2, y: 17.78 }]).schematic
    const joined = buildNetlist(schematic)
    expect(runErc({ schematic, layout: createLayout(schematic) }, joined).some((finding) => finding.code === 'power_output_conflict')).toBe(true)
  })

  it('passes ERC on the routed starter except for intentional teaching info', () => {
    const project = createPcbProject({ name: 'LED' })
    const netlist = buildNetlist(project.schematic)
    const findings = runErc(project, netlist)
    expect(findings.filter((finding) => finding.severity === 'error')).toHaveLength(0)
  })

  it('finds a narrow trace, an edge violation, an overlap and unrouted nets', () => {
    const project = createPcbProject({ name: 'DRC' })
    const netlist = buildNetlist(project.schematic)
    let layout = syncLayout(project.layout, project.schematic, netlist)
    const first = layout.placements[0], second = layout.placements[1]
    layout = movePlacement(layout, second.id, first.x, first.y)
    layout = addTrace(layout, netlist.nets.find((net) => net.name !== 'GND').name, 'top', [{ x: -0.001, y: -0.001 }, { x: 0.005, y: 0.005 }], 0.00005)
    layout = addVia(layout, 0.030, 0.020, 'GND', { diameterM: 0.0003, drillM: 0.00028 })
    const findings = runDrc({ ...project, layout }, netlist)
    expect(findings.some((finding) => finding.code === 'footprint_overlap')).toBe(true)
    expect(findings.some((finding) => finding.code === 'trace_width')).toBe(true)
    expect(findings.some((finding) => finding.code === 'trace_outside_board')).toBe(true)
    expect(findings.some((finding) => finding.code === 'via_annular_ring' || finding.code === 'via_size')).toBe(true)
    expect(findings.some((finding) => finding.code === 'unrouted_net')).toBe(true)
  })

  it('maps pads to the same nets as the schematic', () => {
    const project = createPcbProject({ name: 'Pads' })
    const netlist = buildNetlist(project.schematic)
    const pads = boardPads(project.layout, project.schematic, netlist)
    expect(pads.filter((pad) => pad.net === 'LED_A').length).toBe(2)
    expect(pads.some((pad) => pad.reference === 'R1' && pad.net === 'GND')).toBe(false)
  })
})

describe('footprint heights', () => {
  it('are stored in metres: every part is between 0.5 mm and 30 mm tall', () => {
    for (const component of COMPONENT_LIST) for (const id of component.footprints) {
      const { heightM } = getFootprint(id)
      expect(heightM, id).toBeGreaterThanOrEqual(0.0005)
      expect(heightM, id).toBeLessThanOrEqual(0.03)
    }
  })
})

describe('manufacturing', () => {
  it('generates format-checkable Gerber, Excellon, BOM, pick-and-place, netlist, PDF and 3D outputs', () => {
    const project = createPcbProject({ name: 'Export' })
    const netlist = buildNetlist(project.schematic)
    const packageFiles = manufacturingPackage(project, netlist, { erc: runErc(project, netlist), drc: runDrc(project, netlist) })
    const check = checkManufacturingOutputs(packageFiles)
    expect(check).toEqual({ ok: true, problems: [] })
    expect(packageFiles.files.some((file) => file.name.endsWith('-F_Cu.gbr') || file.name.endsWith('-top.gbr'))).toBe(true)
    expect(packageFiles.manifest.disclaimer).toContain('not claimed')
  })
})

describe('project lifecycle and assessment support', () => {
  it('creates, validates, exports, imports and checkpoints a project', () => {
    let project = createPcbProject({ name: 'Lifecycle', courseId: 'pcb-basics' })
    validatePcbProject(project)
    const imported = importPcbProject(exportPcbProject(project))
    expect(imported.name).toBe('Lifecycle')
    project = checkpoint(project, 'Before edits')
    const changed = { ...project, name: 'After edits' }
    const restored = restoreCheckpoint(changed, project.history[0].id)
    expect(restored.name).toBe('Lifecycle')
    expect(project.history).toHaveLength(1)
  })

  it('stores deterministic experiments and freezes submissions', () => {
    let project = createPcbProject({ name: 'Evidence' })
    const netlist = buildNetlist(project.schematic)
    const result = runOperatingPoint(netlist)
    project = addExperiment(project, { seed: 42, type: 'op', inputs: { temperatureC: 27 }, summary: result.nets, result: { nets: result.nets } })
    expect(project.experiments).toHaveLength(1)
    expect(project.experiments[0].seed).toBe(42)
    const snapshot = submissionSnapshot(project, netlist, { erc: runErc(project, netlist), drc: [] })
    expect(snapshot.kind).toBe('pcb-submission')
    expect(snapshot.project.netlist).toBeUndefined()
    expect(snapshot.netlist.nets.length).toBe(netlist.nets.length)
  })

  it('explains the circuit and proposes a reviewable change without applying it silently', () => {
    const project = createPcbProject({ name: 'Review' })
    const netlist = buildNetlist(project.schematic)
    const erc = runErc(project, netlist), drc = runDrc(project, netlist)
    const explanation = explainCircuit(project, netlist, runOperatingPoint(netlist))
    expect(explanation).toContain('DC operating point')
    expect(explanation).toContain('not a fabricator')
    const findings = reviewDesign(project, netlist, { erc, drc, simulation: null })
    expect(findings.length).toBeGreaterThan(0)
    const proposal = findings.find((finding) => finding.proposal)?.proposal
    expect(proposal).toBeTruthy()
    const applied = applyProposal(project, proposal)
    if (proposal.kind === 'run_analysis') expect(applied).toBe(project)
    else expect(applied).not.toBe(project)
    const changed = applyProposal(project, { kind: 'set_property', componentId: reviewDesign(project, netlist, { erc, drc }).length ? project.schematic.sheets[0].components[1].id : '', key: 'value', value: 470 })
    expect(changed.layout).toBe(project.layout)
    expect(project.schematic.sheets[0].components[1].properties.value).toBe(330)
  })
})