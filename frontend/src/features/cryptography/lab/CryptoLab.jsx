import { Link } from 'react-router-dom'
import { useI18n } from '../../../i18n/index.jsx'
import { ThemeToggle, useWorkbenchTheme } from '../../sandbox/ide/Workbench.jsx'
import { useLab } from './useLab.js'
import { CompareView, ExplainPanel, LabelChips, LabToolbar, ParamsForm, ResultView } from './LabParts.jsx'
import { TOOL_BY_ID } from './registry.js'
import '../../sandbox/ide/workbench.css'

/** A course's interactive lab: the tool with the course preset, experiment controls and results. */
export default function CryptoLab({ courseId, lab: labSpec }) {
  const { t } = useI18n()
  const [theme, toggleTheme] = useWorkbenchTheme()
  const lab = useLab({ toolId: labSpec.tool, preset: labSpec.preset })
  const meta = TOOL_BY_ID[labSpec.tool]
  return <div className="wb-ide cl-embed" data-theme={theme} data-crypto-tool={labSpec.tool}>
    <div className="cl-lab">
      <div className="cl-head">
        <div><p className="cl-hint">{t('Interactive lab')} · {t(meta.title)}</p><h2>{t(labSpec.title)}</h2></div>
        <div className="flex items-center gap-2"><LabelChips labels={meta.labels} /><ThemeToggle theme={theme} onToggle={toggleTheme} /></div>
      </div>
      <p className="cl-brief">{t(labSpec.brief)}</p>
      {lab.loadError ? <p className="cl-error" role="alert">{t(lab.loadError)}</p> : !lab.tool ? <p className="cl-hint" role="status">{t('Loading the lab…')}</p> : <>
        <ParamsForm lab={lab} />
        <LabToolbar lab={lab} />
        {lab.pinned ? <CompareView lab={lab} /> : <ResultView lab={lab} />}
        {lab.explain && <ExplainPanel lab={lab} />}
      </>}
      <p className="cl-hint">
        <Link className="cl-link" to={`/sandbox?bench=cryptography&lesson=${courseId}`}>{t('Open this lab in the cryptography sandbox')}</Link>
        {' · '}{t('Everything runs in this browser tab. Nothing you type is sent to a server.')}
      </p>
    </div>
  </div>
}
