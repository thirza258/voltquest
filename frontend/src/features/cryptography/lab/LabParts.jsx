import { useId, useRef, useState } from 'react'
import { BookOpen, Columns2, Download, FolderOpen, Play, RotateCcw, Save, StepForward, Upload } from 'lucide-react'
import { useI18n } from '../../../i18n/index.jsx'
import { LABELS, TOOLS } from './registry.js'
import { deleteSaved, fieldVisible, parseExperiment, readSaved } from './experiments.js'
import './crypto-lab.css'

const toneClass = tone => (tone ? `is-${tone}` : '')
const text = value => (typeof value === 'bigint' ? value.toString() : typeof value === 'number' ? (Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(6)))) : String(value ?? ''))

/** Implementation label chips with their meaning as a description. */
export function LabelChips({ labels }) {
  const { t } = useI18n()
  return <span className="cl-labels">{(labels ?? []).map(label => <span key={label} className={`cl-label is-${label}`} title={t(LABELS[label]?.detail ?? '')}>{t(LABELS[label]?.title ?? label)}</span>)}</span>
}

function Field({ name, field, value, error, onChange, disabled }) {
  const { t } = useI18n()
  const id = useId()
  const describedBy = error ? `${id}-error` : field.hint ? `${id}-hint` : undefined
  const common = { id, disabled, 'aria-invalid': Boolean(error), 'aria-describedby': describedBy }
  let control
  if (field.type === 'select') {
    control = <select className="cl-input" {...common} value={value} onChange={event => onChange(name, event.target.value)}>{field.options.map(option => {
      const item = typeof option === 'string' ? { value: option, label: option } : option
      return <option key={item.value} value={item.value}>{t(item.label)}</option>
    })}</select>
  } else if (field.type === 'checkbox') {
    return <label className="cl-check"><input type="checkbox" {...common} checked={Boolean(value)} onChange={event => onChange(name, event.target.checked)} /><span>{t(field.label)}</span></label>
  } else if (field.type === 'textarea') {
    control = <textarea className="cl-input cl-textarea" {...common} rows={field.rows ?? 4} spellCheck={false} maxLength={field.maxLength} value={value ?? ''} onChange={event => onChange(name, event.target.value)} />
  } else if (field.type === 'number') {
    control = <input className="cl-input" type="number" inputMode="numeric" {...common} min={field.min} max={field.max} step={field.step ?? 1} value={Number.isFinite(value) ? value : value ?? ''} onChange={event => onChange(name, event.target.value === '' ? '' : Number(event.target.value))} />
  } else {
    control = <input className={`cl-input ${field.mono ? 'cl-mono' : ''}`} type="text" {...common} spellCheck={false} autoComplete="off" maxLength={field.maxLength} value={value ?? ''} onChange={event => onChange(name, event.target.value)} />
  }
  return <div className={`cl-field ${field.wide || field.type === 'textarea' ? 'is-wide' : ''}`}>
    <label htmlFor={id}>{t(field.label)}</label>
    {control}
    {error ? <p id={`${id}-error`} className="cl-error">{t(error)}</p> : field.hint ? <p id={`${id}-hint`} className="cl-hint">{t(field.hint)}</p> : null}
  </div>
}

/** Parameter form: `tabs` fields become a tab strip, the rest a responsive grid. */
export function ParamsForm({ lab }) {
  const { t } = useI18n()
  const { tool, params, errors, setParam, running } = lab
  if (!tool) return null
  const entries = Object.entries(tool.params ?? {}).filter(([, field]) => fieldVisible(field, params) && !field.hidden)
  const tabs = entries.filter(([, field]) => field.type === 'tabs')
  const rest = entries.filter(([, field]) => field.type !== 'tabs' && field.type !== 'mapping')
  return <div className="cl-params">
    {tabs.map(([name, field]) => <div key={name} className="cl-tabs" role="tablist" aria-label={t(field.label)}>
      {field.options.map(option => {
        const item = typeof option === 'string' ? { value: option, label: option } : option
        return <button key={item.value} type="button" role="tab" aria-selected={params[name] === item.value} className="cl-tab" onClick={() => setParam(name, item.value)}>{t(item.label)}</button>
      })}
    </div>)}
    {rest.length > 0 && <div className="cl-grid">{rest.map(([name, field]) => <Field key={name} name={name} field={field} value={params[name]} error={errors[name]} onChange={setParam} disabled={running && field.lockWhileRunning} />)}</div>}
    {errors._ && <p className="cl-error" role="alert">{t(errors._)}</p>}
  </div>
}

