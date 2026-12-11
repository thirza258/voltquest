/**
 * Connectivity extraction: schematic geometry in, named nets and simulation elements out.
 *
 * The rules are deliberately the ones taught in the courses:
 * - a wire endpoint touching another wire connects (T junction);
 * - a crossing of two wire midpoints connects only through an explicit junction;
 * - a pin touching a wire at any point connects;
 * - global labels and power symbols of the same name connect across sheets;
 * - pins at the same coordinate connect even with no wire.
 *
 * Every result names its source objects, so ERC and the UI can jump to the exact component or wire.
 */

import { getComponent } from './library.js'
import { componentPins, pointOnSegment, segmentsOf } from './schematic.js'
import { parseSI } from './units.js'

const GROUND_NAMES = new Set(['GND', 'GNDA', 'GNDD', '0', 'VSS'])
const POWER_NAMES = new Set(['VCC', 'VDD', 'VBUS', 'VIN', '+5V', '+3V3', '3V3', '5V', '12V', 'VBAT'])

class Dsu {
  constructor() { this.parent = new Map() }
  add(key) { if (!this.parent.has(key)) this.parent.set(key, key); return key }
  find(key) {
    this.add(key)
    let root = key
    while (this.parent.get(root) !== root) root = this.parent.get(root)
    while (this.parent.get(key) !== root) { const next = this.parent.get(key); this.parent.set(key, root); key = next }
    return root
  }
  union(a, b) { const ra = this.find(a), rb = this.find(b); if (ra !== rb) this.parent.set(rb, ra) }
}

