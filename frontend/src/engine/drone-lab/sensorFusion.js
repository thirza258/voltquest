/**
 * Sensor-fusion laboratory: accelerometer/gyroscope simulation, calibration, complementary filter,
 * Madgwick 6-axis filter and a two-state (angle, gyro bias) Kalman filter.
 *
 * This module is independent of the flight dynamics engine. It teaches why raw sensors disagree and
 * how a filter combines them; it does not claim flight-certified state estimation.
 */

import { seededRandom } from '../pcb/units.js'

const DEG = Math.PI / 180
const RAD = 180 / Math.PI
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value))

export const SENSOR_PRESETS = {
  clean: { name: 'Clean bench', gyroNoise: 0.15, accelNoise: 0.4, gyroBias: 0.05, vibration: 0, accelFailure: false },
  noisy: { name: 'Noisy gyro', gyroNoise: 2.5, accelNoise: 1.5, gyroBias: 0.3, vibration: 0, accelFailure: false },
  biased: { name: 'Biased gyro', gyroNoise: 0.3, accelNoise: 0.5, gyroBias: 4, vibration: 0, accelFailure: false },
  vibration: { name: 'Frame vibration', gyroNoise: 0.5, accelNoise: 2.5, gyroBias: 0.2, vibration: 0.35, accelFailure: false },
  accelFail: { name: 'Accelerometer failure', gyroNoise: 0.4, accelNoise: 1, gyroBias: 0.1, vibration: 0, accelFailure: true },
}

export const MOTIONS = {
  step: (t) => (t < 0.5 ? 0 : 25 * (1 - Math.exp(-(t - 0.5) / 0.35))),
  wave: (t) => 20 * Math.sin(2 * Math.PI * 0.25 * t),
  shake: (t) => 12 * Math.sin(2 * Math.PI * 1.4 * t) + 4 * Math.sin(2 * Math.PI * 4.2 * t),
  tilt: (t) => 35 * Math.min(1, t / 1.2),
}

function sampleMotion(motion, t) {
  if (motion === 'static') return 0
  return (MOTIONS[motion] ?? MOTIONS.wave)(t)
}

/** Generate deterministic roll/pitch truth plus gyro (deg/s) and accelerometer (g) measurements. */
export function simulateImu(options = {}) {
  const params = { duration: 4, dt: 0.005, motion: 'wave', stationaryLead: 0.5, ...SENSOR_PRESETS.clean, ...options }
  const random = seededRandom(options.seed ?? 42)
  const steps = Math.min(100000, Math.floor(params.duration / params.dt))
  const series = { time: [], roll: [], pitch: [], gyroX: [], gyroY: [], gyroZ: [], accelX: [], accelY: [], accelZ: [], accelRoll: [], trueRate: [] }
  let previous = 0
  for (let step = 0; step <= steps; step += 1) {
    const t = step * params.dt
    // A stationary lead gives calibration a valid window; real procedures require the same.
    const motionTime = Math.max(0, t - (params.stationaryLead ?? 0))
    const roll = sampleMotion(params.motion, motionTime)
    const pitch = 0.35 * roll
    const derivative = step === 0 ? 0 : (roll - previous) / params.dt
    previous = roll
    const vibration = params.vibration * Math.sin(2 * Math.PI * 90 * t)
    const gyroBias = params.gyroBias
    const gyroX = derivative + gyroBias + vibration + (random() * 2 - 1) * params.gyroNoise
    const gyroY = 0.35 * derivative + (random() * 2 - 1) * params.gyroNoise
    const gyroZ = (random() * 2 - 1) * params.gyroNoise * 0.5
    const rollRad = roll * DEG, pitchRad = pitch * DEG
    // Gravity direction in the body frame for the Madgwick convention:
    // ax = -sin(pitch), ay = sin(roll)cos(pitch), az = cos(roll)cos(pitch).
    let ax = -Math.sin(pitchRad) + (random() * 2 - 1) * params.accelNoise * 0.01
    let ay = Math.sin(rollRad) * Math.cos(pitchRad) + (random() * 2 - 1) * params.accelNoise * 0.01
    let az = Math.cos(rollRad) * Math.cos(pitchRad) + (random() * 2 - 1) * params.accelNoise * 0.01
    if (params.accelFailure && t > 1.2) { ax = 0; ay = 0; az = 0 }
    const accelRoll = Math.atan2(ay, az) * RAD
    series.time.push(t); series.roll.push(roll); series.pitch.push(pitch)
    series.gyroX.push(gyroX); series.gyroY.push(gyroY); series.gyroZ.push(gyroZ)
    series.accelX.push(ax); series.accelY.push(ay); series.accelZ.push(az)
    series.accelRoll.push(accelRoll); series.trueRate.push(derivative)
  }
  return { params, series }
}

