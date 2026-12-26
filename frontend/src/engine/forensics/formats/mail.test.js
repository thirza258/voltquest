import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { encode } from '../bytes.js'
import { sha256Hex } from '../hash.js'
import { records } from '../records.js'
import { dispatch, createState } from '../dispatch.js'
import { EvidenceStore } from '../evidence.js'
import { createVfs, list } from '../vfs.js'
import { damageReport } from './robustness.js'
import mail from './mail.js'
import { checkDkim } from './mail-dkim.js'
import { decodeWords, findLinks, header, parseAddress, parseAuthentication, parseMessage, parseParams, parseReceived } from './mail-mime.js'

const dir = new URL('../../../../../scripts/forensics_cases/golden/mail/', import.meta.url)
const sample = name => new Uint8Array(readFileSync(new URL(name, dir))), golden = JSON.parse(readFileSync(new URL('golden.json', dir), 'utf8'))
/** A state with one working copy, as a learner would have it. */
function open(name, bytes) {
  const store = new EvidenceStore('test')
  store.load({ id: 'EV-001', name, size: bytes.length, sha256: sha256Hex(bytes), recordedSha256: sha256Hex(bytes) }, bytes)
  store.makeCopy('EV-001')
  return { ...createState(), store, vfs: createVfs(store) }
}

describe('messages agree with Python email and dkimpy', () => {
  for (const [name, expected] of Object.entries(golden.samples)) it(name, () => {
    const bytes = sample(name), message = parseMessage(bytes)
    expect(message.warnings).toEqual([])
    expect(message.headers).toHaveLength(expected.fields)
    for (const [field, value] of expected.headers) expect(decodeWords(header(message.headers, field)).replace(/"/g, '')).toBe(value.replace(/"/g, ''))
    const parts = message.parts.map(part => { const data = part.read(); return { section: part.section, type: part.type, name: part.name, size: data.length, sha256: sha256Hex(data) } })
    // The email package re-serializes a forwarded message; ours keeps the bytes, so only its identity is compared.
    const strip = list => list.map(part => part.type === 'message/rfc822' ? { section: part.section, type: part.type, name: part.name } : part)
    expect(strip(parts)).toEqual(strip(expected.parts))
    const [check] = checkDkim(bytes, expected.record)
    expect(check.signature === 'valid' && check.bodyHash.ok).toBe(expected.dkim)
  })
  it('reads an mbox like the mailbox module', () => {
    const state = open('two.mbox', sample('two.mbox')), view = records(state.vfs, 'EV-001')
    expect(view.rows.map(row => row.cells.messageId)).toEqual(golden.mbox.ids)
    const [first] = list(state.vfs, 'EV-001').entries
    expect(first).toMatchObject({ path: '/message-0001.eml', from: expect.stringContaining('Bayleaf') })
    expect(dispatch(state, 'fs.text', { ref: 'EV-001:/message-0001.eml:/body.txt' }).text).toContain('\nFrom now on')
  })
})

