/**
 * Flight-controller laboratory: a deterministic single-axis cascaded PID model.
 *
 * This is a teaching reduction of the existing Rotor Rising dynamics. It keeps the concepts that
 * matter for tuning — inertial plant, motor lag, torque saturation, derivative filtering and
 * anti-windup — without claiming to be the full 6-DOF simulator. The full quadcopter remains in
 * engine/drone. See docs/DRONE_LAB.md.
 */

import { seededRandom } from '../pcb/units.js'

export const CONTROL_VERSION = 1
export const DEG = Math.PI / 180
export const RAD = 180 / Math.PI

export const DEFAULT_TUNING = Object.freeze({
  inertia: 0.0025,
  damping: 0.0008,
  kpAngle: 6,
  rateKp: 0.08,
  rateKi: 0.5,
  rateKd: 0.002,
  rateLimit: 360,
  torqueMax: 1.5,
  motorTau: 0.02,
  targetDeg: 30,
  duration: 2.5,
  dt: 0.002,
  noiseDeg: 0,
  disturbanceAt: 1.2,
  disturbanceDuration: 0.1,
  disturbanceTorque: 0.12,
  seed: 42,
})

export const GAIN_FIELDS = {
  kpAngle: { label: 'Angle P', min: 0, max: 30, step: 0.1, unit: '1/s' },
  rateKp: { label: 'Rate P', min: 0, max: 1, step: 0.001, unit: 'N·m/(°/s)' },
  rateKi: { label: 'Rate I', min: 0, max: 10, step: 0.01, unit: 'N·m/(°)' },
  rateKd: { label: 'Rate D', min: 0, max: 0.05, step: 0.0001, unit: 'N·m·s/°' },
  rateLimit: { label: 'Rate limit', min: 30, max: 1080, step: 10, unit: '°/s' },
  torqueMax: { label: 'Torque limit', min: 0.05, max: 5, step: 0.05, unit: 'N·m' },
}

export const PRESETS = [
  { id: 'sluggish', name: 'Sluggish', description: 'Low gains: stable but slow to reach the target.', values: { kpAngle: 2.5, rateKp: 0.035, rateKi: 0.15, rateKd: 0.0008 } },
  { id: 'balanced', name: 'Balanced', description: 'The default teaching tune: quick enough with modest overshoot.', values: { kpAngle: 6, rateKp: 0.08, rateKi: 0.5, rateKd: 0.002 } },
  { id: 'aggressive', name: 'Aggressive', description: 'High gains: fast, but close to oscillation and motor saturation.', values: { kpAngle: 12, rateKp: 0.18, rateKi: 1.6, rateKd: 0.004 } },
  { id: 'unstable', name: 'Unstable example', description: 'High gains with a slow motor response. Use this to see divergence and saturation.', values: { kpAngle: 30, rateKp: 0.2, rateKi: 20, rateKd: 0, rateLimit: 1080, motorTau: 0.08 } },
]

export class PID {
  constructor({ kp = 0, ki = 0, kd = 0, outputLimit = Infinity, integralLimit = Infinity, derivativeFilter = 0 } = {}) {
    this.kp = kp; this.ki = ki; this.kd = kd
    this.outputLimit = outputLimit
    this.integralLimit = integralLimit
    this.derivativeFilter = derivativeFilter
    this.integral = 0
    this.previousMeasurement = null
    this.derivative = 0
  }

  reset() { this.integral = 0; this.previousMeasurement = null; this.derivative = 0 }

  update(setpoint, measurement, dt) {
    const error = setpoint - measurement
    this.integral += error * dt
    this.integral = Math.max(-this.integralLimit, Math.min(this.integralLimit, this.integral))
    const rawDerivative = this.previousMeasurement == null ? 0 : -(measurement - this.previousMeasurement) / Math.max(1e-9, dt)
    const alpha = this.derivativeFilter > 0 ? dt / (this.derivativeFilter + dt) : 1
    this.derivative += alpha * (rawDerivative - this.derivative)
    this.previousMeasurement = measurement
    let output = this.kp * error + this.ki * this.integral + this.kd * this.derivative
    if (Math.abs(output) > this.outputLimit) {
      output = Math.sign(output) * this.outputLimit
      // Conditional integration: stop winding when the output is saturated in the same direction.
      if (Math.sign(error) === Math.sign(output)) this.integral -= error * dt
    }
    return output
  }
}