/** Estimate stationary gyro bias and accelerometer angle offset from the first part of a run. */
export function calibrate(samples, { window = 0.5 } = {}) {
  const times = samples.series.time
  const end = times.findIndex((time) => time > window)
  const count = end < 0 ? times.length : Math.max(1, end)
  const mean = (values) => values.slice(0, count).reduce((sum, value) => sum + value, 0) / count
  return {
    gyroBias: mean(samples.series.gyroX),
    accelOffset: mean(samples.series.accelRoll),
    samples: count,
    note: 'Calibration assumes the vehicle is stationary for the first window. In a real aircraft, use a level surface and follow the flight-controller procedure.',
  }
}

export function complementaryFilter(samples, { alpha = 0.98, bias = 0 } = {}) {
  const output = []
  let angle = samples.series.accelRoll[0] ?? 0
  for (let index = 0; index < samples.series.time.length; index += 1) {
    const dt = index === 0 ? 0 : samples.series.time[index] - samples.series.time[index - 1]
    if (index > 0) angle = alpha * (angle + (samples.series.gyroX[index] - bias) * dt) + (1 - alpha) * samples.series.accelRoll[index]
    output.push(angle)
  }
  return output
}

// ---------------------------------------------------------------------------------------------
// Madgwick 6-axis filter. The quaternion and gradient follow Madgwick's 2010 report; the studio
// uses it to show how a nonlinear filter tracks a changing attitude.

function quaternionMultiply(a, b) {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  ]
}
function normalise(vector) { const n = Math.hypot(...vector); return n > 1e-12 ? vector.map((value) => value / n) : vector }

export function madgwickFilter(samples, { beta = 0.1, bias = 0 } = {}) {
  let q = [1, 0, 0, 0]
  const output = []
  for (let index = 0; index < samples.series.time.length; index += 1) {
    const dt = index === 0 ? 0 : samples.series.time[index] - samples.series.time[index - 1]
    const gx = samples.series.gyroX[index] * DEG, gy = samples.series.gyroY[index] * DEG, gz = samples.series.gyroZ[index] * DEG
    let ax = samples.series.accelX[index], ay = samples.series.accelY[index], az = samples.series.accelZ[index]
    const norm = Math.hypot(ax, ay, az)
    let gradient = [0, 0, 0, 0]
    if (norm > 0.01) {
      ax /= norm; ay /= norm; az /= norm
      const [q0, q1, q2, q3] = q
      gradient = [
        -2 * q2 * (2 * (q1 * q3 - q0 * q2) - ax) + 2 * q1 * (2 * (q0 * q1 + q2 * q3) - ay),
        -2 * q3 * (2 * (q1 * q3 - q0 * q2) - ax) - 2 * q2 * (2 * (q0 * q1 + q2 * q3) - ay) - 2 * q1 * (2 * (0.5 - q1 * q1 - q2 * q2) - az),
        2 * q0 * (2 * (q1 * q3 - q0 * q2) - ax) - 2 * q3 * (2 * (q0 * q1 + q2 * q3) - ay) - 2 * q2 * (2 * (0.5 - q1 * q1 - q2 * q2) - az),
        2 * q1 * (2 * (q1 * q3 - q0 * q2) - ax) + 2 * q0 * (2 * (q0 * q1 + q2 * q3) - ay),
      ]
      gradient = normalise(gradient)
    }
    const qDot = quaternionMultiply(q, [0, gx - bias * DEG, gy, gz]).map((value) => 0.5 * value)
    const next = q.map((value, component) => value + (qDot[component] - beta * gradient[component]) * dt)
    q = normalise(next)
    const [q0, q1, q2, q3] = q
    const roll = Math.atan2(2 * (q0 * q1 + q2 * q3), 1 - 2 * (q1 * q1 + q2 * q2)) * RAD
    output.push(roll)
  }
  return output
}

