import { readJson, writeJson } from '../../lib/storage.js'

const KEY = 'vq.forensics.recent'
const valid = entry => typeof entry?.id === 'string' && Number.isFinite(entry.at)

/** Courses opened in this browser, newest first. */
export function readRecent() { const saved = readJson(KEY); return Array.isArray(saved) ? saved.filter(valid).slice(0, 6) : [] }
export function noteVisit(id, at = Date.now()) { return writeJson(KEY, [{ id, at }, ...readRecent().filter(entry => entry.id !== id)].slice(0, 6)) }
