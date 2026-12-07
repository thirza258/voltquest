import { useMemo, useState } from 'react'
import { useI18n } from '../../i18n/index.jsx'
import { annotatorsOf, boxAgreement, choiceAgreement, goldAccuracy, majorityVote, spanAgreement } from '../../engine/labeling/agreement.js'
import { availableExports, exportCoco, exportConll, exportCsv, exportJsonMin, exportVoc, exportYolo } from '../../engine/labeling/convert.js'
import { evaluate, predictionFor, rankByUncertainty, simulateLearningCurve, stratifiedSplit, suspiciousLabels, trainNaiveBayes } from '../../engine/labeling/model.js'
import { ANNOTATORS, EVALUATION_TICKETS, GOLD, TICKET_GOLD } from '../../engine/labeling/presets.js'
import { TICKETS } from '../../engine/labeling/fixtures.js'
import { downloadBlob, downloadText } from '../../lib/download.js'
import { sourcePack } from '../../lib/sourcePack.js'
import { Button } from '../../ui/index.js'
import { learnerAnnotation, LEARNER } from './draft.js'

const fieldClass = 'min-w-0 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500'
const codeClass = 'max-h-80 max-w-full overflow-auto rounded-md border border-line bg-slate-50 p-3 font-mono text-xs leading-5 text-slate-800'
const pct = value => value === null || value === undefined || Number.isNaN(value) ? '—' : `${(value * 100).toFixed(1)}%`
const num = value => value === null || value === undefined ? '—' : value.toFixed(3)
export const annotatorName = key => ANNOTATORS[key] ?? `User ${key}`

// ------------------------------------------------------------------------------------------- Export
const FORMAT_LABELS = { JSON: 'JSON', JSON_MIN: 'JSON_MIN', CSV: 'CSV', YOLO: 'YOLO', COCO: 'COCO', VOC: 'Pascal VOC XML', CONLL2003: 'CoNLL 2003' }
export function buildExport(format, tasks, report) {
  if (format === 'JSON') return { files: { 'export.json': JSON.stringify(tasks, null, 2) } }
  if (format === 'JSON_MIN') return { files: { 'export-min.json': JSON.stringify(exportJsonMin(tasks, report), null, 2) } }
  if (format === 'CSV') return { files: { 'export.csv': exportCsv(tasks, report) } }
  if (format === 'YOLO') { const { files, skipped } = exportYolo(tasks, report); return { files, notes: skipped } }
  if (format === 'COCO') { const { skipped, ...coco } = exportCoco(tasks, report); return { files: { 'result.json': JSON.stringify(coco, null, 2) }, notes: [...new Set(skipped)] } }
  if (format === 'VOC') return exportVoc(tasks, report)
  return { files: { 'result.conll': exportConll(tasks, report) } }
}
export function ExportPanel({ tasks, report, lesson }) {
  const { t } = useI18n()
  const available = availableExports(report)
  const [format, setFormat] = useState('JSON'), [file, setFile] = useState(null), [notice, setNotice] = useState('')
  const result = useMemo(() => buildExport(available[format] ? format : 'JSON', tasks, report), [format, tasks, report, available])
  const names = Object.keys(result.files), shown = names.includes(file) ? file : names[0]
  function download() {
    const ok = names.length === 1 ? downloadText(result.files[names[0]], `${lesson}-${names[0]}`) : downloadBlob(sourcePack(result.files), `${lesson}-${format.toLowerCase()}.zip`)
    setNotice(ok ? '' : 'Download is unavailable in this browser.')
  }
  return <div className="space-y-3">
    <p className="text-sm leading-6 text-slate-600">{t('Exports are converted in this browser with a port of the converter Label Studio 1.23.2 uses. Like Label Studio, converted formats drop skipped annotations and write one record per annotation; JSON keeps everything.')}</p>
    <div className="flex flex-wrap items-end gap-3">
      <label className="text-sm">{t('Export format')}<select className={`${fieldClass} mt-1 block`} value={format} onChange={event => { setFormat(event.target.value); setFile(null) }}>
        {Object.keys(FORMAT_LABELS).map(key => <option key={key} value={key} disabled={!available[key]}>{FORMAT_LABELS[key]}{available[key] ? '' : ` (${t('not for this configuration')})`}</option>)}
      </select></label>
      {names.length > 1 && <label className="text-sm">{t('Export file')}<select className={`${fieldClass} mt-1 block`} value={shown} onChange={event => setFile(event.target.value)}>{names.map(name => <option key={name}>{name}</option>)}</select></label>}
      <Button onClick={download}>{t('Download export')}</Button>
    </div>
    {!names.length && <p role="status" className="rounded bg-amber-50 p-3 text-sm text-amber-900">{t('This export produced no files. Label Studio does the same when, for example, a Choices result precedes the boxes in a VOC export — check exports before training.')}</p>}
    {(result.notes ?? []).map(note => <p key={note} className="text-sm text-amber-800">{note}</p>)}
    <p role="status" className="text-sm text-brand-700">{notice && t(notice)}</p>
    {shown && <pre className={codeClass} tabIndex={0} aria-label={t('Export preview')}>{result.files[shown].length > 20000 ? `${result.files[shown].slice(0, 20000)}\n…` : result.files[shown]}</pre>}
  </div>
}