/** Two-state Kalman filter (angle, gyro bias) for roll. */
export function kalmanFilter(samples, { bias = 0, angleVariance = 0.5, biasVariance = 0.01, measurementVariance = 2.5, processAngle = 0.001, processBias = 0.00001 } = {}) {
  let angle = samples.series.accelRoll[0] ?? 0
  let estimatedBias = bias
  let p00 = angleVariance, p01 = 0, p10 = 0, p11 = biasVariance
  const output = []
  for (let index = 0; index < samples.series.time.length; index += 1) {
    const dt = index === 0 ? 0 : samples.series.time[index] - samples.series.time[index - 1]
    const rate = samples.series.gyroX[index] - estimatedBias
    angle += rate * dt
    p00 += dt * (dt * p11 - p01 - p10 + processAngle)
    p01 -= dt * p11
    p10 -= dt * p11
    p11 += processBias * dt
    const innovation = (samples.series.accelRoll[index] ?? angle) - angle
    const s = p00 + measurementVariance
    const k0 = p00 / s, k1 = p10 / s
    angle += k0 * innovation
    estimatedBias += k1 * innovation
    const nextP00 = (1 - k0) * p00
    const nextP01 = (1 - k0) * p01
    const nextP10 = p10 - k1 * p00
    const nextP11 = p11 - k1 * p01
    p00 = nextP00; p01 = nextP01; p10 = nextP10; p11 = nextP11
    output.push(angle)
  }
  return output
}

function rmse(error) { return Math.sqrt(error.reduce((sum, value) => sum + value * value, 0) / Math.max(1, error.length)) }

export function fusionMetrics(estimates, truth) {
  const error = estimates.map((value, index) => value - truth[index])
  return { rmse: rmse(error), maxError: Math.max(...error.map(Math.abs)), finalError: Math.abs(error.at(-1) ?? 0), drift: Math.abs((error.at(-1) ?? 0) - error[0]) }
}

/** Run every filter on one sample set and return aligned series with error metrics. */
export function compareFusion(samples, options = {}) {
  const calibrated = options.calibration ?? calibrate(samples)
  const complementary = complementaryFilter(samples, { alpha: options.alpha ?? 0.98, bias: calibrated.gyroBias })
  const madgwick = madgwickFilter(samples, { beta: options.beta ?? 0.1, bias: calibrated.gyroBias })
  const kalman = kalmanFilter(samples, { bias: calibrated.gyroBias })
  const truth = samples.series.roll
  return {
    time: samples.series.time,
    truth,
    accel: samples.series.accelRoll,
    gyroIntegrated: samples.series.gyroX.reduce((result, rate, index) => {
      if (index === 0) result.push(0)
      else result.push(result[index - 1] + (rate - calibrated.gyroBias) * (samples.series.time[index] - samples.series.time[index - 1]))
      return result
    }, []),
    complementary,
    madgwick,
    kalman,
    calibration: calibrated,
    metrics: {
      complementary: fusionMetrics(complementary, truth),
      madgwick: fusionMetrics(madgwick, truth),
      kalman: fusionMetrics(kalman, truth),
    },
  }
}

export { clamp }