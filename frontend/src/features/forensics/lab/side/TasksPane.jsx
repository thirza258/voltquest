import { useState } from 'react'
import { CheckCircle2, XCircle } from 'lucide-react'
import { useI18n } from '../../../../i18n/index.jsx'
import { CLASSIFICATIONS, CONFIDENCE } from '../../../../engine/forensics/findings.js'
import { labTasks } from '../../../../engine/forensics/score.js'
import { useContentText } from '../../overlay.js'
import { useLab } from '../store.js'
import { PANEL_LABELS } from '../panels.js'
import { Problem } from '../parts.jsx'
import RefPicker from '../RefPicker.jsx'

const PLACEHOLDER = { time: '2026-03-02T02:41:57Z', hash: 'SHA-256', number: '0', ref: 'EV-001#L12', text: '' }

function Task({ task, index, lab }) {
  const { t } = useI18n()
  const tc = useContentText()
  const answer = useLab(state => state.work.answers[task.id] ?? '')
  const checked = useLab(state => state.work.checked?.[task.id])
  const why = useLab(state => state.truth?.answers[task.id]?.why)
  const setAnswer = useLab(state => state.setAnswer)
  const [hint, setHint] = useState(false)
  return <li className="wb-card">
    <p className="font-semibold leading-6">{index + 1}. {tc(task.prompt)}</p>
    {task.kind === 'choice' ? <fieldset className="mt-2 space-y-1"><legend className="sr-only">{tc(task.prompt)}</legend>{task.options.map(option => <label key={option.id} className="flex items-start gap-2 leading-5"><input type="radio" name={`task-${task.id}`} className="mt-1" checked={answer === option.id} onChange={() => setAnswer(task.id, option.id)} />{tc(option.text)}</label>)}</fieldset>
      : task.kind === 'action' ? null : <input className="wb-input wb-mono mt-2 w-full" aria-label={tc(task.prompt)} value={answer} placeholder={PLACEHOLDER[task.kind]} autoComplete="off" spellCheck={false} onChange={event => setAnswer(task.id, event.target.value)} />}
    <p className="wb-note mt-1">{task.kind === 'action' ? t('Do this in') : t('Where to look')}: {t(PANEL_LABELS[task.panel])}{task.kind === 'time' && <> · {t('Answer in UTC.')}</>}</p>
    <div className="mt-2 flex flex-wrap items-center gap-2">{task.hint && <button type="button" className="fx-ref text-xs" aria-expanded={hint} onClick={() => setHint(!hint)}>{hint ? t('Hide hint') : t('Hint')}</button>}
      {lab && checked !== undefined && <span role="status" className={`inline-flex items-center gap-1 text-xs font-semibold ${checked ? 'is-ok' : 'is-danger'}`}>{checked ? <CheckCircle2 size={13} /> : <XCircle size={13} />}{checked ? task.kind === 'action' ? t('Done') : t('Correct') : t('Not yet')}</span>}</div>
    {hint && <p className="wb-note mt-1">{tc(task.hint)}</p>}
    {lab && checked && why && <p className="wb-note mt-2">{tc(why)}</p>}
  </li>
}

function Claim({ claim, index }) {
  const { t } = useI18n()
  const tc = useContentText()
  const given = useLab(state => state.work.claims[claim.id]) ?? {}
  const setClaim = useLab(state => state.setClaim)
  return <li className="wb-card space-y-2">
    <p className="font-semibold leading-6">{String.fromCharCode(65 + index)}. {tc(claim.text)}</p>
    <div className="flex flex-wrap gap-2"><label className="wb-field">{t('Classification')}<select value={given.classification ?? ''} onChange={event => setClaim(claim.id, { classification: event.target.value })}><option value="">{t('Choose')}</option>{CLASSIFICATIONS.map(item => <option key={item} value={item}>{t(item)}</option>)}</select></label><label className="wb-field">{t('Confidence')}<select value={given.confidence ?? ''} onChange={event => setClaim(claim.id, { confidence: event.target.value })}><option value="">{t('Choose')}</option>{CONFIDENCE.map(item => <option key={item} value={item}>{t(item)}</option>)}</select></label></div>
    <RefPicker refs={given.refs ?? []} onChange={refs => setClaim(claim.id, { refs })} />
    <label className="wb-field">{t('Limitation or alternative explanation')}<input value={given.limitation ?? ''} onChange={event => setClaim(claim.id, { limitation: event.target.value })} /></label>
  </li>
}

/** Typed questions and statements to classify. Labs check answers here; missions are scored on submission. */
export default function TasksPane() {
  const { t } = useI18n()
  const { manifest, exercise, work } = useLab()
  const checkLab = useLab(state => state.checkLab)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const lab = manifest.kind === 'lab', tasks = labTasks(manifest, exercise)
  const plain = tasks.filter(task => task.group !== 'peer-review'), review = tasks.filter(task => task.group === 'peer-review')
  async function check() { setError(''); try { setResult(await checkLab()) } catch (problem) { setError(problem.message) } }
  return <div className="wb-scroll space-y-4 px-3 pb-6">
    <p className="wb-note">{lab ? t('Answer the questions from the evidence and do the marked steps in the workbench, then check your work.') : t('Answer from the evidence. Answers are scored when you submit the report.')}</p>
    <ol className="space-y-3">{plain.map((task, index) => <Task key={task.id} task={task} index={index} lab={lab} />)}</ol>
    {review.length > 0 && <section aria-labelledby="fx-review"><h3 id="fx-review" className="wb-section-title !px-0">{t('Peer review session')}</h3><p className="wb-note mb-2">{t('A reviewer questions your work. Choose the answer you could defend with evidence.')}</p><ol className="space-y-3">{review.map((task, index) => <Task key={task.id} task={task} index={index} lab={lab} />)}</ol></section>}
    {lab && <div><button type="button" className="wb-button is-primary" onClick={check}>{t('Check my work')}</button>{result && <p role="status" className={`mt-2 font-semibold ${result.complete ? 'is-ok' : ''}`}>{result.complete ? t('Lab complete. The result is saved in this browser.') : t('{correct} of {total} complete', { correct: result.correct, total: result.total })}</p>}<Problem>{error}</Problem></div>}
    {manifest.claims.length > 0 && <section aria-labelledby="fx-claims"><h3 id="fx-claims" className="wb-section-title !px-0">{t('Statements to assess')}</h3><p className="wb-note mb-2">{t('Decide what the evidence allows you to say. Citing evidence matters as much as the classification; "inconclusive" is a valid result.')}</p><ol className="space-y-3">{manifest.claims.map((claim, index) => <Claim key={claim.id} claim={claim} index={index} />)}</ol></section>}
    <p className="wb-note">{t('{count} of {total} questions answered', { count: tasks.filter(task => work.answers[task.id]).length, total: tasks.filter(task => task.kind !== 'action').length })}</p>
  </div>
}
