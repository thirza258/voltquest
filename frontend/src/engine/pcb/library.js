/**
 * PCB component library: symbols, pads, electrical characteristics and simulation models.
 *
 * A component definition is data, not a React component. The schematic editor, netlist builder,
 * SPICE mapper, ERC, footprint placement and BOM all read the same definition, so a part cannot
 * mean different things in different views. Symbol geometry is in millimetres on a 2.54 mm grid;
 * footprint geometry and every physical quantity are in SI units (metres, ohms, farads, henrys).
 */

const pin = (id, name, number, at, dir, type = 'passive') => ({ id, name, number, at, dir, type })
const line = (...points) => ({ kind: 'line', points })
const rect = (x, y, w, h, fill = 'none') => ({ kind: 'rect', x, y, w, h, fill })
const circle = (x, y, r, fill = 'none') => ({ kind: 'circle', x, y, r, fill })
const poly = (points, fill = 'none') => ({ kind: 'poly', points, fill })
const text = (x, y, value, size = 2.2, anchor = 'middle') => ({ kind: 'text', x, y, value, size, anchor })

const SYMBOLS = {
  resistor: {
    width: 10.16, height: 5.08,
    shapes: [rect(-2.54, -1.27, 5.08, 2.54)],
    pins: [pin('1', '1', '1', [-5.08, 0], 'left'), pin('2', '2', '2', [5.08, 0], 'right')],
  },
  capacitor: {
    width: 10.16, height: 5.08,
    shapes: [line([-0.635, -2.54], [-0.635, 2.54]), line([0.635, -2.54], [0.635, 2.54])],
    pins: [pin('1', '1', '1', [-5.08, 0], 'left'), pin('2', '2', '2', [5.08, 0], 'right')],
  },
  inductor: {
    width: 10.16, height: 5.08,
    shapes: [poly([[-2.54, 1.27], [-1.27, -1.27], [0, 1.27], [1.27, -1.27], [2.54, 1.27]])],
    pins: [pin('1', '1', '1', [-5.08, 0], 'left'), pin('2', '2', '2', [5.08, 0], 'right')],
  },
  diode: {
    width: 10.16, height: 5.08,
    shapes: [poly([[-1.27, -2.54], [-1.27, 2.54], [1.27, 0]], 'currentColor'), line([1.27, -2.54], [1.27, 2.54])],
    pins: [pin('1', 'A', '1', [-5.08, 0], 'left'), pin('2', 'K', '2', [5.08, 0], 'right')],
  },
  led: {
    width: 10.16, height: 7.62,
    shapes: [poly([[-1.27, -2.54], [-1.27, 2.54], [1.27, 0]], 'currentColor'), line([1.27, -2.54], [1.27, 2.54]),
      line([2.54, -3.81], [4.57, -5.84]), poly([[4.57, -5.84], [3.56, -5.59], [4.32, -5.08]]),
      line([3.81, -2.54], [5.84, -4.57]), poly([[5.84, -4.57], [4.83, -4.32], [5.59, -3.81]])],
    pins: [pin('1', 'A', '1', [-5.08, 0], 'left'), pin('2', 'K', '2', [5.08, 0], 'right')],
  },
  zener: {
    width: 10.16, height: 5.08,
    shapes: [poly([[-1.27, -2.54], [-1.27, 2.54], [1.27, 0]], 'currentColor'), line([1.27, -2.54], [1.27, 2.54]),
      line([1.27, -2.54], [0.762, -3.302]), line([1.27, 2.54], [1.778, 3.302])],
    pins: [pin('1', 'A', '1', [-5.08, 0], 'left'), pin('2', 'K', '2', [5.08, 0], 'right')],
  },
  npn: {
    width: 12.7, height: 12.7,
    shapes: [circle(0, 0, 3.81), line([-5.08, 0], [-1.27, 0]), line([-1.27, -2.54], [-1.27, 2.54]),
      line([-1.27, -1.27], [2.54, -3.81]), line([-1.27, 1.27], [2.54, 3.81]),
      poly([[2.54, 3.81], [1.27, 3.302], [2.032, 2.286]], 'currentColor')],
    pins: [pin('b', 'B', '2', [-5.08, 0], 'left', 'input'), pin('c', 'C', '1', [2.54, -5.08], 'up', 'output'), pin('e', 'E', '3', [2.54, 5.08], 'down', 'output')],
  },
  nmos: {
    width: 12.7, height: 12.7,
    shapes: [circle(0, 0, 3.81), line([-5.08, 0], [-2.54, 0]), line([-2.54, -2.54], [-2.54, 2.54]),
      line([-1.27, -2.54], [-1.27, -1.27]), line([-1.27, -0.635], [-1.27, 0.635]), line([-1.27, 1.27], [-1.27, 2.54]),
      line([-1.27, -1.905], [2.54, -1.905]), line([-1.27, 1.905], [2.54, 1.905]),
      line([2.54, -3.81], [2.54, -1.905]), line([2.54, 1.905], [2.54, 3.81]),
      line([2.54, 0], [3.81, 0]), line([3.81, -0.635], [3.81, 0.635])],
    pins: [pin('g', 'G', '1', [-5.08, 0], 'left', 'input'), pin('d', 'D', '2', [2.54, -5.08], 'up', 'output'), pin('s', 'S', '3', [2.54, 5.08], 'down', 'output')],
  },
  opamp: {
    width: 17.78, height: 17.78,
    shapes: [poly([[-5.08, -5.08], [-5.08, 5.08], [5.08, 0]]),
      text(-3.3, -2.2, '+', 2.4), text(-3.3, 2.2, '−', 2.4)],
    pins: [pin('in+', '+', '3', [-7.62, -2.54], 'left', 'input'), pin('in-', '−', '2', [-7.62, 2.54], 'left', 'input'),
      pin('out', 'OUT', '6', [7.62, 0], 'right', 'output'), pin('v+', 'V+', '7', [0, -7.62], 'up', 'power_in'), pin('v-', 'V−', '4', [0, 7.62], 'down', 'power_in')],
  },
  timer555: {
    width: 15.24, height: 20.32,
    shapes: [rect(-5.08, -7.62, 10.16, 15.24), text(0, -8.9, '555', 2.4)],
    pins: [pin('gnd', 'GND', '1', [-7.62, -5.08], 'left', 'power_in'), pin('trig', 'TRIG', '2', [-7.62, -2.54], 'left', 'input'),
      pin('out', 'OUT', '3', [-7.62, 0], 'left', 'output'), pin('reset', 'RESET', '4', [-7.62, 2.54], 'left', 'input'),
      pin('vcc', 'VCC', '8', [7.62, -5.08], 'right', 'power_in'), pin('disch', 'DISCH', '7', [7.62, -2.54], 'right', 'passive'),
      pin('thres', 'THRES', '6', [7.62, 0], 'right', 'input'), pin('ctrl', 'CTRL', '5', [7.62, 2.54], 'right', 'input')],
  },
  logic_nand: {
    width: 12.7, height: 12.7,
    shapes: [rect(-3.81, -5.08, 7.62, 10.16), text(0, -6.35, 'NAND', 1.9), circle(5.08, 0, 0.762)],
    pins: [pin('a', '1A', '1', [-6.35, -2.54], 'left', 'input'), pin('b', '1B', '2', [-6.35, 2.54], 'left', 'input'),
      pin('y', '1Y', '3', [6.35, 0], 'right', 'output'), pin('vcc', 'VCC', '14', [0, -7.62], 'up', 'power_in'), pin('gnd', 'GND', '7', [0, 7.62], 'down', 'power_in')],
  },
  regulator: {
    width: 15.24, height: 10.16,
    shapes: [rect(-5.08, -3.81, 10.16, 7.62), text(0, 0.7, 'REG', 2.2)],
    pins: [pin('in', 'IN', '1', [-7.62, 0], 'left', 'power_in'), pin('gnd', 'GND', '2', [0, 6.35], 'down', 'power_in'), pin('out', 'OUT', '3', [7.62, 0], 'right', 'power_out')],
  },
  vsource: {
    width: 10.16, height: 17.78,
    shapes: [circle(0, 0, 3.81), line([0, -3.81], [0, -7.62]), line([0, 3.81], [0, 7.62]),
      text(0, -1.6, '+', 2.6), text(0, 2.3, '−', 2.6)],
    pins: [pin('+', '+', '1', [0, -7.62], 'up', 'power_out'), pin('-', '−', '2', [0, 7.62], 'down', 'power_out')],
  },
  isource: {
    width: 10.16, height: 17.78,
    shapes: [circle(0, 0, 3.81), line([0, -3.81], [0, -7.62]), line([0, 3.81], [0, 7.62]),
      line([0, 2.54], [0, -2.54]), poly([[0, -2.54], [-0.9, -1.27], [0.9, -1.27]], 'currentColor')],
    pins: [pin('+', '+', '1', [0, -7.62], 'up', 'power_out'), pin('-', '−', '2', [0, 7.62], 'down', 'power_out')],
  },
  battery: {
    width: 7.62, height: 15.24,
    shapes: [line([-2.54, -2.54], [2.54, -2.54]), line([-1.27, -0.635], [1.27, -0.635]),
      line([-2.54, 0.635], [2.54, 0.635]), line([-1.27, 2.54], [1.27, 2.54]),
      text(1.9, -3.3, '+', 2.4), text(2.8, -2.54, '', 2.2)],
    pins: [pin('+', '+', '1', [0, -7.62], 'up', 'power_out'), pin('-', '−', '2', [0, 7.62], 'down', 'power_out')],
  },
  vcc: {
    width: 5.08, height: 5.08,
    shapes: [line([0, 0], [0, -2.54]), poly([[0, -2.54], [-1.016, -1.27], [1.016, -1.27]], 'currentColor'), text(0, -3.9, 'VCC', 1.8)],
    pins: [pin('1', 'VCC', '1', [0, 0], 'up', 'power_in')],
    power: true,
  },
  ground: {
    width: 5.08, height: 5.08,
    shapes: [line([0, 0], [0, 2.54]), line([-2.032, 2.54], [2.032, 2.54]), line([-1.27, 3.302], [1.27, 3.302]), line([-0.508, 4.064], [0.508, 4.064])],
    pins: [pin('1', 'GND', '1', [0, 0], 'down', 'power_in')],
    power: true,
  },
  connector2: {
    width: 7.62, height: 7.62,
    shapes: [rect(-2.54, -3.81, 5.08, 7.62), circle(-1.27, 0, 0.6), circle(1.27, 0, 0.6)],
    pins: [pin('1', '1', '1', [-5.08, 0], 'left'), pin('2', '2', '2', [5.08, 0], 'right')],
  },
  header4: {
    width: 10.16, height: 12.7,
    shapes: [rect(-2.54, -5.08, 5.08, 10.16), ...[-3.81, -1.27, 1.27, 3.81].map((y) => circle(0, y, 0.5))],
    pins: [1, 2, 3, 4].map((n) => pin(String(n), String(n), String(n), [5.08, -3.81 + (n - 1) * 2.54], 'right')),
  },
  terminal2: {
    width: 10.16, height: 7.62,
    shapes: [rect(-3.81, -3.81, 7.62, 7.62), circle(-1.905, 0, 1.0), circle(1.905, 0, 1.0)],
    pins: [pin('1', '1', '1', [-6.35, 0], 'left'), pin('2', '2', '2', [6.35, 0], 'right')],
  },
  esp32_module: {
    width: 22.86, height: 30.48,
    shapes: [rect(-7.62, -11.43, 15.24, 22.86), rect(-3.81, -5.08, 7.62, 10.16), text(0, -12.7, 'ESP32', 2.2)],
    pins: [
      pin('3v3', '3V3', '1', [-10.16, -7.62], 'left', 'power_out'), pin('gnd1', 'GND', '2', [-10.16, -5.08], 'left', 'power_in'),
      pin('en', 'EN', '3', [-10.16, -2.54], 'left', 'input'), pin('io4', 'IO4', '4', [-10.16, 0], 'left', 'bidirectional'),
      pin('io5', 'IO5', '5', [-10.16, 2.54], 'left', 'bidirectional'), pin('io18', 'IO18', '6', [-10.16, 5.08], 'left', 'bidirectional'),
      pin('vin', 'VIN', '7', [10.16, -7.62], 'right', 'power_in'), pin('gnd2', 'GND', '8', [10.16, -5.08], 'right', 'power_in'),
      pin('io19', 'IO19', '9', [10.16, -2.54], 'right', 'bidirectional'), pin('io21', 'IO21', '10', [10.16, 0], 'right', 'bidirectional'),
      pin('tx', 'TX0', '11', [10.16, 2.54], 'right', 'output'), pin('rx', 'RX0', '12', [10.16, 5.08], 'right', 'input'),
    ],
  },
  arduino_nano: {
    width: 20.32, height: 27.94,
    shapes: [rect(-6.35, -10.16, 12.7, 20.32), text(0, -11.43, 'NANO', 2.0)],
    pins: [
      pin('5v', '5V', '1', [-8.89, -7.62], 'left', 'power_out'), pin('gnd1', 'GND', '2', [-8.89, -5.08], 'left', 'power_in'),
      pin('a0', 'A0', '3', [-8.89, -2.54], 'left', 'input'), pin('d9', 'D9', '4', [-8.89, 0], 'left', 'bidirectional'),
      pin('d13', 'D13', '5', [-8.89, 2.54], 'left', 'bidirectional'),
      pin('vin', 'VIN', '6', [8.89, -7.62], 'right', 'power_in'), pin('gnd2', 'GND', '7', [8.89, -5.08], 'right', 'power_in'),
      pin('a1', 'A1', '8', [8.89, -2.54], 'right', 'input'), pin('d10', 'D10', '9', [8.89, 0], 'right', 'bidirectional'),
      pin('d11', 'D11', '10', [8.89, 2.54], 'right', 'bidirectional'),
    ],
  },
  sensor_dht: {
    width: 10.16, height: 10.16,
    shapes: [rect(-3.81, -5.08, 7.62, 10.16), text(0, 0.7, 'DHT', 1.8)],
    pins: [pin('vcc', 'VCC', '1', [-5.08, -2.54], 'left', 'power_in'), pin('data', 'DATA', '2', [-5.08, 0], 'left', 'output'),
      pin('gnd', 'GND', '3', [-5.08, 2.54], 'left', 'power_in')],
  },
  switch_spst: {
    width: 12.7, height: 7.62,
    shapes: [circle(-2.54, 0, 0.6), circle(2.54, 0, 0.6), line([-2.54, 0], [2.54, -2.54])],
    pins: [pin('1', '1', '1', [-5.08, 0], 'left'), pin('2', '2', '2', [5.08, 0], 'right')],
  },
  potentiometer: {
    width: 12.7, height: 10.16,
    shapes: [rect(-2.54, -1.27, 5.08, 2.54), line([0, -1.27], [0, -5.08]), poly([[0, -5.08], [-0.762, -3.81], [0.762, -3.81]], 'currentColor')],
    pins: [pin('1', '1', '1', [-5.08, 0], 'left'), pin('3', '3', '3', [5.08, 0], 'right'), pin('2', '2', '2', [0, -5.08], 'up')],
  },
  fuse: {
    width: 10.16, height: 5.08,
    shapes: [rect(-2.54, -1.27, 5.08, 2.54), line([-2.54, 0], [2.54, 0])],
    pins: [pin('1', '1', '1', [-5.08, 0], 'left'), pin('2', '2', '2', [5.08, 0], 'right')],
  },
  buck_module: {
    width: 15.24, height: 12.7,
    shapes: [rect(-5.08, -5.08, 10.16, 10.16), text(0, 0.7, 'BUCK', 1.8)],
    pins: [pin('in', 'IN', '1', [-7.62, -2.54], 'left', 'power_in'), pin('gnd1', 'GND', '2', [-7.62, 2.54], 'left', 'power_in'),
      pin('out', 'OUT', '3', [7.62, -2.54], 'right', 'power_out'), pin('gnd2', 'GND', '4', [7.62, 2.54], 'right', 'power_in'),
      pin('en', 'EN', '5', [0, 8.89], 'down', 'input')],
  },
}

