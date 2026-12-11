/**
 * Telemetry and blackbox analysis.
 *
 * The analysis works on the same sample records the diagnostic lab and PID lab produce. It detects
 * observable anomalies, exports CSV and compares flights. Thresholds are teaching defaults, not
 * airworthiness limits.
 */

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)
const finite = (values) => values.filter((value) => Number.isFinite(value))

export function analyzeTelemetry(series = []) {
  if (!Array.isArray(series) || series.length < 2) return null
  const duration = series.at(-1).t - series[0].t
  const dt = duration / Math.max(1, series.length - 1)
  const errors = series.map((sample) => Number.isFinite(sample.roll) && Number.isFinite(sample.rollSetpoint) ? Math.abs(sample.roll - sample.rollSetpoint) : 0)
  const voltages = finite(series.map((sample) => sample.voltage))
  const currents = finite(series.map((sample) => sample.current))
  const motorValues = [0, 1, 2, 3].flatMap((index) => finite(series.map((sample) => sample.motor?.[index])))
  return {
    samples: series.length,
    duration,
    sampleRateHz: dt > 0 ? 1 / dt : null,
    maxAttitudeErrorDeg: Math.max(...errors),
    meanAttitudeErrorDeg: mean(errors),
    voltageMin: voltages.length ? Math.min(...voltages) : null,
    voltageMax: voltages.length ? Math.max(...voltages) : null,
    currentMax: currents.length ? Math.max(...currents) : null,
    currentMean: currents.length ? mean(currents) : null,
    motorSaturationPercent: motorValues.length ? motorValues.filter((value) => value >= 0.98 || value <= 0.02).length / motorValues.length * 100 : 0,
    signalLost: series.some((sample) => sample.signal === 0),
    gpsLost: series.some((sample) => sample.satellites === 0),
    i2cErrors: Math.max(...series.map((sample) => sample.i2cErrors ?? 0)),
    events: series.filter((sample) => sample.event).map((sample) => ({ t: sample.t, text: sample.event })),
  }
}

export function detectAnomalies(series = []) {
  const anomalies = []
  let previousI2c = 0
  for (const sample of series) {
    const error = Number.isFinite(sample.roll) && Number.isFinite(sample.rollSetpoint) ? Math.abs(sample.roll - sample.rollSetpoint) : 0
    if (error > 15) anomalies.push({ t: sample.t, type: 'attitude_error', severity: error > 30 ? 'critical' : 'warning', message: `Attitude error ${error.toFixed(1)}° exceeds the teaching threshold.` })
    if (Number.isFinite(sample.voltage) && sample.voltage < 14) anomalies.push({ t: sample.t, type: 'voltage_sag', severity: sample.voltage < 12.5 ? 'critical' : 'warning', message: `Pack voltage ${sample.voltage.toFixed(2)} V is low under load.` })
    if (Number.isFinite(sample.current) && sample.current > 40) anomalies.push({ t: sample.t, type: 'over_current', severity: 'warning', message: `Current ${sample.current.toFixed(1)} A is above the teaching limit.` })
    if ((sample.motor ?? []).some((value) => value >= 0.99)) anomalies.push({ t: sample.t, type: 'motor_saturation', severity: 'warning', message: 'A motor output is saturated; the controller has no further authority on that axis.' })
    if (Number.isFinite(sample.vibration) && sample.vibration > 0.3) anomalies.push({ t: sample.t, type: 'vibration', severity: 'warning', message: `Vibration level ${sample.vibration.toFixed(2)} exceeds the teaching threshold.` })
    if (sample.signal === 0 && !anomalies.some((item) => item.type === 'signal_loss')) anomalies.push({ t: sample.t, type: 'signal_loss', severity: 'critical', message: 'Receiver signal lost.' })
    if (sample.satellites === 0 && !anomalies.some((item) => item.type === 'gps_loss')) anomalies.push({ t: sample.t, type: 'gps_loss', severity: 'warning', message: 'GPS fix lost.' })
    if ((sample.i2cErrors ?? 0) > previousI2c) anomalies.push({ t: sample.t, type: 'i2c_error', severity: 'critical', message: `I2C error count rose to ${sample.i2cErrors}.` })
    previousI2c = sample.i2cErrors ?? previousI2c
    if (sample.baroAltitude == null && !anomalies.some((item) => item.type === 'baro_missing')) anomalies.push({ t: sample.t, type: 'baro_missing', severity: 'critical', message: 'Barometer data is missing.' })
  }
  // Collapse repeated identical messages so a long oscillation does not produce thousands of rows.
  const seen = new Set()
  return anomalies.filter((anomaly) => {
    const key = `${anomaly.type}:${Math.round(anomaly.t * 2) / 2}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).slice(0, 200)
}

export function eventMarkers(series = [], extraEvents = []) {
  const markers = detectAnomalies(series).map((anomaly, index) => ({ id: `anomaly-${index}`, t: anomaly.t, label: anomaly.type, severity: anomaly.severity, detail: anomaly.message }))
  for (const [index, event] of extraEvents.entries()) markers.push({ id: `event-${index}`, t: event.t ?? 0, label: event.type ?? 'event', severity: event.severity ?? 'info', detail: event.message ?? '' })
  return markers.sort((a, b) => a.t - b.t)
}

export function compareFlights(before, after) {
  const a = analyzeTelemetry(before), b = analyzeTelemetry(after)
  if (!a || !b) return null
  const keys = ['maxAttitudeErrorDeg', 'meanAttitudeErrorDeg', 'voltageMin', 'currentMax', 'motorSaturationPercent', 'i2cErrors']
  return Object.fromEntries(keys.map((key) => [key, { before: a[key], after: b[key], delta: Number.isFinite(a[key]) && Number.isFinite(b[key]) ? b[key] - a[key] : null }]))
}

const CSV_COLUMNS = ['t', 'rollSetpoint', 'roll', 'pitch', 'yaw', 'gyroX', 'gyroY', 'accelX', 'accelY', 'accelZ', 'motor1', 'motor2', 'motor3', 'motor4', 'voltage', 'current', 'signal', 'satellites', 'altitude', 'baroAltitude', 'vibration', 'i2cErrors', 'event']

export function telemetryCsv(series = []) {
  const rows = [CSV_COLUMNS.join(',')]
  for (const sample of series) {
    rows.push(CSV_COLUMNS.map((key) => {
      if (key.startsWith('motor')) return sample.motor?.[Number(key.at(-1)) - 1] ?? ''
      const value = sample[key]
      return value == null ? '' : String(value).replaceAll(',', ';')
    }).join(','))
  }
  return rows.join('\n') + '\n'
}

export function decimate(series = [], max = 1200) {
  if (series.length <= max) return series
  const step = Math.ceil(series.length / max)
  return series.filter((_, index) => index % step === 0 || index === series.length - 1)
}

export function flightScore(series, { target = 20 } = {}) {
  const analysis = analyzeTelemetry(series)
  if (!analysis) return null
  const attitude = Math.max(0, 100 - analysis.maxAttitudeErrorDeg * 4)
  const power = Math.max(0, 100 - Math.max(0, 16.8 - (analysis.voltageMin ?? 16.8)) * 12)
  const signal = analysis.signalLost ? 0 : 100
  const bus = analysis.i2cErrors ? Math.max(0, 100 - analysis.i2cErrors * 5) : 100
  return { attitude, power, signal, bus, overall: Math.round((attitude * 0.4 + power * 0.25 + signal * 0.2 + bus * 0.15)), target }
}
