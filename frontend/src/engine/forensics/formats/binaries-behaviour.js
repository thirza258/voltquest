/**
 * Recorded behaviour: the report of a sandbox run. The layout is report.json of CAPE. Read are `info`, `target.file`,
 * `behavior.processes` with their calls, `network` (dns, tcp, udp, http), `dropped`, `signatures` and `malscore`; other parts of
 * a report are left out. For a test, two real reports of CAPE 2.2 gave the same processes, calls and arguments as the reader of
 * capa 10, and so did the first 20,000 calls of a third one that was reduced to these parts, because it is above the size
 * limit. Values with a readable form (`pretty_value`) are shown in that form and were not compared.
 *
 * A report shows one run under certain conditions. The reader therefore names the conditions first, also those that the report
 * does not state, and it separates the sample and its children from the other processes. Signatures and score are passed on as
 * what they are: an index of the events, and weights that the makers of the sandbox chose.
 *
 * Times: newer versions of CAPE convert the clock of the virtual machine to the time zone of the analysis server, older ones
 * do not, and no version names the zone. These times therefore stay local. Only the network capture has Unix times.
 */
import { FormatError, text } from '../bytes.js'
import { LIMITS } from '../limits.js'
import { fromIso, fromUnixUs } from '../time.js'

const MAX_BYTES = 32 * 1024 * 1024
const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {}
const list = value => Array.isArray(value) ? value.filter(item => item !== null && item !== undefined) : []
const words = value => Array.isArray(value) ? value.map(words).filter(Boolean).join(', ') : value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
const whole = value => /^\d+$/.test(words(value)) && Number.isSafeInteger(Number(value)) ? Number(value) : null
const baseName = path => String(path).split(/[\\/]/).pop()
const lower = value => String(value).toLowerCase()
const short = (value, length = 400) => value.length > length ? `${value.slice(0, length)}…` : value
/** The capture stores Unix seconds with a fraction. */
const packetTime = value => { const stamp = value > 0 && value < 1e11 ? fromUnixUs(BigInt(Math.round(value * 1e6))) : null; return stamp && { ...stamp, raw: String(value), source: 'Unix seconds' } }
const fileFacts = file => ({ name: words(file.name), path: words(file.guest_paths), size: whole(file.size), type: words(file.type), md5: lower(words(file.md5)), sha256: lower(words(file.sha256)) })

