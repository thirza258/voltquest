import { useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '../../i18n/index.jsx'
import { addTrace, addVia, boardBounds, boardPads, computeAirwires, placementBounds, movePlacement, snapLayout } from '../../engine/pcb/layout.js'
import { getFootprint } from '../../engine/pcb/library.js'

const MM = 1000
const LAYER_COLOUR = { top: '#b45309', bottom: '#1d4ed8', inner1: '#15803d', inner2: '#7e22ce' }

export default function LayoutCanvas({ project, netlist, selected, onSelect, onChange, tool, activeLayer, traceNet, traceWidth, findings = [], onLocate, onNotice }) {
  const { t } = useI18n()
  const svgRef = useRef(null)
  const drag = useRef(null)
  const [view, setView] = useState(() => fitView(project.layout))
  const [cursor, setCursor] = useState(null)
  const [draft, setDraft] = useState([])
  const [preview, setPreview] = useState(null)
  const layout = project.layout
  const bounds = boardBounds(layout)
  const pads = useMemo(() => boardPads(layout, project.schematic, netlist), [layout, project.schematic, netlist])
  const airwires = useMemo(() => computeAirwires(layout, project.schematic, netlist), [layout, project.schematic, netlist])
  const components = useMemo(() => new Map(project.schematic.sheets.flatMap((sheet) => sheet.components).map((component) => [component.id, component])), [project.schematic])

  useEffect(() => { setView(fitView(project.layout)) }, [project.id]) // eslint-disable-line react-hooks/exhaustive-deps

  function fitView(document) {
    const box = boardBounds(document)
    const pad = Math.max(0.006, Math.min(box.width, box.height) * 0.1)
    return { x: box.minX - pad, y: box.minY - pad, w: box.width + pad * 2, h: box.height + pad * 2 }
  }
  function zoom(factor) {
    setView((current) => {
      const w = Math.max(0.006, Math.min(2, current.w * factor)), h = Math.max(0.004, Math.min(2, current.h * factor))
      return { x: current.x + (current.w - w) / 2, y: current.y + (current.h - h) / 2, w, h }
    })
  }
  function point(event) {
    const svg = svgRef.current
    if (!svg) return { x: 0, y: 0 }
    const p = svg.createSVGPoint(); p.x = event.clientX; p.y = event.clientY
    return p.matrixTransform(svg.getScreenCTM().inverse())
  }
  function commitTrace(points) {
    if (points.length < 2) { setDraft([]); return }
    if (!traceNet) { onNotice?.(t('Choose a net before routing.'), 'error'); setDraft([]); return }
    try {
      const next = addTrace(layout, traceNet, activeLayer, points, traceWidth)
      onChange(next)
      onSelect({ kind: 'trace', id: next.traces.at(-1).id })
      onNotice?.(t('Trace added on {net}.', { net: traceNet }))
    } catch (error) { onNotice?.(error.message, 'error') }
    setDraft([]); setCursor(null)
  }
  function finishTrace() { if (draft.length >= 2) commitTrace(draft) }

  function onBackground(event) {
    if (event.button === 1 || (event.button === 0 && event.shiftKey)) {
      drag.current = { pan: true, x: event.clientX, y: event.clientY, view }
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }
    if (event.button !== 0) return
    const p = point(event)
    if (tool === 'trace') { setDraft((current) => [...current, { x: snapLayout(p.x), y: snapLayout(p.y) }]); return }
    if (tool === 'via') {
      try { const next = addVia(layout, p.x, p.y, traceNet || null, { diameterM: layout.rules.viaDiameterM, drillM: layout.rules.viaDrillM }); onChange(next); onSelect({ kind: 'via', id: next.vias.at(-1).id }); onNotice?.(t('Via added.')) } catch (error) { onNotice?.(error.message, 'error') }
      return
    }
    onSelect(null)
  }
  function onMove(event) {
    const p = point(event)
    setCursor({ x: p.x, y: p.y })
    if (drag.current?.pan) {
      const dx = (event.clientX - drag.current.x) * (drag.current.view.w / (svgRef.current?.clientWidth || 1))
      const dy = (event.clientY - drag.current.y) * (drag.current.view.h / (svgRef.current?.clientHeight || 1))
      setView({ ...drag.current.view, x: drag.current.view.x - dx, y: drag.current.view.y - dy })
      return
    }
    if (drag.current?.placement) {
      const movedX = snapLayout(drag.current.startX + p.x - drag.current.pointerX)
      const movedY = snapLayout(drag.current.startY + p.y - drag.current.pointerY)
      if (movedX !== drag.current.startX || movedY !== drag.current.startY) setPreview({ x: movedX, y: movedY })
    }
  }
  function release() {
    if (drag.current?.pan) { drag.current = null; return }
    const active = drag.current
    drag.current = null
    if (!active?.placement) return
    if (preview) { onChange(movePlacement(layout, active.placement, preview.x, preview.y)); onSelect({ kind: 'placement', id: active.placement }) }
    setPreview(null)
  }
  function startDrag(event, placement) {
    if (tool !== 'select' || event.button !== 0) return
    event.stopPropagation()
    onSelect({ kind: 'placement', id: placement.id })
    const p = point(event)
    drag.current = { placement: placement.id, pointerX: p.x, pointerY: p.y, startX: placement.x, startY: placement.y }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  function keyDown(event) {
    if (event.key === 'Enter' && tool === 'trace') finishTrace()
    if (event.key === 'Escape') { setDraft([]); setPreview(null) }
  }

  const w = view.w, h = view.h
  const gridStep = w > 1 ? 0.05 : w > 0.4 ? 0.02 : w > 0.15 ? 0.01 : 0.005
  const gridX = [], gridY = []
  for (let x = Math.floor(view.x / gridStep) * gridStep; x < view.x + w; x += gridStep) gridX.push(x)
  for (let y = Math.floor(view.y / gridStep) * gridStep; y < view.y + h; y += gridStep) gridY.push(y)
  const stroke = w / 1500

  return <div className="relative min-h-[460px] min-w-0 overflow-hidden rounded-lg border border-line bg-[#fbfdff]">
    <svg ref={svgRef} viewBox={`${view.x} ${view.y} ${w} ${h}`} className="block h-full min-h-[460px] w-full touch-none" role="application" aria-label={t('PCB layout editor')}
      onPointerDown={onBackground} onPointerMove={onMove} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
      onDoubleClick={() => { if (tool === 'trace') finishTrace() }} onKeyDown={keyDown} tabIndex={0}
      onWheel={(event) => { event.preventDefault(); zoom(event.deltaY > 0 ? 1.12 : 0.89) }}>
      <rect x={view.x} y={view.y} width={w} height={h} fill="transparent" />
      {gridX.map((x) => <line key={`x${x}`} x1={x} x2={x} y1={view.y} y2={view.y + h} stroke="#e8eef5" strokeWidth={stroke} />)}
      {gridY.map((y) => <line key={`y${y}`} x1={view.x} x2={view.x + w} y1={y} y2={y} stroke="#e8eef5" strokeWidth={stroke} />)}
      <polygon points={layout.board.outline.map((p) => `${p.x},${p.y}`).join(' ')} fill="#fffdf5" stroke="#b08a00" strokeWidth={Math.max(stroke, 0.00025)} />
      {(layout.zones ?? []).map((zone) => <polygon key={zone.id} points={zone.points.map((p) => `${p.x},${p.y}`).join(' ')} fill={LAYER_COLOUR[zone.layer]} fillOpacity="0.18" stroke={LAYER_COLOUR[zone.layer]} strokeOpacity="0.5" strokeWidth={stroke} />)}
      {airwires.map((airwire) => <line key={airwire.id} x1={airwire.from.x} y1={airwire.from.y} x2={airwire.to.x} y2={airwire.to.y} stroke="#94a3b8" strokeWidth={Math.max(stroke, 0.00012)} strokeDasharray="0.001 0.0008" opacity="0.8" />)}
      {layout.traces.map((trace) => {
        const isSelected = selected?.kind === 'trace' && selected.id === trace.id
        return <g key={trace.id}>
          <polyline points={trace.points.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="transparent" strokeWidth={Math.max(trace.widthM * 2, w / 300)} strokeLinecap="round" strokeLinejoin="round" style={{ cursor: 'pointer' }} onPointerDown={(event) => { event.stopPropagation(); onSelect({ kind: 'trace', id: trace.id }) }} />
          <polyline points={trace.points.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={isSelected ? '#0f172a' : LAYER_COLOUR[trace.layer]} strokeWidth={trace.widthM} strokeLinecap="round" strokeLinejoin="round" style={{ pointerEvents: 'none' }} />
        </g>
      })}
      {layout.vias.map((via) => <g key={via.id} onPointerDown={(event) => { event.stopPropagation(); onSelect({ kind: 'via', id: via.id }) }} style={{ cursor: 'pointer' }}>
        <circle cx={via.x} cy={via.y} r={via.diameterM / 2} fill="#d97706" stroke={selected?.kind === 'via' && selected.id === via.id ? '#0f172a' : '#92400e'} strokeWidth={stroke} />
        <circle cx={via.x} cy={via.y} r={via.drillM / 2} fill="#fffdf5" />
      </g>)}
      {pads.map((pad) => {
        const fill = pad.side === 'bottom' ? '#1d4ed8' : '#b45309'
        const selectedPad = selected?.kind === 'pad' && selected.id === `${pad.componentId}:${pad.number}`
        return <g key={`${pad.componentId}:${pad.number}`} onPointerDown={(event) => { if (tool !== 'trace') { event.stopPropagation(); onSelect({ kind: 'placement', id: pad.placementId }) } }} style={{ cursor: tool === 'trace' ? 'crosshair' : 'pointer' }}><rect x={pad.x - pad.w / 2} y={pad.y - pad.h / 2} width={pad.w} height={pad.h} rx={pad.shape === 'circle' ? pad.w / 2 : 0} fill={fill} stroke={selectedPad ? '#0f172a' : fill} strokeWidth={pad.drill ? Math.max(stroke, 0.00008) : 0} />{pad.drill && <circle cx={pad.x} cy={pad.y} r={pad.drill / 2} fill="#fffdf5" />}</g>
      })}
      {layout.placements.map((placement) => {
        const component = components.get(placement.componentId)
        const box = placementBounds(placement)
        const moved = preview && drag.current?.placement === placement.id ? preview : null
        const dx = (moved?.x ?? placement.x) - placement.x, dy = (moved?.y ?? placement.y) - placement.y
        const isSelected = selected?.kind === 'placement' && selected.id === placement.id
        const footprint = getFootprint(placement.footprintId)
        return <g key={placement.id} transform={`translate(${dx} ${dy})`} onPointerDown={(event) => startDrag(event, placement)} style={{ cursor: tool === 'select' ? 'move' : 'default' }}>
          <rect x={box.minX} y={box.minY} width={box.width} height={box.height} fill={placement.layer === 'top' ? '#ffffff' : '#eef2ff'} fillOpacity={isSelected ? 0.95 : 0.75} stroke={isSelected ? '#0f766e' : placement.layer === 'top' ? '#64748b' : '#475569'} strokeWidth={isSelected ? Math.max(stroke, 0.0002) : stroke} rx="0.0004" />
          {footprint?.pads.some((pad) => pad.drill) && <circle cx={placement.x} cy={placement.y} r="0.0008" fill="none" stroke="#94a3b8" strokeWidth={stroke} />}
          <text x={box.minX + 0.0005} y={box.minY + 0.0015} fontSize={Math.max(0.0006, Math.min(0.0024, w / 40))} fill="#0f172a" fontWeight="600" style={{ userSelect: 'none' }}>{component?.properties?.reference ?? ''}</text>
        </g>
      })}
      {findings.filter((finding) => finding.location).map((finding, index) => {
        const x = finding.location.x, y = finding.location.y
        const colour = finding.severity === 'error' ? '#be123c' : finding.severity === 'warning' ? '#b45309' : '#1d4ed8'
        return <g key={`${finding.code}-${index}`} transform={`translate(${x} ${y})`} style={{ cursor: 'pointer' }} onPointerDown={(event) => { event.stopPropagation(); onLocate?.(finding) }}>
          <circle r={Math.max(0.0007, w / 120)} fill={colour} fillOpacity="0.9" stroke="#fff" strokeWidth={stroke} />
          <text x="0.0011" y="0.0004" fontSize={Math.max(0.0005, Math.min(0.0018, w / 60))} fill="#0f172a">{finding.severity === 'error' ? '!' : '?'}</text>
          <title>{finding.message}</title>
        </g>
      })}
      {draft.length > 0 && <polyline points={[...draft, ...(cursor ? [{ x: snapLayout(cursor.x), y: snapLayout(cursor.y) }] : [])].map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#14b8a6" strokeWidth={traceWidth} strokeDasharray="0.001 0.0007" />}
    </svg>
    <div className="absolute left-2 top-2 flex flex-wrap gap-1 rounded border border-line bg-white/95 p-1 shadow-sm">
      <button type="button" className="rounded px-2 py-1 text-xs hover:bg-slate-100" onClick={() => zoom(1.2)}>−</button>
      <button type="button" className="rounded px-2 py-1 text-xs hover:bg-slate-100" onClick={() => zoom(0.8)}>+</button>
      <button type="button" className="rounded px-2 py-1 text-xs hover:bg-slate-100" onClick={() => setView(fitView(layout))}>{t('Fit')}</button>
      <span className="px-2 py-1 text-xs text-slate-500">{(bounds.width * MM).toFixed(1)} × {(bounds.height * MM).toFixed(1)} mm · {layout.board.layers}L</span>
    </div>
    <div className="absolute bottom-2 right-2 rounded border border-line bg-white/95 px-2 py-1 text-[11px] text-slate-600">
      {tool === 'trace' ? t('Click to route · Enter or double-click to finish · Escape cancels') : tool === 'via' ? t('Click to place a via on the selected net') : t('Drag a footprint to place it · Shift+drag pans · wheel zooms')}
    </div>
    <div className="absolute bottom-2 left-2 flex flex-wrap gap-2 rounded border border-line bg-white/95 px-2 py-1 text-[11px] text-slate-600">
      <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded-sm bg-[#b45309]" />{t('Top copper')}</span>
      <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded-sm bg-[#1d4ed8]" />{t('Bottom copper')}</span>
      <span className="inline-flex items-center gap-1"><span className="h-0.5 w-4 border-t border-dashed border-slate-400" />{t('Airwire')}</span>
    </div>
    {!layout.traces.length && <div className="pointer-events-none absolute inset-x-4 top-14 rounded bg-amber-50/95 p-3 text-center text-xs text-amber-900">{t('No copper yet. Select the Route tool, choose a net, and click two pads to draw the first trace.')}</div>}
  </div>
}