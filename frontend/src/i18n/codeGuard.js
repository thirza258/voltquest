/**
 * Code must survive translation. The locale files in `locales/` are largely machine translated, and a
 * translator that turns `float` into "mengambang" or `__device__` into "__dispositivo__" breaks the code a
 * learner copies. `codeDamage(source, translated)` names what a translation changed; `i18n.test.jsx` holds
 * every locale file to an empty list, so a regenerated file cannot ship damaged code.
 *
 * Rules:
 * - A source without spaces that looks like code (identifiers with `_`, `::`, `->`, calls, member access,
 *   operators, paths, generics, tuples) is never translated.
 * - Code tokens inside a sentence (calls `f(`, member access `a.b`, `snake_case`, `camelCase` and tag names
 *   such as `RectangleLabels`, `A::B`, `#include`, back-quoted spans) must appear unchanged in the translation.
 * - In a code statement (two calls ended by `;`, braces with `;`, or a leading declaration such as
 *   `DHT dht(…);`), language keywords keep their count.
 */

const ABBREVIATIONS = new Set(['e.g', 'i.e', 'etc', 'vs', 'a.m', 'p.m'])

const TOKEN_PATTERNS = [
  /`[^`]+`/g, // back-quoted code
  /#\s?(?:include|define|pragma|ifdef|ifndef|endif)\b[^\s]*/g,
  /[A-Za-z_][\w]*(?:::[A-Za-z_~][\w]*)+/g, // A::B
  /[A-Za-z_][\w]*->[A-Za-z_][\w]*/g, // a->b
  /\.?[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)+\(?/g, // a.b, a.b.c(, .detach(
  /[A-Za-z_][\w]*\((?!s\))/g, // f( — not the plural in node(s)
  /\b\w*_\w*\b/g, // snake_case, __device__, NEO_GRB
  /\b[A-Za-z]*[a-z][A-Z][A-Za-z0-9]*\b/g, // camelCase and tag names: toName, RectangleLabels, JavaScript
]

const KEYWORDS = ['if', 'else', 'for', 'while', 'do', 'return', 'float', 'int', 'void', 'char', 'bool', 'double',
  'long', 'short', 'unsigned', 'const', 'static', 'struct', 'class', 'def', 'import', 'from', 'true', 'false',
  'null', 'None', 'True', 'False', 'self', 'this', 'new', 'delete', 'auto', 'break', 'continue', 'switch', 'case',
  'uint8_t', 'uint16_t', 'uint32_t', 'int32_t', 'size_t', 'String', 'byte', 'let', 'var', 'function', 'lambda']
const KEYWORD_RE = new RegExp(`\\b(?:${KEYWORDS.join('|')})\\b`, 'g')
// `DHT dht(PIN, DHT22);`, `Adafruit_BME280 bme;`, `float t = 1;` — a type-like word, a name, then `;`, `=` or `(`.
const DECLARATION = /^\s*(?:[A-Z][A-Z0-9_]*|[A-Za-z]*_\w*|[a-z]+[A-Z]\w*|int|float|long|double|char|bool|byte|void|auto|const|unsigned|String|u?int\d+_t|size_t)\s+[A-Za-z_]\w*\s*[;=(]/

const CODE_WORD = /[_=<>[\]{};\\|]|::|->|^\.{0,2}\/|\/.*\/|[A-Za-z_]\w*\.[A-Za-z_]|\w\((?!s\))|\(\)|^\(.*,.*\)$|^[.+\-*/%=!<>&|^~]+$/

function tokens(text) {
  const found = []
  for (const pattern of TOKEN_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const token = match[0]
      if (ABBREVIATIONS.has(token.toLowerCase().replace(/\.$/, ''))) continue
      if (/^_+$/.test(token) || !/[A-Za-z]/.test(token)) continue
      found.push(token)
    }
  }
  return found
}

function isStatement(text) {
  // A call ended by `;`, or a braced block containing `;`: prose with a semicolon or an equation is not code.
  // `{name}` is an interpolation placeholder, not a brace.
  const code = text.replace(/\{\w+\}/g, '')
  // Prose that mentions code (five plain words in a row) keeps its own keywords free to translate.
  if (/(?:^|[\s(])(?:[A-Za-z]+,?\s+){4}[A-Za-z]+\b/.test(code)) return false
  if (/[{}]/.test(code) && /;/.test(code)) return true
  if ((code.match(/\w\([^()]*(?:\([^()]*\)[^()]*)*\)\s*;/g) ?? []).length >= 2) return true
  return DECLARATION.test(code) && /;/.test(code)
}

function keywordCounts(text) {
  const counts = {}
  for (const match of text.matchAll(KEYWORD_RE)) counts[match[0]] = (counts[match[0]] ?? 0) + 1
  return counts
}

/** Why `translated` damages code in `source`; an empty list when it does not. */
export function codeDamage(source, translated) {
  if (typeof translated !== 'string' || translated === source) return []
  const problems = []
  if (!/\s/.test(source.trim()) && CODE_WORD.test(source.trim())) problems.push('code is translated')
  for (const token of tokens(source)) {
    if (translated.includes(token) || translated.replace(/-/g, '').includes(token)) continue // WiFi → Wi-Fi
    // Languages without plurals write `StatefulSet` for `StatefulSets`; the name itself survives.
    if (/[a-z][A-Z]/.test(token) && token.endsWith('s') && translated.includes(token.slice(0, -1))) continue
    problems.push(`changes ${token}`)
  }
  if (isStatement(source)) {
    const before = keywordCounts(source)
    const after = keywordCounts(translated)
    for (const [word, count] of Object.entries(before)) if ((after[word] ?? 0) !== count) problems.push(`changes keyword ${word}`)
  }
  return [...new Set(problems)]
}
