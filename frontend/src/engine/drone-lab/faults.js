/**
 * Fault-injection and diagnostics laboratory.
 *
 * A deterministic telemetry generator applies one fault at a time to a hover/attitude test. The
 * diagnosis function sees only the telemetry, not the injected label, computes observable features
 * and ranks candidate causes. It is a teaching classifier with transparent evidence, not a
 * production health-monitoring system.
 */

import { seededRandom } from '../pcb/units.js'

export const FAULTS = [
  { id: 'imu_bias', name: 'IMU bias', category: 'Sensors', severity: 'warning', description: 'The gyro reports a constant offset, so the estimated attitude drifts away from the true attitude.', correction: 'Recalibrate the gyro on a level, stationary surface; replace the IMU if the bias remains above the datasheet limit.' },
  { id: 'gyro_noise', name: 'Gyroscope noise', category: 'Sensors', severity: 'warning', description: 'The gyro is noisy, producing a rough rate signal and jittery motor commands.', correction: 'Improve the power supply and wiring, enable an appropriate gyro low-pass filter, and check for a loose IMU.' },
  { id: 'accel_failure', name: 'Accelerometer failure', category: 'Sensors', severity: 'critical', description: 'The accelerometer stops returning a usable gravity vector; the filter can no longer correct drift.', correction: 'Do not fly. Inspect the IMU bus and power, replace the sensor, and confirm a healthy accelerometer reading in the configuration tool.' },
  { id: 'motor_failure', name: 'Motor failure', category: 'Propulsion', severity: 'critical', description: 'One motor produces no thrust. The aircraft yaws and rolls toward the failed arm.', correction: 'Disarm immediately. Inspect the motor, ESC, phase wiring and solder joints; replace the failed part and test without propellers.' },
  { id: 'esc_comm', name: 'ESC communication failure', category: 'Propulsion', severity: 'critical', description: 'One ESC intermittently drops commands, producing torque spikes and desynchronisation.', correction: 'Check the signal wire, connector and protocol settings; bench-test the ESC without props and replace it if dropouts persist.' },
  { id: 'motor_mapping', name: 'Incorrect motor mapping', category: 'Configuration', severity: 'critical', description: 'The mixer sends correction to the wrong motors, so a roll input also changes yaw.', correction: 'Verify motor order and direction against the frame diagram, then correct the mixer or wiring before the next flight.' },
  { id: 'battery_sag', name: 'Battery voltage sag', category: 'Power', severity: 'critical', description: 'Pack voltage collapses under load, approaching brownout and losing thrust authority.', correction: 'Land and recharge. Check cell internal resistance, connector condition, C rating and capacity; replace a degraded pack.' },
  { id: 'receiver_loss', name: 'Receiver signal loss', category: 'Radio', severity: 'critical', description: 'The flight controller stops receiving commands and enters failsafe.', correction: 'Check transmitter power, receiver binding and antenna placement; configure a tested failsafe and do not fly until link quality is stable.' },
  { id: 'gps_loss', name: 'GPS signal loss', category: 'Navigation', severity: 'warning', description: 'Satellite count drops to zero, so position hold and return-to-home lose their position source.', correction: 'Wait for a healthy fix, check the antenna and connector, and keep a visual line of sight; do not rely on GPS modes without a fix.' },
  { id: 'i2c_failure', name: 'I2C communication failure', category: 'Bus', severity: 'critical', description: 'The barometer or IMU stops acknowledging on the I2C bus; altitude and sensor data become invalid.', correction: 'Inspect SDA/SCL wiring, pull-ups and connectors; scan the bus and replace the faulty device.' },
  { id: 'vibration', name: 'Excessive vibration', category: 'Mechanical', severity: 'warning', description: 'High-frequency frame vibration contaminates gyro and accelerometer data and heats the motors.', correction: 'Balance propellers, tighten the frame and stack, inspect bearings, and mount the IMU with the specified soft mounting.' },
  { id: 'pid_misconfig', name: 'Incorrect PID configuration', category: 'Control', severity: 'critical', description: 'The rate loop is over-tuned, producing growing oscillations and motor saturation.', correction: 'Reset to known-good gains, lower rate P/D, and retune one axis at a time in a safe hover.' },
]

export const FAULT_BY_ID = Object.fromEntries(FAULTS.map((fault) => [fault.id, fault]))
const FAULT_IDS = FAULTS.map((fault) => fault.id)

