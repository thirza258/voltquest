import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadTool } from './registry.js'
import { defaultParams, experimentExport, recordRun, resolveParams, saveExperiment } from './experiments.js'
import { downloadJson } from '../../../lib/download.js'

/** Run context handed to every tool's run(params, context). */
export function runContext({ action = null } = {}) {
  const webCrypto = globalThis.crypto
  return {
    action,
    subtle: webCrypto?.subtle ?? null,
    randomBytes(length) {
      if (!webCrypto?.getRandomValues) throw new Error('This browser has no secure random generator.')
      const out = new Uint8Array(length)
      for (let offset = 0; offset < length; offset += 65536) webCrypto.getRandomValues(out.subarray(offset, Math.min(length, offset + 65536)))
      return out
    },
    /** Lets the page paint during long loops. */
    pause: () => new Promise(resolve => setTimeout(resolve, 0)),
  }
}

/** Checks the result contract so a broken tool fails loudly in tests instead of rendering nonsense. */
export function checkResult(result) {
  if (!result || typeof result !== 'object' || typeof result.summary !== 'string' || !result.summary) throw new Error('The tool returned no summary.')
  for (const key of ['metrics', 'outputs', 'findings', 'tables', 'trace']) {
    if (result[key] !== undefined && !Array.isArray(result[key])) throw new Error(`The tool's ${key} must be a list.`)
  }
  return result
}

/** Runs a tool once with resolved parameters (used by the hook and by tests). */
export async function runTool(tool, params, options = {}) {
  return checkResult(await tool.run(params, runContext(options)))
}

/**
 * State and actions of one laboratory tool: parameters, run, step, compare, save, load, export and
 * explain (PRD §7.3). Course labs and the sandbox bench compose the same hook.
 */
export function useLab({ toolId, preset = null, onRun = null }) {
  const [tool, setTool] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [params, setParams] = useState({})
  const [errors, setErrors] = useState({})
  const [result, setResult] = useState(null)
  // The settings that produced `result`, so Compare pins a run with its own settings even after edits.
  const [resultParams, setResultParams] = useState(null)
  const [runError, setRunError] = useState('')
  const [running, setRunning] = useState(false)
  const [step, setStep] = useState(null)
  const [pinned, setPinned] = useState(null)
  const [explain, setExplain] = useState(false)
  const [message, setMessage] = useState('')
  const [savedParams, setSavedParams] = useState(null)
  const runId = useRef(0)
  const presetKey = JSON.stringify(preset ?? {})

  useEffect(() => {
    let alive = true
    setTool(null); setLoadError(''); setResult(null); setPinned(null); setStep(null); setRunError('')
    loadTool(toolId).then(definition => {
      if (!alive) return
      const resolved = resolveParams(definition, preset ?? {})
      setTool(definition); setParams(resolved.params); setErrors(resolved.errors); setSavedParams(resolved.params)
    }, error => alive && setLoadError(error.message))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolId, presetKey])

  const run = useCallback(async (action = null, override = null) => {
    if (!tool) return
    const resolved = override ? resolveParams(tool, override) : { params, errors }
    if (Object.keys(resolved.errors).length) { setRunError(Object.values(resolved.errors)[0]); return }
    const id = ++runId.current
    setRunning(true); setRunError(''); setMessage('')
    try {
      const next = await runTool(tool, resolved.params, { action })
      if (id !== runId.current) return
      setResult(next); setResultParams(resolved.params); setStep(null)
      recordRun({ tool: tool.id, params: resolved.params, result: next })
      onRun?.({ tool, params: resolved.params, result: next, action })
    } catch (error) {
      if (id === runId.current) { setRunError(error?.message ?? String(error)); setResult(null) }
    } finally {
      if (id === runId.current) setRunning(false)
    }
  }, [tool, params, errors, onRun])

  // Cheap tools re-run as settings change; tools with real keys or long work wait for Run.
  const paramsKey = JSON.stringify(params)
  useEffect(() => {
    if (!tool || tool.autoRun === false || Object.keys(errors).length) return undefined
    const timer = setTimeout(() => run(), result ? 250 : 0)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, paramsKey])

  const setParam = useCallback((key, value) => {
    if (!tool) return
    const resolved = resolveParams(tool, params, { [key]: value })
    setParams(resolved.params); setErrors(resolved.errors)
  }, [tool, params])

  const applyParams = useCallback(next => {
    if (!tool) return
    const resolved = resolveParams(tool, next)
    setParams(resolved.params); setErrors(resolved.errors)
  }, [tool])

  const reset = useCallback(() => {
    if (!tool) return
    const resolved = resolveParams(tool, preset ?? {})
    runId.current += 1
    setParams(resolved.params); setErrors(resolved.errors); setResult(null); setResultParams(null); setStep(null); setPinned(null); setRunError(''); setRunning(false)
    setMessage('Settings restored and results cleared.')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, presetKey])

  const stepNext = useCallback(() => {
    const length = result?.trace?.length ?? 0
    if (!length) return
    setStep(current => (current === null ? 0 : (current + 1) % length))
  }, [result])

  const compare = useCallback(() => {
    if (pinned) { setPinned(null); setMessage('Comparison cleared.'); return }
    if (!result) return
    setPinned({ params: resultParams ?? params, result })
    setMessage('Run A is pinned. Change the settings and run again to compare.')
  }, [pinned, result, resultParams, params])

  const save = useCallback(name => {
    if (!tool) return null
    const entry = saveExperiment({ tool: tool.id, params, name })
    setSavedParams(params)
    setMessage('Experiment saved in this browser (settings only).')
    return entry
  }, [tool, params])

  const load = useCallback(entry => {
    if (!tool || entry.tool !== tool.id) return
    const resolved = resolveParams(tool, entry.params)
    setParams(resolved.params); setErrors(resolved.errors); setSavedParams(resolved.params); setPinned(null)
    setMessage(`Loaded "${entry.name}".`)
  }, [tool])

  const exportExperiment = useCallback((notes = '') => {
    if (!tool) return
    downloadJson(experimentExport(tool, params, result, notes), `${tool.id}-experiment.json`)
    setMessage('Exported the settings and public results. Generated keys are never exported.')
  }, [tool, params, result])

  const dirty = useMemo(() => Boolean(savedParams) && JSON.stringify(savedParams) !== paramsKey, [savedParams, paramsKey])
  const defaults = useMemo(() => (tool ? defaultParams(tool) : {}), [tool])

  return {
    tool, loadError, params, errors, result, runError, running, step, pinned, explain, message, dirty, defaults,
    setParam, applyParams, run, reset, stepNext, setStep, compare, save, load, exportExperiment,
    toggleExplain: () => setExplain(value => !value), setMessage,
  }
}
