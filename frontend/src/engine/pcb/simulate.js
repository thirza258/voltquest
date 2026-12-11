/**
 * Deterministic teaching circuit simulator for the PCB Engineering Studio.
 *
 * The solver is modified nodal analysis (MNA) with Newton linearisation for diodes, Zener diodes,
 * BJTs, MOSFETs, op-amps, regulators and logic gates. It supports DC operating point, transient,
 * AC sweep, FFT, tolerance/Monte Carlo runs, temperature, battery discharge and fault injection.
 *
 * It is deliberately not a full SPICE implementation: no semiconductor Gummel-Poon charge storage,
 * no switching-converter internals, no transmission lines, no noise analysis and no thermal network.
 * Those limits are surfaced in the UI and in docs/PCB.md. Every run records its inputs and seed, so
 * a result can be reproduced exactly.
 */

import { seededRandom } from './units.js'

export const SIMULATION_VERSION = 1
const K_B = 1.380649e-23
const Q_E = 1.602176634e-19
const GMIN = 1e-12
const MAX_NODES = 400
const MAX_STEPS = 200000
const MAX_SAMPLES = 4000

export class SimulationError extends Error {
  constructor(message, details = {}) {
    super(message)
    this.name = 'SimulationError'
    this.details = details
  }
}

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value))
const vtAt = (temperatureC) => K_B * (temperatureC + 273.15) / Q_E
const isAt = (is, temperatureC) => is * Math.pow(2, (temperatureC - 27) / 10)



// ---------------------------------------------------------------------------------------------
// Preparation: faults, net/node tables and primitive expansion.

function applyFaults(netlist, faults = []) {
  const copy = {
    ...netlist,
    nets: netlist.nets.map((net) => ({ ...net })),
    elements: netlist.elements.map((element) => ({ ...element, nodes: [...element.nodes] })),
  }
  for (const fault of faults) {
    if (!fault || typeof fault !== 'object') continue
    if (fault.kind === 'short' && fault.netA && fault.netB) {
      copy.elements.push({ id: `fault_short_${copy.elements.length}`, reference: 'FAULT', type: 'fault', kind: 'R', nodes: [fault.netA, fault.netB], value: 0.001, fault: true })
    } else if (fault.kind === 'open' && fault.netA && fault.netB) {
      copy.elements.push({ id: `fault_open_${copy.elements.length}`, reference: 'FAULT', type: 'fault', kind: 'R', nodes: [fault.netA, fault.netB], value: 1e15, fault: true })
    } else if (fault.kind === 'component' && fault.elementId) {
      const element = copy.elements.find((entry) => entry.componentId === fault.elementId || entry.id === fault.elementId)
      if (element) element.open = true
    }
  }
  return copy
}

function prepare(netlist, options = {}) {
  if (!netlist || !Array.isArray(netlist.elements)) throw new SimulationError('There is no netlist to simulate. Build a schematic first.')
  if (!netlist.ground) throw new SimulationError('Add a ground symbol before simulating. The solver needs one 0 V reference.')
  const faulted = applyFaults(netlist, options.faults)
  const nodeSet = new Set()
  const primitives = []
  let internal = 0
  const internalNode = (label) => { internal += 1; return `__${label}_${internal}` }
  const push = (primitive) => { primitives.push(primitive); for (const node of primitive.nodes) if (node) nodeSet.add(node) }

  for (const element of faulted.elements) {
    if (element.open) continue
    const nodes = element.nodes
    switch (element.kind) {
      case 'R': push({ id: element.id, element, type: 'R', nodes: [nodes[0], nodes[1]], value: Math.max(1e-9, finite(element.value, 1000)) }); break
      case 'C': push({ id: element.id, element, type: 'C', nodes: [nodes[0], nodes[1]], value: Math.max(1e-18, finite(element.value, 1e-7)) }); break
      case 'L': push({ id: element.id, element, type: 'L', nodes: [nodes[0], nodes[1]], value: Math.max(1e-15, finite(element.value, 1e-3)), branch: true }); break
      case 'POT': {
        const wiper = clamp(finite(element.wiper, 0.5), 0, 1)
        const value = Math.max(1e-3, finite(element.value, 10000))
        push({ id: `${element.id}_a`, element, type: 'R', nodes: [nodes[0], nodes[1]], value: Math.max(1e-3, value * wiper), part: 'wiper-low' })
        push({ id: `${element.id}_b`, element, type: 'R', nodes: [nodes[1], nodes[2]], value: Math.max(1e-3, value * (1 - wiper)), part: 'wiper-high' })
        break
      }
      case 'D':
      case 'DZ': push({ id: element.id, element, type: element.kind, nodes: [nodes[0], nodes[1]], branch: false }); break
      case 'Q': push({ id: element.id, element, type: 'Q', nodes: [nodes[0], nodes[1], nodes[2]] }); break
      case 'M': push({ id: element.id, element, type: 'M', nodes: [nodes[0], nodes[1], nodes[2]] }); break
      case 'V': {
        if (finite(element.outputOhm, 0) > 0) {
          const mid = internalNode('vsrc')
          push({ id: `${element.id}_src`, element, type: 'V', nodes: [mid, nodes[1]], branch: true, source: element })
          push({ id: `${element.id}_r`, element, type: 'R', nodes: [mid, nodes[0]], value: Math.max(1e-6, element.outputOhm), part: 'output' })
        } else push({ id: element.id, element, type: 'V', nodes: [nodes[0], nodes[1]], branch: true, source: element })
        break
      }
      case 'I': push({ id: element.id, element, type: 'I', nodes: [nodes[0], nodes[1]], source: element }); break
      case 'SW': push({ id: element.id, element, type: 'R', nodes: [nodes[0], nodes[1]], value: element.closed ? 0.001 : 1e12 }); break
      case 'BAT': {
        const mid = internalNode('bat')
        const battery = element
        push({ id: `${element.id}_src`, element, type: 'V', nodes: [mid, nodes[1]], branch: true, battery })
        push({ id: `${element.id}_r`, element, type: 'R', nodes: [mid, nodes[0]], value: Math.max(0.001, finite(element.internalOhm, 0.12)), part: 'internal' })
        break
      }
      case 'OPAMP': push({ id: element.id, element, type: 'OPAMP', nodes: [nodes[0], nodes[1], nodes[2]], branch: true }); break
      case 'REG': push({ id: element.id, element, type: 'REG', nodes: [nodes[0], nodes[1], nodes[2]], branch: true }); break
      case 'NAND': push({ id: element.id, element, type: 'NAND', nodes: [nodes[0], nodes[1], nodes[2]], branch: true }); break
      case 'E': push({ id: element.id, element, type: 'E', nodes: [nodes[0], nodes[1], nodes[2], nodes[3]], branch: true }); break
      default: break
    }
  }
  if (!primitives.length) throw new SimulationError('The netlist contains no simulatible elements. Add a source and at least one component.')
  const nodeIndex = new Map()
  const ground = faulted.ground
  if (!nodeSet.has(ground)) nodeSet.add(ground)
  let index = 0
  for (const node of [...nodeSet].sort()) {
    if (node === ground) continue
    nodeIndex.set(node, index)
    index += 1
  }
  if (index > MAX_NODES) throw new SimulationError(`The circuit has ${index} nodes; the studio limit is ${MAX_NODES}.`)
  let branches = 0
  for (const primitive of primitives) if (primitive.branch) { primitive.branchIndex = branches; branches += 1 }
  const elementsById = new Map(faulted.elements.map((element) => [element.id, element]))
  const faultedByComponent = new Map(faulted.elements.filter((element) => element.open).map((element) => [element.componentId, element]))
  return { netlist: faulted, primitives, nodeIndex, nodes: [...nodeIndex.keys()], ground, size: index + branches, nodeCount: index, branchCount: branches, temperatureC: finite(options.temperatureC, 27), elementsById, faultedByComponent, faults: options.faults ?? [] }
}

