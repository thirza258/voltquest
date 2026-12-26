/** Container image archives (docker save, OCI layout): image parts, layers and the filesystem they add up to. */
import { FormatError, text } from '../bytes.js'
import { sha256Hex } from '../hash.js'
import { gunzip } from '../inflate.js'
import { LIMITS } from '../limits.js'
import { isTar, readTar } from '../tar.js'
import { fromIso } from '../time.js'
import { entryRef, openContainer, resolve } from '../vfs.js'

const blobPath = digest => `/blobs/${String(digest).replace(':', '/')}`
const parentOf = path => path.slice(0, path.lastIndexOf('/'))
function json(entry, what) {
  if (!entry) throw new FormatError(`The image has no ${what}`)
  try { return JSON.parse(text(entry.read())) } catch { throw new FormatError(`${what} is not valid JSON`) }
}

/** Reads the manifest chain. Docker's manifest.json is used when present, otherwise the OCI index. */
function imageParts(entries) {
  const byPath = new Map(entries.map(entry => [entry.path, entry])), index = byPath.get('/index.json')
  let manifestPath = null, oci = null
  if (index) {
    const digest = json(index, 'index.json').manifests?.[0]?.digest
    if (digest && byPath.has(blobPath(digest))) { manifestPath = blobPath(digest); oci = json(byPath.get(manifestPath), 'image manifest') }
  }
  const docker = byPath.has('/manifest.json') ? json(byPath.get('/manifest.json'), 'manifest.json')?.[0] : null
  if (!docker && !oci?.config) throw new FormatError('The archive has neither a Docker manifest nor an OCI manifest')
  const configPath = docker ? `/${docker.Config}` : blobPath(oci.config.digest)
  const layerPaths = docker ? docker.Layers ?? [] : (oci.layers ?? []).map(item => blobPath(item.digest).slice(1))
  if (!Array.isArray(layerPaths) || layerPaths.length > 500) throw new FormatError('The layer list is not usable')
  const config = json(byPath.get(configPath), 'image configuration')
  return { byPath, manifestPath, configPath, config, tags: docker?.RepoTags ?? [], layerPaths: layerPaths.map(path => `/${path}`) }
}

function readLayers({ byPath, config, layerPaths }, warnings) {
  const history = Array.isArray(config.history) ? config.history : [], steps = history.filter(item => !item.empty_layer), ids = config.rootfs?.diff_ids ?? []
  let budget = LIMITS.inflatedBytes
  return layerPaths.map((path, index) => {
    const entry = byPath.get(path)
    if (!entry) throw new FormatError(`Layer ${index + 1} (${path}) is missing from the archive`)
    const stored = entry.read(), packed = stored[0] === 0x1f && stored[1] === 0x8b, data = packed ? gunzip(stored, { max: Math.max(1, budget) }).data : stored
    if ((budget -= data.length) < 0) throw new FormatError('The layers together are larger than the supported limit')
    if (data.length && !isTar(data) && data.some(byte => byte !== 0)) throw new FormatError(`Layer ${index + 1} is not a tar archive`)
    const tar = data.length ? readTar(data) : { entries: [], warnings: [] }, diffId = `sha256:${sha256Hex(data)}`, named = /([0-9a-f]{64})/.exec(path)?.[1] ?? null
    const digestOk = /\/blobs\/sha256\//.test(path) && named ? sha256Hex(stored) === named : null
    if (ids[index] && ids[index] !== diffId) warnings.push(`Layer ${index + 1} does not match the diff_id in the image configuration`)
    if (digestOk === false) warnings.push(`Layer ${index + 1} does not match the digest in its name`)
    warnings.push(...tar.warnings.map(item => `Layer ${index + 1}: ${item}`))
    return { n: index + 1, member: path.slice(1), name: `/layer-${index + 1}.tar${packed ? '.gz' : ''}`, stored: entry, size: data.length, diffId, diffIdOk: ids[index] ? ids[index] === diffId : null, digestOk, created: steps[index]?.created ?? '', createdBy: steps[index]?.created_by ?? '', entries: tar.entries }
  })
}

/** Applies the layers in order. Whiteouts (`.wh.name`, `.wh..wh..opq`) hide what lower layers put there. */
function mergeLayers(layers) {
  const merged = new Map(), hidden = [], changes = []
  const hide = (path, by, reason) => { for (const [key, item] of [...merged]) if (key === path || key.startsWith(`${path}/`)) { merged.delete(key); if (!item.entry.dir) hidden.push({ path: key, layer: item.layer, by, reason, size: item.entry.size }) } }
  for (const layer of layers) {
    const files = []
    for (const entry of layer.entries) {
      const name = entry.path.split('/').pop(), folder = parentOf(entry.path)
      if (name === '.wh..wh..opq') { for (const key of [...merged.keys()]) if (key.startsWith(`${folder}/`)) hide(key, layer.n, 'opaque directory'); files.push({ path: folder || '/', change: 'directory cleared', size: 0 }) } else if (name.startsWith('.wh.')) { const path = `${folder}/${name.slice(4)}`; hide(path, layer.n, 'deleted'); files.push({ path, change: 'deleted', size: 0 }) }
    }
    for (const entry of layer.entries) {
      if (entry.path.split('/').pop().startsWith('.wh.')) continue
      const before = merged.get(entry.path)
      if (before && !before.entry.dir && !entry.dir) hidden.push({ path: entry.path, layer: before.layer, by: layer.n, reason: 'replaced', size: before.entry.size })
      if (!entry.dir) files.push({ path: entry.path, change: before ? 'changed' : 'added', size: entry.size, ms: entry.times.modified?.ms ?? null, mode: entry.mode, link: entry.link })
      if (before?.entry.dir && !entry.dir) hide(entry.path, layer.n, 'replaced')
      merged.set(entry.path, { layer: layer.n, entry })
    }
    changes.push(files)
  }
  return { merged, hidden, changes }
}

