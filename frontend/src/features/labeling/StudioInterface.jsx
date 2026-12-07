import { useState } from 'react'
import { useI18n } from '../../i18n/index.jsx'
import { canonicalTag, resolvePath, STUDIO_TAGS } from '../../engine/labeling/config.js'
import { sceneByPath } from '../../engine/labeling/fixtures.js'
import { rangeResult, rectangleResult, spanResult, toPixels } from '../../engine/labeling/results.js'
import { SCENE_SIZE } from '../../engine/labeling/fixtures.js'
import { Button } from '../../ui/index.js'
import ImageCanvas from './ImageCanvas.jsx'
import SeriesChart from './SeriesChart.jsx'
import { addRegion, addRelation, regionsOf, removeRegion, setChoice, setNumber, setPairwise, setRating, setTextarea } from './draft.js'

const fieldClass = 'min-w-0 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500'
const REGION_CONTROLS = ['Labels', 'RectangleLabels', 'PolygonLabels', 'KeyPointLabels', 'TimeSeriesLabels']
const valueOf = (text, data) => String(text ?? '').replace(/\$([A-Za-z_][\w-]*(?:\.[A-Za-z_][\w-]*|\[\d+\])*)/g, (match, path) => { const value = resolvePath(data, path); return value === undefined ? match : typeof value === 'object' ? JSON.stringify(value) : String(value) })
const labelValue = label => label.alias ?? label.value

