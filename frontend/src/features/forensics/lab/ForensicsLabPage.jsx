import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useI18n } from '../../../i18n/index.jsx'
import SandboxBenchLayout from '../../sandbox/SandboxBenchLayout.jsx'
import CaseManager from './CaseManager.jsx'
import CaseWorkbench from './CaseWorkbench.jsx'
import { CASE_BY_ID } from './packs.js'
import { useLab } from './store.js'

/** /forensics-lab: the case manager, or one open case with `?case=<id>` (and `&course=<id>` for a course exercise). */
export default function ForensicsLabPage() {
  const { t } = useI18n()
  const [search, setSearch] = useSearchParams()
  const id = search.get('case'), known = CASE_BY_ID[id], exercise = search.get('course')
  const { open, close } = useLab.getState()
  useEffect(() => { if (!known) return undefined; void open(id, exercise); return () => close() }, [known, id, exercise, open, close])
  const course = exercise ? `/digital-forensics/${exercise}` : '/digital-forensics'
  if (!known) return <SandboxBenchLayout bench="forensics" description={t('Open a case, preserve the evidence, examine it and write a report. Evidence is synthetic, stays in this tab and is never executed.')} courseLink="/digital-forensics" courseLinkLabel={t('Digital forensics academy')}><CaseManager onOpen={(next, chosen) => setSearch({ case: next, ...(chosen ? { course: chosen } : {}) })} /></SandboxBenchLayout>
  return <SandboxBenchLayout bench="forensics" variant="app" courseLink={course} courseLinkLabel={exercise ? t('Back to the course') : t('Digital forensics academy')}><CaseWorkbench onExit={() => setSearch({})} /></SandboxBenchLayout>
}
