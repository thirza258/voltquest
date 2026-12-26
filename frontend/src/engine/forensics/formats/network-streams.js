/**
 * TCP and UDP streams: which frames belong together, what the sequence numbers say about loss and repetition, and the bytes
 * of each direction in order. The labels ("Retransmission", "Dup ACK", …) follow the rules that Wireshark documents in its
 * "TCP Analysis" chapter, so both tools name the same frames. They are deductions from one capture point, not facts.
 */
import { FLAG, flagText } from './network-packet.js'

/** Signed distance between 32-bit sequence numbers, so counting works across the wrap from 4294967295 to 0. */
const diff = (a, b) => (a - b) | 0
/** A larger hole ends the reassembled bytes: such a jump is more likely a damaged or forged header than one lost segment. */
export const MAX_HOLE = 1 << 20
const HOLE_BUDGET = 16 << 20
const CONTROL = FLAG.SYN | FLAG.FIN | FLAG.RST

const LABELS = {
  reused: '[TCP Port numbers reused]', zeroProbe: '[TCP ZeroWindowProbe]', zero: '[TCP ZeroWindow]', lost: '[TCP Previous segment not captured]', keep: '[TCP Keep-Alive]', update: '[TCP Window Update]', full: '[TCP Window Full]',
  keepAck: '[TCP Keep-Alive ACK]', zeroProbeAck: '[TCP ZeroWindowProbeAck]', ackLost: '[TCP ACKed unseen segment]', again: '[TCP Retransmission]', fast: '[TCP Fast Retransmission]', spurious: '[TCP Spurious Retransmission]', order: '[TCP Out-Of-Order]',
}
/** Wireshark puts each label in front of the earlier ones, in this order. */
const ORDER = ['again', 'fast', 'spurious', 'order', 'reused', 'lost', 'ackLost', 'update', 'full', 'keep', 'keepAck', 'dup', 'zeroProbe', 'zero', 'zeroProbeAck']

class Side {
  constructor(ip, port) {
    Object.assign(this, { ip, port, base: null, syn: false, fin: null, frames: 0, bytes: 0, dataBytes: 0, repeated: 0, segments: [], pieces: [], holes: [], notes: [], data: new Uint8Array(0), length: 0 })
    // What the analysis remembers about the last packets of this direction.
    Object.assign(this, { scale: -1, fresh: true, window: 0, next: null, nextTime: 0, nextLength: 0, ack: 0, time: 0, known: null, dups: 0, original: 0, last: new Set(), waiting: [], sacks: [] })
  }
  /** The piece that holds byte `at`, or the first one after it. */
  find(at) { let low = 0, high = this.pieces.length; while (low < high) { const mid = (low + high) >> 1; if (this.pieces[mid].end <= at) low = mid + 1; else high = mid } return low }
  packetAt(at) { const piece = this.pieces[this.find(at)]; return piece && piece.at <= at ? piece.packet : null }
  /** Frame that brought the last missing byte of a range: the moment a receiver could read it. */
  completed(from, to) {
    let last = null
    for (let i = this.find(from); i < this.pieces.length && this.pieces[i].at < to; i++) if (!last || this.pieces[i].packet.number > last.number) last = this.pieces[i].packet
    return last
  }
  /** Says when bytes of a range came in frames with a wrong checksum: they may not be what was sent. */
  doubtful(from, to) {
    const frames = new Set()
    for (let i = this.find(from); i < this.pieces.length && this.pieces[i].at < to; i++) if (this.pieces[i].packet.tcp.sum?.state === 'bad') frames.add(this.pieces[i].packet.number)
    return frames.size ? `The TCP checksum of ${frames.size === 1 ? `frame ${[...frames][0]}` : `${frames.size} frames`} is incorrect, so the content may be damaged` : ''
  }
  /** Where a reader can go on after lost bytes: the next captured piece behind `at` whose first byte passes the test. */
  resume(at, test) { for (let i = this.find(at); i < this.pieces.length; i++) if (this.pieces[i].at > at && this.pieces[i].at < this.data.length && test(this.pieces[i].at)) return this.pieces[i]; return null }
  /** Index of the first hole that ends after `at`. */
  holeAfter(at) { let low = 0, high = this.holes.length; while (low < high) { const mid = (low + high) >> 1; if (this.holes[mid][1] <= at) low = mid + 1; else high = mid } return low }
  /** Where the unbroken bytes from `at` on end: at the next hole or at the end of the data. */
  solid(at) { return Math.max(at, Math.min(this.data.length, this.holes[this.holeAfter(at)]?.[0] ?? this.data.length)) }
  missing(from, to) {
    let low = this.holeAfter(from), sum = 0
    for (; low < this.holes.length && this.holes[low][0] < to; low++) sum += Math.min(this.holes[low][1], to) - Math.max(this.holes[low][0], from)
    return sum
  }
}

