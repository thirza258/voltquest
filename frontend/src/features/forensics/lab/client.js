/** One worker per open case. Calls are answered in order; a call that takes too long ends the worker with a clear message. */
import { createState, dispatch } from '../../../engine/forensics/dispatch.js'

const TIMEOUT_MS = 30000

export function createClient({ createWorker } = {}) {
  let worker = null, next = 1, closed = false
  const waiting = new Map()
  const make = createWorker ?? (typeof Worker === 'undefined' ? null : () => new Worker(new URL('./forensics.worker.js', import.meta.url), { type: 'module' }))
  const failAll = message => { for (const [, call] of waiting) { clearTimeout(call.timer); call.reject(new Error(message)) } waiting.clear() }
  if (make) {
    worker = make()
    worker.onmessage = ({ data }) => {
      const call = waiting.get(data.id)
      if (!call) return
      waiting.delete(data.id); clearTimeout(call.timer)
      if (data.ok) call.resolve(data.value)
      else call.reject(new Error(data.error))
    }
    worker.onerror = event => failAll(event?.message || 'The analysis worker stopped unexpectedly. Reopen the case.')
  }
  // Without Worker support (tests, very old browsers) the same engine runs on this thread.
  const local = worker ? null : createState()
  return {
    call(op, args = {}, transfer = []) {
      if (closed) return Promise.reject(new Error('This case is closed.'))
      if (local) return Promise.resolve().then(() => dispatch(local, op, args))
      return new Promise((resolve, reject) => {
        const id = next++
        const timer = setTimeout(() => { failAll('The analysis took too long and was stopped. Reopen the case and narrow the request.'); worker.terminate(); closed = true }, TIMEOUT_MS)
        waiting.set(id, { resolve, reject, timer })
        worker.postMessage({ id, op, args }, transfer)
      })
    },
    close() { closed = true; failAll('This case is closed.'); worker?.terminate() },
  }
}
