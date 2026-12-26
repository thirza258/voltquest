/** RFC 5322 messages, MIME parts and mbox files. */
import { FormatError, isAscii, latin1 } from '../bytes.js'
import { digests } from '../hash.js'
import { LIMITS } from '../limits.js'
import { fromRfc5322 } from '../time.js'
import { entryRef, openContainer, resolve } from '../vfs.js'
import { checkDkim } from './mail-dkim.js'
import { charsetText, decodeWords, findLinks, header, htmlText, parseAddress, parseAuthentication, parseMessage, parseReceived } from './mail-mime.js'

const clean = name => name.replace(/[\\/:\0]+/g, '_').replace(/^\.+$/, '_').trim()
const EXTENSIONS = { 'text/plain': 'txt', 'text/html': 'html', 'message/rfc822': 'eml', 'text/calendar': 'ics' }

/** Path of every part: `/body.txt`, `/attachments/<name>`. A repeated name gets its section number. */
function partPaths(parts) {
  const used = new Set()
  return parts.map(part => {
    const body = !part.name && /^text\/(plain|html)$/.test(part.type) && part.disposition !== 'attachment', extension = EXTENSIONS[part.type] ?? 'bin'
    const base = body ? `/body.${extension}` : `/attachments/${clean(part.name) || `part-${part.section}.${extension}`}`
    const path = used.has(base) ? base.replace(/(\.[^./]*)?$/, `-${part.section}$1`) : base
    used.add(path)
    return path
  })
}
function openMessage(bytes) {
  const message = parseMessage(bytes), paths = partPaths(message.parts), value = name => decodeWords(header(message.headers, name))
  return {
    label: 'Email message', warnings: message.warnings,
    info: { From: value('From'), To: value('To'), Subject: value('Subject'), Date: value('Date'), 'Message-ID': value('Message-ID'), 'Header fields': message.headers.length, 'MIME parts': message.parts.length },
    entries: message.parts.map((part, index) => ({
      path: paths[index], dir: false, size: decodedSize(part), times: part.modified ? { modified: part.modified } : {},
      section: part.section, contentType: part.type, transferEncoding: part.encoding, disposition: part.disposition || 'none', ...(part.name ? { declaredName: part.name } : {}), offset: part.offset,
      ...(part.type === 'message/rfc822' ? { open: 'eml' } : {}), read: part.read,
    })),
    extra: message,
  }
}
/** Listing a message decodes its parts once; they are small, and the size shown must be the decoded one. */
const decodedSize = part => { try { return part.read().length } catch { return part.encodedSize } }

/** Messages of an mbox file. A separator is a "From " line at the start of the file or after an empty line. */
function splitMbox(bytes) {
  const starts = []
  for (let at = 0; at >= 0 && at < bytes.length;) {
    const blank = at === 0 || (bytes[at - 1] === 10 && (bytes[at - 2] === 10 || (bytes[at - 2] === 13 && bytes[at - 3] === 10)))
    if (blank && isAscii(bytes, at, 'From ')) starts.push(at)
    at = bytes.indexOf(10, at)
    if (at >= 0) at++
  }
  if (!starts.length) throw new FormatError('No "From " line starts a message in this file')
  const warnings = starts.length > LIMITS.rows ? [`Only the first ${LIMITS.rows} messages were read`] : []
  const messages = starts.slice(0, LIMITS.rows).map((start, index) => {
    const next = starts[index + 1] ?? bytes.length, lineEnd = bytes.indexOf(10, start)
    const envelope = latin1(bytes.subarray(start + 5, lineEnd < 0 ? next : lineEnd)).trim(), body = bytes.subarray(lineEnd < 0 ? next : lineEnd + 1, next)
    return { n: index + 1, envelope, offset: start, read: () => unquote(body) }
  })
  return { messages, warnings }
}
/** Undoes mboxrd quoting (">From ") and drops the empty line that separates two messages. */
function unquote(body) {
  let source = ''
  for (let at = 0; at < body.length; at += 8192) source += String.fromCharCode(...body.subarray(at, at + 8192))
  return Uint8Array.from(source.replace(/^>(>*From )/gm, '$1').replace(/\r?\n$/, ''), char => char.charCodeAt(0))
}
const messageName = n => `/message-${String(n).padStart(4, '0')}.eml`
function openMbox(bytes) {
  const { messages, warnings } = splitMbox(bytes)
  return {
    label: 'mbox mailbox', info: { Messages: messages.length }, warnings,
    entries: messages.map(item => { const data = item.read(); let subject = '', from = ''; try { const { headers } = parseMessage(data); subject = decodeWords(header(headers, 'Subject')); from = decodeWords(header(headers, 'From')) } catch { /* listed without fields */ } return { path: messageName(item.n), dir: false, size: data.length, times: {}, subject, from, envelope: item.envelope, offset: item.offset, open: 'eml', read: item.read } }),
  }
}

