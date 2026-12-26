/**
 * One readable sentence for well-known Windows events. The wording is ours: the real message strings are resources of
 * the examined system and are not part of a log. Field names are those of the provider manifests.
 *
 * Entry: event id -> [kind, fields => sentence]. `kind` is a short label for the timeline.
 */
const REASONS = {
  '0xc0000064': 'unknown user name', '0xc000006a': 'wrong password', '0xc000006d': 'bad user name or password', '0xc000006e': 'account restriction', '0xc000006f': 'outside the allowed logon hours', '0xc0000070': 'not allowed on this computer',
  '0xc0000071': 'expired password', '0xc0000072': 'disabled account', '0xc0000133': 'clocks too far apart', '0xc000015b': 'logon type not granted', '0xc0000193': 'expired account', '0xc0000224': 'password must be changed', '0xc0000234': 'locked account',
  '0x6': 'unknown user name', '0x12': 'disabled, expired or locked account', '0x17': 'expired password', '0x18': 'wrong password', '0x25': 'clocks too far apart',
}
/** Stands for a field the record does not have. It prints as a question mark, so a sentence never claims a value. */
const ABSENT = Object.freeze({ toString: () => '?' })
const has = value => value !== undefined && value !== ABSENT && value !== '' && value !== '-'
const first = (...values) => values.find(has) ?? ABSENT
const one = (value, limit = 200) => { const line = String(value ?? '').replace(/\s+/g, ' ').trim(); return line.length > limit ? `${line.slice(0, limit)}…` : line }
const by = f => has(f.SubjectUserName) ? ` by ${f.SubjectUserName}` : ''
const from = f => has(f.IpAddress) ? ` from ${f.IpAddress}` : has(f.WorkstationName) ? ` from ${f.WorkstationName}` : ''
const user = f => has(f.TargetUserName) ? f.TargetUserName : has(f.TargetUserSid) ? f.TargetUserSid : 'unknown account'
const why = code => has(code) && code !== '0x0' ? `, ${REASONS[String(code).toLowerCase()] ?? `status ${code}`}` : ''
const member = f => has(f.MemberName) ? `${f.MemberName} (${f.MemberSid})` : f.MemberSid
const account = text => [text, f => `${text}: ${user(f)}${by(f)}`]
const task = text => [text, f => `${text}: ${f.TaskName}${by(f)}`]
const group = (verb, scope) => [`Group member ${verb}`, f => `Member ${verb === 'added' ? 'added to' : 'removed from'} the ${scope} group ${f.TargetUserName}: ${member(f)}${by(f)}`]
const session = text => [text, f => `${text}: ${f.User}${has(f.Address) ? ` from ${f.Address}` : ''} (session ${f.SessionID})`]

