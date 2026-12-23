import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { coreDictionary, localeChunkName, localeCorePlugin, sourceLiterals } from './vite-locales.js'
import { routeMetadataStrings } from './vite-prerender.js'
import { LOCALES } from './localeRoutes.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const contentDir = path.resolve(here, '../content')
const localesDir = path.join(here, 'src/i18n/locales')
const readLocale = locale => JSON.parse(fs.readFileSync(path.join(localesDir, `${locale}.json`), 'utf8'))
const otherLocales = LOCALES.filter(locale => locale !== 'en')

describe('core dictionaries', () => {
  it('collects string literals from source files, not from tests or locale files', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vq-locales-'))
    try {
      fs.mkdirSync(path.join(dir, 'ui'))
      fs.mkdirSync(path.join(dir, 'locales'))
      fs.writeFileSync(path.join(dir, 'ui/Panel.jsx'), "const a = t('  Save  ')\nconst b = t(\"Run example\")\nconst c = `Next step`\nconst d = t('Alice\\'s key')\n")
      fs.writeFileSync(path.join(dir, 'ui/Panel.test.jsx'), "t('Only in a test')\n")
      fs.writeFileSync(path.join(dir, 'locales/x.js'), "'Only in a locale folder'\n")
      expect([...sourceLiterals(dir)].sort()).toEqual(["Alice's key", 'Next step', 'Run example', 'Save'])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('keeps only the listed keys, in file order', () => {
    expect(coreDictionary({ b: 'B', a: 'A', c: 'C' }, new Set(['a', 'b']))).toEqual({ b: 'B', a: 'A' })
    expect(Object.keys(coreDictionary({ b: 'B', a: 'A' }, new Set(['a', 'b'])))).toEqual(['b', 'a'])
  })

  it('serves <locale>.json?core as JSON and ignores everything else', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vq-locales-'))
    try {
      fs.mkdirSync(path.join(dir, 'src/locales'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'src/App.jsx'), "t('Save')\n")
      const file = path.join(dir, 'src/locales/es.json')
      fs.writeFileSync(file, JSON.stringify({ Save: 'Guardar', 'Long course text': 'Texto', 'Page title': 'Título' }))
      const plugin = localeCorePlugin({ srcDir: path.join(dir, 'src'), extraKeys: () => ['Page title'] })
      const context = { addWatchFile: () => {} }
      expect(JSON.parse(plugin.load.call(context, `${file}?core`))).toEqual({ Save: 'Guardar', 'Page title': 'Título' })
      expect(plugin.load.call(context, file)).toBeNull()
      expect(plugin.load.call(context, `${file}?raw`)).toBeNull()
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('names locale chunks predictably for the payload budget check', () => {
    expect(localeChunkName('/x/frontend/src/i18n/locales/zh-CN.json?core')).toBe('locale-core-zh-CN')
    expect(localeChunkName('/x/frontend/src/i18n/locales/ru.json')).toBe('locale-ru')
    expect(localeChunkName('/x/frontend/src/content/levels.json')).toBeUndefined()
  })

  it('keeps every core chunk small enough for a first visit within the payload budget', () => {
    const keys = new Set([...sourceLiterals(path.join(here, 'src')), ...routeMetadataStrings(contentDir)])
    for (const locale of otherLocales) {
      const core = coreDictionary(readLocale(locale), keys)
      const gzipped = zlib.gzipSync(JSON.stringify(core)).length
      // The initial bundle is ~410 kB of the 1,500 kB budget (scripts/check.sh); leave plenty of room.
      expect(gzipped, locale).toBeLessThan(400 * 1024)
    }
  })
})

describe('page metadata translations', () => {
  // Prerendered pages in every language (vite-prerender.js) take their title and description from the
  // locale files; an untranslated one would serve English metadata at a /ja/… address.
  it('translates every page title segment and description in every locale', () => {
    const strings = [...routeMetadataStrings(contentDir)]
    for (const locale of otherLocales) {
      const dictionary = readLocale(locale)
      expect(strings.filter(text => !dictionary[text]), locale).toEqual([])
    }
  })
})