class Stream {
  constructor(kind, index, p, t) { Object.assign(this, { kind, index, id: `${kind}-${index}`, sides: [new Side(p.src, t.sport), new Side(p.dst, t.dport)], packets: [], client: 0, assumed: true, rtt: 0, synTime: null, closed: false, protocol: '', notes: [] }) }
  get start() { return this.packets[0] }
  get end() { return this.packets.at(-1) }
  get clientSide() { return this.sides[this.client] }
  get serverSide() { return this.sides[1 - this.client] }
}

/** Sequence analysis of one packet. `s` is the sender's side and `r` the receiver's. Returns the labels that apply. */
function analyse(stream, p, s, r) {
  const { seq, ack, flags, len, window, sacks = [] } = p.tcp, now = p.time, found = new Set(), control = flags & CONTROL
  let dup = null
  const quiet = len === 0 && !control, same = seq === s.next && ack === s.ack
  function sequence() {
    if (len === 1 && seq === s.next && r.window === 0) { found.add('zeroProbe'); return }
    if (window === 0 && !control) found.add('zero')
    if (s.next !== null && diff(seq, s.next) > 0 && !(flags & FLAG.RST)) found.add('lost')
    if (len <= 1 && s.next !== null && seq === (s.next - 1) >>> 0 && !control) found.add('keep')
    if (quiet && window && window !== s.window && same) found.add('update')
    if (len && r.scale !== -1 && !control && (seq + len) >>> 0 === (r.ack + r.window * 2 ** (r.fresh || r.scale < 0 ? 0 : r.scale)) >>> 0) found.add('full')
    if (quiet && window && window === s.window && same && r.last.has('keep')) { found.add('keepAck'); return }
    if (quiet && !window && !s.window && seq === s.next && (ack === s.ack || diff(ack, s.ack) === 1) && r.last.has('zeroProbe')) {
      found.add('zeroProbeAck')
      if (diff(ack, s.ack) === 1) r.next = r.known = ack
      return
    }
    if (quiet && window && window === s.window && same) { s.dups++; found.add('dup'); dup = { frame: s.original, count: s.dups } }
  }
  sequence()
  if (ack !== s.ack) { s.original = p.number; s.dups = 0 }
  if (r.known !== null && flags & FLAG.ACK && diff(ack, r.known) > 0) {
    if (diff(ack, s.ack) === 1 && seq === s.next && r.last.has('zeroProbe')) { r.next = r.known = ack; found.add('update') } else {
      // The receiver confirms data this capture never saw. Skip the hole once instead of reporting it for every later packet.
      let from = 0, to = 0
      for (const item of r.waiting) { if (from === to) { from = item.seq; to = item.next } if (diff(item.seq, ack) >= 0) { if (item.next === from) from = item.seq; else { from = item.seq; to = item.next } } }
      r.known = ack === from && diff(to, ack) > 0 ? to : ack
      found.add('ackLost')
    }
  }
  if ((len || flags & (FLAG.SYN | FLAG.FIN)) && !found.has('keep')) repetition()
  function repetition() {
    const behind = s.next !== null && diff(seq, s.next) < 0 && !(len > 1 && seq === (s.next - 1) >>> 0), end = (seq + len) >>> 0
    if (len && r.ack && diff(end, r.ack) <= 0) { found.add('spurious'); return }
    if (!behind) return
    const since = Math.max(0, now - r.time), sacked = r.sacks.some(([left, right]) => diff(seq, left) >= 0 && diff(end, right) <= 0), amount = r.sacks.reduce((sum, [left, right]) => sum + diff(right, left), 0)
    if (since < 20e6 && ((r.dups >= 2 && r.ack === seq) || (r.sacks.length && r.ack === seq && !sacked && amount > 2 * (r.mss ?? 0)) || (r.dups >= 2 && r.sacks.length && !sacked))) { found.add('fast'); return }
    const seen = s.waiting.some(item => diff(seq, item.seq) >= 0 && diff(end, item.next) <= 0)
    if (since < (stream.rtt || 3e6) && !seen && ((end + (flags & (FLAG.SYN | FLAG.FIN) ? 1 : 0)) >>> 0 !== s.next || s.nextLength === 0)) { found.add('order'); return }
    found.add('again')
  }

  const one = flags & (FLAG.SYN | FLAG.FIN) ? 1 : 0, next = (seq + len + one) >>> 0
  if ((len || one) && s.waiting.length < 10000) s.waiting.unshift({ seq, next })
  if (s.next === null || diff(next, s.next + one) > 0) s.nextLength = len
  if ((s.next === null || diff(next, s.next) > 0) && !found.has('zeroProbe')) { s.next = next; s.nextTime = now }
  if ((s.known === null || seq === s.known) && !found.has('zeroProbe')) s.known = s.next
  s.window = window; s.ack = ack; s.time = now
  if (flags & FLAG.ACK && r.waiting.length) r.waiting = r.waiting.flatMap(item => diff(item.next, ack) <= 0 ? [] : [diff(ack, item.seq) > 0 ? { seq: ack, next: item.next } : item])
  s.last = new Set(found)

  if (p.tcp.sacks) {
    // A repeated acknowledgement can carry news in its SACK blocks; it still is a duplicate ACK.
    const isNew = sacks.some(([left, right]) => !s.sacks.some(old => old[0] === left && old[1] === right)), old = sacks.length && (diff(sacks[0][1], ack) <= 0 || (sacks.length > 1 && diff(sacks[1][0], sacks[0][1]) < 0 && diff(sacks[1][1], sacks[0][1]) >= 0))
    if (found.delete('update')) { s.dups++; found.add('dup'); dup = { frame: s.original, count: s.dups } }
    if (isNew && !old && !found.size && quiet && window && sacks.length < 4) { s.dups = 1; found.add('dup'); dup = { frame: s.original, count: 1 } }
    s.sacks = sacks
  }
  return { found, dup }
}

