// Interface strings of the academy that reach t() through a variable: table labels, engine titles, result messages and content metadata.
// sourceStrings.test.js sees only literal t('…') calls, so a missing translation here would show English without any warning.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { unescapeLiteral } from '../../../vite-locales.js'
import { DECODERS } from '../../engine/forensics/decode.js'
import { CUSTODY_ACTIONS } from '../../engine/forensics/custody.js'
import { CLASSIFICATIONS, CLASSIFICATION_MEANING, CONFIDENCE, findingProblems } from '../../engine/forensics/findings.js'
import { LOG_TITLES } from '../../engine/forensics/records.js'
import { REPORT_TEXT, TRAINING_NOTICE } from '../../engine/forensics/report.js'
import { SCORE_TEXT, WEIGHTS } from '../../engine/forensics/score.js'
import { ACADEMY_TITLE, COMPETENCIES, CORRECTNESS, COURSES, DISCLAIMER, DOMAINS, EXERCISES, LEVELS, LIBRARY, MODE_LABELS, PATHS, SYSTEM_LABELS, TIERS, TOOLS } from './content.js'
import { SHEET_TEXT } from './sheet.js'
import { CASE_INDEX } from './lab/packs.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const localesDir = path.resolve(here, '../../i18n/locales')
const engineDir = path.resolve(here, '../../engine/forensics')

function sources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? sources(path.join(dir, entry.name)) : /\.jsx?$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path.join(dir, entry.name)] : [])
}
// Capitalised literals that are not words for a reader: key names, header and field names, standards, products, examples, class names.
const NOT_TEXT = /^(?:[A-Z0-9_+./#:;-]+|Alt\+.*|Key[A-Z]|Digit\d|Arrow\w+|Enter|Escape|Tab|Shift|Slash|Bracket(?:Left|Right)|EV-\d{3}.*|UTC[+-].*|[A-Z][a-z]+Source|XMLHttpRequest|Web\w+|\w*Worker|BroadcastChannel|(?:Reply|In-Reply)-To|Return-Path|Message-ID|Cc|X-[\w-]+.*|Volatility 3|Organization|Course\w*|PostalAddress|VoltQuest)$/
const LITERAL = /(['"`])((?:\\.|(?!\1)[^\\\n])*?)\1/g

/** Every text a reader can meet, with the place it comes from. */
export function dynamicStrings() {
  const found = new Map()
  const add = (where, ...values) => { for (const value of values.flat(3)) if (typeof value === 'string' && value.trim() && !found.has(value.trim())) found.set(value.trim(), where) }
  for (const file of sources(here)) {
    if (path.basename(file) === 'seo.js' || path.basename(file) === 'structuredData.js') continue // page metadata: vite-locales.test.js
    for (const [, quote, raw] of fs.readFileSync(file, 'utf8').matchAll(LITERAL)) {
      const value = unescapeLiteral(raw).trim()
      if (/^[A-Z]/.test(value) && !(quote === '`' && raw.includes('${')) && !NOT_TEXT.test(value)) add(path.relative(here, file), value)
    }
  }
  for (const file of sources(engineDir)) for (const [, , value] of fs.readFileSync(file, 'utf8').matchAll(/\b(title|method): '([A-Z][^']+)'/g)) add(path.relative(engineDir, file), value)
  add('engine tables', DECODERS.map(item => item.label), CUSTODY_ACTIONS, CLASSIFICATIONS, CONFIDENCE, Object.values(CLASSIFICATION_MEANING), Object.values(LOG_TITLES), Object.values(REPORT_TEXT), TRAINING_NOTICE, Object.values(SCORE_TEXT), WEIGHTS.map(item => item.label), Object.values(SHEET_TEXT))
  add('findings', findingProblems({}), findingProblems({ classification: 'supported', evidenceReferences: ['?'] }))
  add('labels', Object.values(MODE_LABELS), Object.values(SYSTEM_LABELS))
  add('academy', ACADEMY_TITLE, DISCLAIMER, Object.values(CORRECTNESS), LIBRARY.map(item => item.use), TOOLS.map(item => item.use))
  for (const level of LEVELS) add(`level ${level.id}`, level.title, level.label, level.summary, level.outcome, level.completion)
  for (const domain of DOMAINS) add(`domain ${domain.id}`, domain.title, domain.summary)
  for (const tier of TIERS) add(`tier ${tier.id}`, tier.title, tier.requires)
  for (const item of COMPETENCIES) add(`competency ${item.id}`, item.title, item.description, item.criteria)
  for (const course of COURSES) add(`course ${course.id}`, course.title, course.summary)
  for (const item of CASE_INDEX) add(`case ${item.id}`, item.title, item.summary, (item.exercises ?? []).map(exercise => exercise.title))
  for (const item of PATHS) add(`path ${item.id}`, item.title, item.summary)
  for (const item of EXERCISES) add(`exercise ${item.id}`, item.title)
  return found
}

describe('strings that reach t() through a variable', () => {
  const strings = dynamicStrings()

  it('finds the labels of the interface and the metadata of the content', () => {
    expect(strings.size).toBeGreaterThan(500)
    for (const text of ['Evidence register', 'Unsupported conclusion: {label}', 'Digital Forensics Foundation', COURSES[0].title, 'Reverse bytes']) expect(strings.has(text), text).toBe(true)
  })

  it('has a translation entry for each of them in every locale file', () => {
    for (const file of fs.readdirSync(localesDir).filter(name => name.endsWith('.json'))) {
      const dictionary = JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'))
      expect([...strings].filter(([text]) => !Object.hasOwn(dictionary, text)).map(([text, where]) => `${where}: ${text}`), file).toEqual([])
    }
  })
})