// ---------------------------------------------------------------------------------------------
// Linear solving.

function zeros(size) { return Array.from({ length: size }, () => new Float64Array(size)) }
function vector(size) { return new Float64Array(size) }
class Stamps {
  constructor(prepared) { this.prepared = prepared; this.size = prepared.size; this.A = zeros(this.size); this.z = vector(this.size) }
  nodeIndex(node) { const index = this.prepared.nodeIndex.get(node); return index == null ? -1 : index }
  voltage(x, node) { const index = this.nodeIndex(node); return index < 0 ? 0 : x[index] }
  g(a, b, value) {
    const ia = this.nodeIndex(a), ib = this.nodeIndex(b)
    if (ia >= 0) this.A[ia][ia] += value
    if (ib >= 0) this.A[ib][ib] += value
    if (ia >= 0 && ib >= 0) { this.A[ia][ib] -= value; this.A[ib][ia] -= value }
  }
  rhs(a, b, value) {
    const ia = this.nodeIndex(a), ib = this.nodeIndex(b)
    if (ia >= 0) this.z[ia] += value
    if (ib >= 0) this.z[ib] -= value
  }
  branch(row, col, value) { this.A[this.prepared.nodeCount + row][col] += value }
  branchRhs(row, value) { this.z[this.prepared.nodeCount + row] += value }
  branchNode(row, node, value) { const index = this.nodeIndex(node); if (index >= 0) this.A[this.prepared.nodeCount + row][index] += value }
  nodeBranch(node, row, value) { const index = this.nodeIndex(node); if (index >= 0) this.A[index][this.prepared.nodeCount + row] += value }
  /** One directional Jacobian entry; unlike g(), this is not symmetric. */
  jacobian(nodeA, nodeB, value) {
    const ia = this.nodeIndex(nodeA), ib = this.nodeIndex(nodeB)
    if (ia >= 0 && ib >= 0) this.A[ia][ib] += value
  }
}

function solveLinear(A, z) {
  const n = z.length
  const matrix = A.map((row) => Float64Array.from(row))
  const b = Float64Array.from(z)
  for (let col = 0; col < n; col += 1) {
    let pivot = col
    for (let row = col + 1; row < n; row += 1) if (Math.abs(matrix[row][col]) > Math.abs(matrix[pivot][col])) pivot = row
    if (Math.abs(matrix[pivot][col]) < 1e-18) throw new SimulationError('The circuit matrix is singular. Check for a floating node, a missing ground, or two ideal voltage sources in parallel.')
    if (pivot !== col) { [matrix[pivot], matrix[col]] = [matrix[col], matrix[pivot]]; const tmp = b[pivot]; b[pivot] = b[col]; b[col] = tmp }
    const diagonal = matrix[col][col]
    for (let row = col + 1; row < n; row += 1) {
      const factor = matrix[row][col] / diagonal
      if (factor === 0) continue
      matrix[row][col] = 0
      for (let k = col + 1; k < n; k += 1) matrix[row][k] -= factor * matrix[col][k]
      b[row] -= factor * b[col]
    }
  }
  const x = vector(n)
  for (let row = n - 1; row >= 0; row -= 1) {
    let sum = b[row]
    for (let col = row + 1; col < n; col += 1) sum -= matrix[row][col] * x[col]
    x[row] = sum / matrix[row][row]
  }
  return x
}

function complexSolve(A, z) {
  const n = z.length
  const matrix = A.map((row) => row.map((value) => ({ re: value.re, im: value.im })))
  const b = z.map((value) => ({ re: value.re, im: value.im }))
  for (let col = 0; col < n; col += 1) {
    let pivot = col
    for (let row = col + 1; row < n; row += 1) if (Math.hypot(matrix[row][col].re, matrix[row][col].im) > Math.hypot(matrix[pivot][col].re, matrix[pivot][col].im)) pivot = row
    if (Math.hypot(matrix[pivot][col].re, matrix[pivot][col].im) < 1e-20) throw new SimulationError('The AC matrix is singular. Check the ground and the source connection.')
    if (pivot !== col) { [matrix[pivot], matrix[col]] = [matrix[col], matrix[pivot]]; [b[pivot], b[col]] = [b[col], b[pivot]] }
    const diagonal = matrix[col][col]
    for (let row = col + 1; row < n; row += 1) {
      const numerator = matrix[row][col]
      const factor = { re: (numerator.re * diagonal.re + numerator.im * diagonal.im) / (diagonal.re * diagonal.re + diagonal.im * diagonal.im), im: (numerator.im * diagonal.re - numerator.re * diagonal.im) / (diagonal.re * diagonal.re + diagonal.im * diagonal.im) }
      if (factor.re === 0 && factor.im === 0) continue
      matrix[row][col] = { re: 0, im: 0 }
      for (let k = col + 1; k < n; k += 1) {
        matrix[row][k] = { re: matrix[row][k].re - (factor.re * matrix[col][k].re - factor.im * matrix[col][k].im), im: matrix[row][k].im - (factor.re * matrix[col][k].im + factor.im * matrix[col][k].re) }
      }
      b[row] = { re: b[row].re - (factor.re * b[col].re - factor.im * b[col].im), im: b[row].im - (factor.re * b[col].im + factor.im * b[col].re) }
    }
  }
  const x = Array.from({ length: n }, () => ({ re: 0, im: 0 }))
  for (let row = n - 1; row >= 0; row -= 1) {
    let sumRe = b[row].re, sumIm = b[row].im
    for (let col = row + 1; col < n; col += 1) {
      sumRe -= matrix[row][col].re * x[col].re - matrix[row][col].im * x[col].im
      sumIm -= matrix[row][col].re * x[col].im + matrix[row][col].im * x[col].re
    }
    const d = matrix[row][row]
    const denominator = d.re * d.re + d.im * d.im
    x[row] = { re: (sumRe * d.re + sumIm * d.im) / denominator, im: (sumIm * d.re - sumRe * d.im) / denominator }
  }
  return x
}

// ---------------------------------------------------------------------------------------------
// Source waveforms and device equations.

