import { useCallback, useEffect, useState } from 'react'

const EMPTY = { key: null, data: null, error: '', status: 0 }

/**
 * Loads `load(signal)` whenever `key` changes (nothing while `key` is null or undefined).
 * Data and errors are returned only for the current `key`, so a change of key (another path, another
 * player) never shows what was loaded for the previous one, even while the new load is pending or
 * after it fails. `retry()` loads again from a blank state; `reload()` loads again and keeps the
 * current data on screen until the answer arrives; `replace(data)` shows data the caller already has
 * (for example the answer to a write).
 */
export function useRemote(load, key) {
  const [state, setState] = useState(EMPTY), [attempt, setAttempt] = useState({ count: 0, keep: false })
  useEffect(() => {
    if (key == null) return undefined
    const controller = new AbortController()
    setState(current => (attempt.keep && current.key === key ? current : { ...EMPTY, key }))
    load(controller.signal).then(data => { if (!controller.signal.aborted) setState({ key, data, error: '', status: 200 }) })
      .catch(failure => {
        if (controller.signal.aborted) return
        setState(current => ({ key, data: current.key === key ? current.data : null, error: failure?.message || 'Request failed', status: failure?.status ?? 0 }))
      })
    return () => controller.abort()
    // `load` is recreated on every render; `key` and `attempt` decide when to load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt])
  const retry = useCallback(() => setAttempt(value => ({ count: value.count + 1, keep: false })), [])
  const reload = useCallback(() => setAttempt(value => ({ count: value.count + 1, keep: true })), [])
  const replace = useCallback(data => setState(current => ({ key: current.key, data, error: '', status: 200 })), [])
  const current = state.key === key && key != null
  return { data: current ? state.data : null, error: current ? state.error : '', status: current ? state.status : 0, retry, reload, replace }
}
