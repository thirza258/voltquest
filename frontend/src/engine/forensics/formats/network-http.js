/**
 * HTTP/1.x messages (RFC 9112) in reassembled TCP streams: keep-alive, chunked and compressed bodies, bodies that end with
 * the connection. A body with missing bytes is still offered, marked incomplete, and never quietly closed up.
 */
import { FormatError, concat, latin1 } from '../bytes.js'
import { gunzip, inflateRaw, inflateZlib } from '../inflate.js'
import { LIMITS } from '../limits.js'

const REQUEST = /^([A-Z][A-Z-]{2,15}) (\S+) (HTTP\/1\.[01])$/, RESPONSE = /^(HTTP\/1\.[01]) (\d{3})(?: (.*))?$/
const MAX_HEAD = 64 * 1024, MAX_MESSAGES = 5000
const LF = 10, CR = 13

/** The line at `at` without its line break, or null when it does not end inside the data. */
export function lineAt(b, at, max = 8192) {
  const stop = Math.min(b.length, at + max)
  let end = at
  while (end < stop && b[end] !== LF) end++
  return end < stop ? { at, end: end > at && b[end - 1] === CR ? end - 1 : end, next: end + 1, text: latin1(b.subarray(at, end > at && b[end - 1] === CR ? end - 1 : end)) } : null
}
export function looksHttp(b, at) {
  if (!(b[at] >= 65 && b[at] <= 90)) return false // every start line begins with a capital letter, so most data is out at once
  const line = lineAt(b, at)
  return Boolean(line) && (REQUEST.test(line.text) || RESPONSE.test(line.text))
}
export const header = (message, name) => message.headers.find(item => item.name.toLowerCase() === name)?.value ?? ''

/** Reads a start line and its headers. Lines behind a hole may belong to another message, so a header with a hole ends there. */
function readHead(side, at) {
  const { data } = side, first = lineAt(data, at), request = first && REQUEST.exec(first.text), response = first && RESPONSE.exec(first.text)
  if (!request && !response) return null
  const message = { from: at, headers: [], firstLine: first, ...(request ? { kind: 'request', method: request[1], uri: request[2], version: request[3] } : { kind: 'response', version: response[1], status: Number(response[2]), reason: response[3] ?? '' }) }
  const stop = side.solid(first.next)
  let o = first.next
  while (o - at < MAX_HEAD) {
    const line = lineAt(data, o)
    if (!line || line.next > stop) break
    if (line.end === line.at) return Object.assign(message, { bodyAt: line.next, whole: true })
    const colon = line.text.indexOf(':')
    if (/^[ \t]/.test(line.text) && message.headers.length) message.headers.at(-1).value += ` ${line.text.trim()}`
    else if (colon > 0) message.headers.push({ name: line.text.slice(0, colon).trim(), value: line.text.slice(colon + 1).trim(), at: line.at, size: line.next - line.at })
    o = line.next
  }
  return Object.assign(message, { bodyAt: o, whole: false })
}

/** Walks the chunks from `at`. A hole in the data of a chunk is only counted; a hole in a size line ends the walk. */
function readChunks(side, at) {
  const { data } = side, chunks = []
  let missing = 0, o = at
  for (;;) {
    const line = lineAt(data, o, 1024), size = line && /^([0-9a-f]{1,8})\s*(?:;.*)?$/i.exec(line.text)
    if (!size || side.missing(line.at, line.next)) return { chunks, to: Math.min(data.length, o), done: false, missing, lost: data.length - Math.min(data.length, o) }
    const count = parseInt(size[1], 16)
    if (count === 0) {
      let end = lineAt(data, line.next)
      const trailers = []
      while (end && end.end > end.at) { trailers.push(end.text); end = lineAt(data, end.next) }
      return { chunks, trailers, to: end ? end.next : data.length, done: Boolean(end) && !side.missing(line.at, end.next), missing }
    }
    const stop = Math.min(data.length, line.next + count)
    chunks.push({ at: o, size: count, dataAt: line.next, end: stop }); missing += side.missing(line.next, stop)
    if (line.next + count + 2 > data.length) return { chunks, to: data.length, done: false, missing }
    o = line.next + count + (data[line.next + count] === CR ? 2 : 1)
  }
}