function sourceValue(source, t, mode, initial = false) {
  if (mode === 'dc' || mode === 'ac') return finite(source.dc, 0)
  if (initial) return finite(source.dc, 0)
  const dc = finite(source.dc, 0), amplitude = finite(source.amplitude, 0), frequency = Math.max(0, finite(source.frequency, 0))
  if (source.waveform === 'step') return dc + (t > 0 ? amplitude : 0)
  if (source.waveform === 'pulse') { if (frequency <= 0) return dc + amplitude; const phase = (t * frequency) % 1; return dc + (phase < clamp(finite(source.duty, 0.5), 0, 1) ? amplitude : 0) }
  if (source.waveform === 'sine') return dc + amplitude * Math.sin(2 * Math.PI * frequency * t + (source.phase ?? 0) * Math.PI / 180)
  return dc
}

function batteryOcv(battery) { return battery.cells * (3.0 + 1.2 * clamp(battery.soc, 0, 1)) }

function diodeState(vd, is, n, vt, rs) {
  // Solve v = vd + rs * Is(exp(vd/(n vt)) - 1) by Newton; this keeps high-current diodes stable.
  let junction = clamp(vd, -5, 1.5)
  let current = 0, conductance = 0
  for (let iteration = 0; iteration < 40; iteration += 1) {
    const exponent = Math.exp(clamp(junction / (n * vt), -40, 45))
    current = is * (exponent - 1)
    conductance = is / (n * vt) * exponent + GMIN
    const residual = junction + current * rs - vd
    const slope = 1 + conductance * rs
    const step = residual / slope
    junction = clamp(junction - step, -10, 2.8)
    if (Math.abs(step) < 1e-10) break
  }
  const exponent = Math.exp(clamp(junction / (n * vt), -40, 45))
  current = is * (exponent - 1)
  conductance = is / (n * vt) * exponent + GMIN
  return { current, conductance }
}

function zenerState(vd, is, n, vt, rs, breakdown) {
  let junction = clamp(vd, -breakdown - 2, 1.5)
  let current = 0, conductance = 0
  for (let iteration = 0; iteration < 50; iteration += 1) {
    const forward = Math.exp(clamp(junction / (n * vt), -40, 45))
    const reverse = Math.exp(clamp((-junction - breakdown) / (n * vt), -40, 45))
    current = is * (forward - 1) - is * (reverse - 1)
    conductance = is / (n * vt) * (forward + reverse) + GMIN
    const residual = junction + current * rs - vd
    const step = residual / (1 + conductance * rs)
    junction = clamp(junction - step, -breakdown - 5, 2.8)
    if (Math.abs(step) < 1e-10) break
  }
  const forward = Math.exp(clamp(junction / (n * vt), -40, 45))
  const reverse = Math.exp(clamp((-junction - breakdown) / (n * vt), -40, 45))
  current = is * (forward - 1) - is * (reverse - 1)
  conductance = is / (n * vt) * (forward + reverse) + GMIN
  return { current, conductance }
}

function bjtState(vbe, vbc, vce, element, vt) {
  const is = isAt(element.isA, element.temperatureC)
  const ex1 = Math.exp(clamp(vbe / vt, -40, 40))
  const ex2 = Math.exp(clamp(vbc / vt, -40, 40))
  const early = 1 + vce / element.earlyV
  const transport = is * (ex1 - ex2) * early
  const ibe = is / element.bf * (ex1 - 1)
  const ibc = is / element.br * (ex2 - 1)
  const ic = transport - ibc
  const ib = ibe + ibc
  const ie = -(ic + ib)
  const gm1 = is / vt * ex1 * early
  const gm2 = is / vt * ex2 * early
  const gbe = is / (element.bf * vt) * ex1
  const gbc = is / (element.br * vt) * ex2
  const gce = transport / Math.max(1, element.earlyV + vce)
  // Terminal order: collector, base, emitter. Vbe = Vb - Ve, Vbc = Vb - Vc.
  const J = [
    [gce + gm2 + gbc, gm1 - gm2 - gbc, -gm1 - gce],
    [-gbc, gbe + gbc, -gbe],
    [-gce - gm2, -gm1 + gm2 - gbe, gm1 + gce + gbe],
  ]
  return { currents: [ic, ib, ie], J }
}

function mosState(vgs, vds, element) {
  const overdrive = vgs - element.vth
  const lambda = 1 + element.lambda * Math.max(0, vds)
  if (overdrive <= 0) return { current: 0, gm: 0, gds: 0 }
  if (vds < overdrive) {
    const current = element.k * (overdrive * vds - vds * vds / 2) * lambda
    const gm = element.k * vds * lambda
    const gds = element.k * (overdrive - vds) * lambda + current * element.lambda / Math.max(1e-9, lambda)
    return { current, gm, gds }
  }
  const current = element.k / 2 * overdrive * overdrive * lambda
  const gm = element.k * overdrive * lambda
  const gds = element.k / 2 * overdrive * overdrive * element.lambda
  return { current, gm, gds }
}

// ---------------------------------------------------------------------------------------------
// Assembly.

function stampLinear(stamps, prepared, x, mode, t, dt, state) {
  const { primitives, temperatureC } = prepared
  for (const primitive of primitives) {
    const element = primitive.element
    switch (primitive.type) {
      case 'R': {
        let value = primitive.value
        if (element?.tempcoPpm) value *= 1 + element.tempcoPpm * 1e-6 * (temperatureC - 27)
        stamps.g(primitive.nodes[0], primitive.nodes[1], 1 / Math.max(1e-9, value))
        break
      }
      case 'C': {
        if (mode === 'dc') break
        if (mode === 'tran') {
          const g = primitive.value / dt
          stamps.g(primitive.nodes[0], primitive.nodes[1], g)
          const previous = state.capacitors.get(primitive.id) ?? 0
          stamps.rhs(primitive.nodes[0], primitive.nodes[1], g * previous)
        }
        break
      }
      case 'L': {
        const row = primitive.branchIndex
        stamps.branchNode(row, primitive.nodes[0], 1)
        stamps.branchNode(row, primitive.nodes[1], -1)
        stamps.nodeBranch(primitive.nodes[0], row, 1)
        stamps.nodeBranch(primitive.nodes[1], row, -1)
        if (mode === 'tran') {
          const ldt = primitive.value / dt
          stamps.branch(row, prepared.nodeCount + row, -ldt)
          stamps.branchRhs(row, -ldt * (state.inductors.get(primitive.id) ?? 0))
        }
        break
      }
      case 'V': {
        const row = primitive.branchIndex
        const value = primitive.battery ? batteryOcv({ ...primitive.battery, soc: state.batteries.get(primitive.element.id)?.soc ?? primitive.battery.soc }) : sourceValue(primitive.source ?? element, t, mode)
        stamps.branchNode(row, primitive.nodes[0], 1)
        stamps.branchNode(row, primitive.nodes[1], -1)
        stamps.nodeBranch(primitive.nodes[0], row, 1)
        stamps.nodeBranch(primitive.nodes[1], row, -1)
        stamps.branchRhs(row, value)
        break
      }
      case 'I': {
        const value = sourceValue(primitive.source ?? element, t, mode)
        stamps.rhs(primitive.nodes[0], primitive.nodes[1], -value)
        break
      }
      case 'E': {
        const row = primitive.branchIndex, [outP, outN, inP, inN] = primitive.nodes
        stamps.branchNode(row, outP, 1); stamps.branchNode(row, outN, -1)
        stamps.branchNode(row, inP, -element.gain); stamps.branchNode(row, inN, element.gain)
        stamps.nodeBranch(outP, row, 1); stamps.nodeBranch(outN, row, -1)
        break
      }
      case 'D':
      case 'DZ':
      case 'Q':
      case 'M':
      case 'OPAMP':
      case 'REG':
      case 'NAND':
        break
      default:
        break
    }
  }
}

