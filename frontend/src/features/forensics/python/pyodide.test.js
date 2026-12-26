// @vitest-environment node
// Every reference solution runs in the interpreter that learners get, with the same harness (docs/DIGITAL_FORENSICS.md §9).
import { beforeAll, describe, expect, it } from 'vitest'
import path from 'node:path'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import { loadPyodide } from 'pyodide'
import { loadMounts } from './runner.js'

const content = path.resolve(process.cwd(), '../content'), lab = JSON.parse(fs.readFileSync(path.join(content, 'digital-forensics-python.json'), 'utf8'))
const fetchBytes = async id => new Uint8Array(fs.readFileSync(path.join(content, `digital-forensics/packs/${id}.zip`)))

describe('Python lab in Pyodide', () => {
  let python
  beforeAll(async () => { python = await loadPyodide({ indexURL: path.dirname(createRequire(import.meta.url).resolve('pyodide/package.json')) }); python.FS.mkdirTree('/lab') }, 60000)

  it.each(lab.exercises.map(item => [item.id, item]))('%s: the solution passes every check', async (id, exercise) => {
    python.runPython("import shutil, sys\nshutil.rmtree('/evidence', ignore_errors=True)\nfor name in ('work', 'tests', 'hidden', 'harness'):\n    sys.modules.pop(name, None)\nif '/lab' not in sys.path:\n    sys.path.insert(0, '/lab')")
    python.FS.mkdirTree('/evidence')
    for (const file of await loadMounts(exercise.mounts, { fetchBytes })) python.FS.writeFile(`/evidence/${file.name}`, file.bytes)
    for (const [name, source] of Object.entries({ harness: lab.harness, work: exercise.solution, tests: exercise.tests, hidden: exercise.hidden })) python.FS.writeFile(`/lab/${name}.py`, source)
    const report = JSON.parse(python.runPython('import importlib, harness\nimportlib.invalidate_caches()\nharness.main(hidden=True)'))
    expect(report.error).toBe('')
    expect([...report.tests, ...(report.hidden ?? [])].filter(item => !item.passed)).toEqual([])
    expect(report.hidden?.length).toBeGreaterThanOrEqual(3)
  }, 30000)
})