function readBody(side, message, request) {
  const { data } = side, { bodyAt, status, kind } = message, declared = header(message, 'content-length'), coding = header(message, 'transfer-encoding').toLowerCase()
  const none = kind === 'request' ? !declared && !coding : status < 200 || status === 204 || status === 304 || request?.method === 'HEAD' || (request?.method === 'CONNECT' && status < 300)
  if (!message.whole) return { form: 'unknown', to: bodyAt, complete: false, missing: 0, parts: [] }
  if (none) return { form: 'none', to: bodyAt, complete: true, missing: 0, parts: [] }
  if (/\bchunked$/.test(coding)) { const walk = readChunks(side, bodyAt); return { form: 'chunked', ...walk, complete: walk.done && !walk.missing, parts: walk.chunks.map(chunk => [chunk.dataAt, chunk.end]) } }
  if (/^\d{1,15}$/.test(declared)) {
    const size = Number(declared), to = Math.min(data.length, bodyAt + size), missing = side.missing(bodyAt, to) + (bodyAt + size - to)
    return { form: 'length', declared: size, to, complete: missing === 0, missing, parts: size ? [[bodyAt, to]] : [] }
  }
  // Without a length the body lasts until the server closes the connection, so only a captured FIN proves its end.
  const missing = side.missing(bodyAt, side.length)
  return { form: 'close', to: data.length, complete: missing === 0 && side.fin !== null, missing, parts: data.length > bodyAt ? [[bodyAt, data.length]] : [], open: side.fin === null }
}

/** The messages of one direction. `requests` tell which answer belongs to which request, and that an answer to HEAD has no body. */
function readSide(side, way, requests = []) {
  const { data } = side, out = []
  let at = 0, tunnel = null, used = 0, skipped = false
  while (at < data.length && out.length < MAX_MESSAGES) {
    const message = readHead(side, at)
    if (!message || side.missing(at, message.firstLine.next)) {
      const next = side.resume(at, start => looksHttp(data, start))
      if (!next) break
      at = next.at; skipped = true; continue
    }
    Object.assign(message, { way, side, first: side.packetAt(at) })
    if (message.kind === 'response') {
      // An answer belongs to the oldest open request sent before it. Where bytes were skipped, answers may be lost and counting
      // fails. A client that waits for each answer acknowledges everything before it asks again, so the answer to the newest
      // request starts at the byte which that request acknowledged. If this one does not, it stays alone.
      if (skipped) {
        while (requests[used + 1]?.first.number < message.first.number) used++
        if (requests[used]?.first.number < message.first.number && (requests[used].first.tcp.view.ack ?? 1) - 1 !== message.from) used++
      }
      skipped = false
      const request = requests[used]
      if (request && request.first.number < message.first.number) { message.request = request; if (message.status >= 200 || message.status === 101) { used++; request.response = message } }
    }
    message.body = readBody(side, message, message.request)
    message.to = message.body.to
    const closing = message.body.form === 'close' && message.body.complete ? side.finPacket : null
    message.last = message.body.complete ? [side.completed(message.from, message.to), closing].reduce((a, b) => !a || (b && b.number > a.number) ? b : a) : side.completed(message.from, Math.min(message.bodyAt, data.length))
    out.push(message)
    if ((message.kind === 'response' && (message.status === 101 || (message.request?.method === 'CONNECT' && message.status >= 200 && message.status < 300)))) { tunnel = message.to; break }
    if (message.to <= at) break
    at = message.to
  }
  return { messages: out, tunnel }
}

/** `{ requests, responses, pairs, tunnel }` or null when neither direction holds an HTTP/1.x message. */
export function parseHttp(stream) {
  // The first bytes decide. Only where bytes before it are missing may a later segment be the first one with a start line.
  const starts = stream.sides.map(side => side.resume(-1, at => (at === 0 || stream.assumed || side.missing(0, at) > 0) && looksHttp(side.data, at)))
  if (!starts.some(Boolean)) return null
  const first = starts.map((piece, way) => piece ? { way, request: REQUEST.test(lineAt(stream.sides[way].data, piece.at).text) } : null).find(Boolean), client = first.request ? first.way : 1 - first.way
  if (stream.assumed) stream.client = client
  const asked = readSide(stream.sides[client], client), requests = asked.messages.filter(message => message.kind === 'request')
  const answered = readSide(stream.sides[1 - client], 1 - client, requests), responses = answered.messages.filter(message => message.kind === 'response')
  if (!requests.length && !responses.length) return null
  // Interim answers (1xx) are listed as frames; the pair is the request and its final answer.
  const pairs = [...requests.map(request => ({ request, response: request.response ?? null })), ...responses.filter(response => !response.request).map(response => ({ request: null, response }))].sort((a, b) => (a.request ?? a.response).first.number - (b.request ?? b.response).first.number)
  return { requests, responses, pairs, tunnel: answered.tunnel }
}