function follow(stream, p, reused) {
  const { tcp } = p, way = p.src === stream.sides[0].ip && tcp.sport === stream.sides[0].port ? 0 : 1, s = stream.sides[way], r = stream.sides[1 - way], syn = tcp.flags & FLAG.SYN
  if (s.base === null) { s.base = syn ? tcp.seq : (tcp.seq - 1) >>> 0; s.syn = Boolean(syn) } else if (syn && tcp.seq === s.base) { s.syn = true; if (!(tcp.flags & FLAG.ACK) && s.known !== null) s.next = s.known }
  if (r.base === null && tcp.flags & FLAG.ACK) r.base = (tcp.ack - 1) >>> 0
  if (syn) { stream.client = tcp.flags & FLAG.ACK ? 1 - way : way; stream.assumed = false; s.mss = tcp.mss }
  const { found, dup } = analyse(stream, p, s, r)
  if (reused) found.add('reused')
  if (syn) {
    if (tcp.scale !== undefined) s.scale = Math.min(14, tcp.scale)
    if (s.scale === -1) s.scale = r.scale = -2
    else if (tcp.flags & FLAG.ACK && r.scale === -2) s.scale = -2
    if (!(tcp.flags & FLAG.ACK)) stream.synTime = p.time
    s.fresh = true
  } else if (tcp.flags & FLAG.ACK) { if (stream.synTime !== null && !stream.rtt) stream.rtt = p.time - stream.synTime; s.fresh = false }
  if (tcp.flags & (FLAG.RST | FLAG.FIN)) stream.closed = true

  const seq = (tcp.seq - s.base) >>> 0, scaled = s.scale >= 0 && !syn, one = tcp.flags & (FLAG.SYN | FLAG.FIN) ? 1 : 0
  const labels = ORDER.filter(id => found.has(id)).map(id => ({ id, text: id === 'dup' ? `[TCP Dup ACK ${dup.frame}#${dup.count}]` : LABELS[id] }))
  tcp.view = { stream: stream.index, side: way, seq, ack: tcp.flags & FLAG.ACK ? (tcp.ack - r.base) >>> 0 : null, next: seq + tcp.len + one, window: scaled ? tcp.window * 2 ** s.scale : tcp.window, scaling: s.scale >= 0 ? 2 ** s.scale : 0, labels, sacks: tcp.sacks?.map(block => block.map(edge => (edge - r.base) >>> 0)) }
  const { view } = tcp, options = tcp.options.flatMap(({ kind }) => kind === 2 && tcp.mss !== undefined ? [`MSS=${tcp.mss}`] : kind === 3 && tcp.scale !== undefined ? [`WS=${2 ** Math.min(14, tcp.scale)}`] : kind === 4 ? ['SACK_PERM'] : kind === 5 ? view.sacks.flatMap(([left, right]) => [`SLE=${left}`, `SRE=${right}`]) : kind === 8 && tcp.stamps ? [`TSval=${tcp.stamps[0]}`, `TSecr=${tcp.stamps[1]}`] : [])
  p.info = [...labels.map(label => label.text).reverse(), `${tcp.sport} → ${tcp.dport} [${flagText(tcp.flags) || '<None>'}] Seq=${seq}${view.ack === null ? '' : ` Ack=${view.ack}`} Win=${view.window} Len=${tcp.len}`, ...options].join(' ')
  if (tcp.sum?.state === 'bad') p.info += ' [TCP CHECKSUM INCORRECT]'

  const at = diff(tcp.seq + (syn ? 1 : 0), s.base + 1)
  if (tcp.len) { p.segment = { packet: p, at, len: tcp.len, data: p.frame.data.subarray(tcp.dataAt, tcp.dataEnd), keep: found.has('keep') || found.has('zeroProbe') }; s.segments.push(p.segment) }
  if (tcp.flags & FLAG.FIN) { s.fin = at + tcp.len; s.finPacket = p }
  if (view.ack !== null) r.acked = Math.max(r.acked ?? 0, diff(tcp.ack, r.base + 1))
  return way
}

