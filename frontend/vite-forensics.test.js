import { describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { academyIndex, forensicsChunkName, forensicsPlugin } from './vite-forensics.js'
import { PYODIDE_FILES, pyodidePlugin } from './vite-pyodide.js'

const here = path.dirname(fileURLToPath(import.meta.url)), contentDir = path.resolve(here, '../content')
const data = JSON.parse(fs.readFileSync(path.join(contentDir, 'digital-forensics.json'), 'utf8'))
const evaluate = async source => import(`data:text/javascript,${encodeURIComponent(source)}`)

describe('academy content plugin', () => {
  const plugin = forensicsPlugin({ contentDir }), context = { addWatchFile: vi.fn() }
  const load = id => plugin.load.call(context, plugin.resolveId(id))

  it('puts cards in the index and course text in lazy chunks only', () => {
    const index = academyIndex(contentDir), text = JSON.stringify(index)
    expect(index.courses.map(course => course.id)).toEqual(data.courses.map(course => course.id))
    const [course] = data.courses
    expect(index.courses[0]).toMatchObject({ id: course.id, code: course.code, exam: { passPercent: 80 }, lab: course.lab.pack, challenge: course.challenge.case })
    expect(text).not.toContain(course.lessons[0].paragraphs[0])
    expect(text).not.toContain('"answer"')
    expect(text.length).toBeLessThan(120000)
  })

  it('serves one course per module and nothing for other names', async () => {
    const [course] = data.courses
    expect((await evaluate(load(`virtual:vq-forensics/course/${course.id}`))).default).toEqual(course)
    expect((await evaluate(load('virtual:vq-forensics/tools'))).default).toEqual(data.tools)
    const loaders = load('virtual:vq-forensics/loaders')
    for (const item of data.courses) expect(loaders).toContain(`import("virtual:vq-forensics/course/${item.id}")`)
    expect(load('virtual:vq-forensics/course/unknown')).toBeNull()
    expect(plugin.resolveId('virtual:vq-other')).toBeNull()
    expect(plugin.load.call(context, '/src/App.jsx')).toBeNull()
    expect(forensicsChunkName(plugin.resolveId(`virtual:vq-forensics/course/${course.id}`))).toBe(`forensics-course-${course.id}`)
    expect(forensicsChunkName(plugin.resolveId('virtual:vq-forensics/tools'))).toBe('forensics-tools')
    expect(forensicsChunkName(plugin.resolveId('virtual:vq-forensics'))).toBeNull()
  })

  it('lists a learning path only when every course in it belongs to the academy', () => {
    const ids = new Set(data.courses.map(course => course.id)), all = JSON.parse(fs.readFileSync(path.join(contentDir, 'paths.json'), 'utf8')).paths
    const expected = all.filter(item => item.modules.every(module => module.courses.every(id => ids.has(id)))).map(item => item.id)
    expect(academyIndex(contentDir).paths.map(item => item.id)).toEqual(expected)
  })
})

describe('Pyodide plugin', () => {
  const plugin = pyodidePlugin({ root: here }), version = JSON.parse(fs.readFileSync(path.join(here, 'node_modules/pyodide/package.json'), 'utf8')).version

  it('names the versioned folder and copies exactly the runtime files', () => {
    expect(plugin.load(plugin.resolveId('virtual:vq-pyodide'))).toContain(`"/pyodide/${version}/"`)
    expect(plugin.resolveId('pyodide')).toBeNull()
    const emitted = []
    plugin.generateBundle.call({ emitFile: file => emitted.push(file) })
    expect(emitted.map(file => file.fileName)).toEqual(Object.keys(PYODIDE_FILES).map(name => `pyodide/${version}/${name}`))
    expect(emitted.every(file => file.source.length > 1000)).toBe(true)
  })

  it('serves only those files in development', () => {
    let handler
    plugin.configureServer({ middlewares: { use: run => { handler = run } } })
    const next = vi.fn(), ask = url => { const response = Object.assign(new EventEmitter(), { setHeader: vi.fn(), write: vi.fn(), end: vi.fn(), once: vi.fn(), on: vi.fn(), emit: vi.fn() }); handler({ url }, response, next); return response }
    for (const url of ['/', `/pyodide/${version}/package.json`, `/pyodide/${version}/../package.json`, '/pyodide/1.0.0/pyodide.mjs']) ask(url)
    expect(next).toHaveBeenCalledTimes(4)
    expect(ask(`/pyodide/${version}/pyodide.mjs`).setHeader).toHaveBeenCalledWith('Content-Type', 'text/javascript')
    expect(next).toHaveBeenCalledTimes(4)
  })
})
