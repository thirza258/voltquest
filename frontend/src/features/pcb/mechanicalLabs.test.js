// Replays the studio lab of every mechanical PCB course (21 to 36) in the real engine. Each case names
// the phrases it takes from the course, so editing a value in the text or in the engine fails here.
import { describe, expect, it } from 'vitest'
import content from '@content/pcb-engineering.json'
import { addComponent, addLabel, componentPins, createSchematic } from '../../engine/pcb/schematic.js'
import { buildNetlist } from '../../engine/pcb/netlist.js'
import { runErc } from '../../engine/pcb/erc.js'
import { runAc, runMonteCarlo, runOperatingPoint, runTransient } from '../../engine/pcb/simulate.js'
import { createLayout, syncLayout } from '../../engine/pcb/layout.js'
import { threedModel } from '../../engine/pcb/manufacturing.js'

const mechanical = content.courses.filter(course => course.order > 20)
const byId = Object.fromEntries(mechanical.map(course => [course.id, course]))

/** Fails unless the steps, or the expected result, contain every phrase. */
function quotes(id, { steps = [], expected = [] }) {
  const course = byId[id], stepText = course.steps.join('\n')
  for (const phrase of steps) expect(stepText, `${id} steps`).toContain(phrase)
  for (const phrase of expected) expect(course.expected, `${id} expected result`).toContain(phrase)
}

/** Each part: [type, reference, net of pin 1 (or +), net of pin 2 (or −), properties]. */
function circuit(parts, ercAllowed = []) {
  let schematic = createSchematic()
  const sheet = schematic.sheets[0].id
  parts.forEach(([type, reference, first, second, properties], index) => {
    const added = addComponent(schematic, sheet, type, { x: 50.8, y: 25.4 + index * 25.4, properties: { reference, ...properties } })
    schematic = added.schematic
    const pins = componentPins(added.component)
    ;[first, second].forEach((net, pin) => { schematic = addLabel(schematic, sheet, net, pins[pin].x, pins[pin].y) })
  })
  const netlist = buildNetlist(schematic)
  const findings = runErc({ schematic }, netlist).filter(finding => finding.severity === 'error' || finding.severity === 'warning').map(finding => finding.message)
  expect(findings.filter(message => !ercAllowed.some(pattern => pattern.test(message)))).toEqual([])
  return netlist
}
const JOINED_SOURCES = [/joins \d power outputs/]
const R = (reference, a, b, value, extra) => ['resistor', reference, a, b, { value, ...extra }]
const C = (reference, a, b, value) => ['capacitor', reference, a, b, { value }]
const L = (reference, a, b, value) => ['inductor', reference, a, b, { value }]
const V = (reference, a, b, properties) => ['vsource', reference, a, b, { waveform: 'dc', ...properties }]
const I = (reference, a, b, properties) => ['isource', reference, a, b, { waveform: 'dc', ...properties }]
const failed = (netlist, reference) => [{ kind: 'component', elementId: netlist.elements.find(element => element.reference === reference).componentId }]
const last = values => values.at(-1)
const peak = values => Math.max(...values)

