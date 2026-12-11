import { useId } from 'react'

const COLOURS = ['#0f766e', '#b45309', '#1d4ed8', '#be123c', '#7e22ce', '#15803d', '#475569', '#c2410c']
const W = 720, H = 280, P = { left: 58, right: 14, top: 18, bottom: 38 }

function nice(value) { return Number(value).toFixed(Math.abs(value) >= 100 ? 0 : Math.abs(value) >= 10 ? 1 : 3) }

export function LineChart({ series = [], xLabel = '', yLabel = '', logX = false, height = H, yUnit = '' }) {
  const id = useId()
  const clean = series.filter((entry) => Array.isArray(entry.points) && entry.points.length > 1)
  if (!clean.length) return <p className="rounded border border-dashed border-line p-6 text-center text-sm text-slate-600">Run an analysis to plot a waveform.</p>
  const xs = clean.flatMap((entry) => entry.points.map((point) => point.x)).filter(Number.isFinite)
  const ys = clean.flatMap((entry) => entry.points.map((point) => point.y)).filter(Number.isFinite)
  const xMinRaw = Math.min(...xs), xMaxRaw = Math.max(...xs)
  const yMinRaw = Math.min(...ys), yMaxRaw = Math.max(...ys)
  const xMin = logX ? Math.log10(Math.max(1e-12, xMinRaw)) : xMinRaw
  const xMax = logX ? Math.log10(Math.max(xMinRaw * 1.01, xMaxRaw)) : (xMaxRaw === xMinRaw ? xMinRaw + 1 : xMaxRaw)
  const yMin = yMinRaw === yMaxRaw ? yMinRaw - 1 : yMinRaw
  const yMax = yMinRaw === yMaxRaw ? yMaxRaw + 1 : yMaxRaw
  const sx = (value) => P.left + ((logX ? Math.log10(Math.max(1e-12, value)) : value) - xMin) / (xMax - xMin || 1) * (W - P.left - P.right)
  const sy = (value) => H - P.bottom - (value - yMin) / (yMax - yMin || 1) * (H - P.top - P.bottom)
  const ticks = (min, max, count = 5) => Array.from({ length: count }, (_, index) => min + (max - min) * index / (count - 1))
  return <figure className="min-w-0">
    <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={`${yLabel || 'Signal'} versus ${xLabel || 'time'}`} className="h-auto w-full" style={{ maxHeight: height }}>
      <defs><clipPath id={`${id}-clip`}><rect x={P.left} y={P.top} width={W - P.left - P.right} height={height - P.top - P.bottom} /></clipPath></defs>
      {ticks(yMin, yMax, 5).map((tick) => <g key={`y${tick}`}><line x1={P.left} x2={W - P.right} y1={sy(tick)} y2={sy(tick)} stroke="#e2e8f0" strokeWidth="1" /><text x={P.left - 6} y={sy(tick) + 4} textAnchor="end" fontSize="10" fill="#475569">{nice(tick)}{yUnit}</text></g>)}
      {ticks(xMin, xMax, 5).map((tick) => <g key={`x${tick}`}><line x1={sx(logX ? 10 ** tick : tick)} x2={sx(logX ? 10 ** tick : tick)} y1={P.top} y2={height - P.bottom} stroke="#f1f5f9" strokeWidth="1" /><text x={sx(logX ? 10 ** tick : tick)} y={height - P.bottom + 15} textAnchor="middle" fontSize="10" fill="#475569">{logX ? `${nice(tick)}` : nice(tick)}</text></g>)}
      <g clipPath={`url(#${id}-clip)`}>{clean.map((entry, index) => <polyline key={entry.name} fill="none" stroke={entry.color ?? COLOURS[index % COLOURS.length]} strokeWidth="1.8" points={entry.points.map((point) => `${sx(point.x)},${sy(point.y)}`).join(' ')} />)}</g>
      <text x={(P.left + W - P.right) / 2} y={height - 4} textAnchor="middle" fontSize="10" fill="#475569">{xLabel}</text>
      <text transform={`rotate(-90 12 ${(P.top + height - P.bottom) / 2})`} x="12" y={(P.top + height - P.bottom) / 2} textAnchor="middle" fontSize="10" fill="#475569">{yLabel}</text>
    </svg>
    <figcaption className="mt-2 flex flex-wrap gap-3 text-xs text-slate-600">{clean.map((entry, index) => <span key={entry.name} className="inline-flex items-center gap-1"><span className="inline-block h-2 w-3 rounded-sm" style={{ background: entry.color ?? COLOURS[index % COLOURS.length] }} />{entry.name}</span>)}</figcaption>
  </figure>
}

export function BarChart({ values = [], labels = [], yLabel = '', height = 220 }) {
  if (!values.length) return null
  const max = Math.max(...values.map(Math.abs), 1e-12)
  const width = 720, pad = 40
  const bar = (width - pad * 2) / values.length
  return <figure className="min-w-0"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={yLabel} className="h-auto w-full" style={{ maxHeight: height }}>
    <line x1={pad} x2={width - pad} y1={height - 26} y2={height - 26} stroke="#cbd5e1" />
    {values.map((value, index) => {
      const h = Math.abs(value) / max * (height - 60)
      return <g key={index}><rect x={pad + index * bar + bar * 0.2} y={height - 26 - h} width={bar * 0.6} height={h} fill="#0f766e" opacity="0.8" /><text x={pad + index * bar + bar / 2} y={height - 10} textAnchor="middle" fontSize="9" fill="#475569">{labels[index] ?? ''}</text></g>
    })}
    <text x={pad} y={14} fontSize="10" fill="#475569">{yLabel}</text>
  </svg></figure>
}

export function ProbeLegend({ nets, selected, onToggle }) {
  return <div className="flex flex-wrap gap-2">{nets.map((net, index) => <label key={net} className={`inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-1 text-xs ${selected.includes(net) ? 'border-brand-500 bg-teal-50 text-brand-800' : 'border-line text-slate-600'}`}><input type="checkbox" className="sr-only" checked={selected.includes(net)} onChange={() => onToggle(net)} /><span className="inline-block h-2 w-2 rounded-full" style={{ background: COLOURS[index % COLOURS.length] }} />{net}</label>)}</div>
}

export { COLOURS }