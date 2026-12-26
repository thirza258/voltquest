import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Download, FlaskConical } from 'lucide-react'
import { useI18n } from '../../i18n/index.jsx'
import { COURSES, HUB, SYSTEM_LABELS, TOOLS, TOOL_BY_ID, courseHref, toolHref } from './content.js'
import { CaseTag, Crumbs, ExternalLink, LevelChip, Notice, TextLink, cardClass, linkClass, panelClass, primaryButton, secondaryButton } from './components.jsx'
import { CASE_BY_ID, labHref, packUrl } from './lab/packs.js'
import { useOverlay } from './overlay.js'
import { FORENSICS_PAGES } from './seo.js'
import { useToolGuides } from './useAcademy.js'

const preClass = 'mt-2 max-w-full overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-line bg-slate-50 p-4 font-mono text-xs leading-6 text-slate-800'
const PAGE = FORENSICS_PAGES['/digital-forensics/tools']

function Guide({ tool }) {
  const { t } = useI18n(), tc = useOverlay('tools', tool.id), heading = useRef(null)
  const pack = CASE_BY_ID[tool.exercise.pack], courses = COURSES.filter(course => course.tools.includes(tool.id)), index = TOOLS.findIndex(item => item.id === tool.id)
  useEffect(() => { heading.current?.focus() }, [tool.id])
  return <>
    <Crumbs items={[{ label: 'Digital forensics academy', to: HUB }, { label: 'External tool guides', to: toolHref() }, { label: tool.title }]} />
    <header className="my-7 max-w-4xl"><p className="text-sm font-semibold text-brand-700">{t(tool.use)}</p><h1 ref={heading} tabIndex={-1} className="mt-2 text-3xl font-semibold tracking-tight outline-none sm:text-4xl">{tool.title}</h1><p className="mt-4 leading-7 text-ink-secondary">{tc(tool.summary)}</p>
      <dl className="mt-5 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">{[['Version covered', tool.version], ['Released', tool.released], ['License', tool.license], ['Systems', tool.systems.map(id => t(SYSTEM_LABELS[id])).join(', ')]].map(([label, value]) => <div key={label}><dt className="text-xs text-slate-600">{t(label)}</dt><dd className="mt-0.5 font-medium">{value}</dd></div>)}</dl>
      <p className="mt-4 text-sm"><ExternalLink href={tool.homepage}>{t('Official site')}</ExternalLink></p>
    </header>
    <div className="space-y-6">
      <section className={panelClass} aria-labelledby="tool-install"><h2 id="tool-install" className="text-xl font-semibold">{t('Installation')}</h2>
        <p className="mt-2 text-sm leading-6 text-ink-secondary">{t('Download only from the official source and compare the published checksum or signature. Versions change: read the release notes when yours is newer.')}</p>
        {tool.install.map(item => <div key={item.system} className="mt-5"><h3 className="font-semibold">{t(SYSTEM_LABELS[item.system])}</h3><p className="mt-1 text-sm leading-6 text-ink-secondary">{tc(item.text)}</p>{item.command && <pre className={preClass} tabIndex={0}>{item.command}</pre>}</div>)}
        <h3 className="mt-6 font-semibold">{t('Check the installation')}</h3><pre className={preClass} tabIndex={0}>{tool.check.command}</pre><p className="mt-2 text-sm leading-6 text-ink-secondary">{tc(tool.check.expected)}</p>
      </section>
      <section className={panelClass} aria-labelledby="tool-exercise"><h2 id="tool-exercise" className="text-xl font-semibold">{t('Guided exercise')}</h2>
        {pack && <p className="mt-3 flex flex-wrap items-center gap-2 text-sm"><CaseTag>{pack.code}</CaseTag><LevelChip level={pack.level} /><span>{t(pack.title)}</span></p>}
        <h3 className="mt-3 text-lg font-semibold">{tc(tool.exercise.title)}</h3>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-ink-secondary">{tool.exercise.steps.map(step => <li key={step}>{tc(step)}</li>)}</ol>
        {tool.exercise.command && <pre className={preClass} tabIndex={0}>{tool.exercise.command}</pre>}
        <div className="mt-4 flex flex-wrap gap-3">{pack && <a href={packUrl(pack.id)} download={`${pack.id}.zip`} className={primaryButton}><Download size={16} aria-hidden="true" />{t('Sample evidence ({size} KB)', { size: Math.max(1, Math.round(pack.packBytes / 1024)) })}</a>}{pack && <Link to={labHref(pack.id)} className={secondaryButton}><FlaskConical size={16} aria-hidden="true" />{t('Same evidence in the browser lab')}</Link>}</div>
        <h3 className="mt-6 font-semibold">{t('Expected output')}</h3><pre className={preClass} tabIndex={0}>{tool.exercise.expected}</pre><p className="mt-1 text-xs text-slate-600">{tc(tool.exercise.provenance)}</p>
      </section>
      <section className={panelClass} aria-labelledby="tool-differences"><h2 id="tool-differences" className="text-xl font-semibold">{t('How it differs from the browser lab')}</h2>
        <dl className="mt-4 divide-y divide-line">{tool.differences.map(item => <div key={item.topic} className="grid gap-2 py-4 text-sm leading-6 first:pt-0 last:pb-0 md:grid-cols-3 md:gap-6"><dt className="font-semibold">{tc(item.topic)}</dt><dd className="text-ink-secondary"><span className="block text-xs font-semibold text-slate-600">{t('VoltQuest lab')}</span>{tc(item.lab)}</dd><dd className="text-ink-secondary"><span className="block text-xs font-semibold text-slate-600">{tool.title}</span>{tc(item.tool)}</dd></div>)}</dl>
      </section>
      <section className={panelClass} aria-labelledby="tool-trouble"><h2 id="tool-trouble" className="text-xl font-semibold">{t('Troubleshooting')}</h2><dl className="mt-4 space-y-4 text-sm leading-6">{tool.troubleshooting.map(item => <div key={item.problem}><dt className="font-semibold">{tc(item.problem)}</dt><dd className="mt-1 text-ink-secondary">{tc(item.fix)}</dd></div>)}</dl></section>
      <section className={panelClass} aria-labelledby="tool-more"><h2 id="tool-more" className="text-xl font-semibold">{t('Courses and sources')}</h2>
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">{courses.map(course => <li key={course.id}><Link className={linkClass} to={courseHref(course.id)}>{t(course.title)}</Link></li>)}</ul>
        <ul className="mt-4 space-y-2 border-t border-line pt-4 text-sm">{tool.sources.map(source => <li key={source.url}><ExternalLink href={source.url}>{source.title}</ExternalLink></li>)}</ul>
        <p className="mt-3 text-xs text-slate-600">{t('Version information checked on {date}.', { date: tool.checkedAt })}</p>
      </section>
    </div>
    <nav className="mt-8 flex flex-wrap justify-between gap-4 border-t border-line pt-5 text-sm" aria-label={t('Tool navigation')}><TextLink to={toolHref(TOOLS[index - 1]?.id)}>{TOOLS[index - 1] ? `← ${TOOLS[index - 1].title}` : t('External tool guides')}</TextLink><TextLink to={toolHref(TOOLS[index + 1]?.id)}>{TOOLS[index + 1] ? `${TOOLS[index + 1].title} →` : t('External tool guides')}</TextLink></nav>
  </>
}