/** Joins the body and undoes its content coding: `{ data, stored, encoding, note }`. `budget.left` bounds the whole capture. */
export function bodyOf(message, budget) {
  const { side, body } = message, parts = body.parts.map(([from, to]) => side.data.subarray(from, to)), stored = parts.length === 1 ? parts[0] : concat(parts), encoding = header(message, 'content-encoding').toLowerCase()
  const missing = body.lost ? `${body.missing ? `${body.missing} bytes of a chunk are missing, and ` : ''}the size of the next chunk is not in the capture. The rest of this body is only in the stream file` : body.missing ? `${body.missing} bytes are missing` : body.form === 'chunked' && !body.complete ? 'the last chunk is not in the capture' : body.open ? 'the end of the connection is not in the capture, so its length is not confirmed' : ''
  const doubtful = side.doubtful(message.from, message.to)
  const note = [missing ? `Incomplete: ${missing}${body.missing && side.missing(message.bodyAt, message.to) ? '; missing bytes inside the body are filled with zeros' : ''}` : '', doubtful].filter(Boolean).join('. ')
  if (!encoding || encoding === 'identity') return { data: stored, stored: stored.length, encoding: '', note }
  if (!body.complete && !body.open) return { data: stored, stored: stored.length, encoding, note: `${note}. The ${encoding} data was left compressed` }
  const decode = { gzip: gunzip, 'x-gzip': gunzip, deflate: (input, options) => { try { return inflateZlib(input, options) } catch { return inflateRaw(input, options) } } }[encoding]
  if (!decode) return { data: stored, stored: stored.length, encoding, note: `The body uses the content coding "${encoding}", which this workbench does not decode` }
  try {
    const { data } = decode(stored, { max: Math.min(LIMITS.inflatedBytes, budget.left) })
    budget.left -= data.length
    return { data, stored: stored.length, encoding, note }
  } catch (error) { if (!(error instanceof FormatError)) throw error; return { data: stored, stored: stored.length, encoding, note: `The ${encoding} data was left compressed: ${error.message}` } }
}

/** Why a message is incomplete, or what was special about decoding its body. */
export const noteOf = message => message.body.form === 'unknown' ? 'Incomplete: the end of the header is not in the capture' : message.entity?.note ?? ''