function stampNonlinear(stamps, prepared, x) {
  const vt = vtAt(prepared.temperatureC)
  for (const primitive of prepared.primitives) {
    const element = primitive.element
    switch (primitive.type) {
      case 'D': {
        const [a, k] = primitive.nodes
        const vd = stamps.voltage(x, a) - stamps.voltage(x, k)
        const model = diodeState(vd, isAt(element.isA, prepared.temperatureC), element.n, vt, element.rsOhm)
        const g = model.conductance
        stamps.g(a, k, g)
        const constant = g * vd - model.current
        stamps.rhs(a, k, constant)
        break
      }
      case 'DZ': {
        const [a, k] = primitive.nodes
        const vd = stamps.voltage(x, a) - stamps.voltage(x, k)
        const model = zenerState(vd, isAt(element.isA, prepared.temperatureC), element.n, vt, element.rsOhm, element.breakdownV)
        const g = model.conductance
        stamps.g(a, k, g)
        stamps.rhs(a, k, g * vd - model.current)
        break
      }
      case 'Q': {
        const [c, b, e] = primitive.nodes
        const vbe = stamps.voltage(x, b) - stamps.voltage(x, e)
        const vbc = stamps.voltage(x, b) - stamps.voltage(x, c)
        const vce = stamps.voltage(x, c) - stamps.voltage(x, e)
        const model = bjtState(vbe, vbc, vce, { ...element, temperatureC: prepared.temperatureC }, vt)
        const terminalNodes = [c, b, e]
        const v0 = terminalNodes.map((node) => stamps.voltage(x, node))
        for (let i = 0; i < 3; i += 1) {
          for (let j = 0; j < 3; j += 1) stamps.jacobian(terminalNodes[i], terminalNodes[j], model.J[i][j])
          const constant = model.J[i][0] * v0[0] + model.J[i][1] * v0[1] + model.J[i][2] * v0[2] - model.currents[i]
          stamps.rhs(terminalNodes[i], null, constant)
        }
        break
      }
      case 'M': {
        const [d, g, s] = primitive.nodes
        const vgs = stamps.voltage(x, g) - stamps.voltage(x, s)
        const vds = stamps.voltage(x, d) - stamps.voltage(x, s)
        const model = mosState(vgs, vds, element)
        // Id flows d -> s. The gate draws no current but controls the channel, so the Jacobian is
        // intentionally asymmetric: stamping it with a symmetric conductance would be wrong.
        stamps.jacobian(d, d, model.gds)
        stamps.jacobian(d, s, -model.gds - model.gm)
        stamps.jacobian(d, g, model.gm)
        stamps.jacobian(s, d, -model.gds)
        stamps.jacobian(s, s, model.gds + model.gm)
        stamps.jacobian(s, g, -model.gm)
        const constant = model.gds * vds + model.gm * vgs - model.current
        stamps.rhs(d, null, constant)
        stamps.rhs(s, null, -constant)
        break
      }
      case 'OPAMP': {
        const [out, p, n] = primitive.nodes, row = primitive.branchIndex
        const vp = stamps.voltage(x, p), vn = stamps.voltage(x, n)
        const raw = element.gain * (vp - vn)
        const limited = clamp(raw, element.vee, element.vcc)
        const effective = raw > element.vee && raw < element.vcc ? element.gain : 0
        stamps.branchNode(row, out, 1)
        stamps.branchNode(row, p, -effective)
        stamps.branchNode(row, n, effective)
        stamps.branchRhs(row, limited - effective * (vp - vn))
        stamps.nodeBranch(out, row, 1)
        break
      }
      case 'REG': {
        const [input, gnd, out] = primitive.nodes, row = primitive.branchIndex
        const vin = stamps.voltage(x, input)
        const regulating = vin > element.vreg + element.dropoutV
        const target = regulating ? element.vreg : Math.max(0, vin - element.dropoutV)
        const slope = regulating ? 0 : 1
        stamps.branchNode(row, out, 1)
        stamps.branchNode(row, input, -slope)
        stamps.branchRhs(row, target - slope * vin)
        stamps.nodeBranch(out, row, 1)
        stamps.rhs(input, gnd, -element.quiescentA)
        break
      }
      case 'NAND': {
        const [out, a, b] = primitive.nodes, row = primitive.branchIndex
        const highA = stamps.voltage(x, a) > element.vih
        const highB = stamps.voltage(x, b) > element.vih
        const value = highA && highB ? element.vol : element.vcc
        stamps.branchNode(row, out, 1)
        stamps.branchRhs(row, value)
        stamps.nodeBranch(out, row, 1)
        break
      }
      default:
        break
    }
  }
}

function initialState() {
  return { capacitors: new Map(), inductors: new Map(), batteries: new Map(), diodeJunctions: new Map() }
}

function solvePoint(prepared, xGuess, mode, t, dt, state) {
  const size = prepared.size
  let x = xGuess ? Float64Array.from(xGuess) : vector(size)
  let converged = false, iterations = 0
  for (iterations = 0; iterations < 120; iterations += 1) {
    const stamps = new Stamps(prepared)
    stampLinear(stamps, prepared, x, mode, t, dt, state)
    stampNonlinear(stamps, prepared, x)
    for (let i = 0; i < prepared.nodeCount; i += 1) stamps.A[i][i] += GMIN
    const next = solveLinear(stamps.A, stamps.z)
    let maxDelta = 0
    for (let i = 0; i < size; i += 1) maxDelta = Math.max(maxDelta, Math.abs(next[i] - x[i]))
    if (maxDelta < 1e-7) { x = next; converged = true; break }
    // Damped Newton: limit a single step to 1 V per node and 0.5 A per branch.
    if (maxDelta > 1) {
      const scale = 1 / maxDelta
      for (let i = 0; i < size; i += 1) x[i] += (next[i] - x[i]) * scale
    } else x = next
  }
  if (!converged) throw new SimulationError('The solver did not converge. Check for a floating node, an ideal source short, or an unsupported feedback loop.', { iterations })
  return { x, iterations }
}

// ---------------------------------------------------------------------------------------------
// Result extraction.

