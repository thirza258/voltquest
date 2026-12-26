import { useEffect, useState } from 'react'
import { useI18n } from '../../../../i18n/index.jsx'
import { reportMarkdown, evidenceManifest, TRAINING_NOTICE } from '../../../../engine/forensics/report.js'
import { downloadJson, downloadText } from '../../../../lib/download.js'
import { useContentText } from '../../overlay.js'
import { useLab } from '../store.js'
import { useDisplay } from '../display.js'
import { Problem, RefLink } from '../parts.jsx'

/** A result message; text values are case content and have their own dictionary. */
function Said({ item }) {
  const { t } = useI18n()
  const tc = useContentText()
  return t(item.text, Object.fromEntries(Object.entries(item.values).map(([key, value]) => [key, typeof value === 'string' ? tc(value) : value])))
}

function ScoreCard({ result, truth }) {
  const { t } = useI18n()
  const tc = useContentText()
  const manifest = useLab(state => state.manifest)
  return <section aria-labelledby="fx-score" className="wb-card mt-6">
    <h2 id="fx-score" className="text-base font-bold">{t('Result: {total} of 100', { total: result.total })} · {result.passed ? <span className="is-ok">{t('passed')}</span> : <span className="is-warn">{t('not passed yet, {mark} needed', { mark: result.passMark })}</span>}</h2>
    <p className="wb-note mt-1">{t('Scored in this browser from your structured answers. Your report text is checked for structure, not for meaning. This is a self-study result, not a professional qualification.')}</p>
    <ul className="mt-3 space-y-2">{result.criteria.map(item => <li key={item.id}>
      <div className="flex justify-between gap-3 text-xs"><span className="font-semibold">{t(item.label)}</span><span className="wb-mono">{item.earned} / {item.weight}</span></div>
      <div className="wb-meter mt-1"><span style={{ width: `${(100 * item.earned) / item.weight}%` }} /></div>
      <details className="mt-1"><summary className="wb-note cursor-pointer">{item.detail.map((line, index) => <span key={line.text}>{index > 0 && '. '}<Said item={line} /></span>)}</summary>{item.missed.length > 0 && <ul className="wb-note list-disc pl-5">{item.missed.map((line, index) => <li key={index}><Said item={line} /></li>)}</ul>}</details>
    </li>)}</ul>
    {result.penalties.length > 0 && <div className="wb-banner is-danger mt-3"><p className="font-semibold">{t('Penalties')}</p><ul className="list-disc pl-5">{result.penalties.map((item, index) => <li key={index}>−{item.points}: <Said item={item} /></li>)}</ul></div>}
    {truth && <div className="mt-5 space-y-3">
      <h3 className="font-bold">{t('What the evidence supports')}</h3>
      <p className="leading-6">{tc(truth.explanation)}</p>
      <details className="wb-step"><summary><span className="wb-step-title">{t('Key evidence')}</span></summary><ul className="wb-step-body space-y-2">{truth.keyEvidence.map(item => <li key={item.ref}><strong>{tc(item.label)}</strong> <RefLink value={item.ref} /><p className="wb-note">{tc(item.why)}</p></li>)}</ul></details>
      <details className="wb-step"><summary><span className="wb-step-title">{t('Statements and their reasons')}</span></summary><ul className="wb-step-body space-y-2">{manifest.claims.map(claim => <li key={claim.id}><strong>{t(truth.claims[claim.id].classification)}</strong>: {tc(claim.text)}<p className="wb-note">{tc(truth.claims[claim.id].why)} {truth.claims[claim.id].refs.map(ref => <RefLink key={ref} value={ref} />)}</p></li>)}</ul></details>
      <details className="wb-step"><summary><span className="wb-step-title">{t('Reference timeline')}</span></summary><ul className="wb-step-body space-y-1">{truth.timeline.map(event => <li key={`${event.ref}${event.utc}`}><span className="wb-mono">{event.utc}</span> {tc(event.label)} <RefLink value={event.ref} /></li>)}</ul></details>
      <details className="wb-step"><summary><span className="wb-step-title">{t('Answers to the questions')}</span></summary><ul className="wb-step-body space-y-2">{manifest.tasks.map(task => <li key={task.id}>{tc(task.prompt)}<p className="wb-note"><span className="wb-mono">{task.kind === 'choice' ? tc(task.options.find(option => option.id === truth.answers[task.id].accept[0])?.text) : truth.answers[task.id].accept[0]}</span> {tc(truth.answers[task.id].why)}</p></li>)}</ul></details>
    </div>}
    <div className="mt-5 grid gap-4 md:grid-cols-2">
      <div><h3 className="font-bold">{t('Limits of this evidence')}</h3><ul className="wb-note mt-1 list-disc pl-5">{manifest.reflection.limitations.map(item => <li key={item}>{tc(item)}</li>)}</ul></div>
      <div><h3 className="font-bold">{t('Other explanations to consider')}</h3><ul className="wb-note mt-1 list-disc pl-5">{manifest.reflection.alternatives.map(item => <li key={item}>{tc(item)}</li>)}</ul></div>
    </div>
    <p className="wb-banner mt-4">{tc(manifest.reflection.lesson)}</p>
  </section>
}