function baseSeries(duration = 4, dt = 0.02, seed = 42) {
  const random = seededRandom(seed)
  const series = []
  for (let t = 0; t <= duration; t += dt) {
    const command = t < 0.6 ? 0 : 8
    const roll = command * (1 - Math.exp(-(t - 0.6) / 0.25)) * (1 + 0.04 * Math.sin(t * 1.1))
    series.push({
      t: Number(t.toFixed(3)),
      rollSetpoint: command,
      roll: roll + (random() * 2 - 1) * 0.25,
      pitch: 0.4 * roll,
      yaw: (random() * 2 - 1) * 0.3,
      gyroX: roll * 1.2 + (random() * 2 - 1) * 0.5,
      gyroY: 0.4 * roll + (random() * 2 - 1) * 0.5,
      accelX: Math.sin(roll * Math.PI / 180) + (random() * 2 - 1) * 0.02,
      accelY: -Math.sin(roll * Math.PI / 180) + (random() * 2 - 1) * 0.02,
      accelZ: Math.cos(roll * Math.PI / 180) + (random() * 2 - 1) * 0.02,
      motor: [0.5 + roll * 0.01, 0.5 + roll * 0.01, 0.5 - roll * 0.01, 0.5 - roll * 0.01].map((value) => Math.max(0, Math.min(1, value + (random() * 2 - 1) * 0.01))),
      voltage: 16.6 - Math.abs(roll) * 0.02 + (random() * 2 - 1) * 0.03,
      current: 18 + Math.abs(roll) * 0.4 + (random() * 2 - 1) * 0.4,
      signal: 100,
      satellites: 12,
      altitude: 3 + Math.sin(t) * 0.05,
      baroAltitude: 3 + Math.sin(t) * 0.05,
      vibration: 0.05 + (random() * 2 - 1) * 0.01,
      i2cErrors: 0,
      event: null,
    })
  }
  return series
}

/** Apply one fault and return the observed telemetry. */
export function simulateFaultRun(faultId, options = {}) {
  if (!FAULT_BY_ID[faultId]) throw new Error(`Unknown fault: ${faultId}`)
  const random = seededRandom((options.seed ?? 42) + faultId.length * 101)
  const series = baseSeries(options.duration ?? 4, options.dt ?? 0.02, options.seed ?? 42)
  const fault = FAULT_BY_ID[faultId]
  series.forEach((sample, index) => {
    const t = sample.t
    if (options.corrected) return
    switch (faultId) {
      case 'imu_bias':
        sample.gyroX += 4.5
        sample.roll += Math.min(25, t * 5)
        break
      case 'gyro_noise':
        sample.gyroX += (random() * 2 - 1) * 18
        sample.gyroY += (random() * 2 - 1) * 18
        break
      case 'accel_failure':
        if (t > 1) { sample.accelX = 0; sample.accelY = 0; sample.accelZ = 0 }
        if (t > 1.4) sample.roll += (t - 1.4) * 6
        break
      case 'motor_failure':
        sample.motor[3] = 0
        sample.yaw += t * 9
        sample.roll += Math.min(30, t * 4)
        sample.vibration += 0.3
        break
      case 'esc_comm':
        if (index % 17 < 3) sample.motor[1] = 0
        else sample.motor[1] = Math.min(1, sample.motor[1] + (random() * 2 - 1) * 0.12)
        sample.yaw += Math.sin(t * 8) * 4
        break
      case 'motor_mapping':
        sample.motor = [sample.motor[1], sample.motor[0], sample.motor[3], sample.motor[2]]
        sample.yaw += sample.roll * 0.6
        sample.roll += Math.sin(t * 3) * 3
        break
      case 'battery_sag':
        sample.voltage -= 2.6 + Math.min(3.4, t * 1.2)
        sample.current += 25 + t * 8
        sample.motor = sample.motor.map((value) => Math.max(0, value - t * 0.08))
        break
      case 'receiver_loss':
        if (t > 1.2) { sample.signal = 0; sample.rollSetpoint = 0 }
        break
      case 'gps_loss':
        if (t > 1) sample.satellites = 0
        break
      case 'i2c_failure':
        if (t > 1) { sample.i2cErrors = Math.round((t - 1) * 12); sample.baroAltitude = null; sample.accelX = null }
        break
      case 'vibration':
        sample.gyroX += Math.sin(t * 90) * 14
        sample.accelX += Math.sin(t * 90) * 0.35
        sample.motor = sample.motor.map((value) => value + Math.sin(t * 90) * 0.05)
        sample.vibration += 0.5
        break
      case 'pid_misconfig':
        sample.roll += Math.sin(t * 7) * Math.min(35, t * 12)
        sample.motor = sample.motor.map((value, motorIndex) => Math.max(0, Math.min(1, value + Math.sin(t * 7 + motorIndex) * 0.25)))
        sample.vibration += 0.1
        break
      default:
        break
    }
    if (index === Math.floor(series.length * 0.45)) sample.event = `${fault.name} injected`
  })
  if (options.corrected) {
    series[Math.floor(series.length * 0.45)].event = 'Corrective action applied; no fault signature injected.'
  }
  return { version: 1, fault, series, features: extractFeatures(series), seed: options.seed ?? 42, corrected: Boolean(options.corrected) }
}