function sampleElements(prepared, x, state, mode, dt, t = 0) {
  const byId = new Map()
  const v = (node) => stampsVoltage(prepared, x, node)
  for (const primitive of prepared.primitives) {
    const element = primitive.element
    if (!element) continue
    const entry = byId.get(element.id) ?? { current: 0, voltage: 0, power: 0, parts: [] }
    if (primitive.type === 'R') {
      const voltage = v(primitive.nodes[0]) - v(primitive.nodes[1])
      const current = voltage / Math.max(1e-9, primitive.value)
      if (element.kind === 'BAT' && primitive.part === 'internal') {
        // The internal resistor runs from the internal node to the positive terminal. Positive
        // discharge current leaves the pack terminal into the circuit.
        const discharge = (v(primitive.nodes[0]) - v(element.nodes[0])) / Math.max(1e-9, primitive.value)
        entry.current = discharge
        entry.voltage = v(element.nodes[0]) - v(element.nodes[1])
        entry.power = entry.voltage * discharge
        entry.parts.push({ id: primitive.id, current: discharge, voltage: entry.voltage, power: entry.power, value: primitive.value, part: 'internal' })
      } else if (element.kind === 'V' && primitive.part === 'output') {
        const delivered = (v(primitive.nodes[0]) - v(primitive.nodes[1])) / Math.max(1e-9, primitive.value)
        entry.current = delivered
        entry.voltage = v(element.nodes[0]) - v(element.nodes[1])
        entry.power = entry.voltage * delivered
        entry.parts.push({ id: primitive.id, current: delivered, voltage: entry.voltage, power: entry.power, value: primitive.value, part: 'output' })
      } else {
        entry.current += current; entry.voltage = voltage; entry.power += current * voltage
        entry.parts.push({ id: primitive.id, current, voltage, power: current * voltage, value: primitive.value, part: primitive.part })
      }
    } else if (primitive.type === 'C') {
      const voltage = v(primitive.nodes[0]) - v(primitive.nodes[1])
      const previous = state.capacitors.get(primitive.id) ?? 0
      const current = mode === 'tran' ? primitive.value / dt * (voltage - previous) : 0
      entry.current += current; entry.voltage = voltage; entry.power += current * voltage
      entry.parts.push({ id: primitive.id, current, voltage, power: current * voltage, value: primitive.value })
    } else if (primitive.type === 'L') {
      const voltage = v(primitive.nodes[0]) - v(primitive.nodes[1])
      const current = x[prepared.nodeCount + primitive.branchIndex]
      entry.current += current; entry.voltage = voltage; entry.power += voltage * current
      entry.parts.push({ id: primitive.id, current, voltage, power: voltage * current, value: primitive.value })
    } else if (primitive.type === 'V') {
      const voltage = v(primitive.nodes[0]) - v(primitive.nodes[1])
      if (primitive.battery) {
        entry.ocv = batteryOcv({ ...primitive.battery, soc: state.batteries.get(element.id)?.soc ?? primitive.battery.soc })
      } else if (element.kind === 'V' && finite(element.outputOhm, 0) > 0) {
        entry.voltage = v(element.nodes[0]) - v(element.nodes[1])
      } else {
        const current = x[prepared.nodeCount + primitive.branchIndex]
        entry.current += current; entry.voltage = voltage; entry.power += voltage * current
        entry.parts.push({ id: primitive.id, current, voltage, power: voltage * current })
      }
    } else if (primitive.type === 'I') {
      const voltage = v(primitive.nodes[0]) - v(primitive.nodes[1])
      const current = sourceValue(primitive.source, t, mode)
      entry.current += current; entry.voltage = voltage; entry.power += voltage * current
      entry.parts.push({ id: primitive.id, current, voltage, power: voltage * current })
    } else if (primitive.type === 'D' || primitive.type === 'DZ') {
      const voltage = v(primitive.nodes[0]) - v(primitive.nodes[1])
      const model = primitive.type === 'D'
        ? diodeState(voltage, isAt(element.isA, prepared.temperatureC), element.n, vtAt(prepared.temperatureC), element.rsOhm)
        : zenerState(voltage, isAt(element.isA, prepared.temperatureC), element.n, vtAt(prepared.temperatureC), element.rsOhm, element.breakdownV)
      entry.current += model.current; entry.voltage = voltage; entry.power += model.current * voltage
      entry.parts.push({ id: primitive.id, current: model.current, voltage, power: model.current * voltage })
    } else if (primitive.type === 'Q') {
      const [c, b, e] = primitive.nodes
      const model = bjtState(v(b) - v(e), v(b) - v(c), v(c) - v(e), { ...element, temperatureC: prepared.temperatureC }, vtAt(prepared.temperatureC))
      const collectorPower = (v(c) - v(e)) * model.currents[0] + (v(b) - v(e)) * model.currents[1]
      entry.current += model.currents[0]; entry.voltage = v(c) - v(e); entry.power += collectorPower
      entry.parts.push({ id: primitive.id, current: model.currents[0], voltage: v(c) - v(e), power: collectorPower, baseCurrent: model.currents[1] })
    } else if (primitive.type === 'M') {
      const [d, g, s] = primitive.nodes
      const model = mosState(v(g) - v(s), v(d) - v(s), element)
      entry.current += model.current; entry.voltage = v(d) - v(s); entry.power += (v(d) - v(s)) * model.current
      entry.parts.push({ id: primitive.id, current: model.current, voltage: v(d) - v(s), power: (v(d) - v(s)) * model.current })
    } else if (primitive.type === 'OPAMP') {
      const [out, _p, n] = primitive.nodes
      const current = x[prepared.nodeCount + primitive.branchIndex]
      const supplyPower = Math.abs(current) * Math.max(Math.abs(element.vcc), Math.abs(element.vee))
      entry.current += current; entry.voltage = v(out) - v(n); entry.power += supplyPower
      entry.parts.push({ id: primitive.id, current, voltage: v(out) - v(n), power: supplyPower })
    } else if (primitive.type === 'REG') {
      const [input, gnd, out] = primitive.nodes
      const current = x[prepared.nodeCount + primitive.branchIndex]
      const voltage = v(out) - v(gnd)
      const power = Math.max(0, (v(input) - v(out)) * current) + Math.abs(element.quiescentA * v(input))
      entry.current += current; entry.voltage = voltage; entry.power += power
      entry.parts.push({ id: primitive.id, current, voltage, power })
    } else if (primitive.type === 'NAND') {
      const [out] = primitive.nodes
      const current = x[prepared.nodeCount + primitive.branchIndex]
      entry.current += current; entry.voltage = v(out); entry.power += Math.abs(current * element.vcc)
      entry.parts.push({ id: primitive.id, current, voltage: v(out), power: Math.abs(current * element.vcc) })
    } else if (primitive.type === 'E') {
      const [outP, outN] = primitive.nodes
      const current = x[prepared.nodeCount + primitive.branchIndex]
      entry.current += current; entry.voltage = v(outP) - v(outN); entry.power += (v(outP) - v(outN)) * current
      entry.parts.push({ id: primitive.id, current, voltage: v(outP) - v(outN), power: (v(outP) - v(outN)) * current })
    }
    byId.set(element.id, entry)
  }
  // Battery state: terminal voltage, state of charge and current come from the internal-resistor
  // primitive above, so the report does not double-count the ideal source branch.
  for (const primitive of prepared.primitives) if (primitive.battery) {
    const battery = state.batteries.get(primitive.element.id) ?? { soc: primitive.battery.soc }
    const entry = byId.get(primitive.element.id) ?? { current: 0, voltage: 0, power: 0, parts: [] }
    entry.voltage = v(primitive.element.nodes[0]) - v(primitive.element.nodes[1])
    entry.voltageAtTerminals = entry.voltage
    entry.ocv = batteryOcv({ ...primitive.battery, soc: battery.soc })
    entry.soc = battery.soc
    if (!Number.isFinite(entry.current)) entry.current = 0
    entry.power = entry.voltage * entry.current
    byId.set(primitive.element.id, entry)
  }
  // The public result is keyed by reference designator (V1, R1, D1), with the internal id kept on
  // the entry. A fault element has no unique reference, so it keeps its id.
  const result = {}
  for (const [id, entry] of byId) {
    const element = prepared.elementsById.get(id)
    const reference = element?.reference
    const key = reference && !result[reference] ? reference : id
    entry.elementId = id
    result[key] = entry
  }
  return result
}

