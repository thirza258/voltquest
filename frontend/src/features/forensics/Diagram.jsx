import { ArrowRight } from 'lucide-react'
import { useI18n } from '../../i18n/index.jsx'
import { useContentText } from './overlay.js'

/**
 * Course diagrams (data from scripts/forensics_courses/dsl.py). They are drawn with real text in lists, so they reflow on a
 * phone and a screen reader reads the same content. The caption is the author's description of what the picture shows.
 */
const TONE = {
  meta: 'border-slate-400 bg-slate-100 text-slate-900', data: 'border-sky-400 bg-sky-50 text-sky-950', free: 'border-dashed border-slate-400 bg-white text-slate-700',
  warn: 'border-amber-500 bg-amber-50 text-amber-950', key: 'border-brand-500 bg-brand-50 text-brand-900',
}
const DOT = { meta: 'bg-slate-500', data: 'bg-sky-500', free: 'bg-slate-300', warn: 'bg-amber-500', key: 'bg-brand-600' }

/** Regions of a disk, file or packet from the first byte to the last; taller blocks are larger regions. */
function Layout({ segments }) {
  const tc = useContentText(), largest = Math.max(...segments.map(item => item.size))
  return <ol className="grid gap-1">{segments.map(item => <li key={item.label} className="grid grid-cols-[minmax(6.5rem,11rem)_minmax(0,1fr)] items-stretch gap-3">
    <span className={`flex min-h-10 items-center break-words rounded border-2 px-2 py-1 font-mono text-xs font-semibold leading-snug ${TONE[item.tone] ?? TONE.data}`} style={{ minHeight: `${2.5 + (3.5 * item.size) / largest}rem` }}>{tc(item.label)}</span>
    <span className="self-center text-sm leading-6 text-ink-secondary">{tc(item.note)}</span>
  </li>)}</ol>
}

function Flow({ steps }) {
  const tc = useContentText(), wide = steps.length <= 4
  return <ol className={wide ? 'grid gap-3 md:auto-cols-fr md:grid-flow-col' : 'grid gap-0'}>{steps.map((step, index) => <li key={step.label} className={wide ? 'relative rounded-md border border-line bg-surface-page p-3' : 'relative grid grid-cols-[2rem_minmax(0,1fr)] gap-3 pb-4 last:pb-0'}>
    {!wide && index < steps.length - 1 && <span aria-hidden="true" className="absolute bottom-0 left-4 top-8 w-px bg-line-strong" />}
    <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-brand-600 bg-white font-mono text-xs font-semibold text-brand-700">{index + 1}</span>
    <span className={wide ? 'mt-2 block' : 'block pt-1'}><span className="block text-sm font-semibold text-ink">{tc(step.label)}</span><span className="mt-0.5 block text-sm leading-6 text-ink-secondary">{tc(step.note)}</span></span>
    {wide && index < steps.length - 1 && <ArrowRight size={16} aria-hidden="true" className="absolute -right-3.5 top-6 z-10 hidden rounded-full bg-white text-brand-700 md:block" />}
  </li>)}</ol>
}

function Timeline({ events }) {
  const tc = useContentText()
  return <ol className="grid">{events.map((event, index) => <li key={`${event.at}-${event.label}`} className="relative grid grid-cols-[1rem_minmax(0,1fr)] gap-3 pb-4 last:pb-0 sm:grid-cols-[minmax(5rem,9rem)_1rem_minmax(0,1fr)]">
    <span className="hidden pt-0.5 text-right font-mono text-xs leading-5 text-slate-700 sm:block">{tc(event.at)}</span>
    <span aria-hidden="true" className="relative flex justify-center">{index < events.length - 1 && <span className="absolute -bottom-5 top-2 w-px bg-line-strong" />}<span className={`relative mt-1.5 h-2.5 w-2.5 rounded-full ${DOT[event.tone] ?? DOT.data}`} /></span>
    <span className="min-w-0"><span className="block font-mono text-xs leading-5 text-slate-700 sm:hidden">{tc(event.at)}</span><span className="text-sm leading-6 text-ink-secondary">{tc(event.label)}</span></span>
  </li>)}</ol>
}

function Tree({ nodes, root = true }) {
  const tc = useContentText()
  return <ul className={root ? 'text-sm' : 'ml-2 border-l border-line-strong pl-4'}>{nodes.map(node => <li key={node.label} className="py-1">
    <span className="inline-block break-words rounded border border-line bg-surface-page px-2 py-0.5 font-mono text-xs leading-5 text-ink">{tc(node.label)}</span>
    {node.children?.length > 0 && <Tree nodes={node.children} root={false} />}
  </li>)}</ul>
}

const TYPES = { layout: ({ segments }) => <Layout segments={segments} />, flow: ({ steps }) => <Flow steps={steps} />, timeline: ({ events }) => <Timeline events={events} />, tree: ({ nodes }) => <Tree nodes={nodes} /> }

export default function Diagram({ diagram }) {
  const { t } = useI18n(), tc = useContentText(), Body = TYPES[diagram.type]
  return <figure className="mt-5 min-w-0 rounded-md border border-line p-4 sm:p-5">
    <p className="text-xs font-semibold text-brand-700">{t('How it is built')}</p>
    <p className="mb-4 mt-1 font-semibold text-ink">{tc(diagram.title)}</p>
    <Body {...diagram} />
    <figcaption className="mt-4 border-t border-line pt-3 text-xs leading-5 text-slate-600">{tc(diagram.alt)}</figcaption>
  </figure>
}
