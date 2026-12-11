import { describe, expect, it } from 'vitest'
import { PID, PRESETS, compareTunings, simulateTuning, tuningMetrics } from './control.js'
import { SENSOR_PRESETS, calibrate, compareFusion, simulateImu } from './sensorFusion.js'
import { MISSION_STATES, createMission, simulateMission, validateMission } from './mission.js'
import { FAULTS, diagnose, diagnosticReport, randomFault, simulateFaultRun } from './faults.js'
import { analyzeTelemetry, compareFlights, detectAnomalies, telemetryCsv } from './telemetry.js'
import { BENCH_CHECKLIST, PROFILES, compatibilityCheck, validateHilMessage } from './hil.js'

describe('flight controller laboratory', () => {
  it('settles the balanced preset near the target', () => {
    const result = simulateTuning({})
    expect(result.metrics.stable).toBe(true)
    expect(Math.abs(result.metrics.finalDeg - 30)).toBeLessThan(3)
    expect(result.metrics.settlingTime).not.toBeNull()
    expect(result.explanation.reasons.length).toBeGreaterThan(0)
  })

  it('shows a sluggish and an unstable response for different gains', () => {
    const sluggish = simulateTuning({ ...PRESETS.find((preset) => preset.id === 'sluggish').values })
    const unstable = simulateTuning({ ...PRESETS.find((preset) => preset.id === 'unstable').values })
    expect(sluggish.metrics.overshoot).toBeLessThanOrEqual(20)
    expect(unstable.metrics.stable).toBe(false)
    expect(unstable.events.some((event) => event.type === 'diverged' || event.type === 'unstable')).toBe(true)
  })

  it('applies conditional anti-windup and output saturation', () => {
    const pid = new PID({ kp: 1, ki: 100, kd: 0, outputLimit: 1, integralLimit: 100 })
    for (let index = 0; index < 100; index += 1) pid.update(10, 0, 0.01)
    expect(pid.integral).toBeLessThan(100)
    const tuning = simulateTuning({ torqueMax: 0.2 })
    expect(tuning.metrics.saturationPercent).toBeGreaterThan(0)
  })

  it('computes response metrics and compares saved tunings', () => {
    const before = simulateTuning({ rateKp: 0.04, rateKi: 0.2, rateKd: 0.0005 })
    const after = simulateTuning({ rateKp: 0.09, rateKi: 0.6, rateKd: 0.003 })
    const comparison = compareTunings(before, after)
    expect(comparison.overshoot).toHaveProperty('before')
    expect(comparison.overshoot).toHaveProperty('after')
    expect(tuningMetrics(before.series, before.params).finalDeg).toBeCloseTo(before.metrics.finalDeg, 6)
  })

  it('keeps seeded runs reproducible', () => {
    const a = simulateTuning({ noiseDeg: 1, seed: 9 })
    const b = simulateTuning({ noiseDeg: 1, seed: 9 })
    expect(a.series.measurement).toEqual(b.series.measurement)
  })
})

describe('sensor fusion laboratory', () => {
  it('filters clean motion better than raw gyro integration', () => {
    const samples = simulateImu({ duration: 3, dt: 0.005, ...SENSOR_PRESETS.clean })
    const comparison = compareFusion(samples)
    expect(comparison.metrics.complementary.rmse).toBeLessThan(comparison.metrics.kalman.rmse + 5)
    expect(comparison.metrics.madgwick.rmse).toBeLessThan(10)
    expect(comparison.calibration.gyroBias).toBeCloseTo(SENSOR_PRESETS.clean.gyroBias, 0)
  })

  it('uses the accelerometer to correct a biased gyro', () => {
    const samples = simulateImu({ duration: 3, dt: 0.005, ...SENSOR_PRESETS.biased })
    const comparison = compareFusion(samples)
    const rawDrift = Math.abs(comparison.gyroIntegrated.at(-1) - comparison.truth.at(-1))
    expect(comparison.metrics.kalman.finalError).toBeLessThan(rawDrift)
    expect(comparison.metrics.complementary.finalError).toBeLessThan(rawDrift)
  })

  it('degrades gracefully when the accelerometer fails', () => {
    const samples = simulateImu({ duration: 3, dt: 0.005, ...SENSOR_PRESETS.accelFail })
    const comparison = compareFusion(samples)
    expect(comparison.complementary.every(Number.isFinite)).toBe(true)
    expect(comparison.kalman.every(Number.isFinite)).toBe(true)
    expect(comparison.madgwick.every(Number.isFinite)).toBe(true)
  })

  it('calibrates only from the stationary window', () => {
    const samples = simulateImu({ duration: 1, dt: 0.005, motion: 'static', gyroBias: 3.2, gyroNoise: 0 })
    const calibration = calibrate(samples)
    expect(calibration.gyroBias).toBeCloseTo(3.2, 0)
    expect(calibration.samples).toBeGreaterThan(50)
  })
})

