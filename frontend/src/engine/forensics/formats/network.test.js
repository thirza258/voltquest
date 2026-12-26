import { readFileSync } from 'node:fs'
import { deflateRawSync, deflateSync, gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { encode, hexRows } from '../bytes.js'
import { createState, dispatch } from '../dispatch.js'
import { EvidenceStore } from '../evidence.js'
import { sha256Hex } from '../hash.js'
import { LIMITS } from '../limits.js'
import { parseLog } from '../logs.js'
import { createVfs } from '../vfs.js'
import network from './network.js'
import { analyse } from './network-analysis.js'
import { safeName } from './network-http.js'
import { damageReport } from './robustness.js'

const dir = new URL('../../../../../scripts/forensics_cases/golden/network/', import.meta.url)
const sample = name => new Uint8Array(readFileSync(new URL(name, dir))), json = name => JSON.parse(readFileSync(new URL(name, dir), 'utf8'))
/** What tshark, tcpdump, scapy, dpkt and cryptography read: see scripts/forensics_cases/crosscheck/network.py. */
const golden = json('golden.json'), trees = json('trees.json')

/** A state with one working copy, as a learner would have it. */
function open(bytes, name = 'capture.pcap') {
  const store = new EvidenceStore('test'), sha256 = sha256Hex(bytes)
  store.load({ id: 'EV-001', name, size: bytes.length, sha256, recordedSha256: sha256 }, bytes)
  store.makeCopy('EV-001')
  return { ...createState(), store, vfs: createVfs(store) }
}
const states = new Map(), opened = name => { if (!states.has(name)) states.set(name, open(sample(name), name)); return states.get(name) }
const op = (state, name, args = {}) => dispatch(state, `net.${name}`, { ref: 'EV-001', ...args })
const rows = (state, query = '') => dispatch(state, 'records.open', { ref: 'EV-001', query, limit: 5000 }).rows
const numbers = (state, query) => rows(state, query).map(row => Number(row.cells['frame.number']))
const files = state => dispatch(state, 'fs.list', { ref: 'EV-001' }).entries.filter(entry => !entry.dir)
const hash = (state, path) => { const { size, sha256 } = dispatch(state, 'fs.hash', { ref: `EV-001:${path}` }); return [size, sha256] }
const content = (state, path) => dispatch(state, 'fs.text', { ref: `EV-001:${path}` }).text

/** In these samples segments or the ends of frames are missing on purpose. */
const HOLES = ['damaged-session.pcap', 'cut-short.pcapng', 'lost-messages.pcap']

describe('packet list agrees with tshark', () => {
  const twice = ['HTTP', 'HTTP/1.1 200 OK  (text/plain), HTTP/1.1 404 Not Found  (text/plain)', 'tcp-3'], scapy = { 9: ['IPv4', 'Fragmented IP protocol (proto=UDP 17, off=0, ID=0309)', undefined], 16: ['GRE', 'Generic Routing Encapsulation (47)', undefined] }
  /** Frames with a text of our own: several messages in one frame are separated by a comma, a form keeps its type, the mail text is not repeated, and neither a first fragment nor GRE is decoded. */
  const own = {
    'web-transfer.pcapng': { 66: ['HTTP', 'PUT /api/notes HTTP/1.1  (multipart/form-data)', 'tcp-1'], 86: ['HTTP', 'GET /a.txt HTTP/1.1, GET /b.txt HTTP/1.1', 'tcp-3'], 88: twice }, 'cut-short.pcapng': { 88: twice }, 'scapy.pcap': scapy, 'scapy-big-endian.pcap': scapy, 'scapy.pcapng': scapy,
    'tls-mail.pcap': { 155: ['SMTP/IMF', 'from: Ana <ana@example.test>, subject: Schedule for week 10', 'tcp-5'] },
  }
  for (const [name, { frames, malformed }] of Object.entries(golden.samples)) it(name, () => {
    expect(malformed).toEqual([])
    const ours = [], theirs = []
    rows(opened(name)).forEach(({ cells, stamp }, i) => {
      const [ns, src, dst, protocol, length, info, tcp, udp] = frames[i], number = i + 1
      // Wireshark numbers a stream that an ICMP error quotes; the frame itself belongs to no stream.
      const stream = /^ICMP/.test(protocol) ? undefined : tcp !== null ? `tcp-${tcp}` : udp !== null ? `udp-${udp}` : undefined
      ours.push([number, stamp.source === 'Unix nanoseconds' ? stamp.raw : `${stamp.raw}000`, cells.src, cells.dst, Number(cells.length), cells.protocol, cells.info, cells.stream])
      theirs.push([number, ns, src, dst, length, ...(own[name]?.[number] ?? [protocol.replace('/JSON', ''), info.replace(' , JSON (', '  (').trimEnd(), stream])])
      // For a message with a hole Wireshark writes "Continuation" on every later frame. This reader keeps the TCP line and says
      // "incomplete" on the frame with the header, so only the addresses, times and streams of those frames are compared.
      if (HOLES.includes(name) && (/incomplete/.test(cells.info) || /Continuation|Packet size limited/.test(info))) for (const row of [ours.at(-1), theirs.at(-1)]) row.splice(5, 2)
    })
    expect(ours).toHaveLength(frames.length)
    expect(ours).toEqual(theirs)
  })
  it('finds the frames with a wrong checksum and no others', () => {
    for (const [name, { checksums }] of Object.entries(golden.samples)) expect(numbers(opened(name), 'checksum=bad'), name).toEqual(Object.keys(checksums).map(Number))
    const { warnings } = dispatch(opened('damaged-session.pcap'), 'records.open', { ref: 'EV-001' })
    expect(warnings).toEqual([expect.stringMatching(/^Frames with an incorrect checksum: 1\..*checksum offload/), expect.stringMatching(/^Frames that hold only the pseudo-header checksum: 10\./)])
  })
  it('shows frame comments, resolved names and interface details of a PCAPNG file', () => {
    const { rows: [first], info, warnings } = dispatch(opened('web-transfer.pcapng'), 'records.open', { ref: 'EV-001' })
    expect(first.cells['frame.comment']).toBe('Opened from the task list')
    expect(info).toMatchObject({ Format: 'PCAPNG', 'Byte order': 'little-endian', 'Capture hardware': 'Teaching laptop', 'Operating system': 'Windows 11 (24H2)', 'Capture application': 'VoltQuest capture writer', 'Section comment': 'Copied from switch port 12', 'Interface 0': 'Ethernet 2, Office network, Ethernet, time resolution 1 ns, capture filter "ip or ip6", Windows 11 (24H2)', Frames: 95, 'TCP streams': 5 })
    expect(info['Names stored in the capture']).toContain('203.0.113.20 = files.example.test')
    expect(warnings).toEqual([expect.stringContaining('reports 3 dropped frames')])
  })
})

describe('protocol tree agrees with tshark', () => {
  /** Our text says something else than Wireshark's, mostly a byte count or a decoded value instead of raw bytes. Name, offset and length still have to agree. */
  const wording = new Set(`tcp.payload udp.payload data.data eth.padding http.chunk_data http.file_data tls.app_data tls.handshake.certificate tcp.checksum udp.checksum ip.checksum tcp.checksum.status udp.checksum.status tcp.options.sack_le tcp.options.sack_re vlan.priority ip.proto ipv6.nxt dns.time
    x509af.subject x509af.issuer x509af.notBefore x509af.notAfter x509af.serialNumber x509af.subjectPublicKey x509af.algorithm.id x509ce.dNSName tls.record tcp.segments tcp.analysis.flags smtp.response.code imf.subject imf.from imf.to`.split(/\s+/))
  /** Names we use that Wireshark shows in more places: quoted headers, the request of an answer, end markers, unknown payload as data, signatures. */
  const more = new Set('http.request.uri http.chunk_size dhcp.option.type data.data udp.stream udp.payload udp.checksum_calculated tcp.window_size_scalefactor x509af.algorithm.id tls.handshake tls.handshake.sig_hash_alg frame.comment'.split(' '))
  const plain = value => value.replace(/^[01. ]{4,} = /, '').replace(/(?:\\r|\\n)+$/, '').replace(/\s+/g, ' ').trim()
  for (const [name, frames] of Object.entries(trees)) it(name, () => {
    for (const [number, theirs] of Object.entries(frames)) {
      const { layers, buffers } = op(opened(name), 'frame', { frame: Number(number) }), left = theirs.slice(), wrong = [], used = new Set()
      const visit = field => {
        const line = plain(field.value === '' ? field.label : `${field.label}: ${field.value}`)
        if (field.name) {
          const at = left.findIndex(row => row[0] === field.name && row[1] === field.offset && row[2] === field.length && (wording.has(field.name) || plain(row[3]) === line))
          used.add(field.name)
          if (at < 0) wrong.push([field.name, field.offset, field.length, line]); else left.splice(at, 1)
        }
        field.fields?.forEach(visit)
      }
      // GRE is not decoded, so its data starts earlier; a decoded body has its own buffer, whose bytes are compared by hash below.
      for (const layer of layers.slice(1)) if (!layer.title.startsWith('Decoded body') && !(layer.name === 'data' && name.startsWith('scapy'))) layer.fields.forEach(visit)
      expect(wrong, `frame ${number}`).toEqual([])
      expect(left.filter(row => used.has(row[0]) && !more.has(row[0])), `frame ${number}`).toEqual([])
      expect(buffers[0].rows.flatMap(row => row.hex)).toHaveLength(op(opened(name), 'frame', { frame: Number(number) }).captured)
    }
  })
  it('gives file offsets, the bytes of each frame and the reassembled message', () => {
    const state = opened('tls-mail.pcap'), tree = op(state, 'frame', { record: 'EV-001#frame/7' }), bytes = sample('tls-mail.pcap')
    expect(tree).toMatchObject({ number: 7, ref: 'EV-001#frame/7', src: '203.0.113.80', protocol: 'TLSv1.2', stream: 'tcp-0', total: 171, utc: '2026-03-02T09:15:00.074Z' })
    expect(tree.buffers[0].rows).toEqual(hexRows(bytes.subarray(tree.offset, tree.offset + tree.captured)))
    const [certificate] = op(state, 'tls').sessions[0].certificates, joined = tree.buffers[1].rows.flatMap(row => row.hex)
    const find = fields => fields?.flatMap(field => [field, ...find(field.fields)]) ?? [], field = find(tree.layers.find(layer => layer.buffer === 1).fields).find(item => item.name === 'tls.handshake.certificate')
    expect(sha256Hex(Uint8Array.from(joined.slice(field.offset, field.offset + field.length), pair => parseInt(pair, 16)))).toBe(hash(state, certificate.path.slice(7))[1])
  })
  it('refuses frames, streams and files that do not exist', () => {
    expect(() => op(opened('scapy.pcap'), 'frame', { frame: 26 })).toThrow('Frame 26 does not exist. This capture has 25 frames')
    expect(() => op(opened('scapy.pcap'), 'stream', { stream: 'tcp-9' })).toThrow('tcp-9 does not exist in this capture')
    expect(() => op(open(encode('plain text'), 'notes.txt'), 'dns')).toThrow('EV-001 is not a packet capture')
  })
})

describe('streams, files and names agree with other tools', () => {
  it('reassembles every TCP stream as tshark does', () => {
    let compared = 0
    for (const [name, { follow }] of Object.entries(golden.samples)) for (const [index, sides] of Object.entries(follow)) sides.forEach((expected, side) => {
      const path = `/streams/tcp-${index}-${side ? 'server' : 'client'}.bin`
      if (expected[0]) { compared++; expect(hash(opened(name), path), `${name} ${path}`).toEqual(expected) } else expect(files(opened(name)).map(entry => entry.path)).not.toContain(path)
    })
    expect(compared).toBeGreaterThan(20)
  })
  it('takes the same files out of HTTP', () => {
    const state = opened('web-transfer.pcapng'), list = files(state).filter(entry => entry.path.startsWith('/http/'))
    for (const row of golden.samples['web-transfer.pcapng'].http) expect(list.filter(entry => entry.path.startsWith(`/http/frame-${row['frame.number']}/`)).map(entry => hash(state, entry.path)), row['frame.number']).toEqual(row.bodies ?? [])
    expect(list.map(entry => entry.path)).toEqual(['/http/frame-6/week-10.html', '/http/frame-43/invoice March.pdf', '/http/frame-62/readings.request-body', '/http/frame-64/readings', '/http/frame-66/notes.request-body', '/http/frame-80/status', '/http/frame-88/a.txt', '/http/frame-88/b.txt'])
    expect(list[1]).toMatchObject({ source: 'GET http://files.example.test/files/invoice%20March.pdf', contentType: 'application/pdf', complete: true, stream: 'tcp-0', times: { modified: { iso: expect.stringMatching(/^2026-03-02T08:12:31\.\d{9}Z$/) } } })
    expect(list[0]).toMatchObject({ contentEncoding: 'gzip', size: 7732, storedSize: expect.any(Number) })
  })
  it('pairs HTTP requests with their answers', () => {
    for (const name of ['web-transfer.pcapng', 'damaged-session.pcap']) {
      const { pairs } = op(opened(name), 'http'), requests = golden.samples[name].http.filter(row => row['http.request.method']), split = (row, field) => row[field]?.split('|') ?? []
      expect(pairs.map(pair => [pair.request, pair.method, pair.uri, pair.host])).toEqual(requests.flatMap(row => split(row, 'http.request.method').map((method, i) => [Number(row['frame.number']), method, split(row, 'http.request.uri')[i], split(row, 'http.host')[i]])))
    }
    const { pairs } = op(opened('web-transfer.pcapng'), 'http')
    expect(pairs.map(pair => pair.status)).toEqual([200, 200, 304, 200, 201, 204, 200, 200, 404, null])
    expect(pairs.map(pair => pair.response)).toEqual([6, 43, 49, 53, 64, 68, 80, 88, 88, null])
    expect(pairs[3]).toMatchObject({ method: 'HEAD', responseSize: 0, complete: true, responsePath: null })
  })
  it('gives each answer to the request that tshark names, also after a lost header', () => {
    let compared = 0
    for (const [name, { http }] of Object.entries(golden.samples)) {
      const { pairs } = op(opened(name), 'http')
      for (const row of http.filter(item => item['http.response_in'])) { compared++; expect(new Set(pairs.filter(pair => pair.request === Number(row['frame.number'])).map(pair => pair.response)), `${name} ${row['frame.number']}`).toEqual(new Set(row['http.response_in'].split('|').map(Number))) }
    }
    expect(compared).toBeGreaterThan(20)
    const state = opened('lost-messages.pcap'), { pairs } = op(state, 'http'), answers = golden.samples['lost-messages.pcap'].http.filter(row => row['http.response.code'])
    expect(pairs.map(pair => [pair.request, pair.uri, pair.response, pair.complete])).toEqual([
      [4, '/one.bin', null, false], [10, '/two.bin', 13, true], [15, '/three.bin', 17, true], [25, '/one.bin', 29, true], [null, '', 34, true], [36, '/three.bin', 38, true], [46, '/one.bin', 48, false], [53, '/two.bin', 56, true], [58, '/three.bin', 60, true],
      [68, '/one.bin', 74, false], [77, '/two.bin', 80, true], [89, '/two.bin', 92, true], [94, '/three.bin', 96, true],
    ])
    const saved = files(state).filter(entry => entry.path.startsWith('/http/'))
    expect(saved.map(entry => hash(state, entry.path))).toEqual(answers.map(row => row.bodies[0]))
    expect(saved.map(entry => entry.path)).toEqual(['/http/frame-13/two.bin', '/http/frame-17/three.bin', '/http/frame-29/one.bin', '/http/frame-34/index.bin', '/http/frame-38/three.bin', '/http/frame-56/two.bin', '/http/frame-60/three.bin', '/http/frame-74/one.bin', '/http/frame-80/two.bin', '/http/frame-92/two.bin', '/http/frame-96/three.bin'])
    expect(pairs[0]).toMatchObject({ status: null, responsePath: null, notes: [expect.stringMatching(/^No response header for this request is in the capture/)] })
    // The header ends at the lost segment; lines of a later answer are not added to it.
    expect(pairs[6]).toMatchObject({ status: 200, responseSize: 0, responsePath: null, notes: ['Incomplete: the end of the header is not in the capture'], headers: { response: ['Server: nginx', 'Content-Type: application/octet-stream'] } })
    expect(pairs[9]).toMatchObject({ host: 'files.example.test', responseSize: 3000, notes: ['Incomplete: the end of the header is not in the capture'] })
    expect(op(state, 'frame', { frame: 48 }).layers.at(-1).fields.map(field => field.name || field.label)).toEqual(['Response', 'http.server', 'http.content_type', 'http.request_in', 'Note'])
  })
  it('describes connections as the flags in the capture show them', () => {
    const start = { 'handshake captured': 7, 'handshake not completed': 3, 'SYN-ACK not captured': 5, 'opening SYN not captured': 6, 'started before the capture': 0, refused: 33, 'no answer to the opening SYN': 1 }, end = { data: 8, closed: 16, reset: 32 }, seen = new Set()
    for (const [name, { completeness }] of Object.entries(golden.samples)) {
      const { tcp } = op(opened(name), 'conversations')
      expect(tcp.map(row => { const [first, ...rest] = row.state.split(', '); seen.add(first); return start[first] + rest.reduce((sum, word) => sum + (end[word] ?? 0), 0) }), name).toEqual(Object.values(completeness))
    }
    expect([...seen].sort()).toEqual(Object.keys(start).sort())
  })
  it('uses only fixed texts that the viewer can translate', () => {
    const viewer = readFileSync(new URL('../../../features/forensics/lab/viewers/PacketsView.jsx', import.meta.url), 'utf8'), texts = new Set()
    for (const name of Object.keys(golden.samples)) {
      const state = opened(name)
      for (const row of op(state, 'conversations').tcp) row.state.split(', ').forEach(text => texts.add(text))
      for (const { notes } of [...op(state, 'http').pairs, ...op(state, 'tls').sessions]) notes.filter(note => !/\d{2}/.test(note)).forEach(note => texts.add(note))
    }
    for (const file of ['packet', 'streams', 'analysis']) for (const [, note] of readFileSync(new URL(`network-${file}.js`, import.meta.url), 'utf8').matchAll(/notes\.push\([^'`)]*'([^']+)'/g)) texts.add(note)
    expect(texts.size).toBeGreaterThan(24)
    expect([...texts].filter(text => !viewer.includes(`t('${text}')`))).toEqual([])
  })
  it('gives every summary line the reference and the stored time of the same frame', () => {
    for (const name of ['web-transfer.pcapng', 'tls-mail.pcap', 'lan-basics.pcap']) {
      const state = opened(name), frames = new Map(rows(state).map(row => [row.ref, row]))
      const lines = [...op(state, 'dns').pairs, ...op(state, 'http').pairs, ...op(state, 'tls').sessions, op(state, 'frame', { frame: 3 })]
      for (const { ref, raw, ms, utc } of lines) expect([raw, ms, utc], ref).toEqual([frames.get(ref).stamp.raw, frames.get(ref).ms, frames.get(ref).utc])
      expect(lines.length).toBeGreaterThan(5)
    }
    const shifted = dispatch(opened('lan-basics.pcap'), 'net.dns', { ref: 'EV-001', clock: { skewSeconds: 10 } }).pairs[0]
    expect(shifted.ms).toBe(op(opened('lan-basics.pcap'), 'dns').pairs[0].ms - 10000)
  })
  it('hands a transferred file to the rest of the workbench', () => {
    const state = opened('web-transfer.pcapng'), ref = 'EV-001:/http/frame-43/invoice March.pdf', derived = dispatch(state, 'fs.extract', { ref, method: 'Export from HTTP' })
    expect(derived).toMatchObject({ parent: ref, name: 'invoice March.pdf', sha256: hash(state, '/http/frame-43/invoice March.pdf')[1] })
    expect(dispatch(state, 'fs.stat', { ref })).toMatchObject({ size: 30016, kind: { type: 'pdf' } })
  })
  it('takes the mail out of SMTP and opens it', () => {
    const state = opened('tls-mail.pcap'), path = '/mail/frame-155/message.eml'
    expect(hash(state, path)).toEqual([golden.mail.size, golden.mail.sha256])
    expect(files(state).find(entry => entry.path === path)).toMatchObject({ envelopeFrom: 'ana@example.test', envelopeTo: 'lea@example.test, dock@example.test', complete: true })
    expect(content(state, `${path}:/body.txt`)).toContain('..then the roof')
  })
  it('reads DNS questions and answers', () => {
    const fields = { A: 'dns.a', AAAA: 'dns.aaaa', CNAME: 'dns.cname', MX: 'dns.mx.mail_exchange', NS: 'dns.ns', PTR: 'dns.ptr.domain_name', SRV: 'dns.srv.target', TXT: 'dns.txt' }, codes = { NOERROR: '0', SERVFAIL: '2', NXDOMAIN: '3' }
    for (const [name, { dns }] of Object.entries(golden.samples)) {
      if (!dns.length) continue
      const { pairs } = op(opened(name), 'dns'), row = number => dns.find(item => Number(item['frame.number']) === number), replies = dns.filter(item => item['dns.flags.response'] === 'True')
      expect(pairs.map(pair => pair.query)).toEqual(dns.filter(item => item['dns.flags.response'] === 'False').map(item => Number(item['frame.number'])))
      expect(pairs.map(pair => pair.reply).filter(Boolean)).toEqual(replies.map(item => Number(item['frame.number'])))
      for (const pair of pairs) {
        expect(pair.name).toBe(row(pair.query)['dns.qry.name'])
        if (!pair.reply) continue
        const reply = row(pair.reply), values = kind => pair.records.filter(record => record.type === kind).map(record => kind === 'TXT' ? record.data : record.data.split(' ').pop()).join('|')
        expect([pair.query, codes[pair.rcode]]).toEqual([Number(reply['dns.response_to']), reply['dns.flags.rcode']])
        expect(pair.delay).toBeCloseTo(Number(reply['dns.time']) * 1000, 2)
        for (const [kind, field] of Object.entries(fields)) expect(values(kind), `${pair.name} ${kind}`).toBe(kind === 'TXT' ? (reply[field] ?? '').replace(/first part, \|/, 'first part, ').replace(/(x+)\|/, '$1') : reply[field] ?? '')
        if (pair.records.length) expect(pair.records.map(record => String(record.ttl))).toEqual(reply['dns.resp.ttl'].split('|').slice(0, pair.records.length))
      }
    }
  })
  it('summarises names per domain', () => {
    const { domains, pairs } = op(opened('lan-basics.pcap'), 'dns')
    expect(domains[0]).toMatchObject({ domain: 'example.test', queries: 9, uniqueNames: 7, nxdomain: 1, unanswered: 1, longestName: 23, types: 'A 4, AAAA 1, MX 1, TXT 1, SRV 1, NS 1', clients: '192.168.20.14, fd00:20::14' })
    expect(pairs.find(pair => pair.name === 'silent.example.test')).toMatchObject({ reply: null, rcode: '', answers: '', delay: null })
  })
  it('reads TLS hellos, fingerprints and certificates', () => {
    const { sessions } = op(opened('tls-mail.pcap'), 'tls'), hellos = golden.samples['tls-mail.pcap'].tls
    for (const session of sessions) {
      const [client, server] = [/^1$/, /^2/].map(kind => hellos.find(row => `tcp-${row['tcp.stream']}` === session.stream && kind.test(row['tls.handshake.type'])))
      expect([session.hello, session.sni, session.offeredAlpn, session.ja3String, session.ja3]).toEqual([Number(client['frame.number']), client['tls.handshake.extensions_server_name'] ?? '', (client['tls.handshake.extensions_alpn_str'] ?? '').replace('|', ', '), client['tls.handshake.ja3_full'], client['tls.handshake.ja3']])
      expect(session.offeredCiphers).toHaveLength(client['tls.handshake.ciphersuite'].split('|').length)
      expect([session.reply, session.ja3sString, session.ja3s]).toEqual(server ? [Number(server['frame.number']), server['tls.handshake.ja3s_full'], server['tls.handshake.ja3s']] : [null, '', ''])
    }
    expect(sessions.map(session => session.version)).toEqual(['TLS 1.2', 'TLS 1.3', 'TLS 1.3', 'TLS 1.2', ''])
    const certificates = sessions.flatMap(session => session.certificates)
    expect(certificates.map(({ subject, issuer, start, until, serial, alternatives, key, authority, path }) => ({ sha256: hash(opened('tls-mail.pcap'), path.slice(7))[1], subject, issuer, start, until, serial, alternatives, key, authority }))).toEqual(golden.certificates.map(item => expect.objectContaining(item)))
    expect(certificates.map(item => item.selfIssued)).toEqual([false, false, true])
    expect(sessions[0].notes).toEqual(['The certificate signature was not verified'])
  })
  it('counts protocols like tshark', () => {
    for (const [name, { hierarchy }] of Object.entries(golden.samples)) {
      const path = [], theirs = hierarchy.map(([depth, id, frames, bytes]) => { path.splice(depth, Infinity, id); return [path.slice(1).join('.'), frames, bytes] }).slice(1)
      // Below HTTP and SMTP Wireshark counts file types. Fragments and GRE are its own; frames with holes are described above.
      const skip = id => /\.(?:http|smtp)\./.test(id) || (name.startsWith('scapy') && /^eth\.ip\.(?:udp|data|gre)/.test(id)) || (HOLES.includes(name) && id.endsWith('.http'))
      const { rows: ours, frames } = op(opened(name), 'hierarchy')
      expect(ours.filter(row => !skip(row.id)).map(row => [row.id, row.frames, row.bytes]).sort(), name).toEqual(theirs.filter(([id]) => !skip(id)).sort())
      expect(frames).toBe(hierarchy[0][2])
    }
  })
  it('adds up conversations', () => {
    for (const [name, { frames }] of Object.entries(golden.samples)) {
      const { tcp, ip } = op(opened(name), 'conversations'), size = list => list.reduce((sum, frame) => sum + frame[4], 0)
      for (const item of tcp) {
        const own = frames.filter(frame => `tcp-${frame[6]}` === item.id), up = own.filter(frame => item.client.includes(frame[1]))
        expect([item.packets, item.bytes, item.packetsAB, item.bytesAB, item.start], item.id).toEqual([own.length, size(own), up.length, size(up), Number(BigInt(own[0][0]) - BigInt(frames[0][0])) / 1e6].map((value, i) => i === 4 ? expect.closeTo(value, 2) : value))
      }
      expect(ip.reduce((sum, item) => sum + item.packets, 0)).toBe(rows(opened(name)).filter(row => row.cells['ip.src'] || row.cells['ipv6.src']).length)
    }
  })
  it('matches the exported flow records', () => {
    const flows = parseLog(new TextDecoder().decode(sample('flows.csv')), { name: 'flows.csv' }).rows.map(row => row.fields), net = analyse(sample('web-transfer.pcapng'))
    const size = p => p.ip.version === 4 ? p.ip.total : 40 + p.ip.plen, one = stream => stream.sides.map((side, way) => { const list = stream.packets.filter(p => p.way === way); return [side.ip, side.port, list.length, list.reduce((sum, p) => sum + size(p), 0)] })
    expect(flows.map(flow => [flow.src, Number(flow.sport), Number(flow.packets), Number(flow.bytes)])).toEqual(net.streams.tcp.flatMap(one))
  })
})

describe('filters', () => {
  it('work on fields with dots', () => {
    const lan = opened('lan-basics.pcap'), web = opened('web-transfer.pcapng'), tls = opened('tls-mail.pcap')
    expect(numbers(lan, 'dns.qry.name:nope')).toHaveLength(2)
    expect(numbers(lan, 'dns.rcode=NXDOMAIN')).toEqual(numbers(lan, 'info:"No such name"'))
    expect(numbers(web, 'http.request.uri:invoice http.status=200')).toEqual([43])
    expect(numbers(web, 'http.host=files.example.test http.request.method=POST')).toEqual([62])
    expect(numbers(web, 'tcp.stream=0 tcp.len>=1460 -tcp.analysis:Retransmission -tcp.analysis:Out-Of-Order')).toHaveLength(19)
    expect(numbers(tls, 'tls.sni=app.example.test')).toHaveLength(2)
    expect(numbers(tls, 'dport=443 tcp.flags=SYN')).toHaveLength(4)
    expect(numbers(tls, 'smtp.response:354')).toHaveLength(1)
  })
  it('take addresses with colons in quotes', () => {
    const lan = opened('lan-basics.pcap')
    expect(numbers(lan, 'ipv6.src="fd00:20::14"')).toEqual([20])
    expect(numbers(lan, `eth.src="${rows(lan)[0].cells['eth.src']}" protocol=DHCP`)).toHaveLength(2)
  })
})

/** Every reader, entry, tree, stream and summary of one capture. */
const everything = data => {
  const type = data[0] === 0x0a ? 'pcapng' : 'pcap', store = new EvidenceStore('damage')
  network.readers[type](data, {})
  for (const entry of network.openers[type](data, 'damaged', {}).entries) entry.read()
  store.load({ id: 'EV-001', name: `damaged.${type}`, size: data.length }, data); store.makeCopy('EV-001')
  const state = { store, vfs: createVfs(store) }, ask = (name, args = {}) => structuredClone(network.ops[`net.${name}`](state, { ref: 'EV-001', ...args }))
  const { frames } = ask('hierarchy'), { tcp, udp } = ask('conversations')
  for (const name of ['dns', 'http', 'tls']) ask(name)
  for (const { id } of [...tcp, ...udp]) ask('stream', { stream: id })
  for (let frame = 1; frame <= frames; frame++) ask('frame', { frame })
}

// -- captures built here, for forms the samples do not contain --------------------------------------
const be = (value, size) => Array.from({ length: size }, (_, i) => Math.floor(value / 256 ** (size - 1 - i)) % 256), le = (value, size) => be(value, size).reverse()
const raw = value => typeof value === 'string' ? [...encode(value)] : [...value], word = value => [...be(value.length, 2), ...value]
function internet(bytes) { let sum = 0; for (let i = 0; i < bytes.length; i += 2) sum += (bytes[i] << 8) | (bytes[i + 1] ?? 0); while (sum > 0xffff) sum = (sum & 0xffff) + (sum >>> 16); return ~sum & 0xffff }
const A = [192, 0, 2, 10], B = [192, 0, 2, 20]
function ip(src, dst, protocol, payload) { const head = [0x45, 0, ...be(20 + payload.length, 2), 0, 1, 0x40, 0, 64, protocol, 0, 0, ...src, ...dst]; head.splice(10, 2, ...be(internet(head), 2)); return [...head, ...payload] }
const ethernet = (payload, type = 0x0800) => [2, 0, 0, 0, 0, 11, 2, 0, 0, 0, 0, 10, ...be(type, 2), ...payload]
/** TCP segment inside IPv4 with a correct checksum; `way` is '>' from client to server. */
function segment(way, seq, ack, flags, data = [], port = 80) {
  const [src, dst, sport, dport] = way === '>' ? [A, B, 40000, port] : [B, A, port, 40000], body = [...be(sport, 2), ...be(dport, 2), ...be(seq, 4), ...be(ack, 4), 0x50, flags, 0xfa, 0xf0, 0, 0, 0, 0, ...data]
  body.splice(16, 2, ...be(internet([...src, ...dst, 0, 6, ...be(body.length, 2), ...body]), 2))
  return ip(src, dst, 6, body)
}
const datagram = (sport, dport, data) => ip(A, B, 17, [...be(sport, 2), ...be(dport, 2), ...be(8 + data.length, 2), 0, 0, ...data])
const pcap = (frames, link = 1) => Uint8Array.from([0xd4, 0xc3, 0xb2, 0xa1, 2, 0, 4, 0, ...le(0, 8), ...le(65535, 4), ...le(link, 4), ...frames.flatMap((frame, i) => [...le(1772445600, 4), ...le(i * 1000, 4), ...le(frame.length, 4), ...le(frame.length, 4), ...frame])])
/**
 * A complete TCP connection that carries the messages `['>', data]` and `['<', data]`, cut into segments of `size` bytes.
 * Segments that start with a text of `lose` are not captured; the capture begins with the segment that starts with `begin`.
 */
function talk(messages, { port = 80, size = 1400, isn = [1000, 5000], end = true, lose = [], begin = '' } = {}) {
  const next = { '>': isn[0], '<': isn[1] }, other = { '>': '<', '<': '>' }, list = [], send = (way, flags, data = []) => {
    const start = String.fromCharCode(...data.slice(0, 40))
    if (begin && start.startsWith(begin)) list.length = 0
    if (!lose.some(text => start.startsWith(text))) list.push(ethernet(segment(way, next[way] >>> 0, flags & 16 ? next[other[way]] >>> 0 : 0, flags, data, port)))
    next[way] += data.length + (flags & 3 ? 1 : 0)
  }
  send('>', 2); send('<', 18); send('>', 16)
  for (const [way, data] of messages) for (let o = 0, bytes = raw(data); o < bytes.length; o += size) send(way, 24, bytes.slice(o, o + size))
  if (end) { send('<', 17); send('>', 17); send('<', 16) }
  return pcap(list)
}
const web = (response, request = 'GET /file HTTP/1.1\r\nHost: web.test\r\n\r\n') => open(talk([['>', request], ['<', response]]))
const answer = (headers, body) => [...raw(`HTTP/1.1 200 OK\r\n${headers.map(line => `${line}\r\n`).join('')}\r\n`), ...raw(body)]
const bodies = state => files(state).filter(entry => entry.path.startsWith('/http/'))

describe('link types and PCAPNG blocks', () => {
  const packet = ip(A, B, 1, [8, 0, ...be(internet([8, 0, 0, 0, 0, 1, 0, 1]), 2), 0, 1, 0, 1]), expected = { src: '192.0.2.10', dst: '192.0.2.20', protocol: 'ICMP', info: 'Echo (ping) request  id=0x0001, seq=1/256, ttl=64 (no response found!)' }
  for (const [name, link, head] of [['raw IP', 101, []], ['BSD loopback', 0, le(2, 4)], ['Linux cooked v1', 113, [0, 4, 0, 1, 0, 6, 2, 0, 0, 0, 0, 10, 0, 0, 8, 0]], ['Linux cooked v2', 276, [8, 0, 0, 0, 0, 0, 0, 2, 0, 1, 4, 6, 2, 0, 0, 0, 0, 10, 0, 0]]]) it(`reads ${name}`, () => {
    expect(rows(open(pcap([[...head, ...packet]], link)))[0].cells).toMatchObject(expected)
  })
  it('names a link type it does not decode', () => { expect(rows(open(pcap([[1, 2, 3]], 127)))[0].cells).toMatchObject({ protocol: 'Link type 127', info: 'This link type is not decoded' }) })

  const option = (code, value) => [...le(code, 2), ...le(value.length, 2), ...value, ...Array(-value.length & 3).fill(0)], block = (type, body) => { const padded = [...body, ...Array(-body.length & 3).fill(0)], total = padded.length + 12; return [...le(type, 4), ...le(total, 4), ...padded, ...le(total, 4)] }
  const section = [...le(0x0a0d0d0a, 4), ...le(28, 4), ...le(0x1a2b3c4d, 4), 1, 0, 0, 0, ...Array(8).fill(255), ...le(28, 4)], face = (...options) => block(1, [...le(101, 2), 0, 0, ...le(0, 4), ...options.flat(), 0, 0, 0, 0])
  const enhanced = (id, ticks, data) => block(6, [...le(id, 4), ...le(Math.floor(ticks / 2 ** 32), 4), ...le(ticks % 2 ** 32, 4), ...le(data.length, 4), ...le(data.length, 4), ...data])
  it('reads every kind of packet block, time resolution and offset', () => {
    const file = Uint8Array.from([...section, ...face(option(9, [0x81])), ...face(option(9, [3]), option(14, le(100, 8))), ...enhanced(0, 2001, packet), ...enhanced(1, 5250, packet), ...block(3, [...le(packet.length, 4), ...packet]), ...block(2, [1, 0, 0, 0, ...le(0, 4), ...le(9000, 4), ...le(packet.length, 4), ...le(packet.length, 4), ...packet]), ...block(0x7777, [1, 2, 3, 4]), ...block(10, [...le(0x544c534b, 4), ...le(4, 4), 1, 2, 3, 4]), ...section, ...face(), ...enhanced(0, 7000001, packet)])
    const state = open(file, 'mixed.pcapng'), view = dispatch(state, 'records.open', { ref: 'EV-001' })
    expect(view.rows.map(row => row.stamp?.iso ?? null)).toEqual(['1970-01-01T00:16:40.500000000Z', '1970-01-01T00:01:45.250000Z', null, '1970-01-01T00:01:49.000000Z', '1970-01-01T00:00:07.000001Z'])
    for (const row of view.rows) expect(row.cells).toMatchObject({ src: '192.0.2.10', protocol: 'ICMP' })
    expect(view.warnings).toEqual(['The capture contains TLS decryption secrets. This workbench does not decrypt traffic', 'Blocks that were not decoded: 1 of type 0x7777'])
  })
  it('keeps the frames before a damaged end', () => {
    const lan = sample('lan-basics.pcap'), short = dispatch(open(lan.slice(0, 1000)), 'records.open', { ref: 'EV-001' })
    expect(short.warnings[0]).toMatch(/^The file ends inside record 3: \d+ of 342 bytes are present, and the record is not listed$/)
    expect(short.total).toBe(2)
    expect(dispatch(open(sample('scapy.pcapng').slice(0, 1000), 'cut.pcapng'), 'records.open', { ref: 'EV-001' }).warnings[0]).toMatch(/^The file ends inside the block at offset \d+$/)
  })
  it('stops at the frame limit and says so', () => {
    const one = [...le(1772445600, 4), ...le(0, 4), ...le(packet.length, 4), ...le(packet.length, 4), ...packet], file = new Uint8Array(24 + one.length * (LIMITS.frames + 1))
    file.set(pcap([], 101))
    for (let at = 24; at < file.length; at += one.length) file.set(one, at)
    const { rows: list, warnings } = network.readers.pcap(file, {})
    expect(list).toHaveLength(LIMITS.frames)
    expect(warnings).toContain(`Only the first ${LIMITS.frames} frames were read`)
  })
})

describe('TCP', () => {
  it('describes gaps, repeats and a start before the capture', () => {
    const state = opened('damaged-session.pcap'), { segments, directions, next } = op(state, 'stream', { stream: 'tcp-1' })
    expect(segments.map(item => [item.way, item.kind, item.offset, item.size])).toEqual([['client', 'data', 0, 139], ['server', 'data', 0, 2920], ['server', 'gap', 2920, 1460], ['server', 'data', 4380, 2920], ['server', 'data', 7300, 4021], ['client', 'data', 139, 140], ['server', 'data', 11321, 93]])
    expect(directions[1]).toMatchObject({ endpoint: '203.0.113.20:80', bytes: 9954, missing: 1460, path: 'EV-001:/streams/tcp-1-server.bin' })
    expect(next).toBeNull()
    expect(op(state, 'stream', { stream: 'tcp-2' })).toMatchObject({ assumed: true, client: '192.168.20.15:56486', state: 'started before the capture, data, closed' })
    expect(op(state, 'conversations').tcp.map(item => item.state)).toContain('handshake captured, data, reset')
    const repeated = op(opened('web-transfer.pcapng'), 'stream', { stream: 'tcp-0' }).segments.filter(item => item.kind === 'repeat')
    expect(repeated).toEqual([expect.objectContaining({ way: 'server', size: 1460, differs: false })])
  })
  it('follows sequence numbers across 2^32 and tells a new connection on the same ports apart', () => {
    const state = opened('damaged-session.pcap')
    expect(hash(state, '/http/frame-73/wrap.bin')).toEqual([golden.damaged.size, golden.damaged.sha256])
    expect(content(state, '/http/frame-88/again.txt')).toBe('same ports, new connection')
  })
  it('keeps the first copy when a repeated segment has other bytes', () => {
    const list = [segment('>', 100, 0, 2), segment('<', 900, 101, 18), segment('>', 101, 901, 24, raw('one two ')), segment('>', 105, 901, 24, raw('TWO three')), segment('>', 101 + (1 << 21), 901, 24, raw('far away'))], state = open(pcap(list, 101)), { segments, directions } = op(state, 'stream', { stream: 'tcp-0' })
    expect(segments.map(item => [item.kind, item.text ?? item.differs])).toEqual([['data', 'one two three'], ['repeat', true], ['gap', false], ['data', 'far away']])
    expect(directions[0].notes).toEqual(['Frame 4 repeats bytes with different content. The first copy is shown', expect.stringMatching(/^2097139 bytes are missing at offset 13, more than this reader fills/)])
    expect(content(state, '/streams/tcp-0-client.bin')).toBe('one two three')
  })
  it('shows UDP exchanges and unknown protocols as they are', () => {
    const state = open(pcap([datagram(5000, 6000, raw('ping')), datagram(5000, 6000, [0, 255, 65])], 101)), stream = op(state, 'stream', { stream: 'udp-0' })
    expect(stream).toMatchObject({ protocol: 'UDP', client: '192.0.2.10:5000', total: 2 })
    expect(stream.segments.map(item => item.text)).toEqual(['ping', '.ÿA'])
    expect(op(opened('fieldlink.pcap'), 'stream', { stream: 'tcp-0' }).segments[0].text).toMatch(/^FLNK/)
  })
  it('pages through a long conversation', () => {
    const state = opened('web-transfer.pcapng'), all = op(state, 'stream', { stream: 'tcp-0' }).segments, first = op(state, 'stream', { stream: 'tcp-0', limit: 3 }), rest = op(state, 'stream', { stream: 'tcp-0', offset: first.next })
    expect([...first.segments, ...rest.segments]).toEqual(all)
  })
})

describe('HTTP', () => {
  it('reads chunks with extensions and trailers, and the message after them', () => {
    const state = web([...answer(['Transfer-Encoding: chunked'], '4;note=1\r\nWiki\r\n5\r\npedia\r\n0\r\nX-Sum: 1\r\n\r\n'), ...answer(['Content-Length: 3'], 'two')], 'GET /a HTTP/1.1\r\nHost: web.test\r\n\r\nGET /b HTTP/1.1\r\nHost: web.test\r\n\r\n')
    expect(bodies(state).map(entry => [entry.name, content(state, entry.path), entry.complete])).toEqual([['a', 'Wikipedia', true], ['b', 'two', true]])
  })
  it('undoes gzip and both forms of deflate, and says what it leaves compressed', () => {
    for (const [coding, data] of [['gzip', gzipSync('plain text')], ['deflate', deflateSync('plain text')], ['deflate', deflateRawSync('plain text')]]) expect(content(web(answer([`Content-Encoding: ${coding}`, `Content-Length: ${data.length}`], data)), '/http/frame-5/file')).toBe('plain text')
    const note = (coding, data) => bodies(web(answer([`Content-Encoding: ${coding}`, `Content-Length: ${data.length}`], data)))[0].note
    expect(note('br', [1, 2, 3])).toBe('The body uses the content coding "br", which this workbench does not decode')
    expect(note('gzip', [1, 2, 3])).toMatch(/^The gzip data was left compressed: /)
  })
  it('leaves an answer alone when its request may be lost', () => {
    const ask = n => ['>', `GET /${n} HTTP/1.1\r\nHost: web.test\r\n\r\n`], give = n => ['<', `HTTP/1.1 200 OK\r\nX-N: ${n}\r\nContent-Length: 1\r\n\r\n${n}`], three = [1, 2, 3].flatMap(n => [ask(n), give(n)])
    const read = (messages, options) => { const state = open(talk(messages, options)); return op(state, 'http').pairs.map(pair => [pair.uri, pair.responsePath && content(state, pair.responsePath.slice(7))]) }
    expect(read(three)).toEqual([['/1', '1'], ['/2', '2'], ['/3', '3']])
    // tshark gives the second answer to the first request here. The acknowledgement in the answer shows that another one was sent.
    expect(read(three, { lose: ['HTTP/1.1 200 OK\r\nX-N: 1', 'GET /2'] })).toEqual([['/1', null], ['', '2'], ['/3', '3']])
    expect(read([ask(1), give(1), ['<', 'rest of a body'], give(2)], { begin: 'rest of' })).toEqual([['', '2']])
    // Requests sent without waiting: counting works while nothing is lost, and nothing else can tell the answers apart.
    expect(read([ask(1), ask(2), ask(3), give(1), give(2), give(3)])).toEqual([['/1', '1'], ['/2', '2'], ['/3', '3']])
    expect(read([ask(1), ask(2), ask(3), give(1), give(2), give(3)], { lose: ['HTTP/1.1 200 OK\r\nX-N: 1'] })).toEqual([['/1', null], ['/2', null], ['/3', null], ['', '2'], ['', '3']])
    expect(read([['>', 'a note\r\n'], ask(1)])).toEqual([])
  })
  it('says why a body is incomplete', () => {
    const open_ = (response, end) => open(talk([['>', 'GET /file HTTP/1.1\r\nHost: web.test\r\n\r\n'], ['<', response]], { end }))
    expect(bodies(open_(answer(['Content-Length: 10'], 'abc'), true))[0]).toMatchObject({ complete: false, size: 3, note: 'Incomplete: 7 bytes are missing' })
    expect(bodies(open_(answer(['Transfer-Encoding: chunked'], '3\r\nabc\r\n'), true))[0]).toMatchObject({ complete: false, note: 'Incomplete: the last chunk is not in the capture' })
    expect(bodies(open_(answer([], 'abc'), false))[0]).toMatchObject({ complete: false, note: expect.stringContaining('the end of the connection is not in the capture') })
    expect(bodies(open_(answer([], 'abc'), true))[0]).toMatchObject({ complete: true, size: 3 })
    const damaged = Object.fromEntries(bodies(opened('damaged-session.pcap')).map(entry => [entry.name, entry]))
    expect(damaged['firmware.bin']).toMatchObject({ complete: false, size: 12000, note: 'Incomplete: 1448 bytes are missing; missing bytes inside the body are filled with zeros' })
    expect(damaged['log.txt'].note).toContain('the size of the next chunk is not in the capture')
    expect(damaged['flipped.txt'].note).toBe('The TCP checksum of frame 96 is incorrect, so the content may be damaged')
  })
  it('names files safely', () => {
    const name = (...headers) => bodies(web(answer([...headers, 'Content-Length: 2'], 'ok'))).map(entry => entry.path)[0]
    expect(name('Content-Disposition: attachment; filename="../../etc/passwd"')).toBe('/http/frame-5/_.._etc_passwd')
    expect(name("Content-Disposition: attachment; filename=\"plain.txt\"; filename*=UTF-8''na%C3%AFve%20plan.txt")).toBe('/http/frame-5/naïve plan.txt')
    expect([safeName('..', 'x'), safeName('a:/b#c', 'x'), safeName('%zz', 'x'), safeName('', 'index.html')]).toEqual(['x', 'a_b_c', '%zz', 'index.html'])
    const twice = web([...answer(['Content-Length: 1'], '1'), ...answer(['Content-Length: 1'], '2')], 'GET /x.txt HTTP/1.1\r\n\r\nGET /x.txt HTTP/1.1\r\n\r\n')
    expect(bodies(twice).map(entry => entry.path)).toEqual(['/http/frame-5/x.txt', '/http/frame-5/x-2.txt'])
  })
  it('reads headers across segments, interim answers and tunnels', () => {
    const small = open(talk([['>', 'POST /up HTTP/1.1\r\nHost: web.test\r\nExpect: 100-continue\r\nContent-Length: 4\r\n\r\n'], ['<', 'HTTP/1.1 100 Continue\r\n\r\n'], ['>', 'data'], ['<', answer(['Content-Length: 2'], 'ok')]], { size: 7 }))
    expect(op(small, 'http').pairs).toEqual([expect.objectContaining({ method: 'POST', status: 200, requestSize: 4, responseSize: 2, complete: true })])
    const tunnel = open(talk([['>', 'CONNECT app.test:443 HTTP/1.1\r\nHost: app.test:443\r\n\r\n'], ['<', 'HTTP/1.1 200 Connection established\r\n\r\n'], ['>', [22, 3, 1, 0, 1, 0]], ['<', [21, 3, 3, 0, 2, 2, 40]]], { port: 8080 }))
    expect(op(tunnel, 'http').pairs).toEqual([expect.objectContaining({ method: 'CONNECT', status: 200, url: 'app.test:443' })])
  })
})

describe('mail, TLS and DNS forms the samples lack', () => {
  it('stops at STARTTLS and reads BDAT', () => {
    const start = open(talk([['<', '220 mx.test\r\n'], ['>', 'EHLO a.test\r\n'], ['<', '250 STARTTLS\r\n'], ['>', 'STARTTLS\r\n'], ['<', '220 Go ahead\r\n'], ['>', [22, 3, 1, 0, 4, 1, 0, 0, 0]]], { port: 25 }))
    expect(op(start, 'stream', { stream: 'tcp-0' }).notes).toEqual([expect.stringContaining('switches to TLS after STARTTLS')])
    const mail = 'Subject: Short\r\n\r\n..two dots stay\r\n', chunk = open(talk([['<', '220 mx.test\r\n'], ['>', 'EHLO a.test\r\n'], ['<', '250 CHUNKING\r\n'], ['>', 'MAIL FROM:<a@a.test>\r\n'], ['<', '250 ok\r\n'], ['>', 'RCPT TO:<b@b.test>\r\n'], ['<', '250 ok\r\n'], ['>', `BDAT ${mail.length} LAST\r\n${mail}`], ['<', '250 ok\r\n']], { port: 25 }))
    expect(content(chunk, '/mail/frame-11/message.eml')).toBe(mail)
  })
  const twoMails = () => {
    const one = n => [['>', `MAIL FROM:<a${n}@a.test>\r\n`], ['<', `250 from ${n}\r\n`], ['>', `RCPT TO:<b${n}@b.test>\r\n`], ['<', `250 to ${n}\r\n`], ['>', 'DATA\r\n'], ['<', `354 go ${n}\r\n`], ['>', `Subject: Mail ${n}\r\n\r\nfirst part\r\n`], ['>', `end of ${n}\r\n.\r\n`], ['<', `250 queued ${n}\r\n`]]
    return [['<', '220 mx.test\r\n'], ['>', 'EHLO a.test\r\n'], ['<', '250 mx.test\r\n'], ...one(1), ...one(2), ['>', 'QUIT\r\n'], ['<', '221 bye\r\n']]
  }
  it('keeps two mails of one session apart when parts of the dialogue are missing', () => {
    const session = twoMails(), read = options => { const state = open(talk(session, { port: 25, ...options })); return [op(state, 'stream', { stream: 'tcp-0' }).notes.length, ...files(state).filter(entry => entry.path.startsWith('/mail/')).map(entry => [entry.envelopeFrom, entry.envelopeTo, content(state, entry.path).replace(/\0+/g, '#'), entry.complete, entry.note?.replace(/\d+/, 'N') ?? ''])] }
    const mail = n => [`a${n}@a.test`, `b${n}@b.test`, `Subject: Mail ${n}\r\n\r\nfirst part\r\nend of ${n}\r\n`, true, ''], cut = ['a1@a.test', 'b1@b.test', 'Subject: Mail 1\r\n\r\nfirst part\r\n#', false, 'Incomplete: N bytes are missing and filled with zeros']
    const doubt = (n, from, to) => [from, to, ...mail(n).slice(2, 4), 'The envelope may be incomplete, because a part of the dialogue before this mail is not in the capture']
    expect(read({})).toEqual([0, mail(1), mail(2)])
    expect(read({ lose: ['end of 1'] })).toEqual([1, cut, mail(2)])
    expect(read({ lose: ['end of 1', '250 queued 1'] })).toEqual([1, cut, mail(2)])
    expect(read({ lose: ['end of 1', '250 queued 1', 'MAIL FROM:<a2'] })).toEqual([1, cut, doubt(2, '', 'b2@b.test')])
    expect(read({ lose: ['354 go 1'] })).toEqual([1, mail(1), mail(2)])
    expect(read({ lose: ['RCPT TO:<b2'] })).toEqual([1, mail(1), doubt(2, '', '')])
    expect(read({ lose: ['MAIL FROM:<a2'] })).toEqual([1, mail(1), doubt(2, '', 'b2@b.test')])
    expect(read({ begin: '250 from 1' })).toEqual([1, doubt(1, '', 'b1@b.test'), mail(2)])
    expect(read({ begin: 'end of 1' })).toEqual([1, mail(2)])
    expect(files(open(talk([...session.slice(0, 8), ['<', '554 No valid recipients\r\n'], ['>', 'QUIT\r\n']], { port: 25 }))).map(entry => entry.path)).toEqual(['/streams/tcp-0-client.bin', '/streams/tcp-0-server.bin'])
  })
  it('reads commands that were sent without waiting for each reply', () => {
    const hello = [['<', '220 mx.test\r\n'], ['>', 'EHLO a.test\r\n'], ['<', '250 PIPELINING\r\n'], ['>', 'MAIL FROM:<a@a.test>\r\nRCPT TO:<b@b.test>\r\nDATA\r\n']], body = ['>', 'Subject: One\r\n\r\ntext\r\n.\r\n'], quit = ['>', 'QUIT\r\n']
    const read = (rest, options) => { const state = open(talk([...hello, ...rest], { port: 25, ...options })); return files(state).filter(entry => entry.path.startsWith('/mail/')).map(entry => [entry.envelopeFrom, entry.envelopeTo, entry.complete, content(state, entry.path)]) }
    const mail = ['a@a.test', 'b@b.test', true, 'Subject: One\r\n\r\ntext\r\n']
    expect(read([['<', '250 ok\r\n250 ok\r\n354 go\r\n'], body, ['<', '250 queued\r\n'], quit])).toEqual([mail])
    expect(read([['<', '250 ok\r\n'], ['<', '250 ok\r\n'], ['<', '354 go\r\n'], body, ['<', '250 queued\r\n'], quit], { lose: ['354'] })).toEqual([mail])
    // Refused: what the client sends next is a command and not a mail.
    expect(read([['<', '250 ok\r\n550 no\r\n554 no valid recipients\r\n'], quit])).toEqual([])
    expect(read([['<', '250 ok\r\n'], ['<', '550 no\r\n'], ['<', '554 no valid recipients\r\n'], quit], { lose: ['554'] })).toEqual([])
  })
  it('does not call one BDAT chunk of several a whole mail', () => {
    const chunk = (text, last = '') => ['>', `BDAT ${text.length}${last}\r\n${text}`], start = [['<', '220 mx.test\r\n'], ['>', 'EHLO a.test\r\n'], ['<', '250 CHUNKING\r\n'], ['>', 'MAIL FROM:<a@a.test>\r\n'], ['<', '250 ok\r\n'], ['>', 'RCPT TO:<b@b.test>\r\n'], ['<', '250 ok\r\n']]
    const state = open(talk([...start, chunk('Subject: Two\r\n\r\n'), ['<', '250 ok\r\n'], chunk('rest\r\n', ' LAST'), ['<', '250 queued\r\n']], { port: 25 }))
    expect(files(state).filter(entry => entry.path.startsWith('/mail/')).map(entry => [entry.complete, entry.note])).toEqual(Array(2).fill([false, 'One part of a mail that was sent in several BDAT chunks. The parts are not joined']))
  })
  it('survives damaged copies of a mail session', () => { expect(damageReport(everything, talk(twoMails(), { port: 25 }), { rounds: 90, budgetMs: 1500 })).toEqual([]) })
  it('says when DNS messages after a gap are not listed', () => {
    const query = id => word([0, id, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 97, 4, ...raw('test'), 0, 0, 1, 0, 1]), state = open(talk([['>', query(1)], ['>', query(2)], ['>', query(3)]], { port: 53, lose: [String.fromCharCode(...query(2).slice(0, 4))] }))
    expect(op(state, 'dns').pairs.map(pair => pair.query)).toEqual([4])
    expect(op(state, 'stream', { stream: 'tcp-0' }).notes).toEqual(['A part of this DNS session is not in the capture. Messages after the gap are not listed'])
  })
  const record = (type, data) => [type, 3, 3, ...word(data)], message = (type, body) => [type, ...be(body.length, 3), ...body], host = raw('split.test')
  const client = message(1, [3, 3, ...Array(32).fill(7), 0, ...word([0x13, 1, 0x0a, 0x0a]), 1, 0, ...word([0, 0, ...word(word([0, ...word(host)])), 0, 43, ...word([2, 3, 4])])]), retry = [...encode('HelloRetryRequest')]
  it('joins a handshake message from several records and segments', () => {
    const state = open(talk([['>', [...record(22, client.slice(0, 20)), ...record(22, client.slice(20))]]], { port: 443, size: 9 })), [session] = op(state, 'tls').sessions
    expect(session).toMatchObject({ sni: 'split.test', offeredVersions: 'TLS 1.3', offeredCiphers: ['TLS_AES_128_GCM_SHA256', 'Reserved (GREASE)'], ja3String: '771,4865,0-43,,', version: '', reply: null })
    const tree = op(state, 'frame', { frame: session.hello })
    expect(tree.layers.at(-1)).toMatchObject({ title: 'Handshake message joined from several records: Client Hello', offset: 0, length: client.length })
  })
  it('recognises a Hello Retry Request', () => {
    const server = random => message(2, [3, 3, ...random, 0, 0x13, 1, 0, ...word([0, 43, ...word([3, 4])])]), marker = sha256Hex(Uint8Array.from(retry)).match(/../g).map(pair => parseInt(pair, 16))
    const [session] = op(open(talk([['>', record(22, client)], ['<', record(22, server(marker))], ['>', record(22, client)], ['<', record(22, server(Array(32).fill(9)))]], { port: 443 })), 'tls').sessions
    expect(session).toMatchObject({ retry: true, version: 'TLS 1.3', cipher: 'TLS_AES_128_GCM_SHA256', reply: 7 })
  })
  it('separates ordinary names from encoded ones', () => {
    const ask = (name, i) => datagram(50000 + i, 53, [...be(i, 2), 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, ...name.split('.').flatMap(label => [label.length, ...raw(label)]), 0, 0, 16, 0, 1])
    const words = 'www mail api static accounts images login update-check autodiscover'.split(' ').map(word => `${word}.shop.test`), hex = words.map(word => `${sha256Hex(encode(word)).slice(0, 40)}.x7.test`)
    const { domains } = op(open(pcap([...words, ...hex].map(ask), 101)), 'dns'), find = name => domains.find(item => item.domain === name)
    expect(find('shop.test')).toMatchObject({ queries: 9, uniqueNames: 9, unanswered: 9, longestName: 22 })
    expect(find('x7.test')).toMatchObject({ queries: 9, uniqueNames: 9, longestName: 48, averageLength: 48, types: 'TXT 9' })
    expect(find('shop.test').entropy).toBeLessThan(2.6)
    expect(find('x7.test').entropy).toBeGreaterThan(3.5)
  })
  it('does not follow a DNS name pointer in circles', () => {
    const query = [0, 1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0], state = open(pcap([datagram(5000, 53, [...query, 0xc0, 12, 0, 1, 0, 1]), datagram(5000, 53, [...query, 3, 97, 46, 10, 0, 0, 1, 0, 1])], 101))
    expect(rows(state).map(row => [row.cells.protocol, row.cells['dns.qry.name']])).toEqual([['UDP', undefined], ['DNS', 'a\\046\\010']])
  })
})

describe('working copies and damage', () => {
  it('reads a changed working copy again', () => {
    const state = open(sample('lan-basics.pcap')), { offset } = op(state, 'frame', { frame: 9 })
    expect(numbers(state, 'checksum=bad')).toEqual([])
    dispatch(state, 'evidence.editCopy', { ref: 'EV-001', offset: offset + 22, bytes: [9] })
    expect(numbers(state, 'checksum=bad')).toEqual([9])
    expect(rows(state)[8].cells['ip.ttl']).toBe('9')
  })
  for (const [name, rounds] of [['lan-basics.pcap', 40], ['scapy.pcapng', 40], ['fieldlink.pcap', 25], ['tls-mail.pcap', 8], ['web-transfer.pcapng', 8], ['lost-messages.pcap', 8]]) it(`survives damaged copies of ${name}`, () => { expect(damageReport(everything, sample(name), { rounds, budgetMs: 1500 })).toEqual([]) })
})
