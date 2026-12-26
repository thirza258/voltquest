import { useState } from 'react'
import { useI18n } from '../../../../i18n/index.jsx'
import { useLab } from '../store.js'
import { useOp } from '../useOp.js'
import { BookmarkButton, CopyValue, Empty, Loading, Problem, RefLink, Stamp, Warnings, formatBytes } from '../parts.jsx'

function Section({ id, title, note, children }) {
  const { t } = useI18n()
  return <section aria-labelledby={id}><h3 id={id} className="text-xs font-bold">{t(title)}</h3>{note && <p className="wb-note mt-1">{t(note)}</p>}<div className="mt-2 overflow-x-auto">{children}</div></section>
}

/** Signature check without network access: the body hash always, the signature once the key record is given. */
function Dkim({ target }) {
  const { t } = useI18n()
  const [draft, setDraft] = useState('')
  const [record, setRecord] = useState('')
  const { value, error } = useOp('mail.dkim', { ref: target, record })
  const word = { valid: t('valid'), invalid: t('invalid'), 'not checked': t('not checked') }
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  return <Section id="fx-dkim" title="DKIM signatures" note="A valid signature shows that a holder of the domain's key signed these header fields and this body. It says nothing about honest intentions.">
    <table className="wb-table"><thead><tr><th>{t('Signing domain')}</th><th>{t('Key record')}</th><th>{t('Signed fields')}</th><th>{t('Body hash')}</th><th>{t('Signature')}</th></tr></thead><tbody>{value.map(item => <tr key={item.n}><td>{item.domain}</td><td className="wb-mono break-all">{item.dnsName}</td><td className="fx-wrap">{item.signedHeaders.join(', ')}</td><td className={item.bodyHash.ok ? 'is-ok' : 'is-danger'}>{item.bodyHash.ok ? t('matches') : t('does not match')}</td><td><span className={item.signature === 'valid' ? 'is-ok' : item.signature === 'invalid' ? 'is-danger' : 'is-warn'}>{word[item.signature]}</span>{item.reason && <span className="wb-note block">{t(item.reason)}</span>}</td></tr>)}</tbody></table>
    <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); setRecord(draft) }}><label className="wb-field min-w-0 flex-1">{t('DNS record of the key (TXT)')}<input className="wb-mono" value={draft} placeholder="v=DKIM1; k=rsa; p=…" onChange={event => setDraft(event.target.value)} /></label><button type="submit" className="wb-button">{t('Check signature')}</button></form>
  </Section>
}