/** Header fields as records. `Date` and `Received` carry times; both are written by the system that added them. */
function headerReader(bytes) {
  const { headers, warnings } = parseMessage(bytes)
  const rows = headers.map(item => {
    const name = item.name.toLowerCase(), hop = name === 'received' ? parseReceived(item.value) : null, value = decodeWords(item.value)
    return {
      id: `header/${item.n}`, cells: { field: item.name, value, ...(hop ? { from: hop.helo, ip: hop.ip, by: hop.by } : {}) }, raw: item.raw,
      stamp: hop ? hop.stamp : name === 'date' ? fromRfc5322(item.value) : null, kind: hop ? 'Relay received message' : name === 'date' ? 'Date set by sender' : 'Header field',
      text: hop ? `${hop.by} received the message from ${hop.helo}${hop.ip ? ` [${hop.ip}]` : ''}` : `${item.name}: ${value}`,
    }
  })
  return { title: 'Mail header', info: { Fields: headers.length }, columns: ['field', 'value', 'from', 'ip', 'by'], rows, warnings }
}
function mboxReader(bytes) {
  const { messages, warnings } = splitMbox(bytes)
  const rows = messages.map(item => {
    let message = null
    try { message = parseMessage(item.read()) } catch { /* shown as an unreadable row */ }
    const value = name => message ? decodeWords(header(message.headers, name)) : ''
    const from = value('From'), to = value('To'), subject = value('Subject')
    return {
      id: `message/${item.n}`, cells: { date: value('Date'), from, to, subject, messageId: value('Message-ID'), inReplyTo: value('In-Reply-To'), attachments: message ? message.parts.filter(part => part.name).map(part => part.name).join(', ') : '', file: messageName(item.n) },
      stamp: fromRfc5322(value('Date')), kind: 'Message dated', text: message ? `${from} to ${to}: ${subject}` : 'Message without a readable header',
    }
  })
  return { title: 'Mailbox', info: { Messages: messages.length }, columns: ['date', 'from', 'to', 'subject', 'attachments', 'messageId', 'inReplyTo', 'file'], rows, warnings }
}

