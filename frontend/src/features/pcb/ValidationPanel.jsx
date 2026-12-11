import { useI18n } from '../../i18n/index.jsx'
import { Badge, Button } from '../../ui/index.js'

const TONE = { error: 'danger', warning: 'warning', info: 'brand' }
const COLOUR = { error: 'border-rose-200 bg-rose-50', warning: 'border-amber-200 bg-amber-50', info: 'border-sky-200 bg-sky-50' }

function Finding({ finding, onLocate }) {
  const { t } = useI18n()
  return <li className={`rounded-lg border p-3 text-sm ${COLOUR[finding.severity] ?? 'border-line bg-white'}`}>
    <div className="flex flex-wrap items-center gap-2"><Badge tone={TONE[finding.severity] ?? 'neutral'}>{t(finding.severity)}</Badge><span className="text-xs font-medium uppercase tracking-wide text-slate-600">{finding.category} · {finding.code}</span><span className="min-w-0 flex-1 font-semibold">{finding.message}</span>{onLocate && <button type="button" className="rounded border border-current px-2 py-1 text-xs font-semibold" onClick={() => onLocate(finding)}>{t('Locate')}</button>}</div>
    <p className="mt-2 leading-6 text-slate-700">{finding.explanation}</p>
    <p className="mt-1 leading-6 text-slate-700"><strong>{t('Suggested correction')}:</strong> {finding.recommendation}</p>
  </li>
}

export default function ValidationPanel({ erc = [], drc = [], summary, onRun, onLocate }) {
  const { t } = useI18n()
  const errors = [...erc, ...drc].filter((finding) => finding.severity === 'error').length
  const warnings = [...erc, ...drc].filter((finding) => finding.severity === 'warning').length
  return <div className="space-y-4">
    <section className="rounded-lg border border-line bg-white p-4">
      <div className="flex flex-wrap items-center gap-3"><h2 className="text-base font-semibold">{t('Electrical and design validation')}</h2><Badge tone={errors ? 'danger' : warnings ? 'warning' : 'success'}>{errors ? `${errors} ${t('errors')}` : warnings ? `${warnings} ${t('warnings')}` : t('No blocking findings')}</Badge><div className="ml-auto flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => onRun?.('erc')}>{t('Run ERC')}</Button><Button size="sm" variant="secondary" onClick={() => onRun?.('drc')}>{t('Run DRC')}</Button><Button size="sm" onClick={() => onRun?.('both')}>{t('Run both')}</Button></div></div>
      <p className="mt-2 text-xs leading-5 text-slate-600">{t('ERC checks the schematic netlist: unconnected pins, conflicting outputs, power pins and unsupported models. DRC checks the physical board: clearances, trace widths, drills, annular rings, footprint overlap and unrouted nets. Both use configurable teaching rules; passing is not a manufacturer DFM acceptance.')}</p>
      {summary?.checkedAt && <p className="mt-2 text-xs text-slate-500">{t('Last checked')}: {new Date(summary.checkedAt).toLocaleString()} · ERC {summary.erc?.errors ?? 0}/{summary.erc?.warnings ?? 0} · DRC {summary.drc?.errors ?? 0}/{summary.drc?.warnings ?? 0}</p>}
    </section>
    <section className="rounded-lg border border-line bg-white p-4">
      <h3 className="text-sm font-semibold">{t('ERC findings')} <span className="text-slate-500">({erc.length})</span></h3>
      {erc.length ? <ul className="mt-3 space-y-2">{erc.map((finding, index) => <Finding key={`${finding.code}-${index}`} finding={finding} onLocate={onLocate} />)}</ul> : <p className="mt-2 text-sm text-slate-600">{t('No ERC findings. Run ERC after connecting the schematic.')}</p>}
    </section>
    <section className="rounded-lg border border-line bg-white p-4">
      <h3 className="text-sm font-semibold">{t('DRC findings')} <span className="text-slate-500">({drc.length})</span></h3>
      {drc.length ? <ul className="mt-3 space-y-2">{drc.map((finding, index) => <Finding key={`${finding.code}-${index}`} finding={finding} onLocate={onLocate} />)}</ul> : <p className="mt-2 text-sm text-slate-600">{t('No DRC findings. Run DRC after placing footprints and routing.')}</p>}
    </section>
  </div>
}