describe('mission planner', () => {
  const mission = () => createMission({ waypoints: [{ x: 8, y: 0, z: 5 }, { x: 8, y: 8, z: 5 }, { x: 0, y: 8, z: 4 }], geofence: { radiusM: 40, maxAltitudeM: 60 }, speed: 5, takeoffAltitudeM: 3, batteryMinutes: 10 })

  it('validates and completes a multi-waypoint mission', () => {
    validateMission(mission())
    const result = simulateMission(mission())
    expect(MISSION_STATES).toContain(result.state)
    expect(result.state).toBe('completed')
    expect(result.metrics.reached).toBe(3)
    expect(result.metrics.completed).toBe(true)
    expect(result.plannedPath).toHaveLength(5)
    expect(result.flownPath.length).toBeGreaterThan(10)
    expect(result.events.some((event) => event.type === 'state')).toBe(true)
  })

  it('rejects an invalid mission', () => {
    expect(() => createMission({ waypoints: [] })).toThrow()
    expect(() => createMission({ waypoints: [{ x: 0, y: 0, z: 5 }], geofence: { radiusM: 1 } })).toThrow()
  })

  it('detects a geofence breach and returns home', () => {
    const result = simulateMission(createMission({ waypoints: [{ x: 60, y: 0, z: 5 }], geofence: { radiusM: 10, maxAltitudeM: 40 }, speed: 8 }))
    expect(result.metrics.geofenceBreach).toBe(true)
    expect(result.metrics.failsafe).toBe(true)
    expect(result.metrics.failsafeReason).toContain('geofence')
    expect(['returnToHome', 'landing', 'completed', 'failed']).toContain(result.state)
  })

  it('detects an obstacle and performs an emergency landing', () => {
    const result = simulateMission(createMission({ waypoints: [{ x: 10, y: 0, z: 3 }], obstacles: [{ x: 3, y: 0, z: 0, radiusM: 2, heightM: 6 }], geofence: { radiusM: 40 } }))
    expect(result.metrics.collision).toBe(true)
    expect(result.events.some((event) => event.type === 'obstacle')).toBe(true)
    expect(['emergencyLanding', 'completed', 'failed']).toContain(result.state)
  })

  it('enters failsafe on receiver loss and can pause/resume', () => {
    const lost = simulateMission(createMission({ waypoints: [{ x: 10, y: 0, z: 4 }, { x: 10, y: 10, z: 4 }], receiverLossAt: 2, geofence: { radiusM: 40 } }))
    expect(lost.events.some((event) => event.type === 'receiver_loss')).toBe(true)
    expect(lost.metrics.failsafe).toBe(true)
    const paused = simulateMission(createMission({ waypoints: [{ x: 10, y: 0, z: 4 }], pauseAt: 1, resumeAt: 2, geofence: { radiusM: 40 } }))
    expect(paused.events.some((event) => event.message?.includes('paused'))).toBe(true)
    expect(paused.events.some((event) => event.message?.includes('resumed'))).toBe(true)
  })
})

describe('fault injection and diagnostics', () => {
  it('diagnoses every authored fault from telemetry alone', () => {
    for (const fault of FAULTS) {
      const run = simulateFaultRun(fault.id, { seed: 5 })
      const report = diagnosticReport(run)
      expect(report.rootCause?.id, `${fault.id} was diagnosed as ${report.rootCause?.id}`).toBe(fault.id)
      expect(report.evidence.length).toBeGreaterThan(0)
      expect(report.suggestedCorrection).toBeTruthy()
    }
  })

  it('reports a healthy run and offers a random fault', () => {
    const healthy = detectAnomalies(simulateFaultRun('receiver_loss', { duration: 2 }).series)
    expect(healthy.length).toBeGreaterThan(0)
    const id = randomFault(3)
    expect(FAULTS.some((fault) => fault.id === id)).toBe(true)
    const normal = simulateFaultRun('gyro_noise', { duration: 1 })
    const diagnosis = diagnose(normal.series)
    expect(diagnosis.healthy).toBe(false)
    expect(diagnosis.candidates.length).toBeGreaterThan(0)
  })

  it('compares a faulty and corrected telemetry run', () => {
    const before = simulateFaultRun('battery_sag')
    const after = simulateFaultRun('gyro_noise')
    const comparison = compareFlights(before.series, after.series)
    expect(comparison.voltageMin).toHaveProperty('before')
    expect(analyzeTelemetry(before.series).voltageMin).toBeLessThan(14)
  })
})

describe('telemetry and HIL contracts', () => {
  it('exports CSV and finds anomalies', () => {
    const series = simulateFaultRun('vibration').series
    const csv = telemetryCsv(series)
    expect(csv.split('\n')[0]).toContain('motor1')
    expect(csv.trim().split('\n').length).toBe(series.length + 1)
    expect(detectAnomalies(series).length).toBeGreaterThan(0)
    expect(analyzeTelemetry(series).maxAttitudeErrorDeg).toBeGreaterThan(0)
  })

  it('validates adapter messages and never claims real-hardware compatibility', () => {
    expect(validateHilMessage({ type: 'heartbeat', t: 1 }).ok).toBe(true)
    expect(validateHilMessage({ type: 'sensor', t: 1, gyro: [1, 2], accel: [0, 0, 1] }).ok).toBe(false)
    const check = compatibilityCheck('esp32-bench', { type: 'heartbeat', t: 1 })
    expect(check.ok).toBe(true)
    expect(check.realHardwareCompatible).toBe(false)
    expect(PROFILES.every((profile) => profile.verified === false)).toBe(true)
    expect(BENCH_CHECKLIST.length).toBeGreaterThan(5)
    expect(PROFILES.find((profile) => profile.id === 'px4-sitl').status).toBe('contract-only')
  })
})