// ---------------------------------------------------------------------------------------------
// Footprints. Pad positions are millimetres in the definition, converted to metres at load.

function pad(number, x, y, w, h, { shape = 'rect', layer = 'top', drill = null } = {}) {
  return { number: String(number), x: x / 1000, y: y / 1000, w: w / 1000, h: h / 1000, shape, layer, drill: drill == null ? null : drill / 1000 }
}

function footprint(id, name, { pads, bodyW, bodyH, heightMm, drawing = [] }) {
  return { id, name, pads, body: { w: bodyW / 1000, h: bodyH / 1000 }, heightM: heightMm / 1000, drawing }
}

const FOOTPRINTS = {
  R_0805: footprint('R_0805', '0805 resistor', {
    pads: [pad(1, -1.0, 0, 1.2, 1.4), pad(2, 1.0, 0, 1.2, 1.4)],
    bodyW: 2.0, bodyH: 1.25, heightMm: 0.6,
  }),
  C_0805: footprint('C_0805', '0805 capacitor', {
    pads: [pad(1, -1.0, 0, 1.2, 1.4), pad(2, 1.0, 0, 1.2, 1.4)],
    bodyW: 2.0, bodyH: 1.25, heightMm: 1.1,
  }),
  L_0805: footprint('L_0805', '0805 inductor', {
    pads: [pad(1, -1.0, 0, 1.2, 1.4), pad(2, 1.0, 0, 1.2, 1.4)],
    bodyW: 2.0, bodyH: 1.25, heightMm: 0.9,
  }),
  D_SOD123: footprint('D_SOD123', 'SOD-123 diode', {
    pads: [pad(1, -1.5, 0, 1.2, 1.4), pad(2, 1.5, 0, 1.2, 1.4)],
    bodyW: 2.7, bodyH: 1.5, heightMm: 1.1,
  }),
  SOT23: footprint('SOT23', 'SOT-23 transistor', {
    pads: [pad(1, -1.0, 1.0, 1.0, 1.0), pad(2, 1.0, 1.0, 1.0, 1.0), pad(3, 0, -1.0, 1.0, 1.0)],
    bodyW: 3.0, bodyH: 3.0, heightMm: 1.1,
  }),
  TO220: footprint('TO220', 'TO-220 vertical regulator', {
    pads: [pad(1, -2.54, 0, 1.8, 1.8, { shape: 'circle', layer: 'through', drill: 0.9 }), pad(2, 0, 0, 1.8, 1.8, { shape: 'circle', layer: 'through', drill: 0.9 }), pad(3, 2.54, 0, 1.8, 1.8, { shape: 'circle', layer: 'through', drill: 0.9 })],
    bodyW: 10.2, bodyH: 4.6, heightMm: 10.0,
  }),
  DIP8: footprint('DIP8', 'DIP-8 through-hole', {
    pads: Array.from({ length: 8 }, (_, i) => pad(i + 1, (i < 4 ? -1 : 1) * 3.81, (i % 4) * 2.54 - 3.81, 1.7, 1.7, { shape: 'circle', layer: 'through', drill: 0.8 })),
    bodyW: 9.8, bodyH: 7.4, heightMm: 4.0,
  }),
  DIP14: footprint('DIP14', 'DIP-14 through-hole', {
    pads: Array.from({ length: 14 }, (_, i) => pad(i + 1, (i < 7 ? -1 : 1) * 3.81, (i % 7) * 2.54 - 7.62, 1.7, 1.7, { shape: 'circle', layer: 'through', drill: 0.8 })),
    bodyW: 9.8, bodyH: 17.8, heightMm: 4.0,
  }),
  Battery_2: footprint('Battery_2', '2-pin battery holder', {
    pads: [pad(1, -5.0, 0, 2.0, 2.0, { shape: 'circle', layer: 'through', drill: 1.0 }), pad(2, 5.0, 0, 2.0, 2.0, { shape: 'circle', layer: 'through', drill: 1.0 })],
    bodyW: 20.0, bodyH: 10.0, heightMm: 8.0,
  }),
  PinHeader_1x02: footprint('PinHeader_1x02', '1×02 pin header', {
    pads: [pad(1, 0, -1.27, 1.7, 1.7, { shape: 'circle', layer: 'through', drill: 0.8 }), pad(2, 0, 1.27, 1.7, 1.7, { shape: 'circle', layer: 'through', drill: 0.8 })],
    bodyW: 2.54, bodyH: 5.08, heightMm: 8.5,
  }),
  PinHeader_1x04: footprint('PinHeader_1x04', '1×04 pin header', {
    pads: Array.from({ length: 4 }, (_, i) => pad(i + 1, 0, (i - 1.5) * 2.54, 1.7, 1.7, { shape: 'circle', layer: 'through', drill: 0.8 })),
    bodyW: 2.54, bodyH: 10.16, heightMm: 8.5,
  }),
  Terminal_2: footprint('Terminal_2', '2-way terminal block', {
    pads: [pad(1, -1.905, 0, 2.4, 2.4, { shape: 'circle', layer: 'through', drill: 1.3 }), pad(2, 1.905, 0, 2.4, 2.4, { shape: 'circle', layer: 'through', drill: 1.3 })],
    bodyW: 9.0, bodyH: 7.0, heightMm: 9.0,
  }),
  ESP32_DevKit: footprint('ESP32_DevKit', 'ESP32 DevKit 2×15 header', {
    pads: Array.from({ length: 30 }, (_, i) => pad(i + 1, (i < 15 ? -1 : 1) * 11.43, (i % 15) * 2.54 - 17.78, 1.8, 1.8, { shape: 'circle', layer: 'through', drill: 1.0 })),
    bodyW: 25.4, bodyH: 48.0, heightMm: 8.0,
  }),
  Arduino_Nano: footprint('Arduino_Nano', 'Arduino Nano 2×15 header', {
    pads: Array.from({ length: 30 }, (_, i) => pad(i + 1, (i < 15 ? -1 : 1) * 7.62, (i % 15) * 2.54 - 17.78, 1.7, 1.7, { shape: 'circle', layer: 'through', drill: 0.9 })),
    bodyW: 17.8, bodyH: 45.0, heightMm: 8.0,
  }),
  DHT_TO92: footprint('DHT_TO92', 'DHT TO-92 3-pin', {
    pads: [pad(1, -1.27, 0, 1.4, 1.4, { shape: 'circle', layer: 'through', drill: 0.7 }), pad(2, 0, 0, 1.4, 1.4, { shape: 'circle', layer: 'through', drill: 0.7 }), pad(3, 1.27, 0, 1.4, 1.4, { shape: 'circle', layer: 'through', drill: 0.7 })],
    bodyW: 4.6, bodyH: 4.0, heightMm: 5.0,
  }),
  Pot_3P: footprint('Pot_3P', '3-pin trimmer', {
    pads: [pad(1, -2.5, 0, 1.4, 1.4), pad(2, 0, -2.5, 1.4, 1.4), pad(3, 2.5, 0, 1.4, 1.4)],
    bodyW: 4.5, bodyH: 4.5, heightMm: 2.0,
  }),
  Buck_Module: footprint('Buck_Module', '5-pin buck module', {
    pads: [pad(1, -5.0, -2.5, 1.8, 1.8), pad(2, -5.0, 2.5, 1.8, 1.8), pad(3, 5.0, -2.5, 1.8, 1.8), pad(4, 5.0, 2.5, 1.8, 1.8), pad(5, 0, 5.0, 1.8, 1.8)],
    bodyW: 14.0, bodyH: 9.0, heightMm: 5.0,
  }),
  SMD_2P: footprint('SMD_2P', '2-pad SMD', {
    pads: [pad(1, -1.5, 0, 1.4, 1.4), pad(2, 1.5, 0, 1.4, 1.4)],
    bodyW: 3.0, bodyH: 1.6, heightMm: 1.0,
  }),
}

