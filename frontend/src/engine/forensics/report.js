/** Report, evidence manifest and custody exports. Evidence, derived artifacts, notes and findings stay in separate sections. */
import { inZone } from './time.js'

const cell = value => String(value ?? '').replaceAll('|', '\\|').replace(/\s*\n\s*/g, ' ')
const table = (header, rows) => [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`, ...rows.map(row => `| ${row.map(cell).join(' | ')} |`)].join('\n')
export const TRAINING_NOTICE = 'Training exercise. The organisation, people and events are fictional and the evidence is synthetic.'

/** Manifest rows for export: hashes come from verification results, not from the case description. */
export function evidenceManifest(manifest, state, derived = []) {
  return {
    case: { id: manifest.id, title: manifest.title, version: manifest.version, synthetic: true, notice: TRAINING_NOTICE },
    original: manifest.evidence.map(item => ({ id: item.id, name: item.name, type: item.type, source: item.source, device: item.device ?? '', acquisition: item.acquisition, size: item.size, recordedSha256: item.recordedSha256 ?? item.sha256, before: state.verifications[item.id]?.before ?? null, after: state.verifications[item.id]?.after ?? null, workingCopy: Boolean(state.copies[item.id]), integrityStatement: state.integrityStatement[item.id] ?? 'not stated', mismatchNote: state.mismatchNotes[item.id] ?? '' })),
    derived,
  }
}

/** Every heading and label of the export. The interface translates them; without a translator they stay English. */
export const REPORT_TEXT = {
  case: 'Case: {id} (version {version})', investigator: 'Investigator: {name}', none: 'None recorded.', unwritten: 'Not written.',
  register: 'Evidence register', id: 'ID', item: 'Item', source: 'Source', recorded: 'Recorded SHA-256', before: 'Before analysis', after: 'After analysis', stated: 'Stated integrity',
  match: 'match', mismatch: 'MISMATCH {hash}', unverified: 'not verified', exceptions: 'Integrity exceptions',
  derived: 'Derived artifacts', name: 'Name', parent: 'Taken from', method: 'Method',
  clocks: 'Clock settings', evidence: 'Evidence', offset: 'Offset from UTC', ahead: 'Clock ahead by (seconds)', basis: 'Basis', minutes: '{count} min',
  timeline: 'Timeline', local: 'Local time', event: 'Event', reference: 'Reference', zone: 'zone unknown',
  statements: 'Assessed statements', noConfidence: 'no confidence stated', nothing: 'none', limitation: 'Limitation',
  findings: 'Findings', classification: 'Classification', confidence: 'Confidence', answers: 'Technical answers', question: 'Question', answer: 'Answer', notes: 'Investigation notes',
  custody: 'Chain of custody', time: 'Time', action: 'Action', from: 'From', to: 'To', by: 'By', purpose: 'Purpose', entry: 'Entry hash',
  score: 'Self-study score', scored: '{total}/100 (pass mark {mark}). Scored in the browser from structured answers.', criterion: 'Criterion', points: 'Points',
  origin: 'Produced with the VoltQuest teaching workbench. This is not output of an accredited laboratory or a validated forensic tool.',
}
const fill = (text, values = {}) => String(text).replace(/\{(\w+)\}/g, (match, key) => Object.hasOwn(values, key) ? String(values[key]) : match)
const same = text => text

/** The complete report as Markdown. `t` translates interface text, `tc` the content of the case. */
export function reportMarkdown(manifest, state, { derived = [], result = null, offsetMinutes = 0, investigator = '', t = fill, tc = same } = {}) {
  const evidence = evidenceManifest(manifest, state, derived), out = [], w = (key, values) => t(REPORT_TEXT[key], values)
  const section = (title, body) => out.push(`## ${title}\n\n${body || `_${w('unwritten')}_`}`)
  const rows = (header, body) => body.length ? table(header.map(key => key === '#' || key === 'UTC' || key === 'SHA-256' ? key : w(key)), body) : `_${w('none')}_`
  const checked = value => !value ? w('unverified') : value.match ? w('match') : w('mismatch', { hash: value.sha256 })
  out.push(`# ${tc(manifest.title)}\n\n${t(TRAINING_NOTICE)}\n\n${w('case', { id: manifest.id, version: manifest.version })}${investigator ? `  \n${w('investigator', { name: cell(investigator) })}` : ''}`)
  for (const item of manifest.reportSections) section(tc(item.title), String(state.report[item.id] ?? '').trim())
  section(w('register'), rows(['id', 'item', 'source', 'recorded', 'before', 'after', 'stated'], evidence.original.map(item => [item.id, item.name, tc(item.source), item.recordedSha256, checked(item.before), checked(item.after), t(item.integrityStatement)])))
  const mismatches = evidence.original.filter(item => item.mismatchNote)
  if (mismatches.length) section(w('exceptions'), mismatches.map(item => `- **${item.id}**: ${item.mismatchNote}`).join('\n'))
  section(w('derived'), rows(['id', 'name', 'parent', 'method', 'SHA-256'], derived.map(item => [item.id, item.name, item.parent, t(item.method), item.sha256])))
  section(w('clocks'), rows(['evidence', 'offset', 'ahead', 'basis'], Object.entries(state.clocks).map(([id, clock]) => [id, w('minutes', { count: clock.offsetMinutes }), clock.skewSeconds ?? 0, clock.note ?? ''])))
  section(w('timeline'), rows(['UTC', 'local', 'event', 'reference'], state.timeline.map(event => [event.ms === null ? w('zone') : inZone(event.ms, 0), event.ms === null ? '' : inZone(event.ms, offsetMinutes), event.text, event.ref])))
  section(w('statements'), manifest.claims.flatMap(claim => { const given = state.claims[claim.id]; return given?.classification ? [`- **${t(given.classification)}** (${given.confidence ? t(given.confidence) : w('noConfidence')}): ${tc(claim.text)}  \n  ${w('evidence')}: ${(given.refs ?? []).join(', ') || w('nothing')}${given.limitation ? `  \n  ${w('limitation')}: ${given.limitation}` : ''}`] : [] }).join('\n') || `_${w('none')}_`)
  section(w('findings'), state.findings.map(item => `### ${item.title}\n\n${item.description}\n\n- ${w('classification')}: ${t(item.classification)}\n- ${w('confidence')}: ${t(item.confidence)}\n- ${w('evidence')}: ${item.evidenceReferences.join(', ') || w('nothing')}\n- ${w('method')}: ${item.methodology}\n${(item.limitations ?? []).map(text => `- ${w('limitation')}: ${text}`).join('\n')}`).join('\n\n') || `_${w('none')}_`)
  section(w('answers'), rows(['question', 'answer'], manifest.tasks.filter(task => task.kind !== 'action').map(task => [tc(task.prompt), task.kind === 'choice' ? tc(task.options.find(option => option.id === state.answers[task.id])?.text ?? '') : state.answers[task.id] ?? ''])))
  section(w('notes'), state.notes.map(note => `- (${t(note.kind)}) ${note.text}${note.ref ? ` [${note.ref}]` : ''}`).join('\n') || `_${w('none')}_`)
  section(w('custody'), rows(['#', 'time', 'action', 'item', 'from', 'to', 'by', 'purpose', 'entry'], state.custody.map(entry => [entry.seq, entry.time, t(entry.action), entry.item, entry.from, entry.to, entry.by, entry.purpose, entry.hash.slice(0, 16)])))
  if (result) {
    const said = ({ text, values }) => t(text, Object.fromEntries(Object.entries(values).map(([key, value]) => [key, typeof value === 'string' ? tc(value) : value])))
    section(w('score'), `${w('scored', { total: result.total, mark: result.passMark })}\n\n${rows(['criterion', 'points'], result.criteria.map(item => [t(item.label), `${item.earned} / ${item.weight}`]))}${result.penalties.length ? `\n\n${result.penalties.map(item => `- −${item.points}: ${said(item)}`).join('\n')}` : ''}`)
  }
  out.push(`---\n\n${w('origin')}`)
  return `${out.join('\n\n')}\n`
}
