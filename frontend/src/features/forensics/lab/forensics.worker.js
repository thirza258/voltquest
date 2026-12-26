/** Message wrapper around the pure engine. Evidence stays in this worker for as long as the case is open. */
import { createState, dispatch } from '../../../engine/forensics/dispatch.js'

const state = createState()
self.onmessage = ({ data: { id, op, args } }) => {
  try {
    const value = dispatch(state, op, args)
    self.postMessage({ id, ok: true, value }, value?.bytes instanceof Uint8Array ? [value.bytes.buffer] : [])
  } catch (error) {
    self.postMessage({ id, ok: false, error: error instanceof Error ? error.message : String(error) })
  }
}
