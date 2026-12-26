import { useState } from 'react'
import { useI18n } from '../../../../i18n/index.jsx'
import { useOp } from '../useOp.js'
import { Loading, Pager, Problem, Warnings, hexOffset } from '../parts.jsx'

const PAGE = 200
/** Printable strings with offsets, and indicators such as addresses and domains found in them. */
export default function StringsView({ target, onOffset }) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [min, setMin] = useState(6)
  const [offset, setOffset] = useState(0)
  const { value, error } = useOp('fs.strings', { ref: target, min, query })
  return <div>
    <div className="flex flex-wrap items-end gap-2"><label className="wb-field min-w-0 flex-1">{t('Search strings')}<input type="search" value={query} onChange={event => { setQuery(event.target.value); setOffset(0) }} /></label><label className="wb-field">{t('Minimum length')}<select value={min} onChange={event => setMin(Number(event.target.value))}>{[4, 6, 8, 12].map(size => <option key={size} value={size}>{size}</option>)}</select></label></div>
    <Problem>{error}</Problem>
    {!value ? !error && <Loading /> : <>
      <Warnings items={value.warnings} />
      {value.indicators.length > 0 && <section className="wb-card mt-3" aria-label={t('Indicators')}><h3>{t('Indicators')}</h3><p className="wb-note mt-1">{t('Patterns that look like addresses, domains or paths. An indicator is a lead, not a verdict.')}</p><ul className="mt-2 grid gap-1 sm:grid-cols-2">{value.indicators.slice(0, 60).map(item => <li key={`${item.kind}${item.value}`} className="fx-wrap text-xs"><span className="wb-chip">{item.kind}</span> <span className="wb-mono">{item.value}</span>{item.offsets.length > 1 ? ` ×${item.offsets.length}` : ''}</li>)}</ul></section>}
      <Pager offset={offset} limit={PAGE} total={value.strings.length} onChange={setOffset} />
      <table className="wb-table mt-2"><thead><tr><th>{t('Offset')}</th><th>{t('Encoding')}</th><th>{t('Text')}</th></tr></thead><tbody>{value.strings.slice(offset, offset + PAGE).map(item => <tr key={`${item.offset}${item.encoding}`}><td><button type="button" className="fx-ref" onClick={() => onOffset(item.offset)}>{hexOffset(item.offset)}</button></td><td>{item.encoding}</td><td className="wb-mono fx-wrap">{item.value}</td></tr>)}</tbody></table>
    </>}
  </div>
}
