import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Download, Eye, FlaskConical, Play, RotateCcw, Send, Square, XCircle } from 'lucide-react'
import { PYODIDE_URL, PYODIDE_VERSION } from 'virtual:vq-pyodide'
import { useI18n } from '../../../i18n/index.jsx'
import { downloadText } from '../../../lib/download.js'
import { readJson, writeJson } from '../../../lib/storage.js'
import CodeEditor from '../../sandbox/ide/CodeEditor.jsx'
import { ThemeToggle, useWorkbenchTheme } from '../../sandbox/ide/Workbench.jsx'
import { lineDiff } from '../../sandbox/ide/lineDiff.js'
import { tokenizePython } from '../../sandbox/ide/tokenizers.js'
import { COURSE_BY_ID, HUB, courseHref, pythonHref } from '../content.js'
import { Crumbs, LevelChip, linkClass, panelClass } from '../components.jsx'
import { CASE_BY_ID, packUrl } from '../lab/packs.js'
import { useOverlay } from '../overlay.js'
import { createEditorKeys } from './editorKeys.js'
import { savePythonResult } from './results.js'
import { loadMounts, runPython } from './runner.js'
import '../../sandbox/ide/workbench.css'
import '../lab/lab.css'
import './python.css'

export const DRAFTS_KEY = 'vq.forensics.python.drafts'
const readDraft = id => { const drafts = readJson(DRAFTS_KEY); return typeof drafts?.[id] === 'string' ? drafts[id] : null }
const saveDraft = (id, source) => writeJson(DRAFTS_KEY, { ...(readJson(DRAFTS_KEY) ?? {}), [id]: source })
const STAGES = { mount: 'Checking and copying the evidence…', load: 'Starting Python…', run: 'Running your code…' }

function Checks({ title, results, tc, secret = false }) {
  const { t } = useI18n()
  return <div className="mt-3"><h3 className="text-sm font-semibold">{t(title)}</h3><ul className="mt-2 space-y-2 text-sm">{results.map(item => <li key={item.name} className="flex items-start gap-2">
    {item.passed ? <CheckCircle2 size={16} aria-hidden="true" className="is-ok mt-0.5 shrink-0" /> : <XCircle size={16} aria-hidden="true" className="is-danger mt-0.5 shrink-0" />}
    <span className="min-w-0"><span className="sr-only">{t(item.passed ? 'Passed' : 'Failed')}: </span>{tc(item.name)}{!secret && item.message && <code className="fx-message">{item.message}</code>}</span>
  </li>)}</ul></div>
}