function mean(values) { return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length) }
function std(values) { const m = mean(values); return Math.sqrt(values.reduce((sum, value) => sum + (value - m) ** 2, 0) / Math.max(1, values.length)) }

export function extractFeatures(series) {
  if (!Array.isArray(series) || !series.length) return {}
  const valid = (key) => series.map((sample) => sample[key]).filter((value) => Number.isFinite(value))
  const motors = [0, 1, 2, 3].map((index) => series.map((sample) => sample.motor?.[index] ?? 0))
  const motorMeans = motors.map(mean)
  const motorStds = motors.map(std)
  const voltage = valid('voltage'), current = valid('current')
  const gyro = valid('gyroX'), accelNorm = series.map((sample) => Math.hypot(sample.accelX || 0, sample.accelY || 0, sample.accelZ || 0))
  const roll = valid('roll')
  const attitudeError = series.map((sample) => Number.isFinite(sample.roll) ? Math.abs(sample.roll - sample.rollSetpoint) : 0)
  let crossings = 0
  const target = mean(series.map((sample) => sample.rollSetpoint).filter(Number.isFinite))
  for (let index = 1; index < roll.length; index += 1) if ((roll[index] - target) * (roll[index - 1] - target) < 0) crossings += 1
  return {
    samples: series.length,
    signalLost: series.some((sample) => sample.signal === 0),
    gpsLost: series.some((sample) => sample.satellites === 0),
    i2cErrors: Math.max(...series.map((sample) => sample.i2cErrors ?? 0)),
    voltageMin: voltage.length ? Math.min(...voltage) : null,
    currentMax: current.length ? Math.max(...current) : null,
    motorMeans,
    motorStds,
    motorAsymmetry: Math.max(...motorMeans) - Math.min(...motorMeans),
    motorDropouts: motors.map((values) => values.filter((value) => value < 0.02).length / Math.max(1, values.length)),
    gyroStd: std(gyro),
    gyroHighFrequency: (() => { let sum = 0; for (let index = 1; index < gyro.length; index += 1) sum += Math.abs(gyro[index] - gyro[index - 1]); return sum / Math.max(1, gyro.length - 1) })(),
    accelNorm: mean(accelNorm),
    accelDead: accelNorm.filter((value) => value < 0.01).length / Math.max(1, accelNorm.length),
    maxAttitudeError: Math.max(...attitudeError),
    attitudeStd: std(roll),
    yawDrift: Math.max(...series.map((sample) => Math.abs(sample.yaw ?? 0))),
    crossings,
    vibration: mean(valid('vibration')),
    baroMissing: series.some((sample) => sample.baroAltitude == null),
  }
}

