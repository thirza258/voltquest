// Lists the texts of the academy pages that have no translation yet, as "file | text".
//   node docs/forensics-handoff/tools/list_ui_strings.mjs          counts
//   node docs/forensics-handoff/tools/list_ui_strings.mjs called   texts inside t('...')
//   node docs/forensics-handoff/tools/list_ui_strings.mjs other    other texts with a capital letter: check by eye whether a page shows them
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { unescapeLiteral } from '../../../frontend/vite-locales.js'
const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../frontend/src'), pages = path.join(source, 'features/forensics')
const known = JSON.parse(fs.readFileSync(path.join(source, 'i18n/locales/id.json'), 'utf8')), files = []
const walk = folder => { for (const entry of fs.readdirSync(folder, { withFileTypes: true })) { const file = path.join(folder, entry.name); if (entry.isDirectory()) walk(file); else if (/\.jsx?$/.test(entry.name) && !/\.test\./.test(entry.name)) files.push(file) } }
walk(pages)
const CALL = /\bt\(\s*(['"`])((?:\\.|(?!\1)[^\\])*?)\1\s*[,)]/g, LITERAL = /(['"`])((?:\\.|(?!\1)[^\\\n])*?)\1/g, called = new Map(), other = new Map()
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8'), name = path.relative(pages, file)
  const take = (pattern, map, keep) => { for (const [, quote, raw] of text.matchAll(pattern)) { if (quote === '`' && raw.includes('${')) continue; const value = unescapeLiteral(raw).trim(); if (value && keep(value) && !map.has(value)) map.set(value, name) } }
  take(CALL, called, () => true); take(LITERAL, other, value => /^[A-Z]/.test(value))
}
for (const key of called.keys()) other.delete(key)
const missing = map => [...map].filter(([text]) => !Object.hasOwn(known, text)), mode = process.argv[2]
if (!mode) console.log(`${files.length} files; in t(): ${called.size}, not translated ${missing(called).length}; other texts with a capital letter: ${other.size}, not translated ${missing(other).length}`)
for (const [text, file] of mode === 'called' ? missing(called) : mode === 'other' ? missing(other) : []) console.log(`${file} | ${text}`)