// ---------------------------------------------------------------------------------------------
// Component definitions.

const valueField = (label, unit, quantity, defaultValue, step = null) => ({ key: 'value', label, kind: 'value', unit, quantity, default: defaultValue, step })
const fields = {
  resistance: valueField('Resistance', 'Ω', 'resistance', 10000),
  capacitance: valueField('Capacitance', 'F', 'capacitance', 1e-7),
  inductance: valueField('Inductance', 'H', 'inductance', 1e-3),
  voltage: valueField('Voltage', 'V', 'voltage', 5),
  current: valueField('Current', 'A', 'current', 0.02),
  frequency: valueField('Frequency', 'Hz', 'frequency', 1000),
}

function def(type, name, category, { description, datasheet, keywords, defaults, model, footprints, symbol = type, simulation = 'supported', simulationNote = '', pins, fields: extraFields = [], power = false, polar = false }) {
  const sym = SYMBOLS[symbol]
  return {
    type, name, category, description, datasheet, keywords: keywords ?? [],
    defaults: { ...defaults },
    fields: extraFields,
    symbol: sym,
    pins: pins ?? sym.pins,
    footprints: footprints ?? ['SMD_2P'],
    simulation: { status: simulation, model, note: simulationNote },
    power: power || sym.power === true,
    polar,
    datasheetRef: datasheet,
  }
}

