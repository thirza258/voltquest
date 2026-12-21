import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Eye, Play, RotateCcw, Square } from 'lucide-react'
import { useI18n } from '../../../i18n/index.jsx'
import { readJson, writeJson } from '../../../lib/storage.js'
import { downloadText } from '../../../lib/download.js'
import CodeEditor from '../../sandbox/ide/CodeEditor.jsx'
import { tokenizeC, tokenizeJavascript, tokenizePython } from '../../sandbox/ide/tokenizers.js'
import { lineDiff } from '../../sandbox/ide/lineDiff.js'
import { describe } from './harness.js'
import { explainError, runInWorker } from './runner.js'
import { ThemeToggle, useWorkbenchTheme } from '../../sandbox/ide/Workbench.jsx'
import '../../sandbox/ide/workbench.css'
import '../lab/crypto-lab.css'

export const DRAFTS_KEY = 'vq.crypto.code.v1'
const MODES = [
  { id: 'guided', label: 'Guided', source: 'starter', detail: 'Partly written code with TODOs and hints. Visible tests show expected values.' },
  { id: 'independent', label: 'Independent', source: 'template', detail: 'Only the function signature. Visible tests show expected values.' },
  { id: 'challenge', label: 'Challenge', source: 'template', detail: 'Visible tests plus hidden tests that report only pass or fail.' },
]
const TOKENIZE = { python: tokenizePython, c: tokenizeC }

let codeContent = null
/** Exercises and companions load only when a code section opens (content/cryptography-code.json). */
export function loadCode() {
  codeContent ??= import('@content/cryptography-code.json').then(module => module.default ?? module)
  return codeContent
}

function readDraft(courseId, mode) {
  const drafts = readJson(DRAFTS_KEY, {})
  return typeof drafts?.[courseId]?.[mode] === 'string' ? drafts[courseId][mode] : null
}
function writeDraft(courseId, mode, source) {
  const drafts = readJson(DRAFTS_KEY, {}) ?? {}
  writeJson(DRAFTS_KEY, { ...drafts, [courseId]: { ...(drafts[courseId] ?? {}), [mode]: source } })
}

function ResultsTable({ title, results, hidden }) {
  const { t } = useI18n()
  return <div className="cl-table-wrap" tabIndex={0} role="region" aria-label={t(title)}>
    <table className="cl-table">
      <caption>{t(title)}</caption>
      <thead><tr><th scope="col">{t('Test')}</th><th scope="col">{t('Result')}</th>{!hidden && <><th scope="col">{t('Expected')}</th><th scope="col">{t('Got')}</th></>}</tr></thead>
      <tbody>{results.map((item, index) => <tr key={index} className={item.passed ? '' : 'is-highlight'}>
        <td>{item.name}</td>
        <td style={{ color: item.passed ? 'var(--wb-success)' : 'var(--wb-danger)' }}>{t(item.passed ? 'Pass' : 'Fail')}</td>
        {!hidden && <><td>{describe(item.expect)}</td><td>{item.error ?? describe(item.actual)}</td></>}
      </tr>)}</tbody>
    </table>
  </div>
}

function Companion({ file }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  return <li className="cl-output">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span><strong className="cl-mono">{file.file}</strong> <span className="cl-hint">· {t(file.requires)}</span></span>
      <span className="flex gap-2">
        <button type="button" className="cl-button" aria-expanded={open} onClick={() => setOpen(value => !value)}><Eye size={14} aria-hidden="true" />{t(open ? 'Hide' : 'View')}</button>
        <button type="button" className="cl-button" onClick={() => downloadText(file.content, file.file)}><Download size={14} aria-hidden="true" />{t('Download')}</button>
      </span>
    </div>
    <p className="cl-hint cl-mono">{file.run}</p>
    {open && <div className="mt-2" style={{ height: 360 }}><CodeEditor label={file.file} value={file.content} tokenize={TOKENIZE[file.language]} readOnly onChange={() => {}} /></div>}
  </li>
}

