/**
 * Runs one attempt at a Python lab exercise in real CPython (Pyodide), in a worker that lives for this attempt only
 * (docs/DIGITAL_FORENSICS.md §9). The interpreter is loaded from this site. Before any learner code runs, the worker's
 * network, storage and script-loading functions are removed. The page ends the worker after a time limit.
 */
const post = self.postMessage.bind(self)
const BLOCKED = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'SharedWorker', 'postMessage', 'close']
const OUTPUT_LIMIT = 40000

function lockDown() {
  for (const name of BLOCKED) {
    for (let scope = self; scope; scope = Object.getPrototypeOf(scope)) { try { delete scope[name] } catch { /* not configurable: shadowed below */ } }
    try { Object.defineProperty(self, name, { value: undefined, writable: false, configurable: false }) } catch { /* already gone */ }
  }
}

function collector() {
  let text = '', cut = false
  return { batched(line) { if (cut) return; text += `${line}\n`; if (text.length > OUTPUT_LIMIT) { text = text.slice(0, OUTPUT_LIMIT); cut = true } }, value: () => ({ text, cut }) }
}

self.onmessage = async ({ data }) => {
  const { url, modules, mounts, mode } = data
  const output = collector()
  try {
    const { loadPyodide } = await import(/* @vite-ignore */ `${url}pyodide.mjs`)
    const python = await loadPyodide({ indexURL: url, stdout: output.batched, stderr: output.batched })
    lockDown()
    const { FS } = python
    FS.mkdirTree('/evidence'); FS.mkdirTree('/lab')
    for (const file of mounts) { FS.writeFile(`/evidence/${file.name}`, file.bytes); FS.chmod(`/evidence/${file.name}`, 0o444) }
    for (const [name, source] of Object.entries(modules)) FS.writeFile(`/lab/${name}.py`, source)
    post({ stage: 'run' })
    const report = python.runPython(mode === 'script'
      ? "import json, runpy, sys, traceback\nsys.path.insert(0, '/lab')\nerror = ''\ntry:\n    runpy.run_path('/lab/work.py', run_name='__main__')\nexcept SystemExit:\n    pass\nexcept BaseException:\n    error = traceback.format_exc(limit=-6)\njson.dumps({'error': error, 'tests': [], 'hidden': None})"
      : `import sys\nsys.path.insert(0, '/lab')\nimport harness\nharness.main(hidden=${mode === 'submit' ? 'True' : 'False'})`)
    post({ stage: 'done', report: JSON.parse(report), output: output.value(), version: python.version })
  } catch (error) {
    post({ stage: 'failed', message: error instanceof Error ? error.message : String(error), output: output.value() })
  }
}
