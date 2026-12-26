import { useState } from 'react'
import { useI18n } from '../../../../i18n/index.jsx'
import { useContentText } from '../../overlay.js'
import { TOOLS, useLab } from '../store.js'
import { PANEL_LABELS } from '../panels.js'


/** Brief, questions, guide steps and hints. */
export default function CasePane() {
  const { t } = useI18n()
  const tc = useContentText()
  const { manifest, exercise, work } = useLab()
  const { showHint, openRef, show } = useLab.getState()
  const [step, setStep] = useState(0)
  const chosen = manifest.exercises?.find(item => item.id === exercise)
  const guide = manifest.guide.filter(item => !item.group || !exercise || item.group === exercise)
  const hints = manifest.hints ?? [], shown = Math.min(work.hintsShown ?? 0, hints.length)
  const current = guide[Math.min(step, guide.length - 1)]
  return <div className="wb-scroll space-y-4 px-3 pb-6">
    <div><p className="wb-note">{manifest.organization}</p><p className="wb-note mt-1">{tc(manifest.role)}</p></div>
    {chosen && <div className="wb-card"><h3>{tc(chosen.title)}</h3><p className="wb-note mt-1">{tc(chosen.goal)}</p></div>}
    {manifest.scenario.map(text => <p key={text.slice(0, 40)} className="leading-6">{tc(text)}</p>)}
    {!exercise && <section><h3 className="wb-section-title !px-0">{t('Questions to answer')}</h3><ol className="list-decimal space-y-1 pl-5">{manifest.questions.map(item => <li key={item}>{tc(item)}</li>)}</ol></section>}
    {current && <section aria-label={t('Investigation guide')}><h3 className="wb-section-title !px-0">{t('Investigation guide')}</h3>
      <div className="wb-card"><p className="wb-note">{t('Step {number} of {total}', { number: Math.min(step, guide.length - 1) + 1, total: guide.length })} · {t(PANEL_LABELS[current.panel])}</p><h4 className="mt-1 font-bold">{tc(current.title)}</h4><p className="mt-1 leading-6">{tc(current.text)}</p>
        <div className="mt-2 flex flex-wrap gap-2"><button type="button" className="wb-button" disabled={step === 0} onClick={() => setStep(step - 1)}>{t('Previous')}</button><button type="button" className="wb-button" disabled={step >= guide.length - 1} onClick={() => setStep(step + 1)}>{t('Next')}</button>{(current.ref || TOOLS.includes(current.panel)) && <button type="button" className="wb-button is-primary" onClick={() => current.ref && !TOOLS.includes(current.panel) ? openRef(current.ref, null, current.panel === 'tree' ? null : current.panel) : show(current.panel)}>{t('Go there')}</button>}</div></div></section>}
    {hints.length > 0 && <section><h3 className="wb-section-title !px-0">{t('Hints')}</h3><ul className="space-y-2">{hints.slice(0, shown).map(item => <li key={item} className="wb-banner">{tc(item)}</li>)}</ul>{shown < hints.length && <button type="button" className="wb-button mt-2" onClick={showHint}>{t('Show a hint ({count} left)', { count: hints.length - shown })}</button>}</section>}
    <p className="wb-note">{t('Synthetic data. All people, organisations and events are fictional.')} {manifest.license}</p>
  </div>
}