function stampsVoltage(prepared, x, node) {
  const index = prepared.nodeIndex.get(node)
  return index == null ? 0 : x[index]
}

function netVoltages(prepared, x) {
  const values = { [prepared.ground]: 0 }
  for (const [name, index] of prepared.nodeIndex) if (!name.startsWith('__')) values[name] = x[index]
  return values
}

function inputRecord(netlist, options, prepared) {
  return {
    version: SIMULATION_VERSION,
    temperatureC: prepared.temperatureC,
    seed: options.seed ?? 42,
    faults: options.faults ?? [],
    ground: prepared.ground,
    netCount: prepared.netlist.nets.length,
    elementCount: prepared.netlist.elements.length,
    options: { ...options, cancel: undefined, progress: undefined },
  }
}

// ---------------------------------------------------------------------------------------------
// Public analyses.

/** DC operating point. Returns one number per net and per element. */
export function runOperatingPoint(netlist, options = {}) {
  const prepared = prepare(netlist, options)
  const state = initialState()
  // Capacitor and inductor initial conditions do not exist at DC; the solver uses open/short.
  const { x, iterations } = solvePoint(prepared, null, 'dc', 0, 1, state)
  let totalPower = 0
  const elements = sampleElements(prepared, x, state, 'dc', 1, 0)
  for (const entry of Object.values(elements)) totalPower += Math.abs(entry.power)
  return {
    type: 'op',
    nets: netVoltages(prepared, x),
    elements,
    totalPowerW: totalPower,
    iterations,
    warnings: [...(netlist.warnings ?? [])],
    inputs: inputRecord(netlist, options, prepared),
  }
}

/** Transient analysis with backward-Euler companion models. */
export function runTransient(netlist, options = {}) {
  const prepared = prepare(netlist, options)
  const dt = Math.max(1e-9, finite(options.dt, 1e-4))
  const stopTime = Math.max(dt, finite(options.stopTime, 0.01))
  if (stopTime / dt > MAX_STEPS) throw new SimulationError(`That run needs ${Math.ceil(stopTime / dt)} steps; the studio limit is ${MAX_STEPS}. Increase the timestep or shorten the run.`)
  const state = initialState()
  const initial = solvePoint(prepared, null, 'dc', 0, dt, state)
  let x = initial.x
  for (const primitive of prepared.primitives) {
    if (primitive.type === 'C') state.capacitors.set(primitive.id, stampsVoltage(prepared, x, primitive.nodes[0]) - stampsVoltage(prepared, x, primitive.nodes[1]))
    if (primitive.type === 'L') state.inductors.set(primitive.id, x[prepared.nodeCount + primitive.branchIndex])
    if (primitive.battery) state.batteries.set(primitive.element.id, { soc: primitive.battery.soc })
  }
  const steps = Math.floor(stopTime / dt + 1e-9)
  const stride = Math.max(1, Math.ceil((steps + 1) / MAX_SAMPLES))
  const time = [], netSeries = {}, elementSeries = {}
  const pushSample = (t) => {
    time.push(t)
    const voltages = netVoltages(prepared, x)
    for (const [name, value] of Object.entries(voltages)) (netSeries[name] ??= []).push(value)
    const elements = sampleElements(prepared, x, state, 'tran', dt, t)
    for (const [id, entry] of Object.entries(elements)) {
      const series = (elementSeries[id] ??= { current: [], voltage: [], power: [], soc: [] })
      series.current.push(entry.current); series.voltage.push(entry.voltage); series.power.push(entry.power); series.soc.push(entry.soc ?? null)
    }
  }
  pushSample(0)
  const events = []
  for (let step = 1; step <= steps; step += 1) {
    if (options.cancel?.()) throw new SimulationError('The simulation was cancelled.')
    const t = step * dt
    const next = solvePoint(prepared, x, 'tran', t, dt, state)
    x = next.x
    // Update dynamic state after the solution: this is the value the next companion model uses.
    for (const primitive of prepared.primitives) {
      if (primitive.type === 'C') state.capacitors.set(primitive.id, stampsVoltage(prepared, x, primitive.nodes[0]) - stampsVoltage(prepared, x, primitive.nodes[1]))
      if (primitive.type === 'L') state.inductors.set(primitive.id, x[prepared.nodeCount + primitive.branchIndex])
      if (primitive.battery) {
        const entry = state.batteries.get(primitive.element.id) ?? { soc: primitive.battery.soc }
        const current = elementCurrent(prepared, x, primitive.element.id)
        const delta = current * dt / Math.max(1e-6, primitive.battery.capacityAh * 3600)
        entry.soc = clamp(entry.soc - delta, 0, 1)
        state.batteries.set(primitive.element.id, entry)
        if (entry.soc <= 0.0001 && !events.some((event) => event.type === 'battery_empty' && event.componentId === primitive.element.id)) events.push({ type: 'battery_empty', t, componentId: primitive.element.id, message: 'Battery state of charge reached 0%; the pack voltage is at its empty value.' })
      }
    }
    if (step % stride === 0 || step === steps) pushSample(t)
    if (options.progress) options.progress(step / steps)
  }
  return {
    type: 'tran',
    time,
    nets: netSeries,
    elements: elementSeries,
    events,
    dt,
    stopTime,
    steps,
    warnings: [...(netlist.warnings ?? [])],
    inputs: inputRecord(netlist, options, prepared),
  }
}

function elementCurrent(prepared, x, elementId) {
  const element = prepared.elementsById.get(elementId)
  if (element?.kind === 'BAT') {
    const internal = prepared.primitives.find((entry) => entry.element?.id === elementId && entry.part === 'internal')
    if (!internal) return 0
    return (stampsVoltage(prepared, x, internal.nodes[0]) - stampsVoltage(prepared, x, element.nodes[0])) / Math.max(1e-9, internal.value)
  }
  const primitive = prepared.primitives.find((entry) => entry.element?.id === elementId && (entry.type === 'R' || entry.type === 'V' || entry.type === 'L') && !entry.part)
    ?? prepared.primitives.find((entry) => entry.element?.id === elementId && (entry.type === 'R' || entry.type === 'V' || entry.type === 'L'))
  if (!primitive) return 0
  if (primitive.type === 'R') return (stampsVoltage(prepared, x, primitive.nodes[0]) - stampsVoltage(prepared, x, primitive.nodes[1])) / Math.max(1e-9, primitive.value)
  return x[prepared.nodeCount + primitive.branchIndex]
}

