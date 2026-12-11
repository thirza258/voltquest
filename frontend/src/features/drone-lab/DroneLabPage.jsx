import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../../i18n/index.jsx'
import { AppHeader } from '../workspace/AppHeader.jsx'
import SandboxBenchLayout from '../sandbox/SandboxBenchLayout.jsx'
import { Badge, Button, NumberField } from '../../ui/index.js'
import { LineChart } from '../pcb/Charts.jsx'
import { downloadJson, downloadText } from '../../lib/download.js'
import { readJson, writeJson } from '../../lib/storage.js'
import { DEFAULT_TUNING, GAIN_FIELDS, PRESETS, compareTunings, simulateTuning } from '../../engine/drone-lab/control.js'
import { MOTIONS, SENSOR_PRESETS, compareFusion, simulateImu } from '../../engine/drone-lab/sensorFusion.js'
import { simulateMission } from '../../engine/drone-lab/mission.js'
import { FAULTS, compareDiagnostic, diagnosticReport, simulateFaultRun } from '../../engine/drone-lab/faults.js'
import { analyzeTelemetry, compareFlights, detectAnomalies, telemetryCsv } from '../../engine/drone-lab/telemetry.js'
import { ADAPTER_CONTRACT, BENCH_CHECKLIST, HIL_ENABLED, PROFILES, compatibilityCheck, validateHilMessage } from '../../engine/drone-lab/hil.js'
import EngineeringAssessment from '../engineering/EngineeringAssessment.jsx'
import { assessDroneLab } from '../../engine/engineering/assessment.js'

const STORAGE = 'vq.drone-lab.v1'
const TABS = [['pid', 'PID lab'], ['fusion', 'Sensor fusion'], ['mission', 'Mission planner'], ['diagnostics', 'Diagnostics'], ['telemetry', 'Telemetry'], ['hil', 'Hardware-in-the-loop'], ['assessment', 'Assessment']]
const SAVE_LIMIT = 8

function loadStore() {
  const value = readJson(STORAGE, null)
  if (!value || typeof value !== 'object') return { runs: [], baseline: null, checklist: [] }
  return { runs: Array.isArray(value.runs) ? value.runs.filter((run) => run && typeof run.id === 'string' && Array.isArray(run.series)).slice(0, SAVE_LIMIT) : [], baseline: value.baseline ?? null, checklist: Array.isArray(value.checklist) ? value.checklist.filter(Number.isInteger) : [] }
}

function RangeField({ label, value, min, max, step, unit = '', onChange }) {
  return <label className="block text-xs">{label} <span className="font-mono text-slate-500">{value}{unit}</span><input type="range" className="mt-1 w-full accent-teal-600" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} /></label>
}

function Metric({ label, value, tone = '' }) { return <div className={`rounded border border-line p-2 text-xs ${tone}`}><p className="text-slate-500">{label}</p><p className="mt-1 font-semibold">{value}</p></div> }

function StateTimeline({ events = [] }) {
  return <ol className="max-h-56 space-y-1 overflow-y-auto text-xs">{events.map((event, index) => <li key={index} className={`rounded border p-2 ${event.type === 'failsafe' || event.type === 'obstacle' || event.type === 'battery_low' ? 'border-rose-200 bg-rose-50' : event.type === 'state' ? 'border-line bg-slate-50' : 'border-amber-200 bg-amber-50'}`}><span className="font-mono text-slate-500">{event.t.toFixed(1)}s</span> · {event.message ?? event.type}</li>)}</ol>
}