function parseImage(bytes) {
  const tar = readTar(bytes), warnings = [...tar.warnings], parts = imageParts(tar.entries), layers = readLayers(parts, warnings)
  return { tar, parts, layers, warnings, ...mergeLayers(layers) }
}

function openImage(bytes) {
  const image = parseImage(bytes), { tar, parts, layers, merged } = image
  // Blobs get readable names; `member` keeps the path inside the archive.
  const alias = new Map([[parts.configPath, '/config.json'], ...(parts.manifestPath ? [[parts.manifestPath, '/image-manifest.json']] : []), ...layers.map(layer => [`/${layer.member}`, layer.name])])
  const files = tar.entries.filter(entry => !entry.dir).map(entry => alias.has(entry.path) ? { ...entry, path: alias.get(entry.path), member: entry.path.slice(1) } : entry)
  const root = [...merged].filter(([path]) => path !== '/').slice(0, LIMITS.entries).map(([path, { layer, entry }]) => ({ ...entry, path: `/$Merged${path}`, layer, offset: undefined }))
  return {
    label: 'Container image', warnings: image.warnings,
    info: { Tags: parts.tags.join(', '), Created: parts.config.created ?? '', Platform: [parts.config.os, parts.config.architecture].filter(Boolean).join('/'), Layers: layers.length, 'Files in the final filesystem': root.filter(entry => !entry.dir).length, 'Files hidden by later layers': image.hidden.length },
    entries: [...files, ...root], extra: image,
  }
}

/** Build steps from the image history. The builder writes these times, and reproducible builds set them to a fixed date. */
function historyReader(bytes) {
  const { parts, layers, warnings } = parseImage(bytes), history = Array.isArray(parts.config.history) ? parts.config.history : []
  let next = 0
  const rows = history.map((item, index) => {
    const layer = item.empty_layer ? null : layers[next++] ?? null, command = String(item.created_by ?? '')
    return { id: `history/${index + 1}`, cells: { step: index + 1, created: item.created ?? '', command, layer: layer ? layer.name.slice(1) : '', size: layer ? layer.size : 0, comment: item.comment ?? '' }, stamp: fromIso(item.created ?? ''), kind: 'Image build step', text: command || `Step ${index + 1}` }
  })
  return { title: 'Image history', info: { Steps: history.length }, columns: ['step', 'command', 'layer', 'size', 'created', 'comment'], rows, warnings }
}

const ops = {
  /** Image configuration, layers with their changes, and files that a running container would no longer show. */
  'cloud.layers'(state, { ref }) {
    const target = resolve(state.vfs, ref), container = openContainer(state.vfs, target.ref), image = container?.extra
    if (!image?.layers) throw new FormatError('This is not a container image')
    const { config, tags } = image.parts, settings = config.config ?? {}, layerRef = n => entryRef(container, container.byPath.get(image.layers[n - 1].name))
    return {
      ref: target.ref, warnings: image.warnings,
      image: { tags, created: config.created ?? '', platform: [config.os, config.architecture].filter(Boolean).join('/'), author: config.author ?? '', user: settings.User ?? '', entrypoint: [settings.Entrypoint ?? []].flat().join(' '), cmd: [settings.Cmd ?? []].flat().join(' '), workdir: settings.WorkingDir ?? '', ports: Object.keys(settings.ExposedPorts ?? {}).join(', '), env: settings.Env ?? [], labels: settings.Labels ?? {} },
      layers: image.layers.map((layer, index) => ({ n: layer.n, ref: layerRef(layer.n), member: layer.member, diffId: layer.diffId, diffIdOk: layer.diffIdOk, digestOk: layer.digestOk, size: layer.size, created: layer.created, createdBy: layer.createdBy, total: image.changes[index].length, files: image.changes[index].slice(0, 500).map(file => ({ ...file, ref: /^(?:added|changed)$/.test(file.change) ? `${layerRef(layer.n)}:${file.path}` : null })) })),
      hidden: image.hidden.slice(0, 1000).map(item => ({ ...item, ref: `${layerRef(item.layer)}:${item.path}` })),
    }
  },
}

export default { openers: { 'oci-image': openImage }, readers: { 'oci-image': historyReader }, views: { 'oci-image': ['layers'] }, ops }
