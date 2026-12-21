// Canonical JSON in the style of RFC 8785 (JCS): object keys sorted by UTF-16 code units at every
// level, arrays kept in order, no whitespace, and strings and numbers written exactly as
// JSON.stringify writes them. The input is a parsed JSON value, so it cannot contain NaN or Infinity.
function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(item => canonicalJson(item)).join(',') + ']'
  const keys = Object.keys(value).sort() // the default sort compares UTF-16 code units
  return '{' + keys.map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}'
}