/** Puts the segments of one direction in order. The first copy of a byte counts; a later copy that differs is reported. */
function assemble(s, budget) {
  const near = s.segments.filter(({ at }) => at > -MAX_HOLE), origin = s.syn ? 0 : near.reduce((low, { at }) => Math.min(low, at), 0), { pieces } = s
  s.origin = origin
  let end = 0
  if (near.length < s.segments.length) s.notes.push(`${s.segments.length - near.length} segments lie far before the captured data and are left out`)
  for (const segment of near) {
    const from = segment.at - origin, to = from + segment.data.length
    let at = from, fresh = 0, differs = false
    if (at < 0) { if (to <= 0) { segment.fresh = 0; continue } at = 0 }
    end = Math.max(end, from + segment.len)
    const insert = (index, a, z) => { pieces.splice(index, 0, { at: a, end: z, data: segment.data.subarray(a - from, z - from), packet: segment.packet }); fresh += z - a }
    let i = pieces.length && pieces.at(-1).end <= at ? pieces.length : s.find(at)
    while (at < to) {
      const other = pieces[i]
      if (!other || other.at >= to) { insert(i, at, to); break }
      if (other.at > at) { insert(i, at, other.at); at = other.at; i++ }
      const stop = Math.min(to, other.end)
      // A keep-alive probe repeats one old byte with any value, so it cannot contradict the data.
      if (!segment.keep) for (let j = at; j < stop && !differs; j++) differs = segment.data[j - from] !== other.data[j - other.at]
      at = stop; i++
    }
    segment.fresh = fresh
    if (fresh < segment.data.length) { s.repeated += segment.data.length - fresh; segment.differs = differs; if (differs) s.notes.push(`Frame ${segment.packet.number} repeats bytes with different content. The first copy is shown`) }
  }
  s.dataBytes = pieces.reduce((sum, piece) => sum + piece.end - piece.at, 0)
  const last = pieces.at(-1)?.end ?? 0, fin = s.fin === null ? null : s.fin - origin
  if (fin !== null) end = Math.max(end, Math.min(fin, last + MAX_HOLE))
  // An acknowledgement also counts the FIN, so it proves data only up to the FIN.
  const acked = s.acked === undefined ? 0 : fin !== null ? Math.min(s.acked - origin, fin) : s.acked - origin
  if (acked - end <= MAX_HOLE) end = Math.max(end, acked)
  let at = 0, stop = null
  for (const piece of [...pieces, { at: end, end }]) {
    if (piece.at > at) {
      if (stop === null && (piece.at - at > MAX_HOLE || (budget.left -= piece.at - at) < 0)) { stop = at; s.notes.push(`${piece.at - at} bytes are missing at offset ${at}, more than this reader fills. The stream file ends there`) }
      s.holes.push([at, piece.at])
    }
    at = Math.max(at, piece.end)
  }
  s.length = Math.max(end, last)
  const size = stop ?? last
  if (pieces.length === 1 && pieces[0].at === 0 && size === last) s.data = pieces[0].data
  else { s.data = new Uint8Array(size); for (const piece of pieces) if (piece.at < size) s.data.set(piece.data, piece.at) }
  s.complete = !s.holes.length
}

