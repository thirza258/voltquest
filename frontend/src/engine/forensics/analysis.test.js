// Logs, audit records, filters, correlation, timeline, decoder, report and metadata.
import { describe, expect, it } from 'vitest'
import { auditFields, auditText } from './audit.js'
import { DECODERS, decodeSteps, fromBase64, toBase64 } from './decode.js'
import { authFields, compileFilter, correlate, countBy, flatten, parseCsv, parseLog } from './logs.js'
import { embeddedMetadata, pdfDate } from './metadata.js'
import { bodyfile, eventsNear, filterEvents, histogram, normalizeEvent, sortEvents, timelineCsv } from './timeline.js'
import { encode, hex, text } from './bytes.js'
import { fromIso, fromSyslog } from './time.js'
import { reportMarkdown } from './report.js'
import { emptyState } from './score.js'

describe('log formats', () => {
  it('leaves traditional syslog off the timeline until the year is known', () => {
    const source = 'Mar  2 21:05:09 srv-01 sshd[812]: Accepted publickey for ana from 192.0.2.15 port 50122 ssh2: ED25519 SHA256:abc\nMar  2 21:06:00 srv-01 sudo:      ana : TTY=pts/0 ; PWD=/home/ana ; USER=root ; COMMAND=/usr/bin/apt update\n'
    const without = parseLog(source)
    expect(without).toMatchObject({ format: 'syslog', rows: [{ line: 1, stamp: null }, { line: 2, stamp: null }] })
    expect(without.warnings[0]).toMatch(/no year/)
    const { rows, warnings } = parseLog(source, { year: 2026 })
    expect(warnings).toEqual([])
    expect(rows[0]).toMatchObject({ stamp: { zone: 'local', iso: '2026-03-02T21:05:09' }, fields: { host: 'srv-01', program: 'sshd', pid: '812', event: 'login-accepted', user: 'ana', ip: '192.0.2.15' } })
    expect(rows[1].fields).toMatchObject({ event: 'sudo', user: 'ana', runAs: 'root', command: '/usr/bin/apt update' })
  })

  it('recognises failed, invalid, session and unit messages', () => {
    expect(authFields('sshd', 'Failed password for invalid user admin from 198.51.100.4 port 4022 ssh2')).toMatchObject({ event: 'login-failed', user: 'admin', invalidUser: 'yes' })
    expect(authFields('sshd', 'pam_unix(sshd:session): session closed for user ana')).toEqual({ event: 'session-closed', user: 'ana' })
    expect(authFields('sudo', '     eve : user NOT in sudoers ; TTY=pts/1 ; PWD=/ ; USER=root ; COMMAND=/bin/sh')).toMatchObject({ event: 'sudo-denied', user: 'eve' })
    expect(authFields('systemd', 'Started Daily report.')).toEqual({ event: 'started', unit: 'Daily report' })
    expect(authFields('app', 'done id=7 note="two words"')).toEqual({ id: '7', note: 'two words' })
  })

  it('reads web access, application, container and flow logs', () => {
    const access = parseLog('192.0.2.15 - ana [02/Mar/2026:21:05:09 +0700] "GET /files/a.pdf HTTP/1.1" 200 5120 "-" "curl/8.9"\n')
    expect(access).toMatchObject({ format: 'access', rows: [{ stamp: { iso: '2026-03-02T14:05:09Z' }, fields: { user: 'ana', path: '/files/a.pdf', status: '200', bytes: '5120', agent: 'curl/8.9' } }] })
    expect(parseLog('2026-03-02 14:05:09,120 WARN queue=full retry=3').rows[0]).toMatchObject({ stamp: { zone: 'local' }, fields: { level: 'WARN', queue: 'full', retry: '3' } })
    expect(parseLog('2026-03-02T14:05:09.123456789Z stderr F {"level":"error","msg":"denied"}').rows[0].fields).toMatchObject({ stream: 'stderr', level: 'error', msg: 'denied' })
    const flow = parseLog('version account-id interface-id srcaddr dstaddr srcport dstport protocol packets bytes start end action log-status\n2 111122223333 eni-1 192.0.2.5 198.51.100.7 44321 443 6 12 8400 1772460309 1772460369 ACCEPT OK')
    expect(flow.rows[0]).toMatchObject({ line: 2, kind: 'ACCEPT', summary: '192.0.2.5:44321 to 198.51.100.7:443 tcp 8400 bytes ACCEPT', stamp: { iso: '2026-03-02T14:05:09Z' } })
  })

  it('reads CSV with quotes and line breaks inside a field', () => {
    expect(parseCsv('a,b\r\n"x, ""y""","two\nlines"\r\n')).toEqual([['a', 'b'], ['x, "y"', 'two\nlines']])
    const { rows, columns } = parseLog('time,door\n2026-03-02T21:05:09+07:00,"North, 2"\n', { name: 'doors.csv' })
    expect(columns).toEqual(['time', 'door'])
    expect(rows[0]).toMatchObject({ line: 2, fields: { door: 'North, 2' }, stamp: { iso: '2026-03-02T14:05:09Z' } })
  })

  it('does not take the date of a container log line for a host name', () => {
    expect(parseLog('2026-11-14T04:12:33.118Z 2026-11-14 11:12:33 WARN retry\n').rows[0].fields.host).toBeUndefined()
    expect(parseLog('2026-11-14T04:12:33+00:00 web1 sshd[812]: Failed password for ana from 192.0.2.4 port 5022 ssh2\n').rows[0].fields).toMatchObject({ host: 'web1', program: 'sshd', pid: '812' })
  })

  it('finds the time of Kubernetes events that have no eventTime', () => {
    expect(parseLog('{"kind":"Event","reason":"Pulled","firstTimestamp":"2026-03-02T14:00:00Z","lastTimestamp":"2026-03-02T14:05:09Z","eventTime":null}').rows[0].stamp).toMatchObject({ iso: '2026-03-02T14:05:09Z' })
  })

  it('unwraps an envelope of records but keeps a single record whole', () => {
    expect(parseLog('{"Records":[{"eventTime":"2026-03-02T14:05:09Z","a":1},{"eventTime":"2026-03-02T14:06:09Z","a":2}]}').rows.map(row => row.fields.a)).toEqual(['1', '2'])
    expect(parseLog('{"time":"2026-03-02T14:05:09Z","items":[{"id":1},{"id":2}]}').rows).toHaveLength(1)
    expect(parseLog('{"ts":1772460309,"a":1}\nbroken\n{"ts":1772460310,"a":2}').rows.map(row => row.line)).toEqual([1, 3])
    expect(flatten({ a: { b: [1, 2], c: null }, d: [{ e: 1 }] })).toEqual({ 'a.b': '1, 2', 'a.c': '', 'd.0.e': '1' })
  })
})