/** /digital-forensics/tools and /digital-forensics/tools/<toolId> (PRD §9). */
export default function ToolGuides({ toolId = null }) {
  const { t } = useI18n(), { value: guides, failed, retry } = useToolGuides()
  if (toolId && TOOL_BY_ID[toolId]) {
    const tool = guides?.find(item => item.id === toolId)
    if (tool) return <Guide key={toolId} tool={tool} />
    return <div className={panelClass} role="status">{failed ? <><p className="text-sm">{t('This guide could not be loaded. Check your connection.')}</p><button type="button" className={`${linkClass} mt-2 text-sm`} onClick={retry}>{t('Try again')}</button></> : <p className="text-sm text-slate-600">{t('Loading…')}</p>}</div>
  }
  return <>
    <Crumbs items={[{ label: 'Digital forensics academy', to: HUB }, { label: 'External tool guides' }]} />
    <header className="my-7 max-w-3xl"><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{t('External tool guides')}</h1><p className="mt-4 leading-7 text-ink-secondary">{t(PAGE.description)}</p></header>
    <div className="mb-6"><Notice>{t('Using these tools is optional: every course and investigation works in the browser alone. VoltQuest is not affiliated with their authors. Names and trademarks belong to their owners.')}</Notice></div>
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{TOOLS.map(tool => <li key={tool.id} className="flex"><Link to={toolHref(tool.id)} className={`${cardClass} w-full`}><h2 className="text-lg font-semibold">{tool.title}</h2><p className="mt-1 flex-1 text-sm leading-6 text-ink-secondary">{t(tool.use)}</p><p className="mt-3 text-xs text-slate-600">{tool.systems.map(id => t(SYSTEM_LABELS[id])).join(', ')}</p></Link></li>)}</ul>
  </>
}