const streamKey = (kind, ip, { sport, dport }) => { const a = `${ip.src} ${sport}`, b = `${ip.dst} ${dport}`; return `${kind} ${a < b ? `${a} ${b}` : `${b} ${a}`}` }

/** `{ tcp, udp }`: streams in order of their first frame, numbered from 0 as Wireshark numbers them. */
export function trackStreams(packets) {
  const tcp = [], udp = [], open = new Map(), budget = { left: HOLE_BUDGET }, next = { tcp: 0, udp: 0 }, quoted = new Map()
  for (const p of packets) {
    const t = p.tcp ?? p.udp
    if (!t) {
      // Wireshark also gives a number to a connection it only knows from the header an ICMP error quotes. Leaving that number
      // free here keeps the numbers of all later streams equal in both tools.
      const inner = p.icmp ? p.layers.filter(layer => layer.quoted && !layer.partial) : [], ip = inner.find(layer => layer.src), port = inner.find(layer => layer.sport !== undefined), key = ip && port ? streamKey(port.kind, ip, port) : null
      if (key && !open.has(key) && !quoted.has(key)) quoted.set(key, next[port.kind]++)
      continue
    }
    const kind = p.tcp ? 'tcp' : 'udp', key = streamKey(kind, p, t), list = p.tcp ? tcp : udp
    let stream = open.get(key), reused = false
    if (stream && p.tcp?.flags & FLAG.SYN) {
      // The same addresses and ports with another start number, or after an end, are a new connection.
      const side = stream.sides[p.src === stream.sides[0].ip && t.sport === stream.sides[0].port ? 0 : 1]
      if (side.base !== null && (side.base !== t.seq || stream.closed)) { stream = null; reused = true }
    }
    if (!stream) { stream = new Stream(kind, quoted.get(key) ?? next[kind]++, p, t); quoted.delete(key); open.set(key, stream); list.push(stream) }
    stream.packets.push(p); p.stream = stream
    p.way = p.tcp ? follow(stream, p, reused) : p.src === stream.sides[0].ip && t.sport === stream.sides[0].port ? 0 : 1
    if (p.udp) p.udp.stream = stream.index
    const side = stream.sides[p.way]
    side.frames++; side.bytes += p.frame.length
    if (p.udp) side.dataBytes += t.dataEnd - t.dataAt
  }
  for (const list of [tcp, udp]) list.sort((a, b) => a.index - b.index)
  for (const stream of tcp) for (const side of stream.sides) assemble(side, budget)
  for (const stream of [...tcp, ...udp]) if (stream.assumed) {
    const [{ port: a }, { port: b }] = stream.sides
    // Without the opening SYN the roles are a guess: a service port is lower than the port a client is given.
    if ((a < 1024 && b >= 1024) || (a < 49152 && b >= 49152)) stream.client = 1
  }
  return { tcp, udp }
}

