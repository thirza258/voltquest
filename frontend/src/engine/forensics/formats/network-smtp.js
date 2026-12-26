/** SMTP dialogues (RFC 5321): commands, replies and the messages handed over with DATA or BDAT. */
import { concat, text } from '../bytes.js'
import { lineAt } from './network-http.js'

const COMMAND = /^(EHLO|HELO|MAIL|RCPT|DATA|BDAT|RSET|NOOP|QUIT|VRFY|EXPN|HELP|AUTH|STARTTLS)\b/i
/** What a segment starts with when the dialogue goes on after lost bytes. Stricter than above, because text of a mail can look like a command. */
const NEXT_COMMAND = /^(?:(?:EHLO|HELO) \S+|MAIL FROM:.*|RCPT TO:.*|DATA|BDAT \d+(?: LAST)?|RSET|NOOP|QUIT|STARTTLS)$/i, NEXT_REPLY = /^\d{3}[ -]/
const MAX_ITEMS = 5000
/** Reply codes of RFC 5321 §4.2.3 that a delivery normally shows. */
const REPLIES = { 220: 'Service ready', 221: 'Closing the connection', 235: 'Authentication succeeded', 250: 'Requested action completed', 251: 'User not local, will forward', 252: 'Cannot verify the user', 334: 'Authentication continues', 354: 'Start mail input', 421: 'Service not available', 450: 'Mailbox unavailable (try later)', 451: 'Local error', 452: 'Not enough storage', 454: 'Temporary authentication failure', 500: 'Syntax error', 501: 'Syntax error in parameters', 502: 'Command not implemented', 503: 'Bad sequence of commands', 530: 'Authentication required', 535: 'Authentication failed', 550: 'Mailbox unavailable', 551: 'User not local', 552: 'Too much mail data', 553: 'Mailbox name not allowed', 554: 'Transaction failed' }

/** Doubled leading dots belong to the transfer, not to the message (RFC 5321 §4.5.2). */
export function unstuff(data) {
  const parts = []
  let from = 0
  for (let i = 0; i + 1 < data.length; i++) if (data[i] === 46 && data[i + 1] === 46 && (i === 0 || data[i - 1] === 10)) { parts.push(data.subarray(from, i)); from = i + 1; i++ }
  parts.push(data.subarray(from))
  return parts.length === 1 ? data : concat(parts)
}

/**
 * One header of a message for the packet list: `{ value, at, size }`, with the place of the value in `data`. Mail analysis
 * itself is the job of the mail reader.
 */
function mailHeader(data, name) {
  for (let at = 0; at < Math.min(data.length, 16384);) {
    const line = lineAt(data, at)
    if (!line || line.end === line.at) break
    if (line.text.slice(0, name.length + 1).toLowerCase() === `${name}:`) {
      let { end, next } = line
      while (next < data.length && (data[next] === 32 || data[next] === 9)) { const more = lineAt(data, next); if (!more) break; ({ end, next } = more) }
      const start = line.at + name.length + 1 + /^[ \t]*/.exec(line.text.slice(name.length + 1))[0].length
      return { value: text(data.subarray(start, end)).replace(/\r?\n[ \t]+/g, ' ').trim(), at: start, size: end - start }
    }
    at = line.next
  }
  return { value: '', at: 0, size: 0 }
}

