/** RFC 5322 header fields, RFC 2045-2047/2231 MIME decoding and the part tree of a message. */
import { FormatError, encode, latin1, text } from '../bytes.js'
import { fromBase64 } from '../decode.js'
import { fromRfc5322 } from '../time.js'
import { LIMITS } from '../limits.js'

const MAX_PARTS = 500, MAX_HEADERS = 1000
/** Windows-1252 decoding keeps one character per byte, so string positions are byte offsets. */
const raw8 = latin1

export function charsetText(bytes, charset = 'utf-8') {
  try { return new TextDecoder(charset.trim().toLowerCase() || 'utf-8').decode(bytes) } catch { return latin1(bytes) }
}

/** RFC 2045 quoted-printable on bytes: soft line breaks and white space at the end of a line disappear. */
export function quotedPrintable(b) {
  const out = new Uint8Array(b.length), digit = byte => byte >= 48 && byte <= 57 ? byte - 48 : byte >= 65 && byte <= 70 ? byte - 55 : byte >= 97 && byte <= 102 ? byte - 87 : -1
  let size = 0
  for (let i = 0; i < b.length; i++) {
    if (b[i] === 61) {
      let next = i + 1
      while (b[next] === 32 || b[next] === 9) next++
      if (b[next] === 13 && b[next + 1] === 10) { i = next + 1; continue }
      if (b[next] === 10 || next >= b.length) { i = next; continue }
      const high = digit(b[i + 1]), low = digit(b[i + 2])
      if (high >= 0 && low >= 0) { out[size++] = high * 16 + low; i += 2; continue }
    } else if (b[i] === 32 || b[i] === 9) {
      let next = i
      while (b[next] === 32 || b[next] === 9) next++
      if (next >= b.length || b[next] === 10 || (b[next] === 13 && b[next + 1] === 10)) { i = next - 1; continue }
    }
    out[size++] = b[i]
  }
  return out.slice(0, size)
}

/** RFC 2047 encoded words. White space between two encoded words is not part of the text. */
export function decodeWords(value) {
  return String(value).replace(/(=\?[^?\s]+\?[bq]\?[^?\s]*\?=)\s+(?==\?[^?\s]+\?[bq]\?)/gi, '$1').replace(/=\?([^?\s*]+)(?:\*[^?\s]*)?\?([bq])\?([^?\s]*)\?=/gi, (whole, charset, kind, data) => {
    try { return charsetText(kind.toLowerCase() === 'b' ? fromBase64(data) : quotedPrintable(encode(data.replaceAll('_', ' ').replace(/ $/, '=20'))), charset) } catch { return whole }
  })
}

/** Splits a message at the first empty line. `{ headers, bodyAt }`; every header keeps its position and raw text. */
export function parseHeaders(bytes, start = 0, end = bytes.length) {
  const headers = []
  let at = start
  while (at < end) {
    let stop = at
    while (stop < end && bytes[stop] !== 10) stop++
    const next = Math.min(end, stop + 1), lineEnd = stop > at && bytes[stop - 1] === 13 ? stop - 1 : stop
    if (lineEnd === at) return { headers, bodyAt: next }
    const line = text(bytes.subarray(at, lineEnd)), last = headers.at(-1)
    if (/^[ \t]/.test(line) && last) { last.raw += `\r\n${line}`; last.value += ` ${line.trim()}` } else {
      const colon = line.indexOf(':')
      if (colon <= 0 || /\s/.test(line.slice(0, colon).trimEnd())) return { headers, bodyAt: at }
      if (headers.length >= MAX_HEADERS) throw new FormatError(`The message has more than ${MAX_HEADERS} header fields`)
      headers.push({ n: headers.length + 1, name: line.slice(0, colon).trimEnd(), value: line.slice(colon + 1).trim(), raw: line, offset: at })
    }
    at = next
  }
  return { headers, bodyAt: end }
}
export const header = (headers, name) => headers.find(item => item.name.toLowerCase() === name.toLowerCase())?.value ?? ''