describe('audit records', () => {
  it('names actor, action, target and result across providers', () => {
    const aws = auditFields({ eventSource: 'iam.amazonaws.com', eventName: 'CreateAccessKey', userIdentity: { type: 'IAMUser', userName: 'deploy' }, sourceIPAddress: '192.0.2.9', requestParameters: { userName: 'backup' } })
    expect(aws).toEqual({ log: 'AWS CloudTrail', action: 'iam:CreateAccessKey', actor: 'deploy', source: '192.0.2.9', target: 'backup', result: 'Success' })
    expect(auditText(aws)).toBe('deploy iam:CreateAccessKey on backup from 192.0.2.9 (Success)')
    expect(auditFields({ eventSource: 's3.amazonaws.com', eventName: 'GetObject', userIdentity: { type: 'AssumedRole', arn: 'arn:aws:sts::111122223333:assumed-role/app/i-01', sessionContext: { sessionIssuer: { userName: 'app' } } }, requestParameters: { bucketName: 'plans', key: 'a.pdf' }, errorCode: 'AccessDenied' })).toMatchObject({ actor: 'app/i-01', target: 'plans/a.pdf', result: 'AccessDenied' })
    expect(auditFields({ verb: 'create', auditID: 'x', user: { username: 'dev' }, objectRef: { resource: 'pods', subresource: 'exec', namespace: 'shop', name: 'web-1' }, sourceIPs: ['192.0.2.4'], responseStatus: { code: 101 } })).toMatchObject({ action: 'create pods/exec', target: 'shop/web-1', result: '101' })
    expect(auditFields({ userPrincipalName: 'ana@corp.example', createdDateTime: '2026-03-02T14:05:09Z', status: { errorCode: 50126 }, appDisplayName: 'Mail' })).toMatchObject({ action: 'Sign-in', result: 'Error 50126' })
    for (const other of [null, 'text', { eventName: 'x' }]) expect(auditFields(other)).toBeNull()
  })
})

