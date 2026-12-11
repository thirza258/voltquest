import { useI18n } from '../../i18n/index.jsx'
import { Badge, Button } from '../../ui/index.js'

export default function EngineeringAssessment({ result, onRun, label }) {
  const { t } = useI18n()
  if (!result) return <div className="rounded-lg border border-line bg-white p-5"><h2 className="text-base font-semibold">{t(label ?? 'Engineering assessment')}</h2><p className="mt-2 text-sm leading-6 text-slate-600">{t('Build the lab evidence first: a connected schematic, simulation, ERC/DRC and the required deliverables. The assessment reads the actual project state and simulation record; it does not trust a checkbox.')}</p><Button className="mt-3" onClick={onRun}>{t('Assess this lab')}</Button></div>
  const percent = Math.round(result.score)
  return <div className="space-y-4">
    <section className={`rounded-lg border p-5 ${result.passed ? 'border-emerald-200 bg-emerald-50' : result.safetyBlocked ? 'border-rose-200 bg-rose-50' : 'border-amber-200 bg-amber-50'}`}>
      <div className="flex flex-wrap items-center gap-3"><h2 className="text-lg font-semibold">{t(result.label)}</h2><Badge tone={result.passed ? 'success' : result.safetyBlocked ? 'danger' : 'warning'}>{result.passed ? t('Passed') : result.safetyBlocked ? t('Safety-critical failure') : t('Not yet passing')}</Badge><span className="ml-auto text-3xl font-semibold">{percent}%</span></div>
      <p className="mt-2 text-sm leading-6 text-slate-700">{result.note}</p>
      {result.safetyBlocked && <div className="mt-2 rounded border border-rose-200 bg-white p-2 text-xs text-rose-800"><strong>{t('Critical failures')}:</strong> {result.criticalFailures.map((item) => item.label).join(', ')}</div>}
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(result.categoryScores).map(([key, value]) => <div key={key} className="rounded border border-white/70 bg-white/70 p-2 text-xs"><p className="font-semibold capitalize">{t(key)} · {value.weight}%</p><p className="text-slate-600">{value.passed}/{value.total} {t('checks')} · {value.percent.toFixed(0)}%</p></div>)}</div>
      <div className="mt-3"><Button variant="secondary" onClick={onRun}>{t('Reassess after changes')}</Button></div>
    </section>
    <section className="rounded-lg border border-line bg-white p-4"><h3 className="text-sm font-semibold">{t('Checks and evidence')}</h3><ul className="mt-2 space-y-2">{result.checks.map((item) => <li key={item.id} className={`rounded border p-2 text-xs ${item.passed ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}><div className="flex flex-wrap items-center gap-2"><span className={`font-semibold ${item.passed ? 'text-emerald-800' : 'text-amber-900'}`}>{item.passed ? '✓' : '×'} {t(item.label)}</span>{item.critical && <Badge tone="danger">{t('critical')}</Badge>}<span className="text-slate-500">{t(item.category)}</span></div><p className="mt-1 text-slate-700">{item.evidence}</p>{!item.passed && item.correction && <p className="mt-1 text-slate-700"><strong>{t('Correction')}:</strong> {item.correction}</p>}</li>)}</ul></section>
  </div>
}