const SECURITY = {
  1102: ['Log cleared', f => `Security log cleared${by(f)}`],
  4616: ['Clock changed', f => `System time changed from ${f.PreviousTime} to ${f.NewTime}${by(f)}${has(f.ProcessName) ? ` (${f.ProcessName})` : ''}`],
  4624: ['Logon', f => `Logon succeeded: ${user(f)}${from(f)} (type ${f.LogonType})`],
  4625: ['Failed logon', f => `Logon failed: ${user(f)}${from(f)} (type ${f.LogonType})${why(has(f.SubStatus) && f.SubStatus !== '0x0' ? f.SubStatus : f.Status)}`],
  4634: ['Logoff', f => `Logoff: ${user(f)} (type ${f.LogonType})`],
  4647: ['Logoff', f => `Logoff requested by the user: ${user(f)}`],
  4648: ['Explicit credentials', f => `Logon with explicit credentials: ${f.SubjectUserName} used the account ${user(f)} for ${f.TargetServerName}${has(f.IpAddress) ? ` (${f.IpAddress})` : ''}`],
  4657: ['Registry value changed', f => `Registry value changed${by(f)}: ${f.ObjectName}\\${f.ObjectValueName} = ${one(f.NewValue)}`],
  4663: ['Object access', f => `Object accessed${by(f)}: ${f.ObjectName} (${f.ProcessName})`],
  4672: ['Special privileges', f => `Special privileges assigned to the new logon of ${f.SubjectUserName}`],
  4688: ['Process start', f => `Process started${by(f)}: ${has(f.CommandLine) ? one(f.CommandLine) : f.NewProcessName}${has(f.ParentProcessName) ? ` (parent ${f.ParentProcessName})` : ''}`],
  4689: ['Process end', f => `Process ended${by(f)}: ${f.ProcessName}`],
  4697: ['Service installed', f => `Service installed${by(f)}: ${f.ServiceName} (${one(f.ServiceFileName)})`],
  4698: task('Scheduled task created'), 4699: task('Scheduled task deleted'), 4700: task('Scheduled task enabled'), 4701: task('Scheduled task disabled'), 4702: task('Scheduled task updated'),
  4719: ['Audit policy changed', f => `System audit policy changed${by(f)}`],
  4720: account('Account created'), 4722: account('Account enabled'), 4723: account('Password change attempted'), 4724: account('Password reset attempted'), 4725: account('Account disabled'), 4726: account('Account deleted'),
  4728: group('added', 'global'), 4729: group('removed', 'global'), 4732: group('added', 'local'), 4733: group('removed', 'local'), 4756: group('added', 'universal'), 4757: group('removed', 'universal'),
  4738: account('Account changed'), 4767: account('Account unlocked'),
  4740: ['Account locked', f => `Account locked out: ${user(f)}, attempts came from ${f.TargetDomainName}`],
  4768: ['Kerberos ticket', f => `Kerberos ticket requested: ${user(f)}${from(f)}${why(f.Status)}`],
  4769: ['Kerberos service ticket', f => `Kerberos service ticket requested: ${user(f)} for ${f.ServiceName}${from(f)}${why(f.Status)}`],
  4771: ['Failed Kerberos logon', f => `Kerberos pre-authentication failed: ${user(f)}${from(f)}${why(f.Status)}`],
  4776: ['Credential check', f => `Credentials checked: ${user(f)}${has(f.Workstation) ? ` from ${f.Workstation}` : ''}${why(f.Status)}`],
  4778: ['Session reconnected', f => `Session reconnected: ${f.AccountName} from ${f.ClientName} (${f.ClientAddress})`],
  4779: ['Session disconnected', f => `Session disconnected: ${f.AccountName} from ${f.ClientName} (${f.ClientAddress})`],
  4781: ['Account renamed', f => `Account renamed from ${f.OldTargetUserName} to ${f.NewTargetUserName}${by(f)}`],
  4800: ['Workstation locked', f => `Workstation locked: ${user(f)}`], 4801: ['Workstation unlocked', f => `Workstation unlocked: ${user(f)}`],
  5140: ['Share access', f => `Network share ${f.ShareName} accessed${by(f)}${from(f)}`],
  5145: ['Share access', f => `File ${f.RelativeTargetName} on share ${f.ShareName} accessed${by(f)}${from(f)}`],
  6416: ['Device connected', f => `New external device: ${f.DeviceDescription} (${f.DeviceId})`],
}
const TABLE = {
  'Microsoft-Windows-Security-Auditing': SECURITY,
  'Microsoft-Windows-Eventlog': { 1102: SECURITY[1102], 104: ['Log cleared', f => `Log ${first(f['EventData.Channel'], f.Channel)} cleared${by(f)}${has(f.BackupPath) ? `, backup in ${f.BackupPath}` : ''}`] },
  'Service Control Manager': {
    7034: ['Service crashed', f => `Service ended unexpectedly: ${f.param1}`],
    7036: ['Service state', f => `Service ${f.param1} entered the state ${f.param2}`],
    7040: ['Service start type', f => `Start type of service ${f.param1} changed from ${f.param2} to ${f.param3}`],
    7045: ['Service installed', f => `Service installed: ${f.ServiceName} (${one(f.ImagePath)}), ${f.StartType}, runs as ${has(f.AccountName) ? f.AccountName : 'no account (driver)'}`],
  },
  'Microsoft-Windows-Kernel-General': {
    1: ['Clock changed', f => `System time changed from ${f.OldTime} to ${f.NewTime}${has(f.ProcessName) ? ` (${f.ProcessName})` : ''}`],
    12: ['System start', f => `Windows started${has(f.StartTime) ? ` at ${f.StartTime}` : ''}`], 13: ['System stop', f => `Windows is shutting down${has(f.StopTime) ? ` at ${f.StopTime}` : ''}`],
  },
  'Microsoft-Windows-Kernel-Power': { 41: ['Unclean restart', () => 'Windows restarted without a clean shutdown first'] },
  EventLog: {
    6005: ['Event log started', () => 'The event log service started; this happens at system start'], 6006: ['Event log stopped', () => 'The event log service stopped; this happens at a clean shutdown'],
    6008: ['Unclean shutdown', f => `The previous shutdown at ${f.Data1} on ${f.Data2} was unexpected`],
  },
  User32: { 1074: ['Shutdown requested', f => `Shutdown requested: ${f.param5} by ${f.param7} (${f.param1})`] },
  'Microsoft-Windows-PowerShell': {
    4103: ['PowerShell command', f => `PowerShell command output: ${one(f.Payload)}`],
    4104: ['PowerShell script', f => `PowerShell script block ${f.MessageNumber} of ${f.MessageTotal}: ${one(f.ScriptBlockText)}`],
  },
  'Microsoft-Windows-TaskScheduler': {
    106: ['Task registered', f => `Scheduled task registered: ${f.TaskName} by ${f.UserContext}`], 140: ['Task updated', f => `Scheduled task updated: ${f.TaskName} by ${f.UserName}`], 141: ['Task deleted', f => `Scheduled task deleted: ${f.TaskName} by ${f.UserName}`],
    129: ['Task process', f => `Task ${f.TaskName} started the process ${f.Path} (PID ${f.ProcessID})`], 200: ['Task action started', f => `Task ${f.TaskName} started the action ${f.ActionName}`], 201: ['Task action completed', f => `Task ${f.TaskName} completed the action ${f.ActionName} with result ${f.ResultCode}`],
  },
  'Microsoft-Windows-TerminalServices-LocalSessionManager': { 21: session('Remote Desktop logon'), 22: session('Remote Desktop shell started'), 23: session('Remote Desktop logoff'), 24: session('Remote Desktop disconnected'), 25: session('Remote Desktop reconnected') },
  'Microsoft-Windows-TerminalServices-RemoteConnectionManager': { 1149: ['Remote Desktop connection', f => `Remote Desktop connection accepted: ${has(f.Param1) ? f.Param1 : 'no user name'} from ${f.Param3}`] },
  'Microsoft-Windows-DriverFrameworks-UserMode': { 2003: ['Device connected', f => `Drivers were loaded for a newly found device: ${first(f.instance, f.InstanceId)}`], 2100: ['Device power', f => `Plug and Play or power request for the device ${first(f.instance, f.InstanceId)}`], 2102: ['Device power', f => `Plug and Play or power request forwarded for the device ${first(f.instance, f.InstanceId)}`] },
  // Partition/Diagnostic 1006 is written at arrival and at removal; at removal the capacity is 0.
  'Microsoft-Windows-Partition': { 1006: ['Disk connected or removed', f => `${f.Capacity === '0' ? 'Disk removed' : 'Disk connected'}: ${one([f.Manufacturer, f.Model].filter(has).join(' ')) || 'unknown model'}, serial number ${has(f.SerialNumber) ? one(f.SerialNumber) : 'not reported'}${f.Capacity === '0' ? '' : `, ${f.Capacity} bytes`}`] },
  'Microsoft-Windows-Sysmon': {
    1: ['Process start', f => `Process started by ${f.User}: ${one(f.CommandLine)} (parent ${f.ParentImage})`],
    2: ['File time changed', f => `Creation time of ${f.TargetFilename} changed from ${f.PreviousCreationUtcTime} to ${f.CreationUtcTime} by ${f.Image}`],
    3: ['Network connection', f => `Network connection: ${f.Image} to ${has(f.DestinationHostname) ? `${f.DestinationHostname} ` : ''}${f.DestinationIp}:${f.DestinationPort} (${f.Protocol})`],
    5: ['Process end', f => `Process ended: ${f.Image}`], 6: ['Driver loaded', f => `Driver loaded: ${f.ImageLoaded}`], 7: ['Module loaded', f => `${f.Image} loaded ${f.ImageLoaded}`],
    8: ['Remote thread', f => `${f.SourceImage} started a thread in ${f.TargetImage}`], 10: ['Process access', f => `${f.SourceImage} opened ${f.TargetImage} with access ${f.GrantedAccess}`],
    11: ['File created', f => `File created: ${f.TargetFilename} by ${f.Image}`], 12: ['Registry key', f => `Registry ${f.EventType}: ${f.TargetObject} by ${f.Image}`],
    13: ['Registry value set', f => `Registry value set: ${f.TargetObject} = ${one(f.Details)} by ${f.Image}`], 14: ['Registry renamed', f => `Registry object renamed: ${f.TargetObject} to ${f.NewName} by ${f.Image}`],
    15: ['File stream', f => `File stream created: ${f.TargetFilename} by ${f.Image}`], 22: ['DNS query', f => `DNS query: ${f.QueryName} by ${f.Image}, answer ${one(f.QueryResults) || 'none'}`],
    23: ['File deleted', f => `File deleted: ${f.TargetFilename} by ${f.Image}`], 26: ['File deleted', f => `File deleted: ${f.TargetFilename} by ${f.Image}`],
  },
}

/** `{ kind, text }` of an event; events without a sentence show their provider, id and first fields. */
export function describeEvent(cells, fields) {
  const known = TABLE[cells.Provider]?.[cells.EventID]
  if (known) return { kind: known[0], text: known[1](new Proxy(fields, { get: (target, key) => Object.hasOwn(target, key) ? target[key] : ABSENT })) }
  const shown = Object.entries(fields).filter(([, value]) => has(value)).slice(0, 6).map(([key, value]) => `${key}=${one(value, 80)}`).join(', ')
  return { kind: `Event ${cells.EventID || '?'}`, text: `${cells.Provider || 'Unknown provider'} event ${cells.EventID || '?'}${shown ? `: ${shown}` : ''}` }
}
