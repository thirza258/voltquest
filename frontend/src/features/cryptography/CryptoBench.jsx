import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronDown, ChevronUp, Download, Trash2, Upload } from 'lucide-react'
import { useI18n } from '../../i18n/index.jsx'
import { downloadJson } from '../../lib/download.js'
import SandboxBenchLayout from '../sandbox/SandboxBenchLayout.jsx'
import { useUnsavedBenchWork } from '../sandbox/benchGuard.js'
import { ThemeToggle, useWorkbenchTheme } from '../sandbox/ide/Workbench.jsx'
import { useLab } from './lab/useLab.js'
import { CompareView, ExplainPanel, LabelChips, LabToolbar, ParamsForm, ResultView } from './lab/LabParts.jsx'
import { STUDIOS, TOOLS, TOOL_BY_COURSE, TOOL_BY_ID } from './lab/registry.js'
import { MAX_NOTEBOOK, NOTEBOOK_KEY, clearNotebook, paramSummary, readNotebook } from './lab/experiments.js'
import { writeJson } from '../../lib/storage.js'
import { COURSE_BY_ID, courseHref } from './content.js'
import '../sandbox/ide/workbench.css'
import './bench.css'

const CodePlayground = lazy(() => import('./playground/CodePlayground.jsx'))
const PANES = [['code', 'Code'], ['console', 'Console'], ['notebook', 'Notebook']]

function Catalogue({ current, onSelect }) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const needle = query.trim().toLocaleLowerCase()
  const visible = TOOLS.filter(tool => !needle || [tool.title, t(tool.title), COURSE_BY_ID[tool.course]?.title ?? ''].join(' ').toLocaleLowerCase().includes(needle))
  return <nav className="cb-catalogue" aria-label={t('Algorithm catalogue')}>
    <label className="cl-field"><span>{t('Find a tool')}</span><input type="search" className="cl-input" value={query} onChange={event => setQuery(event.target.value)} /></label>
    {STUDIOS.map(studio => {
      const tools = visible.filter(tool => tool.studio === studio.id)
      if (!tools.length) return null
      return <section key={studio.id} className="cb-studio" aria-labelledby={`cb-studio-${studio.id}`}>
        <h2 id={`cb-studio-${studio.id}`}><span className="cl-mono">{studio.letter}</span> {t(studio.title)}</h2>
        <ul>{tools.map(tool => <li key={tool.id}><button type="button" className="cb-tool" aria-current={tool.id === current ? 'true' : undefined} onClick={() => onSelect(tool.id)}>{t(tool.title)}</button></li>)}</ul>
      </section>
    })}
    {!visible.length && <p className="cl-hint">{t('No tools match')}</p>}
  </nav>
}

function ToolPicker({ current, onSelect }) {
  const { t } = useI18n()
  return <label className="cl-field cb-picker"><span>{t('Tool')}</span>
    <select className="cl-input" value={current} onChange={event => onSelect(event.target.value)}>
      {STUDIOS.map(studio => <optgroup key={studio.id} label={`${studio.letter} · ${t(studio.title)}`}>{TOOLS.filter(tool => tool.studio === studio.id).map(tool => <option key={tool.id} value={tool.id}>{t(tool.title)}</option>)}</optgroup>)}
    </select>
  </label>
}

function ConsolePane({ log, onClear }) {
  const { t } = useI18n()
  return <div className="cb-pane">
    <div className="cb-pane-head"><p className="cl-hint">{t('Runs and errors in this visit. Secret values are never written here.')}</p><button type="button" className="cl-button" onClick={onClear} disabled={!log.length}>{t('Clear')}</button></div>
    <ol className="cb-log cl-mono" aria-live="polite">{log.map((entry, index) => <li key={index} className={entry.kind === 'error' ? 'is-error' : ''}><span className="cb-time">{entry.at}</span> {entry.text}</li>)}</ol>
    {!log.length && <p className="cl-hint">{t('Run a tool to see its log here.')}</p>}
  </div>
}