const COMPONENTS = [
  def('resistor', 'Resistor', 'Passive', {
    description: 'Linear resistance. The workhorse for biasing, current limiting, dividers and pull-ups.',
    datasheet: 'IEC 60115 fixed resistor standard', keywords: ['resistor', 'ohm', 'r'], defaults: { value: 10000, tolerance: 0.05, powerW: 0.25, tempcoPpm: 100 },
    fields: [fields.resistance, { key: 'tolerance', label: 'Tolerance', kind: 'number', unit: '%', default: 5, scale: 100 }, { key: 'powerW', label: 'Power rating', kind: 'value', unit: 'W', default: 0.25 }, { key: 'tempcoPpm', label: 'Tempco', kind: 'number', unit: 'ppm/K', default: 100 }],
    model: { kind: 'R', value: 'value' }, footprints: ['R_0805', 'SMD_2P'],
  }),
  def('capacitor', 'Capacitor', 'Passive', {
    description: 'Stores charge; blocks DC and bypasses AC. Ideal for decoupling, filters and timing.',
    datasheet: 'IEC 60384 fixed capacitor standard', keywords: ['capacitor', 'cap', 'farad'], defaults: { value: 1e-7, voltageV: 16, tolerance: 0.1, esrOhm: 0.05 },
    fields: [fields.capacitance, { key: 'voltageV', label: 'Rated voltage', kind: 'value', unit: 'V', default: 16 }, { key: 'tolerance', label: 'Tolerance', kind: 'number', unit: '%', default: 10, scale: 100 }, { key: 'esrOhm', label: 'ESR', kind: 'value', unit: 'Ω', default: 0.05 }],
    model: { kind: 'C', value: 'value' }, footprints: ['C_0805', 'SMD_2P'],
  }),
  def('inductor', 'Inductor', 'Passive', {
    description: 'Stores energy in a magnetic field; opposes current change. Used in filters and switching supplies.',
    datasheet: 'IEC 62024 high-frequency inductive components', keywords: ['inductor', 'coil', 'henry'], defaults: { value: 1e-3, currentA: 1, resistanceOhm: 0.1 },
    fields: [fields.inductance, { key: 'currentA', label: 'Current rating', kind: 'value', unit: 'A', default: 1 }, { key: 'resistanceOhm', label: 'DC resistance', kind: 'value', unit: 'Ω', default: 0.1 }],
    model: { kind: 'L', value: 'value' }, footprints: ['L_0805', 'SMD_2P'],
  }),
  def('potentiometer', 'Potentiometer', 'Passive', {
    description: 'Three-terminal variable resistor. The wiper divides the voltage between terminals 1 and 3.',
    datasheet: 'IEC 60915 potentiometer standard', keywords: ['pot', 'wiper', 'variable resistor'], defaults: { value: 10000, wiper: 0.5, powerW: 0.1 },
    fields: [fields.resistance, { key: 'wiper', label: 'Wiper position', kind: 'number', unit: '%', default: 50, min: 0, max: 100, scale: 100 }],
    model: { kind: 'POT', value: 'value', wiper: 'wiper' }, footprints: ['Pot_3P'],
  }),
  def('fuse', 'Fuse', 'Passive', {
    description: 'Sacrificial over-current protection. The studio models it as a small resistance unless blown.',
    datasheet: 'IEC 60127 miniature fuses', keywords: ['fuse', 'protection'], defaults: { value: 0.05, ratingA: 0.5 },
    fields: [{ key: 'value', label: 'Cold resistance', kind: 'value', unit: 'Ω', default: 0.05 }, { key: 'ratingA', label: 'Current rating', kind: 'value', unit: 'A', default: 0.5 }],
    model: { kind: 'R', value: 'value' }, footprints: ['SMD_2P'],
  }),
  def('vsource', 'Voltage source', 'Power', {
    description: 'Independent voltage source for DC, step, pulse and sine experiments. Not a physical part for BOM purposes.',
    datasheet: 'VoltQuest simulation source', keywords: ['source', 'voltage', 'supply', 'step', 'sine', 'pulse'], defaults: { dc: 5, amplitude: 5, frequency: 1000, waveform: 'dc', phase: 0, duty: 0.5, rise: 1e-6, acMag: 1, acPhase: 0, outputOhm: 0 },
    fields: [{ key: 'waveform', label: 'Waveform', kind: 'select', options: ['dc', 'step', 'pulse', 'sine'], default: 'dc' }, { key: 'dc', label: 'DC offset', kind: 'value', unit: 'V', default: 5 }, { key: 'amplitude', label: 'Amplitude', kind: 'value', unit: 'V', default: 5 }, { key: 'frequency', label: 'Frequency', kind: 'value', unit: 'Hz', default: 1000 }, { key: 'duty', label: 'Duty', kind: 'number', unit: '%', default: 50, min: 0, max: 100, scale: 100 }, { key: 'acMag', label: 'AC magnitude', kind: 'number', default: 1 }, { key: 'outputOhm', label: 'Output resistance', kind: 'value', unit: 'Ω', default: 0 }],
    model: { kind: 'V' }, footprints: [], simulationNote: 'Ideal source with optional series resistance; it is a simulation instrument, not a BOM part.',
  }),
  def('isource', 'Current source', 'Power', {
    description: 'Independent current source for DC, step, pulse and sine experiments.',
    datasheet: 'VoltQuest simulation source', keywords: ['source', 'current', 'step', 'sine', 'pulse'], defaults: { dc: 0.001, amplitude: 0.001, frequency: 1000, waveform: 'dc', phase: 0, duty: 0.5, rise: 1e-6, acMag: 1, acPhase: 0 },
    fields: [{ key: 'waveform', label: 'Waveform', kind: 'select', options: ['dc', 'step', 'pulse', 'sine'], default: 'dc' }, { key: 'dc', label: 'DC offset', kind: 'value', unit: 'A', default: 0.001 }, { key: 'amplitude', label: 'Amplitude', kind: 'value', unit: 'A', default: 0.001 }, { key: 'frequency', label: 'Frequency', kind: 'value', unit: 'Hz', default: 1000 }, { key: 'duty', label: 'Duty', kind: 'number', unit: '%', default: 50, min: 0, max: 100, scale: 100 }, { key: 'acMag', label: 'AC magnitude', kind: 'number', default: 1 }],
    model: { kind: 'I' }, footprints: [], simulationNote: 'Ideal source; it is a simulation instrument, not a BOM part.',
  }),
  def('diode', 'Diode', 'Semiconductor', {
    description: 'One-way valve. The teaching model uses a Shockley junction with series resistance.',
    datasheet: '1N4148 datasheet (Vishay)', keywords: ['diode', 'rectifier', '1n4148'], defaults: { isA: 2.52e-9, n: 1.752, rsOhm: 0.568, breakdownV: 100 },
    fields: [{ key: 'isA', label: 'Saturation current', kind: 'value', unit: 'A', default: 2.52e-9 }, { key: 'n', label: 'Ideality factor', kind: 'number', default: 1.752 }, { key: 'rsOhm', label: 'Series resistance', kind: 'value', unit: 'Ω', default: 0.568 }],
    model: { kind: 'D' }, footprints: ['D_SOD123', 'SMD_2P'], polar: true,
  }),
  def('led', 'LED', 'Semiconductor', {
    description: 'Light-emitting diode. Colour sets the forward-voltage model; the solver reports current and power.',
    datasheet: 'IEC 60747-5 LED semiconductor devices', keywords: ['led', 'light', 'indicator'], defaults: { isA: 1e-20, n: 2.2, rsOhm: 12, colour: 'red', forwardV: 2.0 },
    fields: [{ key: 'colour', label: 'Colour', kind: 'select', options: ['red', 'green', 'blue', 'white'], default: 'red' }, { key: 'forwardV', label: 'Nominal Vf', kind: 'value', unit: 'V', default: 2.0 }, { key: 'rsOhm', label: 'Series resistance', kind: 'value', unit: 'Ω', default: 12 }],
    model: { kind: 'D' }, footprints: ['D_SOD123', 'SMD_2P'], polar: true,
  }),
  def('zener', 'Zener diode', 'Semiconductor', {
    description: 'Voltage reference that conducts in reverse above its breakdown voltage.',
    datasheet: 'BZX55 series datasheet', keywords: ['zener', 'reference', 'clamp'], defaults: { isA: 5e-9, n: 1.8, rsOhm: 2, breakdownV: 5.1 },
    fields: [{ key: 'breakdownV', label: 'Breakdown voltage', kind: 'value', unit: 'V', default: 5.1 }, { key: 'rsOhm', label: 'Series resistance', kind: 'value', unit: 'Ω', default: 2 }],
    model: { kind: 'DZ' }, footprints: ['D_SOD123', 'SMD_2P'], polar: true,
  }),
  def('npn', 'NPN transistor', 'Semiconductor', {
    description: 'Current-controlled switch/amplifier. Ebers–Moll model with forward and reverse gain.',
    datasheet: '2N3904 datasheet (onsemi)', keywords: ['bjt', 'transistor', 'npn', '2n3904'], defaults: { isA: 6.7e-15, bf: 200, br: 5, earlyV: 75, maxPowerW: 0.625 },
    fields: [{ key: 'isA', label: 'Saturation current', kind: 'value', unit: 'A', default: 6.7e-15 }, { key: 'bf', label: 'Forward beta', kind: 'number', default: 200 }, { key: 'br', label: 'Reverse beta', kind: 'number', default: 5 }, { key: 'earlyV', label: 'Early voltage', kind: 'value', unit: 'V', default: 75 }],
    model: { kind: 'Q' }, footprints: ['SOT23', 'TO220'],
  }),
  def('nmos', 'N-MOSFET', 'Semiconductor', {
    description: 'Voltage-controlled switch. Square-law teaching model; body diode and avalanche are not modelled.',
    datasheet: '2N7002 datasheet (Nexperia)', keywords: ['mosfet', 'nmos', 'fet', 'switch'], defaults: { vth: 2.1, k: 0.15, lambda: 0.01, rdsOn: 1.2, maxPowerW: 0.3 },
    fields: [{ key: 'vth', label: 'Threshold voltage', kind: 'value', unit: 'V', default: 2.1 }, { key: 'k', label: 'Transconductance', kind: 'value', unit: 'A/V²', default: 0.15 }, { key: 'lambda', label: 'Channel-length modulation', kind: 'number', default: 0.01 }],
    model: { kind: 'M' }, footprints: ['SOT23', 'TO220'],
  }),
  def('opamp', 'Operational amplifier', 'Integrated circuit', {
    description: 'High-gain differential amplifier. The teaching model has finite gain and supply rails.',
    datasheet: 'LM358 datasheet (Texas Instruments)', keywords: ['opamp', 'op-amp', 'amplifier', 'lm358'], defaults: { gain: 1e5, vcc: 15, vee: -15, outputA: 0.04, bandwidthHz: 1e6 },
    fields: [{ key: 'gain', label: 'Open-loop gain', kind: 'number', default: 100000 }, { key: 'vcc', label: 'Positive rail', kind: 'value', unit: 'V', default: 15 }, { key: 'vee', label: 'Negative rail', kind: 'value', unit: 'V', default: -15 }, { key: 'outputA', label: 'Output current limit', kind: 'value', unit: 'A', default: 0.04 }],
    model: { kind: 'OPAMP' }, footprints: ['DIP8'], simulationNote: 'Finite-gain, rail-limited ideal op-amp; slew rate and noise are not modelled.',
  }),
  def('timer555', '555 timer', 'Integrated circuit', {
    description: 'Classic timer. Placed, wired and checked in the studio; internal analog timing is not solved.',
    datasheet: 'NE555 datasheet (Texas Instruments)', keywords: ['555', 'timer', 'astable', 'monostable'], defaults: { vcc: 5 },
    fields: [{ key: 'vcc', label: 'Supply', kind: 'value', unit: 'V', default: 5 }],
    model: { kind: 'NONE' }, footprints: ['DIP8'], simulation: 'none', simulationNote: 'The teaching MNA solver does not model the 555 internal comparator/latch; use transient analysis on the external RC network and calculate 1.44/((R1+2R2)C) by hand.',
  }),
  def('logic_nand', 'NAND gate', 'Integrated circuit', {
    description: 'One 2-input NAND gate from a 74HC00 package. Logic levels follow the configured supply.',
    datasheet: '74HC00 datasheet (Nexperia)', keywords: ['logic', 'nand', 'gate', '74hc00'], defaults: { vcc: 5, vih: 3.5, vol: 0.1 },
    fields: [{ key: 'vcc', label: 'Supply', kind: 'value', unit: 'V', default: 5 }, { key: 'vih', label: 'Input threshold', kind: 'value', unit: 'V', default: 3.5 }],
    model: { kind: 'NAND' }, footprints: ['DIP14'], simulationNote: 'Ideal logic with a 100 Ω output resistance; propagation delay and analog input behaviour are not modelled.',
  }),
  def('regulator', 'Linear regulator', 'Power', {
    description: 'Fixed-output linear regulator with dropout and current limit behaviour.',
    datasheet: 'LM7805 datasheet (Texas Instruments)', keywords: ['regulator', '7805', 'ldo', 'power'], defaults: { vreg: 5, dropoutV: 2, maxCurrentA: 1, quiescentA: 0.005 },
    fields: [{ key: 'vreg', label: 'Output voltage', kind: 'value', unit: 'V', default: 5 }, { key: 'dropoutV', label: 'Dropout', kind: 'value', unit: 'V', default: 2 }, { key: 'maxCurrentA', label: 'Current limit', kind: 'value', unit: 'A', default: 1 }],
    model: { kind: 'REG' }, footprints: ['TO220'],
  }),
  def('battery', 'Battery', 'Power', {
    description: 'Multi-cell pack with state-of-charge dependent open-circuit voltage and internal resistance.',
    datasheet: 'IEC 62133 secondary cells', keywords: ['battery', 'pack', 'lipo', 'power'], defaults: { cells: 2, capacityAh: 2, nominalV: 7.4, internalOhm: 0.12, soc: 1 },
    fields: [{ key: 'cells', label: 'Cells in series', kind: 'number', default: 2 }, { key: 'capacityAh', label: 'Capacity', kind: 'value', unit: 'Ah', default: 2 }, { key: 'nominalV', label: 'Nominal voltage', kind: 'value', unit: 'V', default: 7.4 }, { key: 'internalOhm', label: 'Internal resistance', kind: 'value', unit: 'Ω', default: 0.12 }, { key: 'soc', label: 'State of charge', kind: 'number', unit: '%', default: 100, min: 0, max: 100, scale: 100 }],
    model: { kind: 'BAT' }, footprints: ['Battery_2'], power: true,
  }),
  def('vcc', 'Power symbol', 'Power', {
    description: 'Names a net as the positive supply. Every VCC symbol joins the same net.',
    datasheet: 'VoltQuest schematic convention', keywords: ['vcc', 'power', 'symbol'], defaults: { net: 'VCC' },
    fields: [{ key: 'net', label: 'Net name', kind: 'text', default: 'VCC' }],
    model: { kind: 'POWER' }, footprints: [], simulation: 'none', simulationNote: 'A net label, not a physical part; it has no footprint or BOM entry.', pins: [pin('1', 'VCC', '1', [0, 0], 'up', 'power_in')], power: true,
  }),
  def('ground', 'Ground symbol', 'Power', {
    description: 'The 0 V reference. A circuit needs at least one ground before the solver can run.',
    datasheet: 'VoltQuest schematic convention', keywords: ['ground', 'gnd', '0v', 'symbol'], defaults: { net: 'GND' },
    fields: [{ key: 'net', label: 'Net name', kind: 'text', default: 'GND' }],
    model: { kind: 'POWER' }, footprints: [], simulation: 'none', simulationNote: 'A net label, not a physical part; it has no footprint or BOM entry.', symbol: 'ground', pins: SYMBOLS.ground.pins, power: true,
  }),
  def('connector2', '2-pin connector', 'Connectivity', {
    description: 'General two-pin board connector for power or signals.',
    datasheet: 'Molex KK 254 series', keywords: ['connector', 'plug', 'header'], defaults: { label: 'J1' },
    fields: [{ key: 'label', label: 'Reference label', kind: 'text', default: 'J1' }],
    model: { kind: 'PASSIVE' }, footprints: ['PinHeader_1x02', 'Terminal_2'],
  }),
  def('header4', '4-pin header', 'Connectivity', {
    description: 'Four-pin through-hole header for debug, I²C or module breakouts.',
    datasheet: 'generic 2.54 mm pin header', keywords: ['header', 'pins', 'i2c', 'debug'], defaults: { label: 'J2' },
    fields: [{ key: 'label', label: 'Reference label', kind: 'text', default: 'J2' }],
    model: { kind: 'PASSIVE' }, footprints: ['PinHeader_1x04'],
  }),
  def('terminal2', '2-way terminal block', 'Connectivity', {
    description: 'Screw terminal for external power or field wiring.',
    datasheet: 'Phoenix Contact MKDS 1,5/2', keywords: ['terminal', 'block', 'screw'], defaults: { label: 'TB1' },
    fields: [{ key: 'label', label: 'Reference label', kind: 'text', default: 'TB1' }],
    model: { kind: 'PASSIVE' }, footprints: ['Terminal_2'],
  }),
  def('esp32_module', 'ESP32 module', 'Embedded', {
    description: 'ESP32 DevKit footprint with power, boot and I/O pins. Power pins participate in ERC.',
    datasheet: 'Espressif ESP32 datasheet', keywords: ['esp32', 'mcu', 'wifi', 'embedded'], defaults: { module: 'ESP32-WROOM-32', supplyV: 3.3 },
    fields: [{ key: 'module', label: 'Module', kind: 'select', options: ['ESP32-WROOM-32', 'ESP32-S3-WROOM-1'], default: 'ESP32-WROOM-32' }, { key: 'supplyV', label: 'Supply', kind: 'value', unit: 'V', default: 3.3 }],
    model: { kind: 'PASSIVE' }, footprints: ['ESP32_DevKit'], simulation: 'none', simulationNote: 'The PCB studio checks power and I/O connectivity; firmware execution belongs to the Circuit sandbox.',
  }),
  def('arduino_nano', 'Arduino Nano module', 'Embedded', {
    description: 'Nano-compatible module footprint. Useful for learning modules and shield-style boards.',
    datasheet: 'Arduino Nano documentation', keywords: ['arduino', 'nano', 'mcu', 'embedded'], defaults: { module: 'ATmega328P', supplyV: 5 },
    fields: [{ key: 'module', label: 'Module', kind: 'select', options: ['ATmega328P'], default: 'ATmega328P' }, { key: 'supplyV', label: 'Supply', kind: 'value', unit: 'V', default: 5 }],
    model: { kind: 'PASSIVE' }, footprints: ['Arduino_Nano'], simulation: 'none', simulationNote: 'Connectivity and power checking only; firmware is not executed here.',
  }),
  def('sensor_dht', 'DHT sensor', 'Embedded', {
    description: 'Temperature/humidity sensor with a single-wire data pin. Modelled as a load on its supply.',
    datasheet: 'DHT22 datasheet (Aosong)', keywords: ['sensor', 'dht22', 'temperature', 'humidity'], defaults: { supplyV: 3.3, currentA: 0.0015 },
    fields: [{ key: 'supplyV', label: 'Supply', kind: 'value', unit: 'V', default: 3.3 }, { key: 'currentA', label: 'Supply current', kind: 'value', unit: 'A', default: 0.0015 }],
    model: { kind: 'PASSIVE' }, footprints: ['DHT_TO92'], simulation: 'none', simulationNote: 'The PCB studio models the supply load; sensor readings are simulated in the Circuit sandbox.',
  }),
  def('buck_module', 'Buck converter module', 'Power', {
    description: 'Step-down module with input, output and enable pins. A system-level block, not a switching model.',
    datasheet: 'Texas Instruments buck converter fundamentals', keywords: ['buck', 'converter', 'smps', 'power'], defaults: { outputV: 5, maxCurrentA: 3, efficiency: 0.9 },
    fields: [{ key: 'outputV', label: 'Output voltage', kind: 'value', unit: 'V', default: 5 }, { key: 'maxCurrentA', label: 'Current rating', kind: 'value', unit: 'A', default: 3 }, { key: 'efficiency', label: 'Efficiency', kind: 'number', unit: '%', default: 90, scale: 100 }],
    model: { kind: 'NONE' }, footprints: ['Buck_Module'], simulation: 'none', simulationNote: 'Switching conversion is outside the teaching MNA solver; use the regulator or battery for DC operating-point labs.',
  }),
  def('switch_spst', 'SPST switch', 'Connectivity', {
    description: 'Manual single-pole switch. Closed is 1 mΩ; open is 1 TΩ for the solver.',
    datasheet: 'generic SPST tactile switch', keywords: ['switch', 'spst', 'button'], defaults: { closed: false },
    fields: [{ key: 'closed', label: 'Closed', kind: 'boolean', default: false }],
    model: { kind: 'SW' }, footprints: ['SMD_2P'],
  }),
]

