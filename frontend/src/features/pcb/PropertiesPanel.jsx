import { useEffect, useState } from 'react'
import { useI18n } from '../../i18n/index.jsx'
import { Button, NumberField } from '../../ui/index.js'
import { formatSI, parseSI } from '../../engine/pcb/units.js'
import { getComponent, getFootprint } from '../../engine/pcb/library.js'
import {
  componentPins, mirrorComponent, removeComponent, removeLabel, removeWire, rotateComponent, updateComponent,
} from '../../engine/pcb/schematic.js'
import { movePlacement, removeTrace, removeVia, rotatePlacement, setPlacementLayer, updateTraceWidth } from '../../engine/pcb/layout.js'

function PropertyField({ field, value, onChange }) {
  const { t } = useI18n()
  const scale = field.scale ?? 1
  const display = () => field.kind === 'value' ? formatSI(Number(value ?? field.default), field.unit ?? '') : field.scale ? Number(value ?? field.default) * scale : value ?? field.default
  const [text, setText] = useState(String(display()))
  useEffect(() => { setText(String(display())) }, [value, field.key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (field.kind === 'select') return <label className="block text-xs">{t(field.label)}<select className="mt-1 w-full rounded border border-line p-1.5 text-sm" value={value ?? field.default} onChange={(event) => onChange(event.target.value)}>{field.options.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
  if (field.kind === 'boolean') return <label className="flex items-center gap-2 text-xs"><input type="checkbox" className="h-4 w-4 accent-teal-700" checked={Boolean(value)} onChange={(event) => onChange(event.target.checked)} />{t(field.label)}</label>
  if (field.kind === 'number') return <NumberField label={t(field.label)} unit={field.unit} value={Number(value ?? field.default) * scale} min={field.min} max={field.max} step={field.step ?? 1} onChange={(next) => onChange(next / scale)} />
  if (field.kind === 'text') return <label className="block text-xs">{t(field.label)}<input className="mt-1 w-full rounded border border-line p-1.5 text-sm" value={value ?? field.default ?? ''} maxLength={40} onChange={(event) => onChange(event.target.value)} /></label>
  return <label className="block text-xs">{t(field.label)} {field.unit ? `(${field.unit})` : ''}<input className="mt-1 w-full rounded border border-line p-1.5 font-mono text-sm" value={text} onChange={(event) => setText(event.target.value)} onBlur={() => { const parsed = parseSI(text, { unit: field.unit, defaults: { quantity: field.quantity } }); if (Number.isFinite(parsed) && parsed > 0) onChange(parsed); else setText(String(display())) }} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} /></label>
}

export default function PropertiesPanel({ project, netlist, selection, onSchematicChange, onLayoutChange, onSelect, onNotice }) {
  const { t } = useI18n()
  const sheet = project.schematic.sheets.find((item) => item.id === selection?.sheetId) ?? project.schematic.sheets[0]
  const component = selection?.kind === 'component' ? sheet.components.find((item) => item.id === selection.id) : null
  const wire = selection?.kind === 'wire' ? sheet.wires.find((item) => item.id === selection.id) : null
  const label = selection?.kind === 'label' ? sheet.labels.find((item) => item.id === selection.id) : null
  const placement = selection?.kind === 'placement' ? project.layout.placements.find((item) => item.id === selection.id) : null
  const trace = selection?.kind === 'trace' ? project.layout.traces.find((item) => item.id === selection.id) : null
  const via = selection?.kind === 'via' ? project.layout.vias.find((item) => item.id === selection.id) : null

  function changeComponent(patch) { onSchematicChange(updateComponent(project.schematic, sheet.id, component.id, patch)) }
  function changeProperty(key, value) { changeComponent({ properties: { [key]: value } }) }

  if (component) {
    const definition = getComponent(component.type)
    const pins = componentPins(component).map((pin) => ({ ...pin, net: netlist.pinNets[`${component.id}:${pin.id}`] ?? null }))
    return <div className="space-y-3">
      <div><p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{t('Schematic component')}</p><h3 className="text-lg font-semibold">{definition.name}</h3><p className="text-xs text-slate-600">{definition.datasheet}</p></div>
      <label className="block text-xs">{t('Reference')}<input className="mt-1 w-full rounded border border-line p-1.5 font-mono text-sm" value={component.properties?.reference ?? ''} maxLength={16} onChange={(event) => { const reference = event.target.value.trim(); if (reference && sheet.components.some((other) => other.id !== component.id && other.properties?.reference === reference)) { onNotice?.(t('That reference is already used.'), 'error'); return } changeComponent({ properties: { reference } }) }} /></label>
      <label className="block text-xs">{t('Footprint')}<select className="mt-1 w-full rounded border border-line p-1.5 text-sm" value={component.footprint ?? ''} onChange={(event) => changeComponent({ footprint: event.target.value })}>{definition.footprints.length ? definition.footprints.map((id) => <option key={id} value={id}>{getFootprint(id)?.name ?? id}</option>) : <option value="">{t('No physical footprint')}</option>}</select></label>
      <div className="grid grid-cols-2 gap-2"><NumberField label={t('X (mm)')} value={component.x} step={1.27} onChange={(x) => changeComponent({ x })} /><NumberField label={t('Y (mm)')} value={component.y} step={1.27} onChange={(y) => changeComponent({ y })} /></div>
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => onSchematicChange(rotateComponent(project.schematic, sheet.id, component.id))}>{t('Rotate')}</Button><Button size="sm" variant="secondary" onClick={() => onSchematicChange(mirrorComponent(project.schematic, sheet.id, component.id))}>{t('Mirror')}</Button><Button size="sm" variant="danger" onClick={() => { onSchematicChange(removeComponent(project.schematic, sheet.id, component.id)); onSelect?.(null) }}>{t('Delete')}</Button></div>
      <div className="space-y-2 border-t border-line pt-3">{definition.fields.map((field) => <PropertyField key={field.key} field={field} value={component.properties?.[field.key]} onChange={(value) => changeProperty(field.key, value)} />)}</div>
      <div className="border-t border-line pt-3"><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Pins and nets')}</h4><ul className="mt-2 space-y-1 text-xs">{pins.map((pin) => <li key={pin.id} className="flex justify-between gap-2"><span className="font-mono">{pin.number} · {pin.name}</span><span className={pin.net ? (pin.net === netlist.ground ? 'font-semibold' : '') : 'text-rose-700'}>{pin.net ?? t('unconnected')}</span></li>)}</ul></div>
      {definition.simulation.note && <p className="rounded bg-slate-50 p-2 text-xs leading-5 text-slate-600"><strong>{t('Simulation')}: </strong>{definition.simulation.note}</p>}
      {definition.datasheetRef && <p className="text-xs text-slate-500">{t('Datasheet reference')}: {definition.datasheetRef}</p>}
    </div>
  }
  if (placement) {
    const footprint = getFootprint(placement.footprintId)
    return <div className="space-y-3"><p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{t('PCB placement')}</p><h3 className="text-lg font-semibold">{footprint?.name ?? placement.footprintId}</h3><p className="text-xs text-slate-600">{t('Component')}: {project.schematic.sheets.flatMap((item) => item.components).find((item) => item.id === placement.componentId)?.properties?.reference}</p>
      <div className="grid grid-cols-2 gap-2"><NumberField label={t('X (mm)')} value={placement.x * 1000} step={0.5} onChange={(value) => onLayoutChange(movePlacement(project.layout, placement.id, value / 1000, placement.y))} /><NumberField label={t('Y (mm)')} value={placement.y * 1000} step={0.5} onChange={(value) => onLayoutChange(movePlacement(project.layout, placement.id, placement.x, value / 1000))} /></div>
      <label className="block text-xs">{t('Layer')}<select className="mt-1 w-full rounded border border-line p-1.5 text-sm" value={placement.layer} onChange={(event) => onLayoutChange(setPlacementLayer(project.layout, placement.id, event.target.value))}><option value="top">top</option><option value="bottom">bottom</option></select></label>
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => onLayoutChange(rotatePlacement(project.layout, placement.id))}>{t('Rotate 90°')}</Button><Button size="sm" variant="secondary" onClick={() => onLayoutChange(setPlacementLayer(project.layout, placement.id, placement.layer === 'top' ? 'bottom' : 'top'))}>{t('Flip layer')}</Button></div>
      <p className="text-xs text-slate-600">{t('Height')}: {footprint ? `${(footprint.heightM * 1000).toFixed(1)} mm` : '—'} · {t('Pads')}: {footprint?.pads.length ?? 0}</p>
    </div>
  }
  if (trace) return <div className="space-y-3"><p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{t('Copper trace')}</p><h3 className="text-lg font-semibold font-mono">{trace.net}</h3><p className="text-xs text-slate-600">{trace.layer} · {trace.points.length} {t('points')}</p><NumberField label={t('Width (mm)')} value={trace.widthM * 1000} min={0.05} max={5} step={0.05} onChange={(value) => onLayoutChange(updateTraceWidth(project.layout, trace.id, value / 1000))} /><Button size="sm" variant="danger" onClick={() => { onLayoutChange(removeTrace(project.layout, trace.id)); onSelect?.(null) }}>{t('Delete trace')}</Button></div>
  if (via) return <div className="space-y-3"><p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{t('Via')}</p><p className="text-xs text-slate-600">{t('Net')}: {via.net ?? t('none')} · {t('Drill')}: {(via.drillM * 1000).toFixed(2)} mm · {t('Diameter')}: {(via.diameterM * 1000).toFixed(2)} mm</p><Button size="sm" variant="danger" onClick={() => { onLayoutChange(removeVia(project.layout, via.id)); onSelect?.(null) }}>{t('Delete via')}</Button></div>
  if (label) return <div className="space-y-3"><p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{t('Net label')}</p><h3 className="text-lg font-semibold font-mono">{label.name}</h3><p className="text-xs text-slate-600">X {label.x} mm · Y {label.y} mm</p><Button size="sm" variant="danger" onClick={() => { onSchematicChange(removeLabel(project.schematic, sheet.id, label.id)); onSelect?.(null) }}>{t('Delete label')}</Button></div>
  if (wire) return <div className="space-y-3"><p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{t('Wire')}</p><p className="text-xs text-slate-600">{wire.points.length} {t('points')} · {wire.points[0].x},{wire.points[0].y} → {wire.points.at(-1).x},{wire.points.at(-1).y} mm</p><Button size="sm" variant="danger" onClick={() => { onSchematicChange(removeWire(project.schematic, sheet.id, wire.id)); onSelect?.(null) }}>{t('Delete wire')}</Button></div>
  return <div className="space-y-2 text-sm text-slate-600"><p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{t('Project')}</p><p>{project.schematic.sheets.length} {t('sheet(s)')} · {project.layout.placements.length} {t('placements')} · {project.layout.traces.length} {t('traces')}</p><p className="text-xs">{t('Select a component, footprint, wire, trace, via or label to edit it.')}</p><p className="text-xs">{t('Board size and design rules are in the Manufacture tab.')}</p></div>
}