function SavedList({ lab, onClose }) {
  const { t } = useI18n()
  const [items, setItems] = useState(() => readSaved().filter(item => item.tool === lab.tool.id))
  return <div className="cl-popover" role="dialog" aria-label={t('Saved experiments')}>
    <div className="cl-popover-head"><strong>{t('Saved experiments')}</strong><button type="button" className="cl-link" onClick={onClose}>{t('Close')}</button></div>
    {items.length ? <ul className="cl-saved">{items.map(item => <li key={item.id}>
      <button type="button" className="cl-link" onClick={() => { lab.load(item); onClose() }}>{item.name}</button>
      <span className="cl-hint">{new Date(item.savedAt).toLocaleString()}</span>
      <button type="button" className="cl-link is-danger" aria-label={t('Delete {name}', { name: item.name })} onClick={() => { deleteSaved(item.id); setItems(current => current.filter(entry => entry.id !== item.id)) }}>{t('Delete')}</button>
    </li>)}</ul> : <p className="cl-hint">{t('No saved experiments for this tool yet. Save keeps the settings in this browser.')}</p>}
  </div>
}

/** Run, Step, Reset, Compare, Save, Load, Export, Explain and the tool's own actions. */
export function LabToolbar({ lab, notes = '' }) {
  const { t } = useI18n()
  const [showSaved, setShowSaved] = useState(false)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const fileRef = useRef(null)
  const { tool, result, running, pinned, explain } = lab
  if (!tool) return null
  const traceLength = result?.trace?.length ?? 0
  async function importFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const data = parseExperiment(await file.text(), TOOLS.map(item => item.id))
      if (data.tool !== tool.id) throw new Error('This experiment belongs to a different tool.')
      lab.applyParams(data.params)
      lab.setMessage('Imported the experiment settings.')
    } catch (error) {
      lab.setMessage(error.message)
    }
  }
  return <div className="cl-toolbar-wrap">
    <div className="cl-toolbar" role="toolbar" aria-label={t('Experiment controls')}>
      <button type="button" className="cl-button is-primary" onClick={() => lab.run()} disabled={running}><Play size={14} aria-hidden="true" />{t(running ? 'Running…' : 'Run')}</button>
      {(tool.actions ?? []).filter(action => !action.when || action.when(lab.params)).map(action => <button key={action.id} type="button" className="cl-button" disabled={running} onClick={() => lab.run(action.id)}>{t(action.label)}</button>)}
      <button type="button" className="cl-button" onClick={lab.stepNext} disabled={!traceLength} aria-describedby={traceLength ? undefined : undefined}><StepForward size={14} aria-hidden="true" />{t('Step')}</button>
      <button type="button" className="cl-button" onClick={lab.reset}><RotateCcw size={14} aria-hidden="true" />{t('Reset')}</button>
      <button type="button" className="cl-button" onClick={lab.compare} disabled={!result && !pinned} aria-pressed={Boolean(pinned)}><Columns2 size={14} aria-hidden="true" />{t(pinned ? 'Stop comparing' : 'Compare')}</button>
      <button type="button" className="cl-button" onClick={() => { setName(`${t(tool.title)} ${new Date().toLocaleDateString()}`); setNaming(value => !value) }}><Save size={14} aria-hidden="true" />{t('Save')}</button>
      <button type="button" className="cl-button" onClick={() => setShowSaved(value => !value)} aria-expanded={showSaved}><FolderOpen size={14} aria-hidden="true" />{t('Load')}</button>
      <button type="button" className="cl-button" onClick={() => lab.exportExperiment(notes)}><Download size={14} aria-hidden="true" />{t('Export')}</button>
      <button type="button" className="cl-button" onClick={() => fileRef.current?.click()}><Upload size={14} aria-hidden="true" />{t('Import')}</button>
      <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-label={t('Import a cryptography experiment JSON file')} onChange={importFile} />
      <button type="button" className="cl-button" onClick={lab.toggleExplain} aria-pressed={explain}><BookOpen size={14} aria-hidden="true" />{t('Explain')}</button>
    </div>
    {naming && <form className="cl-inline-form" onSubmit={event => { event.preventDefault(); lab.save(name); setNaming(false) }}>
      <label className="cl-field is-wide"><span>{t('Experiment name')}</span><input className="cl-input" value={name} maxLength={80} onChange={event => setName(event.target.value)} /></label>
      <button type="submit" className="cl-button is-primary">{t('Save settings')}</button>
      <button type="button" className="cl-button" onClick={() => setNaming(false)}>{t('Cancel')}</button>
    </form>}
    {showSaved && <SavedList lab={lab} onClose={() => setShowSaved(false)} />}
    <p className="cl-status" role="status">{running ? t('Running…') : lab.step !== null && traceLength ? t('Step {current} of {total}', { current: lab.step + 1, total: traceLength }) : t(lab.message || (lab.dirty ? 'Settings changed since the last save.' : ''))}</p>
    {lab.runError && <p className="cl-error" role="alert">{t(lab.runError)}</p>}
  </div>
}