/**
 * The course's implementation exercise (PRD §8): guided, independent and challenge modes, tests run in
 * a terminating worker, solution comparison, downloads, and the course's companion programs.
 */
export default function CodePlayground({ courseId, standalone = true }) {
  const [theme, toggleTheme] = useWorkbenchTheme()
  const body = <PlaygroundBody courseId={courseId} themeToggle={standalone ? <ThemeToggle theme={theme} onToggle={toggleTheme} /> : null} />
  return standalone ? <div className="wb-ide cl-embed" data-theme={theme}>{body}</div> : body
}

function PlaygroundBody({ courseId, themeToggle }) {
  const { t } = useI18n()
  const [content, setContent] = useState(null)
  const [error, setError] = useState('')
  const [mode, setMode] = useState('guided')
  const [sources, setSources] = useState({})
  const [report, setReport] = useState(null)
  const [running, setRunning] = useState(false)
  const [showSolution, setShowSolution] = useState(false)
  const cancel = useRef(null)

  useEffect(() => {
    let alive = true
    loadCode().then(data => alive && setContent(data), () => alive && setError('The exercises could not be loaded. Check your connection and reload the page.'))
    return () => { alive = false; cancel.current?.() }
  }, [])

  const exercise = content?.exercises?.[courseId]
  const companions = content?.companions?.[courseId] ?? []
  const modeInfo = MODES.find(item => item.id === mode)
  const source = sources[mode] ?? (exercise ? readDraft(courseId, mode) ?? exercise[modeInfo.source] : '')

  function edit(value) {
    setSources(current => ({ ...current, [mode]: value }))
    writeDraft(courseId, mode, value)
  }

  async function run() {
    if (!exercise || running) return
    setRunning(true); setReport(null)
    const visible = runInWorker({ source, entry: exercise.entry, tests: exercise.tests })
    cancel.current = visible.cancel
    try {
      const shown = await visible.promise
      let hidden = null
      if (mode === 'challenge' && shown.compiled) {
        const secret = runInWorker({ source, entry: exercise.entry, tests: exercise.hiddenTests, reveal: false })
        cancel.current = secret.cancel
        hidden = await secret.promise
      }
      setReport({ shown, hidden })
    } catch (failure) {
      setReport({ error: failure.message })
    } finally {
      cancel.current = null
      setRunning(false)
    }
  }

  function resetCode() {
    setSources(current => ({ ...current, [mode]: exercise[modeInfo.source] }))
    writeDraft(courseId, mode, exercise[modeInfo.source])
    setReport(null)
  }

  const diff = useMemo(() => (showSolution && exercise ? lineDiff(source, exercise.solution) : null), [showSolution, exercise, source])
  if (error) return <p className="cl-error" role="alert">{t(error)}</p>
  if (!content) return <p className="cl-hint" role="status">{t('Loading the exercise…')}</p>
  if (!exercise) return <p className="cl-hint">{t('This course has no code exercise.')}</p>

  const errorText = report?.error ?? (report?.shown && !report.shown.compiled ? report.shown.error : '')
  const allPassed = report?.shown?.compiled && report.shown.passed === report.shown.total && (!report.hidden || report.hidden.passed === report.hidden.total)
  return <div className="cl-lab" data-crypto-exercise={courseId}>
    <div className="cl-head"><h3>{t(exercise.title)}</h3><span className="flex items-center gap-2"><span className="cl-hint cl-mono">{exercise.async ? 'async ' : ''}{exercise.entry}()</span>{themeToggle}</span></div>
    <p className="cl-brief">{t(exercise.prompt)}</p>
    <div className="cl-tabs" role="tablist" aria-label={t('Implementation mode')}>{MODES.map(item => <button key={item.id} type="button" role="tab" aria-selected={mode === item.id} className="cl-tab" onClick={() => { setMode(item.id); setReport(null); setShowSolution(false) }}>{t(item.label)}</button>)}</div>
    <p className="cl-hint">{t(modeInfo.detail)}</p>
    <div style={{ height: 380 }}><CodeEditor label={t('Exercise source code')} value={source} tokenize={tokenizeJavascript} onChange={edit} /></div>
    <div className="cl-toolbar">
      {running
        ? <button type="button" className="cl-button" onClick={() => cancel.current?.()}><Square size={14} aria-hidden="true" />{t('Stop')}</button>
        : <button type="button" className="cl-button is-primary" onClick={run}><Play size={14} aria-hidden="true" />{t('Run tests')}</button>}
      <button type="button" className="cl-button" onClick={resetCode}><RotateCcw size={14} aria-hidden="true" />{t('Reset code')}</button>
      <button type="button" className="cl-button" aria-pressed={showSolution} onClick={() => setShowSolution(value => !value)}><Eye size={14} aria-hidden="true" />{t(showSolution ? 'Hide solution' : 'Compare with the solution')}</button>
      <button type="button" className="cl-button" onClick={() => downloadText(source, `${courseId}.js`, 'text/javascript;charset=utf-8')}><Download size={14} aria-hidden="true" />{t('Download source')}</button>
    </div>
    <p className="cl-status" role="status">{running ? t('Running in a separate worker…') : report?.shown?.compiled ? t('{passed} of {total} visible tests passed', { passed: report.shown.passed, total: report.shown.total }) + (report.hidden ? ` · ${t('{passed} of {total} hidden tests passed', { passed: report.hidden.passed, total: report.hidden.total })}` : '') : ''}</p>
    {errorText && <div className="cl-finding is-bad" role="alert"><strong>{errorText}</strong>{explainError(errorText) && <p>{t(explainError(errorText))}</p>}</div>}
    {allPassed && <div className="cl-finding is-good"><strong>{t('All tests pass.')}</strong><p>{t('Compare your code with the solution, then try the next mode. Production systems use maintained libraries rather than code like this.')}</p></div>}
    {report?.shown?.compiled && <ResultsTable title="Visible tests" results={report.shown.results} />}
    {report?.hidden && <ResultsTable title="Hidden tests" results={report.hidden.results.map((item, index) => ({ ...item, name: `${t('Hidden test')} ${index + 1}` }))} hidden />}
    {report?.shown?.results?.filter(item => item.error).slice(0, 1).map(item => explainError(item.error) && <p key="hint" className="cl-hint">{t(explainError(item.error))}</p>)}
    {report?.shown?.console?.lines?.length > 0 && <div><p className="cl-hint">{t('Console output')}</p><pre className="wb-pre cl-mono" tabIndex={0}>{report.shown.console.lines.map(line => line.line).join('\n')}{report.shown.console.truncated ? `\n${t('[output truncated]')}` : ''}</pre></div>}
    {mode === 'guided' && <details className="cl-trace"><summary>{t('Hints')}</summary><ol>{exercise.hints.map((hint, index) => <li key={index}>{t(hint)}</li>)}</ol></details>}
    {diff && <div className="cl-table-wrap" tabIndex={0} role="region" aria-label={t('Your code compared with the solution')}><pre className="cl-mono" style={{ padding: 8, fontSize: 12, lineHeight: 1.5 }}>{diff.map((row, index) => <span key={index} style={{ display: 'block', color: row.type === '+' ? 'var(--wb-success)' : row.type === '-' ? 'var(--wb-danger)' : 'var(--wb-muted)' }}>{row.type === ' ' ? '  ' : `${row.type} `}{row.text}</span>)}</pre><p className="cl-hint" style={{ padding: '0 8px 8px' }}>{t('Lines with + are in the solution only; lines with − are in your code only.')}</p></div>}
    <p className="cl-hint">{t('Your code runs in a separate worker in this tab with network and storage APIs removed, and is stopped after 4 seconds. Drafts are kept in this browser.')}</p>
    {companions.length > 0 && <div className="cl-lab"><h3>{t('Companion programs')}</h3><p className="cl-hint">{t('Production-oriented programs to run on your own machine. They check published test vectors and print PASS when everything matches.')}</p><ul className="cl-outputs">{companions.map(file => <Companion key={file.file} file={file} />)}</ul></div>}
  </div>
}