const RULES = [
  { id: 'receiver_loss', test: (f) => f.signalLost, evidence: 'Receiver signal dropped to zero.' },
  { id: 'gps_loss', test: (f) => f.gpsLost, evidence: 'Satellite count dropped to zero.' },
  { id: 'i2c_failure', test: (f) => f.i2cErrors > 0 || f.baroMissing, evidence: 'I2C error counter rose and a bus device stopped returning data.' },
  { id: 'battery_sag', test: (f) => f.voltageMin < 14 && f.currentMax > 35, evidence: 'Pack voltage fell below 14 V while current exceeded 35 A.' },
  { id: 'motor_failure', test: (f) => f.motorAsymmetry > 0.35 && f.motorMeans.some((value) => value < 0.05), evidence: 'One motor averaged near zero while the other three carried the load.' },
  { id: 'esc_comm', test: (f) => f.motorDropouts.some((value) => value > 0.03) && f.motorMeans.every((value) => value > 0.05), evidence: 'One motor had repeated short dropouts but a non-zero average.' },
  { id: 'accel_failure', test: (f) => f.accelDead > 0.3 || f.accelNorm < 0.2, evidence: 'The accelerometer vector collapsed toward zero while the aircraft kept moving.' },
  { id: 'vibration', test: (f) => f.gyroHighFrequency > 2.5 && f.vibration > 0.2 && f.crossings < 4, evidence: 'High-frequency gyro energy and airframe vibration rose without a growing low-frequency oscillation.' },
  { id: 'gyro_noise', test: (f) => f.gyroStd > 5 && f.vibration < 0.2, evidence: 'Gyro sample spread is large without matching airframe vibration.' },
  { id: 'pid_misconfig', test: (f) => f.crossings >= 4 && f.attitudeStd > 5 && f.vibration < 0.35, evidence: 'Attitude crossed the target repeatedly with growing amplitude while motor outputs oscillated.' },
  { id: 'motor_mapping', test: (f) => f.yawDrift > 2 && f.motorAsymmetry < 0.3 && f.crossings >= 2, evidence: 'Motor ordering does not match the expected roll correction: roll input produces yaw while motor magnitudes remain plausible.' },
  { id: 'imu_bias', test: (f) => f.maxAttitudeError > 8 && f.gyroStd < 5 && f.crossings < 3, evidence: 'Estimated attitude drifted steadily with a quiet gyro, consistent with a constant bias.' },
]

/** Rank likely causes from the observable features (the injected label is not used). */
export function diagnose(series) {
  const features = extractFeatures(series)
  const ranked = RULES.map((rule) => ({ fault: FAULT_BY_ID[rule.id], matched: rule.test(features), evidence: rule.evidence }))
    .filter((entry) => entry.matched)
    .map((entry, index) => ({ ...entry, score: Math.max(0.35, 0.92 - index * 0.08) }))
  if (!ranked.length) {
    // A healthy run is a valid diagnosis, not a failure to classify.
    if (features.maxAttitudeError < 3 && !features.signalLost && !features.gpsLost) return { rootCause: null, confidence: 0.99, evidence: ['Attitude error stayed small; signal, GPS, bus and power remained healthy.'], candidates: [], healthy: true }
    return { rootCause: null, confidence: 0.2, evidence: ['No single fault signature dominated. Review the raw graphs and the maintenance log.'], candidates: [], healthy: false }
  }
  const best = ranked[0]
  return {
    healthy: false,
    rootCause: best.fault,
    confidence: best.score,
    evidence: ranked.map((entry) => entry.evidence),
    candidates: ranked.map((entry) => ({ id: entry.fault.id, name: entry.fault.name, score: entry.score })),
    features,
    suggestedCorrection: best.fault.correction,
    note: 'This is a rule-based teaching diagnosis from the supplied telemetry. Confirm on the bench before replacing parts or flying.',
  }
}

export function diagnosticReport(run) {
  const diagnosis = diagnose(run.series)
  return { ...diagnosis, faultName: diagnosis.rootCause?.name ?? (diagnosis.healthy ? 'No fault detected' : 'Unclassified'), severity: diagnosis.rootCause?.severity ?? 'info' }
}

export function compareDiagnostic(before, after) {
  const a = extractFeatures(before.series), b = extractFeatures(after.series)
  return {
    maxAttitudeError: { before: a.maxAttitudeError, after: b.maxAttitudeError },
    motorAsymmetry: { before: a.motorAsymmetry, after: b.motorAsymmetry },
    voltageMin: { before: a.voltageMin, after: b.voltageMin },
    signal: { before: before.series.some((sample) => sample.signal === 0) ? 'lost' : 'ok', after: after.series.some((sample) => sample.signal === 0) ? 'lost' : 'ok' },
    note: 'Compare the same test and duration; the second run starts from a corrected configuration.',
  }
}

export function randomFault(seed = Date.now()) {
  return FAULT_IDS[Math.abs(Math.trunc(seed)) % FAULT_IDS.length]
}