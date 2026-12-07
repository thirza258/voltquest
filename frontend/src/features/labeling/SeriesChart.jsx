import { useI18n } from '../../i18n/index.jsx'

const W = 640, H = 200, PAD = 28

/** A time-series channel drawn from JSON task data, with labeled ranges shaded in index units. */
export default function SeriesChart({ object, data, regions, selectedId, onSelect }) {
  const { t } = useI18n()
  const channels = object.node.children.filter(child => child.type === 'element' && child.name.toLowerCase() === 'channel').map(child => child.attrs.column).filter(Boolean)
  const timeColumn = object.attrs.timeColumn
  const time = Array.isArray(data?.[timeColumn]) ? data[timeColumn] : null
  const series = channels.map(column => ({ column, values: Array.isArray(data?.[column]) ? data[column] : null })).filter(item => item.values)
  if (!data || typeof data !== 'object' || !time || !series.length) return <p role="note" className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">{t('No time-series data: the studio reads JSON columns named by timeColumn and each Channel column.')}</p>
  const values = series.flatMap(item => item.values).filter(Number.isFinite)
  const min = Math.min(...values), max = Math.max(...values), first = time[0], last = time.at(-1)
  const sx = value => PAD + (value - first) / ((last - first) || 1) * (W - 2 * PAD)
  const sy = value => H - PAD - (value - min) / ((max - min) || 1) * (H - 2 * PAD)
  return <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('Time series {name} with {count} samples', { name: object.name, count: time.length })} className="block w-full max-w-3xl rounded-md border border-line bg-white">
    {regions.map(region => <rect key={region.id} x={sx(region.value.start)} y={PAD / 2} width={Math.max(2, sx(region.value.end) - sx(region.value.start))} height={H - PAD * 1.5}
      fill={region.id === selectedId ? '#FDE68A' : '#FEF3C7'} stroke="#B45309" onClick={() => onSelect(region.id)}><title>{region.value.timeserieslabels?.[0]}</title></rect>)}
    {series.map(item => <polyline key={item.column} fill="none" stroke="#0F766E" strokeWidth={2} points={item.values.map((value, index) => `${sx(time[index])},${sy(value)}`).join(' ')} />)}
    <text x={PAD} y={H - 6} fontSize="12" fill="#475569">{first}</text><text x={W - PAD} y={H - 6} fontSize="12" fill="#475569" textAnchor="end">{last}</text>
    <text x={4} y={sy(max) + 4} fontSize="12" fill="#475569">{max}</text><text x={4} y={sy(min)} fontSize="12" fill="#475569">{min}</text>
  </svg>
}
