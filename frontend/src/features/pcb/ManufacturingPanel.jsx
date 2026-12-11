import { useMemo, useState } from 'react'
import { useI18n } from '../../i18n/index.jsx'
import { Badge, Button, NumberField } from '../../ui/index.js'
import { downloadJson, downloadText } from '../../lib/download.js'
import { checkManufacturingOutputs, manufacturingPackage } from '../../engine/pcb/manufacturing.js'
import { recordManufacturing } from '../../engine/pcb/project.js'

export default function ManufacturingPanel({ project, netlist, erc = [], drc = [], onChange, onNotice }) {
  const { t } = useI18n()
  const [packageData, setPackageData] = useState(null)
  const [check, setCheck] = useState(null)
  const errors = [...erc, ...drc].filter((finding) => finding.severity === 'error').length
  const validationCurrent = Boolean(project.validation?.checkedAt) && (!project.updatedAt || new Date(project.updatedAt) <= new Date(project.validation.checkedAt))
  const rules = project.layout.rules
  const board = project.layout.board

  const boardFields = useMemo(() => [
    ['widthM', 'Width (mm)', 10, 500, board.widthM * 1000, (value) => ({ ...board, widthM: value / 1000, outline: rectangle(value / 1000, board.heightM) })],
    ['heightM', 'Height (mm)', 10, 500, board.heightM * 1000, (value) => ({ ...board, heightM: value / 1000, outline: rectangle(board.widthM, value / 1000) })],
    ['thicknessM', 'Thickness (mm)', 0.4, 3.2, board.thicknessM * 1000, (value) => ({ ...board, thicknessM: value / 1000 })],
  ], [board])

  function updateBoard(next) { onChange({ ...project, layout: { ...project.layout, board: next } }) }
  function updateRule(key, value) { onChange({ ...project, layout: { ...project.layout, rules: { ...rules, [key]: value / 1000 } } }) }

  function generate() {
    const next = manufacturingPackage(project, netlist, { erc, drc })
    setPackageData(next)
    setCheck(checkManufacturingOutputs(next))
    onChange(recordManufacturing(project, next.manifest))
    onNotice?.(next.validation.status === 'passed teaching rules' ? t('Manufacturing package generated. Teaching rules passed.') : t('Manufacturing package generated with unresolved teaching-rule errors. Review every finding before fabricating.'), next.validation.status === 'passed teaching rules' ? 'info' : 'error')
  }

  function download(file) {
    if (file.mime === 'application/json') downloadJson(JSON.parse(file.content), file.name)
    else downloadText(file.content, file.name, file.mime)
  }

  function downloadAll() {
    if (!packageData) return
    packageData.files.forEach((file, index) => setTimeout(() => download(file), index * 120))
    onNotice?.(t('Downloading {count} files. Your browser may ask to allow multiple downloads.', { count: packageData.files.length }))
  }

  return <div className="space-y-4">
    <section className="rounded-lg border border-line bg-white p-4">
      <div className="flex flex-wrap items-center gap-3"><h2 className="text-base font-semibold">{t('Manufacturing preparation')}</h2><Badge tone={!validationCurrent ? 'warning' : errors ? 'danger' : 'success'}>{!validationCurrent ? t('Validation not current') : errors ? `${errors} ${t('unresolved errors')}` : t('Teaching rules passed')}</Badge><div className="ml-auto flex flex-wrap gap-2"><Button size="sm" onClick={generate}>{t('Generate package')}</Button>{packageData && <Button size="sm" variant="secondary" onClick={downloadAll}>{t('Download all files')}</Button>}</div></div>
      <p className="mt-2 text-xs leading-5 text-slate-600">{t('Outputs are generated from the current project state: Gerber RS-274X copper, mask and silkscreen layers, Excellon drill, BOM, pick-and-place, netlist, PDF documentation and a JSON 3D model. Format-level checks run here. A fabricator still performs its own DFM review; simulation and DRC are not hardware certification.')}</p>
      {errors > 0 && <p role="alert" className="mt-2 rounded bg-rose-50 p-2 text-xs text-rose-800">{t('The package will include the current unresolved errors in its manifest. Fix them before ordering a board.')}</p>}
    </section>

    <section className="rounded-lg border border-line bg-white p-4">
      <h3 className="text-sm font-semibold">{t('Board and rules')}</h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {boardFields.map(([key, label, min, max, value, make]) => <NumberField key={key} label={t(label)} value={value} min={min} max={max} step={0.1} onChange={(next) => updateBoard(make(next))} />)}
        <label className="text-xs">{t('Copper layers')}<select className="mt-1 w-full rounded border border-line p-2 text-sm" value={board.layers} onChange={(event) => onChange({ ...project, layout: { ...project.layout, board: { ...board, layers: Number(event.target.value) } } })}><option value={2}>2</option><option value={4}>4</option></select></label>
        <NumberField label={t('Trace width (mm)')} value={rules.traceWidthM * 1000} min={0.05} max={5} step={0.05} onChange={(value) => updateRule('traceWidthM', value)} />
        <NumberField label={t('Minimum width (mm)')} value={rules.minTraceWidthM * 1000} min={0.05} max={5} step={0.05} onChange={(value) => updateRule('minTraceWidthM', value)} />
        <NumberField label={t('Clearance (mm)')} value={rules.clearanceM * 1000} min={0.05} max={2} step={0.05} onChange={(value) => updateRule('clearanceM', value)} />
        <NumberField label={t('Edge clearance (mm)')} value={rules.edgeClearanceM * 1000} min={0.05} max={3} step={0.05} onChange={(value) => updateRule('edgeClearanceM', value)} />
        <NumberField label={t('Via diameter (mm)')} value={rules.viaDiameterM * 1000} min={0.2} max={3} step={0.05} onChange={(value) => updateRule('viaDiameterM', value)} />
        <NumberField label={t('Via drill (mm)')} value={rules.viaDrillM * 1000} min={0.1} max={2} step={0.05} onChange={(value) => updateRule('viaDrillM', value)} />
      </div>
      <p className="mt-2 text-xs text-slate-600">{t('Teaching defaults are common prototype values, not a specific fabricator’s capability sheet and not IPC class certification. Replace them with the vendor’s real limits before production.')}</p>
    </section>

    {packageData && <section className="rounded-lg border border-line bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{t('Generated files')}</h3><Badge tone={check?.ok ? 'success' : 'danger'}>{check?.ok ? t('Format checks pass') : t('Format checks failed')}</Badge></div>
      {check && !check.ok && <ul className="mt-2 list-disc pl-5 text-xs text-rose-800">{check.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
      <p className="mt-2 text-xs text-slate-600">{packageData.manifest.validation.status} · {packageData.manifest.validation.erc.errors} ERC errors · {packageData.manifest.validation.drc.errors} DRC errors</p>
      <ul className="mt-3 divide-y divide-line rounded border border-line text-sm">{packageData.files.map((file) => <li key={file.name} className="flex flex-wrap items-center gap-2 p-2"><span className="min-w-0 flex-1 break-all font-mono text-xs">{file.name}</span><span className="text-xs text-slate-500">{file.mime}</span><Button size="sm" variant="secondary" onClick={() => download(file)}>{t('Download')}</Button></li>)}</ul>
      <p className="mt-3 text-xs leading-5 text-slate-600">{packageData.manifest.disclaimer}</p>
    </section>}
  </div>
}

function rectangle(widthM, heightM) {
  return [{ x: 0, y: 0 }, { x: widthM, y: 0 }, { x: widthM, y: heightM }, { x: 0, y: heightM }]
}