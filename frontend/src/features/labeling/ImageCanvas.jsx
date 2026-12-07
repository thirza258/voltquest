import { useRef, useState } from 'react'
import { useI18n } from '../../i18n/index.jsx'
import { SCENE_SIZE } from '../../engine/labeling/fixtures.js'
import { sceneShapes } from '../../engine/labeling/scenes.js'
import { keypointResult, polygonResult, rectangleResult, toPixels } from '../../engine/labeling/results.js'
import { Button } from '../../ui/index.js'

const { width: W, height: H } = SCENE_SIZE
const colorOf = (control, label) => control?.labels.find(item => (item.alias ?? item.value) === label)?.background ?? '#0F766E'

/**
 * A built-in workbench scene with its image regions. Drawing uses the active label: rectangles by
 * dragging, polygon points by clicking then Close polygon, keypoints by clicking. Coordinates are
 * scene pixels (640 × 480) and are stored as percentages, as Label Studio does.
 */
export default function ImageCanvas({ object, scene, controls, regions, tool, newId, onAdd, selectedId, onSelect }) {
  const { t } = useI18n()
  const svg = useRef(null)
  const [drag, setDrag] = useState(null), [points, setPoints] = useState([])
  if (!scene) return <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-4 text-sm leading-6 text-slate-600" role="note">
    {t('Image not shown. The studio draws only its built-in workbench scenes and never fetches external images: {path}', { path: String(object.path ?? '') })}
  </div>
  function point(event) {
    const box = svg.current.getBoundingClientRect()
    if (!box.width || !box.height) return null
    return { x: Math.min(W, Math.max(0, (event.clientX - box.left) / box.width * W)), y: Math.min(H, Math.max(0, (event.clientY - box.top) / box.height * H)) }
  }
  const label = tool?.label ? [tool.label] : null
  function down(event) {
    if (!tool || tool.tag !== 'RectangleLabels') return
    const p = point(event)
    if (!p) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setDrag({ start: p, end: p })
  }
  function move(event) { if (drag) { const p = point(event); if (p) setDrag(current => ({ ...current, end: p })) } }
  function up() {
    if (!drag) return
    const x = Math.min(drag.start.x, drag.end.x), y = Math.min(drag.start.y, drag.end.y)
    const width = Math.abs(drag.end.x - drag.start.x), height = Math.abs(drag.end.y - drag.start.y)
    setDrag(null)
    if (width >= 4 && height >= 4) onAdd(rectangleResult({ id: newId(), control: tool.control, object: object.name, size: SCENE_SIZE, box: { x, y, width, height }, labels: label }))
  }
  function click(event) {
    if (!tool) return
    const p = point(event)
    if (!p) return
    if (tool.tag === 'PolygonLabels') setPoints(current => [...current, [p.x, p.y]])
    if (tool.tag === 'KeyPointLabels') onAdd(keypointResult({ id: newId(), control: tool.control, object: object.name, size: SCENE_SIZE, point: p, labels: label }))
  }
  function close() {
    if (points.length < 3) return
    onAdd(polygonResult({ id: newId(), control: tool.control, object: object.name, size: SCENE_SIZE, points, labels: label }))
    setPoints([])
  }
  const shapes = sceneShapes(scene)
  return <div className="space-y-2">
    <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('Workbench image {name}, 640 by 480 pixels', { name: scene.id })}
      className={`block w-full max-w-3xl touch-none select-none rounded-md border border-line ${tool ? 'cursor-crosshair' : ''}`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)} onClick={click}>
      {shapes.map((shape, index) => { const { tag: Tag, attrs, text } = shape; return <Tag key={index} {...attrs}>{text}</Tag> })}
      {regions.map(region => {
        const control = controls.find(item => item.name === region.from_name)
        const value = region.value, labelText = (value[region.type] ?? [])[0] ?? ''
        const color = colorOf(control, labelText), selected = region.id === selectedId
        const common = { stroke: color, strokeWidth: selected ? 5 : 3, onClick: event => { event.stopPropagation(); onSelect(region.id) } }
        if (region.type === 'rectanglelabels') {
          const x = toPixels(value.x, W), y = toPixels(value.y, H)
          return <g key={region.id}><rect x={x} y={y} width={toPixels(value.width, W)} height={toPixels(value.height, H)} fill={color} fillOpacity={0.12} {...common} /><text x={x + 4} y={y + 16} fontSize="14" fill={color} fontWeight="700">{labelText}</text></g>
        }
        if (region.type === 'polygonlabels') return <polygon key={region.id} points={value.points.map(([px, py]) => `${toPixels(px, W)},${toPixels(py, H)}`).join(' ')} fill={color} fillOpacity={0.2} {...common} />
        if (region.type === 'keypointlabels') return <circle key={region.id} cx={toPixels(value.x, W)} cy={toPixels(value.y, H)} r={selected ? 9 : 7} fill={color} {...common} />
        return null
      })}
      {drag && <rect x={Math.min(drag.start.x, drag.end.x)} y={Math.min(drag.start.y, drag.end.y)} width={Math.abs(drag.end.x - drag.start.x)} height={Math.abs(drag.end.y - drag.start.y)} fill="none" stroke="#0F172A" strokeDasharray="6 4" strokeWidth={2} />}
      {points.length > 0 && <polyline points={points.map(p => p.join(',')).join(' ')} fill="none" stroke="#1D4ED8" strokeWidth={3} strokeDasharray="6 4" />}
    </svg>
    {tool?.tag === 'PolygonLabels' && <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-slate-600">{t('{count} polygon points', { count: points.length })}</span>
      <Button size="sm" variant="secondary" disabled={points.length < 3} onClick={close}>{t('Close polygon')}</Button>
      <Button size="sm" variant="ghost" disabled={!points.length} onClick={() => setPoints(current => current.slice(0, -1))}>{t('Undo point')}</Button>
    </div>}
  </div>
}
