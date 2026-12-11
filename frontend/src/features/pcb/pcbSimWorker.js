/**
 * Simulation worker. The UI thread never runs MNA; a long transient or Monte Carlo study can be
 * cancelled by terminating this worker. Results are plain data and are deterministic from the seed.
 */
import { runAc, runMonteCarlo, runOperatingPoint, runTransient } from '../../engine/pcb/simulate.js'

self.onmessage = (event) => {
  const { id, type, netlist, options = {} } = event.data ?? {}
  if (!id || !netlist) return
  const progress = (fraction) => self.postMessage({ id, progress: fraction })
  try {
    const withProgress = { ...options, progress }
    let result
    if (type === 'op') result = runOperatingPoint(netlist, withProgress)
    else if (type === 'tran') result = runTransient(netlist, withProgress)
    else if (type === 'ac') result = runAc(netlist, withProgress)
    else if (type === 'mc') result = runMonteCarlo(netlist, withProgress)
    else throw new Error(`Unknown analysis: ${type}`)
    self.postMessage({ id, result })
  } catch (error) {
    self.postMessage({ id, error: { message: error?.message ?? 'The simulation failed.', details: error?.details ?? {} } })
  }
}