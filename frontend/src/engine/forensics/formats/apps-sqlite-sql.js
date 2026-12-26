/**
 * Column layout from the `CREATE TABLE` text that SQLite keeps in its schema table. Only what reading needs is parsed:
 * names, declared types, the rowid alias, WITHOUT ROWID order, generated columns and defaults. No SQL is executed.
 */
import { FormatError, unhex } from '../bytes.js'

const TOKEN = /(\s+|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|"((?:[^"]|"")*)"|`((?:[^`]|``)*)`|\[([^\]]*)\]|[xX]'([0-9a-fA-F]*)'|'((?:[^']|'')*)'|(0[xX][0-9a-fA-F]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)|([\p{L}_\u0080-\uffff][\p{L}\p{N}_$\u0080-\uffff]*)|([\s\S])/gu

function tokenize(sql) {
  const tokens = []
  for (const [, space, double, tick, bracket, blob, string, number, word, mark] of String(sql).matchAll(TOKEN)) {
    if (space !== undefined) continue
    if (double !== undefined) tokens.push({ kind: 'quoted', value: double.replaceAll('""', '"'), key: '' })
    else if (tick !== undefined) tokens.push({ kind: 'quoted', value: tick.replaceAll('``', '`'), key: '' })
    else if (bracket !== undefined) tokens.push({ kind: 'quoted', value: bracket, key: '' })
    else if (blob !== undefined) tokens.push({ kind: 'blob', value: blob, key: '' })
    else if (string !== undefined) tokens.push({ kind: 'string', value: string.replaceAll("''", "'"), key: '' })
    else if (number !== undefined) tokens.push({ kind: 'number', value: number, key: '' })
    else if (word !== undefined) tokens.push({ kind: 'word', value: word, key: word.toUpperCase() })
    else tokens.push({ kind: 'mark', value: mark, key: mark })
  }
  return tokens
}

/** Type affinity, decided by the declared type exactly as SQLite does (fileformat and datatype3 documentation). */
function affinityOf(type) {
  const name = type.toUpperCase()
  if (name.includes('INT')) return 'integer'
  if (/CHAR|CLOB|TEXT/.test(name)) return 'text'
  if (name === '' || name.includes('BLOB')) return 'blob'
  if (/REAL|FLOA|DOUB/.test(name)) return 'real'
  return 'numeric'
}

/** Index of the bracket that closes the one at `open`. */
function closing(tokens, open) {
  let depth = 0
  for (let i = open; i < tokens.length; i++) {
    if (tokens[i].key === '(') depth++
    else if (tokens[i].key === ')' && --depth === 0) return i
  }
  throw new FormatError('CREATE TABLE text has an open bracket')
}
function split(tokens) {
  const parts = [[]]
  let depth = 0
  for (const token of tokens) {
    if (token.key === '(') depth++
    else if (token.key === ')') depth--
    if (token.key === ',' && depth === 0) parts.push([])
    else parts.at(-1).push(token)
  }
  return parts.filter(part => part.length)
}

const COLUMN_CONSTRAINT = new Set(['CONSTRAINT', 'PRIMARY', 'NOT', 'NULL', 'UNIQUE', 'CHECK', 'DEFAULT', 'COLLATE', 'REFERENCES', 'GENERATED', 'AS'])
const TABLE_CONSTRAINT = new Set(['CONSTRAINT', 'PRIMARY', 'UNIQUE', 'CHECK', 'FOREIGN'])
const isName = token => token && (token.kind === 'word' || token.kind === 'quoted' || token.kind === 'string')

/** A literal default as `{ value, type }`; null for expressions, which SQLite evaluates and this reader does not. */
function literal(tokens, at) {
  const sign = tokens[at]?.key === '-' ? -1 : 1
  const token = tokens[tokens[at]?.key === '-' || tokens[at]?.key === '+' ? at + 1 : at]
  if (!token) return null
  if (token.kind === 'number') {
    if (/^0x/i.test(token.value) || /^\d+$/.test(token.value)) {
      const value = BigInt.asIntN(64, BigInt(token.value)) * BigInt(sign)
      return { value: Number.isSafeInteger(Number(value)) ? Number(value) : value, type: 'integer' }
    }
    return { value: Number(token.value) * sign, type: 'real' }
  }
  if (token.kind === 'string' || token.kind === 'quoted') return { value: token.value, type: 'text' }
  if (token.kind === 'blob') return token.value.length % 2 ? null : { value: unhex(token.value), type: 'blob' }
  if (token.key === 'TRUE' || token.key === 'FALSE') return { value: token.key === 'TRUE' ? 1 : 0, type: 'integer' }
  return token.key === 'NULL' ? { value: null, type: 'null' } : null
}

