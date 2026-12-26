/** Starts one worker per run and always ends it: when the result arrives, when the learner stops it, or at a time limit. */
import { readZip } from '../../../engine/forensics/zip.js'
import { sha256Hex } from '../../../engine/forensics/hash.js'
import { fetchPack } from '../lab/packs.js'

export const LIMITS = { loadMs: 90000, runMs: 20000 }

/** Copies of the mounted evidence files, checked against the SHA-256 values recorded when the pack was built. */
export async function loadMounts(mounts, { fetchBytes = fetchPack } = {}) {
  const packs = new Map()
  for (const id of new Set(mounts.map(mount => mount.pack))) packs.set(id, readZip(await fetchBytes(id)))
  return mounts.map(mount => {
    const entry = packs.get(mount.pack).entries.find(item => item.path.replace(/^\//, '') === mount.path)
    if (!entry) throw new Error(`${mount.path} is not in the evidence pack ${mount.pack}.`)
    const bytes = entry.read()
    if (sha256Hex(bytes) !== mount.sha256) throw new Error(`${mount.as} does not match its recorded SHA-256 value, so the run was not started.`)
    return { name: mount.as, bytes }
  })
}

export function runPython({ url, modules, mounts, mode }, { createWorker, limits = LIMITS, onStage } = {}) {
  let worker = null, timer = null, finished = false, reject
  const finish = () => { finished = true; clearTimeout(timer); worker?.terminate() }
  const promise = new Promise((resolve, fail) => {
    reject = message => { if (!finished) { finish(); fail(new Error(message)) } }
    const make = createWorker ?? (typeof Worker === 'undefined' ? null : () => new Worker(new URL('./python.worker.js', import.meta.url), { type: 'module' }))
    if (!make) { fail(new Error('This browser cannot run a separate worker, so Python is unavailable here.')); return }
    worker = make()
    timer = setTimeout(() => reject('Python could not be loaded in time. Check your connection and try again.'), limits.loadMs)
    worker.onmessage = ({ data }) => {
      if (finished) return
      if (data.stage === 'run') { clearTimeout(timer); timer = setTimeout(() => reject(`Stopped after ${limits.runMs / 1000} seconds. Look for a loop that never ends or a read that never advances.`), limits.runMs); onStage?.('run'); return }
      if (data.stage === 'failed') { reject(data.message); return }
      finish(); resolve(data)
    }
    worker.onerror = event => reject(event?.message ? `Python stopped: ${event.message}` : 'Python stopped unexpectedly.')
    onStage?.('load')
    worker.postMessage({ url, modules, mounts, mode })
  })
  return { promise, cancel: () => reject('Run stopped.') }
}