function NotebookPane({ version, onRestore, onChange }) {
  const { t } = useI18n()
  const fileRef = useRef(null)
  const [message, setMessage] = useState('')
  // `version` changes after each run so the list re-reads storage.
  const entries = useMemo(() => readNotebook(), [version]) // eslint-disable-line react-hooks/exhaustive-deps
  async function importFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const data = JSON.parse(await file.text())
      if (data?.format !== 'voltquest-cryptography-notebook' || !Array.isArray(data.entries)) throw new Error('This file is not a VoltQuest cryptography notebook.')
      const valid = data.entries.filter(entry => entry && TOOL_BY_ID[entry.tool] && entry.params && typeof entry.params === 'object').map(entry => ({ at: String(entry.at ?? ''), tool: entry.tool, params: entry.params, summary: String(entry.summary ?? '').slice(0, 500), labels: Array.isArray(entry.labels) ? entry.labels : undefined }))
      writeJson(NOTEBOOK_KEY, [...valid, ...readNotebook()].slice(0, MAX_NOTEBOOK))
      setMessage(t('Imported {count} notebook entries.', { count: valid.length }))
      onChange()
    } catch (error) {
      setMessage(t(error instanceof SyntaxError ? 'The file is not valid JSON.' : error.message))
    }
  }
  return <div className="cb-pane">
    <div className="cb-pane-head">
      <p className="cl-hint">{t('The last {count} runs in this browser: tool, settings and summary. Restore a run to repeat it.', { count: MAX_NOTEBOOK })}</p>
      <span className="flex flex-wrap gap-2">
        <button type="button" className="cl-button" disabled={!entries.length} onClick={() => downloadJson({ format: 'voltquest-cryptography-notebook', version: 1, exportedAt: new Date().toISOString(), notice: 'Settings and summaries only. Generated keys and secrets are never stored or exported.', entries }, 'cryptography-notebook.json')}><Download size={14} aria-hidden="true" />{t('Export')}</button>
        <button type="button" className="cl-button" onClick={() => fileRef.current?.click()}><Upload size={14} aria-hidden="true" />{t('Import')}</button>
        <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-label={t('Import a cryptography notebook JSON file')} onChange={importFile} />
        <button type="button" className="cl-button" disabled={!entries.length} onClick={() => { clearNotebook(); onChange(); setMessage(t('Notebook cleared.')) }}><Trash2 size={14} aria-hidden="true" />{t('Clear')}</button>
      </span>
    </div>
    <p className="cl-status" role="status">{message}</p>
    <ol className="cb-notebook">{entries.map((entry, index) => <li key={`${entry.at}-${index}`}>
      <div><strong>{t(TOOL_BY_ID[entry.tool]?.title ?? entry.tool)}</strong> <span className="cl-hint">{entry.at ? new Date(entry.at).toLocaleString() : ''}</span></div>
      <p>{entry.summary}</p>
      <p className="cl-hint cl-mono">{paramSummary(entry.params)}</p>
      {TOOL_BY_ID[entry.tool] && <button type="button" className="cl-link" onClick={() => onRestore(entry)}>{t('Restore these settings')}</button>}
    </li>)}</ol>
    {!entries.length && <p className="cl-hint">{t('No runs recorded yet.')}</p>}
  </div>
}

