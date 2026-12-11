import { useEffect, useMemo, useState } from 'react'
import { useI18n } from '../../i18n/index.jsx'
import { Badge, Button } from '../../ui/index.js'
import { api, ApiError } from '../../api/client.js'
import { usePlayerStore } from '../../store/playerStore.js'
import { applyProposal, assistantContext, explainCircuit, reviewDesign } from '../../engine/pcb/assistant.js'

function Answer({ text }) {
  return String(text).split(/```[^\n]*\n([\s\S]*?)```/g).map((part, index) => index % 2
    ? <pre key={index} className="mt-2 max-w-full overflow-x-auto rounded border border-line bg-surface-sunken p-2 text-xs"><code>{part}</code></pre>
    : <span key={index} className="whitespace-pre-wrap break-words">{part}</span>)
}

export default function AssistantPanel({ project, netlist, erc = [], drc = [], simulation, onChange, onRunAnalysis, onNotice }) {
  const { t, locale } = useI18n()
  const [rejected, setRejected] = useState([])
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState([])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState(null)
  const explanation = useMemo(() => explainCircuit(project, netlist, simulation), [project, netlist, simulation])
  const findings = useMemo(() => reviewDesign(project, netlist, { erc, drc, simulation }), [project, netlist, erc, drc, simulation])
  const visible = findings.filter((finding) => !rejected.includes(finding.id))

  useEffect(() => { let live = true; api.assistant.status().then((result) => { if (live) setStatus(Boolean(result.enabled)) }).catch(() => { if (live) setStatus(false) }); return () => { live = false } }, [])

  function approve(finding) {
    if (finding.proposal?.kind === 'run_analysis') { onRunAnalysis?.(finding.proposal.analysis ?? 'op'); setRejected((current) => [...current, finding.id]); return }
    try {
      const next = applyProposal(project, finding.proposal)
      onChange(next)
      setRejected((current) => [...current, finding.id])
      onNotice?.(t('Proposal applied. Review the updated schematic and rerun validation.'))
    } catch (failure) { onNotice?.(failure.message, 'error') }
  }

  async function ask(event) {
    event.preventDefault()
    const text = question.trim()
    if (!text || pending) return
    setPending(true); setError('')
    const history = messages.slice(-6).map((message) => ({ role: message.role, content: message.text }))
    setMessages((current) => [...current, { role: 'user', text }])
    setQuestion('')
    try {
      if (!usePlayerStore.getState().token) await usePlayerStore.getState().ensureGuest()
      const reply = await api.assistant.chat({ question: text, locale, history, context: assistantContext(project, netlist, { erc, drc, simulation }) })
      setMessages((current) => [...current, { role: 'assistant', text: reply.answer }])
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : ''
      setError(code === 'assistant_not_configured' ? t('The live AI tutor is not configured. The grounded review above still works.') : code === 'assistant_rate_limited' ? t('The assistant is busy. Wait a minute and try again.') : t('The assistant could not answer. Check your connection and try again.'))
    } finally { setPending(false) }
  }

  return <div className="space-y-4">
    <section className="rounded-lg border border-line bg-white p-4">
      <div className="flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold">{t('Ground project explanation')}</h2><Badge tone="success">{t('No AI required')}</Badge></div>
      <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{explanation}</p>
      <p className="mt-2 text-xs text-slate-600">{t('This explanation is generated from the current schematic, netlist, layout and last simulation result. It does not claim measurements that were not run.')}</p>
    </section>

    <section className="rounded-lg border border-line bg-white p-4">
      <h2 className="text-base font-semibold">{t('Design review proposals')} <span className="text-slate-500">({visible.length})</span></h2>
      <p className="mt-1 text-xs leading-5 text-slate-600">{t('Every suggestion is a proposal. Nothing changes until you approve it. Approved changes enter the normal undo history and must be revalidated.')}</p>
      {visible.length ? <ul className="mt-3 space-y-3">{visible.map((finding) => <li key={finding.id} className={`rounded-lg border p-3 ${finding.severity === 'error' ? 'border-rose-200 bg-rose-50' : finding.severity === 'warning' ? 'border-amber-200 bg-amber-50' : 'border-line bg-white'}`}>
        <div className="flex flex-wrap items-center gap-2"><Badge tone={finding.severity === 'error' ? 'danger' : finding.severity === 'warning' ? 'warning' : 'brand'}>{t(finding.severity)}</Badge><h3 className="min-w-0 flex-1 font-semibold">{finding.title}</h3></div>
        <p className="mt-2 text-sm leading-6 text-slate-700">{finding.detail}</p>
        {finding.evidence && <details className="mt-2 text-xs text-slate-600"><summary className="cursor-pointer font-medium">{t('Evidence used')}</summary><pre className="mt-1 max-w-full overflow-x-auto rounded border border-line bg-white p-2">{JSON.stringify(finding.evidence, null, 2)}</pre></details>}
        {finding.proposal && <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" onClick={() => approve(finding)}>{t(finding.proposal.kind === 'run_analysis' ? 'Run this analysis' : 'Approve change')}</Button><Button size="sm" variant="secondary" onClick={() => setRejected((current) => [...current, finding.id])}>{t('Reject')}</Button></div>}
      </li>)}</ul> : <p className="mt-2 text-sm text-slate-600">{t('No proposals at the moment. Rerun ERC, DRC and a simulation after changes.')}</p>}
    </section>

    <section className="rounded-lg border border-line bg-white p-4">
      <div className="flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold">{t('Live tutor')}</h2><Badge tone={status ? 'success' : 'neutral'}>{status == null ? t('Checking') : status ? t('Configured') : t('Not configured')}</Badge></div>
      <p className="mt-1 text-xs leading-5 text-slate-600">{t('The live tutor receives the same bounded project snapshot as the review above: components, nets, board, placements, recent simulation summary and validation findings. It never receives your account data or saved projects, and it cannot edit the project.')}</p>
      <div className="mt-3 max-h-80 space-y-3 overflow-y-auto" aria-live="polite">{messages.map((message, index) => <div key={index} className={`rounded-lg p-3 text-sm leading-6 ${message.role === 'user' ? 'ml-6 bg-teal-50' : 'mr-6 border border-line bg-slate-50'}`}><p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t(message.role === 'user' ? 'You' : 'Tutor')}</p><Answer text={message.text} /></div>)}</div>
      <form className="mt-3 flex flex-col gap-2" onSubmit={ask}><label className="text-sm font-medium" htmlFor="pcb-question">{t('Ask about this project')}</label><textarea id="pcb-question" className="min-h-20 w-full rounded border border-line p-2 text-sm" value={question} maxLength={2000} onChange={(event) => setQuestion(event.target.value)} placeholder={t('Why is this node at this voltage? What should I check before routing?')} /><div className="flex flex-wrap items-center gap-2"><Button type="submit" disabled={pending || !status}>{t(pending ? 'Thinking…' : 'Ask the tutor')}</Button>{!status && <span className="text-xs text-slate-600">{t('The deterministic review and proposals work without a provider key.')}</span>}</div></form>
      {error && <p role="alert" className="mt-2 text-xs text-rose-700">{error}</p>}
    </section>
  </div>
}