// ------------------------------------------------------------------------------------------- Quality
export function QualityPanel({ tasks, report }) {
  const { t } = useI18n()
  const annotators = annotatorsOf(tasks)
  const [pair, setPair] = useState(() => ({ a: annotators.includes(String(GOLD)) ? String(GOLD) : annotators[0] ?? '', b: annotators.find(item => item !== String(GOLD)) ?? annotators[1] ?? '' }))
  const choiceControls = report.controls.filter(control => control.tag === 'Choices')
  const boxControls = report.controls.filter(control => control.tag === 'RectangleLabels')
  const spanControls = report.controls.filter(control => control.tag === 'Labels')
  if (annotators.length < 2) return <p className="text-sm leading-6 text-slate-600">{t('Quality checks need annotations from at least two annotators, or a gold (ground truth) annotation. Submit your own annotations, or import an export that contains several annotators.')}</p>
  const hasGold = tasks.some(task => task.annotations.some(item => item.ground_truth))
  return <div className="space-y-5 text-sm">
    <p className="leading-6 text-slate-600">{t('Label Studio Community has no built-in agreement metrics or ground-truth marking (paid editions do). These are the same measures computed offline from an export, as agreement.py does in the lab pack.')}</p>
    {hasGold && choiceControls.map(control => {
      const scores = goldAccuracy(tasks, control.name)
      return <section key={control.name} aria-label={t('Gold accuracy for {name}', { name: control.name })}>
        <h3 className="font-semibold">{t('Gold accuracy · {name}', { name: control.name })}</h3>
        <table className="mt-2 w-full max-w-xl text-left"><thead><tr><th className="p-1">{t('Annotator')}</th><th className="p-1">{t('Correct')}</th><th className="p-1">{t('Accuracy')}</th></tr></thead>
          <tbody>{Object.entries(scores).map(([who, score]) => <tr key={who} className="border-t border-line"><td className="p-1">{annotatorName(who)}</td><td className="p-1">{score.correct} / {score.total}</td><td className="p-1">{pct(score.accuracy)}</td></tr>)}</tbody></table>
        {Object.entries(scores).flatMap(([who, score]) => score.misses.map(miss => <p key={`${who}-${miss.task}`} className="mt-1 text-amber-800">{t('{who} · task {task}: chose {actual}, gold is {expected}', { who: annotatorName(who), task: miss.task, actual: miss.actual, expected: miss.expected })}</p>))}
        {!Object.keys(scores).length && <p className="mt-1 text-slate-600">{t('Submit annotations on tasks that have gold answers to see your accuracy.')}</p>}
      </section>
    })}
    <section aria-label={t('Compare annotators')}>
      <h3 className="font-semibold">{t('Compare annotators')}</h3>
      <div className="mt-2 flex flex-wrap gap-3">{['a', 'b'].map(key => <label key={key}>{t(key === 'a' ? 'Reference annotator' : 'Compared annotator')}<select className={`${fieldClass} mt-1 block`} value={pair[key]} onChange={event => setPair(current => ({ ...current, [key]: event.target.value }))}>{annotators.map(who => <option key={who} value={who}>{annotatorName(who)}</option>)}</select></label>)}</div>
      {pair.a === pair.b ? <p className="mt-2 text-slate-600">{t('Choose two different annotators.')}</p> : <div className="mt-3 space-y-3">
        {choiceControls.map(control => { const result = choiceAgreement(tasks, control.name, pair.a, pair.b); return <div key={control.name}>
          <p><strong>{control.name}</strong> · {t('{n} shared tasks · observed {po} · chance {pe} · Cohen\'s kappa {kappa}', { n: result.n, po: pct(result.observed), pe: pct(result.expected), kappa: num(result.kappa) })}</p>
          {result.disagreements.map(item => <p key={item.task} className="text-amber-800">{t('Task {task}: {a} vs {b}', { task: item.task, a: item.a, b: item.b })}</p>)}
        </div> })}
        {boxControls.map(control => { const result = boxAgreement(tasks, control.name, pair.a, pair.b); return <p key={control.name}><strong>{control.name}</strong> · {t('boxes {a} vs {b} · matched at IoU ≥ 0.5: {matched} · precision {p} · recall {r} · F1 {f1} · mean IoU {iou}', { a: result.boxesA, b: result.boxesB, matched: result.matched, p: pct(result.precision), r: pct(result.recall), f1: pct(result.f1), iou: num(result.meanIoU) })}</p> })}
        {spanControls.map(control => { const result = spanAgreement(tasks, control.name, pair.a, pair.b); return <p key={control.name}><strong>{control.name}</strong> · {t('spans {a} vs {b} · exact F1 {exact} · overlap F1 {overlap}', { a: result.spansA, b: result.spansB, exact: pct(result.exact.f1), overlap: pct(result.overlap.f1) })}</p> })}
      </div>}
    </section>
    {choiceControls.map(control => { const votes = majorityVote(tasks, control.name).filter(item => Object.keys(item.votes).length > 1 || item.tie); return votes.length > 0 && <section key={`vote-${control.name}`} aria-label={t('Majority vote')}>
      <h3 className="font-semibold">{t('Majority vote · {name}', { name: control.name })}</h3>
      <ul className="mt-2 space-y-1">{votes.map(item => <li key={item.task}>{t('Task {task}', { task: item.task })}: {Object.entries(item.votes).map(([label, count]) => `${label} ×${count}`).join(', ')} → {item.tie ? t('tie: send to an adjudicator') : item.label}</li>)}</ul>
    </section> })}
  </div>
}

