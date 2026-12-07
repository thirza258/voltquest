import { useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '../../i18n/index.jsx'
import { analyzeConfig } from '../../engine/labeling/config.js'
import { PRESET_IDS, presetFor } from '../../engine/labeling/presets.js'
import { createIdGenerator, validateResults } from '../../engine/labeling/results.js'
import { localFilesUrl, parseTasks } from '../../engine/labeling/tasks.js'
import { downloadJson } from '../../lib/download.js'
import { readJson, writeJson } from '../../lib/storage.js'
import { Button, Modal } from '../../ui/index.js'
import { useUnsavedBenchWork } from '../sandbox/benchGuard.js'
import { initialDraft, learnerAnnotation, LEARNER } from './draft.js'
import { createProject, MAX_NOTEBOOK_BYTES, parseImport, STORAGE_PREFIX, validateProject } from './project.js'
import StudioInterface from './StudioInterface.jsx'
import { EventLog, ExportPanel, ModelPanel, QualityPanel } from './StudioPanels.jsx'

const panelClass = 'min-w-0 rounded-lg border border-line bg-white p-4 sm:p-5'
const fieldClass = 'w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs leading-5 focus:outline-none focus:ring-2 focus:ring-brand-500'
const TABS = [['result', 'Result JSON'], ['export', 'Export'], ['quality', 'Quality'], ['model', 'Model'], ['events', 'Event log']]
const tasksText = tasks => JSON.stringify(tasks, null, 2)

/**
 * The labeling practice studio: a teaching subset of a Label Studio project in the browser —
 * configuration, tasks, labeling, Label Studio-format results, exports, quality checks, a small
 * text model and webhook-shaped events. Nothing is sent anywhere; real work uses local Label Studio.
 */
export default function LabelingStudio({ initialLesson, free = false, titles = {} }) {
  const { t } = useI18n()
  const [project, setProject] = useState(() => createProject(initialLesson))
  const preset = useMemo(() => presetFor(project.lesson, project.variant ?? undefined), [project.lesson, project.variant])
  const [configText, setConfigText] = useState(project.config)
  const [taskText, setTaskText] = useState(() => preset.draftTasks ?? tasksText(project.tasks))
  const [index, setIndex] = useState(0), [draft, setDraft] = useState(() => initialDraft(project.tasks[0]))
  const [active, setActive] = useState({}), [problems, setProblems] = useState([]), [findings, setFindings] = useState([])
  const [tab, setTab] = useState(preset.panel === 'result' ? 'result' : preset.panel), [events, setEvents] = useState([])
  const [prelabel, setPrelabel] = useState(false), [notice, setNotice] = useState(''), [dirty, setDirty] = useState(false)
  const [pending, setPending] = useState(null), [helper, setHelper] = useState({ root: '/label-studio/files', file: '/label-studio/files/voltquest/scenes/scene-01.svg' })
  const ids = useRef(createIdGenerator(Date.now() % 100000 + 7)), started = useRef(Date.now()), seq = useRef(0), fileInput = useRef(null)
  const newId = () => ids.current()
  const report = useMemo(() => analyzeConfig(project.config), [project.config])
  const task = project.tasks[index] ?? null
  useUnsavedBenchWork(free && dirty, 'Labeling notebook')

  useEffect(() => { started.current = Date.now(); setProblems([]) }, [index, project.lesson])

  function change(values) { setProject(current => ({ ...current, ...values })); setDirty(true) }
  function open(nextIndex, tasks = project.tasks, usePredictions = prelabel) {
    const bounded = Math.max(0, Math.min(nextIndex, Math.max(0, tasks.length - 1)))
    setIndex(bounded); setDraft(initialDraft(tasks[bounded], usePredictions)); setProblems([])
  }
  function log(action, payload) {
    setEvents(current => [{ seq: ++seq.current, payload: { action, ...payload, project: { id: 1, title: titles[project.lesson] ?? project.lesson, label_config: project.config } } }, ...current].slice(0, 30))
  }
  function checkConfig() {
    const next = analyzeConfig(configText)
    change({ config: configText })
    setActive({})
    setNotice(next.ok ? (next.warnings.length ? 'Label Studio would save this configuration, but read the warnings.' : 'Configuration accepted.') : 'Label Studio would reject this configuration. Fix the errors listed below.')
    if (next.ok && task) setDraft(initialDraft(task, prelabel))
  }
  function loadTasks() {
    const result = parseTasks(taskText, report.ok ? report : null)
    setFindings(result.findings)
    if (!result.tasks) { setNotice('Tasks were not loaded. Fix the error below.'); return }
    change({ tasks: result.tasks })
    open(0, result.tasks)
    setNotice(result.tasks.length ? 'Tasks loaded.' : 'The task list is empty.')
    log('TASKS_CREATED', { tasks: result.tasks.map(item => ({ id: item.id, data: item.data })) })
  }
  function store(annotation, action) {
    const tasks = project.tasks.map(item => item.id === task.id ? { ...item, annotations: [...item.annotations.filter(other => other.id !== annotation.id), annotation] } : item)
    change({ tasks })
    log(action, { annotation: { ...annotation, task: task.id, prediction: task.predictions.at(-1) ?? {} } })
    const next = tasks.findIndex((item, i) => i > index && !learnerAnnotation(item))
    open(next >= 0 ? next : index, tasks)
  }
  function submit() {
    const found = validateResults(report, task, draft)
    if (found.length) { setProblems(found); return }
    const existing = learnerAnnotation(task), now = new Date().toISOString(), lead = Math.round((Date.now() - started.current) / 100) / 10
    const annotationId = existing?.id ?? Math.max(0, ...project.tasks.flatMap(item => item.annotations.map(other => other.id ?? 0))) + 1
    store(existing ? { ...existing, result: structuredClone(draft), was_cancelled: false, updated_at: now, lead_time: Math.round(((existing.lead_time ?? 0) + lead) * 10) / 10 }
      : { id: annotationId, completed_by: LEARNER, result: structuredClone(draft), was_cancelled: false, ground_truth: false, created_at: now, updated_at: now, lead_time: lead }, existing ? 'ANNOTATION_UPDATED' : 'ANNOTATION_CREATED')
  }
  function skip() {
    const existing = learnerAnnotation(task), now = new Date().toISOString()
    const annotationId = existing?.id ?? Math.max(0, ...project.tasks.flatMap(item => item.annotations.map(other => other.id ?? 0))) + 1
    store({ ...(existing ?? { id: annotationId, completed_by: LEARNER, ground_truth: false, created_at: now }), result: [], was_cancelled: true, updated_at: now, lead_time: existing?.lead_time ?? 0 }, 'ANNOTATION_UPDATED')
  }
  function replace(next) {
    const nextPreset = presetFor(next.lesson, next.variant ?? undefined)
    setProject(next); setConfigText(next.config); setTaskText(!next.tasks.length && nextPreset.draftTasks ? nextPreset.draftTasks : tasksText(next.tasks))
    setFindings([]); setActive({}); setEvents([]); setPending(null); setDirty(false); setIndex(0); setDraft(initialDraft(next.tasks[0], prelabel))
    setTab(nextPreset.panel)
  }
  function save() {
    try {
      if (!writeJson(STORAGE_PREFIX + project.lesson, validateProject(project))) throw new Error('Browser storage is unavailable. Export your notebook to keep it.')
      setDirty(false); setNotice('Labeling notebook saved in this browser.')
    } catch (failure) { setNotice(failure.message) }
  }
  function load() {
    try {
      const value = readJson(STORAGE_PREFIX + project.lesson)
      if (!value) throw new Error('No saved notebook was found for this course.')
      setPending({ project: validateProject(value, free ? undefined : initialLesson) })
    } catch (failure) { setNotice(failure.message) }
  }
  async function importFile(event) {
    const file = event.target.files?.[0]; event.target.value = ''
    if (!file) return
    try {
      if (file.size > MAX_NOTEBOOK_BYTES) throw new Error('Imports must fit within 1.5 MiB.')
      const result = parseImport(await file.text(), free ? undefined : initialLesson)
      setPending(result.kind === 'notebook' ? { project: result.project } : { project: { ...project, tasks: result.tasks }, tasksOnly: true })
    } catch (failure) { setNotice(failure.message) }
  }
  const learnerCount = project.tasks.filter(item => learnerAnnotation(item)).length
  const own = learnerAnnotation(task)

  return <div className="space-y-4" data-labeling-lesson={project.lesson}>
    <section className={panelClass} aria-label={t('Labeling practice studio')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="text-lg font-semibold">{t('Labeling practice studio')}</h3>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">{t('A teaching subset of a Label Studio project that runs in this browser: it renders common tags from your configuration, stores results in Label Studio JSON format and converts exports. It is not Label Studio, fetches no images or URLs, and sends nothing to a server.')}</p></div>
        <span className="text-xs text-slate-600">{t(dirty ? 'Unsaved changes' : 'Current notebook')}</span>
      </div>
      {free && <label className="mt-3 block max-w-xl text-sm">{t('Practice project')}<select className={`${fieldClass} mt-1 font-sans text-sm`} value={project.lesson} onChange={event => setPending({ project: createProject(event.target.value) })}>{PRESET_IDS.map(id => <option key={id} value={id}>{titles[id] ?? id}</option>)}</select></label>}
      {preset.variants.length > 1 && <label className="mt-3 block max-w-xl text-sm">{t('Sample project')}<select className={`${fieldClass} mt-1 font-sans text-sm`} value={project.variant ?? ''} onChange={event => setPending({ project: createProject(project.lesson, event.target.value) })}>{preset.variants.map(item => <option key={item.id} value={item.id}>{t(item.title)}</option>)}</select></label>}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div><label className="text-sm font-medium" htmlFor={`config-${project.lesson}`}>{t('Labeling configuration')}</label>
          <textarea id={`config-${project.lesson}`} className={`${fieldClass} mt-1`} rows={12} spellCheck={false} wrap="off" value={configText} onChange={event => { setConfigText(event.target.value); setDirty(true) }} />
          <Button className="mt-2" variant="secondary" onClick={checkConfig}>{t('Check configuration')}</Button></div>
        <details open={!project.tasks.length || Boolean(preset.draftTasks)}><summary className="cursor-pointer text-sm font-medium">{t('Task JSON ({count} tasks loaded)', { count: project.tasks.length })}</summary>
          <label className="sr-only" htmlFor={`tasks-${project.lesson}`}>{t('Task JSON')}</label>
          <textarea id={`tasks-${project.lesson}`} className={`${fieldClass} mt-1`} rows={12} spellCheck={false} wrap="off" value={taskText} onChange={event => { setTaskText(event.target.value); setDirty(true) }} />
          <Button className="mt-2" variant="secondary" onClick={loadTasks}>{t('Load tasks')}</Button></details>
      </div>
      <p role="status" className="mt-3 text-sm text-brand-700">{notice && t(notice)}</p>
      {(report.rejections.length > 0 || report.warnings.length > 0 || report.unsupported.length > 0) && <div className="mt-2 space-y-1 text-sm">
        {report.rejections.map(item => <p key={`r${item.message}`} className="text-rose-700">{t('Rejected')}{item.line ? ` (${t('line {line}', { line: item.line })})` : ''}: {item.message}</p>)}
        {report.warnings.map(item => <p key={`w${item.message}`} className="text-amber-800">{t('Warning')}{item.line ? ` (${t('line {line}', { line: item.line })})` : ''}: {item.message}</p>)}
        {report.unsupported.length > 0 && <p className="text-slate-600">{t('Valid tags not rendered in the studio: {tags}', { tags: report.unsupported.join(', ') })}</p>}
      </div>}
      {findings.map(item => <p key={item.message} className={`mt-1 text-sm ${item.level === 'error' ? 'text-rose-700' : 'text-amber-800'}`}>{item.message}</p>)}
      {preset.helper === 'local-files' && <details className="mt-3 text-sm"><summary className="cursor-pointer font-medium text-brand-700">{t('Local files path helper')}</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">{[['root', 'LABEL_STUDIO_LOCAL_FILES_DOCUMENT_ROOT'], ['file', 'Absolute file path on the Label Studio host']].map(([key, text]) => <label key={key} className="text-xs">{t(text)}<input className={`${fieldClass} mt-1`} value={helper[key]} onChange={event => setHelper(current => ({ ...current, [key]: event.target.value }))} /></label>)}</div>
        {(() => { const result = localFilesUrl(helper.root, helper.file); return <p className={`mt-2 font-mono text-xs ${result.ok ? 'text-brand-800' : 'text-rose-700'}`}>{result.ok ? `"image": "${result.url}"` : t(result.message)}</p> })()}
      </details>}
    </section>

    <section className={panelClass} aria-label={t('Labeling')}>
      {!report.ok ? <p className="text-sm text-slate-600">{t('Fix the configuration errors and select Check configuration to label.')}</p>
        : !task ? <p className="text-sm text-slate-600">{t('No tasks yet. Fix the Task JSON and select Load tasks.')}</p>
        : <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <p className="font-medium">{t('Task {n} of {total}', { n: index + 1, total: project.tasks.length })} · {t('id {id}', { id: task.id })}{task.data?.ref_id ? ` · ${task.data.ref_id}` : ''}{own ? ` · ${t(own.was_cancelled ? 'skipped' : 'submitted')}` : ''}</p>
            <div className="flex flex-wrap gap-2"><Button size="sm" variant="ghost" disabled={index === 0} onClick={() => open(index - 1)}>{t('Previous task')}</Button><Button size="sm" variant="ghost" disabled={index >= project.tasks.length - 1} onClick={() => open(index + 1)}>{t('Next task')}</Button></div>
          </div>
          {task.predictions.length > 0 && <p className="mb-2 text-xs text-slate-600">{t('Prediction {version} · score {score}', { version: task.predictions.at(-1).model_version || '—', score: task.predictions.at(-1).score ?? '—' })}</p>}
          <StudioInterface key={`${project.lesson}-${task.id}-${report.root ? project.config.length : 0}`} report={report} task={task} draft={draft} onDraft={setDraft} newId={newId} active={active} onActive={setActive} notice={setNotice} />
          {problems.length > 0 && <div role="alert" className="mt-3 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">{problems.map(problem => <p key={problem}>{problem}</p>)}</div>}
          <div className="mt-4 flex flex-wrap gap-2"><Button onClick={submit}>{t(own && !own.was_cancelled ? 'Update' : 'Submit')}</Button><Button variant="secondary" onClick={skip}>{t('Skip')}</Button><Button variant="ghost" onClick={() => setDraft(initialDraft(task, prelabel))}>{t('Reset annotation')}</Button></div>
          <p className="mt-2 text-xs text-slate-600">{t('Your annotations: {count} of {total} tasks', { count: learnerCount, total: project.tasks.length })}</p>
        </>}
    </section>

    <section className={panelClass} aria-label={t('Studio panels')}>
      <div role="tablist" aria-label={t('Studio panels')} className="mb-4 flex flex-wrap gap-2">{TABS.map(([id, text]) => <button key={id} role="tab" type="button" aria-selected={tab === id} onClick={() => setTab(id)}
        className={`rounded-md border px-3 py-1.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand-500 ${tab === id ? 'border-brand-600 bg-teal-50 text-brand-800' : 'border-slate-300 bg-white'}`}>{t(text)}</button>)}</div>
      <div role="tabpanel">
        {tab === 'result' && <pre className="max-h-96 overflow-auto rounded-md border border-line bg-slate-50 p-3 font-mono text-xs leading-5" tabIndex={0} aria-label={t('Result JSON')}>{JSON.stringify(draft, null, 2)}</pre>}
        {tab === 'export' && (report.ok ? <ExportPanel tasks={project.tasks} report={report} lesson={project.lesson} /> : <p className="text-sm text-slate-600">{t('Fix the configuration first.')}</p>)}
        {tab === 'quality' && (report.ok ? <QualityPanel tasks={project.tasks} report={report} /> : <p className="text-sm text-slate-600">{t('Fix the configuration first.')}</p>)}
        {tab === 'model' && (report.ok ? <ModelPanel tasks={project.tasks} report={report} newId={newId} prelabel={prelabel} onPrelabel={value => { setPrelabel(value); if (task && !learnerAnnotation(task)) setDraft(initialDraft(task, value)) }}
          onTasks={tasks => { change({ tasks }); setDraft(initialDraft(tasks[index], prelabel)) }} onOpenTask={id => { open(project.tasks.findIndex(item => item.id === id)); setNotice('Opened the selected task.') }} /> : <p className="text-sm text-slate-600">{t('Fix the configuration first.')}</p>)}
        {tab === 'events' && <EventLog events={events} onClear={() => setEvents([])} />}
      </div>
    </section>

    <section className={panelClass} aria-label={t('Labeling notebook')}>
      <h3 className="text-base font-semibold">{t('Labeling notebook')}</h3>
      <p className="mt-1 text-sm leading-6 text-slate-600">{t('Save the configuration, tasks with your annotations and notes in this browser, or export them. Import accepts a notebook or a Label Studio JSON export (tasks only).')}</p>
      <label className="mt-3 block text-sm">{t('Notes')}<textarea className={`${fieldClass} mt-1 font-sans text-sm`} rows={3} value={project.notes} onChange={event => change({ notes: event.target.value })} /></label>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={save}>{t('Save notebook')}</Button>
        <Button variant="secondary" onClick={load}>{t('Load saved notebook')}</Button>
        <Button variant="secondary" onClick={() => { try { downloadJson(validateProject(project), `${project.lesson}-notebook.json`) } catch (failure) { setNotice(failure.message) } }}>{t('Export notebook')}</Button>
        <Button variant="secondary" onClick={() => fileInput.current?.click()}>{t('Import notebook')}</Button>
        <Button variant="ghost" onClick={() => setPending({ project: createProject(project.lesson, project.variant ?? undefined) })}>{t('Restore example')}</Button>
      </div>
      <input ref={fileInput} type="file" accept=".json,application/json" className="sr-only" aria-label={t('Import labeling notebook file')} onChange={importFile} />
    </section>

    <Modal open={Boolean(pending)} onClose={() => setPending(null)} title={t(pending?.tasksOnly ? 'Replace the tasks?' : 'Replace the labeling notebook?')}
      description={t(pending?.tasksOnly ? 'This replaces every task and annotation with the imported ones and keeps your configuration.' : 'This replaces the configuration, tasks, annotations and notes. Save or export first to keep your current work.')}
      footer={<><Button variant="secondary" onClick={() => setPending(null)}>{t('Cancel')}</Button><Button onClick={() => { replace(pending.project); setNotice('Notebook replaced.') }}>{t('Replace')}</Button></>}>
      <p className="text-sm">{titles[pending?.project.lesson] ?? pending?.project.lesson} · {t('{count} tasks', { count: pending?.project.tasks.length ?? 0 })}</p>
    </Modal>
  </div>
}
