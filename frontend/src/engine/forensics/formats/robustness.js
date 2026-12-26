/**
 * Test helper: damaged input must end in a clear FormatError or a result with warnings, quickly. It must never hang,
 * exhaust memory or fail with an unrelated error such as "Cannot read properties of undefined".
 */
import { FormatError } from '../bytes.js'

function random(seed) { let state = seed >>> 0; return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296 } }

/** Runs `read(bytes)` on truncated and mutated copies. Returns the problems found; an empty array is a pass. */
export function damageReport(read, bytes, { rounds = 120, seed = 7, budgetMs = 400 } = {}) {
  const next = random(seed), problems = []
  const attempt = (label, data) => {
    const start = performance.now()
    try { read(data) } catch (error) { if (!(error instanceof FormatError)) problems.push(`${label}: ${error?.name}: ${error?.message}`) }
    const took = performance.now() - start
    if (took > budgetMs) problems.push(`${label}: took ${Math.round(took)} ms`)
  }
  for (let i = 0; i < rounds; i++) attempt(`truncated to ${Math.floor((bytes.length * i) / rounds)}`, bytes.slice(0, Math.floor((bytes.length * i) / rounds)))
  for (let i = 0; i < rounds; i++) {
    const copy = bytes.slice(), at = Math.floor(next() * copy.length), count = 1 + Math.floor(next() * 8), value = next() < 0.4 ? 0xff : Math.floor(next() * 256)
    for (let j = 0; j < count && at + j < copy.length; j++) copy[at + j] = value
    attempt(`bytes ${at}..${at + count - 1} set to ${value}`, copy)
  }
  return problems.slice(0, 10)
}