// ------------------------------------------------------------------------------------------- Model
/** The studio model trains on the first single-choice Choices control that labels a Text object. */
export function modelTarget(report) {
  const control = report.controls.find(item => item.tag === 'Choices' && item.attrs.choice !== 'multiple' && report.objects.some(object => object.tag === 'Text' && item.toName.includes(object.name)))
  if (!control) return null
  const object = report.objects.find(item => item.tag === 'Text' && control.toName.includes(item.name))
  return { control: control.name, object: object.name, variable: object.variable, labels: control.labels.map(label => label.alias ?? label.value) }
}
/** Training label per task: the learner's annotation, else the newest non-gold annotation. */
export function trainingExamples(tasks, target) {
  return tasks.flatMap(task => {
    const own = learnerAnnotation(task)
    const pick = own && !own.was_cancelled ? own : [...task.annotations].reverse().find(item => !item.was_cancelled && !item.ground_truth)
    const label = pick?.result.find(result => result.from_name === target.control && result.type === 'choices')?.value.choices[0]
    return label ? [{ id: task.id, text: String(task.data?.[target.variable] ?? ''), label, by: pick.completed_by }] : []
  })
}
function evaluationSet(tasks, target, examples) {
  if (tasks.every(task => TICKET_GOLD[task.data?.ref_id]) && target.labels.join() === 'Battery,Connectivity,Sensor,Other') return { items: EVALUATION_TICKETS.map(item => ({ id: item.id, text: item.text, label: item.label })), held: false }
  return { items: stratifiedSplit(examples, item => item.label, 0.25, 5).test, held: true }
}
function Curve({ curve }) {
  const { t } = useI18n()
  const W = 520, H = 200, P = 32, points = [...curve.uncertainty, ...curve.random]
  const maxX = Math.max(...points.map(point => point.labeled)), minX = Math.min(...points.map(point => point.labeled))
  const x = value => P + (value - minX) / ((maxX - minX) || 1) * (W - 2 * P), y = value => H - P - value * (H - 2 * P)
  const line = (series, color) => <polyline fill="none" stroke={color} strokeWidth={3} points={series.map(point => `${x(point.labeled)},${y(point.macroF1)}`).join(' ')} />
  return <figure><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('Learning curve: macro-F1 by number of labeled tickets')} className="w-full max-w-xl rounded-md border border-line bg-white">
    {[0, 0.5, 1].map(value => <g key={value}><line x1={P} x2={W - P} y1={y(value)} y2={y(value)} stroke="#E2E8F0" /><text x={4} y={y(value) + 4} fontSize="11" fill="#475569">{value}</text></g>)}
    {line(curve.random, '#94A3B8')}{line(curve.uncertainty, '#0F766E')}
    {curve.uncertainty.map(point => <text key={point.labeled} x={x(point.labeled)} y={H - 8} fontSize="11" textAnchor="middle" fill="#475569">{point.labeled}</text>)}
  </svg><figcaption className="mt-1 text-xs text-slate-600">{t('Teal: uncertainty sampling · grey: random sampling. Same label budget per round, scored on 24 held-out tickets.')}</figcaption>
    <table className="mt-2 text-left text-xs"><thead><tr><th className="p-1">{t('Labeled tickets')}</th><th className="p-1">{t('Uncertainty macro-F1')}</th><th className="p-1">{t('Random macro-F1')}</th></tr></thead><tbody>{curve.uncertainty.map((point, index) => <tr key={point.labeled}><td className="p-1">{point.labeled}</td><td className="p-1">{num(point.macroF1)}</td><td className="p-1">{num(curve.random[index]?.macroF1)}</td></tr>)}</tbody></table></figure>
}
export function ModelPanel({ tasks, report, onTasks, onOpenTask, prelabel, onPrelabel, newId }) {
  const { t } = useI18n()
  const target = modelTarget(report)
  const [state, setState] = useState(null), [strategy, setStrategy] = useState('least-confidence'), [curve, setCurve] = useState(null), [error, setError] = useState('')
  if (!target) return <p className="text-sm leading-6 text-slate-600">{t('The studio model trains on a single-choice Choices control over a Text object. This configuration has none, so use the lab pack scripts with your own model instead.')}</p>
  const examples = trainingExamples(tasks, target)
  const unlabeled = tasks.filter(task => !trainingExamples([task], target).length)
  function train() {
    try {
      const evaluation = evaluationSet(tasks, target, examples)
      const trainOn = evaluation.held ? examples.filter(example => !evaluation.items.includes(example)) : examples
      const model = trainNaiveBayes(trainOn, { labels: target.labels })
      const score = evaluate(model, evaluation.items)
      const suspicious = suspiciousLabels(examples, { labels: target.labels, folds: 5, threshold: 0.4 })
      setState(current => ({ model, score, suspicious, version: (current?.version ?? 0) + 1, evaluation: evaluation.held ? 'held-out' : 'tickets', trained: trainOn.length }))
      setError('')
    } catch (failure) { setError(failure.message); setState(null) }
  }
  function predict() {
    if (!state) return
    const version = `studio-nb-v${state.version}`
    onTasks(tasks.map(task => unlabeled.includes(task) ? { ...task, predictions: [...task.predictions.filter(item => item.model_version !== version), (({ probabilities: _probabilities, ...prediction }) => prediction)(predictionFor(state.model, String(task.data?.[target.variable] ?? ''), { control: target.control, object: target.object, modelVersion: version, id: newId() }))] } : task))
  }
  const ranked = state ? rankByUncertainty(state.model, unlabeled.map(task => ({ id: task.id, text: String(task.data?.[target.variable] ?? '') })), strategy) : []
  const predicted = tasks.filter(task => task.predictions.length && learnerAnnotation(task) && !learnerAnnotation(task).was_cancelled)
  const changed = predicted.filter(task => learnerAnnotation(task).result.find(result => result.from_name === target.control)?.value.choices[0] !== task.predictions.at(-1).result[0]?.value.choices[0])
  const simulate = () => setCurve(simulateLearningCurve({ pool: TICKETS.slice(0, 72), test: EVALUATION_TICKETS, seedSize: 8, batchSize: 8, rounds: 6, strategy }))
  return <div className="space-y-4 text-sm">
    <p className="leading-6 text-slate-600">{t('A multinomial Naive Bayes classifier trains in this browser on {count} labeled tasks (your annotation wins, otherwise the newest non-gold one). It is a small teaching model; train_classifier.py in the lab pack trains a scikit-learn model on a real export.', { count: examples.length })}</p>
    <div className="flex flex-wrap items-end gap-2">
      <Button onClick={train} disabled={examples.length < 2}>{t('Train model')}</Button>
      <Button variant="secondary" onClick={predict} disabled={!state || !unlabeled.length}>{t('Predict unlabeled tasks')}</Button>
      <label className="text-sm">{t('Uncertainty strategy')}<select className={`${fieldClass} mt-1 block`} value={strategy} onChange={event => setStrategy(event.target.value)}><option value="least-confidence">{t('Least confidence')}</option><option value="margin">{t('Margin')}</option><option value="entropy">{t('Entropy')}</option></select></label>
      <Button variant="secondary" disabled={!ranked.length} onClick={() => onOpenTask(ranked[0].id)}>{t('Label most uncertain task')}</Button>
      <label className="flex min-h-10 items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-teal-700" checked={prelabel} onChange={event => onPrelabel(event.target.checked)} />{t('Use predictions to prelabel tasks')}</label>
    </div>
    {error && <p role="alert" className="text-rose-700">{t(error)}</p>}
    {state && <section aria-label={t('Model evaluation')} className="space-y-2">
      <p><strong>{t('Model {version}', { version: `studio-nb-v${state.version}` })}</strong> · {t('trained on {n} tasks · accuracy {acc} · macro-F1 {f1} on {m} {kind}', { n: state.trained, acc: pct(state.score.accuracy), f1: num(state.score.macroF1), m: state.score.support, kind: t(state.evaluation === 'tickets' ? 'held-out tickets (each one moves accuracy by about 4 points)' : 'held-out labeled tasks') })}</p>
      <table className="w-full max-w-xl text-left"><thead><tr>{['Label', 'Precision', 'Recall', 'F1', 'Support'].map(head => <th key={head} className="p-1">{t(head)}</th>)}</tr></thead><tbody>{state.model.labels.map(label => <tr key={label} className="border-t border-line"><td className="p-1">{label}</td><td className="p-1">{num(state.score.perClass[label].precision)}</td><td className="p-1">{num(state.score.perClass[label].recall)}</td><td className="p-1">{num(state.score.perClass[label].f1)}</td><td className="p-1">{state.score.perClass[label].support}</td></tr>)}</tbody></table>
      <table className="text-left text-xs" aria-label={t('Confusion matrix (rows are true labels)')}><thead><tr><th className="p-1">{t('True \\ predicted')}</th>{state.score.confusion.labels.map(label => <th key={label} className="p-1">{label}</th>)}</tr></thead><tbody>{state.score.confusion.matrix.map((row, i) => <tr key={i}><th className="p-1 text-left">{state.score.confusion.labels[i]}</th>{row.map((value, j) => <td key={j} className={`p-1 text-center ${i === j ? 'bg-teal-50' : value ? 'bg-amber-50' : ''}`}>{value}</td>)}</tr>)}</tbody></table>
      {state.suspicious.length > 0 && <div><h3 className="font-semibold">{t('Labels to re-check')}</h3><p className="text-slate-600">{t('A model trained without each task (5-fold) disagrees with these labels with at least 40% confidence. Re-read each one against the guideline: some are label errors, many are model mistakes. A disagreement is a reason to look, not proof.')}</p>
        <ul className="mt-1 space-y-1">{state.suspicious.map(item => <li key={item.id}><button type="button" className="text-left underline" onClick={() => onOpenTask(item.id)}>{t('Task {task}: labeled {label} by {who}; model suggests {suggested} ({confidence})', { task: item.id, label: item.label, who: annotatorName(String(item.by)), suggested: item.suggested, confidence: pct(item.confidence) })}</button></li>)}</ul></div>}
      {ranked.length > 0 && <div><h3 className="font-semibold">{t('Most uncertain unlabeled tasks')}</h3><ol className="mt-1 list-decimal space-y-1 pl-5">{ranked.slice(0, 5).map(item => <li key={item.id}><button type="button" className="underline" onClick={() => onOpenTask(item.id)}>{t('Task {task}', { task: item.id })}</button> · {item.label} {pct(item.confidence)} · {t('uncertainty')} {num(item.uncertainty)}</li>)}</ol></div>}
    </section>}
    {predicted.length > 0 && <p>{t('You corrected {changed} of {total} prelabeled tasks you submitted.', { changed: changed.length, total: predicted.length })}</p>}
    <section aria-label={t('Learning curve simulation')}><Button variant="secondary" onClick={simulate}>{t('Simulate learning curve')}</Button>
      <p className="mt-2 text-slate-600">{t('Uses the gold answers of the 72 practice tickets as the oracle, starting from 8 labels and adding 8 per round. With data this small, uncertainty sampling does not always beat random sampling — which is exactly why you compare both.')}</p>
      {curve && <div className="mt-3"><Curve curve={curve} /></div>}</section>
  </div>
}

// ------------------------------------------------------------------------------------------- Events
export function EventLog({ events, onClear }) {
  const { t } = useI18n()
  return <div className="space-y-2 text-sm">
    <p className="leading-6 text-slate-600">{t('Payloads shaped like Label Studio webhooks for what you do here (Load tasks, Submit, Update, Skip). The studio sends no HTTP requests; webhook_receiver.py in the lab pack receives real ones. The webhook reference lists skipped tasks under Annotation Updated, so the studio logs a skip that way.')}</p>
    {events.length ? <Button size="sm" variant="ghost" onClick={onClear}>{t('Clear event log')}</Button> : <p className="text-slate-600">{t('No events yet. Submit or skip a task.')}</p>}
    <ol className="space-y-2">{events.map(event => <li key={event.seq}><p className="font-mono text-xs font-semibold">{event.payload.action}</p><pre className={codeClass} tabIndex={0}>{JSON.stringify(event.payload, null, 2)}</pre></li>)}</ol>
  </div>
}
export { LEARNER }