/** A file name for a body, safe to use inside an evidence reference. The name comes from the traffic, so it proves nothing. */
export function safeName(value, fallback) {
  let name = value
  try { name = decodeURIComponent(value) } catch { /* A broken escape stays as it was sent. */ }
  // eslint-disable-next-line no-control-regex
  name = name.replace(/[\\/:#?*"<>|\u0000-\u001f\u007f]+/g, '_').replace(/^[.\s_]+$|^\.+/, '').trim()
  return name.length > 100 ? `${name.slice(0, 80)}…${name.slice(-19)}` : name || fallback
}
export function bodyName(message) {
  const type = header(message, 'content-type').split(';')[0].trim().toLowerCase(), disposition = header(message, 'content-disposition'), extended = /filename\*=(?:[\w-]+)?'[^']*'([^;\s]+)/i.exec(disposition), plain = /filename="((?:[^"\\]|\\.)*)"|filename=([^;\s]+)/i.exec(disposition)
  const uri = (message.kind === 'request' ? message.uri : message.request?.uri) ?? '', last = uri.replace(/^[a-z]+:\/\/[^/]*/i, '').split(/[?#]/)[0].split('/').pop()
  const extension = { 'text/html': '.html', 'application/json': '.json', 'text/plain': '.txt', 'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg', 'application/zip': '.zip' }[type] ?? '.bin'
  if (message.kind === 'request') return `${safeName(extended?.[1] ?? plain?.[1] ?? plain?.[2] ?? last, 'request')}${extended || plain ? '' : '.request-body'}`
  return safeName(extended?.[1] ?? plain?.[1]?.replace(/\\(.)/g, '$1') ?? plain?.[2] ?? last, `index${extension}`)
}
/** The address a request asks for. A request to a proxy holds it already, and CONNECT names only host and port. */
export const fullUri = (message, server = '') => message.uri.startsWith('/') ? `http://${header(message, 'host') || server}${message.uri}` : message.uri
export const contentType = message => header(message, 'content-type').split(';')[0].trim()
/** The line of the packet list. Like Wireshark it names the type of a body, except the one that says nothing. */
export function httpInfo(message) {
  const named = contentType(message), type = message.body.parts.length && named && named !== 'application/octet-stream' ? `  (${named})` : ''
  const start = message.kind === 'request' ? `${message.method} ${message.uri} ${message.version}` : `${message.version} ${message.status} ${message.reason}`
  return `${start}${type}${message.body.complete ? '' : ` [incomplete${message.body.missing ? `: ${message.body.missing} bytes missing` : ''}]`}`
}

const FIELDS = { host: 'http.host', 'user-agent': 'http.user_agent', accept: 'http.accept', 'content-type': 'http.content_type', 'content-length': 'http.content_length_header', 'content-encoding': 'http.content_encoding', 'transfer-encoding': 'http.transfer_encoding', server: 'http.server', date: 'http.date', referer: 'http.referer', cookie: 'http.cookie', 'set-cookie': 'http.set_cookie', location: 'http.location', connection: 'http.connection', authorization: 'http.authorization', 'last-modified': 'http.last_modified', 'cache-control': 'http.cache_control', 'x-forwarded-for': 'http.x_forwarded_for' }
/** `stop` is where the shown bytes end; for an incomplete message that is before the end of its body. */
export function describeHttp(node, message, shift, stop = message.to) {
  const { firstLine: line, body, kind } = message, add = (parent, key, title, value, at, size) => parent.add(key, title, value, at + shift, size)
  const start = add(node, '', kind === 'request' ? 'Request' : 'Response', line.text, line.at, line.next - line.at)
  if (kind === 'request') {
    add(start, 'http.request.method', 'Request Method', message.method, line.at, message.method.length); add(start, 'http.request.uri', 'Request URI', message.uri, line.at + message.method.length + 1, message.uri.length)
    add(start, 'http.request.version', 'Request Version', message.version, line.at + message.method.length + message.uri.length + 2, message.version.length)
  } else {
    add(start, 'http.response.version', 'Response Version', message.version, line.at, message.version.length); add(start, 'http.response.code', 'Status Code', message.status, line.at + message.version.length + 1, 3)
    if (message.reason) add(start, 'http.response.phrase', 'Response Phrase', message.reason, line.at + message.version.length + 5, message.reason.length)
  }
  for (const item of message.headers) add(node, FIELDS[item.name.toLowerCase()] ?? (kind === 'request' ? 'http.request.line' : 'http.response.line'), item.name, item.value, item.at, item.size)
  if (kind === 'request' && header(message, 'host')) node.add('http.request.full_uri', 'Full request URI', fullUri(message), line.at + shift, 0)
  if (message.response) node.add('http.response_in', 'Response in frame', message.response.last.number, line.at + shift, 0)
  if (message.request && message.kind === 'response') node.add('http.request_in', 'Request in frame', message.request.last.number, line.at + shift, 0)
  const bodyEnd = Math.min(body.to, stop)
  if (body.form === 'chunked') { const list = add(node, '', 'HTTP chunked body', `${body.chunks.length} ${body.chunks.length === 1 ? 'chunk' : 'chunks'}`, message.bodyAt, bodyEnd - message.bodyAt); for (const chunk of body.chunks.filter(item => item.dataAt <= stop).slice(0, 200)) { const size = Math.min(chunk.end, stop) - chunk.dataAt; add(list, 'http.chunk_size', 'Chunk size', `${chunk.size} octets`, chunk.at, chunk.dataAt - chunk.at); add(list, 'http.chunk_data', 'Chunk data', `${size} bytes`, chunk.dataAt, size) } }
  else if (body.parts.length) add(node, 'http.file_data', 'File Data', `${bodyEnd - message.bodyAt} bytes${bodyEnd < message.bodyAt + (body.declared ?? 0) ? ` of ${body.declared} in this frame` : ''}`, message.bodyAt, bodyEnd - message.bodyAt)
  if (noteOf(message)) node.add('', 'Note', noteOf(message), message.bodyAt + shift, 0)
}
