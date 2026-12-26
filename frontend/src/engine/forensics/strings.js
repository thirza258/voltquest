/** Printable ASCII and UTF-16LE string extraction with file offsets, plus indicator patterns. */
import { LIMITS } from './limits.js'

const visible = byte => (byte >= 0x20 && byte < 0x7f) || byte === 9

export function extractStrings(bytes, { min = 4, base = 0, limit = LIMITS.strings, wide = true } = {}) {
  const out = [], warnings = []
  let run = ''
  const push = (value, offset, encoding) => { if (value.length >= min && out.length < limit) out.push({ offset: base + offset, value, encoding }) }
  for (let i = 0; i <= bytes.length; i++) {
    if (i < bytes.length && visible(bytes[i])) { run += String.fromCharCode(bytes[i]); continue }
    push(run, i - run.length, 'ascii'); run = ''
  }
  if (wide) {
    for (let start = 0; start < 2; start++) {
      run = ''
      for (let i = start; i <= bytes.length; i += 2) {
        if (i + 1 < bytes.length && visible(bytes[i]) && bytes[i + 1] === 0) { run += String.fromCharCode(bytes[i]); continue }
        push(run, i - run.length * 2, 'utf-16le'); run = ''
      }
    }
  }
  if (out.length >= limit) warnings.push(`Only the first ${limit} strings are listed`)
  return { strings: out.sort((a, b) => a.offset - b.offset || a.encoding.localeCompare(b.encoding)), warnings }
}

export const INDICATORS = [
  ['url', /\bhttps?:\/\/[^\s"'<>\\]{4,200}/gi],
  ['ip', /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g],
  ['email', /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g],
  ['domain', /\b(?:[a-z0-9-]+\.)+(?:example|test|invalid|local)\b/gi],
  ['registry', /\b(?:HKLM|HKCU|HKEY_[A-Z_]+|Software)\\[^\s"']{4,200}/gi],
  ['path', /\b[A-Z]:\\[^\s"'<>|]{3,200}/g],
]
/** Indicators found in extracted strings: a lead to check, not a verdict. */
export function findIndicators(strings) {
  const seen = new Map()
  for (const { value, offset } of strings) {
    for (const [kind, pattern] of INDICATORS) {
      for (const match of value.matchAll(pattern)) {
        const key = `${kind}:${match[0].toLowerCase()}`
        if (!seen.has(key)) seen.set(key, { kind, value: match[0], offsets: [] })
        seen.get(key).offsets.push(offset + match.index)
      }
    }
  }
  return [...seen.values()]
}