const keyOf = (point) => `${Math.round(point.x * 1000)}:${Math.round(point.y * 1000)}`
const num = (value, fallback = 0) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const parsed = parseSI(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function labelName(component) {
  if (component.type === 'ground') return String(component.properties?.net ?? 'GND').trim() || 'GND'
  if (component.type === 'vcc') return String(component.properties?.net ?? 'VCC').trim() || 'VCC'
  return null
}

/** Build the netlist for every sheet. Returns a plain, serialisable object. */
export function buildNetlist(schematic) {
  const dsu = new Dsu()
  const pinRecords = []
  const labelRecords = []
  const powerRecords = []
  const warnings = []
  const errors = []
  const sheetData = []

  for (const sheet of schematic.sheets) {
    const segments = []
    for (const wire of sheet.wires) for (const [a, b] of segmentsOf(wire.points)) segments.push({ wire, a, b, ka: dsu.add(keyOf(a)), kb: dsu.add(keyOf(b)) })

    // Every wire segment joins its endpoints.
    for (const segment of segments) dsu.union(segment.ka, segment.kb)

    // An endpoint touching any other segment joins it (T connection).
    for (const wire of sheet.wires) for (const point of wire.points) {
      const kp = dsu.add(keyOf(point))
      for (const segment of segments) if (pointOnSegment(point, segment.a, segment.b)) dsu.union(kp, segment.ka)
    }

    // Explicit junctions join every crossing segment at that point.
    for (const junction of sheet.junctions) {
      const kp = dsu.add(keyOf(junction))
      for (const segment of segments) if (pointOnSegment(junction, segment.a, segment.b)) dsu.union(kp, segment.ka)
    }

    for (const component of sheet.components) {
      for (const pin of componentPins(component)) {
        const kp = dsu.add(keyOf(pin))
        const record = { componentId: component.id, reference: component.properties?.reference ?? component.id, componentType: component.type, pinId: pin.id, pinName: pin.name, x: pin.x, y: pin.y, sheetId: sheet.id, key: kp }
        pinRecords.push(record)
        for (const segment of segments) if (pointOnSegment(pin, segment.a, segment.b)) dsu.union(kp, segment.ka)
      }
      const power = labelName(component)
      if (power && component.type !== 'vcc' && component.type !== 'ground') continue
      if (component.type === 'vcc' || component.type === 'ground') {
        const pin = componentPins(component)[0]
        if (!pin) continue
        const kp = dsu.add(keyOf(pin))
        const record = { id: component.id, name: power, key: kp, componentId: component.id, x: pin.x, y: pin.y, sheetId: sheet.id }
        powerRecords.push(record)
        for (const segment of segments) if (pointOnSegment(pin, segment.a, segment.b)) dsu.union(kp, segment.ka)
        for (const other of pinRecords) if (other.key === kp) dsu.union(kp, other.key)
      }
    }

    for (const label of sheet.labels) {
      const kp = dsu.add(keyOf(label))
      const record = { id: label.id, name: label.name, key: kp, x: label.x, y: label.y, sheetId: sheet.id }
      labelRecords.push(record)
      for (const segment of segments) if (pointOnSegment(label, segment.a, segment.b)) dsu.union(kp, segment.ka)
      for (const pin of pinRecords) if (pin.key === kp) dsu.union(kp, pin.key)
    }

    sheetData.push({ sheet, segments })
  }

  // Global labels and power symbols connect by name across every sheet.
  const byName = new Map()
  for (const record of [...labelRecords, ...powerRecords]) {
    const name = String(record.name ?? '').trim()
    if (!name) continue
    if (!byName.has(name)) byName.set(name, [])
    byName.get(name).push(record.key)
  }
  for (const keys of byName.values()) for (const key of keys.slice(1)) dsu.union(keys[0], key)

  // Group pin/label records by root.
  const groups = new Map()
  const ensure = (root) => {
    if (!groups.has(root)) groups.set(root, { pins: [], labels: [], power: [] })
    return groups.get(root)
  }
  for (const record of pinRecords) ensure(dsu.find(record.key)).pins.push(record)
  for (const record of labelRecords) ensure(dsu.find(record.key)).labels.push(record)
  for (const record of powerRecords) ensure(dsu.find(record.key)).power.push(record)

  // Name every group. Conflicting names on one copper group are an ERC error, but a deterministic
  // name is still chosen so the project stays usable while the learner fixes it.
  const nets = []
  const pinNets = {}
  let auto = 0
  const usedNames = new Set()
  for (const group of groups.values()) {
    const names = [...new Set([...group.power.map((record) => record.name), ...group.labels.map((record) => record.name)])].filter(Boolean)
    let name
    if (names.length > 1) {
      const powerNames = [...new Set(group.power.map((record) => record.name))]
      name = powerNames[0] ?? names[0]
      errors.push({ code: 'net_name_conflict', message: `Connected objects use different net names: ${names.join(', ')}.`, net: name, names, pins: group.pins.map((pin) => ({ componentId: pin.componentId, pinId: pin.pinId, reference: pin.reference })) })
    } else name = names[0]
    if (!name || usedNames.has(name)) {
      do { auto += 1; name = `N$${auto}` } while (usedNames.has(name))
    }
    usedNames.add(name)
    const ground = GROUND_NAMES.has(name.toUpperCase())
    const net = {
      id: name,
      name,
      ground,
      power: powerNamesOf(group).length > 0 || POWER_NAMES.has(name.toUpperCase()),
      pins: group.pins.map((pin) => ({ componentId: pin.componentId, reference: pin.reference, pinId: pin.pinId, pinName: pin.pinName, x: pin.x, y: pin.y, sheetId: pin.sheetId, componentType: pin.componentType })),
      labels: group.labels.map((record) => ({ id: record.id, name: record.name, x: record.x, y: record.y, sheetId: record.sheetId })),
      powerSymbols: group.power.map((record) => ({ componentId: record.componentId, name: record.name, x: record.x, y: record.y, sheetId: record.sheetId })),
    }
    nets.push(net)
    for (const pin of net.pins) pinNets[`${pin.componentId}:${pin.pinId}`] = name
  }

  // Deterministic ordering: ground first, then alphabetical, then auto-numbered.
  nets.sort((a, b) => Number(b.ground) - Number(a.ground) || a.name.localeCompare(b.name, undefined, { numeric: true }))
  const groundNets = nets.filter((net) => net.ground)
  if (groundNets.length > 1) warnings.push({ code: 'multiple_grounds', message: `More than one ground net is present (${groundNets.map((net) => net.name).join(', ')}). The solver uses ${groundNets[0].name}; connect them for a single reference.` })

  const elements = []
  for (const sheet of schematic.sheets) {
    for (const component of sheet.components) {
      const element = elementFor(component, pinNets, warnings)
      if (element) elements.push(element)
    }
  }

  return { nets, elements, warnings, errors, pinNets, ground: groundNets[0]?.name ?? nets.find((net) => net.name === 'GND')?.name ?? null, version: 1 }

  function powerNamesOf(group) { return group.power.map((record) => record.name).filter(Boolean) }
}

function netOf(pinNets, component, pinId) {
  return pinNets[`${component.id}:${pinId}`] ?? null
}

function requireNets(component, pinNets, pinIds, warnings) {
  const nodes = pinIds.map((pinId) => netOf(pinNets, component, pinId))
  if (nodes.some((node) => !node)) {
    warnings.push({ code: 'unconnected_element', message: `${component.properties?.reference ?? component.id} is not fully connected; the solver skips it until every required pin has a net.`, componentId: component.id, reference: component.properties?.reference, pins: pinIds })
    return null
  }
  return nodes
}

function elementFor(component, pinNets, warnings) {
  const definition = getComponent(component.type)
  const model = definition.simulation.model
  if (!model || ['NONE', 'POWER', 'PASSIVE'].includes(model.kind)) return null
  const p = component.properties
  const base = { id: `el_${component.id}`, componentId: component.id, reference: p.reference ?? component.id, type: component.type, nodeRefs: {} }
  const nodes = (...pins) => requireNets(component, pinNets, pins, warnings)
  switch (model.kind) {
    case 'V': {
      const n = nodes('+', '-'); if (!n) return null
      return { ...base, kind: 'V', nodes: n, dc: num(p.dc, 5), amplitude: num(p.amplitude, 5), frequency: Math.max(0, num(p.frequency, 1000)), waveform: p.waveform ?? 'dc', phase: num(p.phase, 0), duty: Math.max(0, Math.min(1, num(p.duty, 0.5))), rise: Math.max(1e-12, num(p.rise, 1e-6)), acMag: num(p.acMag, 1), acPhase: num(p.acPhase, 0), outputOhm: Math.max(0, num(p.outputOhm, 0)) }
    }
    case 'I': {
      const n = nodes('+', '-'); if (!n) return null
      return { ...base, kind: 'I', nodes: n, dc: num(p.dc, 0.001), amplitude: num(p.amplitude, 0.001), frequency: Math.max(0, num(p.frequency, 1000)), waveform: p.waveform ?? 'dc', phase: num(p.phase, 0), duty: Math.max(0, Math.min(1, num(p.duty, 0.5))), rise: Math.max(1e-12, num(p.rise, 1e-6)), acMag: num(p.acMag, 1), acPhase: num(p.acPhase, 0) }
    }
    case 'R': {
      const n = nodes('1', '2'); if (!n) return null
      return { ...base, kind: 'R', nodes: n, value: Math.max(0, num(p.value, 1000)), tolerance: num(p.tolerance, 0.05), tempcoPpm: num(p.tempcoPpm, 100) }
    }
    case 'C': {
      const n = nodes('1', '2'); if (!n) return null
      return { ...base, kind: 'C', nodes: n, value: Math.max(1e-18, num(p.value, 1e-7)), tolerance: num(p.tolerance, 0.1), esrOhm: Math.max(0, num(p.esrOhm, 0)) }
    }
    case 'L': {
      const n = nodes('1', '2'); if (!n) return null
      return { ...base, kind: 'L', nodes: n, value: Math.max(1e-15, num(p.value, 1e-3)), resistanceOhm: Math.max(0, num(p.resistanceOhm, 0)) }
    }
    case 'POT': {
      const n = nodes('1', '2', '3'); if (!n) return null
      return { ...base, kind: 'POT', nodes: n, value: Math.max(0.001, num(p.value, 10000)), wiper: Math.max(0, Math.min(1, num(p.wiper, 0.5))) }
    }
    case 'D': {
      const n = nodes('1', '2'); if (!n) return null
      return { ...base, kind: 'D', nodes: n, isA: Math.max(1e-24, num(p.isA, 1e-9)), n: Math.max(1, num(p.n, 1.8)), rsOhm: Math.max(0, num(p.rsOhm, 0.5)), forwardV: num(p.forwardV, 0), colour: p.colour ?? null }
    }
    case 'DZ': {
      const n = nodes('1', '2'); if (!n) return null
      return { ...base, kind: 'DZ', nodes: n, isA: Math.max(1e-24, num(p.isA, 5e-9)), n: Math.max(1, num(p.n, 1.8)), rsOhm: Math.max(0, num(p.rsOhm, 2)), breakdownV: Math.max(0.1, num(p.breakdownV, 5.1)) }
    }
    case 'Q': {
      const n = nodes('c', 'b', 'e'); if (!n) return null
      return { ...base, kind: 'Q', nodes: n, isA: Math.max(1e-24, num(p.isA, 6.7e-15)), bf: Math.max(1, num(p.bf, 200)), br: Math.max(1, num(p.br, 5)), earlyV: Math.max(1, num(p.earlyV, 75)) }
    }
    case 'M': {
      const n = nodes('d', 'g', 's'); if (!n) return null
      return { ...base, kind: 'M', nodes: n, vth: num(p.vth, 2.1), k: Math.max(1e-6, num(p.k, 0.15)), lambda: Math.max(0, num(p.lambda, 0.01)) }
    }
    case 'OPAMP': {
      const n = nodes('out', 'in+', 'in-'); if (!n) return null
      return { ...base, kind: 'OPAMP', nodes: n, gain: Math.max(1, num(p.gain, 1e5)), vcc: num(p.vcc, 15), vee: num(p.vee, -15), outputA: Math.max(1e-4, num(p.outputA, 0.04)) }
    }
    case 'REG': {
      const n = nodes('in', 'gnd', 'out'); if (!n) return null
      return { ...base, kind: 'REG', nodes: n, vreg: Math.max(0.1, num(p.vreg, 5)), dropoutV: Math.max(0, num(p.dropoutV, 2)), maxCurrentA: Math.max(0.001, num(p.maxCurrentA, 1)), quiescentA: Math.max(0, num(p.quiescentA, 0.005)) }
    }
    case 'BAT': {
      const n = nodes('+', '-'); if (!n) return null
      const cells = Math.max(1, Math.round(num(p.cells, 2)))
      return { ...base, kind: 'BAT', nodes: n, cells, capacityAh: Math.max(0.001, num(p.capacityAh, 2)), nominalV: Math.max(0.5, num(p.nominalV, cells * 3.7)), internalOhm: Math.max(0.001, num(p.internalOhm, 0.12)), soc: Math.max(0, Math.min(1, num(p.soc, 1))) }
    }
    case 'SW': {
      const n = nodes('1', '2'); if (!n) return null
      return { ...base, kind: 'SW', nodes: n, closed: Boolean(p.closed) }
    }
    case 'NAND': {
      const n = nodes('y', 'a', 'b'); if (!n) return null
      return { ...base, kind: 'NAND', nodes: n, vcc: Math.max(1, num(p.vcc, 5)), vih: Math.max(0.1, num(p.vih, 3.5)), vol: Math.max(0, num(p.vol, 0.1)) }
    }
    default:
      return null
  }
}

/** Netlist as a deterministic SPICE deck (used for export, review and the assistant context). */
export function netlistToSpice(netlist) {
  const lines = ['* VoltQuest PCB Engineering Studio netlist', `* Ground: ${netlist.ground ?? 'GND'}`, '']
  for (const element of netlist.elements) {
    const nodes = element.nodes.map((node) => node === netlist.ground ? '0' : node).join(' ')
    const value = element.value ?? ''
    const name = `${element.kind}${element.reference.replace(/[^A-Za-z0-9]/g, '')}`
    if (element.kind === 'D' || element.kind === 'DZ' || element.kind === 'LED') lines.push(`${name} ${nodes} VQMODEL`)
    else if (element.kind === 'Q' || element.kind === 'M') lines.push(`${name} ${nodes} VQMODEL`)
    else if (element.kind === 'OPAMP') lines.push(`${name} ${nodes.slice(0, 3).join(' ')} VQOPAMP`)
    else if (element.kind === 'REG') lines.push(`${name} ${nodes} VQREG`)
    else if (element.kind === 'BAT') lines.push(`${name} ${nodes} DC ${(element.cells * 3.8).toFixed(3)}`)
    else if (element.kind === 'SW') lines.push(`${name} ${nodes} ${element.closed ? 0.001 : 1e12}`)
    else lines.push(`${name} ${nodes} ${Number(value).toExponential(6)}`)
  }
  return `${lines.join('\n')}\n`
}

export { GROUND_NAMES }