// Every literal message the app passes to t() must exist in every locale file (CONTRACTS §38): a missing
// key silently shows English at /id, /es, /ja, /ru and /zh-cn addresses.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { unescapeLiteral as unescape } from '../../vite-locales.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const srcDir = path.resolve(here, '..')
const localesDir = path.join(here, 'locales')

// t('…'), t("…") or t(`…`) whose first argument is a single literal.
const CALL = /\bt\(\s*(['"`])((?:\\.|(?!\1)[^\\])*?)\1\s*[,)]/g
function literalMessages(dir) {
  const messages = new Map()
  const walk = current => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) { if (entry.name !== 'locales') walk(full); continue }
      if (!/\.jsx?$/.test(entry.name) || /\.test\.jsx?$/.test(entry.name)) continue
      for (const [, quote, raw] of fs.readFileSync(full, 'utf8').matchAll(CALL)) {
        if (quote === '`' && raw.includes('${')) continue
        const message = unescape(raw).trim()
        if (!message) continue
        if (!messages.has(message)) messages.set(message, path.relative(dir, full))
      }
    }
  }
  walk(dir)
  return messages
}

describe('source messages', () => {
  it('reads escaped literals the way JavaScript does', () => {
    expect(unescape(String.raw`Cohen\'s kappa \"κ\" \u00e9 \x41\\n`)).toBe('Cohen\'s kappa "κ" é A\\n')
  })

  it('has a translation entry for every literal t() message in every locale file', () => {
    const messages = literalMessages(srcDir)
    expect(messages.size).toBeGreaterThan(2000)
    for (const file of fs.readdirSync(localesDir).filter(name => name.endsWith('.json'))) {
      const dictionary = JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'))
      const missing = [...messages].filter(([message]) => !Object.hasOwn(dictionary, message)).map(([message, where]) => `${where}: ${message}`)
      expect(missing, file).toEqual([])
    }
  })
})