/** Numbers beyond 2^53 lose digits in JSON.parse, for example handles and addresses. Where the platform gives the source text, it is kept. */
function parseJson(source, warnings) {
  let rounded = false
  const exact = (key, value, context) => {
    if (typeof value !== 'number' || !Number.isInteger(value) || Number.isSafeInteger(value)) return value
    if (context?.source === undefined) rounded = true
    return /^-?\d+$/.test(context?.source ?? '') ? context.source : value
  }
  try { return /[:[,]\s*-?\d{16}/.test(source) ? JSON.parse(source, exact) : JSON.parse(source) } catch { throw new FormatError('This report is not complete JSON') } finally { if (rounded) warnings.push('This browser rounds numbers above 9007199254740991 in the report') }
}

/** What a call did, as far as its name and arguments say. Calls that are not listed here stay in the records only. */
const KINDS = [
  [/^(?:Nt)?WriteFile$/, 'file-write', ['HandleName', 'FileName']], [/^CopyFile/, 'file-copy', ['ExistingFileName', 'NewFileName']], [/^MoveFile/, 'file-move', ['ExistingFileName', 'NewFileName']],
  [/^(?:Nt)?DeleteFile/, 'file-delete', ['FileName']], [/^CreateDirectory/, 'folder-create', ['DirectoryName']], [/^Nt(?:Create|Open)File$/, 'file-open', ['FileName']],
  [/^RegSetValue|^NtSetValueKey/, 'registry-set', ['FullName', 'Buffer']], [/^RegDelete(?:Key|Value)|^NtDelete(?:Value)?Key/, 'registry-delete', ['FullName']], [/^RegCreateKey|^NtCreateKey/, 'registry-key', ['FullName', 'ObjectAttributes']],
  [/^CreateProcess|^NtCreateUserProcess/, 'process-start', ['CommandLine', 'ApplicationName']], [/^ShellExecute/, 'process-start', ['FilePath', 'Parameters']], [/^NtTerminateProcess$/, 'process-end', ['ExitCode']],
  [/^CreateService/, 'service-create', ['ServiceName', 'BinaryPathName']], [/^StartService/, 'service-start', ['ServiceName']],
  [/^(?:DnsQuery|GetAddrInfo|gethostbyname)/i, 'name-query', ['Name', 'NodeName', 'HostName']], [/^(?:connect$|ConnectEx|WSAConnect|InternetConnect|WinHttpConnect)/, 'connection', ['ip', 'ServerName', 'hostname', 'port', 'ServerPort']],
  [/^NtCreateMutant$/, 'mutex', ['MutexName']], [/^NtDelayExecution$/, 'wait', ['Milliseconds']],
]
const argument = (call, name) => call.arguments.find(item => item.name === name)?.value ?? ''
function describe(call) {
  const [, kind, names] = KINDS.find(([pattern]) => pattern.test(call.api)) ?? []
  if (!kind) return { kind: null, object: '' }
  const access = parseInt(argument(call, 'DesiredAccess'), 16) || 0, values = names.map(name => argument(call, name)).filter(Boolean)
  // Rights to write are a preparation. Only a write call shows that something was written.
  if (kind === 'file-open' && access & 0x52000006) return { kind: 'file-open-write', object: short(values.join(' · ')) }
  // The handle -1 means the process itself. Windows calls the function with the handle 0 shortly before, to end the other threads.
  if (kind === 'process-end' && /^(?:0x)?0+$/i.test(argument(call, 'ProcessHandle'))) return { kind: null, object: '' }
  if (kind === 'process-end' && !/^(?:0x)?f+$/i.test(argument(call, 'ProcessHandle'))) return { kind: 'process-terminate', object: argument(call, 'ProcessHandle') }
  return { kind, object: short(values.join(kind === 'connection' ? ':' : /copy|move/.test(kind) ? ' → ' : ' · ')) }
}

function parseCall(raw, index, process) {
  const call = {
    id: whole(raw.id) ?? index, pid: process.pid, process: process.name, stamp: fromIso(words(raw.timestamp)), thread: whole(raw.thread_id), category: words(raw.category), api: words(raw.api) || 'unknown', ok: raw.status !== false,
    result: words(raw.pretty_return ?? raw.return), repeated: whole(raw.repeated) ?? 0, arguments: list(raw.arguments).map(object).map(item => ({ name: words(item.name), value: short(words(item.pretty_value ?? item.value), 2000) })),
  }
  return { ...call, ...describe(call) }
}

/** Marks the sample, its children and all others, and puts the processes into the order of a tree. */
function relate(processes, names, warnings) {
  const time = item => item.stamp?.ms ?? -Infinity, earliest = test => processes.filter(test).reduce((first, item) => !first || time(item) < time(first) ? item : first, null)
  // A script or a document has no process of its own. The program that opens it has its name in the command line.
  const named = earliest(item => names.includes(lower(item.name)) || names.includes(lower(baseName(item.path)))) ?? earliest(item => names.some(name => name.length > 3 && lower(item.command).includes(name))), sample = named ?? earliest(() => true)
  if (!sample) return []
  if (!named) warnings.push(`No process has the name of the submitted file. The first recorded process, ${sample.name} (${sample.pid}), is taken as the sample`)
  // Windows uses a process ID again after a while, so a parent must have been there before its child.
  const parentOf = item => processes.filter(other => other !== item && other.pid === item.parent && time(other) <= time(item)).at(-1) ?? null, children = new Map()
  for (const item of processes) { const parent = parentOf(item); if (parent) children.set(parent, [...children.get(parent) ?? [], item]) }
  const out = [], seen = new Set(), visit = (item, depth, origin) => {
    if (seen.has(item)) return
    seen.add(item); out.push(Object.assign(item, { depth, origin: item === sample ? 'sample' : origin }))
    for (const child of children.get(item) ?? []) visit(child, Math.min(depth + 1, 12), item.origin === 'other' ? 'other' : 'child')
  }
  visit(sample, 0, 'sample')
  for (const item of processes) if (!parentOf(item)) visit(item, 0, 'other')
  for (const item of processes) visit(item, 0, 'other')
  return out
}

const ROUTES = { none: 'no network', drop: 'no network', false: 'no network', internet: 'internet', inetsim: 'simulated (inetsim)' }

export function parseReport(bytes) {
  if (bytes.length > MAX_BYTES) throw new FormatError('This report is larger than 32 MB')
  const warnings = [], root = object(parseJson(text(bytes), warnings)), info = object(root.info), behaviour = object(root.behavior)
  if (!root.info || !(root.behavior || root.target)) throw new FormatError('This is not a sandbox report in the CAPE format')
  const version = words(info.version), target = fileFacts(object(object(root.target).file))
  if (!/-CAPE$/.test(version)) warnings.push(`The report does not name CAPE as its producer (version: ${version || 'none'}). Fields can have another meaning`)
  let total = 0
  const listed = list(behaviour.processes), all = listed.slice(0, LIMITS.rows).map(object), raw = all.map(item => {
    const environ = object(item.environ), process = { pid: whole(item.process_id), parent: whole(item.parent_id), name: words(item.process_name), path: words(item.module_path), stamp: fromIso(words(item.first_seen)), command: words(environ.CommandLine), user: words(environ.UserName), windows: words(environ.ProductName), bits: words(environ.Bitness) }
    const calls = list(item.calls), kept = calls.slice(0, Math.max(0, LIMITS.records - total))
    total += kept.length
    return { ...process, callCount: calls.length, calls: kept.map((call, index) => parseCall(object(call), index, process)) }
  })
  const known = raw.filter(item => item.pid !== null)
  if (listed.length > all.length) warnings.push(`The report has ${listed.length} processes. The first ${all.length} are read`)
  if (known.length < all.length) warnings.push(`${all.length - known.length} processes without an ID are left out`)
  const count = known.reduce((sum, item) => sum + item.callCount, 0), read = known.reduce((sum, item) => sum + item.calls.length, 0)
  if (read < count) warnings.push(`The report has ${count} calls. The first ${read} are read`)
  const processes = relate(known, [target.name, baseName(target.name)].filter(Boolean).map(lower), warnings), sample = processes.find(item => item.origin === 'sample') ?? null
  const first = processes.reduce((found, item) => item.stamp && (!found || item.stamp.ms < found.ms) ? item.stamp : found, null), zero = first?.ms ?? 0
  for (const item of processes) { item.seconds = item.stamp && (item.stamp.ms - zero) / 1000; for (const call of item.calls) call.seconds = call.stamp && (call.stamp.ms - zero) / 1000 }

  const net = object(root.network), route = lower(words(info.route)), machine = object(info.machine)
  const flow = protocol => list(net[protocol]).map(object).map(item => ({ protocol, source: `${words(item.src)}:${words(item.sport)}`, target: `${words(item.dst)}:${words(item.dport)}`, seconds: Number.isFinite(item.time) ? item.time : null }))
  const network = {
    dns: list(net.dns).map(object).map(item => ({ name: words(item.request), type: words(item.type), answers: list(item.answers).map(object).map(answer => words(answer.data) || words(answer.type)), stamp: packetTime(item.first_seen) })),
    flows: [...flow('tcp'), ...flow('udp')],
    http: list(net.http).map(object).map(item => ({ method: words(item.method), url: words(item.uri), agent: words(item['user-agent']), stamp: packetTime(item.first_seen) })),
  }
  const stated = value => value === '' || value === null || value === undefined ? null : String(value)
  // The rights of the account have no field in this format. They belong to the list anyway, because a result depends on them.
  const conditions = [
    ['file', stated(target.sha256)], ['command', stated(sample?.command)], ['windows', stated(sample?.windows)], ['account', stated(sample?.user)], ['rights', null], ['network', route ? ROUTES[route] ?? route : null], ['start', stated(words(info.started))],
    ['duration', whole(info.duration) === null ? null : `${info.duration} s`], ['limit', typeof info.timeout === 'boolean' ? info.timeout ? 'reached' : 'not reached' : null], ['machine', stated(words(machine.label ?? machine.name ?? (typeof info.machine === 'string' ? info.machine : '')))],
    ['package', stated(words(info.package))], ['sandbox', stated(version && `CAPE ${version.replace(/-CAPE$/, '')}`)], ['note', stated(words(info.custom))],
  ].map(([id, value]) => ({ id, value }))
  return {
    version, target, conditions, processes, network, warnings, callCount: count, complete: read === count, duration: whole(info.duration), route, started: fromIso(words(info.started)), first, limitReached: info.timeout === true,
    dropped: list(root.dropped).map(object).map(item => ({ ...fileFacts(item), pids: words(item.pid ?? item.pids) })),
    signatures: list(root.signatures).map(object).map(item => ({ name: words(item.name), description: words(item.description), severity: whole(item.severity), confidence: whole(item.confidence), categories: words(item.categories), calls: list(item.data).map(object).filter(mark => mark.type === 'call' && whole(mark.pid) !== null && whole(mark.cid) !== null).map(mark => ({ pid: whole(mark.pid), id: whole(mark.cid) })), details: list(item.data).map(object).filter(mark => mark.type !== 'call').slice(0, 20).map(mark => short(Object.entries(mark).map(([name, value]) => `${name}: ${words(value)}`).join(', '), 300)) })),
    score: Number.isFinite(root.malscore) ? root.malscore : null, lists: object(behaviour.summary),
  }
}

export const CONDITION_NAMES = {
  file: 'SHA-256 of the submitted file', command: 'Command line', windows: 'Windows version (ProductName in the registry)', account: 'Account', rights: 'Rights of the account', network: 'Network', start: 'Start (server time, zone not named)', duration: 'Duration',
  limit: 'Time limit', machine: 'Virtual machine', package: 'Analysis package', sandbox: 'Sandbox', note: 'Note in the report',
}
/** Sentences about the run. Like the observations about a program they describe and explain; none of them is a verdict. */
export const RUN_NOTES = {
  simulated: 'The network was simulated ({route}). Addresses in the answers come from the sandbox. Only the requested names come from the program.',
  offline: 'The virtual machine had no network. The report cannot show with whom the program would have connected.',
  short: 'The last call of the sample and its children came {seconds} s after the start, and the run lasted {duration} s. A missing argument, file or right can explain that, and so can a wait.',
  waits: 'The sample and its children asked to wait for {seconds} s in total. A sandbox can shorten such waits.',
  others: '{count} recorded processes have no parent link to the sample. A run without the sample shows whether they are the usual background.',
  copy: 'The dropped file {name} has the same SHA-256 as the submitted file.',
  limit: 'The time limit ended the recording. The report does not show what the program does later.',
  clock: 'The first process was recorded at {guest}, and the server names {server} as the start of the run. The clocks or the time zones of the two systems differ.',
  empty: 'The report contains no function calls, so the statements about files and the registry cannot be checked against events.',
}
function notesOf(report) {
  const own = report.processes.filter(item => item.origin !== 'other'), calls = own.flatMap(item => item.calls), notes = []
  const note = (id, values = {}, part = null) => notes.push({ id, text: RUN_NOTES[id], values, part })
  if (/sim|fake/.test(report.route)) note('simulated', { route: report.route })
  if (ROUTES[report.route] === 'no network') note('offline')
  // Statements about the last call or about a sum need all calls.
  const last = report.complete && calls.reduce((found, item) => item.seconds !== null && item.seconds >= (found?.seconds ?? 0) ? item : found, null)
  if (last && report.duration && last.seconds < report.duration / 10) note('short', { seconds: last.seconds.toFixed(1), duration: report.duration }, idOf.call(last))
  const waits = calls.filter(item => item.kind === 'wait').reduce((sum, item) => sum + (Number(argument(item, 'Milliseconds')) || 0) * (item.repeated + 1), 0)
  if (report.complete && waits >= 30000) note('waits', { seconds: Math.round(waits / 1000) })
  const others = report.processes.length - own.length
  if (others) note('others', { count: others }, idOf.process(report.processes.find(item => item.origin === 'other')))
  report.dropped.forEach((item, index) => { if (item.sha256 && item.sha256 === report.target.sha256) note('copy', { name: item.name }, `dropped/${index}`) })
  const guest = report.first
  // The start of the server and the first process are minutes apart at most, unless a clock was set or a zone was not converted.
  if (guest && report.started && Math.abs(guest.ms - report.started.ms) > 30 * 60000) note('clock', { guest: guest.iso.replace('T', ' '), server: report.started.iso.replace('T', ' ') })
  if (report.limitReached) note('limit')
  if (!report.callCount) note('empty')
  return notes
}

const idOf = { process: item => `process/${item.pid}`, call: item => `call/${item.pid}/${item.id}` }
const ORIGINS = { sample: 'sample', child: 'child of the sample', other: 'no link to the sample' }
const argumentsText = call => call.arguments.map(item => `${item.name}=${item.value}`).join(', ')

/** Records reader for `sandbox-report`. Every event keeps its own row; lists that CAPE derives from the calls are not repeated. */
export function readReport(bytes) {
  const report = parseReport(bytes), rows = [], used = new Map()
  const add = (id, group, name, detail, more = {}) => {
    const n = (used.get(id) ?? 0) + 1
    used.set(id, n)
    const { stamp = null, kind = group, process = null, sha256 = '', size = '', seconds = null } = more
    rows.push({ id: n > 1 ? `${id}~${n}` : id, stamp, kind, text: `${name}${detail ? `: ${short(detail, 200)}` : ''}`, cells: { group, name, detail: short(detail), pid: process?.pid ?? '', process: process?.name ?? '', origin: process ? ORIGINS[process.origin] : '', seconds: seconds === null ? '' : seconds.toFixed(3), size, sha256 } })
  }
  for (const item of report.conditions) add(`condition/${item.id}`, 'condition', CONDITION_NAMES[item.id], item.value ?? 'not stated in the report')
  for (const item of report.processes) add(idOf.process(item), 'process', item.name, item.command || item.path, { process: item, stamp: item.stamp, seconds: item.seconds, kind: 'Process first recorded' })
  report.network.dns.forEach((item, index) => add(`dns/${index}`, 'dns', item.name, `${item.type} ${item.answers.join(', ')}`.trim(), { stamp: item.stamp, kind: 'DNS query in the capture' }))
  report.network.flows.forEach((item, index) => add(`flow/${index}`, item.protocol, item.target, `from ${item.source}${item.seconds === null ? '' : `, ${item.seconds} s after the start of the capture`}`))
  report.network.http.forEach((item, index) => add(`http/${index}`, 'http', item.url, `${item.method} ${item.agent}`.trim(), { stamp: item.stamp, kind: 'HTTP request in the capture' }))
  report.dropped.forEach((item, index) => add(`dropped/${index}`, 'dropped', item.path || item.name, item.type, { size: item.size ?? '', sha256: item.sha256 }))
  report.signatures.forEach((item, index) => add(`signature/${index}`, 'signature', item.name, `${item.description} (severity ${item.severity ?? '?'}, confidence ${item.confidence ?? '?'} %)${item.details.length ? `. ${item.details.join('; ')}` : ''}`))
  if (report.score !== null) add('score', 'score', 'Score of the sandbox', `${report.score} (weights chosen by its makers)`)
  // The calls come last, so that a long report loses calls and nothing else.
  for (const item of report.processes) for (const call of item.calls) add(idOf.call(call), call.category || 'call', call.api, `${argumentsText(call)}${call.repeated ? ` (repeated ${call.repeated} times)` : ''}${call.ok ? '' : ` (failed, ${call.result})`}`, { process: item, stamp: call.stamp, seconds: call.seconds, kind: 'Function call recorded' })
  if (rows.length > LIMITS.records) report.warnings.push(`Only the first ${LIMITS.records} of ${rows.length} rows are listed`)
  return {
    title: 'Sandbox report', warnings: report.warnings, columns: ['seconds', 'group', 'name', 'detail', 'pid', 'process', 'origin', 'size', 'sha256'], rows: rows.slice(0, LIMITS.records),
    info: { producer: report.version, file: report.target.name, processes: report.processes.length, calls: report.callCount, signatures: report.signatures.length },
  }
}

/** The report for its view: conditions, processes in tree order, the calls that did something visible, network, files, signatures. */
export function summarizeReport(bytes) {
  const report = parseReport(bytes), events = report.processes.flatMap(item => item.calls.filter(call => call.kind).map(call => ({ record: idOf.call(call), seconds: call.seconds, time: call.stamp?.iso ?? null, pid: item.pid, process: item.name, origin: item.origin, kind: call.kind, object: call.object, ok: call.ok, result: call.result, repeated: call.repeated })))
  events.sort((a, b) => (a.seconds ?? 0) - (b.seconds ?? 0))
  if (events.length > LIMITS.rows) report.warnings.push(`Only the first ${LIMITS.rows} of ${events.length} events are listed`)
  const time = stamp => stamp?.iso ?? null, numbered = (items, prefix) => items.slice(0, LIMITS.rows).map(({ stamp, ...item }, index) => ({ ...item, ...(stamp === undefined ? {} : { time: time(stamp) }), record: `${prefix}/${index}` }))
  const present = new Set(report.processes.flatMap(item => item.calls.map(idOf.call))), cut = new Set(report.processes.filter(item => item.calls.length < item.callCount).map(item => item.pid))
  return {
    version: report.version, target: report.target, conditions: report.conditions.map(item => ({ ...item, record: `condition/${item.id}` })), notes: notesOf(report), callCount: report.callCount, score: report.score, warnings: report.warnings, events: events.slice(0, LIMITS.rows),
    processes: report.processes.slice(0, LIMITS.rows).map(({ calls, stamp, ...item }) => ({ ...item, time: time(stamp), recorded: calls.length, record: idOf.process(item) })),
    dns: numbered(report.network.dns, 'dns'), flows: numbered(report.network.flows, 'flow'), http: numbered(report.network.http, 'http'), dropped: numbered(report.dropped, 'dropped'),
    // A signature is worth as much as the events behind it, so each one names them. `found` is null when the call was not read.
    signatures: numbered(report.signatures, 'signature').map(item => ({ ...item, calls: item.calls.slice(0, 50).map(call => ({ record: idOf.call(call), found: present.has(idOf.call(call)) || (cut.has(call.pid) ? null : false) })) })),
  }
}

/** A sandbox records many functions one layer deeper than the import table names them. Names are without the final A or W. */
const LAYERS = {
  CreateFile: ['NtCreateFile', 'NtOpenFile'], ReadFile: ['NtReadFile'], WriteFile: ['NtWriteFile'], DeleteFile: ['NtDeleteFile'], CopyFile: ['CopyFileEx'], MoveFile: ['MoveFileWithProgress'], MoveFileEx: ['MoveFileWithProgress'],
  CreateProcess: ['CreateProcessInternal', 'NtCreateUserProcess'], WinExec: ['CreateProcessInternal'], ShellExecute: ['ShellExecuteEx'], ExitProcess: ['NtTerminateProcess'], TerminateProcess: ['NtTerminateProcess'], OpenProcess: ['NtOpenProcess'],
  Sleep: ['NtDelayExecution'], SleepEx: ['NtDelayExecution'], LoadLibrary: ['LdrLoadDll'], LoadLibraryEx: ['LdrLoadDll'], GetProcAddress: ['LdrGetProcedureAddress'], GetModuleHandle: ['LdrGetDllHandle'], GetModuleHandleEx: ['LdrGetDllHandle'],
  CreateMutex: ['NtCreateMutant'], CreateMutexEx: ['NtCreateMutant'], OpenMutex: ['NtOpenMutant'], CreateEvent: ['NtCreateEvent'], VirtualAlloc: ['NtAllocateVirtualMemory'], VirtualProtect: ['NtProtectVirtualMemory'],
  getaddrinfo: ['GetAddrInfo'], RegOpenKeyEx: ['NtOpenKey', 'NtOpenKeyEx'], RegCreateKeyEx: ['NtCreateKey'], RegSetValueEx: ['NtSetValueKey'], RegQueryValueEx: ['NtQueryValueKey'], RegDeleteValue: ['NtDeleteValueKey'],
}
const plainName = name => name.replace(/([a-z])[AW]$/, '$1')

/**
 * Capability next to behaviour: the imported functions of a program and the calls that the report recorded for the sample and
 * its children. First of all it says whether the report is about this file at all.
 */
export function compareReport(bytes, program, hashes) {
  const report = parseReport(bytes), counts = new Map(), own = report.processes.filter(item => item.origin !== 'other')
  for (const call of own.flatMap(item => item.calls)) { const name = plainName(call.api); counts.set(name, { api: call.api, count: (counts.get(name)?.count ?? 0) + 1 + call.repeated }) }
  const used = new Set(), imports = program.imports.map(item => {
    const name = item.name ?? item.known ?? `ord${item.ordinal}`, names = [plainName(name), ...LAYERS[plainName(name)] ?? []].filter(key => counts.has(key))
    names.forEach(key => used.add(key))
    return { name, dll: item.dll ?? '', calls: names.map(key => counts.get(key)) }
  })
  const same = report.target.sha256 === hashes.sha256, dropped = report.dropped.find(item => item.sha256 === hashes.sha256)
  return {
    target: report.target, sameFile: same, droppedAs: !same && dropped ? dropped.path || dropped.name : null, warnings: report.warnings, complete: report.complete, imports: imports.slice(0, LIMITS.rows), recorded: imports.filter(item => item.calls.length).length,
    others: [...counts].filter(([name]) => !used.has(name)).map(([, item]) => item).sort((a, b) => b.count - a.count).slice(0, LIMITS.rows),
  }
}
