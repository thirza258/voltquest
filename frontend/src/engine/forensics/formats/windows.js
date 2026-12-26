/** Windows artifacts: EVTX, registry hives, shortcuts, jump lists, prefetch and Recycle Bin records. */
import { openCompound, readCompound } from './windows-cfb.js'
import { readEvtx } from './windows-evtx.js'
import { readCustomDestinations, readLink } from './windows-lnk.js'
import { expandMam } from './windows-mam.js'
import { readPrefetch } from './windows-prefetch.js'
import { readRecycleInfo } from './windows-recycle.js'
import { readRegf } from './windows-regf.js'
import { registryOps } from './windows-registry.js'

/** A compressed prefetch file reads like any other one; `info` keeps both sizes. */
function readMam(bytes, context) {
  const data = expandMam(bytes), view = readPrefetch(data, context)
  return { ...view, info: { ...view.info, Compressed: `${bytes.length} bytes, ${data.length} after decompression` } }
}

export default {
  openers: { cfb: openCompound },
  readers: { evtx: readEvtx, regf: readRegf, lnk: readLink, prefetch: readPrefetch, 'prefetch-mam': readMam, 'recycle-info': readRecycleInfo, 'jumplist-custom': readCustomDestinations, cfb: readCompound },
  views: { regf: ['registry'] },
  ops: registryOps,
}