/** AC small-signal sweep for linear circuits (R, L, C, switches, sources, ideal op-amps). */
export function runAc(netlist, options = {}) {
  const prepared = prepare(netlist, options)
  const nonlinear = prepared.primitives.find((primitive) => ['D', 'DZ', 'Q', 'M', 'REG', 'NAND'].includes(primitive.type))
  if (nonlinear) throw new SimulationError('AC analysis supports linear circuits only: R, L, C, switches, independent sources and op-amps. Use transient analysis for diodes, transistors, regulators and logic gates.')
  const start = Math.max(1e-3, finite(options.startHz, 10))
  const stop = Math.max(start * 1.01, finite(options.stopHz, 1e6))
  const perDecade = clamp(Math.round(finite(options.pointsPerDecade, 20)), 1, 200)
  const count = clamp(Math.ceil(Math.log10(stop / start) * perDecade) + 1, 2, 5000)
  const frequencies = Array.from({ length: count }, (_, index) => start * Math.pow(stop / start, index / (count - 1)))
  const nets = Object.fromEntries(Object.keys(runDcNets(prepared)).map((name) => [name, { mag: [], phase: [], db: [] }]))
  const elementSeries = {}
  for (let frequencyIndex = 0; frequencyIndex < frequencies.length; frequencyIndex += 1) {
    const frequency = frequencies[frequencyIndex]
    if (options.cancel?.()) throw new SimulationError('The AC sweep was cancelled.')
    const omega = 2 * Math.PI * frequency
    const size = prepared.size
    const A = Array.from({ length: size }, () => Array.from({ length: size }, () => ({ re: 0, im: 0 })))
    const z = Array.from({ length: size }, () => ({ re: 0, im: 0 }))
    const ni = (node) => prepared.nodeIndex.get(node) ?? -1
    const stampG = (a, b, re, im = 0) => {
      const ia = ni(a), ib = ni(b)
      if (ia >= 0) { A[ia][ia].re += re; A[ia][ia].im += im }
      if (ib >= 0) { A[ib][ib].re += re; A[ib][ib].im += im }
      if (ia >= 0 && ib >= 0) { A[ia][ib].re -= re; A[ia][ib].im -= im; A[ib][ia].re -= re; A[ib][ia].im -= im }
    }
    const addA = (row, col, re = 0, im = 0) => { if (row >= 0 && col >= 0) { A[row][col].re += re; A[row][col].im += im } }
    const stampBranchNode = (row, node, re, im = 0) => addA(prepared.nodeCount + row, ni(node), re, im)
    const stampNodeBranch = (node, row, re, im = 0) => addA(ni(node), prepared.nodeCount + row, re, im)
    const rhs = (index, re, im = 0) => { z[index].re += re; z[index].im += im }
    for (const primitive of prepared.primitives) {
      const element = primitive.element
      if (primitive.type === 'R') stampG(primitive.nodes[0], primitive.nodes[1], 1 / Math.max(1e-9, primitive.value))
      else if (primitive.type === 'C') stampG(primitive.nodes[0], primitive.nodes[1], 0, omega * primitive.value)
      else if (primitive.type === 'L') {
        const row = primitive.branchIndex
        stampBranchNode(row, primitive.nodes[0], 1); stampBranchNode(row, primitive.nodes[1], -1)
        stampNodeBranch(primitive.nodes[0], row, 1); stampNodeBranch(primitive.nodes[1], row, -1)
        addA(prepared.nodeCount + row, prepared.nodeCount + row, 0, -omega * primitive.value)
      } else if (primitive.type === 'V') {
        const row = primitive.branchIndex
        stampBranchNode(row, primitive.nodes[0], 1); stampBranchNode(row, primitive.nodes[1], -1)
        stampNodeBranch(primitive.nodes[0], row, 1); stampNodeBranch(primitive.nodes[1], row, -1)
        const magnitude = primitive.battery ? 0 : finite(element.acMag, 1)
        const phase = primitive.battery ? 0 : (element.acPhase ?? 0) * Math.PI / 180
        rhs(prepared.nodeCount + row, magnitude * Math.cos(phase), magnitude * Math.sin(phase))
      } else if (primitive.type === 'I') {
        const magnitude = finite(element.acMag, 1), phase = (element.acPhase ?? 0) * Math.PI / 180
        const ia = ni(primitive.nodes[0]), ib = ni(primitive.nodes[1])
        if (ia >= 0) { z[ia].re -= magnitude * Math.cos(phase); z[ia].im -= magnitude * Math.sin(phase) }
        if (ib >= 0) { z[ib].re += magnitude * Math.cos(phase); z[ib].im += magnitude * Math.sin(phase) }
      } else if (primitive.type === 'OPAMP') {
        const row = primitive.branchIndex, [out, p, n] = primitive.nodes
        stampBranchNode(row, out, 1); stampBranchNode(row, p, -element.gain); stampBranchNode(row, n, element.gain)
        stampNodeBranch(out, row, 1)
      } else if (primitive.type === 'E') {
        const row = primitive.branchIndex, [outP, outN, inP, inN] = primitive.nodes
        stampBranchNode(row, outP, 1); stampBranchNode(row, outN, -1); stampBranchNode(row, inP, -element.gain); stampBranchNode(row, inN, element.gain)
        stampNodeBranch(outP, row, 1); stampNodeBranch(outN, row, -1)
      }
    }
    const x = complexSolve(A, z)
    for (const [name, index] of prepared.nodeIndex) {
      if (name.startsWith('__')) continue
      const value = x[index]
      const magnitude = Math.hypot(value.re, value.im)
      const entry = nets[name] ??= { mag: [], phase: [], db: [] }
      entry.mag.push(magnitude); entry.db.push(20 * Math.log10(Math.max(1e-15, magnitude))); entry.phase.push(Math.atan2(value.im, value.re) * 180 / Math.PI)
    }
    for (const primitive of prepared.primitives) if (primitive.type === 'V' && primitive.branchIndex != null && primitive.element) {
      const series = (elementSeries[primitive.element.id] ??= { current: [] })
      series.current.push(x[prepared.nodeCount + primitive.branchIndex])
    }
    const groundEntry = nets[prepared.ground]
    groundEntry.mag.push(0); groundEntry.phase.push(0); groundEntry.db.push(-300)
    if (options.progress) options.progress((frequencyIndex + 1) / count)
  }
  return { type: 'ac', frequencies, nets, elements: elementSeries, warnings: [...(netlist.warnings ?? [])], inputs: inputRecord(netlist, options, prepared) }
}

function runDcNets(prepared) {
  const values = { [prepared.ground]: 0 }
  for (const node of prepared.nodes) if (!node.startsWith('__')) values[node] = 0
  return values
}