/** Structured report, exports and submission for scoring. */
export default function Report() {
  const { t } = useI18n()
  const tc = useContentText()
  const { manifest, work, derived, investigator, truth } = useLab()
  const { setReport, submit, reopen, loadTruth } = useLab.getState()
  const offsetMinutes = useDisplay(state => state.offsetMinutes)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(false)
  const lab = manifest.kind === 'lab'
  const markdown = () => reportMarkdown(manifest, work, { derived, result: work.result ?? null, offsetMinutes, investigator, t, tc })
  const unanswered = manifest.tasks.filter(task => task.kind !== 'action' && !work.answers[task.id]).length + manifest.claims.filter(claim => !work.claims[claim.id]?.classification).length
  async function send() { setError(''); try { await submit() } catch (problem) { setError(problem.message) } }
  const needsTruth = work.status === 'submitted' && !truth && !lab
  useEffect(() => { if (needsTruth) loadTruth().catch(() => {}) }, [needsTruth, loadTruth])
  return <div className="wb-scroll h-full p-3 sm:p-4">
    <div className="mx-auto max-w-4xl">
      <h2 className="text-base font-bold">{t('Investigation report')}</h2>
      <p className="wb-note mt-1">{t(TRAINING_NOTICE)}</p>
      <p className="wb-note mt-1">{t('Write for a reader who was not there. The export adds the evidence register, clock settings, timeline, assessed statements, findings, notes and custody log from your work.')}</p>
      <div className="mt-4 space-y-4">{manifest.reportSections.map(section => <label key={section.id} className="wb-field"><span className="text-[13px] font-semibold text-[color:var(--wb-text)]">{tc(section.title)}</span><span>{tc(section.prompt)}</span><textarea className="wb-input !h-28 py-2" value={work.report[section.id] ?? ''} onChange={event => setReport(section.id, event.target.value)} /></label>)}</div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="wb-button" onClick={() => setPreview(!preview)} aria-expanded={preview}>{preview ? t('Hide preview') : t('Preview report')}</button>
        <button type="button" className="wb-button" onClick={() => downloadText(markdown(), `${manifest.id}-report.md`, 'text/markdown;charset=utf-8')}>{t('Export report (Markdown)')}</button>
        <button type="button" className="wb-button" onClick={() => downloadJson({ manifest: evidenceManifest(manifest, work, derived), work }, `${manifest.id}-case-file.json`)}>{t('Export case file (JSON)')}</button>
      </div>
      {preview && <pre className="wb-pre mt-3 !max-h-[32rem] !whitespace-pre-wrap" tabIndex={0}>{markdown()}</pre>}
      {!lab && <div className="wb-card mt-6">
        <h3>{t('Submit the investigation')}</h3>
        <p className="wb-note mt-1">{t('Submitting scores the case and shows the reference solution. You can continue afterwards, but the first attempt is where you learn most.')}</p>
        {unanswered > 0 && <p className="wb-note mt-1">{t('{count} questions or statements have no answer yet.', { count: unanswered })}</p>}
        <div className="mt-3 flex flex-wrap gap-2"><button type="button" className="wb-button is-primary" onClick={send}>{work.status === 'submitted' ? t('Score again') : t('Submit for scoring')}</button>{work.status === 'submitted' && <button type="button" className="wb-button" onClick={reopen}>{t('Hide the solution and continue')}</button>}</div>
        <Problem>{error}</Problem>
      </div>}
      {work.status === 'submitted' && work.result && <ScoreCard result={work.result} truth={truth} />}
    </div>
  </div>
}