describe('filters and correlation', () => {
  const row = (line, ms, fields) => ({ line, ms, fields, text: Object.values(fields).join(' ') })
  const rows = [row(1, 0, { event: 'login-failed', ip: '198.51.100.4', user: 'ana', count: '3' }), row(2, 20000, { event: 'login-failed', ip: '198.51.100.4', user: 'ana' }), row(3, 40000, { event: 'login-failed', ip: '198.51.100.4', user: 'ana' }), row(4, 50000, { event: 'login-accepted', ip: '198.51.100.4', user: 'ana' }), row(5, 52000, { event: 'login-failed', ip: '192.0.2.8', user: 'ben' })]
  const lines = query => rows.filter(compileFilter(query)).map(item => item.line)

  it('reads times, image names and labels with a slash as a person means them', () => {
    const list = [{ line: 1, fields: { image: 'web:5.4' }, text: '11:40:02 pulled web:5.4' }, { line: 2, fields: { 'authentication.kubernetes.io/pod-uid': 'a1' }, text: '11:41:02 token a1' }]
    const find = query => list.filter(compileFilter(query)).map(item => item.line)
    expect([find('11:40'), find('web:5.4'), find('-11:40'), find('pod-uid=a1'), find('nothere>3')]).toEqual([[1], [1], [2], [2], []])
  })

  it('combines fields, exclusions, comparisons and free text', () => {
    expect(lines('event:failed')).toEqual([1, 2, 3, 5])
    expect(lines('event=login-failed -ip:192.0.2.8')).toEqual([1, 2, 3])
    expect(lines('count>2')).toEqual([1])
    expect(lines('user!=ana')).toEqual([5])
    expect(lines('"login-accepted 198.51.100.4"')).toEqual([4])
    expect(lines('')).toHaveLength(5)
    expect([{ fields: { 'user.name': 'root' }, text: '' }].filter(compileFilter('name=root'))).toHaveLength(1)
  })

  it('finds a burst that is followed by a success in the same group', () => {
    const rule = { query: 'event:login-failed', groupBy: 'ip', count: 3, windowSeconds: 60, then: 'event:login-accepted' }
    expect(correlate(rows, rule)).toMatchObject([{ group: '198.51.100.4', count: 3, from: { line: 1 }, to: { line: 3 }, followed: { line: 4 } }])
    expect(correlate(rows, { ...rule, windowSeconds: 30 })).toEqual([])
    expect(correlate(rows, { ...rule, then: 'event:session-opened' })).toEqual([])
    expect(countBy(rows, 'ip')).toEqual([{ value: '198.51.100.4', count: 4 }, { value: '192.0.2.8', count: 1 }])
  })
})

describe('timeline', () => {
  const event = (ref, stamp, extra) => ({ ref, kind: 'Entry', source: 'System log', stamp, text: ref, ...extra })
  const local = fromSyslog('Mar  2 21:05:09', 2026)

  it('sorts events of unknown zone last instead of guessing', () => {
    const events = sortEvents([normalizeEvent(event('EV-001#L1', local), {}), normalizeEvent(event('EV-002#L10', fromIso('2026-03-02T14:05:09Z')), {}), normalizeEvent(event('EV-002#L9', fromIso('2026-03-02T14:05:09Z')), {})])
    expect(events.map(item => item.ref)).toEqual(['EV-002#L9', 'EV-002#L10', 'EV-001#L1'])
    expect(events[2]).toMatchObject({ ms: null, iso: null, stored: '2026-03-02T21:05:09', storedZone: 'local' })
    expect(normalizeEvent(event('EV-001#L1', local), { offsetMinutes: 420 })).toMatchObject({ iso: '2026-03-02T14:05:09Z', adjusted: true, raw: 'Mar  2 21:05:09' })
  })

  it('filters, finds neighbours and counts activity', () => {
    const events = ['14:00:00', '14:00:30', '15:00:00'].map((time, index) => normalizeEvent(event(`EV-001#L${index + 1}`, fromIso(`2026-03-02T${time}Z`), { text: index ? 'copy' : 'login' }), {}))
    expect(filterEvents(events, { query: 'copy', to: events[1].ms }).map(item => item.ref)).toEqual(['EV-001#L2'])
    expect(eventsNear(events, events[1].ms, 60).map(item => item.ref)).toEqual(['EV-001#L2', 'EV-001#L1'])
    const { counts, width } = histogram(events, 10)
    expect(counts.reduce((sum, value) => sum + value, 0)).toBe(3)
    expect(width).toBeGreaterThanOrEqual(1000)
    expect(histogram([]).counts).toEqual([])
    expect(timelineCsv(events.slice(0, 1), 420).split('\n')[1]).toBe('2026-03-02T14:00:00Z,2026-03-02 21:00:00 +07:00,System log,Entry,EV-001#L1,login,2026-03-02T14:00:00Z')
  })

  it('writes a Sleuth Kit body file in the documented column order', () => {
    const entry = { path: '/a|b.txt', id: 41, size: 12, uid: 1000, gid: 1000, deleted: true, times: { accessed: fromIso('2026-03-02T14:00:03Z'), modified: fromIso('2026-03-02T14:00:01Z'), changed: fromIso('2026-03-02T14:00:02Z'), created: fromIso('2026-03-02T14:00:00Z') } }
    expect(bodyfile([entry]).split('|').slice(-4).map(Number)).toEqual([1772460003, 1772460001, 1772460002, 1772460000])
    expect(bodyfile([{ ...entry, times: { modified: local } }]).split('|').at(-3)).toBe('0')
  })
})

