// Splits each locale file at build time so a first visit in another language stays small.
//
// `src/i18n/locales/<locale>.json` is the only source of translations (one flat file per locale). Importing
// it with `?core` (see src/i18n/index.jsx) returns just the strings the first paint needs: every string
// literal in the app's source (interface labels, buttons, headings, errors) plus every page title and
// description segment (vite-prerender.js `routeMetadataStrings`). That is about 4–5k of 25k entries and
// about 210–270 kB gzipped instead of 1.2–1.6 MB. The full file is loaded right after the first render; the
// provider re-renders when it arrives, so content strings (course text, tutorial steps) follow.
import fs from 'node:fs'
import path from 'node:path'

// A quoted string on one line: '…', "…" or `…` (template text, `${…}` included, is harmless).
const LITERAL = /(["'`])((?:(?!\1)[^\\\n]|\\.){1,400})\1/g

const ESCAPES = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' }

/** The string a JavaScript literal's source text stands for (`\'` → `'`, `\u00e9` → `é`, line continuations dropped). */
export function unescapeLiteral(raw) {
  return raw.replace(/\\(u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|\n|.)/g, (match, all, braced, hex4, hex2) => {
    if (braced) return String.fromCodePoint(parseInt(braced, 16))
    if (hex4 || hex2) return String.fromCharCode(parseInt(hex4 ?? hex2, 16))
    if (all === '\n') return ''
    return ESCAPES[all] ?? all
  })
}

/** Trimmed contents of every string literal in non-test `.js`/`.jsx` files under `srcDir` (locale files excluded). */
export function sourceLiterals(srcDir) {
  const found = new Set()
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== 'locales') walk(full)
      } else if (/\.jsx?$/.test(entry.name) && !/\.test\.jsx?$/.test(entry.name)) {
        for (const match of fs.readFileSync(full, 'utf8').matchAll(LITERAL)) {
          const text = unescapeLiteral(match[2]).trim()
          if (text) found.add(text)
        }
      }
    }
  }
  walk(srcDir)
  return found
}

/** Keeps the entries of `dictionary` whose key is in `keys`, in file order. */
export function coreDictionary(dictionary, keys) {
  return Object.fromEntries(Object.entries(dictionary).filter(([key]) => keys.has(key)))
}

const CORE_ID = /[\\/]locales[\\/][\w-]+\.json\?core$/

/**
 * Serves `<locale>.json?core`. The key set is computed once per build or dev-server start; in dev a
 * string added afterwards is simply in the full dictionary, which loads right after the first paint.
 * Returns JSON, so Vite's own JSON plugin still turns it into a module.
 */
export function localeCorePlugin({ srcDir, extraKeys = () => [] }) {
  let keys = null
  return {
    name: 'vq-locale-core',
    enforce: 'pre',
    load(id) {
      if (!CORE_ID.test(id)) return null
      const file = id.slice(0, id.lastIndexOf('?'))
      keys ??= new Set([...sourceLiterals(srcDir), ...extraKeys()])
      this.addWatchFile(file)
      return JSON.stringify(coreDictionary(JSON.parse(fs.readFileSync(file, 'utf8')), keys))
    },
  }
}

/** Chunk names `locale-core-<locale>` and `locale-<locale>`, so `scripts/check.sh` can find them. */
export function localeChunkName(id) {
  const match = id.match(/[\\/]src[\\/]i18n[\\/]locales[\\/]([\w-]+)\.json(\?core)?$/)
  if (!match) return undefined
  return match[2] ? `locale-core-${match[1]}` : `locale-${match[1]}`
}