function Workbench({ toolId, preset, courseId, onSelect, pendingRestore, clearRestore }) {
  const { t } = useI18n()
  const [theme, toggleTheme] = useWorkbenchTheme()
  const [pane, setPane] = useState('console')
  const [paneOpen, setPaneOpen] = useState(true)
  const [log, setLog] = useState([])
  const [version, setVersion] = useState(0)
  const append = useCallback(entry => setLog(current => [...current.slice(-199), { ...entry, at: new Date().toLocaleTimeString() }]), [])
  const onRun = useCallback(({ tool, result, action }) => {
    append({ kind: 'run', text: `${tool.id}${action ? ` · ${action}` : ''} → ${result.summary}` })
    setVersion(value => value + 1)
  }, [append])
  const lab = useLab({ toolId, preset, onRun })
  const meta = TOOL_BY_ID[toolId]
  useUnsavedBenchWork(lab.dirty, 'Cryptography experiment')
  useEffect(() => { if (lab.runError) append({ kind: 'error', text: `${toolId}: ${lab.runError}` }) }, [lab.runError, toolId, append])
  useEffect(() => {
    if (pendingRestore && lab.tool && pendingRestore.tool === lab.tool.id) { lab.applyParams(pendingRestore.params); lab.setMessage('Restored the settings from the notebook.'); clearRestore() }
  }, [pendingRestore, lab, clearRestore])
  const course = COURSE_BY_ID[courseId ?? meta.course]
  return <div className="wb-ide cb-root" data-theme={theme} data-crypto-bench={toolId}>
    <div className="cb-main">
      <Catalogue current={toolId} onSelect={onSelect} />
      <section className="cb-center" aria-labelledby="cb-tool-title">
        <ToolPicker current={toolId} onSelect={onSelect} />
        <div className="cl-head">
          <div><p className="cl-hint">{t(STUDIOS.find(studio => studio.id === meta.studio).title)}</p><h2 id="cb-tool-title">{t(meta.title)}</h2></div>
          <div className="flex items-center gap-2"><LabelChips labels={meta.labels} /><ThemeToggle theme={theme} onToggle={toggleTheme} /></div>
        </div>
        {lab.tool?.summary && <p className="cl-brief">{t(lab.tool.summary)}</p>}
        {lab.loadError ? <p className="cl-error" role="alert">{t(lab.loadError)}</p> : !lab.tool ? <p className="cl-hint" role="status">{t('Loading the lab…')}</p> : <>
          <ParamsForm lab={lab} />
          <LabToolbar lab={lab} />
          {lab.pinned ? <CompareView lab={lab} /> : <ResultView lab={lab} />}
        </>}
        {course && <p className="cl-hint">{t('Course')}: <a className="cl-link" href={courseHref(course.id)} target="_blank" rel="noopener noreferrer">{t(course.title)}</a></p>}
      </section>
      <aside className="cb-explain" data-open={lab.explain ? 'true' : 'false'} aria-label={t('Explanation')}>
        <ExplainPanel lab={lab} />
      </aside>
    </div>
    <section className="cb-bottom" data-open={paneOpen ? 'true' : 'false'} aria-label={t('Code, console and notebook')}>
      <div className="cb-tabs" role="tablist" aria-label={t('Bottom panel')}>
        {PANES.map(([id, label]) => <button key={id} type="button" role="tab" id={`cb-tab-${id}`} aria-controls={`cb-pane-${id}`} aria-selected={pane === id} className="cl-tab" onClick={() => { setPane(id); setPaneOpen(true) }}>{t(label)}</button>)}
        <button type="button" className="wb-icon-button cb-collapse" aria-expanded={paneOpen} aria-label={t(paneOpen ? 'Collapse the bottom panel' : 'Expand the bottom panel')} onClick={() => setPaneOpen(value => !value)}>{paneOpen ? <ChevronDown size={15} /> : <ChevronUp size={15} />}</button>
      </div>
      {paneOpen && <div className="cb-pane-body">
        <div role="tabpanel" id="cb-pane-code" aria-labelledby="cb-tab-code" hidden={pane !== 'code'}>{pane === 'code' && <Suspense fallback={<p className="cl-hint" role="status">{t('Loading the exercise…')}</p>}><CodePlayground key={course?.id} courseId={course?.id} standalone={false} /></Suspense>}</div>
        <div role="tabpanel" id="cb-pane-console" aria-labelledby="cb-tab-console" hidden={pane !== 'console'}><ConsolePane log={log} onClear={() => setLog([])} /></div>
        <div role="tabpanel" id="cb-pane-notebook" aria-labelledby="cb-tab-notebook" hidden={pane !== 'notebook'}><NotebookPane version={version} onChange={() => setVersion(value => value + 1)} onRestore={entry => (entry.tool === toolId ? (lab.applyParams(entry.params), lab.setMessage('Restored the settings from the notebook.')) : onSelect(entry.tool, entry))} /></div>
      </div>}
    </section>
  </div>
}

/** /sandbox?bench=cryptography[&lesson=<courseId>|&tool=<toolId>] — the cryptography laboratory (PRD §7). */
export default function CryptoBench() {
  const { t, locale } = useI18n()
  const [search, setSearch] = useSearchParams()
  const [restore, setRestore] = useState(null)
  const lessonId = search.get('lesson')
  const course = lessonId ? COURSE_BY_ID[lessonId] : null
  const requestedTool = search.get('tool')
  const toolId = TOOL_BY_ID[requestedTool] ? requestedTool : course ? course.lab.tool : TOOLS[0].id
  const preset = course && course.lab.tool === toolId ? course.lab.preset : null
  const select = useCallback((id, entry = null) => {
    const params = new URLSearchParams(search)
    params.set('tool', id)
    if (course && TOOL_BY_COURSE[course.id]?.id !== id) params.delete('lesson')
    setSearch(params, { replace: true })
    setRestore(entry)
  }, [search, setSearch, course])
  const invalidLesson = lessonId && !course
  return <SandboxBenchLayout
    bench="cryptography"
    variant="app"
    description={t('Cryptography laboratory: eight studios with one lab per course. Change parameters, step through algorithms, compare runs, write code and keep a notebook. Everything runs in this tab; nothing you type is sent to a server.')}
    courseLink={course ? courseHref(course.id) : '/cryptography'}
    courseLinkLabel={t(course ? 'Back to the course' : 'Cryptography Engineering Academy')}
    localeNotice={locale !== 'en' ? t('Cryptography course narratives, questions and code are in English. Navigation, controls, course titles and summaries are translated.') : null}
  >
    {invalidLesson && <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900" role="alert">{t('That course was not found, so the laboratory opened its first tool.')}</p>}
    <Workbench key={`${toolId}:${preset ? course.id : ''}`} toolId={toolId} preset={preset} courseId={course?.id ?? null} onSelect={select} pendingRestore={restore} clearRestore={() => setRestore(null)} />
  </SandboxBenchLayout>
}