/** One exercise: the brief and evidence on the left, editor and results on the right. */
export default function PythonExercise({ exercise, harness }) {
  const { t } = useI18n(), tc = useOverlay('python', exercise.id)
  const [theme, toggleTheme] = useWorkbenchTheme()
  const [source, setSource] = useState(() => readDraft(exercise.id) ?? exercise.starter)
  const [stage, setStage] = useState(null)
  const [result, setResult] = useState(null)
  const [showSolution, setShowSolution] = useState(false)
  const active = useRef(null), heading = useRef(null)
  const keys = useMemo(() => createEditorKeys(), [])
  useEffect(() => { heading.current?.focus(); return () => active.current?.cancel() }, [exercise.id])
  const diff = useMemo(() => showSolution ? lineDiff(source, exercise.solution) : null, [showSolution, source, exercise.solution])
  const edit = value => { setSource(value); saveDraft(exercise.id, value) }

  async function start(mode) {
    if (stage) return
    let stopped = false
    active.current = { cancel: () => { stopped = true } }
    setResult(null); setStage('mount')
    try {
      const mounts = await loadMounts(exercise.mounts)
      if (stopped) throw new Error('Run stopped.')
      const run = runPython({ url: PYODIDE_URL, modules: { harness, work: source, tests: exercise.tests, hidden: exercise.hidden }, mounts, mode }, { onStage: setStage })
      active.current = run
      const done = await run.promise
      const passed = mode !== 'script' && !done.report.error && done.report.tests.every(item => item.passed)
      const hidden = Boolean(done.report.hidden?.length && done.report.hidden.every(item => item.passed))
      if (passed) savePythonResult(exercise.id, { passed, hidden })
      setResult({ ...done, mode, passed, hidden })
    } catch (error) { setResult({ failure: error.message }) } finally { active.current = null; setStage(null) }
  }
  const { report } = result ?? {}
  return <>
    <Crumbs items={[{ label: 'Digital forensics academy', to: HUB }, { label: 'Forensic Python lab', to: pythonHref() }, { label: exercise.title }]} />
    <header className="my-6"><p className="flex flex-wrap items-center gap-3 text-sm text-slate-600"><LevelChip level={exercise.level} />{t('{minutes} min', { minutes: exercise.minutes })}</p><h1 ref={heading} tabIndex={-1} className="mt-2 text-2xl font-semibold tracking-tight outline-none sm:text-3xl">{t(exercise.title)}</h1></header>
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className={`${panelClass} text-sm leading-6`}>
        {exercise.brief.map(text => <p key={text.slice(0, 40)} className="mb-3 text-ink-secondary">{tc(text)}</p>)}
        <h2 className="mt-5 text-base font-semibold">{t('Evidence in {folder}', { folder: '/evidence' })}</h2>
        <ul className="mt-2 space-y-3">{exercise.mounts.map(mount => <li key={mount.as}><code className="font-mono text-xs font-semibold">{mount.as}</code> <span className="text-xs text-slate-600">{t('{count} bytes', { count: mount.size })}</span><br /><span className="break-all font-mono text-[11px] leading-4 text-slate-600">SHA-256 {mount.sha256}</span></li>)}</ul>
        <p className="mt-3 text-xs leading-5 text-slate-600">{t('Your code receives read-only copies. The hash of each copy is checked before Python starts.')} {[...new Set(exercise.mounts.map(mount => mount.pack))].filter(id => CASE_BY_ID[id]).map(id => <a key={id} href={packUrl(id)} download={`${id}.zip`} className={`${linkClass} mr-3`}>{t('Evidence: {title}', { title: t(CASE_BY_ID[id].title) })}</a>)}</p>
        <h2 className="mt-5 text-base font-semibold">{t('What the checks look at')}</h2>
        <p className="mt-1 text-ink-secondary">{t('The visible checks show expected values. Submitting also runs hidden checks with damaged, empty or unusual input, which report only pass or fail.')}</p>
        <details className="mt-4 border-t border-line pt-3"><summary className="cursor-pointer rounded font-semibold text-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500">{t('Hints')}</summary><ol className="mt-2 list-decimal space-y-2 pl-5 text-ink-secondary">{exercise.hints.map(text => <li key={text}>{tc(text)}</li>)}</ol></details>
        <div className="mt-4 rounded-md border border-brand-200 bg-brand-50 p-3"><strong>{t('Limits of the method')}</strong><p className="mt-1 text-ink-secondary">{tc(exercise.limits)}</p></div>
        <p className="mt-4">{t('Belongs to')}: {exercise.courses.filter(id => COURSE_BY_ID[id]).map((id, index) => <span key={id}>{index ? ', ' : ''}<Link className={linkClass} to={courseHref(id)}>{t(COURSE_BY_ID[id].title)}</Link></span>)}</p>
      </div>
      <div className="wb-ide fx-python min-w-0" data-theme={theme}>
        <div className="flex flex-wrap items-center gap-2 border-b p-2" style={{ borderColor: 'var(--wb-border)' }}>
          {stage
            ? <button type="button" className="wb-button" onClick={() => active.current?.cancel()}><Square size={14} aria-hidden="true" />{t('Stop')}</button>
            : <><button type="button" className="wb-button is-primary" onClick={() => start('check')}><Play size={14} aria-hidden="true" />{t('Run checks')}</button>
              <button type="button" className="wb-button" onClick={() => start('script')}><FlaskConical size={14} aria-hidden="true" />{t('Run as script')}</button>
              <button type="button" className="wb-button" onClick={() => start('submit')}><Send size={14} aria-hidden="true" />{t('Submit')}</button></>}
          <span className="ml-auto flex items-center gap-1"><button type="button" className="wb-icon-button" title={t('Reset code')} aria-label={t('Reset code')} onClick={() => { edit(exercise.starter); setResult(null) }}><RotateCcw size={15} /></button><button type="button" className="wb-icon-button" title={t('Download source')} aria-label={t('Download source')} onClick={() => downloadText(source, `${exercise.id}.py`, 'text/x-python;charset=utf-8')}><Download size={15} /></button><ThemeToggle theme={theme} onToggle={toggleTheme} /></span>
        </div>
        <div className="fx-python-editor"><CodeEditor label={t('Python source code')} value={source} tokenize={tokenizePython} onChange={edit} onKeyDown={keys} describedBy="python-keys" /></div>
        <p id="python-keys" className="fx-python-keys">{t('Tab indents, Shift+Tab removes a level. Press Escape, then Tab, to leave the editor.')}</p>
        <div className="fx-python-output" aria-live="polite">
          {stage && <p role="status">{t(STAGES[stage])}</p>}
          {!stage && !result && <p className="fx-muted">{t('Run the checks to see what already works. CPython in the browser: Pyodide {version}.', { version: PYODIDE_VERSION })}</p>}
          {result?.failure && <p role="alert" className="is-danger">{result.failure}</p>}
          {report?.error && <pre role="alert" className="is-danger whitespace-pre-wrap break-words">{report.error}</pre>}
          {report && result.mode !== 'script' && !report.error && <>
            <p className={`font-semibold ${result.passed ? 'is-ok' : 'is-warn'}`} role="status">{t('{passed} of {total} visible checks passed', { passed: report.tests.filter(item => item.passed).length, total: report.tests.length })}{report.hidden && ` · ${t('{passed} of {total} hidden checks passed', { passed: report.hidden.filter(item => item.passed).length, total: report.hidden.length })}`}</p>
            {result.mode === 'submit' && !report.hidden && <p className="mt-1">{t('The hidden checks run once all visible checks pass.')}</p>}
            <Checks title="Visible checks" results={report.tests} tc={tc} />
            {report.hidden && <Checks title="Hidden checks" results={report.hidden} tc={tc} secret />}
          </>}
          {result?.output?.text && <div className="mt-3"><h3 className="text-sm font-semibold">{t('Program output')}</h3><pre className="mt-1 max-h-80 overflow-auto whitespace-pre font-mono text-xs leading-5" tabIndex={0}>{result.output.text}{result.output.cut ? `\n${t('[output truncated]')}` : ''}</pre></div>}
        </div>
      </div>
    </div>
    <section className={`${panelClass} mt-6`} aria-labelledby="solution-title"><h2 id="solution-title" className="text-lg font-semibold">{t('Reference solution')}</h2><p className="mt-1 text-sm leading-6 text-ink-secondary">{t('One tested way to solve it. Try your own version first: the comparison shows lines only you have (−) and lines only the solution has (+).')}</p>
      <button type="button" className={`${linkClass} mt-3 inline-flex items-center gap-1 text-sm`} aria-expanded={showSolution} onClick={() => setShowSolution(value => !value)}><Eye size={14} aria-hidden="true" />{t(showSolution ? 'Hide solution' : 'Compare with the solution')}</button>
      {diff && <pre className="mt-3 max-w-full overflow-x-auto rounded-md border border-line bg-slate-50 p-4 font-mono text-xs leading-5" tabIndex={0}>{diff.map((row, index) => <span key={index} className={`block ${row.type === '+' ? 'text-emerald-800' : row.type === '-' ? 'text-rose-800' : 'text-slate-600'}`}>{row.type === ' ' ? '  ' : `${row.type} `}{row.text}</span>)}</pre>}
    </section>
  </>
}