/** `{ name, address, domain }` of the first mailbox in a From-like field. */
export function parseAddress(value) {
  const clean = String(value).trim(), angle = /<([^<>]*)>/.exec(clean)
  const address = (angle ? angle[1] : /[^\s"'<>(),;:]+@[^\s"'<>(),;:]+/.exec(clean)?.[0] ?? clean).trim()
  const name = angle ? decodeWords(clean.slice(0, angle.index).trim().replace(/^"((?:\\.|[^"\\])*)"$/, '$1').replace(/\\(.)/g, '$1')) : ''
  return { name, address, domain: address.includes('@') ? address.split('@').pop().toLowerCase() : '' }
}

/** Parameters after the first semicolon, with RFC 2231 charset and continuation forms. */
export function parseParams(value) {
  const params = {}, pieces = {}
  for (const [, key, quoted, plain] of String(value).matchAll(/;\s*([\w!#$%&+.^`{|}~*-]+)\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^\s;]*))/g)) {
    const data = quoted !== undefined ? quoted.replace(/\\(.)/g, '$1') : plain, name = key.toLowerCase()
    const extended = /^([^*]+)\*(\d+)?(\*)?$/.exec(name)
    if (!extended) { params[name] ??= decodeWords(data); continue }
    const list = pieces[extended[1]] ??= []
    if (list.length < 100) list.push({ index: Number(extended[2] ?? 0), encoded: extended[2] === undefined || Boolean(extended[3]), data })
  }
  for (const [name, list] of Object.entries(pieces)) {
    list.sort((a, b) => a.index - b.index)
    const mark = list[0].encoded ? /^([^']*)'[^']*'([\s\S]*)$/.exec(list[0].data) : null
    const bytes = list.flatMap((item, i) => { const data = i === 0 && mark ? mark[2] : item.data; return item.encoded ? [...data.matchAll(/%([0-9a-f]{2})|([\s\S])/gi)].map(([, code, char]) => code ? parseInt(code, 16) : char.charCodeAt(0) & 255) : [...new TextEncoder().encode(data)] })
    params[name] = charsetText(Uint8Array.from(bytes), mark?.[1] || 'utf-8')
  }
  return params
}

function decodeBody(bytes, encoding, warnings, section) {
  const kind = encoding.trim().toLowerCase()
  if (kind === 'base64') {
    const source = raw8(bytes), clean = source.replace(/[^A-Za-z0-9+/=]/g, ''), dropped = source.replace(/\s/g, '').length - clean.length
    if (dropped) warnings.push(`Part ${section}: ${dropped} characters outside the Base64 alphabet were skipped`)
    const usable = clean.replace(/=[\s\S]*$/, '')
    return fromBase64(usable.length % 4 === 1 ? usable.slice(0, -1) : usable)
  }
  if (kind === 'quoted-printable') return quotedPrintable(bytes)
  return bytes.slice()
}

/** Positions of `--boundary` lines inside [start, end): `{ at, next, close }`. */
function boundaries(source, boundary, start, end) {
  const found = [], mark = `--${boundary}`
  for (let at = source.indexOf(mark, start); at >= 0 && at < end; at = source.indexOf(mark, at + mark.length)) {
    if (at !== start && source[at - 1] !== '\n') continue
    let stop = source.indexOf('\n', at)
    if (stop < 0 || stop > end) stop = end
    const rest = source.slice(at + mark.length, stop).trim()
    if (rest !== '' && rest !== '--') continue
    found.push({ at, next: Math.min(end, stop + 1), close: rest === '--' })
    if (rest === '--' || found.length > MAX_PARTS) break
  }
  return found
}

/**
 * The part tree of a message: `{ headers, parts, warnings }`. Parts are leaves with an IMAP-style section number
 * ("1.2"); `read()` decodes the transfer encoding. A message/rfc822 part stays one leaf that can be opened itself.
 */
export function parseMessage(bytes) {
  const source = raw8(bytes), warnings = [], parts = []
  const top = parseHeaders(bytes)
  if (!top.headers.length) throw new FormatError('This text has no mail header')
  const visit = (headers, start, end, section, depth) => {
    const field = header(headers, 'Content-Type') || 'text/plain; charset=us-ascii'
    const type = (/^\s*([\w!#$&^.+-]+\/[\w!#$&^.+-]+)/.exec(field)?.[1] ?? 'text/plain').toLowerCase(), params = parseParams(field)
    if (type.startsWith('multipart/') && params.boundary) {
      if (depth >= LIMITS.depth) { warnings.push(`Part ${section || 'root'} is nested deeper than ${LIMITS.depth} levels and was not split`); return }
      const marks = boundaries(source, params.boundary, start, end)
      if (!marks.length) { warnings.push(`Part ${section || 'root'} names a boundary that does not appear`); return }
      if (!marks.at(-1).close) warnings.push(`Part ${section || 'root'} has no closing boundary`)
      marks.forEach((mark, index) => {
        if (mark.close || parts.length >= MAX_PARTS) return
        let stop = marks[index + 1]?.at ?? end
        if (stop > mark.next && bytes[stop - 1] === 10) stop--
        if (stop > mark.next && bytes[stop - 1] === 13) stop--
        const inner = parseHeaders(bytes, mark.next, stop)
        visit(inner.headers, inner.bodyAt, stop, section ? `${section}.${index + 1}` : String(index + 1), depth + 1)
      })
      return
    }
    const disposition = header(headers, 'Content-Disposition'), extra = parseParams(disposition), encoding = header(headers, 'Content-Transfer-Encoding') || '7bit'
    const number = section || '1'
    parts.push({
      section: number, type, charset: params.charset ?? '', encoding: encoding.toLowerCase(), disposition: /^\s*(\w+)/.exec(disposition)?.[1]?.toLowerCase() ?? '',
      name: extra.filename ?? params.name ?? '', nameInType: params.name ?? '', cid: header(headers, 'Content-ID').replace(/^<|>$/g, ''),
      modified: extra['modification-date'] ? fromRfc5322(extra['modification-date']) : null, offset: start, encodedSize: end - start,
      read: () => decodeBody(bytes.subarray(start, end), encoding, warnings, number),
    })
  }
  visit(top.headers, top.bodyAt, bytes.length, '', 0)
  if (parts.length >= MAX_PARTS) warnings.push(`Only the first ${MAX_PARTS} parts were read`)
  return { headers: top.headers, bodyAt: top.bodyAt, parts, warnings }
}

/** Fields of one Received header. Everything except `by` is what the receiving server was told or looked up. */
export function parseReceived(value) {
  const cut = value.lastIndexOf(';'), trace = cut >= 0 ? value.slice(0, cut) : value
  const from = /^\s*from\s+(\S+)(?:\s+\(((?:[^()]|\([^()]*\))*)\))?/i.exec(trace), peer = from?.[2] ?? ''
  return {
    helo: from?.[1] ?? '', rdns: /^([^\s[\]()]+\.[^\s[\]()]+)/.exec(peer)?.[1] ?? '', ip: /\[(?:IPv6:)?([0-9a-f.:]+)\]/i.exec(peer)?.[1] ?? /\[(?:IPv6:)?([0-9a-f.:]+)\]/i.exec(from?.[1] ?? '')?.[1] ?? '',
    by: /\bby\s+(\S+)/i.exec(trace)?.[1] ?? '', with: /\bwith\s+(\S+)/i.exec(trace)?.[1] ?? '', id: /\bid\s+<?([^\s;>]+)/i.exec(trace)?.[1] ?? '', for: /\bfor\s+<?([^>;\s]+)>?/i.exec(trace)?.[1] ?? '',
    stamp: cut >= 0 ? fromRfc5322(value.slice(cut + 1)) : null,
  }
}

/** RFC 8601 Authentication-Results: `{ server, results: [{ method, result, reason, properties }] }`. */
export function parseAuthentication(value) {
  const [server, ...rest] = String(value).split(';').map(item => item.trim())
  return {
    server: server.split(/\s+/)[0],
    results: rest.flatMap(item => {
      const match = /^([\w-]+)(?:\/\d+)?\s*=\s*([\w-]+)\s*([\s\S]*)$/.exec(item)
      if (!match) return []
      return [{ method: match[1].toLowerCase(), result: match[2].toLowerCase(), comment: /\(([^)]*)\)/.exec(match[3])?.[1] ?? '', properties: Object.fromEntries([...match[3].replace(/\([^)]*\)/g, '').matchAll(/([\w-]+\.[\w-]+)=("[^"]*"|\S+)/g)].map(([, key, data]) => [key, data.replace(/^"|"$/g, '')])) }]
    }),
  }
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const unescapeHtml = value => value.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w+));/gi, (whole, dec, hexa, name) => { const code = dec ? Number(dec) : hexa ? parseInt(hexa, 16) : null; return code !== null ? (code <= 0x10ffff ? String.fromCodePoint(code) : whole) : ENTITIES[name.toLowerCase()] ?? whole })
const hostOf = value => /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^/@\s]*@)?([a-z0-9.-]+\.[a-z]{2,}|\d{1,3}(?:\.\d{1,3}){3})(?=[/:?#]|$)/i.exec(value.trim())?.[1]?.toLowerCase() ?? ''
export const htmlText = html => unescapeHtml(html.replace(/<(style|script)\b[\s\S]*?(?:<\/\1>|$)/gi, '').replace(/<(?:br|\/p|\/div|\/tr|\/h\d|\/li)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, '')).replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()

/** Links of an HTML or text body. `mismatch`: the visible text shows another host than the link opens. */
export function findLinks(body, isHtml) {
  const links = []
  if (isHtml) {
    for (const match of body.matchAll(/<a\b([^>]{0,4000})>([\s\S]{0,4000}?)<\/a>/gi)) {
      const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(match[1]), target = unescapeHtml(href?.[1] ?? href?.[2] ?? href?.[3] ?? '')
      if (!target) continue
      const shown = htmlText(match[2]), shownHost = /\s/.test(shown) ? '' : hostOf(shown), host = hostOf(target)
      links.push({ text: shown, href: target, host, shownHost, mismatch: Boolean(shownHost && host && shownHost !== host) })
      if (links.length >= 200) break
    }
  } else for (const [found] of body.matchAll(/\bhttps?:\/\/[^\s<>"')\]]+/gi)) { const url = found.replace(/[.,;:!?]+$/, ''); links.push({ text: url, href: url, host: hostOf(url), shownHost: '', mismatch: false }); if (links.length >= 200) break }
  return links
}