export function mergeTuning(values = {}) {
  const merged = { ...DEFAULT_TUNING, ...values }
  for (const [key, value] of Object.entries(merged)) if (!Number.isFinite(value)) merged[key] = DEFAULT_TUNING[key]
  merged.inertia = Math.max(0.0001, merged.inertia)
  merged.damping = Math.max(0, merged.damping)
  merged.dt = Math.max(0.0002, Math.min(0.02, merged.dt))
  merged.duration = Math.max(0.2, Math.min(20, merged.duration))
  return merged
}

/**
 * Simulate a step command on one axis. The outer angle loop produces a rate setpoint; the inner
 * rate loop produces torque. Motor lag and torque saturation are explicit, so the learner sees why
 * increasing a gain stops helping.
 */
export function simulateTuning(input = {}) {
  const params = mergeTuning(input)
  const random = seededRandom(params.seed)
  const dt = params.dt
  const steps = Math.min(200000, Math.floor(params.duration / dt))
  const angleController = new PID({ kp: params.kpAngle, outputLimit: params.rateLimit })
  const rateController = new PID({ kp: params.rateKp, ki: params.rateKi, kd: params.rateKd, outputLimit: params.torqueMax, integralLimit: params.torqueMax / Math.max(1e-6, params.rateKi), derivativeFilter: 0.008 })
  let angle = 0, rate = 0, torque = 0, command = 0
  const target = params.targetDeg * DEG
  const series = { time: [], target: [], angle: [], rate: [], torque: [], command: [], measurement: [] }
  const events = []
  for (let step = 0; step <= steps; step += 1) {
    const t = step * dt
    const measuredAngle = angle * RAD + (params.noiseDeg ? (random() * 2 - 1) * params.noiseDeg : 0)
    const rateSetpointDeg = angleController.update(target * RAD, measuredAngle, dt)
    const measuredRate = rate * RAD + (params.noiseDeg ? (random() * 2 - 1) * params.noiseDeg * 4 : 0)
    command = rateController.update(rateSetpointDeg, measuredRate, dt)
    const disturbanceActive = t >= params.disturbanceAt && t < params.disturbanceAt + params.disturbanceDuration
    const disturbance = disturbanceActive ? params.disturbanceTorque : 0
    if (step === Math.round(params.disturbanceAt / dt) && params.disturbanceTorque) events.push({ t, type: 'disturbance', torque: params.disturbanceTorque })
    const saturated = Math.abs(command) >= params.torqueMax * 0.999
    if (saturated && !events.some((event) => event.type === 'saturation')) events.push({ t, type: 'saturation', command })
    const motorTarget = command
    torque += (motorTarget - torque) * Math.min(1, dt / Math.max(1e-4, params.motorTau))
    const acceleration = (torque + disturbance - params.damping * rate) / params.inertia
    rate += acceleration * dt
    angle += rate * dt
    series.time.push(t)
    series.target.push(params.targetDeg)
    series.angle.push(angle * RAD)
    series.rate.push(rate * RAD)
    series.torque.push(torque)
    series.command.push(command)
    series.measurement.push(measuredAngle)
    if (Math.abs(angle * RAD) > 180 && !events.some((event) => event.type === 'diverged')) events.push({ t, type: 'diverged', angleDeg: angle * RAD })
  }
  const metrics = tuningMetrics(series, params)
  if (!metrics.stable) events.push({ t: params.duration, type: 'unstable', message: 'The response did not settle; inspect the gains and the torque limit.' })
  return { version: CONTROL_VERSION, params, series, events, metrics, explanation: explainTuning(metrics, params) }
}

function crossingTime(time, values, predicate) {
  for (let index = 0; index < values.length; index += 1) if (predicate(values[index])) return time[index]
  return null
}

