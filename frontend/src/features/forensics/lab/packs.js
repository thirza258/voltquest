/** Case files: brief, ground truth and evidence pack, each loaded only when needed. */
import index from '@content/digital-forensics/cases.json'

const CASES = import.meta.glob('../../../../../content/digital-forensics/cases/*.json', { import: 'default' })
const TRUTH = import.meta.glob('../../../../../content/digital-forensics/truth/*.json', { import: 'default' })
const PACKS = import.meta.glob('../../../../../content/digital-forensics/packs/*.zip', { query: '?url&no-inline', import: 'default', eager: true })
const at = (files, folder, id, extension) => files[`../../../../../content/digital-forensics/${folder}/${id}.${extension}`]

export const CASE_INDEX = index.cases
export const CASE_BY_ID = Object.fromEntries(CASE_INDEX.map(item => [item.id, item]))
export const loadManifest = id => at(CASES, 'cases', id, 'json')()
export const loadTruth = id => at(TRUTH, 'truth', id, 'json')()
export const packUrl = id => at(PACKS, 'packs', id, 'zip')
export async function fetchPack(id) {
  const response = await fetch(packUrl(id))
  if (!response.ok) throw new Error(`The evidence pack could not be downloaded (HTTP ${response.status}).`)
  return new Uint8Array(await response.arrayBuffer())
}
export const labHref = (id, course = null) => `/forensics-lab?case=${id}${course ? `&course=${course}` : ''}`