/** Identity fields, delivery route, authentication results, parts and links of one message. HTML is shown as text only. */
export default function MailView({ target }) {
  const { t } = useI18n()
  const openRef = useLab(state => state.openRef)
  const { value, error } = useOp('mail.message', { ref: target })
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  const { summary } = value
  const facts = [['From', summary.from], ['Sender', summary.sender], ['Reply-To', summary.replyTo], ['Return-Path', summary.returnPath], ['To', summary.to], ['Cc', summary.cc], ['Subject', summary.subject], ['Date', summary.date], ['Message-ID', summary.messageId], ['In-Reply-To', summary.inReplyTo], ['X-Mailer / User-Agent', summary.program], ['X-Originating-IP', summary.originatingIp]].filter(([, content]) => content)
  return <div className="space-y-5">
    <Warnings items={value.warnings} />
    <Section id="fx-mail" title="Message" note="The sender's program writes these fields. Only the fields added by servers you trust are independent of the sender.">
      <dl className="fx-facts">{facts.map(([name, content]) => <div key={name} className="contents"><dt className="wb-mono">{name}</dt><dd className="break-all">{content}{name === 'Date' && summary.dateMs !== null && <span className="wb-note ml-2"><Stamp ms={summary.dateMs} /></span>}</dd></div>)}</dl>
    </Section>
    {value.comparisons.length > 0 && <Section id="fx-compare" title="Comparisons" note="A difference is a question to follow up. Newsletters and hosted mail services differ for harmless reasons.">
      <table className="wb-table"><tbody>{value.comparisons.map(item => <tr key={item.label}><td>{t(item.label)}</td><td className={item.ok ? 'is-ok' : 'is-warn'}>{item.ok ? t('yes') : t('no')}</td><td className="wb-mono break-all">{item.detail}</td></tr>)}</tbody></table>
    </Section>}
    <Section id="fx-route" title="Route" note="Oldest relay first. Each server adds its own line and its own clock; lines below the first server you trust can be invented.">
      {value.route.length ? <table className="wb-table"><thead><tr><th>#</th><th>{t('Received by')}</th><th>{t('Name given by the sender')}</th><th>{t('Name from DNS')}</th><th>{t('Address')}</th><th>{t('Protocol')}</th><th>{t('Time')}</th><th>{t('Delay')}</th><th><span className="sr-only">{t('Actions')}</span></th></tr></thead><tbody>{value.route.map(hop => <tr key={hop.hop}><td><RefLink value={hop.ref}>{hop.hop}</RefLink></td><td>{hop.by}</td><td>{hop.helo}</td><td>{hop.rdns}</td><td className="wb-mono">{hop.ip}</td><td>{hop.with}</td><td><Stamp ms={hop.ms} /></td><td className={hop.delaySeconds < 0 ? 'is-warn' : ''}>{hop.delaySeconds === null ? '' : `${hop.delaySeconds} s`}</td><td><BookmarkButton compact refValue={hop.ref} label={`${hop.by} ← ${hop.helo}`} /></td></tr>)}</tbody></table> : <Empty>{t('The message has no Received fields: it was exported before sending, or they were removed.')}</Empty>}
      {value.route.some(hop => hop.delaySeconds < 0) && <p className="wb-note mt-1">{t('A negative delay means that two servers had different clocks.')}</p>}
    </Section>
    {value.authentication.length > 0 && <Section id="fx-auth" title="Authentication results" note="These lines report what the named server checked. Trust them only when that server is yours.">
      <table className="wb-table"><thead><tr><th>{t('Checked by')}</th><th>{t('Method')}</th><th>{t('Result')}</th><th>{t('Details')}</th></tr></thead><tbody>{value.authentication.flatMap(block => block.results.map(item => <tr key={`${block.n}-${item.method}-${item.result}`}><td><RefLink value={`${value.ref}#header/${block.n}`}>{block.server}</RefLink></td><td>{item.method}</td><td className={item.result === 'pass' ? 'is-ok' : item.result === 'none' ? '' : 'is-warn'}>{item.result}</td><td className="break-all">{[item.comment, ...Object.entries(item.properties).map(([key, data]) => `${key}=${data}`)].filter(Boolean).join(' · ')}</td></tr>))}</tbody></table>
    </Section>}
    {value.signed && <Dkim target={target} />}
    <Section id="fx-parts" title="Parts">
      <table className="wb-table"><thead><tr><th>{t('Section')}</th><th>{t('Declared type')}</th><th>{t('Name')}</th><th>{t('Encoding')}</th><th>{t('Size')}</th><th>SHA-256</th></tr></thead><tbody>{value.parts.map(part => <tr key={part.section}><td>{part.ref ? <button type="button" className="fx-ref" onClick={() => openRef(part.ref)}>{part.section}</button> : part.section}</td><td>{part.type}</td><td className="break-all">{part.name || (part.disposition === 'attachment' ? t('no name') : t('body'))}</td><td>{part.encoding}</td><td>{formatBytes(part.size)}</td><td className="wb-mono break-all">{part.sha256 ? <>{part.sha256}<CopyValue value={part.sha256} label="SHA-256" /></> : part.problem}</td></tr>)}</tbody></table>
    </Section>
    {value.links.length > 0 && <Section id="fx-links" title="Links" note="Links are listed as text and cannot be opened from here.">
      <table className="wb-table"><thead><tr><th>{t('Visible text')}</th><th>{t('Target')}</th></tr></thead><tbody>{value.links.map((link, index) => <tr key={`${index}-${link.href}`}><td className="fx-wrap">{link.text}</td><td className="wb-mono break-all">{link.href}{link.mismatch && <span className="is-warn block">{t('The text names {shown}, the link opens {actual}.', { shown: link.shownHost, actual: link.host })}</span>}</td></tr>)}</tbody></table>
    </Section>}
    <Section id="fx-body" title="Text">{value.text ? <pre className="wb-pre !whitespace-pre-wrap">{value.text}</pre> : <Empty>{t('No readable text part.')}</Empty>}</Section>
  </div>
}
