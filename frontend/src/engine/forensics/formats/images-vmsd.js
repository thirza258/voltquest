/** VMware snapshot lists (.vmsd): text with the name, time and frozen disk file of every snapshot of a virtual machine. */
import { FormatError, text } from '../bytes.js'
import { LIMITS } from '../limits.js'
import { fromUnixUs } from '../time.js'

const plain = value => value.replace(/\|([0-9a-f]{2})/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
/** Creation time: microseconds since 1970 (UTC) in two signed 32-bit halves. */
function created(high, low) {
  if (!/^-?\d+$/.test(high ?? '') || !/^-?\d+$/.test(low ?? '')) return null
  return fromUnixUs((BigInt.asIntN(32, BigInt(high)) << 32n) | BigInt.asUintN(32, BigInt(low)))
}

export function readVmsd(bytes, { name = 'snapshots.vmsd' } = {}) {
  const fields = new Map(), warnings = []
  for (const line of text(bytes.subarray(0, LIMITS.textBytes)).split(/\r?\n/)) {
    const match = /^\s*([\w.:-]+)\s*=\s*"(.*)"\s*$/.exec(line)
    if (match) fields.set(match[1].toLowerCase(), plain(match[2]))
  }
  const get = key => fields.get(key.toLowerCase()) ?? null
  const indexes = [...new Set([...fields.keys()].flatMap(key => /^snapshot(\d+)\./.exec(key)?.[1] ?? []))].map(Number).sort((a, b) => a - b)
  if (!indexes.length && get('snapshot.lastUID') === null && get('snapshot.numSnapshots') === null) throw new FormatError(`${name} holds no VMware snapshot list`)
  const current = get('snapshot.current'), declared = get('snapshot.numSnapshots')
  if (declared !== null && Number(declared) !== indexes.length) warnings.push(`The file announces ${declared} snapshots but describes ${indexes.length}`)
  if (indexes.length > LIMITS.rows) warnings.push(`Only the first ${LIMITS.rows} snapshots were read`)
  const items = indexes.slice(0, LIMITS.rows).map(index => {
    const field = key => get(`snapshot${index}.${key}`), disks = []
    for (let n = 0; n < 64 && field(`disk${n}.fileName`) !== null; n++) disks.push(field(`disk${n}.fileName`))
    return { index, uid: field('uid') ?? `entry-${index}`, name: field('displayName') ?? '', description: field('description') ?? '', parent: field('parent'), file: field('filename') ?? '', disks, stamp: created(field('createTimeHigh'), field('createTimeLow')), memory: field('type') === '1' }
  })
  const names = new Map(items.map(item => [item.uid, item.name]))
  for (const item of items) if (item.parent !== null && !names.has(item.parent)) warnings.push(`Snapshot ${item.uid} names snapshot ${item.parent} as its parent, which is not in the list (deleted or consolidated)`)
  return {
    title: 'VMware snapshot list', columns: ['UID', 'Name', 'Created', 'Parent', 'Frozen disk', 'State file', 'Memory saved', 'Current', 'Description'], warnings,
    info: { Snapshots: indexes.length, 'Current snapshot': current === null ? 'none' : `${current}${names.has(current) ? ` (${names.get(current)})` : ''}`, 'Last UID given out': get('snapshot.lastUID') },
    rows: items.map(item => ({
      id: `snapshot/${item.uid}`, stamp: item.stamp, kind: 'Snapshot created', text: `Snapshot "${item.name}" (UID ${item.uid}) froze ${item.disks.join(', ') || 'no disk'}`,
      cells: { UID: item.uid, Name: item.name, Created: item.stamp?.iso ?? '', Parent: item.parent === null ? '' : `${item.parent}${names.get(item.parent) ? ` (${names.get(item.parent)})` : ''}`, 'Frozen disk': item.disks.join(', '), 'State file': item.file, 'Memory saved': item.memory ? 'yes' : 'no', Current: item.uid === current ? 'yes' : '', Description: item.description },
    })),
  }
}
