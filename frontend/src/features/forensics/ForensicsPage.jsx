import { Suspense, lazy } from 'react'
import { useParams } from 'react-router-dom'
import { useI18n } from '../../i18n/index.jsx'
import { AppHeader } from '../workspace/AppHeader.jsx'
import CourseRewards from '../courses/CourseRewards.jsx'
import { COURSE_BY_ID, HUB, LEVEL_BY_ID } from './content.js'
import { LanguageNotice, TextLink, panelClass } from './components.jsx'
import ForensicsHub from './ForensicsHub.jsx'
import ForensicsLevel from './ForensicsLevel.jsx'
import ForensicsCourse from './ForensicsCourse.jsx'

const ToolGuides = lazy(() => import('./ToolGuides.jsx'))
const PythonLab = lazy(() => import('./python/PythonLab.jsx'))

function Loading() {
  const { t } = useI18n()
  return <p className={`${panelClass} text-sm text-slate-600`} role="status">{t('Loading…')}</p>
}

/**
 * Digital Forensics academy (docs/DIGITAL_FORENSICS.md): /digital-forensics, /digital-forensics/<level>,
 * /digital-forensics/<courseId>, /digital-forensics/tools[/<toolId>] and /digital-forensics/python[/<exerciseId>].
 */
export default function ForensicsPage() {
  const { t } = useI18n()
  const { courseId: slug, itemId } = useParams()
  const level = LEVEL_BY_ID[slug], course = COURSE_BY_ID[slug]
  const page = !slug ? <ForensicsHub />
    : slug === 'tools' ? <ToolGuides toolId={itemId} />
      : slug === 'python' ? <PythonLab exerciseId={itemId} />
        : level ? <ForensicsLevel key={slug} level={level} />
          : course ? <ForensicsCourse key={slug} course={course} />
            : <><h1 className="text-2xl font-semibold">{t('Course not found')}</h1><p className="mt-4"><TextLink to={HUB}>{t('Digital forensics academy')}</TextLink></p></>
  return <div className="min-h-screen bg-surface-page"><AppHeader /><main className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
    <CourseRewards />
    <LanguageNotice />
    <Suspense fallback={<Loading />}>{page}</Suspense>
  </main></div>
}