/** What the column's affinity does to a default before SQLite returns it. */
function withAffinity(literalValue, affinity) {
  if (!literalValue) return null
  const { value, type } = literalValue, numeric = type === 'text' && /^\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\s*$/.test(value)
  if (affinity === 'text' && (type === 'integer' || type === 'real')) return { value: type === 'real' && Number.isInteger(value) ? value.toFixed(1) : String(value), type: 'text' }
  if (affinity === 'real' && (type === 'integer' || numeric)) return { value: Number(value), type: 'real' }
  if ((affinity === 'integer' || affinity === 'numeric') && (numeric || type === 'real')) { const number = Number(value); return Number.isInteger(number) ? { value: number, type: 'integer' } : { value: number, type: 'real' } }
  return literalValue
}

function parseColumn(tokens) {
  const column = { name: tokens[0].value, type: '', notNull: false, primaryKey: false, descending: false, generated: null, hasDefault: false, default: null }
  let at = 1
  const words = []
  while (isName(tokens[at]) && !(tokens[at].kind === 'word' && COLUMN_CONSTRAINT.has(tokens[at].key))) words.push(tokens[at++].value)
  if (words.length && tokens[at]?.key === '(') { const end = closing(tokens, at); words.push(`(${tokens.slice(at + 1, end).map(token => token.value).join('')})`); at = end + 1 }
  column.type = words.join(' ').replace(' (', '(')
  while (at < tokens.length) {
    const { key } = tokens[at]
    if (key === '(') { at = closing(tokens, at) + 1; continue }
    if (key === 'PRIMARY') { column.primaryKey = true; column.descending = tokens[at + 2]?.key === 'DESC' }
    else if (key === 'NOT' && tokens[at + 1]?.key === 'NULL') { column.notNull = true; at++ }
    else if (key === 'DEFAULT') {
      column.hasDefault = true
      column.default = tokens[at + 1]?.key === '(' ? null : literal(tokens, at + 1)
      if (tokens[at + 1]?.key !== '(') at += tokens[at + 1]?.key === '-' || tokens[at + 1]?.key === '+' ? 2 : 1
    } else if (key === 'AS' && tokens[at + 1]?.key === '(') { at = closing(tokens, at + 1); column.generated = tokens[at + 1]?.key === 'STORED' ? 'stored' : 'virtual' }
    else if (key === 'COLLATE' || key === 'CONSTRAINT' || key === 'REFERENCES') at++
    at++
  }
  column.affinity = affinityOf(column.type)
  column.default = withAffinity(column.default, column.affinity)
  return column
}

/**
 * `{ name, columns, withoutRowid, strict, primaryKey, alias }`. Columns come in declaration order; `slot` is the position
 * of a column inside the stored record, or -1 when the value is not stored (virtual generated columns). `alias` is the
 * index of the INTEGER PRIMARY KEY column, whose value is the rowid and is stored as NULL.
 */
export function parseTable(sql) {
  const tokens = tokenize(sql)
  let at = tokens.findIndex(token => token.key === 'TABLE')
  if (tokens[0]?.key !== 'CREATE' || at < 0) throw new FormatError('Not a CREATE TABLE statement')
  if (tokens[at + 1]?.key === 'IF') at += 3
  if (tokens[at + 2]?.key === '.') at += 2
  const name = tokens[at + 1]?.value, open = at + 2
  if (!isName(tokens[at + 1]) || tokens[open]?.key !== '(') throw new FormatError('CREATE TABLE text has no column list')
  const end = closing(tokens, open), options = tokens.slice(end + 1).map(token => token.key).join(' ')
  const columns = [], withoutRowid = /\bWITHOUT ROWID\b/.test(options)
  let primaryKey = null
  for (const part of split(tokens.slice(open + 1, end))) {
    if (part[0].kind === 'word' && TABLE_CONSTRAINT.has(part[0].key)) {
      const key = part.findIndex((token, i) => token.key === 'PRIMARY' && part[i + 1]?.key === 'KEY')
      if (key >= 0 && part[key + 2]?.key === '(') primaryKey = split(part.slice(key + 3, closing(part, key + 2))).map(item => item[0].value)
    } else if (isName(part[0])) columns.push(parseColumn(part))
    else throw new FormatError('CREATE TABLE text has a column without a name')
  }
  if (!columns.length) throw new FormatError('CREATE TABLE text has no columns')
  const find = label => columns.findIndex(column => column.name.toLowerCase() === String(label).toLowerCase())
  const inline = columns.findIndex(column => column.primaryKey), keys = [...new Set((primaryKey ?? (inline >= 0 ? [columns[inline].name] : [])).map(find))].filter(index => index >= 0)
  // `INTEGER PRIMARY KEY DESC` written at the column is not an alias (a documented SQLite quirk); a table constraint is.
  const alias = !withoutRowid && keys.length === 1 && /^integer$/i.test(columns[keys[0]].type) && !(primaryKey === null && columns[keys[0]].descending) ? keys[0] : -1
  for (const index of keys) columns[index].primaryKey = true
  const stored = columns.map((column, index) => index).filter(index => columns[index].generated !== 'virtual')
  const order = withoutRowid ? [...keys, ...stored.filter(index => !keys.includes(index))] : stored
  columns.forEach((column, index) => { column.slot = order.indexOf(index); column.alias = index === alias })
  return { name, columns, withoutRowid, strict: /\bSTRICT\b/.test(options), primaryKey: keys, alias }
}
