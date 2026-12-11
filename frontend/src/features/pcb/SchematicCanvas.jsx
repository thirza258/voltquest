import { useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '../../i18n/index.jsx'
import { getComponent } from '../../engine/pcb/library.js'
import {
  addJunction, addLabel, addWire, componentBounds, moveComponent, schematicBounds, sheetById, snapGrid,
} from '../../engine/pcb/schematic.js'
import { formatSI } from '../../engine/pcb/units.js'

const COLOUR = {
  Passive: '#0f766e', Semiconductor: '#b45309', 'Integrated circuit': '#1d4ed8',
  Power: '#be123c', Connectivity: '#475569', Embedded: '#7e22ce',
}
const UNITS = { resistor: 'Ω', potentiometer: 'Ω', capacitor: 'F', inductor: 'H', vsource: 'V', isource: 'A', battery: 'V', fuse: 'Ω', regulator: 'V' }

function valueLabel(component) {
  const properties = component.properties ?? {}
  if (component.type === 'led' || component.type === 'diode' || component.type === 'zener') return properties.colour ?? properties.forwardV ? `${properties.colour ?? ''} ${properties.forwardV ?? ''}`.trim() : ''
  if (['esp32_module', 'arduino_nano'].includes(component.type)) return properties.module ?? ''
  if (component.type === 'sensor_dht') return 'DHT'
  if (component.type === 'timer555') return '555'
  if (component.type === 'logic_nand') return 'NAND'
  if (component.type === 'regulator') return `${properties.vreg ?? ''} V`
  if (component.type === 'buck_module') return `${properties.outputV ?? ''} V`
  if (properties.value != null && UNITS[component.type]) return formatSI(Number(properties.value), UNITS[component.type])
  return properties.value != null ? String(properties.value) : ''
}

function Symbol({ component, colour }) {
  const definition = getComponent(component.type)
  const shapes = definition.symbol.shapes ?? []
  return <>
    {shapes.map((shape, index) => {
      if (shape.kind === 'line') return <polyline key={index} points={shape.points.map((point) => point.join(',')).join(' ')} fill="none" stroke={colour} strokeWidth="0.22" strokeLinecap="round" strokeLinejoin="round" />
      if (shape.kind === 'rect') return <rect key={index} x={shape.x} y={shape.y} width={shape.w} height={shape.h} fill={shape.fill === 'currentColor' ? colour : 'none'} stroke={colour} strokeWidth="0.22" rx="0.35" />
      if (shape.kind === 'circle') return <circle key={index} cx={shape.x} cy={shape.y} r={shape.r} fill={shape.fill === 'currentColor' ? colour : 'none'} stroke={colour} strokeWidth="0.22" />
      if (shape.kind === 'poly') return <polygon key={index} points={shape.points.map((point) => point.join(',')).join(' ')} fill={shape.fill === 'currentColor' ? colour : 'none'} stroke={colour} strokeWidth="0.22" strokeLinejoin="round" />
      if (shape.kind === 'text') return <text key={index} x={shape.x} y={shape.y} fontSize={shape.size ?? 2} textAnchor={shape.anchor ?? 'middle'} fill={colour} stroke="none" style={{ userSelect: 'none' }}>{shape.value}</text>
      return null
    })}
    {definition.symbol.pins.map((pin) => {
      const [x, y] = pin.at
      const inward = { left: [2.54, 0], right: [-2.54, 0], up: [0, 2.54], down: [0, -2.54] }[pin.dir] ?? [0, 0]
      return <g key={pin.id}><line x1={x} y1={y} x2={x + inward[0]} y2={y + inward[1]} stroke={colour} strokeWidth="0.22" /><circle cx={x} cy={y} r="0.38" fill="#fff" stroke={colour} strokeWidth="0.18" /></g>
    })}
  </>
}

export default function SchematicCanvas({ schematic, sheetId, selected, onSelect, onChange, tool, labelName, onNotice }) {
  const { t } = useI18n()
  const svgRef = useRef(null)
  const drag = useRef(null)
  const [view, setView] = useState(() => fitView(schematic))
  const [cursor, setCursor] = useState(null)
  const [wireDraft, setWireDraft] = useState([])
  const [preview, setPreview] = useState(null)
  const sheet = sheetById(schematic, sheetId)
  const bounds = useMemo(() => schematicBounds(schematic), [schematic])

  useEffect(() => { setView(fitView(schematic)) }, [sheetId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const cancel = (event) => { if (event.key === 'Escape') { setWireDraft([]); setPreview(null); drag.current = null } }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [])

  function fitView(document) {
    const box = schematicBounds(document)
    const pad = Math.max(8, Math.min(box.width, box.height) * 0.12)
    return { x: box.minX - pad, y: box.minY - pad, w: box.width + pad * 2, h: box.height + pad * 2 }
  }

  function point(event) {
    const svg = svgRef.current
    if (!svg) return { x: 0, y: 0 }
    const svgPoint = svg.createSVGPoint()
    svgPoint.x = event.clientX; svgPoint.y = event.clientY
    return svgPoint.matrixTransform(svg.getScreenCTM().inverse())
  }

  function zoom(factor) {
    setView((current) => {
      const w = Math.max(8, Math.min(4000, current.w * factor)), h = Math.max(6, Math.min(4000, current.h * factor))
      return { x: current.x + (current.w - w) / 2, y: current.y + (current.h - h) / 2, w, h }
    })
  }
  function fit() { setView(fitView(schematic)) }

  function commitWire(points) {
    if (points.length < 2) { setWireDraft([]); return }
    try {
      const result = addWire(schematic, sheetId, points)
      onChange(result.schematic)
      onSelect({ kind: 'wire', id: result.wire.id, sheetId })
      onNotice?.(t('Wire added.'))
    } catch (error) { onNotice?.(error.message, 'error') }
    setWireDraft([])
    setPreview(null)
  }

  function finishWire() { if (wireDraft.length >= 2) commitWire(wireDraft) }

  function onBackground(event) {
    if (event.button === 1 || (event.button === 0 && event.shiftKey)) {
      drag.current = { pan: true, x: event.clientX, y: event.clientY, view }
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }
    if (event.button !== 0) return
    const p = point(event)
    if (tool === 'wire') {
      const next = [...wireDraft, { x: snapGrid(p.x), y: snapGrid(p.y) }]
      // clicking the previous point finishes the polyline
      if (next.length > 2 && Math.hypot(next.at(-1).x - next.at(-2).x, next.at(-1).y - next.at(-2).y) < 0.01) { next.pop(); commitWire(next.slice(0, -1)); return }
      setWireDraft(next)
      return
    }
    if (tool === 'junction') {
      onChange(addJunction(schematic, sheetId, p.x, p.y))
      onNotice?.(t('Junction placed. Use it where two wire midpoints should connect.'))
      return
    }
    if (tool === 'label') {
      if (!labelName?.trim()) { onNotice?.(t('Type a net name before placing a label.'), 'error'); return }
      try {
        const next = addLabel(schematic, sheetId, labelName, p.x, p.y)
        onChange(next)
        const label = next.sheets.find((item) => item.id === sheetId).labels.at(-1)
        onSelect({ kind: 'label', id: label.id, sheetId })
        onNotice?.(t('Label placed.'))
      } catch (error) { onNotice?.(error.message, 'error') }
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
    if (drag.current?.component) {
      const movedX = snapGrid(drag.current.startComponentX + p.x - drag.current.startX)
      const movedY = snapGrid(drag.current.startComponentY + p.y - drag.current.startY)
      if (movedX !== drag.current.startComponentX || movedY !== drag.current.startComponentY) setPreview({ x: movedX, y: movedY })
    }
  }

  function release() {
    if (drag.current?.pan) { drag.current = null; return }
    const active = drag.current
    drag.current = null
    if (!active?.component) return
    if (preview) {
      const next = moveComponent(schematic, sheetId, active.component, preview.x, preview.y)
      onChange(next)
      onSelect({ kind: 'component', id: active.component, sheetId })
    }
    setPreview(null)
  }

  function startDrag(event, component) {
    if (tool !== 'select' || event.button !== 0) return
    event.stopPropagation()
    onSelect({ kind: 'component', id: component.id, sheetId })
    const p = point(event)
    drag.current = { component: component.id, startX: p.x, startY: p.y, startComponentX: component.x, startComponentY: component.y }
    setPreview(null)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  function keyDown(event) {
    if (event.key === 'Enter' && tool === 'wire') finishWire()
    if (event.key === 'Escape') { setWireDraft([]); setPreview(null) }
  }

  // Keep the view from drifting away from a project restored from storage.
  const gridStep = view.w > 400 ? 25.4 : view.w > 140 ? 12.7 : view.w > 50 ? 5.08 : 2.54
  const startX = Math.floor(view.x / gridStep) * gridStep, startY = Math.floor(view.y / gridStep) * gridStep
  const gridX = [], gridY = []
  for (let x = startX; x < view.x + view.w; x += gridStep) gridX.push(x)
  for (let y = startY; y < view.y + view.h; y += gridStep) gridY.push(y)

  return <div className="relative min-h-[420px] min-w-0 overflow-hidden rounded-lg border border-line bg-[#fbfdff]">
    <svg ref={svgRef} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} className="block h-full min-h-[420px] w-full touch-none" role="application" aria-label={t('Schematic editor')}
      onPointerDown={onBackground} onPointerMove={onMove} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
      onDoubleClick={() => { if (tool === 'wire') finishWire() }} onKeyDown={keyDown} tabIndex={0}
      onWheel={(event) => { event.preventDefault(); zoom(event.deltaY > 0 ? 1.1 : 0.9) }}>
      <rect x={view.x} y={view.y} width={view.w} height={view.h} fill="transparent" />
      {gridX.map((x) => <line key={`gx${x}`} x1={x} x2={x} y1={view.y} y2={view.y + view.h} stroke="#e5edf5" strokeWidth={view.w / 1200} />)}
      {gridY.map((y) => <line key={`gy${y}`} x1={view.x} x2={view.x + view.w} y1={y} y2={y} stroke="#e5edf5" strokeWidth={view.w / 1200} />)}
      {sheet.wires.map((wire) => {
        const isSelected = selected?.kind === 'wire' && selected.id === wire.id
        return <g key={wire.id}>
          <polyline points={wire.points.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="transparent" strokeWidth={Math.max(1.2, view.w / 180)} strokeLinecap="round" style={{ cursor: 'pointer' }} onPointerDown={(event) => { event.stopPropagation(); onSelect({ kind: 'wire', id: wire.id, sheetId }) }} />
          <polyline points={wire.points.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={isSelected ? '#0f766e' : '#334155'} strokeWidth={isSelected ? 0.55 : 0.32} strokeLinecap="round" strokeLinejoin="round" style={{ pointerEvents: 'none' }} />
        </g>
      })}
      {sheet.junctions.map((junction) => <circle key={junction.id} cx={junction.x} cy={junction.y} r="0.55" fill="#0f172a" />)}
      {sheet.labels.map((label) => {
        const isSelected = selected?.kind === 'label' && selected.id === label.id
        return <g key={label.id} transform={`translate(${label.x} ${label.y})`} style={{ cursor: 'pointer' }} onPointerDown={(event) => { event.stopPropagation(); onSelect({ kind: 'label', id: label.id, sheetId }) }}>
          <rect x="-1.1" y="-2.2" width="2.2" height="2.2" fill={isSelected ? '#0f766e' : '#0d9488'} />
          <text x="1.4" y="0.2" fontSize="2.4" fill={isSelected ? '#0f766e' : '#0f172a'} fontWeight="600">{label.name}</text>
        </g>
      })}
      {sheet.components.map((component) => {
        const definition = getComponent(component.type)
        const colour = COLOUR[definition.category] ?? '#334155'
        const isSelected = selected?.kind === 'component' && selected.id === component.id
        const box = componentBounds(component)
        const moved = preview && drag.current?.component === component.id ? preview : null
        const x = moved?.x ?? component.x, y = moved?.y ?? component.y
        return <g key={component.id} transform={`translate(${x} ${y}) rotate(${component.rotation ?? 0}) scale(${component.mirror ? -1 : 1} 1)`} data-component={component.id} style={{ cursor: tool === 'select' ? 'move' : 'default' }} onPointerDown={(event) => startDrag(event, component)}>
          <Symbol component={component} colour={colour} />
          <text x={definition.symbol.width / 2 + 1} y={-definition.symbol.height / 2 - 0.6} fontSize="2.4" fill="#0f172a" fontWeight="600" textAnchor="start">{component.properties?.reference ?? ''}</text>
          {valueLabel(component) && <text x={definition.symbol.width / 2 + 1} y={-definition.symbol.height / 2 + 2} fontSize="2" fill="#475569" textAnchor="start">{valueLabel(component)}</text>}
          {isSelected && <rect x={box.minX - x - 1.6} y={box.minY - y - 1.6} width={box.maxX - box.minX + 3.2} height={box.maxY - box.minY + 3.2} fill="none" stroke="#0f766e" strokeWidth="0.25" strokeDasharray="1.2 0.8" />}
        </g>
      })}
      {wireDraft.length > 0 && <>
        <polyline points={[...wireDraft, ...(cursor ? [{ x: snapGrid(cursor.x), y: snapGrid(cursor.y) }] : [])].map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#14b8a6" strokeWidth="0.4" strokeDasharray="1.4 0.8" />
        {wireDraft.map((point, index) => <circle key={index} cx={point.x} cy={point.y} r="0.65" fill="#14b8a6" />)}
      </>}
      {tool === 'label' && cursor && <g transform={`translate(${snapGrid(cursor.x)} ${snapGrid(cursor.y)})`} opacity="0.7"><rect x="-1" y="-2" width="2" height="2" fill="#0d9488" /><text x="1.3" y="0.2" fontSize="2.2" fill="#0f766e">{labelName || 'label'}</text></g>}
    </svg>
    <div className="absolute left-2 top-2 flex flex-wrap gap-1 rounded border border-line bg-white/95 p-1 shadow-sm">
      <button type="button" className="rounded px-2 py-1 text-xs hover:bg-slate-100" onClick={() => zoom(1.2)} aria-label={t('Zoom out')}>−</button>
      <button type="button" className="rounded px-2 py-1 text-xs hover:bg-slate-100" onClick={() => zoom(0.8)} aria-label={t('Zoom in')}>+</button>
      <button type="button" className="rounded px-2 py-1 text-xs hover:bg-slate-100" onClick={fit}>{t('Fit')}</button>
      <span className="px-2 py-1 text-xs text-slate-500">{sheet.components.length} {t('parts')} · {sheet.wires.length} {t('wires')}</span>
    </div>
    <div className="absolute bottom-2 right-2 rounded border border-line bg-white/95 px-2 py-1 text-[11px] text-slate-600">
      {tool === 'wire' ? t('Click to add wire points · Enter or double-click to finish · Escape cancels') : tool === 'junction' ? t('Click a wire crossing to join it electrically') : tool === 'label' ? t('Click to place the named net label') : t('Drag a part to move it · Shift+drag pans · wheel zooms')}
    </div>
    {bounds.width > 0 && view.w > bounds.width * 6 && <p className="absolute bottom-10 right-2 rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-900">{t('Zoomed far out')}</p>}
  </div>
}