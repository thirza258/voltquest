import { useEffect, useState } from 'react'
import { useLab } from './store.js'

/**
 * Runs one engine operation for a view and keeps the answer until its arguments change. A new or changed copy raises the
 * revision: the operation runs again, and the last answer to the same question stays until the new one arrives, so that a
 * view keeps its place when the learner saves a derived item.
 */
export function useOp(op, args, enabled = true) {
  const call = useLab(state => state.call)
  const revision = useLab(state => state.revision)
  const request = enabled ? JSON.stringify([op, args]) : null
  const [state, setState] = useState({ request: null, revision: null, value: null, error: null })
  useEffect(() => {
    if (!request) return undefined
    let live = true
    const [name, values] = JSON.parse(request)
    const settle = answer => { if (live) setState({ request, revision, value: null, error: null, ...answer }) }
    call(name, values).then(value => settle({ value }), error => settle({ error: error.message }))
    return () => { live = false }
  }, [request, revision, call])
  const known = request !== null && state.request === request
  return { value: known ? state.value : null, error: known ? state.error : null, loading: request !== null && !(known && state.revision === revision) }
}
