/** The protocol tree of one frame, with the bytes every field was read from. */
import { hexRows } from '../bytes.js'
import { Field } from './network-fields.js'
import { LINK_TYPES } from './network-capture.js'
import { entityOf } from './network-analysis.js'
import { describeDhcp, describeDns, dhcpName } from './network-dns.js'
import { describeHttp } from './network-http.js'
import { describe, layerName, layerTitle, trailer } from './network-packet.js'
import { describeSmtp } from './network-smtp.js'
import { describeRecord } from './network-tls.js'
import { LIMITS } from '../limits.js'

const TITLES = { dns: 'Domain Name System', http: 'Hypertext Transfer Protocol', tls: 'Transport Layer Security', smtp: 'Simple Mail Transfer Protocol', dhcp: 'Dynamic Host Configuration Protocol' }
const seconds = ns => `${(ns / 1e9).toFixed(9)} s`

/**
 * `{ layers, buffers }`. A field's `offset` counts from the start of the buffer its layer names: buffer 0 is the frame,
 * and a message that needed several frames has a buffer with its reassembled bytes.
 */
export function frameTree(net, p) {
  const { frame } = p, buffers = [], layers = []
  const addBuffer = (title, bytes) => { buffers.push({ index: buffers.length, title, size: bytes.length, truncated: bytes.length > LIMITS.sliceBytes, rows: hexRows(bytes.subarray(0, LIMITS.sliceBytes)) }); return buffers.length - 1 }
  const open = (name, title, buffer, offset, length) => { const layer = Object.assign(new Field(name, title, '', offset, length), { title, buffer, fields: [] }); layers.push(layer); return layer }
  const source = { open: (name, title, bytes) => open(name, title, addBuffer(title, bytes), 0, bytes.length) }
  addBuffer(`Frame (${frame.captured} bytes)`, frame.data)

  const top = open('frame', `Frame ${p.number}: ${frame.length} bytes on wire, ${frame.captured} bytes captured`, 0, 0, frame.captured), face = net.capture.interfaces[frame.interface], before = net.packets[p.number - 2]
  top.add('frame.number', 'Frame Number', p.number, 0, 0)
  if (frame.stamp) top.add('frame.time_utc', 'Arrival Time (as stored)', frame.stamp.iso, 0, 0)
  if (before) top.add('frame.time_delta', 'Time since previous frame', seconds(p.time - before.time), 0, 0)
  top.add('frame.time_relative', 'Time since first frame', seconds(p.time), 0, 0); top.add('frame.len', 'Frame Length', `${frame.length} bytes`, 0, 0); top.add('frame.cap_len', 'Capture Length', `${frame.captured} bytes`, 0, 0)
  top.add('frame.encap_type', 'Encapsulation type', `${LINK_TYPES[frame.linktype] ?? 'Unknown'} (${frame.linktype})`, 0, 0)
  if (face?.name) top.add('frame.interface_name', 'Interface name', face.name, 0, 0)
  if (frame.comment) top.add('frame.comment', 'Comment stored in the capture', frame.comment, 0, 0)

  for (const layer of p.layers) {
    const node = open(layerName(layer), layerTitle(layer), 0, layer.at, layer.end - layer.at)
    describe(node, layer, frame.data)
    if (layer === p.tcp && p.partOf) node.add(p.partial ? '' : 'tcp.reassembled_in', p.partial ? 'Part of the incomplete message in frame' : 'Reassembled PDU in frame', p.partOf, layer.at, 0)
  }
  const rest = trailer(p), link = layers.find(layer => layer.name === 'eth')
  if (rest && link) link.add(rest.zero ? 'eth.padding' : 'eth.trailer', rest.zero ? 'Padding' : 'Trailer', `${rest.size} bytes${rest.zero ? ' of zeros' : ''}`, rest.at, rest.size)

  let last = null
  for (const item of p.items) {
    const { layer, stream, from, to } = item
    if (!stream) { const node = open(layer, layer === 'dns' ? `${TITLES.dns} (${item.message.response ? 'response' : 'query'})` : `${TITLES[layer]} (${dhcpName(item.message)})`, 0, p.udp.dataAt, p.udp.dataEnd - p.udp.dataAt); if (layer === 'dns') { describeDns(node, item.message); partner(node, net, item.message, p.udp.dataAt) } else describeDhcp(node, item.message, frame.data); continue }
    const side = stream.sides[item.way], start = p.segment ? p.segment.at - side.origin : Infinity, end = start + (p.segment?.data.length ?? 0), inside = p.way === item.way && from >= start
    // An incomplete HTTP message is described from the frame that holds its header, as far as that frame goes.
    const stop = item.partial && layer === 'http' && inside && item.message.bodyAt <= end ? Math.min(to, end) : to, own = inside && stop <= end, shift = own ? p.tcp.dataAt - start : -from
    let node
    if (own && last?.layer === layer && last.own) { node = last.node; node.length = stop + shift - node.offset } else {
      const bytes = side.data.subarray(from, to), lost = side.missing(from, to), title = `${TITLES[layer]}${layer === 'dns' ? ` (${item.message.response ? 'response' : 'query'})` : ''}`
      node = open(layer, title, own ? 0 : addBuffer(`Reassembled TCP (${bytes.length} bytes${lost ? `, ${lost} of them missing and shown as 00` : ''})`, bytes), own ? from + shift : 0, stop - from)
      if (!own) node.add('tcp.segments', 'Reassembled from', segments(side, from, to), 0, to - from)
    }
    last = { layer, own, node }
    if (layer === 'dns') { node.add('dns.length', 'Length', to - from - 2, from + shift, 2); describeDns(node, item.message, shift); partner(node, net, item.message, from + shift) }
    else if (layer === 'http') {
      const entity = item.message.body.parts.length ? entityOf(net, item.message) : null
      describeHttp(node, item.message, shift, stop)
      if (entity && (entity.encoding || item.message.body.form === 'chunked')) { const body = source.open('http', `Decoded body (${entity.data.length} bytes${entity.encoding && !entity.note ? `, ${entity.encoding} undone` : ''})`, entity.data); body.add('http.file_data', 'File Data', `${entity.data.length} bytes`, 0, entity.data.length) }
    } else if (layer === 'smtp') describeSmtp(node, item.item, shift)
    else describeRecord(node, item.session, item.record, side.data, shift, source)
  }
  return { layers, buffers }
}
/** The other half of a DNS exchange: a value worked out from the capture, so it has a position but no bytes. */
function partner(node, net, message, at) {
  const { query, reply } = net.dns.exchanges.find(item => item.message === message || item.answer === message) ?? {}
  if (!query || !reply) return
  node.add(message.response ? 'dns.response_to' : 'dns.response_in', message.response ? 'Request In' : 'Response In', (message.response ? query : reply).number, at, 0)
  if (message.response) node.add('dns.time', 'Time', seconds(reply.time - query.time), at, 0)
}
function segments(side, from, to) {
  const frames = []
  for (let i = side.find(from); i < side.pieces.length && side.pieces[i].at < to; i++) if (frames.at(-1) !== side.pieces[i].packet.number) frames.push(side.pieces[i].packet.number)
  return `${frames.length} segment${frames.length === 1 ? '' : 's'}: ${frames.slice(0, 12).map(number => `#${number}`).join(', ')}${frames.length > 12 ? ', …' : ''}`
}