/** Comparisons an examiner makes first. Each is a question to follow up; none decides anything by itself. */
function comparisons(headers) {
  const from = parseAddress(header(headers, 'From')), reply = header(headers, 'Reply-To') ? parseAddress(header(headers, 'Reply-To')) : null
  const envelope = header(headers, 'Return-Path') ? parseAddress(header(headers, 'Return-Path')) : null, id = /@([^>\s]+)>?/.exec(header(headers, 'Message-ID'))?.[1]?.toLowerCase() ?? ''
  const related = (a, b) => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`)
  // The d= tag of the signatures themselves: an Authentication-Results field can be invented by the sender.
  const signed = headers.filter(item => item.name.toLowerCase() === 'dkim-signature').map(item => /(?:^|;)\s*d\s*=\s*([^;\s]+)/i.exec(item.value)?.[1].toLowerCase() ?? '').filter(Boolean)
  const out = [], add = (label, ok, detail) => out.push({ label, ok, detail })
  if (reply) add('Reply-To goes to the domain in From', related(reply.domain, from.domain), `${reply.domain} / ${from.domain}`)
  if (envelope?.domain) add('Return-Path uses the domain in From', related(envelope.domain, from.domain), `${envelope.domain} / ${from.domain}`)
  if (id) add('Message-ID uses the domain in From', related(id, from.domain), `${id} / ${from.domain}`)
  if (signed.length) add('A DKIM signature names the domain in From', signed.some(domain => related(domain, from.domain)), `${signed.join(', ')} / ${from.domain}`)
  const shown = /@([a-z0-9.-]+)/i.exec(from.name)?.[1]?.toLowerCase()
  if (shown) add('An address in the display name matches the real one', related(shown, from.domain), `${shown} / ${from.domain}`)
  return out
}

const ops = {
  /** Everything the message view shows: identity fields, route in time order, authentication results, parts and links. */
  'mail.message'(state, { ref }) {
    const target = resolve(state.vfs, ref), bytes = target.bytes(), message = parseMessage(bytes), container = openContainer(state.vfs, target.ref)
    const { headers } = message, value = name => decodeWords(header(headers, name))
    const authentication = headers.filter(item => /^(?:arc-)?authentication-results$/i.test(item.name)).map(item => ({ n: item.n, ...parseAuthentication(item.value.replace(/^\s*i=\d+;\s*/, '')) }))
    // Relays add their field on top, so the oldest hop is the last Received field.
    const hops = headers.filter(item => item.name.toLowerCase() === 'received').reverse().map((item, index) => ({ hop: index + 1, n: item.n, ...parseReceived(item.value) }))
    const route = hops.map(({ stamp, ...hop }, index) => ({ ...hop, ref: `${target.ref}#header/${hop.n}`, ms: stamp?.ms ?? null, written: stamp?.raw ?? '', delaySeconds: index && stamp && hops[index - 1].stamp ? (stamp.ms - hops[index - 1].stamp.ms) / 1000 : null }))
    const paths = partPaths(message.parts), warnings = [...message.warnings]
    const parts = message.parts.map((part, index) => {
      const entry = container?.entries.find(item => item.path === paths[index]), base = { section: part.section, type: part.type, name: part.name, charset: part.charset, encoding: part.encoding, disposition: part.disposition, ref: entry ? entryRef(container, entry) : null }
      try { const data = part.read(); return { ...base, size: data.length, ...digests(data) } } catch (error) { return { ...base, size: part.encodedSize, problem: error.message } }
    })
    const body = type => { const part = message.parts.find(item => item.type === type && item.disposition !== 'attachment'); if (!part) return ''; try { return charsetText(part.read().subarray(0, LIMITS.textBytes), part.charset || 'utf-8') } catch { return '' } }
    const plain = body('text/plain'), html = body('text/html'), date = fromRfc5322(header(headers, 'Date'))
    return {
      ref: target.ref, summary: { from: value('From'), sender: value('Sender'), replyTo: value('Reply-To'), returnPath: value('Return-Path'), to: value('To'), cc: value('Cc'), subject: value('Subject'), date: value('Date'), dateMs: date?.ms ?? null, messageId: value('Message-ID'), inReplyTo: value('In-Reply-To'), program: value('User-Agent') || value('X-Mailer'), originatingIp: value('X-Originating-IP').replace(/[[\]]/g, '') },
      comparisons: comparisons(headers), route, authentication, parts, warnings,
      text: plain || htmlText(html), html: html.slice(0, 200000), links: [...findLinks(html, true), ...findLinks(plain, false)].slice(0, 200), signed: headers.some(item => item.name.toLowerCase() === 'dkim-signature'),
    }
  },
  /** DKIM body hash, and the signature when the text of the DNS record is given (typed, or read from evidence). */
  'mail.dkim'(state, { ref, record = '', recordRef = null }) {
    const text = recordRef ? latin1(resolve(state.vfs, recordRef).bytes().subarray(0, 65536)) : record
    return checkDkim(resolve(state.vfs, ref).bytes(), text)
  },
}

export default { openers: { eml: openMessage, mbox: openMbox }, readers: { eml: headerReader, mbox: mboxReader }, views: { eml: ['message'] }, ops }

