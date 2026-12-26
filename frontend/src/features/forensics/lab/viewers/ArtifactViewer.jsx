import { Suspense, useEffect, useState } from 'react'
import { useI18n } from '../../../../i18n/index.jsx'
import { downloadBlob } from '../../../../lib/download.js'
import { useDisplay } from '../display.js'
import { useLab } from '../store.js'
import { useOp } from '../useOp.js'
import { BookmarkButton, Loading, Problem, formatBytes } from '../parts.jsx'
import Overview from './Overview.jsx'
import { VIEWS } from './registry.js'

/** One opened artifact: identity first, then the views its content supports. */
export default function ArtifactViewer({ target, focus = null }) {
  const { t } = useI18n()
  const level = useLab(state => state.manifest.level)
  const call = useLab(state => state.call)
  const advanced = useDisplay(state => state.advanced) ?? level !== 'beginner'
  const { value: stat, error } = useOp('fs.stat', { ref: target })
  const wanted = useLab(state => state.view)
  const [picked, setPicked] = useState(wanted)
  const [hexAt, setHexAt] = useState(0)
  const [problem, setProblem] = useState('')
  // Recovered rows and rows changed by a log are not in the record list, only in the table view. A cited frame opens with its details.
  useEffect(() => { if (wanted) setPicked(wanted); else if (focus) setPicked(/#recovered\/|@(?:wal|journal)$/.test(focus) ? 'tables' : /#frame\/\d+$/.test(focus) ? 'packets' : 'records') }, [focus, wanted])
  if (error) return <div className="p-4"><Problem>{error}</Problem></div>
  if (!stat) return <Loading />
  if (stat.dir) return <p className="wb-note p-4">{t('This is a folder. Open the files inside it from the evidence tree.')}</p>
  const views = VIEWS.filter(view => view.when(stat) && (!view.advanced || advanced || view.id === picked))
  const active = ['packets', 'records'].reduce((found, id) => found ?? views.find(view => view.id === id), views.find(view => view.id === picked)) ?? views[0]
  const Body = active.load
  const openHex = offset => { setHexAt(offset); setPicked('hex') }
  async function download() { try { const file = await call('fs.download', { ref: target }); downloadBlob(new Blob([file.bytes]), file.name) } catch (failure) { setProblem(failure.message) } }
  return <div className="flex h-full min-h-0 flex-col">
    <div className="wb-crumbs"><strong className="text-[color:var(--wb-text)]">{stat.name}</strong><span className="wb-mono break-all">{target}</span><span>{stat.kind.label}</span><span>{formatBytes(stat.size)}</span>
      <span className="ml-auto flex gap-1"><BookmarkButton refValue={target} label={stat.name} /><button type="button" className="wb-button" onClick={download}>{t('Download copy')}</button></span></div>
    <div className="wb-panel-tabs" role="tablist" aria-label={t('Views of this artifact')}>{views.map(view => <button key={view.id} type="button" role="tab" aria-selected={active === view} className="wb-panel-tab" onClick={() => setPicked(view.id)}>{t(view.label)}</button>)}</div>
    <div className="wb-panel-body" role="tabpanel" aria-label={t(active.label)}>
      <Problem>{problem}</Problem>
      <Suspense fallback={<Loading />}>{Body ? <Body target={target} type={stat.kind.type} stat={stat} focus={focus} start={hexAt} onOffset={openHex} /> : <Overview stat={stat} />}</Suspense>
    </div>
  </div>
}