describe('mechanical PCB courses', () => {
  it('has 8 Advanced and 8 Expert courses, each with a calculator and a known lab kind', () => {
    expect(mechanical.map(course => course.order)).toEqual(Array.from({ length: 16 }, (_, index) => index + 21))
    expect(mechanical.map(course => course.difficulty)).toEqual([...Array(8).fill('Advanced'), ...Array(8).fill('Expert')])
    for (const course of mechanical) {
      expect(course.code, course.id).toMatch(/^"""/)
      expect(course.codeExt).toBe('py')
      expect(['circuit', 'board', 'calculator']).toContain(course.studioLab)
    }
    expect(mechanical.filter(course => course.studioLab === 'calculator').map(course => course.id))
      .toEqual(['pcb-mech-warpage', 'pcb-mech-flex', 'pcb-mech-reliability'])
  })

  it('21: shares the thermal mismatch between barrel and laminate', () => {
    quotes('pcb-mech-materials', { steps: ['5.28 V', '0.673 Ω', '0.165 Ω'], expected: ['6.3 A'] })
    const result = runOperatingPoint(circuit([V('V1', 'GAP', 'GND', { dc: 5.28 }), R('R1', 'GAP', 'MID', 0.673), R('R2', 'MID', 'GND', 0.165)]))
    expect(result.elements.R1.current).toBeCloseTo(6.3, 1)
  })

  it('22: splits the press force by support stiffness, before and after a support is lost', () => {
    quotes('pcb-mech-stiffness', { steps: ['60 A', 'R1 = 5 mΩ', 'R2 = 5 mΩ', 'R3 = 10 mΩ', 'component failure on R1'], expected: ['120 mV', '24 A, 24 A and 12 A', '200 mV', '40 A and 20 A'] })
    const netlist = circuit([I('I1', 'GND', 'PLATE', { dc: 60 }), R('R1', 'PLATE', 'GND', 0.005), R('R2', 'PLATE', 'GND', 0.005), R('R3', 'PLATE', 'GND', 0.01)])
    const healthy = runOperatingPoint(netlist)
    expect(healthy.nets.PLATE).toBeCloseTo(0.12, 6)
    expect(['R1', 'R2', 'R3'].map(name => Math.round(healthy.elements[name].current))).toEqual([24, 24, 12])
    const broken = runOperatingPoint(netlist, { faults: failed(netlist, 'R1') })
    expect(broken.nets.PLATE).toBeCloseTo(0.2, 6)
    expect(['R2', 'R3'].map(name => Math.round(broken.elements[name].current))).toEqual([40, 20])
  })

  it('23: reproduces the tolerance stack with the documented seed and run count', () => {
    quotes('pcb-mech-tolerances', { steps: ['8.5 Ω at 2.35%', '1.6 Ω at 10%', '6 Ω at 2.17%', '200 runs, seed 42', '15.61 to 16.59 mm'], expected: ['16.103 V', '15.684 V to 16.569 V', '164 mV'] })
    const netlist = circuit([I('I1', 'GND', 'TOP', { dc: 1 }), R('R1', 'TOP', 'N1', 8.5, { tolerance: 0.0235 }), R('R2', 'N1', 'N2', 1.6, { tolerance: 0.1 }), R('R3', 'N2', 'GND', 6, { tolerance: 0.0217 })])
    const { mean, min, max, stdDev } = runMonteCarlo(netlist, { runs: 200, seed: 42, analysis: 'op' }).summary.TOP
    expect([mean, min, max].map(value => value.toFixed(3))).toEqual(['16.103', '15.684', '16.569'])
    expect(Math.round(stdDev * 1000)).toBe(164)
    expect(min).toBeGreaterThan(15.61)
    expect(max).toBeLessThan(16.59)
    const few = runMonteCarlo(netlist, { runs: 16, seed: 42, analysis: 'op' }).summary.TOP
    expect(few.max - few.min).toBeLessThan(max - min)
  })

  it('24: component heights in the 3D model are the heights the course budgets', () => {
    quotes('pcb-mech-enclosures', { steps: ['10.0, 9.0 and 8.5 mm'], expected: ['0.010 m', '0.009 m', '0.0085 m'] })
    let schematic = createSchematic()
    for (const [index, type] of ['regulator', 'terminal2', 'header4'].entries()) schematic = addComponent(schematic, schematic.sheets[0].id, type, { x: 50.8, y: 25.4 + index * 40 }).schematic
    const layout = createLayout(schematic, { widthM: 0.08, heightM: 0.05, thicknessM: 0.0016 })
    const netlist = buildNetlist(schematic)
    const model = threedModel({ schematic, layout: syncLayout(layout, schematic, netlist) }, netlist)
    expect(Object.fromEntries(model.components.map(component => [component.type, component.componentHeightM]))).toEqual({ regulator: 0.01, terminal2: 0.009, header4: 0.0085 })
  })

  it('25: gives the screw 91% of the load over FR-4 and a third over aluminium', () => {
    quotes('pcb-mech-fasteners', { steps: ['100 A', 'R1 = 3.08 mΩ', 'R2 = 31.1 mΩ', 'R2 to 1.56 mΩ'], expected: ['280 mV', '91 A', '9 A', '104 mV', '33.6 A', '66.4 A'] })
    const joint = member => runOperatingPoint(circuit([I('I1', 'GND', 'JOINT', { dc: 100 }), R('R1', 'JOINT', 'GND', 0.00308), R('R2', 'JOINT', 'GND', member)]))
    const board = joint(0.0311), aluminium = joint(0.00156)
    expect(board.nets.JOINT * 1000).toBeCloseTo(280, 0)
    expect(board.elements.R1.current).toBeCloseTo(91, 0)
    expect(aluminium.nets.JOINT * 1000).toBeCloseTo(103.6, 1)
    expect(aluminium.elements.R1.current).toBeCloseTo(33.6, 1)
    expect(aluminium.elements.R2.current).toBeCloseTo(66.4, 1)
  })

  it('26: heats the junction and sink with the stated time constant', () => {
    quotes('pcb-mech-heat-transfer', { steps: ['DC offset 1n', 'amplitude 2 A', 'R1 = 6 Ω', 'R2 = 10 Ω', 'C1 = 0.5 F', 'C2 = 45 F', '450 s', '2500 s'], expected: ['24.5 V on TJ', '12.5 V on TS', '31.9 V and 19.9 V'] })
    const netlist = circuit([I('I1', 'GND', 'TJ', { waveform: 'step', dc: 1e-9, amplitude: 2 }), R('R1', 'TJ', 'TS', 6), R('R2', 'TS', 'GND', 10), C('C1', 'TJ', 'GND', 0.5), C('C2', 'TS', 'GND', 45)])
    const early = runTransient(netlist, { dt: 1, stopTime: 450 }), late = runTransient(netlist, { dt: 1, stopTime: 2500 })
    expect([last(early.nets.TJ), last(early.nets.TS), last(late.nets.TJ), last(late.nets.TS)].map(value => value.toFixed(1))).toEqual(['24.5', '12.5', '31.9', '19.9'])
  })

  it('27: overheats after the fan branch fails', () => {
    quotes('pcb-mech-cooling', { steps: ['amplitude 20 A', 'C1 = 150 F', 'R1 = 6.75 Ω', 'R2 = 1.29 Ω', '595 s', '5000 s'], expected: ['21.7 V', '60 V at 595 s', '134 V'] })
    const netlist = circuit([I('I1', 'GND', 'SINK', { waveform: 'step', dc: 1e-9, amplitude: 20 }), R('R1', 'SINK', 'GND', 6.75), R('R2', 'SINK', 'GND', 1.29), C('C1', 'SINK', 'GND', 150)])
    const faults = failed(netlist, 'R2')
    expect(last(runTransient(netlist, { dt: 1, stopTime: 5000 }).nets.SINK)).toBeCloseTo(21.7, 1)
    expect(last(runTransient(netlist, { dt: 1, stopTime: 595, faults }).nets.SINK)).toBeCloseTo(60, 0)
    expect(last(runTransient(netlist, { dt: 1, stopTime: 5000, faults }).nets.SINK)).toBeCloseTo(134, 0)
  })

  it('28: loses voltage and makes heat in a fretted contact', () => {
    quotes('pcb-mech-connectors', { steps: ['5 V DC', 'R1 = 10 mΩ', '3 A DC', 'R1 to 100 mΩ'], expected: ['4.97 V', '90 mW', '4.70 V', '900 mW', 'joined power outputs'] })
    const contact = value => runOperatingPoint(circuit([V('V1', 'SUPPLY', 'GND', { dc: 5 }), R('R1', 'SUPPLY', 'LOAD', value), I('I1', 'LOAD', 'GND', { dc: 3 })], JOINED_SOURCES))
    const fresh = contact(0.01), fretted = contact(0.1)
    expect([fresh.nets.LOAD, fresh.elements.R1.power, fretted.nets.LOAD, fretted.elements.R1.power].map(value => value.toFixed(2))).toEqual(['4.97', '0.09', '4.70', '0.90'])
  })

  const board = inductance => circuit([V('V1', 'BASE', 'GND', { dc: 5 }), L('L1', 'BASE', 'BOARD', inductance), R('R1', 'BOARD', 'X', 9.26), C('C1', 'X', 'GND', 5.18e-6)])
  const sweep = netlist => {
    const result = runAc(netlist, { startHz: 50, stopHz: 1000, pointsPerDecade: 200 }), { mag, db } = result.nets.BOARD
    const top = mag.indexOf(peak(mag))
    return { hz: result.frequencies[top], db: db[top], factor: mag[top], at: frequency => db[result.frequencies.findIndex(value => value >= frequency)] }
  }

  it('29 and 36: resonate like the 221 Hz board and isolate above 1.41 times resonance', () => {
    quotes('pcb-mech-vibration', { steps: ['L1 = 0.1 H', 'R1 = 9.26 Ω', 'C1 = 5.18 µF', '200 points per decade'], expected: ['23.5 dB', '14.9', '220 Hz', '312 Hz', '156 Hz'] })
    quotes('pcb-mech-capstone', { steps: ['below 3 dB'], expected: ['about 2 dB at 100 Hz'] })
    const light = sweep(board(0.1)), heavy = sweep(board(0.2))
    expect(Math.abs(light.hz - 221)).toBeLessThan(3)
    expect(light.db).toBeCloseTo(23.5, 0)
    expect(light.factor).toBeCloseTo(14.9, 1)
    expect(Math.abs(light.at(312))).toBeLessThan(0.3)
    expect(Math.abs(heavy.hz - 156)).toBeLessThan(3)
    expect(light.at(100)).toBeCloseTo(2, 0)
    expect(light.at(100)).toBeLessThan(3)
  })

  it('30: amplifies a sudden step far more than a long half sine', () => {
    quotes('pcb-mech-shock', { steps: ['L1 = 0.519 H', 'R1 = 48 Ω', 'C1 = 1 µF', '45.45 Hz', 'amplitude 50 V', '5 µs', '11 ms', '50 ms'], expected: ['53.7 V', '94.5 V', '1.89'] })
    const shock = source => circuit([V('V1', 'BASE', 'GND', { dc: 1e-9, amplitude: 50, ...source }), L('L1', 'BASE', 'X', 0.519), R('R1', 'X', 'BOARD', 48), C('C1', 'BOARD', 'GND', 1e-6)])
    expect(peak(runTransient(shock({ waveform: 'sine', frequency: 45.45 }), { dt: 5e-6, stopTime: 0.011 }).nets.BOARD)).toBeCloseTo(53.7, 1)
    expect(peak(runTransient(shock({ waveform: 'step' }), { dt: 5e-6, stopTime: 0.05 }).nets.BOARD)).toBeCloseTo(94.5, 1)
  })

  it('31: shows the heavy assembly missing a third of the chamber swing', () => {
    quotes('pcb-mech-solder-fatigue', { steps: ['amplitude 100 V', 'R1 = 1 Ω', 'C1 = 300 F', '900 s', 'C1 to 900 F'], expected: ['95.0 V', '63.2 V'] })
    const chamber = capacity => last(runTransient(circuit([V('V1', 'AIR', 'GND', { waveform: 'step', dc: 1e-9, amplitude: 100 }), R('R1', 'AIR', 'JOINT', 1), C('C1', 'JOINT', 'GND', capacity)]), { dt: 1, stopTime: 900 }).nets.JOINT)
    expect([chamber(300), chamber(900)].map(value => value.toFixed(1))).toEqual(['95.0', '63.2'])
  })

  it('34: solves the stepped bar like the finite element program', () => {
    quotes('pcb-mech-fea', { steps: ['100 A', '57.14 mΩ', '28.57 mΩ', '14.29 mΩ'], expected: ['1.43 V, 4.29 V and 10.0 V', '100 A'] })
    const { nets, elements } = runOperatingPoint(circuit([I('I1', 'GND', 'N3', { dc: 100 }), R('R1', 'N1', 'GND', 0.01429), R('R2', 'N2', 'N1', 0.02857), R('R3', 'N3', 'N2', 0.05714)]))
    expect([nets.N1, nets.N2, nets.N3].map(value => value.toFixed(2))).toEqual(['1.43', '4.29', '10.00'])
    expect(elements.R1.current).toBeCloseTo(100, 6)
  })

  it('36: closes the thermal budget of the sealed controller', () => {
    quotes('pcb-mech-capstone', { steps: ['50 V DC', '1.03 Ω', '1.5 Ω', '8 Ω', '9 A', '3 A'], expected: ['62.4 V, 80.4 V and 104.4 V'] })
    const { nets } = runOperatingPoint(circuit([V('V1', 'AMB', 'GND', { dc: 50 }), I('I1', 'GND', 'BOARD', { dc: 9 }), I('I2', 'GND', 'TJ', { dc: 3 }), R('R1', 'CASE', 'AMB', 1.03), R('R2', 'BOARD', 'CASE', 1.5), R('R3', 'TJ', 'BOARD', 8)], JOINED_SOURCES))
    expect([nets.CASE, nets.BOARD, nets.TJ].map(value => value.toFixed(1))).toEqual(['62.4', '80.4', '104.4'])
  })
})