function MissionPlot({ result }) {
  if (!result) return null
  const waypoints = result.mission.waypoints
  const points = [...result.plannedPath, ...result.flownPath, ...(result.mission.obstacles ?? [])]
  const xs = points.map((point) => point.x), ys = points.map((point) => point.y)
  const minX = Math.min(-1, ...xs) - 2, maxX = Math.max(1, ...xs) + 2, minY = Math.min(-1, ...ys) - 2, maxY = Math.max(1, ...ys) + 2
  const W = 620, H = 320, pad = 30
  const sx = (x) => pad + (x - minX) / Math.max(1, maxX - minX) * (W - pad * 2)
  const sy = (y) => H - pad - (y - minY) / Math.max(1, maxY - minY) * (H - pad * 2)
  return <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full rounded border border-line bg-[#fbfdff]" role="img" aria-label="Planned and flown mission paths">
    <circle cx={sx(0)} cy={sy(0)} r={Math.max(3, (result.mission.geofence.radiusM ?? 40) / Math.max(1, maxX - minX) * (W - pad * 2))} fill="none" stroke="#cbd5e1" strokeDasharray="4 4" />
    <polyline points={result.plannedPath.map((point) => `${sx(point.x)},${sy(point.y)}`).join(' ')} fill="none" stroke="#94a3b8" strokeWidth="2" strokeDasharray="6 4" />
    <polyline points={result.flownPath.map((point) => `${sx(point.x)},${sy(point.y)}`).join(' ')} fill="none" stroke="#0f766e" strokeWidth="2.5" />
    {waypoints.map((waypoint, index) => <g key={index}><circle cx={sx(waypoint.x)} cy={sy(waypoint.y)} r="6" fill="#b45309" /><text x={sx(waypoint.x) + 8} y={sy(waypoint.y) + 4} fontSize="10" fill="#0f172a">WP{index + 1}</text></g>)}
    {(result.mission.obstacles ?? []).map((obstacle, index) => <circle key={index} cx={sx(obstacle.x)} cy={sy(obstacle.y)} r={Math.max(4, (obstacle.radiusM ?? 1) / Math.max(1, maxX - minX) * (W - pad * 2))} fill="#be123c" fillOpacity="0.25" stroke="#be123c" />)}
    <circle cx={sx(0)} cy={sy(0)} r="5" fill="#0f172a" /><text x={sx(0) + 8} y={sy(0) - 6} fontSize="10" fill="#0f172a">HOME</text>
    <text x={pad} y={18} fontSize="11" fill="#475569">dashed: planned · solid: flown · red: obstacle · grey: geofence</text>
  </svg>
}

export default function DroneLabPage({ sandbox = false }) {
  const { t } = useI18n()
  const [tab, setTab] = useState('pid')
  const [store, setStore] = useState(loadStore)
  useEffect(() => { writeJson(STORAGE, store) }, [store])

  const [tuning, setTuning] = useState({ ...DEFAULT_TUNING })
  const [pidResult, setPidResult] = useState(() => simulateTuning(DEFAULT_TUNING))
  const [baseline, setBaseline] = useState(store.baseline)
  const [notice, setNotice] = useState('')
  const [assessmentResult, setAssessmentResult] = useState(null)
  const [assessmentNotes, setAssessmentNotes] = useState('')
  const setGain = (key, value) => setTuning((current) => ({ ...current, [key]: value }))
  function runPid() { setPidResult(simulateTuning(tuning)); setAssessmentResult(null); setNotice('PID experiment run. The response below is deterministic for these inputs and seed.') }
  function applyPreset(preset) { const next = { ...DEFAULT_TUNING, ...preset.values }; setTuning(next); setPidResult(simulateTuning(next)); setAssessmentResult(null); setNotice(`${preset.name} gains applied.`) }
  const pidComparison = baseline && pidResult ? compareTunings(baseline, pidResult) : null

  const [fusionPreset, setFusionPreset] = useState('clean')
  const [fusionMotion, setFusionMotion] = useState('wave')
  const [alpha, setAlpha] = useState(0.98)
  const [beta, setBeta] = useState(0.1)
  const [fusion, setFusion] = useState(() => compareFusion(simulateImu({ ...SENSOR_PRESETS.clean, motion: 'wave' })))
  function runFusion() { const samples = simulateImu({ ...SENSOR_PRESETS[fusionPreset], motion: fusionMotion }); setFusion(compareFusion(samples, { alpha, beta })); setAssessmentResult(null); setNotice('Sensor run complete. Raw and filtered angles are plotted against truth.') }

  const [mission, setMission] = useState(() => ({ waypoints: [{ x: 8, y: 0, z: 5, speed: 5 }, { x: 8, y: 8, z: 5, speed: 5 }, { x: 0, y: 8, z: 4, speed: 4 }], geofence: { radiusM: 30, maxAltitudeM: 40 }, speed: 5, takeoffAltitudeM: 3, batteryMinutes: 10, obstacles: [], receiverLossAt: '', pauseAt: '', resumeAt: '' }))
  const [missionResult, setMissionResult] = useState(null)
  function updateWaypoint(index, key, value) { setMission((current) => ({ ...current, waypoints: current.waypoints.map((waypoint, i) => i === index ? { ...waypoint, [key]: value } : waypoint) })) }
  function runMission() { try { const result = simulateMission({ ...mission, receiverLossAt: mission.receiverLossAt === '' ? null : Number(mission.receiverLossAt), pauseAt: mission.pauseAt === '' ? null : Number(mission.pauseAt), resumeAt: mission.resumeAt === '' ? null : Number(mission.resumeAt) }); setMissionResult(result); setAssessmentResult(null); setNotice(`Mission finished in state ${result.state}.`) } catch (error) { setNotice(error.message) } }

  const [faultId, setFaultId] = useState('motor_failure')
  const [diagnostic, setDiagnostic] = useState(null)
  const [corrected, setCorrected] = useState(null)
  const [diagnosticReportState, setDiagnosticReportState] = useState(null)
  function runDiagnostic() { const run = simulateFaultRun(faultId); setDiagnostic(run); setCorrected(null); setDiagnosticReportState(diagnosticReport(run)); setAssessmentResult(null); setNotice('Diagnostic run complete. The report is derived from the telemetry only.') }
  function applyCorrection() { if (!diagnostic) return; const run = simulateFaultRun(faultId, { corrected: true }); setCorrected(run); setDiagnosticReportState(diagnosticReport(run)); setAssessmentResult(null); setNotice('Corrective action applied in the teaching model; compare the before and after telemetry.') }

  const [selectedRun, setSelectedRun] = useState(0)
  const [compareRun, setCompareRun] = useState('')
  const selected = store.runs[selectedRun] ?? null
  const other = store.runs.find((run) => run.id === compareRun) ?? null
  const comparison = selected && other ? compareFlights(selected.series, other.series) : null

  function saveRun(kind, series, label) {
    const entry = { id: `run-${Date.now()}`, kind, label, series: series.slice(0, 800), createdAt: new Date().toISOString() }
    setStore((current) => ({ ...current, runs: [entry, ...current.runs].slice(0, SAVE_LIMIT) })); setAssessmentResult(null)
    setNotice(`${label} saved to this browser.`)
  }

  const [hilProfile, setHilProfile] = useState('esp32-bench')
  const [hilMessage, setHilMessage] = useState('{"type":"heartbeat","t":1}')
  const [hilResult, setHilResult] = useState(null)
  const [checklist, setChecklist] = useState(store.checklist)
  function checkHil() { try { const parsed = JSON.parse(hilMessage); setHilResult(compatibilityCheck(hilProfile, parsed)); if (!validateHilMessage(parsed).ok) setNotice('The message has schema errors; see the detail below.') } catch { setHilResult({ ok: false, errors: ['The message is not valid JSON.'] }) } }
  function toggleChecklist(index) { const next = checklist.includes(index) ? checklist.filter((item) => item !== index) : [...checklist, index]; setChecklist(next); setStore((current) => ({ ...current, checklist: next })) }

  const pidChart = useMemo(() => pidResult ? [
    { name: 'Target angle', points: pidResult.series.time.map((time, index) => ({ x: time, y: pidResult.series.target[index] })), color: '#94a3b8' },
    { name: 'Attitude', points: pidResult.series.time.map((time, index) => ({ x: time, y: pidResult.series.angle[index] })), color: '#0f766e' },
    { name: 'Rate (°/s)', points: pidResult.series.time.map((time, index) => ({ x: time, y: pidResult.series.rate[index] / 10 })), color: '#b45309' },
  ] : [], [pidResult])
  const torqueChart = useMemo(() => pidResult ? [
    { name: 'Torque command', points: pidResult.series.time.map((time, index) => ({ x: time, y: pidResult.series.command[index] })), color: '#1d4ed8' },
    { name: 'Motor torque', points: pidResult.series.time.map((time, index) => ({ x: time, y: pidResult.series.torque[index] })), color: '#7e22ce' },
  ] : [], [pidResult])
  const fusionChart = useMemo(() => fusion ? [
    { name: 'Truth', points: fusion.time.map((time, index) => ({ x: time, y: fusion.truth[index] })), color: '#0f172a' },
    { name: 'Accelerometer', points: fusion.time.map((time, index) => ({ x: time, y: fusion.accel[index] })), color: '#94a3b8' },
    { name: 'Complementary', points: fusion.time.map((time, index) => ({ x: time, y: fusion.complementary[index] })), color: '#0f766e' },
    { name: 'Madgwick', points: fusion.time.map((time, index) => ({ x: time, y: fusion.madgwick[index] })), color: '#b45309' },
    { name: 'Kalman', points: fusion.time.map((time, index) => ({ x: time, y: fusion.kalman[index] })), color: '#1d4ed8' },
  ] : [], [fusion])
  const diagnosticChart = useMemo(() => diagnostic ? [
    { name: 'Roll setpoint', points: diagnostic.series.map((sample) => ({ x: sample.t, y: sample.rollSetpoint })), color: '#94a3b8' },
    { name: 'Roll', points: diagnostic.series.map((sample) => ({ x: sample.t, y: sample.roll })), color: '#be123c' },
  ] : [], [diagnostic])

  const content = <main className="mx-auto max-w-[1400px] px-3 py-4 sm:px-5">
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-white p-2 text-xs"><Link className="font-semibold text-brand-700 underline" to="/drone-engineering">{t('All drone courses')}</Link><span className="text-slate-300">/</span><Link className="text-slate-600 underline" to="/sandbox?bench=drone">{t('Full drone sandbox')}</Link><span className="ml-auto text-slate-500">{t('Experiments save in this browser')} · {store.runs.length}/{SAVE_LIMIT}</span></div>
      <div className="rounded-lg border border-line bg-white p-2"><div className="flex flex-wrap gap-1" role="tablist" aria-label={t('Drone lab views')}>{TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={`rounded px-2.5 py-1.5 text-xs font-medium ${tab === id ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`} onClick={() => setTab(id)}>{t(label)}</button>)}</div></div>
      {notice && <p role="status" className="mt-2 rounded bg-teal-50 p-2 text-xs text-brand-800">{notice}</p>}

      {tab === 'pid' && <div className="mt-3 grid gap-3 xl:grid-cols-[300px_minmax(0,1fr)]">
        <section className="space-y-3 rounded-lg border border-line bg-white p-3">
          <h2 className="text-sm font-semibold">{t('Cascaded PID tuning')}</h2>
          <div className="flex flex-wrap gap-1">{PRESETS.map((preset) => <Button key={preset.id} size="sm" variant="secondary" onClick={() => applyPreset(preset)}>{t(preset.name)}</Button>)}</div>
          {Object.entries(GAIN_FIELDS).map(([key, field]) => <RangeField key={key} label={t(field.label)} value={tuning[key]} min={field.min} max={field.max} step={field.step} unit={field.unit} onChange={(value) => setGain(key, value)} />)}
          <div className="grid grid-cols-2 gap-2"><NumberField label={t('Target (deg)')} value={tuning.targetDeg} onChange={(value) => setGain('targetDeg', value)} /><NumberField label={t('Duration (s)')} value={tuning.duration} onChange={(value) => setGain('duration', value)} /><NumberField label={t('Disturbance (N·m)')} value={tuning.disturbanceTorque} step={0.01} onChange={(value) => setGain('disturbanceTorque', value)} /><NumberField label={t('Noise (deg)')} value={tuning.noiseDeg} step={0.1} onChange={(value) => setGain('noiseDeg', value)} /></div>
          <div className="flex flex-wrap gap-2"><Button onClick={runPid}>{t('Run experiment')}</Button><Button variant="secondary" onClick={() => { setBaseline(pidResult); setStore((current) => ({ ...current, baseline: pidResult })) }}>{t('Set baseline')}</Button><Button variant="secondary" onClick={() => saveRun('pid', pidResult.series.time.map((time, index) => { const motor = 0.5 + pidResult.series.command[index] / Math.max(0.001, pidResult.params.torqueMax * 4); return { t: time, rollSetpoint: pidResult.series.target[index], roll: pidResult.series.angle[index], motor: [motor, motor, motor, motor], voltage: 16.8 - Math.abs(pidResult.series.command[index]) * 0.4, current: 18 + Math.abs(pidResult.series.command[index]) * 8, signal: 100, satellites: 12, vibration: 0.05, i2cErrors: 0 } }), t('PID step response'))}>{t('Save telemetry')}</Button></div>
          <p className="text-xs leading-5 text-slate-600">{t('Rate is divided by 10 in the top chart so both axes fit. The model includes motor lag, torque saturation, derivative filtering and anti-windup.')}</p>
        </section>
        <section className="min-w-0 space-y-3">
          <div className="rounded-lg border border-line bg-white p-3"><div className="flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold">{t('Response')}</h2><Badge tone={pidResult.metrics.stable ? 'success' : 'danger'}>{t(pidResult.metrics.stable ? 'Stable' : 'Unstable')}</Badge><span className="text-xs text-slate-500">{pidResult.explanation.summary}</span></div>
            <div className="mt-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6"><Metric label={t('Final angle')} value={`${pidResult.metrics.finalDeg.toFixed(1)}°`} /><Metric label={t('Overshoot')} value={`${pidResult.metrics.overshoot.toFixed(1)}%`} /><Metric label={t('Rise time')} value={pidResult.metrics.riseTime == null ? '—' : `${pidResult.metrics.riseTime.toFixed(2)} s`} /><Metric label={t('Settling')} value={pidResult.metrics.settlingTime == null ? '—' : `${pidResult.metrics.settlingTime.toFixed(2)} s`} /><Metric label={t('Steady error')} value={`${pidResult.metrics.steadyStateError.toFixed(2)}°`} /><Metric label={t('Saturation')} value={`${pidResult.metrics.saturationPercent.toFixed(1)}%`} tone={pidResult.metrics.saturationPercent > 10 ? 'border-amber-300 bg-amber-50' : ''} /></div>
            <div className="mt-3"><LineChart series={pidChart} xLabel={t('Time (s)')} yLabel={t('Angle (deg) / rate÷10')} /></div>
            <div className="mt-3"><LineChart series={torqueChart} xLabel={t('Time (s)')} yLabel={t('Torque (N·m)')} height={220} /></div>
            <div className="mt-3 rounded border border-line p-3 text-xs leading-6 text-slate-700"><p className="font-semibold">{t('Why this result')}</p><ul className="mt-1 list-disc space-y-1 pl-5">{pidResult.explanation.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></div>
          </div>
          {pidResult.events.length > 0 && <div className="rounded-lg border border-line bg-white p-3"><h3 className="text-sm font-semibold">{t('Events')}</h3><ul className="mt-2 space-y-1 text-xs">{pidResult.events.map((event, index) => <li key={index}><span className="font-mono text-slate-500">{event.t.toFixed(2)}s</span> · {event.type}{event.message ? ` · ${event.message}` : ''}</li>)}</ul></div>}
          {pidComparison && <div className="rounded-lg border border-line bg-white p-3"><h3 className="text-sm font-semibold">{t('Before and after')}</h3><div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">{Object.entries(pidComparison).map(([key, value]) => <Metric key={key} label={t(key)} value={`${Number.isFinite(value.before) ? Number(value.before).toFixed(2) : '—'} → ${Number.isFinite(value.after) ? Number(value.after).toFixed(2) : '—'}`} />)}</div></div>}
        </section>
      </div>}

      {tab === 'fusion' && <div className="mt-3 space-y-3">
        <section className="rounded-lg border border-line bg-white p-3"><div className="flex flex-wrap items-end gap-2"><label className="text-xs">{t('Sensor preset')}<select className="mt-1 block rounded border border-line p-1.5 text-sm" value={fusionPreset} onChange={(event) => setFusionPreset(event.target.value)}>{Object.entries(SENSOR_PRESETS).map(([id, preset]) => <option key={id} value={id}>{preset.name}</option>)}</select></label><label className="text-xs">{t('Motion')}<select className="mt-1 block rounded border border-line p-1.5 text-sm" value={fusionMotion} onChange={(event) => setFusionMotion(event.target.value)}>{Object.keys(MOTIONS).map((id) => <option key={id} value={id}>{id}</option>)}</select></label><NumberField label={t('Complementary alpha')} value={alpha} min={0.8} max={0.999} step={0.001} onChange={setAlpha} /><NumberField label={t('Madgwick beta')} value={beta} min={0.01} max={0.5} step={0.01} onChange={setBeta} /><Button onClick={runFusion}>{t('Run fusion comparison')}</Button><Button variant="secondary" onClick={() => { setFusionPreset('clean'); setFusionMotion('wave'); setFusion(compareFusion(simulateImu({ ...SENSOR_PRESETS.clean, motion: 'wave' }))) }}>{t('Reset')}</Button></div></section>
        <section className="rounded-lg border border-line bg-white p-3"><div className="flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold">{t('Orientation estimates')}</h2><span className="text-xs text-slate-500">{t('Calibration')}: gyro bias {fusion.calibration.gyroBias.toFixed(2)}°/s · accel offset {fusion.calibration.accelOffset.toFixed(2)}°</span></div><LineChart series={fusionChart} xLabel={t('Time (s)')} yLabel={t('Roll (deg)')} /><div className="mt-3 grid gap-2 sm:grid-cols-3">{Object.entries(fusion.metrics).map(([name, values]) => <div key={name} className="rounded border border-line p-2 text-xs"><p className="font-semibold capitalize">{name}</p><p>RMSE {values.rmse.toFixed(2)}° · {t('max')} {values.maxError.toFixed(2)}° · {t('final')} {values.finalError.toFixed(2)}°</p></div>)}</div><p className="mt-2 text-xs leading-5 text-slate-600">{t('The accelerometer gives an absolute but noisy angle; the gyro is smooth but drifts. The filters trade those errors. The accelerometer-failure preset shows why a filter cannot correct without a gravity reference.')}</p></section>
      </div>}

      {tab === 'mission' && <div className="mt-3 grid gap-3 xl:grid-cols-[340px_minmax(0,1fr)]">
        <section className="space-y-3 rounded-lg border border-line bg-white p-3">
          <h2 className="text-sm font-semibold">{t('Mission specification')}</h2>
          <div className="space-y-2">{mission.waypoints.map((waypoint, index) => <div key={index} className="rounded border border-line p-2 text-xs"><div className="flex items-center justify-between"><p className="font-semibold">WP{index + 1}</p><button type="button" className="text-rose-700 underline" onClick={() => setMission((current) => ({ ...current, waypoints: current.waypoints.filter((_, i) => i !== index) }))}>{t('Remove')}</button></div><div className="mt-1 grid grid-cols-2 gap-1"><NumberField label="X (m)" value={waypoint.x} onChange={(value) => updateWaypoint(index, 'x', value)} /><NumberField label="Y (m)" value={waypoint.y} onChange={(value) => updateWaypoint(index, 'y', value)} /><NumberField label="Z (m)" value={waypoint.z} onChange={(value) => updateWaypoint(index, 'z', value)} /><NumberField label="Speed (m/s)" value={waypoint.speed ?? mission.speed} onChange={(value) => updateWaypoint(index, 'speed', value)} /></div></div>)}</div>
          <Button size="sm" variant="secondary" onClick={() => setMission((current) => ({ ...current, waypoints: [...current.waypoints, { x: (current.waypoints.at(-1)?.x ?? 0) + 5, y: (current.waypoints.at(-1)?.y ?? 0) + 5, z: 4, speed: current.speed }] }))}>{t('Add waypoint')}</Button>
          <div className="grid grid-cols-2 gap-2"><NumberField label={t('Fence radius (m)')} value={mission.geofence.radiusM} onChange={(value) => setMission((current) => ({ ...current, geofence: { ...current.geofence, radiusM: value } }))} /><NumberField label={t('Max altitude (m)')} value={mission.geofence.maxAltitudeM} onChange={(value) => setMission((current) => ({ ...current, geofence: { ...current.geofence, maxAltitudeM: value } }))} /><NumberField label={t('Cruise (m/s)')} value={mission.speed} onChange={(value) => setMission((current) => ({ ...current, speed: value }))} /><NumberField label={t('Battery (min)')} value={mission.batteryMinutes} onChange={(value) => setMission((current) => ({ ...current, batteryMinutes: value }))} /><NumberField label={t('Receiver loss at (s)')} value={mission.receiverLossAt === '' ? 0 : mission.receiverLossAt} onChange={(value) => setMission((current) => ({ ...current, receiverLossAt: value || '' }))} /><NumberField label={t('Pause / resume (s)')} value={mission.pauseAt === '' ? 0 : mission.pauseAt} onChange={(value) => setMission((current) => ({ ...current, pauseAt: value || '', resumeAt: value ? value + 1 : '' }))} /></div>
          <div className="rounded border border-line p-2 text-xs"><div className="flex items-center justify-between"><p className="font-semibold">{t('Obstacles')}</p><button type="button" className="text-brand-700 underline" onClick={() => setMission((current) => ({ ...current, obstacles: [...current.obstacles, { x: 5, y: 0, z: 0, radiusM: 1.5, heightM: 4 }] }))}>{t('Add')}</button></div>{mission.obstacles.map((obstacle, index) => <div key={index} className="mt-1 grid grid-cols-2 gap-1"><NumberField label="X" value={obstacle.x} onChange={(value) => setMission((current) => ({ ...current, obstacles: current.obstacles.map((item, i) => i === index ? { ...item, x: value } : item) }))} /><NumberField label="Y" value={obstacle.y} onChange={(value) => setMission((current) => ({ ...current, obstacles: current.obstacles.map((item, i) => i === index ? { ...item, y: value } : item) }))} /></div>)}</div>
          <Button onClick={runMission}>{t('Run mission')}</Button>
        </section>
        <section className="min-w-0 space-y-3">
          {missionResult ? <>
            <div className="rounded-lg border border-line bg-white p-3"><div className="flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold">{t('Mission result')}</h2><Badge tone={missionResult.metrics.completed ? 'success' : 'danger'}>{missionResult.state}</Badge><span className="text-xs text-slate-600">{missionResult.metrics.reached}/{missionResult.metrics.totalWaypoints} {t('waypoints')} · {missionResult.metrics.duration.toFixed(1)} s · {missionResult.metrics.distanceM.toFixed(1)} m</span></div><div className="mt-3 grid gap-2 sm:grid-cols-4"><Metric label={t('Failsafe')} value={missionResult.metrics.failsafe ? missionResult.metrics.failsafeReason : t('none')} /><Metric label={t('Geofence')} value={missionResult.metrics.geofenceBreach ? t('breached') : t('clear')} /><Metric label={t('Battery left')} value={`${missionResult.metrics.batteryEndPercent.toFixed(1)}%`} /><Metric label={t('Events')} value={missionResult.metrics.events} /></div><div className="mt-3"><MissionPlot result={missionResult} /></div><Button size="sm" variant="secondary" onClick={() => saveRun('mission', missionResult.samples.map((sample) => ({ t: sample.t, rollSetpoint: 0, roll: 0, motor: [0.5, 0.5, 0.5, 0.5], voltage: 16.8 * sample.batteryPercent / 100, current: 18, signal: sample.signal ? 100 : 0, satellites: sample.gps ? 12 : 0, altitude: sample.position.z, vibration: 0.05, i2cErrors: 0 })), t('Mission replay'))}>{t('Save mission telemetry')}</Button><p className="mt-2 text-xs leading-5 text-slate-600">{missionResult.note}</p></div>
            <div className="rounded-lg border border-line bg-white p-3"><h3 className="text-sm font-semibold">{t('State machine and events')}</h3><StateTimeline events={missionResult.events} /></div>
          </> : <p className="rounded-lg border border-dashed border-line bg-white p-6 text-sm text-slate-600">{t('Run a mission to see the planned path, the path actually flown, the state transitions and failsafe events.')}</p>}
        </section>
      </div>}

      {tab === 'diagnostics' && <div className="mt-3 grid gap-3 xl:grid-cols-[320px_minmax(0,1fr)]">
        <section className="space-y-3 rounded-lg border border-line bg-white p-3"><h2 className="text-sm font-semibold">{t('Fault injection')}</h2><select className="w-full rounded border border-line p-2 text-sm" value={faultId} onChange={(event) => setFaultId(event.target.value)}>{FAULTS.map((fault) => <option key={fault.id} value={fault.id}>{fault.name} · {fault.category}</option>)}</select><p className="text-xs leading-5 text-slate-600">{FAULTS.find((fault) => fault.id === faultId)?.description}</p><div className="flex flex-wrap gap-2"><Button onClick={runDiagnostic}>{t('Run diagnostic test')}</Button><Button variant="secondary" disabled={!diagnostic} onClick={applyCorrection}>{t('Apply correction and rerun')}</Button></div><p className="text-xs leading-5 text-slate-600">{t('The diagnostic classifier sees only the generated telemetry, not the selected fault. The answer is rule-based evidence, not a manufacturer fault code.')}</p></section>
        <section className="min-w-0 space-y-3">{diagnosticReportState ? <div className="rounded-lg border border-line bg-white p-3"><div className="flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold">{t('Diagnostic report')}</h2><Badge tone={diagnosticReportState.healthy ? 'success' : diagnosticReportState.confidence > 0.7 ? 'success' : 'warning'}>{t('confidence')} {(diagnosticReportState.confidence * 100).toFixed(0)}%</Badge></div><p className="mt-2 text-lg font-semibold">{diagnosticReportState.faultName}</p><p className="mt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Root cause')}</p><p className="text-sm text-slate-700">{diagnosticReportState.rootCause?.description ?? t('No injected fault signature was found; review the raw telemetry.')}</p><p className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Evidence')}</p><ul className="list-disc pl-5 text-xs leading-6 text-slate-700">{diagnosticReportState.evidence.map((item) => <li key={item}>{item}</li>)}</ul>{diagnosticReportState.suggestedCorrection && <p className="mt-2 rounded bg-teal-50 p-2 text-xs leading-5 text-brand-900"><strong>{t('Corrective action')}:</strong> {diagnosticReportState.suggestedCorrection}</p>}{diagnosticReportState.candidates.length > 1 && <p className="mt-2 text-xs text-slate-600">{t('Other candidates')}: {diagnosticReportState.candidates.slice(1).map((candidate) => `${candidate.name} (${(candidate.score * 100).toFixed(0)}%)`).join(', ')}</p>}</div> : <p className="rounded-lg border border-dashed border-line bg-white p-6 text-sm text-slate-600">{t('Choose a fault and run a diagnostic test. The report will identify the observable signature.')}</p>}
          {diagnostic && <div className="rounded-lg border border-line bg-white p-3"><div className="mb-2 flex justify-end"><Button size="sm" variant="secondary" onClick={() => saveRun('diagnostic', diagnostic.series, `Diagnostic: ${diagnostic.fault.name}`)}>{t('Save diagnostic telemetry')}</Button></div><LineChart series={diagnosticChart} xLabel={t('Time (s)')} yLabel={t('Roll (deg)')} /><p className="mt-2 text-xs text-slate-600">{t('Telemetry only: roll setpoint and measured roll. The motor, voltage, signal, GPS, bus and vibration channels are analysed as well.')}</p></div>}
          {corrected && diagnostic && <div className="rounded-lg border border-line bg-white p-3"><h3 className="text-sm font-semibold">{t('Before and after correction')}</h3><div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(compareDiagnostic(diagnostic, corrected)).filter(([key]) => key !== 'note').map(([key, value]) => <Metric key={key} label={key} value={`${value.before} → ${value.after}`} />)}</div></div>}
        </section>
      </div>}

      {tab === 'telemetry' && <div className="mt-3 space-y-3">
        <section className="rounded-lg border border-line bg-white p-3"><div className="flex flex-wrap items-end gap-2"><label className="text-xs">{t('Saved run')}<select className="mt-1 block min-w-56 rounded border border-line p-1.5 text-sm" value={selectedRun} onChange={(event) => setSelectedRun(Number(event.target.value))}>{store.runs.map((run, index) => <option key={run.id} value={index}>{run.label} · {new Date(run.createdAt).toLocaleString()}</option>)}</select></label><label className="text-xs">{t('Compare with')}<select className="mt-1 block min-w-48 rounded border border-line p-1.5 text-sm" value={compareRun} onChange={(event) => setCompareRun(event.target.value)}><option value="">{t('Choose a run')}</option>{store.runs.map((run) => <option key={run.id} value={run.id}>{run.label}</option>)}</select></label><Button variant="secondary" disabled={!selected} onClick={() => selected && downloadText(telemetryCsv(selected.series), `${selected.label.replace(/[^A-Za-z0-9_-]+/g, '-')}.csv`, 'text/csv')}>{t('Download CSV')}</Button><Button variant="secondary" disabled={!selected} onClick={() => selected && downloadJson(selected, `${selected.label.replace(/[^A-Za-z0-9_-]+/g, '-')}.json`)}>{t('Export JSON')}</Button></div>{!store.runs.length && <p className="mt-2 text-sm text-slate-600">{t('No saved runs yet. Run the PID lab or a diagnostic test and choose Save telemetry.')}</p>}</section>
        {selected && <section className="rounded-lg border border-line bg-white p-3"><h2 className="text-sm font-semibold">{selected.label} · {selected.kind}</h2><div className="mt-2 grid gap-2 sm:grid-cols-4">{Object.entries(analyzeTelemetry(selected.series) ?? {}).filter(([key]) => ['maxAttitudeErrorDeg', 'voltageMin', 'currentMax', 'motorSaturationPercent'].includes(key)).map(([key, value]) => <Metric key={key} label={key} value={typeof value === 'number' ? value.toFixed(2) : String(value)} />)}</div><div className="mt-3"><LineChart series={[{ name: 'Roll', points: selected.series.map((sample) => ({ x: sample.t, y: sample.roll ?? 0 })), color: '#0f766e' }, { name: 'Setpoint', points: selected.series.map((sample) => ({ x: sample.t, y: sample.rollSetpoint ?? 0 })), color: '#94a3b8' }]} xLabel={t('Time (s)')} yLabel={t('Roll (deg)')} /></div><div className="mt-3 grid gap-3 lg:grid-cols-2"><div><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Anomalies')}</h3><ul className="mt-1 max-h-48 space-y-1 overflow-y-auto text-xs">{detectAnomalies(selected.series).map((anomaly, index) => <li key={index} className={anomaly.severity === 'critical' ? 'text-rose-700' : 'text-amber-800'}><span className="font-mono">{anomaly.t.toFixed(2)}s</span> · {anomaly.message}</li>)}</ul></div><div><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Multi-flight comparison')}</h3>{comparison ? <div className="mt-1 space-y-1 text-xs">{Object.entries(comparison).map(([key, value]) => <p key={key}><span className="font-mono">{key}</span>: {value.before} → {value.after} ({value.delta == null ? '—' : value.delta.toFixed(2)})</p>)}</div> : <p className="mt-1 text-xs text-slate-600">{t('Choose a second run to compare.')}</p>}</div></div></section>}
      </div>}

      {tab === 'hil' && <div className="mt-3 space-y-3">
        <section className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><p className="font-semibold">{t('Hardware integration is disabled by default.')}</p><p className="mt-1 text-xs leading-6">{t('VoltQuest does not open serial ports, send MAVLink or command real motors. This page validates adapter message contracts and shows what an external bench bridge would need. Simulator-only firmware helpers are not compatible with real flight hardware. No automatic transition from simulation to physical flight is provided.')} {HIL_ENABLED ? '' : t('HIL_ENABLED is false in the engine.')}</p></section>
        <section className="grid gap-3 lg:grid-cols-2">{[...PROFILES].map((profile) => <div key={profile.id} className="rounded-lg border border-line bg-white p-3"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold">{profile.name}</h3><Badge tone={profile.verified ? 'success' : 'warning'}>{profile.status}</Badge></div><p className="mt-1 text-xs text-slate-600">{profile.transport} · {profile.maxRateHz} Hz · {profile.category}</p><p className="mt-2 text-xs leading-5 text-slate-700">{profile.notes}</p><p className="mt-1 text-xs text-slate-500">{t('Requirements')}: {profile.requirements.join(' · ')}</p></div>)}</section>
        <section className="rounded-lg border border-line bg-white p-3"><h3 className="text-sm font-semibold">{t('Adapter message check')}</h3><div className="mt-2 grid gap-2 lg:grid-cols-[220px_minmax(0,1fr)_auto]"><label className="text-xs">{t('Profile')}<select className="mt-1 w-full rounded border border-line p-2 text-sm" value={hilProfile} onChange={(event) => setHilProfile(event.target.value)}>{PROFILES.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select></label><label className="text-xs">{t('Message JSON')}<textarea className="mt-1 min-h-20 w-full rounded border border-line p-2 font-mono text-xs" value={hilMessage} onChange={(event) => setHilMessage(event.target.value)} /></label><Button onClick={checkHil}>{t('Validate contract')}</Button></div>{hilResult && <div className={`mt-2 rounded p-2 text-xs ${hilResult.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900'}`}><p className="font-semibold">{hilResult.ok ? t('Contract valid') : t('Contract errors')}</p>{hilResult.errors.map((error) => <p key={error}>{error}</p>)}<p className="mt-1">{t('Real hardware compatible')}: {String(hilResult.realHardwareCompatible ?? false)}. {hilResult.note ?? ADAPTER_CONTRACT.rules[2]}</p></div>}</section>
        <section className="rounded-lg border border-line bg-white p-3"><h3 className="text-sm font-semibold">{t('Props-off bench checklist')}</h3>{BENCH_CHECKLIST.map((item, index) => <label key={item} className="mt-1 flex items-start gap-2 text-xs leading-5"><input type="checkbox" className="mt-1 accent-teal-600" checked={checklist.includes(index)} onChange={() => toggleChecklist(index)} />{item}</label>)}<p className="mt-2 text-xs text-slate-600">{t('This checklist is a local record only. It does not enable hardware or certify a bench test.')}</p></section>
      </div>}
      {tab === 'assessment' && <div className="mt-3 space-y-3"><label className="block rounded-lg border border-line bg-white p-3 text-xs">{t('Experiment notes')}<textarea className="mt-1 min-h-20 w-full rounded border border-line p-2 text-sm" value={assessmentNotes} onChange={(event) => setAssessmentNotes(event.target.value)} placeholder={t('Record the configuration, seed, test procedure and observed results.')} /></label><EngineeringAssessment label="Drone laboratory assessment" result={assessmentResult} onRun={() => setAssessmentResult(assessDroneLab({ pidResult, missionResult, diagnosticReport: diagnosticReportState, requirements: { sensorEvidence: fusion ? `Complementary RMSE ${fusion.metrics.complementary.rmse.toFixed(2)}°, Madgwick ${fusion.metrics.madgwick.rmse.toFixed(2)}°, Kalman ${fusion.metrics.kalman.rmse.toFixed(2)}°` : null, notes: assessmentNotes, artifactSaved: store.runs.length > 0, diagnostics: Boolean(diagnosticReportState) } }))} /></div>}
      <p className="mt-4 text-xs leading-5 text-slate-500">{t('Drone Engineering Lab: deterministic teaching models for control, estimation, mission sequencing, diagnostics and telemetry. It is separate from the full Rotor Rising sandbox and does not certify real flight.')}</p>
  </main>
  if (sandbox) return <SandboxBenchLayout bench="drone-lab" variant="app" description={t('PID tuning, sensor fusion, missions, fault diagnostics and telemetry. Runs save in this browser.')} courseLink="/drone-engineering" courseLinkLabel={t('All drone courses')}>
    <div className="h-full overflow-y-auto">{content}</div>
  </SandboxBenchLayout>
  return <div className="min-h-screen bg-surface-page">
    <AppHeader center={<div className="flex min-w-0 items-center gap-2"><span className="truncate text-xs font-semibold sm:text-sm">{t('Drone Engineering Lab')}</span><Badge tone="brand">{t('Teaching model')}</Badge></div>} />
    {content}
  </div>
}