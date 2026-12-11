import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useI18n } from '../../i18n/index.jsx'
import { AppHeader } from '../workspace/AppHeader.jsx'
import SandboxBenchLayout from '../sandbox/SandboxBenchLayout.jsx'
import { Badge, Button } from '../../ui/index.js'
import { downloadJson } from '../../lib/download.js'
import { COMPONENT_LIST, COMPONENT_CATEGORIES, getComponent } from '../../engine/pcb/library.js'
import { addComponent, addSheet, mirrorComponent, rotateComponent, schematicBounds, sheetById, snapGrid } from '../../engine/pcb/schematic.js'
import { buildNetlist } from '../../engine/pcb/netlist.js'
import { runErc, ercSummary } from '../../engine/pcb/erc.js'
import { runDrc, drcSummary } from '../../engine/pcb/drc.js'
import { addZone, computeAirwires, rotatePlacement, setPlacementLayer, copperLayers, syncLayout } from '../../engine/pcb/layout.js'
import { addExperiment, checkpoint, createPcbProject, duplicateProject, exportPcbProject, importPcbProject, restoreCheckpoint, storeValidation } from '../../engine/pcb/project.js'
import { activePcbProjectId, deletePcbProject, listPcbProjects, loadPcbProject, nextLocalName, savePcbProject, setActivePcbProject } from './pcbStorage.js'
import SchematicCanvas from './SchematicCanvas.jsx'
import LayoutCanvas from './LayoutCanvas.jsx'
import SimulationPanel from './SimulationPanel.jsx'
import ValidationPanel from './ValidationPanel.jsx'
import ManufacturingPanel from './ManufacturingPanel.jsx'
import AssistantPanel from './AssistantPanel.jsx'
import PropertiesPanel from './PropertiesPanel.jsx'
import ProjectExplorer from './ProjectExplorer.jsx'
import EngineeringAssessment from '../engineering/EngineeringAssessment.jsx'
import { assessPcbLab } from '../../engine/engineering/assessment.js'

const Pcb3DView = lazy(() => import('./Pcb3DView.jsx'))
const clone = (value) => JSON.parse(JSON.stringify(value))

const TABS = [
  ['schematic', 'Schematic'],
  ['layout', 'PCB layout'],
  ['simulate', 'Simulation'],
  ['validate', 'Validation'],
  ['manufacture', 'Manufacture'],
  ['view3d', '3D preview'],
  ['assistant', 'Assistant'],
  ['assessment', 'Assessment'],
]

function loadInitial() {
  const id = activePcbProjectId()
  const stored = id ? loadPcbProject(id) : null
  return stored ?? createPcbProject({ name: nextLocalName(listPcbProjects()) })
}