describe('decoder', () => {
  it('chains steps and shows binary results as hex', () => {
    expect(decodeSteps('aGVsbG8=', ['base64'])).toBe('hello')
    expect(decodeSteps('6147 5673 6247 383d', ['hex', 'base64'])).toBe('hello')
    expect(decodeSteps('aABpAA==', ['base64', 'utf16'])).toBe('hi')
    expect(decodeSteps('a%20b+c%C3%A9', ['url'])).toBe('a b cé')
    expect(decodeSteps('caf=C3=A9=\r\n!', ['quoted-printable'])).toBe('café!')
    expect(decodeSteps('AAEC', ['base64'])).toBe('00 01 02')
    expect(decodeSteps('uryyb', ['rot13'])).toBe('hello')
    expect(() => decodeSteps('%%%', ['base64'])).toThrow(/not valid Base64/)
    expect(() => decodeSteps('x', ['eval'])).toThrow(/Unknown step/)
    expect(new Set(DECODERS.map(item => item.id)).size).toBe(DECODERS.length)
  })
  it('round-trips Base64 of every length and accepts the URL alphabet', () => {
    for (let length = 0; length < 8; length++) { const data = Uint8Array.from({ length }, (_, i) => 250 + i); expect(hex(fromBase64(toBase64(data)))).toBe(hex(data)) }
    expect(hex(fromBase64('-_-_'))).toBe('fbffbf')
  })
})

describe('metadata and report', () => {
  it('reads PDF dates with and without a zone', () => {
    expect(pdfDate("D:20260302210509+07'00'").iso).toBe('2026-03-02T14:05:09Z')
    expect(pdfDate('D:2026')).toMatchObject({ iso: '2026-01-01T00:00:00', zone: 'local' })
    expect(pdfDate('2026-03-02')).toBeNull()
    const revision = (author, day) => `6 0 obj\n<< /Author (${author}) /ModDate (D:202603${day}100000Z) >>\nendobj\ntrailer\n<< /Info 6 0 R >>\n%%EOF\n`
    const saved = embeddedMetadata(new TextEncoder().encode(`%PDF-1.7\n${revision('Ana', '02')}${revision('Ben', '05')}`), 'pdf')
    expect(Object.fromEntries(saved.map(item => [item.label, item.value]))).toMatchObject({ Author: 'Ben', 'Saved revisions': '2' })
  })
  it('escapes table cells and labels what was not done', () => {
    const manifest = { id: 'x', title: 'Case', version: 1, evidence: [{ id: 'EV-001', name: 'a|b', type: 'file', source: 'desk', acquisition: {}, size: 1, sha256: 'a'.repeat(64) }], reportSections: [{ id: 'summary', title: 'Summary' }], claims: [], tasks: [{ id: 't', prompt: 'Who?\nWhen?' }] }
    const markdown = reportMarkdown(manifest, { ...emptyState('x'), answers: { t: 'a|b' } })
    expect(markdown).toContain('## Summary\n\n_Not written._')
    expect(markdown).toContain('| EV-001 | a\\|b | desk |')
    expect(markdown).toContain('not verified')
    expect(markdown).toContain('| Who? When? | a\\|b |')
    expect(markdown).toContain('not output of an accredited laboratory')
    expect(text(encode(markdown))).toBe(markdown)
  })
})