/** Word tokens with character offsets; "41%", "3.2" and "Wi-Fi" stay whole, other punctuation is its own token. */
export function wordTokens(text) {
  return [...String(text).matchAll(/[\p{L}\p{N}]+(?:[.'-][\p{L}\p{N}]+)*%?|[^\s]/gu)].map(match => ({ text: match[0], start: match.index, end: match.index + match[0].length }))
}

function describeRegion(region) {
  const v = region.value, label = (v[region.type] ?? [])[0] ?? '—'
  if (region.type === 'labels') return `${label}: "${v.text}" (${v.start}–${v.end})`
  if (region.type === 'rectanglelabels') return `${label}: x ${Math.round(toPixels(v.x, region.original_width))}, y ${Math.round(toPixels(v.y, region.original_height))}, ${Math.round(toPixels(v.width, region.original_width))} × ${Math.round(toPixels(v.height, region.original_height))} px`
  if (region.type === 'polygonlabels') return `${label}: ${v.points.length} points`
  if (region.type === 'keypointlabels') return `${label}: (${Math.round(toPixels(v.x, region.original_width))}, ${Math.round(toPixels(v.y, region.original_height))}) px`
  if (region.type === 'timeserieslabels') return `${label}: samples ${v.start}–${v.end}`
  return label
}

/** Renders the configuration tree for one task; every edit goes through onDraft(nextResultList). */
export default function StudioInterface({ report, task, draft, onDraft, newId, active, onActive, notice }) {
  const { t } = useI18n()
  const [selected, setSelected] = useState(null), [pendingWord, setPendingWord] = useState(null)
  const [relation, setRelation] = useState({ from: '', to: '', label: '' })
  const [box, setBox] = useState({ x: '', y: '', width: '', height: '' }), [range, setRange] = useState({ start: '', end: '' })
  const [texts, setTexts] = useState({})
  const data = task?.data ?? {}
  const controlFor = node => report.controls.find(control => control.node === node)
  const targeting = (objectName, tags) => report.controls.filter(control => tags.includes(control.tag) && control.toName.includes(objectName))
  const toolFor = control => active[control.name] ? { control: control.name, tag: control.tag, label: active[control.name] } : null
  const regionsFor = objectName => regionsOf(draft).filter(item => item.to_name === objectName)

  function spanClick(object, control, token) {
    if (!active[control.name]) { notice('Pick a label first, then click the first and last word.'); return }
    if (!pendingWord) { setPendingWord({ object: object.name, token }); return }
    const start = Math.min(pendingWord.token.start, token.start), end = Math.max(pendingWord.token.end, token.end)
    const text = String(resolvePath(data, object.variable) ?? '')
    onDraft(addRegion(draft, spanResult({ id: newId(), control: control.name, object: object.name, text, start, end, labels: [active[control.name]] })))
    setPendingWord(null)
  }

  function renderObject(node, tag) {
    const object = report.objects.find(item => item.node === node)
    if (!object) return null
    const raw = object.variable ? resolvePath(data, object.variable) : object.value
    if (tag === 'Text') {
      const text = typeof raw === 'string' ? raw : raw === undefined ? '' : String(raw)
      const labeler = targeting(object.name, ['Labels'])[0]
      if (!labeler) return <p key={object.name} className="whitespace-pre-wrap rounded-md bg-slate-50 p-3 leading-7 text-ink">{text || <em className="text-slate-500">{t('No text in data.{field}', { field: object.variable ?? '' })}</em>}</p>
      const spans = regionsFor(object.name).filter(item => item.type === 'labels')
      return <div key={object.name} className="whitespace-pre-wrap rounded-md bg-slate-50 p-3 leading-9" aria-label={t('Text to label')}>
        {wordTokens(text).map((token, index, tokens) => {
          const span = spans.find(item => item.value.start <= token.start && item.value.end >= token.end)
          const color = span ? labeler.labels.find(label => labelValue(label) === span.value.labels[0])?.background ?? '#0F766E' : null
          const pending = pendingWord?.object === object.name && pendingWord.token.start === token.start
          // Keep the original spacing between tokens, so punctuation sits where it does in the text.
          const gap = text.slice(index ? tokens[index - 1].end : 0, token.start)
          return <span key={token.start}>{gap}<button type="button" onClick={() => spanClick(object, labeler, token)} aria-pressed={Boolean(span) || pending}
            className={`rounded px-0.5 text-base focus:outline-none focus:ring-2 focus:ring-brand-500 ${pending ? 'bg-amber-200' : ''}`} style={color ? { backgroundColor: `${color}33`, boxShadow: `inset 0 -3px 0 ${color}` } : undefined}>{token.text}</button></span>
        })}
        {pendingWord?.object === object.name && <p className="mt-2 text-sm text-amber-800">{t('Start: "{word}". Click the last word of the span.', { word: pendingWord.token.text })} <button type="button" className="underline" onClick={() => setPendingWord(null)}>{t('Cancel selection')}</button></p>}
      </div>
    }
    if (tag === 'Paragraphs') {
      const messages = Array.isArray(raw) ? raw : []
      const nameKey = object.attrs.nameKey ?? 'author', textKey = object.attrs.textKey ?? 'text'
      return <div key={object.name} className="space-y-2 rounded-md bg-slate-50 p-3 text-sm leading-6">{messages.map((message, index) => <p key={index}><strong>{String(message?.[nameKey] ?? '')}: </strong>{String(message?.[textKey] ?? '')}</p>)}</div>
    }
    if (tag === 'Image') {
      const scene = sceneByPath(raw)
      const tools = targeting(object.name, ['RectangleLabels', 'PolygonLabels', 'KeyPointLabels'])
      const tool = tools.map(toolFor).find(Boolean) ?? null
      return <ImageCanvas key={`${object.name}-${task?.id}`} object={{ ...object, path: raw }} scene={scene} controls={tools} regions={regionsFor(object.name).filter(item => item.type !== 'labels')} tool={tool} newId={newId}
        onAdd={result => onDraft(addRegion(draft, result))} selectedId={selected} onSelect={setSelected} />
    }
    if (tag === 'TimeSeries') return <SeriesChart key={object.name} object={object} data={raw} regions={regionsFor(object.name).filter(item => item.type === 'timeserieslabels')} selectedId={selected} onSelect={setSelected} />
    return null
  }

  function renderControl(node, tag) {
    const control = controlFor(node)
    if (!control) return null
    const object = control.toName[0]
    if (tag === 'Choices') {
      const chosen = draft.find(item => item.from_name === control.name && item.type === 'choices')?.value.choices ?? []
      const multiple = control.attrs.choice === 'multiple'
      const options = control.dynamic ? (resolvePath(data, control.dynamic) ?? []).map(item => ({ value: String(item?.value ?? item) })) : control.labels
      return <fieldset key={control.name} className="rounded-md border border-line p-3"><legend className="px-1 text-xs font-semibold text-slate-600">{control.name}{control.attrs.required === 'true' ? ' *' : ''}</legend>
        <div className={control.attrs.showInline === 'true' ? 'flex flex-wrap gap-x-4 gap-y-2' : 'space-y-2'}>{options.map(option => <label key={labelValue(option)} className="flex min-h-9 items-center gap-2 text-sm">
          <input type={multiple ? 'checkbox' : 'radio'} name={`${task?.id}-${control.name}`} className="h-4 w-4 accent-teal-700" checked={chosen.includes(labelValue(option))}
            onChange={() => onDraft(setChoice(draft, { control: control.name, object, value: labelValue(option), multiple, id: newId() }))} />
          {option.value}{option.hotkey ? <span className="text-xs text-slate-500">[{option.hotkey}]</span> : null}
        </label>)}</div>
      </fieldset>
    }
    if (REGION_CONTROLS.includes(tag)) {
      const current = active[control.name]
      return <div key={control.name} className="rounded-md border border-line p-3">
        <p className="mb-2 text-xs font-semibold text-slate-600">{control.name} · {tag}</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('Labels for {name}', { name: control.name })}>{control.labels.map(label => <button key={labelValue(label)} type="button" aria-pressed={current === labelValue(label)}
          onClick={() => onActive({ ...Object.fromEntries(Object.keys(active).filter(key => !REGION_CONTROLS.includes(report.controls.find(item => item.name === key)?.tag)).map(key => [key, active[key]])), [control.name]: current === labelValue(label) ? null : labelValue(label) })}
          className={`rounded-md border px-3 py-1.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand-500 ${current === labelValue(label) ? 'border-brand-600 bg-teal-50 text-brand-800' : 'border-slate-300 bg-white'}`}>
          <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ backgroundColor: label.background ?? '#0F766E' }} aria-hidden="true" />{label.value}</button>)}</div>
        {tag === 'RectangleLabels' && <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={event => {
          event.preventDefault()
          const values = ['x', 'y', 'width', 'height'].map(key => Number(box[key]))
          if (!values.every(Number.isFinite) || values[2] <= 0 || values[3] <= 0 || values[0] + values[2] > SCENE_SIZE.width || values[1] + values[3] > SCENE_SIZE.height || values[0] < 0 || values[1] < 0) { notice('Enter a box inside the 640 × 480 image with a positive width and height.'); return }
          const chosenLabel = current ?? labelValue(control.labels[0])
          onDraft(addRegion(draft, rectangleResult({ id: newId(), control: control.name, object, size: SCENE_SIZE, box: { x: values[0], y: values[1], width: values[2], height: values[3] }, labels: [chosenLabel] })))
          setBox({ x: '', y: '', width: '', height: '' })
        }}>{[['x', 'X (px)'], ['y', 'Y (px)'], ['width', 'Width (px)'], ['height', 'Height (px)']].map(([key, text]) => <label key={key} className="text-xs">{t(text)}<input type="number" className={`${fieldClass} mt-1 block w-24`} value={box[key]} onChange={event => setBox(current => ({ ...current, [key]: event.target.value }))} /></label>)}<Button size="sm" variant="secondary" type="submit">{t('Add box')}</Button></form>}
        {tag === 'TimeSeriesLabels' && <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={event => {
          event.preventDefault()
          const start = Number(range.start), end = Number(range.end)
          if (!current) { notice('Pick a label first, then add the range.'); return }
          if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) { notice('Enter whole-number sample indexes with start ≤ end.'); return }
          onDraft(addRegion(draft, rangeResult({ id: newId(), control: control.name, object, start, end, labels: [current] })))
          setRange({ start: '', end: '' })
        }}><label className="text-xs">{t('Start index')}<input type="number" className={`${fieldClass} mt-1 block w-24`} value={range.start} onChange={event => setRange(currentRange => ({ ...currentRange, start: event.target.value }))} /></label><label className="text-xs">{t('End index')}<input type="number" className={`${fieldClass} mt-1 block w-24`} value={range.end} onChange={event => setRange(currentRange => ({ ...currentRange, end: event.target.value }))} /></label><Button size="sm" variant="secondary" type="submit">{t('Add range')}</Button></form>}
      </div>
    }
    if (tag === 'TextArea') {
      const entries = draft.find(item => item.from_name === control.name)?.value.text ?? []
      const value = texts[control.name] ?? ''
      return <div key={control.name} className="rounded-md border border-line p-3"><label className="text-xs font-semibold text-slate-600">{control.name}<textarea rows={Number(control.attrs.rows) > 1 ? Number(control.attrs.rows) : 2} placeholder={control.attrs.placeholder ?? ''} className={`${fieldClass} mt-1 block w-full`} value={value} onChange={event => setTexts(current => ({ ...current, [control.name]: event.target.value }))} /></label>
        <Button size="sm" variant="secondary" className="mt-2" disabled={!value.trim()} onClick={() => { onDraft(setTextarea(draft, { control: control.name, object, text: [...entries, value.trim()], id: newId() })); setTexts(current => ({ ...current, [control.name]: '' })) }}>{t('Add')}</Button>
        {entries.length > 0 && <ul className="mt-2 space-y-1 text-sm">{entries.map((entry, index) => <li key={index} className="flex items-start justify-between gap-2"><span>{entry}</span><button type="button" className="text-xs text-rose-700 underline" onClick={() => onDraft(setTextarea(draft, { control: control.name, object, text: entries.filter((_, i) => i !== index), id: newId() }))}>{t('Remove')}</button></li>)}</ul>}
      </div>
    }
    if (tag === 'Rating') {
      const max = Math.min(10, Math.max(1, Number.parseInt(control.attrs.maxRating ?? '5', 10) || 5))
      const rating = draft.find(item => item.from_name === control.name)?.value.rating ?? 0
      return <div key={control.name} className="rounded-md border border-line p-3"><p className="mb-2 text-xs font-semibold text-slate-600">{control.name}</p><div className="flex flex-wrap gap-1">{Array.from({ length: max }, (_, index) => index + 1).map(value => <button key={value} type="button" aria-pressed={rating === value} aria-label={t('Rate {value} of {max}', { value, max })}
        onClick={() => onDraft(setRating(draft, { control: control.name, object, rating: rating === value ? 0 : value, id: newId() }))} className={`h-9 w-9 rounded-md border text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-500 ${value <= rating ? 'border-amber-500 bg-amber-100 text-amber-900' : 'border-slate-300 bg-white'}`}>{value}</button>)}</div></div>
    }
    if (tag === 'Number') {
      const number = draft.find(item => item.from_name === control.name)?.value.number
      return <label key={control.name} className="block rounded-md border border-line p-3 text-xs font-semibold text-slate-600">{control.name}<input type="number" min={control.attrs.min} max={control.attrs.max} step={control.attrs.step ?? 1} className={`${fieldClass} mt-1 block w-32`} value={number ?? ''}
        onChange={event => onDraft(setNumber(draft, { control: control.name, object, number: event.target.value === '' ? NaN : Number(event.target.value), id: newId() }))} /></label>
    }
    if (tag === 'Pairwise') {
      const selectedSide = draft.find(item => item.from_name === control.name)?.value.selected
      return <div key={control.name} className="flex flex-wrap gap-2 rounded-md border border-line p-3">{[['left', control.toName[0]], ['right', control.toName[1]]].map(([side, name]) => <button key={side} type="button" aria-pressed={selectedSide === side}
        onClick={() => onDraft(setPairwise(draft, { control: control.name, selected: side, id: newId() }))} className={`rounded-md border px-3 py-1.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand-500 ${selectedSide === side ? 'border-brand-600 bg-teal-50 text-brand-800' : 'border-slate-300 bg-white'}`}>{t(side === 'left' ? 'Prefer left ({name})' : 'Prefer right ({name})', { name: name ?? '?' })}</button>)}</div>
    }
    return null
  }

  function render(node, key) {
    if (node.type === 'text') return null
    const tag = canonicalTag(node.name)
    if (!tag) return null
    if (tag === 'View') return <div key={key} className="space-y-3">{node.children.map((child, index) => render(child, `${key}.${index}`))}</div>
    if (tag === 'Header') {
      const text = node.attrs.value ?? node.children.filter(child => child.type === 'text').map(child => child.text).join('')
      return <h3 key={key} className="text-base font-semibold text-ink">{valueOf(text, data)}</h3>
    }
    if (['Text', 'Paragraphs', 'Image', 'TimeSeries'].includes(tag)) return renderObject(node, tag)
    if (tag === 'Relations' || ['Choice', 'Label', 'Relation', 'Channel'].includes(tag)) return null
    if (STUDIO_TAGS.has(tag)) return renderControl(node, tag)
    return <p key={key} role="note" className="rounded-md border border-dashed border-slate-300 p-2 text-xs text-slate-600">{t('<{tag}> is valid in Label Studio but not rendered in this studio.', { tag })}</p>
  }

  // Choice and Label hotkeys, like Label Studio's, while focus is inside the labeling area (not in a text field).
  function hotkey(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target, tag = target.tagName
    if (tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && !['radio', 'checkbox'].includes(target.type))) return
    for (const control of report.controls) {
      const label = control.labels.find(item => item.hotkey === event.key)
      if (!label) continue
      event.preventDefault()
      if (control.tag === 'Choices') onDraft(setChoice(draft, { control: control.name, object: control.toName[0], value: labelValue(label), multiple: control.attrs.choice === 'multiple', id: newId() }))
      else if (REGION_CONTROLS.includes(control.tag)) onActive({ ...active, [control.name]: labelValue(label) })
      return
    }
  }
  const regions = regionsOf(draft), relations = draft.filter(item => item.type === 'relation')
  return <div className="space-y-4" onKeyDown={hotkey}>
    {report.root && render(report.root, 'root')}
    {regions.length > 0 && <section aria-label={t('Regions')} className="rounded-md border border-line p-3">
      <h3 className="text-sm font-semibold">{t('Regions')}</h3>
      <ul className="mt-2 space-y-1 text-sm">{regions.map(region => <li key={region.id} className={`flex flex-wrap items-center justify-between gap-2 rounded px-2 py-1 ${region.id === selected ? 'bg-amber-50' : ''}`}>
        <button type="button" className="text-left" onClick={() => setSelected(region.id)}>{describeRegion(region)}</button>
        <button type="button" className="text-xs text-rose-700 underline" onClick={() => { onDraft(removeRegion(draft, region.id)); if (selected === region.id) setSelected(null) }}>{t('Delete region')}</button>
      </li>)}</ul>
    </section>}
    {report.relations.length > 0 && regions.length > 1 && <section aria-label={t('Relations')} className="rounded-md border border-line p-3">
      <h3 className="text-sm font-semibold">{t('Relations')}</h3>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        {[['from', 'From region'], ['to', 'To region']].map(([key, text]) => <label key={key} className="text-xs">{t(text)}<select className={`${fieldClass} mt-1 block max-w-56`} value={relation[key]} onChange={event => setRelation(current => ({ ...current, [key]: event.target.value }))}><option value="">—</option>{regions.map(region => <option key={region.id} value={region.id}>{describeRegion(region)}</option>)}</select></label>)}
        <label className="text-xs">{t('Relation label')}<select className={`${fieldClass} mt-1 block`} value={relation.label} onChange={event => setRelation(current => ({ ...current, label: event.target.value }))}><option value="">{t('No label')}</option>{report.relations.map(value => <option key={value}>{value}</option>)}</select></label>
        <Button size="sm" variant="secondary" disabled={!relation.from || !relation.to || relation.from === relation.to} onClick={() => { onDraft(addRelation(draft, relation)); setRelation({ from: '', to: '', label: '' }) }}>{t('Add relation')}</Button>
      </div>
      {relations.length > 0 && <ul className="mt-2 space-y-1 text-sm">{relations.map(item => <li key={`${item.from_id}-${item.to_id}`}>{describeRegion(regions.find(region => region.id === item.from_id) ?? { value: {}, type: '' })} → {describeRegion(regions.find(region => region.id === item.to_id) ?? { value: {}, type: '' })}{item.labels ? ` · ${item.labels.join(', ')}` : ''}</li>)}</ul>}
    </section>}
  </div>
}
