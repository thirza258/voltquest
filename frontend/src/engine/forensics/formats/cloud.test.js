import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { encode } from '../bytes.js'
import { createState, dispatch } from '../dispatch.js'
import { EvidenceStore } from '../evidence.js'
import { sha256Hex } from '../hash.js'
import { records } from '../records.js'
import { createVfs, list } from '../vfs.js'
import cloud from './cloud.js'
import { damageReport } from './robustness.js'

const dir = new URL('../../../../../scripts/forensics_cases/golden/cloud/', import.meta.url)
const sample = name => new Uint8Array(readFileSync(new URL(name, dir))), golden = JSON.parse(readFileSync(new URL('golden.json', dir), 'utf8'))
function open(name, bytes) {
  const store = new EvidenceStore('test')
  store.load({ id: 'EV-001', name, size: bytes.length, sha256: sha256Hex(bytes) }, bytes)
  store.makeCopy('EV-001')
  return { ...createState(), store, vfs: createVfs(store) }
}
const rowsOf = (name, content) => records(open(name, encode(content)).vfs, 'EV-001')

describe('container images', () => {
  for (const [name, expected] of Object.entries(golden.samples)) it(`${name}: the merged filesystem equals crane export`, () => {
    const entries = list(open(name, sample(name)).vfs, 'EV-001').entries.filter(entry => entry.path.startsWith('/$Merged/')), store = open(name, sample(name))
    expect(entries.map(entry => entry.path.slice(8)).sort()).toEqual(Object.keys(expected).sort())
    for (const entry of entries) {
      const other = expected[entry.path.slice(8)]
      expect({ type: entry.type, mode: entry.mode, uid: entry.uid }).toEqual({ type: other.type, mode: other.mode, uid: other.uid })
      if (other.sha256) expect(dispatch(store, 'fs.hash', { ref: entry.ref }).sha256).toBe(other.sha256)
      if (other.link) expect(entry.link).toBe(other.link)
    }
  })
  const state = open('image.tar', sample('image.tar')), view = dispatch(state, 'cloud.layers', { ref: 'EV-001' })
  it('checks digests and reads the configuration', () => {
    expect(view.warnings).toEqual([])
    expect(view.layers.map(layer => [layer.diffIdOk, layer.digestOk])).toEqual([[true, true], [true, true], [true, true]])
    expect(view.image).toMatchObject({ tags: ['shop/api:1.4.2'], platform: 'linux/amd64', user: 'app', entrypoint: 'python', env: ['PATH=/usr/bin:/bin', 'MODE=production'] })
    expect(view.layers[2].createdBy).toContain('rm /app/.env')
  })
  it('finds files that later layers hide, and they can still be opened', () => {
    expect(view.hidden.map(item => [item.path, item.layer, item.by, item.reason]).sort()).toEqual([['/app/.env', 2, 3, 'deleted'], ['/app/server.py', 2, 3, 'replaced'], ['/var/cache/apk/index', 1, 3, 'opaque directory'], ['/var/cache/apk/list', 1, 3, 'opaque directory']])
    const deleted = view.hidden.find(item => item.path === '/app/.env')
    expect(deleted.ref).toBe('EV-001:/layer-2.tar:/app/.env')
    expect(dispatch(state, 'fs.text', { ref: deleted.ref }).text).toBe('API_TOKEN=example-token-not-real\n')
  })
  it('lists build steps with their layer', () => {
    const { rows, title } = records(state.vfs, 'EV-001')
    expect(title).toBe('Image history')
    expect(rows.map(row => [row.id, row.cells.layer, row.stamp.iso])).toEqual([['history/1', 'layer-1.tar', '2026-04-01T08:00:00Z'], ['history/2', 'layer-2.tar', '2026-04-01T08:01:00Z'], ['history/3', '', '2026-04-01T08:01:00Z'], ['history/4', 'layer-3.tar', '2026-04-01T08:02:00Z']])
  })
  it('reports a layer that was changed after the build', () => {
    const bytes = sample('image.tar'), needle = encode("print('v1')"), at = bytes.findIndex((_, i) => needle.every((byte, j) => bytes[i + j] === byte))
    bytes[at + 8] = 57
    const { warnings } = dispatch(open('image.tar', bytes), 'cloud.layers', { ref: 'EV-001' })
    expect(warnings).toEqual(['Layer 2 does not match the diff_id in the image configuration', 'Layer 2 does not match the digest in its name'])
  })
  it('fails cleanly on damaged images', () => {
    expect(damageReport(data => { cloud.openers['oci-image'](data).entries.forEach(entry => entry.read()); cloud.readers['oci-image'](data) }, sample('image-gz.tar'))).toEqual([])
  })
})

