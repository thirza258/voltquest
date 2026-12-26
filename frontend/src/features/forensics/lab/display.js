/** Display preferences of the workbench: time zone, advanced tools and side width. They never change evidence or scores. */
import { create } from 'zustand'
import { readJson, writeJson } from '../../../lib/storage.js'

const KEY = 'vq.forensics.display'
const saved = readJson(KEY) ?? {}
const clampWidth = value => Math.min(560, Math.max(220, Math.round(Number(value) || 320)))
export const useDisplay = create((set, get) => ({
  offsetMinutes: Number.isInteger(saved.offsetMinutes) ? saved.offsetMinutes : 0,
  advanced: typeof saved.advanced === 'boolean' ? saved.advanced : null,
  sideWidth: clampWidth(saved.sideWidth),
  update(patch) {
    if ('sideWidth' in patch) patch = { ...patch, sideWidth: clampWidth(patch.sideWidth) }
    set(patch)
    const { offsetMinutes, advanced, sideWidth } = get()
    writeJson(KEY, { offsetMinutes, advanced, sideWidth })
  },
}))
export const ZONES = [[0, 'UTC'], [420, 'UTC+07:00'], [480, 'UTC+08:00'], [540, 'UTC+09:00'], [60, 'UTC+01:00'], [-300, 'UTC-05:00']]