export default function PcbStudioPage({ sandbox = false }) {
  const { t } = useI18n()
  const [searchParams] = useSearchParams()
  const courseParam = searchParams.get('course')
  const [project, setProject] = useState(loadInitial)
  const projectRef = useRef(project)
  const handledCourse = useRef(null)
  projectRef.current = project
  const [projects, setProjects] = useState(() => listPcbProjects())
  const [tab, setTab] = useState('schematic')
  const [selection, setSelection] = useState(null)
  const [schematicTool, setSchematicTool] = useState('select')
  const [layoutTool, setLayoutTool] = useState('select')
  const [labelName, setLabelName] = useState('')
  const [activeLayer, setActiveLayer] = useState('top')
  const [traceNet, setTraceNet] = useState('')
  const [traceWidth, setTraceWidth] = useState(0.25)
  const [undo, setUndo] = useState([])
  const [redo, setRedo] = useState([])
  const [erc, setErc] = useState(() => project.validation?.erc ?? [])
  const [drc, setDrc] = useState(() => project.validation?.drc ?? [])
  const [simulation, setSimulation] = useState(null)
  const [assessmentResult, setAssessmentResult] = useState(null)
  const [log, setLog] = useState([{ at: Date.now(), tone: 'info', text: 'PCB Engineering Studio ready. Autosave is local to this browser.' }])
  const [libraryQuery, setLibraryQuery] = useState('')
  const [paletteCategory, setPaletteCategory] = useState('All')
  const [saving, setSaving] = useState(false)
  const pendingSave = useRef(null)

  useEffect(() => {
    if (!courseParam || handledCourse.current === courseParam) return
    handledCourse.current = courseParam
    if (projectRef.current.courseId === courseParam) return
    const indexed = listPcbProjects().find((entry) => entry.courseId === courseParam)
    const existing = indexed ? loadPcbProject(indexed.id) : null
    const courseProject = existing ?? createPcbProject({ name: `PCB lab · ${courseParam}`.slice(0, 80), courseId: courseParam, starter: true })
    savePcbProject(courseProject)
    setProjects(listPcbProjects())
    setProject(courseProject)
    setActivePcbProject(courseProject.id)
    setSelection(null); setTab('schematic')
  }, [courseParam])

  const netlist = useMemo(() => {
    try { return buildNetlist(project.schematic) } catch (error) { return { nets: [], elements: [], warnings: [{ code: 'netlist_error', message: error.message }], errors: [], ground: null, pinNets: {} } }
  }, [project.schematic])
  const sheet = sheetById(project.schematic, project.schematic.activeSheetId) ?? project.schematic.sheets[0]
  const layers = copperLayers(project.layout)
  const validationCounts = useMemo(() => ({ erc: ercSummary(erc), drc: drcSummary(drc) }), [erc, drc])
  const stale = Boolean(project.validation?.checkedAt && project.updatedAt > project.validation.checkedAt)
  const ruleErrors = validationCounts.erc.errors + validationCounts.drc.errors

  useEffect(() => {
    if (traceNet && !netlist.nets.some((net) => net.name === traceNet)) setTraceNet(netlist.nets[0]?.name ?? '')
    if (!layers.includes(activeLayer)) setActiveLayer(layers[0])
  }, [netlist, layers, traceNet, activeLayer])

  const filteredComponents = useMemo(() => {
    const needle = libraryQuery.trim().toLowerCase()
    return COMPONENT_LIST.filter((component) => (paletteCategory === 'All' || component.category === paletteCategory)
      && (!needle || `${component.name} ${component.category} ${component.keywords.join(' ')}`.toLowerCase().includes(needle)))
  }, [libraryQuery, paletteCategory])

  function notify(text, tone = 'info') {
    setLog((current) => [...current.slice(-19), { at: Date.now(), tone, text }])
  }

  useEffect(() => {
    const handle = window.setTimeout(() => {
      setSaving(true)
      const ok = savePcbProject(projectRef.current)
      setProjects(listPcbProjects())
      setSaving(false)
      if (!ok) notify('Browser storage is unavailable. Export the project to keep your work.', 'error')
    }, 350)
    pendingSave.current = handle
    return () => window.clearTimeout(handle)
  }, [project])

  function commit(next, { history = true, touch = true } = {}) {
    if (!next) return
    if (history) {
      setUndo((current) => [...current.slice(-39), clone(projectRef.current)])
      setRedo([])
    }
    setProject({ ...next, updatedAt: touch ? new Date().toISOString() : (next.updatedAt ?? projectRef.current.updatedAt) })
    if (next.id) setActivePcbProject(next.id)
  }

  function onSchematicChange(schematic) {
    const current = projectRef.current
    let layout = current.layout
    try {
      const nextNetlist = buildNetlist(schematic)
      layout = syncLayout(current.layout, schematic, nextNetlist)
    } catch { /* validation will surface the structural error */ }
    commit({ ...current, schematic, layout })
    setSimulation(null); setAssessmentResult(null)
  }

  function onLayoutChange(layout) { commit({ ...projectRef.current, layout }); setAssessmentResult(null) }

  function updateMetadata(patch) {
    setProject((current) => ({ ...current, ...patch, updatedAt: new Date().toISOString() }))
    setAssessmentResult(null)
  }

  function openProject(id) {
    const loaded = loadPcbProject(id)
    if (!loaded) { notify('That project could not be opened; it may have been removed.', 'error'); return }
    setActivePcbProject(id); setProject(loaded); setSelection(null); setUndo([]); setRedo([])
    setErc(loaded.validation?.erc ?? []); setDrc(loaded.validation?.drc ?? [])
    setSimulation(null); setAssessmentResult(null); setTab('schematic')
  }

  function newProject() {
    const created = createPcbProject({ name: nextLocalName(projects) })
    savePcbProject(created); setProjects(listPcbProjects()); setProject(created); setActivePcbProject(created.id)
    setSelection(null); setUndo([]); setRedo([]); setErc([]); setDrc([]); setSimulation(null); setAssessmentResult(null); setTab('schematic')
    notify('New project created.')
  }

  function duplicate() {
    const copy = duplicateProject(projectRef.current)
    savePcbProject(copy); setProjects(listPcbProjects()); setProject(copy); setActivePcbProject(copy.id); setUndo([]); setRedo([])
    setSimulation(null); setAssessmentResult(null); notify('Project duplicated.')
  }

  function remove() {
    if (!window.confirm(t('Delete "{name}" from this browser? This cannot be undone.', { name: project.name }))) return
    deletePcbProject(project.id)
    const remaining = listPcbProjects()
    setProjects(remaining)
    if (remaining[0]) openProject(remaining[0].id)
    else newProject()
  }

  function exportProject() {
    const text = exportPcbProject(projectRef.current)
    downloadJson(JSON.parse(text), `${project.name.replace(/[^A-Za-z0-9._-]+/g, '-') || 'pcb-project'}.pcb.json`)
    notify('Project JSON exported.')
  }

  function importProject(text) {
    const imported = importPcbProject(text)
    const collision = projects.some((entry) => entry.id === imported.id)
    const next = collision ? { ...imported, id: `pcb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, name: `${imported.name} (imported)`.slice(0, 80) } : imported
    savePcbProject(next); setProjects(listPcbProjects()); setProject(next); setActivePcbProject(next.id); setTab('schematic'); setSelection(null)
    setErc(next.validation?.erc ?? []); setDrc(next.validation?.drc ?? [])
    setSimulation(null); setAssessmentResult(null); notify('Project imported and validated.')
  }

  function saveCheckpoint(label) {
    const next = checkpoint(projectRef.current, label)
    commit(next, { history: false })
    notify(`Checkpoint "${label}" saved.`)
  }

  function restore(id) {
    try {
      commit(restoreCheckpoint(projectRef.current, id), { history: true })
      setSimulation(null); setAssessmentResult(null)
      notify('Checkpoint restored. Review validation before exporting.')
    } catch (error) { notify(error.message, 'error') }
  }

  function runValidation(which = 'both') {
    const current = projectRef.current
    const currentNetlist = buildNetlist(current.schematic)
    const nextErc = which === 'drc' ? erc : runErc(current, currentNetlist)
    const nextDrc = which === 'erc' ? drc : runDrc(current, currentNetlist)
    setErc(nextErc); setDrc(nextDrc)
    commit(storeValidation(current, currentNetlist, nextErc, nextDrc), { history: false, touch: false })
    setAssessmentResult(null)
    notify(`${ercSummary(nextErc).errors} ERC errors · ${drcSummary(nextDrc).errors} DRC errors.`)
  }

  function locate(finding) {
    if (finding.category === 'DRC') {
      setTab('layout')
      if (finding.target?.kind === 'placement') setSelection({ kind: 'placement', id: finding.target.id })
      else if (finding.target?.kind === 'trace') setSelection({ kind: 'trace', id: finding.target.id })
      else if (finding.target?.kind === 'via') setSelection({ kind: 'via', id: finding.target.id })
      else setSelection(finding.target ? { kind: finding.target.kind, id: finding.target.id } : null)
    } else {
      setTab('schematic')
      const componentId = finding.target?.componentId ?? finding.target?.id?.split(':')[0]
      if (finding.target?.kind === 'pin' && componentId) setSelection({ kind: 'component', id: componentId, sheetId: sheet.id })
      else if (componentId) setSelection({ kind: 'component', id: componentId, sheetId: sheet.id })
      else setSelection(null)
    }
  }

  function addPart(type) {
    const bounds = schematicBounds(projectRef.current.schematic)
    const centerX = snapGrid((bounds.minX + bounds.maxX) / 2)
    const centerY = snapGrid((bounds.minY + bounds.maxY) / 2)
    try {
      const current = projectRef.current
      const result = addComponent(current.schematic, sheet.id, type, { x: centerX, y: centerY })
      onSchematicChange(result.schematic)
      setSelection({ kind: 'component', id: result.component.id, sheetId: sheet.id })
      setSchematicTool('select')
      notify(`${getComponent(type).name} added.`)
    } catch (error) { notify(error.message, 'error') }
  }

  function addNamedLabel() {
    if (!labelName.trim()) { notify('Type a net name before placing a label.', 'error'); return }
    setSchematicTool('label')
    notify('Click the schematic to place the label.')
  }

  function deleteSelection() {
    const current = projectRef.current
    if (!selection) return
    if (selection.kind === 'component') {
      const nextSchematic = { ...current.schematic, sheets: current.schematic.sheets.map((item) => item.id === selection.sheetId ? { ...item, components: item.components.filter((entry) => entry.id !== selection.id) } : item) }
      onSchematicChange(nextSchematic)
    } else if (selection.kind === 'wire') {
      onSchematicChange({ ...current.schematic, sheets: current.schematic.sheets.map((item) => item.id === selection.sheetId ? { ...item, wires: item.wires.filter((entry) => entry.id !== selection.id) } : item) })
    } else if (selection.kind === 'label') {
      onSchematicChange({ ...current.schematic, sheets: current.schematic.sheets.map((item) => item.id === selection.sheetId ? { ...item, labels: item.labels.filter((entry) => entry.id !== selection.id) } : item) })
    } else if (selection.kind === 'placement') {
      onLayoutChange({ ...current.layout, placements: current.layout.placements.filter((entry) => entry.id !== selection.id) })
    } else if (selection.kind === 'trace') {
      onLayoutChange({ ...current.layout, traces: current.layout.traces.filter((entry) => entry.id !== selection.id) })
    } else if (selection.kind === 'via') {
      onLayoutChange({ ...current.layout, vias: current.layout.vias.filter((entry) => entry.id !== selection.id) })
    }
    setSelection(null)
  }

  function addSheetTab() {
    const next = { ...projectRef.current, schematic: addSheet(projectRef.current.schematic) }
    commit(next)
    notify('Sheet added. Global labels and power symbols connect across sheets.')
  }

  useEffect(() => {
    const onKey = (event) => {
      const target = event.target
      if (target instanceof HTMLElement && (target.closest('input, textarea, select, button, [contenteditable="true"], .monaco-editor'))) return
      const mod = event.ctrlKey || event.metaKey
      if (mod && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redoAction(); else undoAction(); return }
      if (mod && event.key.toLowerCase() === 'y') { event.preventDefault(); redoAction(); return }
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteSelection(); return }
      if (event.key === 'Escape') { setSelection(null); setSchematicTool('select'); setLayoutTool('select'); return }
      if (!selection) return
      if (event.key.toLowerCase() === 'r') {
        event.preventDefault()
        if (selection.kind === 'component') onSchematicChange(rotateComponent(projectRef.current.schematic, selection.sheetId, selection.id))
        if (selection.kind === 'placement') onLayoutChange(rotatePlacement(projectRef.current.layout, selection.id))
      }
      if (event.key.toLowerCase() === 'm') {
        event.preventDefault()
        if (selection.kind === 'component') onSchematicChange(mirrorComponent(projectRef.current.schematic, selection.sheetId, selection.id))
        if (selection.kind === 'placement') onLayoutChange(setPlacementLayer(projectRef.current.layout, selection.id, projectRef.current.layout.placements.find((entry) => entry.id === selection.id)?.layer === 'top' ? 'bottom' : 'top'))
      }
      if (event.key === '1') setTab('schematic')
      if (event.key === '2') setTab('layout')
      if (event.key === '3') setTab('simulate')
      if (event.key === '4') setTab('validate')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }) // the handler closes over the current selection and project

  function undoAction() {
    if (!undo.length) return
    const previous = undo.at(-1)
    setRedo((redoStack) => [...redoStack, clone(projectRef.current)])
    setUndo((current) => current.slice(0, -1))
    setProject(previous); setSelection(null); setSimulation(null); setAssessmentResult(null)
  }
  function redoAction() {
    if (!redo.length) return
    const next = redo.at(-1)
    setUndo((undoStack) => [...undoStack, clone(projectRef.current)])
    setRedo((current) => current.slice(0, -1))
    setProject(next); setSelection(null); setSimulation(null); setAssessmentResult(null)
  }

  const selectedPlacement = selection?.kind === 'placement' ? project.layout.placements.find((entry) => entry.id === selection.id) : null

  const content = <main className="mx-auto max-w-[1600px] px-3 py-4 sm:px-5">
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-white p-2">
        <Link to="/courses" className="rounded px-2 py-1 text-xs font-semibold text-brand-700 underline">{t('All courses')}</Link>{project.courseId && <><span className="text-slate-300">/</span><Link to={`/pcb-engineering/${project.courseId}`} className="rounded px-2 py-1 text-xs font-semibold text-brand-700 underline">{t('Course lab')}</Link></>}
        <span className="text-slate-300">/</span>
        <input aria-label={t('Project name')} className="min-w-[8rem] flex-1 rounded border border-transparent px-2 py-1 text-sm font-semibold hover:border-line focus:border-brand-500 focus:outline-none" value={project.name} maxLength={80} onChange={(event) => updateMetadata({ name: event.target.value })} />
        <Badge tone={!project.validation?.checkedAt ? 'neutral' : ruleErrors ? 'danger' : 'success'}>{!project.validation?.checkedAt ? t('Not validated') : ruleErrors ? `${ruleErrors} ${t('validation errors')}` : t('Validated')}</Badge>
        {stale && <Badge tone="warning">{t('Changed since validation')}</Badge>}
        <span className="text-xs text-slate-500">{saving ? t('Saving…') : t('Saved in this browser')}</span>
        <div className="ml-auto flex flex-wrap gap-1"><Button size="sm" variant="secondary" onClick={undoAction} disabled={!undo.length}>{t('Undo')}</Button><Button size="sm" variant="secondary" onClick={redoAction} disabled={!redo.length}>{t('Redo')}</Button></div>
      </div>

      <div className="grid items-start gap-3 xl:grid-cols-[230px_minmax(0,1fr)_290px]">
        <aside className="min-w-0 space-y-3">
          <section className="rounded-lg border border-line bg-white p-3"><ProjectExplorer projects={projects} activeId={project.id} project={project} onOpen={openProject} onNew={newProject} onDuplicate={duplicate} onDelete={remove} onImport={importProject} onExport={exportProject} onCheckpoint={saveCheckpoint} onRestore={restore} /></section>
          {tab === 'schematic' && <section className="rounded-lg border border-line bg-white p-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Component library')}</h3>
            <input type="search" aria-label={t('Search components')} className="mt-2 w-full rounded border border-line p-1.5 text-xs" placeholder={t('Search parts')} value={libraryQuery} onChange={(event) => setLibraryQuery(event.target.value)} />
            <select aria-label={t('Component category')} className="mt-2 w-full rounded border border-line p-1.5 text-xs" value={paletteCategory} onChange={(event) => setPaletteCategory(event.target.value)}><option value="All">{t('All categories')}</option>{COMPONENT_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}</select>
            <ul className="mt-2 max-h-[26rem] space-y-1 overflow-y-auto">{filteredComponents.map((component) => <li key={component.type}><button type="button" className="w-full rounded border border-line px-2 py-1.5 text-left text-xs hover:border-brand-400 hover:bg-teal-50" onClick={() => addPart(component.type)}><span className="block font-medium">{component.name}</span><span className="text-[10px] text-slate-500">{component.category} · {component.footprints.length ? component.footprints[0] : t('no footprint')}</span></button></li>)}</ul>
            {!filteredComponents.length && <p className="mt-2 text-xs text-slate-600">{t('No parts match.')}</p>}
            <p className="mt-2 text-[11px] leading-5 text-slate-600">{t('Click a part to place it at the centre of the schematic. Every symbol carries pins, datasheet reference, footprints and a simulation model where supported.')}</p>
          </section>}
          {tab === 'layout' && <section className="rounded-lg border border-line bg-white p-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Routing')}</h3>
            <label className="mt-2 block text-xs">{t('Active copper layer')}<select className="mt-1 w-full rounded border border-line p-1.5 text-sm" value={activeLayer} onChange={(event) => setActiveLayer(event.target.value)}>{layers.map((layer) => <option key={layer} value={layer}>{t(layer === 'top' ? 'Top copper' : layer === 'bottom' ? 'Bottom copper' : layer)}</option>)}</select></label>
            <label className="mt-2 block text-xs">{t('Net')}<select className="mt-1 w-full rounded border border-line p-1.5 text-sm" value={traceNet} onChange={(event) => setTraceNet(event.target.value)}><option value="">{t('Choose a net')}</option>{netlist.nets.map((net) => <option key={net.name}>{net.name}</option>)}</select></label>
            <label className="mt-2 block text-xs">{t('Trace width (mm)')}<input type="number" min="0.05" max="5" step="0.05" className="mt-1 w-full rounded border border-line p-1.5 text-sm" value={traceWidth} onChange={(event) => setTraceWidth(Number(event.target.value))} /></label>
            <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant={layoutTool === 'trace' ? 'primary' : 'secondary'} onClick={() => { setLayoutTool('trace'); if (!traceNet && netlist.nets[0]) setTraceNet(netlist.nets[0].name) }}>{t('Route')}</Button><Button size="sm" variant={layoutTool === 'via' ? 'primary' : 'secondary'} onClick={() => setLayoutTool('via')}>{t('Via')}</Button>
              <Button size="sm" variant="secondary" onClick={() => { const ground = netlist.nets.find((net) => net.name === 'GND') ?? netlist.nets[0]; if (!ground) { notify('Add a ground net before creating a copper zone.', 'error'); return } onLayoutChange(addZone(project.layout, ground.name, activeLayer, project.layout.board.outline)) }}>{t('Ground zone')}</Button><Button size="sm" variant={layoutTool === 'select' ? 'primary' : 'secondary'} onClick={() => setLayoutTool('select')}>{t('Select')}</Button></div>
            <p className="mt-2 text-[11px] leading-5 text-slate-600">{t('Select a net, then click two or more points. Press Enter or double-click to finish. Airwires disappear as copper joins their pads.')}</p>
            <div className="mt-3 border-t border-line pt-2 text-[11px] text-slate-600"><p>{t('Airwires')}: {netlist.nets.length ? t('visible as dashed lines') : '—'}</p><p>{t('Unrouted nets')}: {(() => { try { return new Set(computeAirwires(project.layout, project.schematic, netlist).map((wire) => wire.net)).size } catch { return '—' } })()}</p></div>
          </section>}
        </aside>

        <section className="min-w-0 space-y-3">
          <div className="rounded-lg border border-line bg-white p-2">
            <div className="flex flex-wrap gap-1" role="tablist" aria-label={t('Studio views')}>{TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={`rounded-md px-2.5 py-1.5 text-xs font-medium ${tab === id ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`} onClick={() => setTab(id)}>{t(label)}{id === 'validate' && ruleErrors > 0 ? ` · ${ruleErrors}` : ''}</button>)}</div>
            {tab === 'schematic' && <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-line pt-2">
              <Button size="sm" variant={schematicTool === 'select' ? 'primary' : 'secondary'} onClick={() => setSchematicTool('select')}>{t('Select')}</Button>
              <Button size="sm" variant={schematicTool === 'wire' ? 'primary' : 'secondary'} onClick={() => { setSchematicTool('wire'); notify('Click to add wire points; Enter or double-click finishes.') }}>{t('Wire')}</Button>
              <Button size="sm" variant={schematicTool === 'junction' ? 'primary' : 'secondary'} onClick={() => setSchematicTool('junction')}>{t('Junction')}</Button>
              <input aria-label={t('Net label name')} className="w-28 rounded border border-line p-1.5 text-xs" placeholder={t('Net name')} value={labelName} maxLength={40} onChange={(event) => setLabelName(event.target.value)} />
              <Button size="sm" variant={schematicTool === 'label' ? 'primary' : 'secondary'} onClick={addNamedLabel}>{t('Label')}</Button>
              <span className="mx-1 h-5 border-l border-line" />
              <Button size="sm" variant="secondary" onClick={() => { if (selection?.kind === 'component') onSchematicChange(rotateComponent(project.schematic, selection.sheetId, selection.id)) }} disabled={selection?.kind !== 'component'}>{t('Rotate')}</Button>
              <Button size="sm" variant="secondary" onClick={() => { if (selection?.kind === 'component') onSchematicChange(mirrorComponent(project.schematic, selection.sheetId, selection.id)) }} disabled={selection?.kind !== 'component'}>{t('Mirror')}</Button>
              <Button size="sm" variant="danger" onClick={deleteSelection} disabled={!selection}>{t('Delete')}</Button>
              <div className="ml-auto flex flex-wrap items-center gap-1">{project.schematic.sheets.map((item) => <button key={item.id} type="button" className={`rounded border px-2 py-1 text-[11px] ${item.id === sheet.id ? 'border-brand-500 bg-teal-50 text-brand-800' : 'border-line text-slate-600'}`} onClick={() => commit({ ...project, schematic: { ...project.schematic, activeSheetId: item.id } }, { history: false })}>{item.name}</button>)}<Button size="sm" variant="secondary" onClick={addSheetTab}>{t('+ Sheet')}</Button></div>
            </div>}
            {tab === 'layout' && <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-line pt-2">
              <Button size="sm" variant={layoutTool === 'select' ? 'primary' : 'secondary'} onClick={() => setLayoutTool('select')}>{t('Select')}</Button>
              <Button size="sm" variant={layoutTool === 'trace' ? 'primary' : 'secondary'} onClick={() => setLayoutTool('trace')}>{t('Route')}</Button>
              <Button size="sm" variant={layoutTool === 'via' ? 'primary' : 'secondary'} onClick={() => setLayoutTool('via')}>{t('Via')}</Button>
              <Button size="sm" variant="secondary" onClick={() => { const ground = netlist.nets.find((net) => net.name === 'GND') ?? netlist.nets[0]; if (!ground) { notify('Add a ground net before creating a copper zone.', 'error'); return } onLayoutChange(addZone(project.layout, ground.name, activeLayer, project.layout.board.outline)) }}>{t('Ground zone')}</Button>
              <span className="mx-1 h-5 border-l border-line" />
              <Button size="sm" variant="secondary" onClick={() => selectedPlacement && onLayoutChange(rotatePlacement(project.layout, selectedPlacement.id))} disabled={!selectedPlacement}>{t('Rotate')}</Button>
              <Button size="sm" variant="secondary" onClick={() => selectedPlacement && onLayoutChange(setPlacementLayer(project.layout, selectedPlacement.id, selectedPlacement.layer === 'top' ? 'bottom' : 'top'))} disabled={!selectedPlacement}>{t('Flip')}</Button>
              <Button size="sm" variant="danger" onClick={deleteSelection} disabled={!selection}>{t('Delete')}</Button>
              <span className="ml-auto text-xs text-slate-500">{netlist.nets.length} {t('nets')} · {project.layout.traces.length} {t('traces')} · {project.layout.vias.length} {t('vias')}</span>
            </div>}
          </div>

          {tab === 'schematic' && <SchematicCanvas key={`${project.id}-${sheet.id}`} schematic={project.schematic} sheetId={sheet.id} selected={selection} onSelect={setSelection} onChange={onSchematicChange} tool={schematicTool} setTool={setSchematicTool} labelName={labelName} onNotice={notify} />}
          {tab === 'layout' && <LayoutCanvas project={project} netlist={netlist} selected={selection} onSelect={setSelection} onChange={onLayoutChange} tool={layoutTool} setTool={setLayoutTool} activeLayer={activeLayer} traceNet={traceNet} traceWidth={traceWidth} findings={drc} onLocate={locate} onNotice={notify} />}
          {tab === 'simulate' && <SimulationPanel project={project} netlist={netlist} onResult={setSimulation} onRecordExperiment={(experiment) => { commit(addExperiment(projectRef.current, experiment), { history: false, touch: false }); notify('Experiment saved.') }} />}
          {tab === 'validate' && <ValidationPanel erc={erc} drc={drc} summary={project.validation} onRun={runValidation} onLocate={locate} />}
          {tab === 'manufacture' && <ManufacturingPanel project={project} netlist={netlist} erc={erc} drc={drc} onChange={(next) => { commit(next, { history: false, touch: false }); setAssessmentResult(null) }} onNotice={notify} />}
          {tab === 'view3d' && <Suspense fallback={<p className="rounded border border-line bg-white p-4 text-sm text-slate-600">{t('Loading the 3D view…')}</p>}><Pcb3DView project={project} netlist={netlist} /></Suspense>}
          {tab === 'assessment' && <EngineeringAssessment label="PCB laboratory assessment" result={assessmentResult} onRun={() => setAssessmentResult(assessPcbLab({ project, netlist, erc, drc, simulation, requirements: { minParts: 3 } }))} />}
          {tab === 'assistant' && <AssistantPanel project={project} netlist={netlist} erc={erc} drc={drc} simulation={simulation} onChange={(next) => commit(next)} onRunAnalysis={(type) => { setTab('simulate'); notify(`Choose ${type.toUpperCase()} and run the analysis from the Simulation tab.`) }} onNotice={notify} />}
        </section>

        <aside className="min-w-0 space-y-3">
          <section className="rounded-lg border border-line bg-white p-3"><PropertiesPanel project={project} netlist={netlist} selection={selection} onSchematicChange={onSchematicChange} onLayoutChange={onLayoutChange} onSelect={setSelection} onNotice={notify} /></section>
          <section className="rounded-lg border border-line bg-white p-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Console')}</h3>
            <div className="mt-2 max-h-48 space-y-1 overflow-y-auto font-mono text-[11px] leading-5">
              {netlist.errors.map((error, index) => <p key={`e${index}`} className="text-rose-700">{error.message}</p>)}
              {netlist.warnings.map((warning, index) => <p key={`w${index}`} className="text-amber-800">{warning.message}</p>)}
              {log.slice().reverse().map((entry, index) => <p key={index} className={entry.tone === 'error' ? 'text-rose-700' : 'text-slate-600'}>{new Date(entry.at).toLocaleTimeString()} · {entry.text}</p>)}
            </div>
          </section>
          <section className="rounded-lg border border-line bg-white p-3 text-[11px] leading-5 text-slate-600">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Workspace status')}</h3>
            <label className="mt-2 block text-xs">{t('Project description')}<textarea className="mt-1 min-h-16 w-full rounded border border-line p-1.5 text-xs" value={project.description ?? ''} maxLength={1000} onChange={(event) => updateMetadata({ description: event.target.value })} placeholder={t('Describe the circuit, the design choices and the measured result.')} /></label><p className="mt-2">{t('Project')}: {project.id}</p>
            <p>{t('Schematic')}: {project.schematic.sheets.length} {t('sheet(s)')} · {project.schematic.sheets.reduce((sum, item) => sum + item.components.length, 0)} {t('parts')}</p>
            <p>{t('Board')}: {(project.layout.board.widthM * 1000).toFixed(1)} × {(project.layout.board.heightM * 1000).toFixed(1)} mm · {project.layout.board.layers} {t('layers')}</p>
            <p>{t('Experiments')}: {project.experiments?.length ?? 0} · {t('checkpoints')}: {project.history?.length ?? 0}</p>
            <p>{t('Last validation')}: {project.validation?.checkedAt ? new Date(project.validation.checkedAt).toLocaleString() : t('never')}</p>
            <p className="mt-2">{t('Shortcuts')}: 1–4 views · R rotate · M mirror/flip · Delete · Ctrl/⌘ Z undo · Shift+Ctrl/⌘ Z redo</p>
          </section>
          <p className="px-1 text-[11px] leading-5 text-slate-500">{t('Teaching solver: MNA DC, transient, AC, FFT, Monte Carlo, temperature and battery discharge. Not ngspice, not a fabrication or hardware certification.')}</p>
        </aside>
      </div>
  </main>
  if (sandbox) return <SandboxBenchLayout bench="pcb" variant="app" description={t('Schematic capture, simulation, PCB layout, ERC/DRC and manufacturing exports. Projects autosave in this browser.')} courseLink="/pcb-engineering" courseLinkLabel={t('All PCB courses')}>
    <div className="h-full overflow-y-auto">{content}</div>
  </SandboxBenchLayout>
  return <div className="min-h-screen bg-surface-page">
    <AppHeader center={<div className="flex min-w-0 items-center gap-2"><span className="truncate text-xs font-semibold sm:text-sm">{t('PCB Engineering Studio')}</span><Badge tone="brand">{t('Prototype')}</Badge></div>} />
    {content}
  </div>
}
