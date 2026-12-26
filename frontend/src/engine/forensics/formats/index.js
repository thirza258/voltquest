/**
 * Format plugins. A plugin is `{ openers, readers, views, ops }`:
 * - openers[type](bytes, name)  => { label, info, entries, warnings, extra }   a container the evidence tree can browse
 * - readers[type](bytes, ctx)   => { title, info, columns, rows, warnings }    rows with references, for tables and timelines
 * - views[type]                 => names of extra viewer tabs (features/forensics/lab/viewers/registry.js)
 * - ops['family.name'](state, args)                                           extra operations for those tabs
 * `type` is a name from signatures.js. Lookups run at call time, so plugins may import vfs.js without a cycle problem.
 */
import disk from './disk.js'
import images from './images.js'
import windows from './windows.js'
import network from './network.js'
import apps from './apps.js'
import memory from './memory.js'
import binaries from './binaries.js'
import firmware from './firmware.js'
import mail from './mail.js'
import cloud from './cloud.js'

const plugins = () => [disk, images, windows, network, apps, memory, binaries, firmware, mail, cloud]
export function plugin(group, name) {
  for (const item of plugins()) if (item[group] && Object.hasOwn(item[group], name)) return item[group][name]
  return undefined
}
export const pluginOps = () => plugins().flatMap(item => Object.keys(item.ops ?? {}))