describe('audit records share common columns', () => {
  const pick = ({ cells }) => ({ actor: cells.actor, action: cells.action, target: cells.target, source: cells.source, result: cells.result })
  it('AWS CloudTrail', () => {
    const base = { eventVersion: '1.11', eventTime: '2026-04-01T08:00:00Z', eventSource: 'iam.amazonaws.com', sourceIPAddress: '203.0.113.9', awsRegion: 'us-east-1' }
    const view = rowsOf('trail.json', JSON.stringify({ Records: [
      { ...base, eventName: 'AttachUserPolicy', userIdentity: { type: 'IAMUser', userName: 'mira', arn: 'arn:aws:iam::111122223333:user/mira' }, requestParameters: { userName: 'svc', policyArn: 'arn:aws:iam::aws:policy/AdministratorAccess' }, responseElements: null },
      { ...base, eventSource: 's3.amazonaws.com', eventName: 'GetObject', errorCode: 'AccessDenied', userIdentity: { type: 'AssumedRole', arn: 'arn:aws:sts::111122223333:assumed-role/app/i-1', sessionContext: { sessionIssuer: { userName: 'app' } } }, requestParameters: { bucketName: 'reports', key: 'a/b.csv' } }] }))
    expect(view.title).toBe('AWS CloudTrail')
    expect(view.rows.map(pick)).toEqual([{ actor: 'mira', action: 'iam:AttachUserPolicy', target: 'svc (policy AdministratorAccess)', source: '203.0.113.9', result: 'Success' }, { actor: 'app/i-1', action: 's3:GetObject', target: 'reports/a/b.csv', source: '203.0.113.9', result: 'AccessDenied' }])
    expect(view.rows[0].stamp.iso).toBe('2026-04-01T08:00:00Z')
    expect(view.rows[0].cells['requestParameters.userName']).toBe('svc')
  })
  it('Google Cloud, Entra, Azure, Kubernetes and Docker', () => {
    const lines = [
      { protoPayload: { methodName: 'google.iam.admin.v1.CreateServiceAccountKey', authenticationInfo: { principalEmail: 'mira@corp.example' }, requestMetadata: { callerIp: '203.0.113.9' }, resourceName: 'projects/-/serviceAccounts/1', status: { code: 7 } }, timestamp: '2026-04-01T08:00:00.5Z' },
      { createdDateTime: '2026-04-01T08:00:00Z', userPrincipalName: 'mira@corp.example', appDisplayName: 'Azure Portal', ipAddress: '203.0.113.9', status: { errorCode: 50126 } },
      { time: '2026-04-01T08:00:00.0000000Z', operationName: 'MICROSOFT.STORAGE/STORAGEACCOUNTS/LISTKEYS/ACTION', resourceId: '/SUBSCRIPTIONS/1/STORAGEACCOUNTS/ARCHIVE', callerIpAddress: '203.0.113.9', resultType: 'Success', identity: { claims: { name: 'mira' } } },
      { kind: 'Event', verb: 'create', auditID: 'x', user: { username: 'system:serviceaccount:shop:api' }, sourceIPs: ['10.0.0.4'], objectRef: { resource: 'pods', subresource: 'exec', namespace: 'shop', name: 'api-1' }, responseStatus: { code: 101 }, requestReceivedTimestamp: '2026-04-01T08:00:00.000001Z' },
      { Type: 'container', Action: 'die', Actor: { ID: 'abc', Attributes: { name: 'api', exitCode: '137' } }, time: 1775030400, timeNano: 1775030400000000000 }]
    const view = rowsOf('mixed.jsonl', lines.map(line => JSON.stringify(line)).join('\n'))
    expect(view.rows.map(row => row.text)).toEqual([
      'mira@corp.example google.iam.admin.v1.CreateServiceAccountKey on projects/-/serviceAccounts/1 from 203.0.113.9 (Error 7)', 'mira@corp.example Sign-in on Azure Portal from 203.0.113.9 (Error 50126)', 'mira MICROSOFT.STORAGE/STORAGEACCOUNTS/LISTKEYS/ACTION on ARCHIVE from 203.0.113.9 (Success)', 'system:serviceaccount:shop:api create pods/exec on shop/api-1 from 10.0.0.4 (101)', 'container die on api (exit 137)'])
    expect(view.rows.every(row => row.stamp.iso.startsWith('2026-04-01T08:00:00'))).toBe(true)
  })
  it('container output and VPC flow logs', () => {
    const cri = rowsOf('0.log', '2026-04-01T08:00:01.123456000Z stdout F {"level":"warn","path":"/login"}\n2026-04-01T08:00:02.000000000Z stderr F user=mira failed\n')
    expect(cri.title).toBe('Container log')
    expect(cri.rows.map(row => [row.cells.stream, row.cells.path ?? row.cells.user, row.stamp.iso])).toEqual([['stdout', '/login', '2026-04-01T08:00:01.123456000Z'], ['stderr', 'mira', '2026-04-01T08:00:02.000000000Z']])
    const flow = rowsOf('flow.log', 'version account-id interface-id srcaddr dstaddr srcport dstport protocol packets bytes start end action log-status\n2 111122223333 eni-1 10.0.0.4 203.0.113.9 50122 443 6 10 5300 1775030400 1775030460 ACCEPT OK\n')
    expect(flow.rows[0]).toMatchObject({ kind: 'ACCEPT', text: '10.0.0.4:50122 to 203.0.113.9:443 tcp 5300 bytes ACCEPT', stamp: { iso: '2026-04-01T08:00:00Z' } })
  })
})