/** `{ items, mails, tls, lost }` or null. `tls` holds the offsets where both directions switch to TLS after STARTTLS; `lost` tells that a part of the dialogue is not in the capture. */
export function parseSmtp(stream) {
  const firsts = stream.sides.map(side => side.data.length ? lineAt(side.data, 0) : null), known = side => [25, 587, 2525].includes(side.port), startsWith = (side, form) => at => form.test(lineAt(side.data, at)?.text ?? '')
  const greeting = firsts.findIndex((line, way) => line && /^220[ -]/.test(line.text) && (COMMAND.test(firsts[1 - way]?.text ?? '') || known(stream.sides[way])))
  // Without the greeting in the capture only the port tells which side is the server, as long as that side sends reply lines.
  const server = greeting >= 0 ? greeting : stream.sides.findIndex(side => known(side) && side.resume(-1, startsWith(side, NEXT_REPLY)))
  if (server < 0) return null
  if (stream.assumed) stream.client = 1 - server
  const replies = [], commands = [], mails = [], back = stream.sides[server], front = stream.sides[1 - server], resume = (side, at, form) => side.missing(at, side.data.length) || (stream.assumed && !at) ? side.resume(at, startsWith(side, form)) : null
  for (let at = 0; at < back.data.length && replies.length < MAX_ITEMS;) {
    const lines = []
    let line = lineAt(back.data, at)
    while (line && /^\d{3}-/.test(line.text)) { lines.push(line); line = lineAt(back.data, line.next) }
    if (!line || !/^\d{3}(?: |$)/.test(line.text) || back.missing(at, line.next)) { const next = resume(back, at, NEXT_REPLY); if (!next) break; at = next.at; continue }
    lines.push(line)
    replies.push({ way: server, from: at, to: line.next, kind: 'reply', code: lines[0].text.slice(0, 3), lines, packet: back.completed(at, line.next), info: `S: ${lines[0].text}${lines.slice(1).map(item => ` | ${item.text.slice(4)}`).join('')}` })
    at = line.next
  }
  // Sender and recipients of the next mail. Every mail starts with a MAIL command, so without one the envelope is doubtful.
  const unknown = () => ({ sender: '', recipients: [], doubtful: true })
  let envelope = unknown(), tls = null
  const reply = item => replies.find(answer => answer.packet.number > item.packet.number)
  for (let at = 0; at < front.data.length && commands.length < MAX_ITEMS;) {
    const line = lineAt(front.data, at)
    if (!line || front.missing(at, line.next) || (stream.assumed && !at && !NEXT_COMMAND.test(line.text))) {
      const next = resume(front, at, NEXT_COMMAND)
      if (!next) break
      envelope = unknown(); at = next.at; continue
    }
    const item = { way: 1 - server, from: at, to: line.next, kind: 'command', lines: [line], packet: front.completed(at, line.next), info: `C: ${line.text}` }, word = COMMAND.exec(line.text)?.[1].toUpperCase()
    commands.push(item); at = line.next
    if (word === 'MAIL') envelope = { sender: /<([^>]*)>/.exec(line.text)?.[1] ?? '', recipients: [], doubtful: false }
    if (word === 'RCPT') envelope.recipients.push(/<([^>]*)>/.exec(line.text)?.[1] ?? '')
    if (word === 'RSET') envelope = unknown()
    if (word === 'STARTTLS' && reply(item)?.code === '220') { tls = { [1 - server]: at, [server]: reply(item).to }; break }
    // The mail follows after the go-ahead (354), which comes last when several commands were sent at once. If it is not in the
    // capture, the next bytes of the client decide: after a refusal they are a command.
    const next = front.pieces[front.find(at)]?.packet, start = word === 'DATA' ? replies.find(answer => answer.code === '354' && answer.packet.number > item.packet.number && !(next && answer.packet.number > next.number)) : null
    if (word === 'BDAT' || start || (word === 'DATA' && at < front.data.length && !front.missing(at, at + 1) && !startsWith(front, NEXT_COMMAND)(at))) {
      let end = at, size = 0, done = false
      if (word === 'BDAT') { size = Math.min(Number(/^BDAT (\d{1,9})/i.exec(line.text)?.[1] ?? 0), front.data.length - at); end = at + size; done = size > 0 } else {
        for (let o = at; ;) { const next = lineAt(front.data, o, front.data.length); if (!next) { size = end = front.data.length; size -= at; break } if (next.text === '.') { size = next.at - at; end = next.next; done = true; break } o = next.next }
        // With bytes missing, that last line may belong to a later mail. The server answers when it has the whole mail, so what
        // its answer acknowledges is where this one ends. Without that answer, a segment that starts with a command of the next mail shows the end.
        const receipt = start && replies[replies.indexOf(start) + 1], taken = receipt && receipt.from === start.to ? receipt.packet.tcp.view.ack - 1 : front.resume(front.solid(at), startsWith(front, /^(?:(?:MAIL FROM|RCPT TO):<.*|QUIT)$/i))?.at
        if (taken > at && taken < end && front.missing(at, end)) { end = taken; size = end - at; done = false }
      }
      const part = word === 'BDAT' && (!/ LAST$/i.test(line.text) || mails.at(-1)?.open), missing = front.missing(at, end), raw = front.data.subarray(at, at + size), data = word === 'BDAT' ? raw : unstuff(raw), whole = done && !missing && !part
      const mail = { way: 1 - server, from: at, to: end, kind: 'mail', data, complete: whole, missing, part, open: part && !/ LAST$/i.test(line.text), ...envelope, headers: { subject: mailHeader(raw, 'subject'), from: mailHeader(raw, 'from'), to: mailHeader(raw, 'to') }, first: front.packetAt(at) ?? item.packet, packet: whole ? front.completed(at, end) : front.completed(at, end) ?? item.packet }
      mail.subject = mail.headers.subject.value
      mail.info = `${['from', 'subject'].filter(key => mail.headers[key].value).map(key => `${key}: ${mail.headers[key].value}`).join(', ') || 'Message without From and Subject'}${whole ? '' : ' [incomplete]'}`
      mails.push(mail); commands.push(mail); at = end
      if (!mail.open) envelope = unknown()
      if (!done && end >= front.data.length) break
    }
  }
  return { items: [...replies, ...commands], mails, tls, server, lost: greeting < 0 || stream.sides.some(side => side.missing(0, side.data.length)) }
}

export function describeSmtp(node, item, shift) {
  const add = (key, title, value, at, size) => node.add(key, title, value, at + shift, size)
  if (item.kind === 'mail') {
    add('', 'Message', `${item.data.length} bytes after removing doubled dots`, item.from, item.to - item.from)
    // The envelope comes from the MAIL and RCPT commands and may differ from the headers the reader of the mail sees.
    for (const [title, value] of [['Envelope sender', item.sender], ['Envelope recipients', item.recipients.join(', ')]]) if (value) add('', title, value, item.from, 0)
    for (const [key, { value, at, size }] of Object.entries(item.headers)) if (value) add(`imf.${key}`, { from: 'From', to: 'To', subject: 'Subject' }[key], value, item.from + at, size)
    return
  }
  const [line] = item.lines
  if (item.kind === 'reply') {
    const field = add('smtp.response', 'Response', line.text, line.at, line.next - line.at)
    field.add('smtp.response.code', 'Response code', `${REPLIES[item.code] ?? 'Unknown'} (${item.code})`, line.at + shift, 3)
    for (const { at, end, text: value } of item.lines) if (end > at + 4) field.add('smtp.rsp.parameter', 'Response parameter', value.slice(4), at + 4 + shift, end - at - 4)
    return
  }
  const word = /^\S+/.exec(line.text)?.[0] ?? '', field = add('smtp.command_line', 'Command Line', line.text, line.at, line.next - line.at)
  field.add('smtp.req.command', 'Command', word, line.at + shift, word.length)
  if (line.text.length > word.length + 1) field.add('smtp.req.parameter', 'Request parameter', line.text.slice(word.length + 1), line.at + word.length + 1 + shift, line.text.length - word.length - 1)
}
