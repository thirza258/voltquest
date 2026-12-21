import { LIMITS } from './harness.js'

const plainTests = tests => JSON.parse(JSON.stringify(tests))

/**
 * Runs exercise tests in a fresh worker that is always terminated: on completion, on cancel and after
 * the time limit. Without Worker support the code is not run (running learner code on the page's own
 * thread could freeze it).
 */
export function runInWorker({ source, entry, tests, reveal = true }, { timeoutMs = LIMITS.timeMs, createWorker } = {}) {
  let worker, timer, finished = false, rejectRun
  const finish = () => { finished = true; clearTimeout(timer); worker?.terminate() }
  const promise = new Promise((resolve, reject) => {
    rejectRun = reject
    const make = createWorker ?? (typeof Worker === 'undefined' ? null : () => new Worker(new URL('./runner.worker.js', import.meta.url), { type: 'module' }))
    if (!make) { reject(new Error('This browser cannot run code in a separate worker, so the playground is unavailable here.')); return }
    try {
      worker = make()
      worker.onmessage = ({ data }) => { if (!finished) { finish(); resolve(data) } }
      worker.onerror = event => { if (!finished) { finish(); reject(new Error(event?.message ? `The code worker stopped: ${event.message}` : 'The code worker stopped unexpectedly.')) } }
      timer = setTimeout(() => { if (!finished) { finish(); reject(new Error(`Stopped after ${timeoutMs / 1000} seconds. Look for an infinite loop or very slow code.`)) } }, timeoutMs)
      worker.postMessage({ source, entry, tests: plainTests(tests), reveal })
    } catch (error) { finish(); reject(error) }
  })
  return { promise, cancel() { if (!finished) { finish(); rejectRun(new Error('Run cancelled.')) } } }
}

/** Plain-language hints for common JavaScript errors. */
export function explainError(message = '') {
  if (/is not defined/.test(message)) return 'A name is used before it is declared. Check spelling, and declare variables with const or let.'
  if (/is not a function/.test(message)) return 'Something called as a function is not one. Check the method name and what the expression returns.'
  if (/Cannot read propert|of undefined|of null/.test(message)) return 'A value is undefined or null where an object was expected. Check return values and array bounds.'
  if (/SyntaxError|Unexpected token|Unexpected end/.test(message)) return 'The code does not parse. Look for a missing bracket, parenthesis or comma near the reported position.'
  if (/BigInt|mix BigInt/.test(message)) return 'BigInt and Number cannot be mixed in arithmetic. Convert with BigInt(x) or Number(x) first.'
  if (/Stopped after/.test(message)) return 'The worker was stopped at the time limit. Make sure every loop ends.'
  if (/Define a function named/.test(message)) return 'The tests call one named function. Keep its name and signature from the template.'
  if (/subtle|crypto/.test(message)) return 'Web Crypto calls are asynchronous: mark the function async and await crypto.subtle results.'
  return ''
}
