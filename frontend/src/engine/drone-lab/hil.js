/**
 * Hardware-in-the-loop contracts for the Drone Engineering Studio.
 *
 * Hardware access is disabled by default and no browser API opens a serial port here. These
 * profiles describe what a future adapter would need and what is *not* verified. Simulator-only
 * firmware helpers are never presented as compatible with real flight hardware.
 */

export const HIL_ENABLED = false

export const PROFILES = [
  {
    id: 'esp32-bench',
    name: 'ESP32 bench adapter',
    category: 'ESP32',
    transport: 'USB serial (external bridge required)',
    status: 'simulation-only',
    verified: false,
    maxRateHz: 250,
    messages: ['heartbeat', 'sensor', 'setpoint', 'motor', 'event'],
    notes: 'The studio can validate message shape and timing offline. A local serial bridge and a props-off bench test are required before any hardware claim.',
    requirements: ['Props removed', 'Current-limited supply', 'Bench stand clamped', 'Serial bridge running locally'],
  },
  {
    id: 'esp32s3-bench',
    name: 'ESP32-S3 bench adapter',
    category: 'ESP32-S3',
    transport: 'USB serial or USB-JTAG (external bridge required)',
    status: 'simulation-only',
    verified: false,
    maxRateHz: 500,
    messages: ['heartbeat', 'sensor', 'setpoint', 'motor', 'event'],
    notes: 'Same contract as the ESP32 profile. The extra USB-JTAG path is not exercised by VoltQuest.',
    requirements: ['Props removed', 'Current-limited supply', 'Bench stand clamped', 'Serial bridge running locally'],
  },
  {
    id: 'px4-sitl',
    name: 'PX4 SITL / MAVLink',
    category: 'PX4',
    transport: 'MAVLink over UDP/TCP (external process)',
    status: 'contract-only',
    verified: false,
    maxRateHz: 250,
    messages: ['heartbeat', 'hil_sensor', 'hil_gps', 'hil_state', 'command'],
    notes: 'The studio does not ship a MAVLink transport or a PX4 lockstep adapter. A PX4 SITL integration requires an external process and its own compatibility testing.',
    requirements: ['PX4 SITL installed externally', 'MAVLink bridge', 'Airframe compatibility review', 'No real actuators connected'],
  },
  {
    id: 'ardupilot-sitl',
    name: 'ArduPilot SITL',
    category: 'ArduPilot',
    transport: 'MAVLink/SITL JSON (external process)',
    status: 'contract-only',
    verified: false,
    maxRateHz: 400,
    messages: ['heartbeat', 'hil_sensor', 'hil_gps', 'hil_state', 'command'],
    notes: 'ArduPilot SITL support is a contract sketch only. Frame parameters, sensor rates and failsafe behaviour must be verified against the chosen ArduPilot release.',
    requirements: ['ArduPilot SITL installed externally', 'MAVLink bridge', 'Frame parameter review', 'No real actuators connected'],
  },
]

export const PROFILE_BY_ID = Object.fromEntries(PROFILES.map((profile) => [profile.id, profile]))

const MESSAGE_FIELDS = {
  heartbeat: { required: ['type', 't'], types: { t: 'number' } },
  sensor: { required: ['type', 't', 'gyro', 'accel'], types: { t: 'number', gyro: 'array', accel: 'array' } },
  setpoint: { required: ['type', 't', 'roll', 'pitch', 'yaw', 'throttle'], types: { t: 'number', roll: 'number', pitch: 'number', yaw: 'number', throttle: 'number' } },
  motor: { required: ['type', 't', 'motors'], types: { t: 'number', motors: 'array' } },
  hil_sensor: { required: ['type', 't', 'gyro', 'accel'], types: { t: 'number', gyro: 'array', accel: 'array' } },
  hil_gps: { required: ['type', 't', 'lat', 'lon', 'alt'], types: { t: 'number', lat: 'number', lon: 'number', alt: 'number' } },
  hil_state: { required: ['type', 't', 'quaternion'], types: { t: 'number', quaternion: 'array' } },
  command: { required: ['type', 't', 'command'], types: { t: 'number', command: 'string' } },
  event: { required: ['type', 't', 'event'], types: { t: 'number', event: 'string' } },
}

/** Validate one adapter message without touching hardware. */
export function validateHilMessage(message) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return { ok: false, errors: ['A message must be a JSON object.'] }
  const schema = MESSAGE_FIELDS[message.type]
  if (!schema) return { ok: false, errors: [`Unknown message type ${String(message.type)}. Expected one of: ${Object.keys(MESSAGE_FIELDS).join(', ')}.`] }
  const errors = []
  for (const field of schema.required) {
    if (!(field in message)) errors.push(`Missing field ${field}.`)
    else {
      const expected = schema.types[field]
      if (expected === 'number' && !Number.isFinite(message[field])) errors.push(`Field ${field} must be a finite number.`)
      if (expected === 'string' && typeof message[field] !== 'string') errors.push(`Field ${field} must be a string.`)
      if (expected === 'array' && (!Array.isArray(message[field]) || message[field].some((value) => !Number.isFinite(value)))) errors.push(`Field ${field} must be an array of finite numbers.`)
    }
  }
  if (Number.isFinite(message.t) && (message.t < 0 || message.t > 86400)) errors.push('Timestamp t must be 0–86400 seconds of vehicle time.')
  if (Array.isArray(message.gyro) && message.gyro.length !== 3) errors.push('gyro must contain x, y and z.')
  if (Array.isArray(message.accel) && message.accel.length !== 3) errors.push('accel must contain x, y and z.')
  if (Array.isArray(message.motors) && (message.motors.length !== 4 || message.motors.some((value) => value < 0 || value > 1))) errors.push('motors must contain four values in 0–1.')
  if (Array.isArray(message.quaternion) && message.quaternion.length !== 4) errors.push('quaternion must contain w, x, y and z.')
  return { ok: errors.length === 0, errors }
}

export function compatibilityCheck(profileId, message) {
  const profile = PROFILE_BY_ID[profileId]
  if (!profile) return { ok: false, errors: ['Unknown compatibility profile.'] }
  const validation = validateHilMessage(message)
  const errors = [...validation.errors]
  if (!profile.messages.includes(message?.type)) errors.push(`${profile.name} does not declare message type ${message?.type}.`)
  return {
    ok: errors.length === 0,
    errors,
    profile,
    realHardwareCompatible: false,
    note: 'Contract-level compatibility only. No real flight-controller or actuator compatibility is claimed or verified by VoltQuest.',
  }
}

export const BENCH_CHECKLIST = [
  'Propellers removed and stored away from the bench.',
  'Aircraft clamped to a stand; no free movement.',
  'Power supplied through a current-limited source or smoke stopper.',
  'Receiver and transmitter bound with failsafe tested.',
  'Firmware and adapter versions recorded in the experiment log.',
  'A second person present for any powered test.',
  'Hardware integration remains disabled unless explicitly enabled for this bench session.',
]

export const ADAPTER_CONTRACT = {
  direction: 'simulator ↔ external adapter',
  transport: 'out of scope in the browser; a local bridge owns the physical link',
  rates: 'sensor ≥ 100 Hz, setpoint 50–250 Hz, heartbeat 1–5 Hz',
  rules: [
    'Every message carries vehicle time t in seconds.',
    'Commands are bounded and rejected on malformed values.',
    'The adapter must never present simulator-only helpers as verified flight firmware.',
    'No automatic transition from simulation to physical flight is allowed.',
  ],
}