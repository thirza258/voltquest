/**
 * Viewer tabs per artifact type. Each format adds a line: `views` come from `fs.stat`, and `advanced` tabs stay hidden
 * for beginner cases until the learner switches advanced tools on.
 */
import { lazy } from 'react'
import { VIEW_LABELS } from '../panels.js'

export const VIEWS = [
  { id: 'overview', label: VIEW_LABELS.overview, when: () => true },
  { id: 'records', label: VIEW_LABELS.records, when: stat => stat.views.includes('records'), load: lazy(() => import('./RecordsView.jsx')) },
  { id: 'packets', label: VIEW_LABELS.packets, when: stat => stat.views.includes('packets'), load: lazy(() => import('./PacketsView.jsx')) },
  { id: 'tables', label: VIEW_LABELS.tables, when: stat => stat.views.includes('tables'), load: lazy(() => import('./TablesView.jsx')) },
  { id: 'registry', label: VIEW_LABELS.registry, when: stat => stat.views.includes('registry'), load: lazy(() => import('./RegistryView.jsx')) },
  { id: 'processes', label: VIEW_LABELS.processes, when: stat => stat.views.includes('processes'), load: lazy(() => import('./MemoryView.jsx')) },
  { id: 'program', label: VIEW_LABELS.program, when: stat => stat.views.includes('program'), load: lazy(() => import('./BinaryView.jsx')) },
  { id: 'message', label: VIEW_LABELS.message, when: stat => stat.views.includes('message'), load: lazy(() => import('./MailView.jsx')) },
  { id: 'layers', label: VIEW_LABELS.layers, when: stat => stat.views.includes('layers'), load: lazy(() => import('./LayersView.jsx')) },
  { id: 'image', label: VIEW_LABELS.image, when: stat => stat.views.includes('image'), load: lazy(() => import('./ImageView.jsx')) },
  { id: 'layout', label: VIEW_LABELS.layout, when: stat => stat.views.includes('layout'), load: lazy(() => import('./DiskView.jsx')) },
  { id: 'serial', label: VIEW_LABELS.serial, when: stat => stat.views.includes('serial'), load: lazy(() => import('./SerialView.jsx')) },
  { id: 'firmware', label: VIEW_LABELS.firmware, when: stat => stat.views.includes('firmware'), load: lazy(() => import('./FirmwareView.jsx')) },
  { id: 'text', label: VIEW_LABELS.text, when: stat => stat.text, load: lazy(() => import('./TextView.jsx')) },
  { id: 'hex', label: VIEW_LABELS.hex, when: stat => stat.size > 0, load: lazy(() => import('./HexView.jsx')) },
  { id: 'strings', label: VIEW_LABELS.strings, when: stat => stat.size > 0, advanced: true, load: lazy(() => import('./StringsView.jsx')) },
  { id: 'entropy', label: VIEW_LABELS.entropy, when: stat => stat.size >= 1024, advanced: true, load: lazy(() => import('./EntropyView.jsx')) },
]