function Metrics({ items }) {
  const { t } = useI18n()
  if (!items?.length) return null
  return <div className="cl-metrics">{items.map((item, index) => <div key={`${item.label}-${index}`} className={`cl-metric ${toneClass(item.tone)}`}>
    <span className="cl-metric-label">{t(item.label)}</span>
    <span className="cl-metric-value">{text(item.value)}{item.unit ? <small> {t(item.unit)}</small> : null}</span>
    {item.secret && <span className="cl-secret">{t('stays in this tab')}</span>}
  </div>)}</div>
}

function Outputs({ items, compareWith }) {
  const { t } = useI18n()
  if (!items?.length) return null
  return <dl className="cl-outputs">{items.map((item, index) => {
    const other = compareWith?.find(entry => entry.label === item.label)
    const changed = other && text(other.value) !== text(item.value)
    return <div key={`${item.label}-${index}`} className={`cl-output ${toneClass(item.tone)} ${changed ? 'is-changed' : ''}`}>
      <dt>{t(item.label)}{item.secret && <span className="cl-secret">{t('secret · never exported')}</span>}</dt>
      <dd className={item.mono === false ? '' : 'cl-mono'}>{text(item.value)}</dd>
    </div>
  })}</dl>
}

function Findings({ items }) {
  const { t } = useI18n()
  if (!items?.length) return null
  return <ul className="cl-findings">{items.map((item, index) => <li key={`${item.title}-${index}`} className={`cl-finding ${toneClass(item.tone ?? 'info')}`}><strong>{t(item.title)}</strong>{item.detail && <p>{t(item.detail)}</p>}</li>)}</ul>
}

export function DataTable({ table }) {
  const { t } = useI18n()
  return <div className="cl-table-wrap" tabIndex={0} role="region" aria-label={t(table.title ?? 'Data table')}>
    <table className="cl-table">
      {table.title && <caption>{t(table.title)}</caption>}
      <thead><tr>{table.columns.map(column => <th key={column} scope="col">{t(column)}</th>)}</tr></thead>
      <tbody>{table.rows.map((row, index) => <tr key={index} className={table.highlight === index || table.highlight?.includes?.(index) ? 'is-highlight' : ''}>{row.map((cell, i) => <td key={i}>{text(cell)}</td>)}</tr>)}</tbody>
    </table>
  </div>
}

/** Accessible bar chart: bars for sighted users, the same values in a table for everyone. */
export function Bars({ chart }) {
  const { t } = useI18n()
  const max = Math.max(1e-12, ...chart.items.map(item => Math.abs(item.value)), ...(chart.reference ?? []).map(item => item.value))
  return <figure className="cl-bars">
    {chart.title && <figcaption>{t(chart.title)}</figcaption>}
    <div className="cl-bars-plot" aria-hidden="true">{chart.items.map((item, index) => <div key={`${item.label}-${index}`} className="cl-bar-col" title={`${item.label}: ${text(item.value)}`}>
      <div className="cl-bar-area">
        {chart.reference?.[index] && <span className="cl-bar-ref" style={{ bottom: `${(100 * chart.reference[index].value) / max}%` }} />}
        <span className={`cl-bar ${toneClass(item.tone)}`} style={{ height: `${Math.max(0.5, (100 * Math.abs(item.value)) / max)}%` }} />
      </div>
      <span className="cl-bar-label">{item.label}</span>
    </div>)}</div>
    <details className="cl-bars-table"><summary>{t('Show values')}</summary><DataTable table={{ columns: ['Label', chart.unit ?? 'Value', ...(chart.reference ? [chart.referenceLabel ?? 'Reference'] : [])], rows: chart.items.map((item, i) => [item.label, text(item.value), ...(chart.reference ? [text(chart.reference[i]?.value ?? '')] : [])]) }} /></details>
  </figure>
}

