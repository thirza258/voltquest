/**
 * Serves the pinned `pyodide` package (CPython for WebAssembly, MPL-2.0) from this site under a versioned path, for the
 * forensic Python lab (docs/DIGITAL_FORENSICS.md §9). Nothing is fetched from a CDN, and nothing is downloaded before a
 * learner presses Run.
 *
 *   import { PYODIDE_URL } from 'virtual:vq-pyodide'   // '/pyodide/<version>/'
 */
import fs from 'node:fs'
import path from 'node:path'

const ID = 'virtual:vq-pyodide'
/** The files the loader asks for; the package's consoles, type definitions and source maps are not shipped. */
export const PYODIDE_FILES = { 'pyodide.mjs': 'text/javascript', 'pyodide.asm.mjs': 'text/javascript', 'pyodide.asm.wasm': 'application/wasm', 'python_stdlib.zip': 'application/zip', 'pyodide-lock.json': 'application/json' }

export function pyodidePlugin({ root }) {
  const dir = path.join(root, 'node_modules/pyodide')
  const { version } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
  const base = `/pyodide/${version}/`
  return {
    name: 'voltquest-pyodide',
    resolveId(id) { return id === ID ? `\0${ID}` : null },
    load(id) { return id === `\0${ID}` ? `export const PYODIDE_VERSION = ${JSON.stringify(version)}\nexport const PYODIDE_URL = ${JSON.stringify(base)}\n` : null },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const name = request.url?.split('?')[0].startsWith(base) ? request.url.split('?')[0].slice(base.length) : null
        if (!name || !Object.hasOwn(PYODIDE_FILES, name)) return next()
        response.setHeader('Content-Type', PYODIDE_FILES[name])
        response.setHeader('Cache-Control', 'public, max-age=3600')
        fs.createReadStream(path.join(dir, name)).pipe(response)
        return undefined
      })
    },
    generateBundle() {
      for (const name of Object.keys(PYODIDE_FILES)) this.emitFile({ type: 'asset', fileName: `${base.slice(1)}${name}`, source: fs.readFileSync(path.join(dir, name)) })
    },
  }
}
