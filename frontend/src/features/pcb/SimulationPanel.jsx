import { useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '../../i18n/index.jsx'
import { Button, Badge, NumberField } from '../../ui/index.js'
import { formatSI } from '../../engine/pcb/units.js'
import { responseMetrics, runAc, runMonteCarlo, runOperatingPoint, runTransient, spectrum, summarizeTransient } from '../../engine/pcb/simulate.js'
import { LineChart, ProbeLegend } from './Charts.jsx'

const ANALYSES = [
  { id: 'op', label: 'DC operating point' },
  { id: 'tran', label: 'Transient / oscilloscope' },
  { id: 'ac', label: 'AC sweep / Bode' },
  { id: 'mc', label: 'Monte Carlo' },
]
const DEFAULTS = { temperatureC: 27, seed: 42, dt: 1e-5, stopTime: 0.005, startHz: 10, stopHz: 100000, pointsPerDecade: 20, runs: 16, mcAnalysis: 'op' }
const MAX_POINTS = 1600

function downsample(time, values, max = MAX_POINTS) {
  if (time.length <= max) return time.map((x, index) => ({ x, y: values[index] }))
  const step = Math.max(1, Math.floor(time.length / max))
  const points = []
  for (let index = 0; index < time.length; index += step) points.push({ x: time[index], y: values[index] })
  if (points.at(-1)?.x !== time.at(-1)) points.push({ x: time.at(-1), y: values.at(-1) })
  return points
}

function SummaryTable({ result }) {
  const { t } = useI18n()
  if (result.type === 'op') return <>
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="min-w-0 overflow-auto rounded border border-line"><table className="w-full text-xs"><caption className="p-2 text-left font-semibold">{t('Node voltages')}</caption><thead><tr className="border-b border-line text-left text-slate-500"><th className="p-2">{t('Net')}</th><th className="p-2">{t('Voltage')}</th></tr></thead><tbody>{Object.entries(result.nets).sort(([a], [b]) => a === result.inputs.ground ? -1 : b === result.inputs.ground ? 1 : a.localeCompare(b)).map(([name, value]) => <tr key={name} className="border-b border-line last:border-0"><td className="p-2 font-mono">{name}{name === result.inputs.ground ? ` (${t('reference')})` : ''}</td><td className="p-2">{formatSI(value, 'V')}</td></tr>)}</tbody></table></div>
      <div className="min-w-0 overflow-auto rounded border border-line"><table className="w-full text-xs"><caption className="p-2 text-left font-semibold">{t('Element operating point')}</caption><thead><tr className="border-b border-line text-left text-slate-500"><th className="p-2">{t('Reference')}</th><th className="p-2">{t('Current')}</th><th className="p-2">{t('Voltage')}</th><th className="p-2">{t('Power')}</th></tr></thead><tbody>{Object.entries(result.elements).map(([reference, entry]) => <tr key={reference} className="border-b border-line last:border-0"><td className="p-2 font-mono">{reference}</td><td className="p-2">{formatSI(entry.current, 'A')}</td><td className="p-2">{formatSI(entry.voltage, 'V')}</td><td className={`p-2 ${Math.abs(entry.power) > 0.5 ? 'font-semibold text-rose-700' : ''}`}>{formatSI(Math.abs(entry.power), 'W')}</td></tr>)}</tbody></table></div>
    </div>
    <p className="mt-3 text-xs text-slate-600">{t('Total absolute element power')}: {formatSI(result.totalPowerW, 'W')} · {t('Newton iterations')}: {result.iterations}. {t('A negative source current means the source is delivering power.')}</p>
  </>
  if (result.type === 'tran') {
    const summary = summarizeTransient(result)
    return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{Object.entries(summary.netSummaries).slice(0, 12).map(([name, values]) => <div key={name} className="rounded border border-line p-3 text-xs"><p className="font-mono font-semibold">{name}</p><p className="mt-1 text-slate-600">{t('min')} {formatSI(values.min, 'V')}</p><p className="text-slate-600">{t('max')} {formatSI(values.max, 'V')}</p><p className="text-slate-600">{t('final')} {formatSI(values.final, 'V')}</p></div>)}</div>
  }
  if (result.type === 'ac') return <p className="text-sm text-slate-600">{result.frequencies.length} {t('frequency points from')} {formatSI(result.frequencies[0], 'Hz')} {t('to')} {formatSI(result.frequencies.at(-1), 'Hz')}. {t('Magnitude and phase are relative to the source AC magnitude.')}</p>
  if (result.type === 'mc') return <div className="overflow-auto rounded border border-line"><table className="w-full text-xs"><caption className="p-2 text-left font-semibold">{t('Monte Carlo summary')} · {result.runs} {t('runs')} · seed {result.seed}</caption><thead><tr className="border-b border-line text-left text-slate-500"><th className="p-2">{t('Net')}</th><th className="p-2">{t('Mean')}</th><th className="p-2">{t('Min')}</th><th className="p-2">{t('Max')}</th><th className="p-2">{t('Std. dev.')}</th></tr></thead><tbody>{Object.entries(result.summary).map(([name, values]) => <tr key={name} className="border-b border-line last:border-0"><td className="p-2 font-mono">{name}</td><td className="p-2">{formatSI(values.mean, 'V')}</td><td className="p-2">{formatSI(values.min, 'V')}</td><td className="p-2">{formatSI(values.max, 'V')}</td><td className="p-2">{formatSI(values.stdDev, 'V')}</td></tr>)}</tbody></table></div>
  return null
}

export default function SimulationPanel({ netlist, onRecordExperiment, onResult }) {
  const { t } = useI18n()
  const [analysis, setAnalysis] = useState('op')
  const [options, setOptions] = useState(DEFAULTS)
  const [faults, setFaults] = useState([])
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [probes, setProbes] = useState([])
  const [signalNet, setSignalNet] = useState('')
  const [fftNet, setFftNet] = useState('')
  const [notice, setNotice] = useState('')
  const [logicView, setLogicView] = useState(false)
  const workerRef = useRef(null)
  const runId = useRef(0)
  const nets = netlist.nets.map((net) => net.name)

  useEffect(() => () => { workerRef.current?.terminate?.(); workerRef.current = null }, [])
  useEffect(() => { setResult(null); setError(''); setProbes(nets.slice(0, 3)); setSignalNet(nets[0] ?? ''); setFftNet(nets[0] ?? '') }, [netlist]) // eslint-disable-line react-hooks/exhaustive-deps

  const update = (key, value) => setOptions((current) => ({ ...current, [key]: value }))
  const validFaults = faults.filter((fault) => fault.kind === 'component' ? fault.componentId : fault.netA && fault.netB)

  function buildOptions() {
    const base = { temperatureC: Number(options.temperatureC), seed: Math.trunc(Number(options.seed)), faults: validFaults.map((fault) => fault.kind === 'component' ? { kind: 'component', elementId: fault.componentId } : { kind: fault.kind, netA: fault.netA, netB: fault.netB }) }
    if (analysis === 'tran') return { ...base, dt: Number(options.dt), stopTime: Number(options.stopTime) }
    if (analysis === 'ac') return { ...base, startHz: Number(options.startHz), stopHz: Number(options.stopHz), pointsPerDecade: Number(options.pointsPerDecade) }
    if (analysis === 'mc') return { ...base, runs: Number(options.runs), analysis: options.mcAnalysis, ...(options.mcAnalysis === 'tran' ? { dt: Number(options.dt), stopTime: Number(options.stopTime) } : {}) }
    return base
  }

  function applyResult(next) {
    setResult(next)
    onResult?.(next)
    const nextNets = Object.keys(next.nets ?? {})
    if (!probes.length || !probes.some((name) => nextNets.includes(name))) setProbes(nextNets.slice(0, 3))
    setSignalNet((current) => nextNets.includes(current) ? current : nextNets[0] ?? '')
    setFftNet((current) => nextNets.includes(current) ? current : nextNets[0] ?? '')
    setRunning(false); setProgress(1)
  }

  function start() {
    if (running) return
    setRunning(true); setError(''); setNotice(''); setProgress(0); setResult(null)
    const id = ++runId.current
    const payload = { id, type: analysis, netlist, options: buildOptions() }
    if (typeof Worker !== 'undefined') {
      try {
        const worker = new Worker(new URL('./pcbSimWorker.js', import.meta.url), { type: 'module' })
        workerRef.current = worker
        worker.onmessage = (event) => {
          if (event.data?.id !== id) return
          if (event.data.progress != null) { setProgress(event.data.progress); return }
          if (event.data.error) { setError(event.data.error.message ?? 'The simulation failed.'); setRunning(false); worker.terminate(); workerRef.current = null; return }
          applyResult(event.data.result); worker.terminate(); workerRef.current = null
        }
        worker.onerror = () => { if (runId.current === id) { setError('The simulation worker could not run. Check the circuit and try again.'); setRunning(false); worker.terminate(); workerRef.current = null } }
        worker.postMessage(payload)
        return
      } catch {
        workerRef.current?.terminate?.(); workerRef.current = null
      }
    }
    // Worker construction can fail in restricted browsers and in jsdom. The fallback still yields
    // the same result; it simply runs after a paint, with no cancellation mid-run.
    setTimeout(() => {
      if (runId.current !== id) return
      try {
        const opts = buildOptions()
        const next = analysis === 'op' ? runOperatingPoint(netlist, opts) : analysis === 'tran' ? runTransient(netlist, opts) : analysis === 'ac' ? runAc(netlist, opts) : runMonteCarlo(netlist, opts)
        if (runId.current === id) applyResult(next)
      } catch (failure) { setError(failure?.message ?? 'The simulation failed.'); setRunning(false) }
    }, 30)
  }

  function cancel() {
    runId.current += 1
    workerRef.current?.terminate?.(); workerRef.current = null
    setRunning(false); setProgress(0); setError(t('Simulation cancelled.'))
  }

  function saveExperiment() {
    if (!result) return
    const summary = result.type === 'op' ? { nets: result.nets, elements: Object.fromEntries(Object.entries(result.elements).map(([key, entry]) => [key, { current: entry.current, voltage: entry.voltage, power: entry.power }])) } : result.type === 'tran' ? { time: result.time.at(-1), nets: Object.fromEntries(Object.entries(result.nets).map(([name, series]) => [name, { min: Math.min(...series), max: Math.max(...series), final: series.at(-1) }])) } : result.type === 'ac' ? { frequencies: [result.frequencies[0], result.frequencies.at(-1)], nets: Object.keys(result.nets) } : { summary: result.summary, runs: result.runs }
    try {
      onRecordExperiment?.({ seed: Math.trunc(Number(options.seed)), type: analysis, inputs: buildOptions(), summary })
      setNotice(t('Experiment saved with its seed and inputs.'))
    } catch (failure) { setNotice(failure.message) }
  }

  function toggleProbe(name) { setProbes((current) => current.includes(name) ? current.filter((item) => item !== name) : [...current, name]) }

  const transientSeries = useMemo(() => result?.type === 'tran' ? probes.filter((name) => result.nets[name]).map((name, index) => ({ name: logicView ? `${name} (logic)` : name, points: downsample(result.time, logicView ? result.nets[name].map((value) => value > 2.5 ? 5 : 0) : result.nets[name]), color: ['#0f766e', '#b45309', '#1d4ed8', '#be123c', '#7e22ce'][index % 5] })) : [], [result, probes, logicView])
  const elementSeries = useMemo(() => result?.type === 'tran' ? Object.entries(result.elements).slice(0, 4).map(([reference, series], index) => ({ name: `${reference} current`, points: downsample(result.time, series.current), color: ['#0f766e', '#b45309', '#1d4ed8', '#be123c'][index % 4] })) : [], [result])
  const spectrumData = useMemo(() => result?.type === 'tran' && fftNet ? spectrum(result, fftNet) : null, [result, fftNet])
  const metrics = useMemo(() => result?.type === 'tran' && signalNet && result.nets[signalNet] ? responseMetrics(result.time, result.nets[signalNet]) : null, [result, signalNet])
  const acSeries = useMemo(() => result?.type === 'ac' && signalNet && result.nets[signalNet] ? [
    { name: `${signalNet} magnitude`, points: result.frequencies.map((frequency, index) => ({ x: frequency, y: result.nets[signalNet].db[index] })), color: '#0f766e' },
  ] : [], [result, signalNet])
  const phaseSeries = useMemo(() => result?.type === 'ac' && signalNet && result.nets[signalNet] ? [{ name: `${signalNet} phase`, points: result.frequencies.map((frequency, index) => ({ x: frequency, y: result.nets[signalNet].phase[index] })), color: '#b45309' }] : [], [result, signalNet])

  return <div className="space-y-4">
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0 rounded-lg border border-line bg-white p-4">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('Analysis type')}>{ANALYSES.map((entry) => <button key={entry.id} type="button" role="tab" aria-selected={analysis === entry.id} className={`rounded-md border px-3 py-1.5 text-xs font-medium ${analysis === entry.id ? 'border-brand-600 bg-teal-50 text-brand-800' : 'border-line text-slate-600 hover:bg-slate-50'}`} onClick={() => { setAnalysis(entry.id); setError(''); setResult(null) }}>{t(entry.label)}</button>)}</div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <NumberField label={t('Temperature °C')} value={options.temperatureC} onChange={(value) => update('temperatureC', value)} />
          <NumberField label={t('Seed')} value={options.seed} onChange={(value) => update('seed', value)} step={1} />
          {analysis === 'tran' && <><NumberField label={t('Timestep (s)')} value={options.dt} onChange={(value) => update('dt', value)} step={1e-6} /><NumberField label={t('Stop time (s)')} value={options.stopTime} onChange={(value) => update('stopTime', value)} step={1e-3} /></>}
          {analysis === 'ac' && <><NumberField label={t('Start (Hz)')} value={options.startHz} onChange={(value) => update('startHz', value)} /><NumberField label={t('Stop (Hz)')} value={options.stopHz} onChange={(value) => update('stopHz', value)} /><NumberField label={t('Points/decade')} value={options.pointsPerDecade} onChange={(value) => update('pointsPerDecade', value)} step={1} /></>}
          {analysis === 'mc' && <><NumberField label={t('Runs')} value={options.runs} onChange={(value) => update('runs', value)} step={1} /><label className="text-xs">{t('Base analysis')}<select className="mt-1 w-full rounded border border-line p-1.5 text-xs" value={options.mcAnalysis} onChange={(event) => update('mcAnalysis', event.target.value)}><option value="op">DC operating point</option><option value="tran">Transient</option></select></label></>}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {!running ? <Button onClick={start}>{t('Run analysis')}</Button> : <Button variant="danger" onClick={cancel}>{t('Cancel')}</Button>}
          {running && <span role="status" className="text-xs text-slate-600">{t('Running…')} {Math.round(progress * 100)}%</span>}
          {result && <Button variant="secondary" onClick={saveExperiment}>{t('Save experiment')}</Button>}
          {notice && <span role="status" className="text-xs text-brand-700">{notice}</span>}
        </div>
        {error && <p role="alert" className="mt-2 rounded bg-rose-50 p-2 text-xs text-rose-800">{error}</p>}
      </div>
      <details className="min-w-0 rounded-lg border border-line bg-white p-4">
        <summary className="cursor-pointer text-sm font-semibold">{t('Fault injection')} · {validFaults.length}</summary>
        <p className="mt-2 text-xs leading-5 text-slate-600">{t('A fault changes only this run, never the saved project. Use a short to test a rail, an open to test a broken connection, or remove a component to test a failure.')}</p>
        <div className="mt-3 space-y-2">{faults.map((fault, index) => <div key={fault.id} className="rounded border border-line p-2 text-xs">
          <div className="flex gap-1"><select aria-label={t('Fault type')} className="rounded border border-line p-1 text-xs" value={fault.kind} onChange={(event) => setFaults((current) => current.map((entry, i) => i === index ? { ...entry, kind: event.target.value } : entry))}><option value="short">short</option><option value="open">open</option><option value="component">component failure</option></select><button type="button" className="ml-auto text-rose-700 underline" onClick={() => setFaults((current) => current.filter((entry, i) => i !== index))}>{t('Remove')}</button></div>
          {fault.kind === 'component' ? <select aria-label={t('Failed component')} className="mt-1 w-full rounded border border-line p-1 text-xs" value={fault.componentId} onChange={(event) => setFaults((current) => current.map((entry, i) => i === index ? { ...entry, componentId: event.target.value } : entry))}><option value="">{t('Choose component')}</option>{netlist.elements.map((element) => <option key={element.id} value={element.componentId}>{element.reference}</option>)}</select> : <div className="mt-1 grid grid-cols-2 gap-1"><select aria-label={t('Net A')} className="rounded border border-line p-1 text-xs" value={fault.netA} onChange={(event) => setFaults((current) => current.map((entry, i) => i === index ? { ...entry, netA: event.target.value } : entry))}><option value="">{t('Net A')}</option>{nets.map((name) => <option key={name}>{name}</option>)}</select><select aria-label={t('Net B')} className="rounded border border-line p-1 text-xs" value={fault.netB} onChange={(event) => setFaults((current) => current.map((entry, i) => i === index ? { ...entry, netB: event.target.value } : entry))}><option value="">{t('Net B')}</option>{nets.map((name) => <option key={name}>{name}</option>)}</select></div>}
        </div>)}</div>
        <Button size="sm" variant="secondary" className="mt-3" onClick={() => setFaults((current) => [...current, { id: `fault-${Date.now()}`, kind: 'short', netA: '', netB: '', componentId: '' }])}>{t('Add fault')}</Button>
      </details>
    </div>

    {result && <section aria-label={t('Simulation results')} className="space-y-4 rounded-lg border border-line bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">{t('Results')} <Badge tone={result.type === 'mc' ? 'brand' : 'success'}>{result.type}</Badge></h2><span className="text-xs text-slate-500">{t('Temperature')} {result.inputs?.temperatureC ?? options.temperatureC} °C · {t('seed')} {result.inputs?.seed ?? options.seed} · {t('recorded inputs')}</span></div>
      <SummaryTable result={result} />
      {result.type === 'tran' && <div className="space-y-4 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{t(logicView ? 'Logic analyzer' : 'Oscilloscope')}</h3><div className="flex flex-wrap items-center gap-2"><ProbeLegend nets={nets} selected={probes} onToggle={toggleProbe} /><label className="inline-flex items-center gap-1 text-xs text-slate-600"><input type="checkbox" className="accent-teal-700" checked={logicView} onChange={(event) => setLogicView(event.target.checked)} />{t('Logic levels (2.5 V)')}</label></div></div>
        <LineChart series={transientSeries} xLabel={t('Time (s)')} yLabel={t('Voltage (V)')} />
        <details><summary className="cursor-pointer text-sm font-semibold">{t('Element currents')}</summary><div className="mt-2"><LineChart series={elementSeries} xLabel={t('Time (s)')} yLabel={t('Current (A)')} height={220} /></div></details>
        <div className="grid gap-4 lg:grid-cols-2">
          <div><h3 className="mb-2 text-sm font-semibold">{t('FFT spectrum')}</h3><label className="text-xs">{t('Probe net')}<select className="ml-2 rounded border border-line p-1 text-xs" value={fftNet} onChange={(event) => setFftNet(event.target.value)}>{nets.map((name) => <option key={name}>{name}</option>)}</select></label>{spectrumData && <LineChart series={[{ name: `${fftNet} spectrum`, points: spectrumData.frequencies.map((frequency, index) => ({ x: frequency, y: spectrumData.db[index] })), color: '#7e22ce' }]} xLabel={t('Frequency (Hz)')} yLabel={t('Magnitude (dB)')} logX height={220} />}</div>
          <div><h3 className="mb-2 text-sm font-semibold">{t('Response metrics')}</h3><label className="text-xs">{t('Signal net')}<select className="ml-2 rounded border border-line p-1 text-xs" value={signalNet} onChange={(event) => setSignalNet(event.target.value)}>{nets.map((name) => <option key={name}>{name}</option>)}</select></label>{metrics ? <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">{Object.entries({ 'Final value': formatSI(metrics.final, 'V'), 'Overshoot': `${metrics.overshoot.toFixed(1)}%`, 'Rise time': metrics.riseTime == null ? '—' : formatSI(metrics.riseTime, 's'), 'Settling time': metrics.settlingTime == null ? '—' : formatSI(metrics.settlingTime, 's'), 'Steady-state error': formatSI(metrics.steadyStateError, 'V') }).map(([label, value]) => <div key={label} className="rounded border border-line p-2"><dt className="text-slate-500">{t(label)}</dt><dd className="font-semibold">{value}</dd></div>)}</dl> : <p className="mt-2 text-xs text-slate-600">{t('No step-like response to measure.')}</p>}</div>
        </div>
        {result.events?.length > 0 && <div className="rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><p className="font-semibold">{t('Events')}</p>{result.events.map((event, index) => <p key={index}>{event.message ?? event.type} @ {formatSI(event.t, 's')}</p>)}</div>}
      </div>}
      {result.type === 'ac' && <div className="space-y-4 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{t('Bode plot')}</h3><label className="text-xs">{t('Probe net')}<select className="ml-2 rounded border border-line p-1 text-xs" value={signalNet} onChange={(event) => setSignalNet(event.target.value)}>{nets.map((name) => <option key={name}>{name}</option>)}</select></label></div>
        <LineChart series={acSeries} xLabel={t('Frequency (Hz)')} yLabel={t('Magnitude (dB)')} logX />
        <LineChart series={phaseSeries} xLabel={t('Frequency (Hz)')} yLabel={t('Phase (degrees)')} logX height={220} />
      </div>}
      {result.type === 'mc' && <div className="border-t border-line pt-4"><h3 className="text-sm font-semibold">{t('Tolerance spread')}</h3><p className="mt-1 text-xs leading-5 text-slate-600">{t('Each run perturbs every passive within its recorded tolerance. The seed above reproduces this exact set of runs.')}</p><div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(result.summary).map(([name, values]) => <div key={name} className="rounded border border-line p-2 text-xs"><p className="font-mono font-semibold">{name}</p><p>{t('mean')} {formatSI(values.mean, 'V')} · σ {formatSI(values.stdDev, 'V')}</p><p>{t('range')} {formatSI(values.min, 'V')} – {formatSI(values.max, 'V')}</p></div>)}</div></div>}
    </section>}
    <p className="text-xs leading-5 text-slate-600">{t('The solver is a deterministic teaching MNA engine. It does not model switching-converter internals, semiconductor charge storage, thermal networks, transmission lines or noise. Results are not hardware certification.')}</p>
  </div>
}
