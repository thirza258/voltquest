import { useRef, useState } from 'react'
import { useI18n } from '../../i18n/index.jsx'
import { Button } from '../../ui/index.js'

export default function ProjectExplorer({ projects = [], activeId, project, onOpen, onNew, onDuplicate, onDelete, onImport, onExport, onCheckpoint, onRestore }) {
  const { t } = useI18n()
  const fileInput = useRef(null)
  const [label, setLabel] = useState('')
  const [error, setError] = useState('')

  async function importFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError('')
    if (file.size > 2_100_000) { setError(t('The file exceeds the 2 MB import limit.')); return }
    try { onImport(await file.text()) } catch (failure) { setError(failure.message) }
  }

  return <div className="space-y-4">
    <section>
      <div className="flex items-center justify-between gap-2"><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Local projects')}</h3><Button size="sm" onClick={onNew}>{t('New')}</Button></div>
      <ul className="mt-2 space-y-1">{projects.map((entry) => <li key={entry.id}><button type="button" className={`w-full rounded border px-2 py-1.5 text-left text-xs ${entry.id === activeId ? 'border-brand-500 bg-teal-50 font-semibold text-brand-800' : 'border-line hover:bg-slate-50'}`} onClick={() => onOpen(entry.id)}><span className="block truncate">{entry.name}</span><span className="text-[10px] text-slate-500">{entry.updatedAt ? new Date(entry.updatedAt).toLocaleString() : ''}</span></button></li>)}</ul>
      {!projects.length && <p className="mt-2 text-xs text-slate-600">{t('No saved projects yet.')}</p>}
    </section>
    <section className="space-y-2 border-t border-line pt-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Project file')}</h3>
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={onExport}>{t('Export JSON')}</Button><Button size="sm" variant="secondary" onClick={() => fileInput.current?.click()}>{t('Import JSON')}</Button><Button size="sm" variant="secondary" onClick={onDuplicate}>{t('Duplicate')}</Button><Button size="sm" variant="danger" onClick={onDelete}>{t('Delete')}</Button></div>
      <input ref={fileInput} type="file" accept="application/json,.json" className="sr-only" aria-label={t('Import a PCB project')} onChange={importFile} />
      {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
      <p className="text-[11px] leading-5 text-slate-600">{t('Imported files are schema-checked and bounded before they open. The project stays in this browser unless you export it.')}</p>
    </section>
    <section className="space-y-2 border-t border-line pt-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Checkpoints')}</h3>
      <div className="flex gap-1"><input className="min-w-0 flex-1 rounded border border-line p-1.5 text-xs" value={label} maxLength={80} placeholder={t('Checkpoint name')} onChange={(event) => setLabel(event.target.value)} /><Button size="sm" variant="secondary" onClick={() => { onCheckpoint(label || t('Checkpoint')); setLabel('') }}>{t('Save')}</Button></div>
      <ul className="space-y-1">{project.history?.slice().reverse().map((entry) => <li key={entry.id} className="flex items-center gap-2 text-[11px]"><span className="min-w-0 flex-1 truncate">{entry.label}</span><span className="text-slate-500">{new Date(entry.at).toLocaleTimeString()}</span><button type="button" className="text-brand-700 underline" onClick={() => onRestore(entry.id)}>{t('Restore')}</button></li>)}</ul>
      {!project.history?.length && <p className="text-[11px] text-slate-600">{t('No checkpoints. A checkpoint freezes the schematic, layout and experiments.')}</p>}
    </section>
    <section className="border-t border-line pt-3 text-[11px] leading-5 text-slate-600">
      <p><strong>{t('Status')}:</strong> {project.status} · {t('visibility')}: {project.visibility}</p>
      <p>{t('Autosave is local to this browser. Course submission freezes the exact state for grading.')}</p>
    </section>
  </div>
}
