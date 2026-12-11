/**
 * Electrical Rule Check for the PCB Engineering Studio.
 *
 * ERC works from the netlist, not from pixels: the same connectivity the simulator consumes. Every
 * finding names a target the interface can select, and every finding explains both the problem and
 * a concrete correction. Severity is deliberate: an unconnected input is an error, a single-pin
 * test point is a warning, and an unsupported simulation model is information, not a failure.
 */

import { getComponent } from './library.js'

const PIN_DRIVERS = new Set(['output', 'power_out', 'bidirectional', 'passive'])
const POWER_PIN_NAMES = new Set(['vcc', 'vdd', 'v+', 'v-', 'vin', '3v3', '5v', 'gnd', 'vss', 'in', 'out', 'gnd1', 'gnd2'])
const GROUND_NAMES = new Set(['GND', 'GNDA', 'GNDD', '0', 'VSS'])

function result(severity, code, message, { explanation, recommendation, location = null, target = null, net = null }) {
  return { severity, code, category: 'ERC', message, explanation, recommendation, location, target, net }
}

/** Run ERC. Returns findings sorted by severity and location. */
export function runErc(project, netlist) {
  const findings = []
  const schematic = project.schematic
  const components = schematic.sheets.flatMap((sheet) => sheet.components.map((component) => ({ component, sheet })))
  const definitions = new Map(components.map(({ component }) => [component.id, getComponent(component.type)]))

  for (const error of netlist.errors ?? []) {
    findings.push(result('error', error.code, error.message, {
      explanation: 'Two different names are electrically joined. A single copper net needs one name; otherwise every tool in the flow disagrees about what is connected.',
      recommendation: 'Rename one label or power symbol, or separate the wires that join the two nets.',
      target: { kind: 'net', id: error.net ?? error.names?.[0] ?? null },
      net: error.net ?? null,
    }))
  }

  for (const warning of netlist.warnings ?? []) {
    if (warning.code === 'multiple_grounds') findings.push(result('warning', warning.code, warning.message, { explanation: 'The solver can use only one 0 V reference. Separate grounds are valid in some designs, but they must be joined deliberately.', recommendation: 'Add a net tie or join the ground nets at one point; document the reason if they stay separate.', target: { kind: 'net', id: netlist.ground } }))
  }

  // Nets: connectivity, drive conflicts and single-pin wiring.
  for (const net of netlist.nets) {
    const pins = net.pins ?? []
    const ground = net.ground || GROUND_NAMES.has(net.name.toUpperCase())
    if (pins.length === 0) {
      findings.push(result('warning', 'empty_net', `Net ${net.name} has no component pins.`, {
        explanation: 'A label or power symbol that touches no pin creates a net with nothing to connect. This usually means a wire stops short of its destination.',
        recommendation: 'Extend the wire to the intended pin or delete the unused label.',
        location: net.labels?.[0] ?? net.powerSymbols?.[0] ?? null,
        target: { kind: 'net', id: net.name },
        net: net.name,
      }))
      continue
    }
    if (pins.length === 1 && !ground) {
      const pin = pins[0]
      const definition = definitions.get(pin.componentId)
      const pinDefinition = definition?.pins.find((candidate) => candidate.id === pin.pinId)
      if (pinDefinition?.type !== 'no_connect' && !net.power) {
        findings.push(result('error', 'unconnected_pin', `${pin.reference} pin ${pinDefinition?.name ?? pin.pinId} is the only pin on net ${net.name}.`, {
          explanation: 'A single-pin net connects nothing. It may be a deliberate test point, but most often a wire or junction is missing. The simulator cannot drive an isolated device pin.',
          recommendation: `Wire ${pin.reference} to the intended circuit, or mark the pin as intentionally unconnected.`,
          location: { x: pin.x, y: pin.y, sheetId: pin.sheetId },
          target: { kind: 'pin', id: `${pin.componentId}:${pin.pinId}`, componentId: pin.componentId, pinId: pin.pinId },
          net: net.name,
        }))
      }
    }
    const outputs = pins.filter((pin) => {
      const definition = definitions.get(pin.componentId)
      return definition?.pins.find((candidate) => candidate.id === pin.pinId)?.type === 'output'
    })
    const powerOutputs = pins.filter((pin) => {
      const definition = definitions.get(pin.componentId)
      return definition?.pins.find((candidate) => candidate.id === pin.pinId)?.type === 'power_out'
    })
    if (outputs.length > 1) {
      findings.push(result('error', 'output_conflict', `Net ${net.name} joins ${outputs.length} outputs.`, {
        explanation: 'Two low-impedance outputs fighting each other can overheat a part or corrupt a signal. The simulator may also fail to converge.',
        recommendation: 'Keep one driver and make the others inputs, or separate the outputs with resistors or a buffer.',
        location: outputs[0],
        target: { kind: 'net', id: net.name },
        net: net.name,
      }))
    }
    if (powerOutputs.length > 1) {
      findings.push(result('error', 'power_output_conflict', `Net ${net.name} joins ${powerOutputs.length} power outputs.`, {
        explanation: 'Battery, regulator and supply outputs are not meant to be tied directly together. Their voltages will differ slightly and one source will sink current from the other.',
        recommendation: 'Use one supply, a power mux, or OR-ing diodes; do not parallel ideal supplies without a load-sharing design.',
        location: powerOutputs[0],
        target: { kind: 'net', id: net.name },
        net: net.name,
      }))
    }
    const inputs = pins.filter((pin) => {
      const definition = definitions.get(pin.componentId)
      return definition?.pins.find((candidate) => candidate.id === pin.pinId)?.type === 'input'
    })
    const hasDriver = pins.some((pin) => {
      const definition = definitions.get(pin.componentId)
      return PIN_DRIVERS.has(definition?.pins.find((candidate) => candidate.id === pin.pinId)?.type)
    })
    if (inputs.length && !hasDriver && !net.power && !ground) {
      findings.push(result('warning', 'input_undriven', `Net ${net.name} has inputs but no clear driver.`, {
        explanation: 'An input with no output, power output, bidirectional or passive path has an undefined level. CMOS inputs can float and draw excess current.',
        recommendation: 'Connect the input to a source or add a pull-up/pull-down resistor.',
        location: inputs[0],
        target: { kind: 'net', id: net.name },
        net: net.name,
      }))
    }
  }

  // Components: values, power pins, footprints and simulation coverage.
  for (const { component, sheet } of components) {
    const definition = getComponent(component.type)
    const reference = component.properties?.reference ?? component.id
    const nets = definition.pins.map((pin) => ({ pin, net: netlist.pinNets[`${component.id}:${pin.id}`] ?? null }))
    for (const { pin, net } of nets) {
      if (!net) {
        findings.push(result('error', 'unconnected_pin', `${reference} pin ${pin.name} is unconnected.`, {
          explanation: 'The pin touches no wire, label or other pin, so it has no electrical net. The netlist cannot route or simulate it.',
          recommendation: `Draw a wire from ${reference} pin ${pin.name} to the intended net, or mark it as intentionally unconnected.`,
          location: { x: component.x, y: component.y, sheetId: sheet.id },
          target: { kind: 'pin', id: `${component.id}:${pin.id}`, componentId: component.id, pinId: pin.id },
        }))
        continue
      }
      const pinName = String(pin.name).toLowerCase()
      const netRecord = netlist.nets.find((candidate) => candidate.name === net)
      if (POWER_PIN_NAMES.has(pinName) && !netRecord?.power && !netRecord?.ground) {
        findings.push(result('warning', 'power_pin_signal_net', `${reference} ${pin.name} is on signal net ${net}.`, {
          explanation: 'A supply or ground pin is connected to a net that is not marked as power or ground. This may be intentional (a switched rail), but it should be named and reviewed.',
          recommendation: 'Rename the net or add a power symbol if this is a supply; otherwise verify the connection.',
          location: { x: component.x, y: component.y, sheetId: sheet.id },
          target: { kind: 'pin', id: `${component.id}:${pin.id}`, componentId: component.id, pinId: pin.id },
          net,
        }))
      }
    }
    if (['resistor', 'capacitor', 'inductor', 'potentiometer'].includes(component.type)) {
      const value = Number(component.properties?.value)
      if (!Number.isFinite(value) || value <= 0) {
        findings.push(result('error', 'invalid_value', `${reference} has no positive value.`, {
          explanation: 'A passive with a zero, negative or missing value cannot be simulated or manufactured as specified.',
          recommendation: 'Set a positive value in the properties panel.',
          location: { x: component.x, y: component.y, sheetId: sheet.id },
          target: { kind: 'component', id: component.id },
        }))
      }
    }
    if (definition.footprints.length && !component.footprint) {
      findings.push(result('warning', 'missing_footprint', `${reference} has no footprint.`, {
        explanation: 'A schematic part without a footprint cannot be placed on the PCB or included correctly in the BOM.',
        recommendation: 'Choose a footprint in the properties panel.',
        location: { x: component.x, y: component.y, sheetId: sheet.id },
        target: { kind: 'component', id: component.id },
      }))
    }
    if (definition.simulation?.status === 'none' && definition.simulation.note && !['vcc', 'ground'].includes(component.type)) {
      findings.push(result('info', 'simulation_unsupported', `${reference} (${definition.name}) is not simulated.`, {
        explanation: definition.simulation.note,
        recommendation: 'Check connectivity and datasheet values around this part; simulate the surrounding circuit with supported elements.',
        location: { x: component.x, y: component.y, sheetId: sheet.id },
        target: { kind: 'component', id: component.id },
      }))
    }
  }

  return sortFindings(findings)
}

export function sortFindings(findings) {
  const rank = { error: 0, warning: 1, info: 2 }
  return [...findings].sort((a, b) => (rank[a.severity] ?? 3) - (rank[b.severity] ?? 3) || String(a.code).localeCompare(String(b.code)))
}

export function ercSummary(findings) {
  return { errors: findings.filter((item) => item.severity === 'error').length, warnings: findings.filter((item) => item.severity === 'warning').length, info: findings.filter((item) => item.severity === 'info').length, total: findings.length }
}