/** Monte Carlo: perturb every passive within its tolerance and report the distribution. */
export function runMonteCarlo(netlist, options = {}) {
  const runs = clamp(Math.round(finite(options.runs, 20)), 2, 200)
  const seed = finite(options.seed, 42) >>> 0
  const random = seededRandom(seed)
  const results = []
  const analysis = options.analysis === 'tran' ? 'tran' : 'op'
  for (let run = 0; run < runs; run += 1) {
    const perturbed = { ...netlist, elements: netlist.elements.map((element) => {
      if (!['R', 'C', 'L'].includes(element.kind)) return element
      const tolerance = Math.max(0, finite(element.tolerance, 0.05))
      const factor = 1 + tolerance * (random() * 2 - 1)
      return { ...element, value: element.value * factor }
    }) }
    const result = analysis === 'tran'
      ? runTransient(perturbed, { ...options, seed: seed + run + 1, progress: undefined })
      : runOperatingPoint(perturbed, { ...options, seed: seed + run + 1 })
    results.push({ run, seed: seed + run + 1, result })
    if (options.cancel?.()) throw new SimulationError('The Monte Carlo run was cancelled.')
    if (options.progress) options.progress((run + 1) / runs)
  }
  const source = results[0].result
  const summary = {}
  if (analysis === 'op') {
    for (const name of Object.keys(source.nets)) {
      const values = results.map((entry) => entry.result.nets[name]).filter(Number.isFinite)
      if (!values.length) continue
      const mean = values.reduce((sum, item) => sum + item, 0) / values.length
      const variance = values.reduce((sum, item) => sum + (item - mean) ** 2, 0) / values.length
      summary[name] = { mean, min: Math.min(...values), max: Math.max(...values), stdDev: Math.sqrt(variance) }
    }
  } else {
    for (const name of Object.keys(source.nets)) {
      const last = results.map((entry) => entry.result.nets[name]?.at(-1)).filter(Number.isFinite)
      if (!last.length) continue
      const mean = last.reduce((sum, item) => sum + item, 0) / last.length
      const variance = last.reduce((sum, item) => sum + (item - mean) ** 2, 0) / last.length
      summary[name] = { mean, min: Math.min(...last), max: Math.max(...last), stdDev: Math.sqrt(variance) }
    }
  }
  return { type: 'monteCarlo', analysis, runs, seed, results, summary, inputs: { ...inputRecord(netlist, options, prepare(netlist, options)), runs } }
}

// ---------------------------------------------------------------------------------------------
// Signal analysis.

/** In-place iterative radix-2 FFT; returns the complex spectrum. */
export function fft(samples) {
  let length = 1
  while (length < samples.length) length *= 2
  const re = new Float64Array(length), im = new Float64Array(length)
  for (let i = 0; i < samples.length; i += 1) re[i] = samples[i]
  for (let i = 1, j = 0; i < length; i += 1) {
    let bit = length >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] }
  }
  for (let size = 2; size <= length; size *= 2) {
    const angle = -2 * Math.PI / size
    const wRe = Math.cos(angle), wIm = Math.sin(angle)
    for (let start = 0; start < length; start += size) {
      let curRe = 1, curIm = 0
      for (let offset = 0; offset < size / 2; offset += 1) {
        const a = start + offset, b = a + size / 2
        const tRe = re[b] * curRe - im[b] * curIm, tIm = re[b] * curIm + im[b] * curRe
        re[b] = re[a] - tRe; im[b] = im[a] - tIm
        re[a] += tRe; im[a] += tIm
        const nextRe = curRe * wRe - curIm * wIm
        curIm = curRe * wIm + curIm * wRe; curRe = nextRe
      }
    }
  }
  return { re, im, length }
}

/** Magnitude spectrum of one transient net, in amplitude units. */
export function spectrum(transient, netName, { maxPoints = 2048 } = {}) {
  const series = transient?.nets?.[netName]
  if (!Array.isArray(series) || series.length < 8) return { frequencies: [], magnitudes: [], db: [] }
  let length = Math.min(maxPoints, 1)
  while (length * 2 <= Math.min(maxPoints, series.length)) length *= 2
  const slice = series.slice(-length)
  const mean = slice.reduce((sum, value) => sum + value, 0) / slice.length
  const windowed = slice.map((value, index) => (value - mean) * (0.5 - 0.5 * Math.cos(2 * Math.PI * index / (slice.length - 1))))
  const windowSum = windowed.reduce((sum, value, index) => sum + (0.5 - 0.5 * Math.cos(2 * Math.PI * index / (slice.length - 1))) * 1, 0)
  const { re, im, length: fftLength } = fft(windowed)
  const dt = transient.time.length > 1 ? transient.time[1] - transient.time[0] : 1
  const frequencies = [], magnitudes = [], db = []
  for (let index = 0; index <= fftLength / 2; index += 1) {
    frequencies.push(index / (fftLength * dt))
    const amplitude = index === 0 || index === fftLength / 2 ? Math.hypot(re[index], im[index]) / windowSum : 2 * Math.hypot(re[index], im[index]) / windowSum
    magnitudes.push(amplitude)
    db.push(20 * Math.log10(Math.max(1e-15, amplitude)))
  }
  return { frequencies, magnitudes, db }
}

/** Response metrics for a step-like waveform; used by the oscilloscope and PID-style labs. */
export function responseMetrics(time, signal, target = null) {
  if (!Array.isArray(time) || !Array.isArray(signal) || time.length < 3) return null
  const final = target ?? signal[signal.length - 1]
  const initial = signal[0]
  const span = final - initial
  if (Math.abs(span) < 1e-12) return { final, overshoot: 0, riseTime: null, settlingTime: null, steadyStateError: 0 }
  const direction = Math.sign(span)
  const crossed = (fraction) => {
    const threshold = initial + span * fraction
    for (let index = 0; index < signal.length; index += 1) if (direction > 0 ? signal[index] >= threshold : signal[index] <= threshold) return time[index]
    return null
  }
  const t10 = crossed(0.1), t90 = crossed(0.9)
  const peak = direction > 0 ? Math.max(...signal) : Math.min(...signal)
  const overshoot = Math.max(0, direction * (peak - final) / Math.abs(span)) * 100
  const band = Math.abs(span) * 0.02
  let settlingTime = null
  for (let index = signal.length - 1; index >= 0; index -= 1) if (Math.abs(signal[index] - final) > band) { settlingTime = time[Math.min(signal.length - 1, index + 1)]; break }
  const steadyStateError = Math.abs(final - (target ?? final))
  return { initial, final, peak, overshoot, riseTime: t10 != null && t90 != null ? t90 - t10 : null, settlingTime, steadyStateError }
}

/** Summarise a transient run for the results panel. */
export function summarizeTransient(result) {
  if (!result || result.type !== 'tran') return null
  const netSummaries = {}
  for (const [name, series] of Object.entries(result.nets)) {
    netSummaries[name] = { min: Math.min(...series), max: Math.max(...series), final: series.at(-1) }
  }
  const elementSummaries = {}
  for (const [id, series] of Object.entries(result.elements)) elementSummaries[id] = { peakPowerW: Math.max(...series.power.map(Math.abs)), finalCurrentA: series.current.at(-1) }
  return { netSummaries, elementSummaries, duration: result.time.at(-1) }
}