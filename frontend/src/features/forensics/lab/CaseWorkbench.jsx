import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bookmark, ClipboardList, FileSearch, FolderTree, HelpCircle, ListChecks, X } from 'lucide-react'
import { useI18n } from '../../../i18n/index.jsx'
import { containerOf } from '../../../engine/forensics/refs.js'
import { ThemeToggle, useWorkbenchTheme } from '../../sandbox/ide/Workbench.jsx'
import { useElementWidth } from '../../sandbox/ide/useElementWidth.js'
import { Modal } from '../../../ui/index.js'
import { ContentText, useOverlay } from '../overlay.js'
import { ZONES, useDisplay } from './display.js'
import { useLab } from './store.js'
import { TOOL_LABELS } from './panels.js'
import { Loading, Problem } from './parts.jsx'
import Register from './tools/Register.jsx'
import Timeline from './tools/Timeline.jsx'
import HashTool from './tools/HashTool.jsx'
import Decode from './tools/Decode.jsx'
import Notes from './tools/Notes.jsx'
import Report from './tools/Report.jsx'
import ArtifactViewer from './viewers/ArtifactViewer.jsx'
import EvidenceTree from './side/EvidenceTree.jsx'
import CasePane from './side/CasePane.jsx'
import TasksPane from './side/TasksPane.jsx'
import BookmarksPane from './side/BookmarksPane.jsx'
import './lab.css'

const PANELS = [['register', Register], ['timeline', Timeline], ['hash', HashTool], ['decode', Decode], ['notes', Notes], ['report', Report]].map(([id, Tool]) => [id, TOOL_LABELS[id], Tool])
const SIDES = [['case', 'Case', ClipboardList, CasePane], ['evidence', 'Evidence', FolderTree, EvidenceTree], ['tasks', 'Questions', ListChecks, TasksPane], ['bookmarks', 'Bookmarks', Bookmark, BookmarksPane]]
const SHORTCUTS = [['Alt+1 … Alt+6', 'Open a tool: register, timeline, hash, decoder, notes, report'], ['Alt+Shift+1 … 4', 'Open a side view: case, evidence, questions, bookmarks'], ['Alt+W', 'Close the current artifact'], ['Alt+[ and Alt+]', 'Previous or next tab'], ['Alt+/', 'Show these shortcuts']]
const shortName = ref => containerOf(ref)?.split('/').pop() || ref

function Resizer() {
  const { t } = useI18n()
  const { sideWidth, update } = useDisplay()
  const start = useRef(null)
  return <div role="separator" aria-orientation="vertical" aria-label={t('Resize the side panel')} aria-valuemin={220} aria-valuemax={560} aria-valuenow={sideWidth} tabIndex={0} className="fx-resizer"
    onPointerDown={event => { start.current = { x: event.clientX, width: sideWidth }; event.currentTarget.setPointerCapture(event.pointerId) }}
    onPointerMove={event => { if (start.current) update({ sideWidth: start.current.width + event.clientX - start.current.x }) }}
    onPointerUp={() => { start.current = null }}
    onKeyDown={event => { const step = { ArrowLeft: -16, ArrowRight: 16 }[event.key]; if (step) { event.preventDefault(); update({ sideWidth: sideWidth + step }) } }} />
}

/** Measures the space the bench gets; below 900 px the panes become tabs. */
export default function CaseWorkbench({ onExit }) {
  const root = useRef(null)
  const narrow = useElementWidth(root) < 900
  return <div ref={root} className="h-full min-h-0"><Bench narrow={narrow} onExit={onExit} /></div>
}