describe('message view', () => {
  const state = open('own.eml', sample('own.eml')), view = dispatch(state, 'mail.message', { ref: 'EV-001' })
  it('orders the route from the first relay to the last', () => {
    expect(view.route.map(hop => hop.by)).toEqual(['out7.bayleaf-billing.test', 'mx1.northwind.example', 'mail.northwind.example'])
    expect(view.route.map(hop => hop.delaySeconds)).toEqual([null, 6, 2])
    expect(view.route[1]).toMatchObject({ helo: 'out7.bayleaf-billing.test', rdns: 'vps25.hosting.example', ip: '203.0.113.25', with: 'ESMTPS', id: 'k22AgxYz1' })
    expect(records(state.vfs, 'EV-001').rows.find(row => row.ref === view.route[1].ref).cells.ip).toBe('203.0.113.25')
  })
  it('compares identities without a verdict', () => {
    expect(Object.fromEntries(view.comparisons.map(item => [item.label, item.ok]))).toEqual({ 'Reply-To goes to the domain in From': false, 'Return-Path uses the domain in From': false, 'Message-ID uses the domain in From': false, 'A DKIM signature names the domain in From': false })
    expect(view.authentication[0].results.map(item => [item.method, item.result])).toEqual([['spf', 'pass'], ['dkim', 'pass'], ['dmarc', 'fail']])
  })
  it('takes the signing domain from the signature, not from a result that the sender can write', () => {
    const lines = ['Authentication-Results: mx.school.example; dkim=pass header.d=school.example', 'DKIM-Signature: v=1; a=rsa-sha256; d=mailer.example; s=k1; h=from; bh=AAAA; b=AAAA', 'From: Office <office@school.example>', '', 'Hello']
    const found = dispatch(open('claim.eml', encode(lines.join('\r\n'))), 'mail.message', { ref: 'EV-001' }).comparisons
    expect(found.find(item => item.label === 'A DKIM signature names the domain in From')).toMatchObject({ ok: false, detail: 'mailer.example / school.example' })
  })
  it('finds a link whose text names another host', () => {
    expect(view.links).toEqual([expect.objectContaining({ host: 'bayleaf-billing.test', shownHost: 'www.bayleaf.example', mismatch: true }), expect.objectContaining({ text: 'our help page', mismatch: false })])
  })
  it('opens attachments and the forwarded message by reference', () => {
    expect(dispatch(state, 'fs.stat', { ref: 'EV-001:/attachments/invoice-8841.pdf' }).kind.type).toBe('pdf')
    expect(dispatch(state, 'fs.stat', { ref: 'EV-001:/attachments/Rechnung März.bin' }).size).toBe(7)
    expect(dispatch(state, 'fs.text', { ref: 'EV-001:/attachments/original.eml:/body.txt' }).text).toBe('Inner text.\r\n')
  })
  it('reports a changed body even without the key', () => {
    const [check] = dispatch(open('changed.eml', sample('changed.eml')), 'mail.dkim', { ref: 'EV-001' })
    expect(check).toMatchObject({ bodyHash: { ok: false }, signature: 'not checked', dnsName: 's1._domainkey.bayleaf-billing.test' })
  })
})

describe('field parsers', () => {
  it('reads addresses and parameters', () => {
    expect(parseAddress('"Doe, Jo" <jo@a.example>')).toEqual({ name: 'Doe, Jo', address: 'jo@a.example', domain: 'a.example' })
    expect(parseAddress('jo@A.example (Jo)').domain).toBe('a.example')
    expect(parseParams("attachment; filename*0*=utf-8''a%20; filename*1=\"b.txt\"").filename).toBe('a b.txt')
    expect(decodeWords('=?utf-8?q?a_b?= =?utf-8?b?w7w=?= c')).toBe('a bü c')
  })
  it('keeps unknown trace data empty', () => {
    expect(parseReceived('by x.example (Postfix, from userid 1000) id 9F; Tue, 3 Mar 2026 10:00:00 +0100')).toMatchObject({ helo: '', ip: '', by: 'x.example', id: '9F', stamp: { iso: '2026-03-03T09:00:00Z' } })
    expect(parseReceived('from a.example (unknown [IPv6:2001:db8::7]) by b.example').ip).toBe('2001:db8::7')
    expect(parseAuthentication('mx.example; none')).toEqual({ server: 'mx.example', results: [] })
  })
  it('does not call plain words a link target', () => {
    expect(findLinks('<a href="https://a.example/x">Click here now</a>', true)[0].mismatch).toBe(false)
    expect(findLinks('see https://a.example/x?y=1, or', false)[0].href).toBe('https://a.example/x?y=1')
  })
})

it('fails cleanly on damaged messages', () => {
  const bytes = sample('own.eml')
  expect(damageReport(data => { mail.openers.eml(data).entries.forEach(entry => entry.read()); mail.readers.eml(data); checkDkim(data, golden.samples['own.eml'].record) }, bytes)).toEqual([])
  expect(damageReport(data => { mail.openers.mbox(data); mail.readers.mbox(data) }, sample('two.mbox'))).toEqual([])
  expect(damageReport(data => findLinks(new TextDecoder().decode(data), true), encode('<a href="x">'.repeat(3000)), { rounds: 10 })).toEqual([])
})
