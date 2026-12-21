import { Link, useParams } from 'react-router-dom'
import { useI18n } from '../../i18n/index.jsx'
import { AppHeader } from '../workspace/AppHeader.jsx'
import CourseRewards from '../courses/CourseRewards.jsx'
import { COURSE_BY_ID, LEVEL_BY_ID } from './content.js'
import { linkClass } from './components.jsx'
import CryptoHub from './CryptoHub.jsx'
import CryptoLevel from './CryptoLevel.jsx'
import CryptoCourse from './CryptoCourse.jsx'
import CryptoBench from './CryptoBench.jsx'

/**
 * Cryptography Engineering Academy (docs/CRYPTOGRAPHY.md): /cryptography, /cryptography/<level>,
 * /cryptography/<courseId> and the sandbox bench (/sandbox?bench=cryptography).
 */
export default function CryptographyPage({ sandbox = false }) {
  const { t, locale } = useI18n()
  const { courseId: slug } = useParams()
  if (sandbox) return <CryptoBench />
  const level = slug ? LEVEL_BY_ID[slug] : null
  const course = slug && !level ? COURSE_BY_ID[slug] : null
  const notice = locale !== 'en' && <p className="mb-5 text-sm leading-6 text-slate-600">{t('Cryptography course narratives, questions and code are in English. Navigation, controls, course titles and summaries are translated.')}</p>
  return <div className="min-h-screen bg-surface-page"><AppHeader /><main className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
    <CourseRewards />
    {notice}
    {slug && !level && !course
      ? <><h1 className="text-2xl font-semibold">{t('Course not found')}</h1><Link to="/cryptography" className={`${linkClass} mt-4 inline-block`}>{t('All cryptography courses')}</Link></>
      : level ? <CryptoLevel key={level.id} level={level} /> : course ? <CryptoCourse key={course.id} course={course} /> : <CryptoHub />}
  </main></div>
}