/**
 * A conversation in reading order: runs of data in one direction, holes, and repeated segments (which carry no new data).
 * A run ends when the other side speaks, at a hole, or at `max` bytes, so every item has one time and one direction.
 */
export function conversation(stream, max = 4096) {
  const items = []
  if (stream.kind === 'udp') {
    for (const p of stream.packets) items.push({ way: p.way, kind: 'data', at: null, packet: p, frames: 1, last: p, data: p.frame.data.subarray(p.udp.dataAt, p.udp.dataEnd) })
    return items
  }
  // A byte can be read once everything before it has arrived, so a late segment moves the ones after it to its own time.
  const queue = []
  stream.sides.forEach((s, way) => {
    let shown = 0, at = 0, seen = null
    const holes = new Map(s.holes)
    for (const piece of s.pieces) {
      if (!seen || piece.packet.number > seen.number) seen = piece.packet
      if (holes.has(at) && piece.at > at) queue.push({ way, kind: 'gap', at, size: piece.at - at, packet: seen, order: shown++ })
      queue.push({ way, kind: 'data', at: piece.at, data: piece.data, packet: seen, source: piece.packet, order: shown++ })
      at = piece.end
    }
    if (holes.has(at)) queue.push({ way, kind: 'gap', at, size: holes.get(at) - at, packet: seen ?? stream.end, order: shown++ })
    for (const segment of s.segments) if (segment.fresh !== undefined && segment.fresh < segment.data.length) queue.push({ way, kind: 'repeat', at: segment.at - s.origin, size: segment.data.length - segment.fresh, packet: segment.packet, differs: Boolean(segment.differs), keep: segment.keep, order: shown++ })
  })
  queue.sort((a, b) => a.packet.number - b.packet.number || a.way - b.way || a.order - b.order)
  let run = null
  for (const item of queue) {
    if (item.kind !== 'data') { run = null; items.push({ ...item, last: item.packet, frames: 1 }); continue }
    if (run && run.way === item.way && run.at + run.size === item.at && run.size + item.data.length <= max) { run.parts.push(item.data); run.size += item.data.length; run.frames++; run.last = item.packet; continue }
    run = { way: item.way, kind: 'data', at: item.at, size: item.data.length, parts: [item.data], packet: item.source, last: item.packet, frames: 1 }
    items.push(run)
  }
  return items
}
const STREAM_ID = /^(tcp|udp)-(\d{1,5})$/
export const findStream = (streams, id) => { const match = STREAM_ID.exec(String(id)); return match ? streams[match[1]].find(stream => stream.index === Number(match[2])) ?? null : null }
