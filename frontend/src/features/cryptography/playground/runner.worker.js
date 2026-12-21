/**
 * Runs a learner's exercise in a dedicated worker (docs/CRYPTOGRAPHY.md §8). Before any learner code
 * runs, the network and storage APIs are removed from the worker's global scope; the page terminates
 * the worker after LIMITS.timeMs, which also ends infinite loops. Web Crypto stays available because
 * the exercises use it.
 */
import { boundedConsole, runTests } from './harness.js'

const post = self.postMessage.bind(self)
const BLOCKED = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'SharedWorker', 'postMessage', 'close']

for (const name of BLOCKED) {
  for (let scope = self; scope; scope = Object.getPrototypeOf(scope)) {
    try { delete scope[name] } catch { /* not configurable: shadowed below */ }
  }
  try { Object.defineProperty(self, name, { value: undefined, writable: false, configurable: false }) } catch { /* already gone */ }
}

self.onmessage = async ({ data }) => {
  const { source, entry, tests, reveal } = data ?? {}
  const bounded = boundedConsole()
  globalThis.console = bounded.console
  const started = performance.now()
  const report = await runTests({ source, entry, tests: Array.isArray(tests) ? tests : [], reveal: reveal !== false })
  post({ ...report, console: bounded.output(), ms: Math.round(performance.now() - started) })
}
