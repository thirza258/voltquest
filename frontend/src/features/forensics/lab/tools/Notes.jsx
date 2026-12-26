import { useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { useI18n } from '../../../../i18n/index.jsx'
import { CLASSIFICATION_MEANING, CLASSIFICATIONS, CONFIDENCE, findingProblems } from '../../../../engine/forensics/findings.js'
import { useLab } from '../store.js'
import { RefLink } from '../parts.jsx'
import RefPicker from '../RefPicker.jsx'

const KINDS = [['observation', 'Observation'], ['hypothesis', 'Hypothesis'], ['question', 'Open question'], ['step', 'Procedure step']]
const EMPTY = { title: '', description: '', evidenceReferences: [], classification: '', confidence: '', methodology: '', limitations: [''] }

function FindingForm({ start, onDone }) {
  const { t } = useI18n()
  const saveFinding = useLab(state => state.saveFinding)
  const [draft, setDraft] = useState(start)
  const [shown, setShown] = useState(false)
  const problems = findingProblems(draft)
  const patch = value => setDraft({ ...draft, ...value })
  function save(event) { event.preventDefault(); setShown(true); if (!problems.length) { saveFinding({ ...draft, limitations: draft.limitations.map(item => item.trim()).filter(Boolean) }); onDone() } }
  return <form onSubmit={save} className="wb-card mt-3 space-y-3">
    <label className="wb-field">{t('Title')}<input value={draft.title} onChange={event => patch({ title: event.target.value })} /></label>
    <label className="wb-field">{t('What the evidence shows')}<textarea className="wb-input !h-20 py-2" value={draft.description} onChange={event => patch({ description: event.target.value })} /></label>
    <RefPicker refs={draft.evidenceReferences} onChange={evidenceReferences => patch({ evidenceReferences })} />
    <div className="flex flex-wrap gap-3">
      <label className="wb-field">{t('Classification')}<select value={draft.classification} onChange={event => patch({ classification: event.target.value })}><option value="">{t('Choose')}</option>{CLASSIFICATIONS.map(item => <option key={item} value={item}>{t(item)}</option>)}</select></label>
      <label className="wb-field">{t('Confidence')}<select value={draft.confidence} onChange={event => patch({ confidence: event.target.value })}><option value="">{t('Choose')}</option>{CONFIDENCE.map(item => <option key={item} value={item}>{t(item)}</option>)}</select></label>
    </div>
    {draft.classification && <p className="wb-note">{t(CLASSIFICATION_MEANING[draft.classification])}</p>}
    <label className="wb-field">{t('Method: tool, settings and steps')}<textarea className="wb-input !h-16 py-2" value={draft.methodology} onChange={event => patch({ methodology: event.target.value })} /></label>
    <label className="wb-field">{t('Limitations and alternative explanations')}<textarea className="wb-input !h-16 py-2" value={draft.limitations.join('\n')} onChange={event => patch({ limitations: event.target.value.split('\n') })} /></label>
    {shown && problems.length > 0 && <ul role="alert" className="wb-banner list-disc pl-6">{problems.map(item => <li key={item}>{t(item)}</li>)}</ul>}
    <div className="flex gap-2"><button type="submit" className="wb-button is-primary">{t('Save finding')}</button><button type="button" className="wb-button" onClick={onDone}>{t('Cancel')}</button></div>
  </form>
}

/** Investigation notes and findings. Both are the investigator's words and stay apart from evidence. */
export default function Notes() {
  const { t } = useI18n()
  const { notes, findings } = useLab(state => state.work)
  const { addNote, removeNote, removeFinding } = useLab.getState()
  const [kind, setKind] = useState('observation')
  const [text, setText] = useState('')
  const [refs, setRefs] = useState([])
  const [editing, setEditing] = useState(null)
  function add(event) { event.preventDefault(); if (text.trim().length < 3) return; addNote({ kind, text: text.trim(), ref: refs[0] ?? '' }); setText(''); setRefs([]) }
  return <div className="wb-scroll h-full p-3 sm:p-4">
    <div className="grid gap-6 xl:grid-cols-2">
      <section aria-labelledby="fx-notes">
        <h2 id="fx-notes" className="text-sm font-bold">{t('Investigation notes')}</h2>
        <p className="wb-note mt-1">{t('Write notes while you work: what you did, what you saw, what you now think and what could prove you wrong.')}</p>
        <form onSubmit={add} className="mt-3 space-y-2">
          <label className="wb-field max-w-xs">{t('Kind of note')}<select value={kind} onChange={event => setKind(event.target.value)}>{KINDS.map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}</select></label>
          <label className="wb-field">{t('Note')}<textarea className="wb-input !h-20 py-2" value={text} onChange={event => setText(event.target.value)} /></label>
          <RefPicker refs={refs} onChange={value => setRefs(value.slice(-1))} single />
          <button type="submit" className="wb-button is-primary" disabled={text.trim().length < 3}>{t('Add note')}</button>
        </form>
        <ul className="mt-4 space-y-2">{notes.map(note => <li key={note.id} className="fx-event"><div className="flex flex-wrap items-center gap-2"><span className="wb-chip">{t(KINDS.find(([id]) => id === note.kind)?.[1] ?? note.kind)}</span>{note.ref && <RefLink value={note.ref} />}<button type="button" className="wb-icon-button ml-auto" aria-label={t('Delete note')} title={t('Delete note')} onClick={() => removeNote(note.id)}><Trash2 size={13} /></button></div><p className="mt-1 whitespace-pre-wrap">{note.text}</p></li>)}</ul>
      </section>
      <section aria-labelledby="fx-findings">
        <div className="flex flex-wrap items-center gap-2"><h2 id="fx-findings" className="mr-auto text-sm font-bold">{t('Findings')}</h2><button type="button" className="wb-button" onClick={() => setEditing({ ...EMPTY })}>{t('New finding')}</button></div>
        <p className="wb-note mt-1">{t('A finding is a statement you can defend: it cites evidence, says how sure you are, how you got there and what it cannot show.')}</p>
        {editing && <FindingForm key={editing.id ?? 'new'} start={editing} onDone={() => setEditing(null)} />}
        <ul className="mt-4 space-y-3">{findings.map(item => <li key={item.id} className="wb-card">
          <div className="flex flex-wrap items-center gap-2"><h3 className="mr-auto">{item.title}</h3><span className="wb-chip is-accent">{t(item.classification)} · {t(item.confidence)}</span><button type="button" className="wb-icon-button" aria-label={t('Edit finding')} title={t('Edit finding')} onClick={() => setEditing({ ...item, limitations: item.limitations.length ? item.limitations : [''] })}><Pencil size={13} /></button><button type="button" className="wb-icon-button" aria-label={t('Delete finding')} title={t('Delete finding')} onClick={() => removeFinding(item.id)}><Trash2 size={13} /></button></div>
          <p className="mt-2 whitespace-pre-wrap">{item.description}</p>
          <p className="mt-2 flex flex-wrap gap-2">{item.evidenceReferences.map(ref => <RefLink key={ref} value={ref} />)}</p>
          {item.limitations.map(limit => <p key={limit} className="wb-note mt-1">{t('Limitation')}: {limit}</p>)}
        </li>)}</ul>
      </section>
    </div>
  </div>
}
