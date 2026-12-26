/**
 * What E01, VMDK and VHDX share. Each reader returns one decoded image:
 *
 *   { format, label, info, warnings, media, problem, size, complete, sectorSize, unit: { name, size, count }, runs, damaged,
 *     stored: { md5, sha1 } | null, id, parent: { id, name } | null, caveat, sections }
 *
 * `media` is the raw medium as one array, or null when it cannot be decoded, and then `problem` says why. `runs` says where
 * every range comes from: `stored` (in this file), `zero` (recorded as empty), `parent` (only the parent disk has it),
 * `damaged` (stored but bad) or `unknown`. Ranges that are not in this file read as zero in `media`; they are always listed
 * and never passed off as data. `id` is the content ID that a snapshot delta would name as its parent.
 */
import { FormatError } from '../bytes.js'
import { md5Hex, sha1Hex } from '../hash.js'

/** Runs one parsing step. A FormatError goes to `fallback`, so one damaged part does not hide the rest of the file. */
export function attempt(step, fallback) {
  try { return step() } catch (error) { if (error instanceof FormatError) return fallback(error); throw error }
}
const number = value => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
export const countText = (count, noun, plural = `${noun}s`) => `${number(count)} ${count === 1 ? noun : plural}`
/** "3 MiB" for round sizes, exact bytes otherwise. */
export function byteText(size) {
  for (const [unit, name] of [[2 ** 40, 'TiB'], [2 ** 30, 'GiB'], [2 ** 20, 'MiB'], [2 ** 10, 'KiB']]) if (size >= unit && size % unit === 0) return `${number(size / unit)} ${name}`
  return `${number(size)} bytes`
}
/** "sectors 0-127, 384-511 and 3 more ranges" */
export function rangeText(runs, sectorSize, max = 6) {
  const shown = runs.slice(0, max).map(run => `${run.offset / sectorSize}-${(run.offset + run.length) / sectorSize - 1}`)
  return `sectors ${shown.join(', ')}${runs.length > max ? ` and ${runs.length - max} more ranges` : ''}`
}

/** Appends a range, joining it to the previous one when both have the same source and lie back to back in the file. */
export function addRun(runs, offset, length, source, fileOffset = null) {
  const last = runs.at(-1)
  if (last && last.source === source && last.offset + last.length === offset && (fileOffset === null ? last.fileOffset === null : last.fileOffset + last.length === fileOffset)) last.length += length
  else runs.push({ offset, length, source, fileOffset })
}
/** Joins neighbouring ranges without looking at file offsets. */
export function joinRuns(runs) {
  const out = []
  for (const { offset, length, source } of runs) addRun(out, offset, length, source)
  return out
}
/** Ranges that this file does not hold: a parent disk has them, or nothing says where they are. */
export const elsewhere = image => joinRuns(image.runs.filter(run => run.source === 'parent' || run.source === 'unknown'))

/** Stored media hashes against the decoded bytes. `match` is null when nothing is stored or the medium is incomplete. */
export function checkHashes(stored, calculated, complete) {
  const results = [['MD5', 'md5'], ['SHA-1', 'sha1']].flatMap(([algorithm, key]) => stored?.[key] ? [{ algorithm, stored: stored[key], calculated: calculated[key], match: complete ? stored[key] === calculated[key] : null }] : [])
  return { results, match: !results.length || !complete ? null : results.every(item => item.match) }
}
export function hashInfo(image) {
  const { media, stored, complete } = image
  if (!media) return {}
  const calculated = { md5: md5Hex(media), sha1: sha1Hex(media) }, { results, match } = checkHashes(stored, calculated, complete)
  const split = match === false && results.some(item => item.match) ? ` (${results.map(item => `${item.algorithm} ${item.match ? 'matches' : 'does not'}`).join(', ')})` : ''
  if (match === false) image.warnings.push('The stored media hash does not match the decoded image')
  return { 'Calculated MD5': calculated.md5, 'Calculated SHA-1': calculated.sha1, 'Stored hash matches': match === null ? (results.length ? 'not checked, the image is incomplete' : 'no hash is stored') : match ? 'yes' : `no${split}` }
}

const WRAPPER = /\.(?:e01|ewf|s01|vmdk|a?vhdx)$/i
/**
 * The container the evidence tree shows: the entries of whatever the medium holds, plus `/$Image`, the medium itself. The
 * content of a snapshot delta is not opened: most of it is missing, and a filesystem parser would read the gaps as real zeros.
 */
export function asContainer(image, name, open) {
  const { media } = image, warnings = [...image.warnings], away = elsewhere(image), innerName = String(name).split('/').pop().replace(WRAPPER, '') || 'image'
  const inner = media && !away.length && open ? attempt(() => open(media, innerName), error => { warnings.push(`The decoded image could not be opened: ${error.message}`); return null }) : null
  if (inner && image.sectorSize !== 512) warnings.push(`This medium has sectors of ${number(image.sectorSize)} bytes. A partition table on it counts in those units, so check partition positions by hand`)
  // An image inside an image: the outer medium keeps the name `/$Image`. A file of the evidence never loses its own name.
  for (const item of inner?.entries ?? []) if (item.image) item.path += '-content'
  let path = '/$Image'
  while (inner?.entries.some(item => item.path === path)) path += '-medium'
  const info = Object.fromEntries(Object.entries({ ...image.info, Content: inner?.label }).filter(([, value]) => value !== null && value !== undefined))
  for (const [key, value] of Object.entries(inner?.info ?? {})) info[Object.hasOwn(info, key) && info[key] !== value ? `${key} (content)` : key] = value
  const missing = away.reduce((sum, run) => sum + run.length, 0), state = `${image.complete ? 'complete' : 'cut short'}${image.damaged.length ? `, with ${countText(image.damaged.length, `damaged ${image.unit.name}`)}` : ''}${image.caveat ? `, but ${image.caveat}` : ''}`
  const entry = media && {
    path, dir: false, size: media.length, times: {}, virtual: true, origin: `Decoded by this parser from the ${image.unit.name}s of ${image.label}`,
    completeness: missing ? `${byteText(missing)} of ${byteText(media.length)} are not in this file and read as zero: ${rangeText(away, image.sectorSize)}` : state,
    read: () => media.slice(),
  }
  // Its files are listed beside it already. A type without an opener keeps the evidence filesystem from opening the medium a
  // second time under other references. `image` lets the operations see gaps and damage that the bytes alone cannot show. Both
  // are not enumerable, so they stay out of listings.
  if (entry) Object.defineProperties(entry, { open: { value: 'decoded-image' }, image: { value: image } })
  return { label: inner ? `${image.label}: ${inner.label}` : image.label, info, warnings: warnings.concat(inner?.warnings ?? []), entries: [...(inner?.entries ?? []), ...(entry ? [entry] : [])], extra: { ...inner?.extra, image } }
}