function Trace({ lab }) {
  const { t } = useI18n()
  const trace = lab.result?.trace
  if (!trace?.length) return null
  return <details className="cl-trace" open={lab.step !== null}>
    <summary>{t('Execution trace')} · {t('{count} steps', { count: trace.length })}</summary>
    <ol>{trace.map((item, index) => <li key={index} className={lab.step === index ? 'is-current' : ''}>
      <button type="button" className="cl-link" aria-current={lab.step === index ? 'step' : undefined} onClick={() => lab.setStep(index)}>{t(item.title)}</button>
      {lab.step === index && <div className="cl-trace-body">{item.detail && <p>{t(item.detail)}</p>}{item.table && <DataTable table={item.table} />}</div>}
    </li>)}</ol>
  </details>
}

/** One result: summary, labels, metrics, outputs, the tool's own view, charts, tables, findings, trace. */
export function ResultView({ lab, result = lab.result, compareWith = null, compact = false }) {
  const { t } = useI18n()
  const { tool } = lab
  if (!result) return null
  const View = tool?.View
  return <div className="cl-result">
    <p className="cl-summary">{t(result.summary)} <LabelChips labels={result.labels ?? tool?.labels} /></p>
    <Metrics items={result.metrics} />
    <Outputs items={result.outputs} compareWith={compareWith?.outputs} />
    {!compact && View && <View result={result} params={lab.params} step={lab.step} setParam={lab.setParam} lab={lab} />}
    {result.bars && <Bars chart={result.bars} />}
    {!compact && result.tables?.map((table, index) => <DataTable key={`${table.title}-${index}`} table={table} />)}
    <Findings items={result.findings} />
    {!compact && <Trace lab={lab} />}
  </div>
}

/** Pinned run A beside the current run B. */
export function CompareView({ lab }) {
  const { t } = useI18n()
  if (!lab.pinned) return null
  return <div className="cl-compare" aria-label={t('Comparison')}>
    <section><h3>{t('Run A (pinned)')}</h3><p className="cl-hint cl-mono">{Object.entries(lab.pinned.params).map(([key, value]) => `${key}=${typeof value === 'object' ? JSON.stringify(value) : value}`).join(' · ')}</p><ResultView lab={lab} result={lab.pinned.result} compact /></section>
    <section><h3>{t('Run B (current)')}</h3><p className="cl-hint cl-mono">{Object.entries(lab.params).map(([key, value]) => `${key}=${typeof value === 'object' ? JSON.stringify(value) : value}`).join(' · ')}</p>{lab.result ? <ResultView lab={lab} result={lab.result} compareWith={lab.pinned.result} compact /> : <p className="cl-hint">{t('Run again to fill this side.')}</p>}</section>
  </div>
}

/** Explanation, formulas, labels and the current result's security observations. */
export function ExplainPanel({ lab }) {
  const { t } = useI18n()
  const { tool, result } = lab
  if (!tool) return null
  return <div className="cl-explain">
    <h3>{t('How this works')}</h3>
    {(tool.explain ?? []).map((paragraph, index) => <p key={index}>{t(paragraph)}</p>)}
    {tool.formulas?.length > 0 && <><h4>{t('Formulas')}</h4><ul className="cl-formulas">{tool.formulas.map(formula => <li key={formula.title}><span>{t(formula.title)}</span><code>{formula.equation}</code></li>)}</ul></>}
    <h4>{t('Implementation labels')}</h4>
    <ul className="cl-label-list">{(result?.labels ?? tool.labels).map(label => <li key={label}><LabelChips labels={[label]} /> {t(LABELS[label].detail)}</li>)}</ul>
    {result?.findings?.length > 0 && <><h4>{t('Security observations')}</h4><Findings items={result.findings} /></>}
  </div>
}
