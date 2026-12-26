// Runs the solution and the starter of one Python exercise in Pyodide, the runtime of the browser lab.
//   node docs/forensics-handoff/tools/run_exercise_pyodide.mjs EXERCISE [FILE.py ...]
// The evidence comes from the packs of the exercise, or from the golden samples in variants/<exercise>.json (also with GOLDEN=1).
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../../..')
const require = createRequire(path.join(root, 'frontend/package.json')), read = file => fs.readFileSync(file, 'utf8')
const [name, ...files] = process.argv.slice(2), folder = path.join(root, 'scripts/forensics_courses/python', name ?? '')
if (!name) { console.error('usage: node run_exercise_pyodide.mjs EXERCISE [FILE.py ...]'); process.exit(2) }
const { loadPyodide } = await import(require.resolve('pyodide/pyodide.mjs'))
const python = await loadPyodide({ indexURL: path.dirname(require.resolve('pyodide/package.json')) })
const spec = ['exercise.json', 'exercise.draft.json'].map(file => path.join(folder, file)).find(file => fs.existsSync(file))
const mounts = spec ? JSON.parse(read(spec)).mounts : [], pack = id => path.join(root, `content/digital-forensics/packs/${id}.zip`)
const usePack = mounts.length > 0 && mounts.every(mount => fs.existsSync(pack(mount.pack))) && !process.env.GOLDEN
const variants = path.join(here, `variants/${name}.json`), golden = usePack ? {} : JSON.parse(read(variants)).golden
const evidence = usePack ? mounts.map(mount => [mount.as, execFileSync('unzip', ['-p', pack(mount.pack), mount.path], { maxBuffer: 1 << 28 })])
  : Object.entries(golden).map(([as, sample]) => [as, fs.readFileSync(path.join(root, 'scripts/forensics_cases/golden', sample))])
python.FS.mkdirTree('/lab')
console.log(python.version, usePack ? 'pack' : 'golden', python.runPython('import sys; sys.version'))
let failed = 0
for (const [label, file] of [['solution', path.join(folder, 'solution.py')], ['starter', path.join(folder, 'starter.py')], ...files.map(item => [path.basename(item), item])]) {
  python.runPython("import shutil, sys\nshutil.rmtree('/evidence', ignore_errors=True)\nfor name in ('work', 'tests', 'hidden', 'harness'):\n    sys.modules.pop(name, None)\nif '/lab' not in sys.path:\n    sys.path.insert(0, '/lab')")
  python.FS.mkdirTree('/evidence')
  for (const [as, bytes] of evidence) python.FS.writeFile(`/evidence/${as}`, bytes)
  const parts = { harness: path.join(folder, '../harness.py'), work: file, tests: path.join(folder, 'tests.py'), hidden: path.join(folder, 'hidden.py') }
  for (const [part, source] of Object.entries(parts)) python.FS.writeFile(`/lab/${part}.py`, read(source))
  const start = Date.now(), report = JSON.parse(python.runPython('import importlib, harness\nimportlib.invalidate_caches()\nharness.main(hidden=True)'))
  const count = checks => checks ? `${checks.filter(check => check.passed).length}/${checks.length}` : '-', checks = [...report.tests, ...(report.hidden ?? [])]
  const passed = !report.error && Boolean(report.hidden) && checks.every(check => check.passed)
  console.log(label, `visible ${count(report.tests)} hidden ${count(report.hidden)}`, `${Date.now() - start} ms`, report.error || '')
  if (label === 'solution' && !passed || label === 'starter' && passed) failed++
  if (label !== 'starter') for (const check of checks) if (!check.passed) console.log('   BAD', check.name, '|', check.message)
}
console.log(failed ? 'UNEXPECTED' : 'ALL AS EXPECTED')
process.exit(failed ? 1 : 0)
