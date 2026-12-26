/**
 * Evidence references (docs/DIGITAL_FORENSICS.md §5): `EV-001:/p2:/Users/ana/notes.txt#frame/12`.
 * `:/` enters a container; `#` names a record, a line, or a filesystem entry by metadata address.
 */
const ID = /^((?:EV|DV)-\d{3})(.*)$/s

export function parseRef(ref) {
  const match = ID.exec(String(ref ?? '').trim())
  if (!match) return null
  const rest = match[2]
  if (rest && !rest.startsWith(':/') && !rest.startsWith('#')) return null
  const steps = []
  let record = null
  if (rest.startsWith('#')) record = rest.slice(1)
  else if (rest) {
    for (const part of rest.slice(1).split(/:(?=\/)/)) steps.push(part)
    const last = steps.length - 1, hash = steps[last].lastIndexOf('#')
    if (hash > 0) { record = steps[last].slice(hash + 1); steps[last] = steps[last].slice(0, hash) }
  }
  if (record === '' || steps.some(step => step === '')) return null
  // A bare number or `n-seq` after a path is a metadata address and belongs to the entry, not to a record in it.
  const entry = record !== null && steps.length && /^\d+(-\d+)*$/.test(record) ? record : null
  return { evidence: match[1], steps, record: entry ? null : record, entry }
}

export function formatRef({ evidence, steps = [], record = null, entry = null }) {
  return `${evidence}${steps.map(step => `:${step.startsWith('/') ? step : `/${step}`}`).join('')}${entry !== null ? `#${entry}` : ''}${record !== null ? `#${record}` : ''}`
}
export const evidenceOf = ref => parseRef(ref)?.evidence ?? null
/** The file or evidence item a record belongs to: `EV-005#frame/3` gives `EV-005`. */
export function containerOf(ref) {
  const parsed = parseRef(ref)
  return parsed ? formatRef({ ...parsed, record: null }) : null
}
export const childRef = (ref, path, entry = null) => `${ref}:${path.startsWith('/') ? path : `/${path}`}${entry !== null ? `#${entry}` : ''}`
export const recordRef = (ref, record) => `${ref}#${record}`
export const sameRef = (a, b) => { const x = parseRef(a), y = parseRef(b); return Boolean(x && y) && formatRef(x) === formatRef(y) }
/**
 * Where a reference comes from. Extracted, carved and merged files have ids of their own (`DV-001`), and `origins` names their
 * parents: `DV-001:/a.txt#L4` is also line 4 of `/a.txt` in the parent, and it points at the parent itself.
 */
export function sourcesOf(ref, origins = {}) {
  const out = [ref]
  for (let at = 0; at < out.length && out.length < 16; at++) {
    const parsed = parseRef(out[at]), parent = parsed && origins?.[parsed.evidence]?.parent
    if (!parent) continue
    const rest = String(out[at]).trim().slice(parsed.evidence.length)
    for (const next of rest ? [`${parent}${rest}`, parent] : [parent]) if (parseRef(next) && !out.includes(next)) out.push(next)
  }
  return out
}
/** True when `ref` is `target`, or a record or child inside it. */
export function within(ref, target) {
  const a = parseRef(ref), b = parseRef(target)
  if (!a || !b || a.evidence !== b.evidence) return false
  const x = formatRef(a), y = formatRef(b)
  return x === y || x.startsWith(`${y}:/`) || x.startsWith(`${y}#`) || (b.steps.length > 0 && b.record === null && b.entry === null && x.startsWith(`${y}/`))
}
