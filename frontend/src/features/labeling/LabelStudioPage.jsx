import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import content from '@content/label-studio.json'
import { useI18n } from '../../i18n/index.jsx'
import { downloadBlob, downloadText } from '../../lib/download.js'
import { sourcePack } from '../../lib/sourcePack.js'
import { Button } from '../../ui/index.js'
import ReadingTrack from '../courses/ReadingTrack.jsx'
import SandboxBenchLayout from '../sandbox/SandboxBenchLayout.jsx'
import { getLabFiles } from './companions.js'
import LabelingStudio from './LabelingStudio.jsx'

export const LABEL_STUDIO_COURSES = content.courses
const TITLES = Object.fromEntries(LABEL_STUDIO_COURSES.map(course => [course.id, course.title]))
const codeClass = 'max-h-[28rem] max-w-full overflow-auto rounded-md border border-line bg-slate-50 p-4 font-mono text-xs leading-6 text-slate-800'
const fieldClass = 'w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500'

function LabFiles({ course }) {
  const { t } = useI18n()
  const files = useMemo(() => getLabFiles(course), [course])
  const [name, setName] = useState('README.md'), [notice, setNotice] = useState('')
  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('unavailable')
      await navigator.clipboard.writeText(files[name])
      setNotice('File copied.')
    } catch { setNotice('Copy is unavailable. Select the text or download the file.') }
  }
  return <div className="space-y-3">
    <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{t('Label Studio lab files')}</p>
    <p className="text-sm leading-6 text-ink-secondary">{t('Configuration, tasks and scripts for the guided lab in your own Label Studio. Scripts run on your computer; VoltQuest never runs them.')}</p>
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-0 basis-full text-sm font-medium sm:flex-1 sm:basis-60">{t('Lab file')}<select className={`${fieldClass} mt-1`} value={name} onChange={event => { setName(event.target.value); setNotice('') }}>{Object.keys(files).map(file => <option key={file}>{file}</option>)}</select></label>
      <Button variant="secondary" onClick={copy}>{t('Copy file')}</Button>
      <Button variant="secondary" onClick={() => { if (!downloadText(files[name], name.split('/').at(-1))) setNotice('Download is unavailable in this browser.') }}>{t('Download file')}</Button>
      <Button onClick={() => { if (!downloadBlob(sourcePack(files), `${course.id}-lab.zip`)) setNotice('Download is unavailable in this browser.') }}>{t('Download lab ZIP')}</Button>
    </div>
    <p role="status" className="text-sm text-brand-700">{notice && t(notice)}</p>
    <pre className={codeClass} tabIndex={0} aria-label={t('Lab file contents')}><code>{files[name]}</code></pre>
  </div>
}

function CourseLab({ course }) {
  const { t } = useI18n()
  return <div className="space-y-6 border-t border-line pt-5">
    <LabFiles course={course} />
    <div className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{t('Practice in the browser')}</p>
      <ol className="list-decimal space-y-2 pl-5 text-sm leading-6">{course.practice.map(item => <li key={item}>{item}</li>)}</ol>
      <LabelingStudio key={course.id} initialLesson={course.id} titles={TITLES} />
      <p className="text-sm"><Link className="font-medium text-brand-700 underline" to={`/sandbox?bench=label-studio&lesson=${course.id}`} target="_blank" rel="noopener noreferrer">{t('Open a sandbox copy in a new tab')}</Link></p>
    </div>
  </div>
}

function StageOverview() {
  const { t } = useI18n()
  return <section className="mb-6 rounded-lg border border-line bg-white p-5 sm:p-6" aria-label={t('Learning path stages')}>
    <div className="grid gap-5 md:grid-cols-4">{content.stages.map(stage => <div key={stage.id}><p className="font-mono text-xs text-brand-700">{stage.range}</p><h2 className="mt-2 font-semibold">{t(stage.title)}</h2><p className="mt-2 text-sm leading-6 text-ink-secondary">{t(stage.summary)}</p></div>)}</div>
  </section>
}

const track = {
  base: '/label-studio',
  courses: LABEL_STUDIO_COURSES,
  reviewedAt: content.reviewedAt,
  tag: 'Label Studio',
  difficulties: ['Fundamental', 'Intermediate', 'Advanced'],
  haystack: 'label studio data labeling labelling annotation annotate dataset ai machine learning training classification ner entity bounding box yolo coco segmentation polygon keypoint audio video time series llm rlhf preference agreement kappa export sdk api webhook ml backend active learning',
  eyebrow: 'Data labeling for AI with Label Studio',
  title: 'Label data and train models with Label Studio',
  intro: 'Plan a dataset, install Label Studio, write labeling configurations and label text, images, audio, video, time series and LLM data. Then measure quality, export to YOLO, COCO, CoNLL and JSON, train and evaluate a model, connect an ML backend and run active learning loops.',
  metrics: '{courses} courses · {lessons} section checkpoints · {exams} exams · in-browser practice studio',
  continueLabel: 'Continue the labeling path',
  capstoneId: 'ls-capstone',
  capstoneLabel: 'Jump to the raw-data-to-model capstone',
  allLabel: 'All Label Studio courses',
  searchLabel: 'Search Label Studio courses',
  benchHref: '/sandbox?bench=label-studio',
  benchLabel: 'Open the labeling studio',
  disclosure: 'The guided labs use your own Label Studio Community 1.23.2 (pip or Docker). The practice studio on each course is a teaching subset that runs in this browser: it renders common tags, stores results in Label Studio JSON format and converts exports with a port of Label Studio\'s converter, but it is not Label Studio, fetches no external images or URLs and sends nothing to a server. Features of the paid editions are marked as such.',
  labNote: 'Do these steps in your own Label Studio with the lab files below. Step checks record your own progress for this visit; the practice studio underneath lets you try the same ideas in the browser.',
  langNote: 'Label Studio course narratives, questions, lab files and studio messages are currently in English. Interface controls and learning rewards support Indonesian.',
  reviewedNote: 'Label Studio documentation reviewed on {date} against Label Studio 1.23.2 and label-studio-sdk 2.1.6.',
  Lab: CourseLab,
  hubExtra: <StageOverview />,
}

export default function LabelStudioPage({ sandbox = false }) {
  const { t } = useI18n()
  const [search] = useSearchParams()
  if (sandbox) {
    const lesson = LABEL_STUDIO_COURSES.find(item => item.id === search.get('lesson'))
    return <SandboxBenchLayout bench="label-studio"
      description={t('Write a labeling configuration, label tasks, inspect Label Studio-format results, convert exports, check agreement and train a small text model — a teaching subset that runs in this browser.')}
      courseLink={lesson ? `/label-studio/${lesson.id}` : '/label-studio'} courseLinkLabel={t(lesson ? 'Back to the course' : 'All Label Studio courses')}>
      <LabelingStudio key={lesson?.id ?? 'free'} initialLesson={lesson?.id ?? 'ls-foundations'} titles={TITLES} free />
    </SandboxBenchLayout>
  }
  return <ReadingTrack track={track} />
}
