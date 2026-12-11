import { readJson, removeKey, writeJson } from '../../lib/storage.js'

const INDEX_KEY = 'vq.pcb.index.v1'
const ACTIVE_KEY = 'vq.pcb.active.v1'
const PROJECT_KEY = (id) => `vq.pcb.project.v1.${id}`
const MAX_LOCAL = 12

/** Local project index: id, name, updatedAt and the track/lab association. */
export function listPcbProjects() {
  const index = readJson(INDEX_KEY, [])
  return Array.isArray(index) ? index.filter((entry) => entry && typeof entry.id === 'string').slice(0, MAX_LOCAL) : []
}

export function activePcbProjectId() {
  return readJson(ACTIVE_KEY, null)
}

export function loadPcbProject(id) {
  if (!id) return null
  const project = readJson(PROJECT_KEY(id), null)
  return project && project.kind === 'pcb' ? project : null
}

export function savePcbProject(project) {
  if (!project?.id) return false
  const ok = writeJson(PROJECT_KEY(project.id), project)
  if (!ok) return false
  const index = listPcbProjects().filter((entry) => entry.id !== project.id)
  index.unshift({ id: project.id, name: project.name, updatedAt: project.updatedAt, courseId: project.courseId ?? null })
  writeJson(INDEX_KEY, index.slice(0, MAX_LOCAL))
  writeJson(ACTIVE_KEY, project.id)
  return true
}

export function deletePcbProject(id) {
  removeKey(PROJECT_KEY(id))
  const index = listPcbProjects().filter((entry) => entry.id !== id)
  writeJson(INDEX_KEY, index)
  if (activePcbProjectId() === id) writeJson(ACTIVE_KEY, index[0]?.id ?? null)
  return index
}

export function setActivePcbProject(id) {
  writeJson(ACTIVE_KEY, id)
}

export function nextLocalName(index = listPcbProjects()) {
  let number = 1
  const names = new Set(index.map((entry) => entry.name))
  while (names.has(`My PCB ${number}`)) number += 1
  return `My PCB ${number}`
}