export function tuningMetrics(series, params = DEFAULT_TUNING) {
  const { time, target, angle, rate } = series
  if (!time.length) return null
  const targetValue = target.at(-1) ?? params.targetDeg
  const initial = angle[0]
  const span = targetValue - initial
  const direction = Math.sign(span) || 1
  const peak = direction > 0 ? Math.max(...angle) : Math.min(...angle)
  const overshoot = Math.abs(span) > 1e-9 ? Math.max(0, direction * (peak - targetValue) / Math.abs(span)) * 100 : 0
  const t10 = crossingTime(time, angle, (value) => direction > 0 ? value >= initial + span * 0.1 : value <= initial + span * 0.1)
  const t90 = crossingTime(time, angle, (value) => direction > 0 ? value >= initial + span * 0.9 : value <= initial + span * 0.9)
  const band = Math.max(Math.abs(span) * 0.02, 0.25)
  let settlingTime = null
  for (let index = angle.length - 1; index >= 0; index -= 1) if (Math.abs(angle[index] - targetValue) > band) { settlingTime = time[Math.min(angle.length - 1, index + 1)]; break }
  const final = angle.at(-1)
  const steadyStateError = Math.abs(targetValue - final)
  const tail = angle.slice(Math.floor(angle.length * 0.7))
  const meanTail = tail.reduce((sum, value) => sum + value, 0) / Math.max(1, tail.length)
  const tailVariance = tail.reduce((sum, value) => sum + (value - meanTail) ** 2, 0) / Math.max(1, tail.length)
  let zeroCrossings = 0
  for (let index = 1; index < tail.length; index += 1) if ((tail[index] - targetValue) * (tail[index - 1] - targetValue) < 0) zeroCrossings += 1
  const disturbanceIndex = Math.round((params.disturbanceAt ?? 1.2) / Math.max(1e-6, params.dt ?? 0.002))
  const afterDisturbance = angle.slice(Math.min(angle.length - 1, disturbanceIndex))
  const disturbancePeak = afterDisturbance.length ? Math.max(...afterDisturbance.map((value) => Math.abs(value - targetValue))) : 0
  const recoveryIndex = afterDisturbance.findIndex((value) => Math.abs(value - targetValue) <= band)
  const disturbanceRecovery = recoveryIndex < 0 ? null : (afterDisturbance.length ? (disturbanceIndex + recoveryIndex) * (params.dt ?? 0.002) - (params.disturbanceAt ?? 1.2) : null)
  const maxRate = Math.max(...rate.map(Math.abs))
  const saturatedSamples = series.command.filter((value) => Math.abs(value) >= (params.torqueMax ?? 1.5) * 0.999).length
  return {
    finalDeg: final,
    targetDeg: targetValue,
    overshoot,
    riseTime: t10 != null && t90 != null ? t90 - t10 : null,
    settlingTime,
    steadyStateError,
    oscillation: zeroCrossings,
    oscillationStdDev: Math.sqrt(tailVariance),
    disturbancePeak,
    disturbanceRecovery,
    maxRateDegS: maxRate,
    saturationPercent: series.command.length ? saturatedSamples / series.command.length * 100 : 0,
    stable: Number.isFinite(final) && Math.abs(final) < 180 && Math.sqrt(tailVariance) < 5,
  }
}

export function explainTuning(metrics, params = DEFAULT_TUNING) {
  if (!metrics) return { status: 'unknown', summary: 'No response data.', reasons: [] }
  const reasons = []
  let status = 'balanced'
  if (!metrics.stable) { status = 'unstable'; reasons.push('The response diverges or oscillates continuously. Reduce rate P and increase damping before raising I.') }
  else if (metrics.settlingTime == null || metrics.settlingTime > params.duration * 0.8) { status = 'sluggish'; reasons.push('The response has not settled within most of the run. Increase angle P or rate P in small steps.') }
  else if (metrics.overshoot > 25) { status = 'aggressive'; reasons.push('Overshoot above 25% means the controller is too aggressive for this inertia. Reduce rate P, or add rate D to damp the approach.') }
  if (metrics.steadyStateError > 2) reasons.push('A steady angle error remains. That usually needs integral action or a larger angle P; check for a torque limit or a disturbance that the controller cannot oppose.')
  if (metrics.saturationPercent > 10) reasons.push('The torque command saturates for a large part of the run. More gain cannot produce more torque; reduce the requested rate or use a stronger actuator.')
  if (metrics.oscillation > 8) reasons.push('The tail crosses the target repeatedly. The loop is under-damped; add derivative action or reduce proportional gain.')
  if (!reasons.length) reasons.push('The loop reaches the target with modest overshoot and settles. Check disturbance recovery and motor saturation before calling it finished.')
  return { status, summary: `Status: ${status}. Final ${metrics.finalDeg.toFixed(1)}°, overshoot ${metrics.overshoot.toFixed(1)}%, settle ${metrics.settlingTime == null ? '—' : `${metrics.settlingTime.toFixed(2)} s`}.`, reasons }
}

/** Simple before/after comparison used by the lab's saved baseline. */
export function compareTunings(before, after) {
  if (!before?.metrics || !after?.metrics) return null
  const keys = ['overshoot', 'settlingTime', 'steadyStateError', 'disturbanceRecovery', 'oscillation']
  return Object.fromEntries(keys.map((key) => {
    const a = before.metrics[key], b = after.metrics[key]
    return [key, { before: a, after: b, delta: Number.isFinite(a) && Number.isFinite(b) ? b - a : null }]
  }))
}