export const COMPONENT_LIBRARY = Object.fromEntries(COMPONENTS.map((component) => [component.type, component]))
export const COMPONENT_LIST = COMPONENTS
export const COMPONENT_CATEGORIES = [...new Set(COMPONENTS.map((component) => component.category))]
export const FOOTPRINT_LIBRARY = FOOTPRINTS

export function getComponent(type) {
  const component = COMPONENT_LIBRARY[type]
  if (!component) throw new Error(`Unknown component type: ${type}`)
  return component
}

export function getFootprint(id) {
  return FOOTPRINTS[id] ?? null
}

/** Default properties for a fresh placement, including the reference designator prefix. */
export function defaultProperties(type, reference) {
  const component = getComponent(type)
  return { ...component.defaults, reference }
}

/** Search the library by name, category, keyword or datasheet text. */
export function searchComponents(query) {
  const needle = String(query ?? '').trim().toLowerCase()
  if (!needle) return COMPONENTS
  return COMPONENTS.filter((component) => `${component.type} ${component.name} ${component.category} ${component.description} ${component.keywords.join(' ')}`.toLowerCase().includes(needle))
}

/** Every footprint id that can host a pin count; used to validate a footprint assignment. */
export function footprintsFor(type) {
  return getComponent(type).footprints.map((id) => FOOTPRINTS[id]).filter(Boolean)
}

/** Reference designator prefix per category, e.g. R1, C4, U2. */
export const REFERENCE_PREFIX = {
  Passive: 'R', Semiconductor: 'D', 'Integrated circuit': 'U', Power: 'PS', Connectivity: 'J', Embedded: 'U',
}
export const PREFIX_BY_TYPE = {
  resistor: 'R', capacitor: 'C', inductor: 'L', potentiometer: 'RV', fuse: 'F',
  diode: 'D', led: 'D', zener: 'D', npn: 'Q', nmos: 'Q',
  opamp: 'U', timer555: 'U', logic_nand: 'U', regulator: 'U', buck_module: 'U',
  battery: 'BT', vsource: 'V', isource: 'I', vcc: 'PWR', ground: 'GND',
  connector2: 'J', header4: 'J', terminal2: 'J',
  esp32_module: 'U', arduino_nano: 'U', sensor_dht: 'U', switch_spst: 'SW',
}