/** The open investigation: side views, tool and artifact tabs, and a status bar. */
function Bench({ narrow, onExit }) {
  const { t } = useI18n()
  const { status, error, manifest, work, tabs, active, focus, side, evidence, storageFailed } = useLab()
  const { show, openRef, closeRef } = useLab.getState()
  const { offsetMinutes, advanced, sideWidth, update } = useDisplay()
  const [theme, toggleTheme] = useWorkbenchTheme()
  const [help, setHelp] = useState(false)
  const [mobile, setMobile] = useState('side')
  const tc = useOverlay('cases', manifest?.id)
  const setSide = id => { useLab.setState({ side: id }); setMobile('side') }

  useEffect(() => { if (active) setMobile('main') }, [active, focus])
  useEffect(() => {
    if (status !== 'ready') return undefined
    const onKey = event => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return
      const digit = /^Digit([1-9])$/.exec(event.code)?.[1], order = [...PANELS.map(([id]) => id), ...useLab.getState().tabs], at = order.indexOf(useLab.getState().active)
      const act = digit && event.shiftKey ? SIDES[digit - 1] && (() => setSide(SIDES[digit - 1][0])) : digit ? PANELS[digit - 1] && (() => show(PANELS[digit - 1][0]))
        : event.code === 'KeyW' ? at >= PANELS.length && (() => closeRef(order[at]))
          : event.code === 'BracketRight' || event.code === 'BracketLeft' ? () => { const next = order[(at + (event.code === 'BracketRight' ? 1 : -1) + order.length) % order.length]; if (PANELS.some(([id]) => id === next)) show(next); else openRef(next) }
            : event.code === 'Slash' ? () => setHelp(true) : null
      if (act) { event.preventDefault(); act() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [status, show, openRef, closeRef])

  if (status === 'error') return <div className="wb-ide" data-theme={theme}><div className="p-5"><Problem>{error}</Problem><button type="button" className="wb-button mt-3" onClick={onExit}>{t('Back to all cases')}</button></div></div>
  if (status !== 'ready') return <div className="wb-ide" data-theme={theme}><Loading /></div>

  const Tool = PANELS.find(([id]) => id === active)?.[2]
  const Side = SIDES.find(([id]) => id === side)?.[3] ?? CasePane
  const verified = evidence.filter(item => work.verifications[item.id]?.before?.match).length, clocks = manifest.clocks.length, set = manifest.clocks.filter(clock => work.clocks[clock.evidence]).length
  const sidePane = <div className={`wb-side ${narrow ? 'w-full border-r-0' : ''}`} style={narrow ? undefined : { width: sideWidth }}><div className="wb-side-title"><h2>{t(SIDES.find(([id]) => id === side)?.[1] ?? 'Case')}</h2></div><Side /></div>
  const mainPane = <div className="wb-main">
    <div className="wb-tabs" role="tablist" aria-label={t('Tools and open artifacts')}>
      {PANELS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={active === id} className="wb-tab" onClick={() => show(id)}>{t(label)}</button>)}
      {tabs.map(ref => <span key={ref} className="wb-tab-wrap"><button type="button" role="tab" aria-selected={active === ref} className="wb-tab" title={ref} onClick={() => openRef(ref)}><FileSearch size={12} aria-hidden="true" />{shortName(ref)}</button><button type="button" className="wb-icon-button" aria-label={t('Close {name}', { name: shortName(ref) })} onClick={() => closeRef(ref)}><X size={12} /></button></span>)}
    </div>
    <div className="min-h-0 flex-1">{Tool ? <Tool /> : <ArtifactViewer key={active} target={active} focus={focus} />}</div>
  </div>

  return <ContentText.Provider value={tc}><div className="wb-ide" data-theme={theme}>
    <div className="wb-titlebar">
      <button type="button" className="wb-button" onClick={onExit}>{t('All cases')}</button>
      <span className="wb-brand"><span className="wb-brand-mark"><FileSearch size={13} aria-hidden="true" /></span>{manifest.code} · {tc(manifest.title)}</span>
      <span className="wb-chip">{t(manifest.kind === 'lab' ? 'Guided lab' : 'Investigation')}</span>
      {work.status === 'submitted' && <span className={`wb-chip ${work.result?.passed ? 'is-success' : 'is-warning'}`}>{t('Score {total}', { total: work.result?.total ?? 0 })}</span>}
      <span className="ml-auto flex items-center gap-1">
        <label className="wb-chip cursor-pointer"><input type="checkbox" checked={advanced ?? manifest.level !== 'beginner'} onChange={event => update({ advanced: event.target.checked })} />{t('Advanced tools')}</label>
        <button type="button" className="wb-icon-button" aria-label={t('Keyboard shortcuts')} title={t('Keyboard shortcuts')} onClick={() => setHelp(true)}><HelpCircle size={15} /></button>
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
      </span>
    </div>
    {storageFailed && <p role="alert" className="wb-banner is-danger m-2">{t('This browser refused to store your work. Export the case file from the report before you leave.')}</p>}
    {narrow && <div className="wb-switch" role="tablist" aria-label={t('Workbench areas')}>{SIDES.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={mobile === 'side' && side === id} onClick={() => setSide(id)}>{t(label)}</button>)}<button type="button" role="tab" aria-selected={mobile === 'main'} onClick={() => setMobile('main')}>{t('Tools')}</button></div>}
    <div className="wb-body">
      {narrow ? mobile === 'side' ? sidePane : mainPane : <>
        <div className="wb-activity" role="toolbar" aria-orientation="vertical" aria-label={t('Side views')}>{SIDES.map(([id, label, Icon]) => <button key={id} type="button" aria-pressed={side === id} aria-label={t(label)} title={t(label)} onClick={() => setSide(id)}><Icon size={18} />{id === 'bookmarks' && work.bookmarks.length > 0 ? <span className="wb-count">{work.bookmarks.length}</span> : null}</button>)}</div>
        {sidePane}<Resizer />{mainPane}</>}
    </div>
    <div className="wb-status">
      <span className={verified === evidence.length ? 'is-ok' : 'is-warn'}>{t('{count} of {total} originals verified', { count: verified, total: evidence.length })}</span>
      {clocks > 0 && <span className={set === clocks ? 'is-ok' : 'is-warn'}>{t('{count} of {total} clocks set', { count: set, total: clocks })}</span>}
      <span>{t('Originals are read-only. You work on copies.')}</span>
      <span className="wb-status-right"><label className="flex items-center gap-1">{t('Show times in')}<select className="wb-select !h-6 !text-xs" value={offsetMinutes} onChange={event => update({ offsetMinutes: Number(event.target.value) })}>{ZONES.map(([minutes, label]) => <option key={minutes} value={minutes}>{label}</option>)}</select></label><span>{t('Analysed by the VoltQuest teaching engine in this tab')}</span><Link className="underline" to="/digital-forensics">{t('Academy')}</Link></span>
    </div>
    <Modal open={help} onClose={() => setHelp(false)} title={t('Keyboard shortcuts')}><dl className="space-y-2 text-sm">{SHORTCUTS.map(([keys, label]) => <div key={keys} className="flex flex-wrap justify-between gap-3"><dt className="font-mono">{keys}</dt><dd>{t(label)}</dd></div>)}</dl></Modal>
  </div></ContentText.Provider>
}
