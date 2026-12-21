/**
 * The cryptography code playground's test harness (docs/CRYPTOGRAPHY.md §8). It defines the learner's
 * source with `new Function` in strict mode, calls the exercise's entry function for each test and
 * compares JSON results. The browser runs it inside a terminating Web Worker (runner.worker.js);
 * vitest and scripts/cryptography_courses/verify_code.mjs run the same code in Node, so a solution that
 * passes here passes in the browser.
 */

export const LIMITS = Object.freeze({ timeMs: 4000, logLines: 200, logBytes: 20000, sourceBytes: 100000 })

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

const toHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')

/** JSON-comparable form of a result: BigInt → decimal string, bytes → lowercase hex. */
export function normalizeResult(value, depth = 0) {
  if (depth > 20) throw new Error('The result is nested too deeply to compare.')
  if (typeof value === 'bigint') return value.toString()
  if (value instanceof ArrayBuffer) return toHex(new Uint8Array(value))
  if (ArrayBuffer.isView(value)) return toHex(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))
  if (Array.isArray(value)) return value.map(item => normalizeResult(item, depth + 1))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, normalizeResult(value[key], depth + 1)]))
  }
  if (typeof value === 'number' && !Number.isFinite(value)) return String(value)
  return value === undefined ? null : value
}

function canonical(value) {
  return JSON.stringify(normalizeResult(value))
}

export function sameResult(actual, expected) {
  return canonical(actual) === canonical(expected)
}

/** Human-readable value for the results table. */
export function describe(value) {
  const text = canonical(value)
  return text.length > 300 ? `${text.slice(0, 297)}…` : text
}

/**
 * Compiles `source` and returns the entry function, or `{ error }`. Running the learner's own source is
 * the point of the playground: it runs in their browser, inside a worker without network APIs that the
 * page terminates after LIMITS.timeMs. `entry` comes from authored content and is checked against
 * IDENTIFIER before it is placed in the function body, so it cannot inject code.
 */
export function compile(source, entry) {
  if (!IDENTIFIER.test(entry)) return { error: 'The exercise names an invalid entry function.' }
  if (typeof source !== 'string' || source.length > LIMITS.sourceBytes) return { error: 'The source is empty or longer than 100,000 characters.' }
  if (/\bimport\s*\(|^\s*import\s|^\s*export\s/m.test(source)) return { error: 'The playground runs plain functions: remove import and export statements. Web Crypto is available as crypto.subtle.' }
  try {
    const factory = new Function(`"use strict";\n${source}\n;return typeof ${entry} === "function" ? ${entry} : undefined;`)
    const fn = factory()
    if (typeof fn !== 'function') return { error: `Define a function named ${entry}.` }
    return { fn }
  } catch (error) {
    return { error: `${error?.name ?? 'Error'}: ${error?.message ?? String(error)}` }
  }
}

/**
 * Runs `tests` ([{ name, args, expect }]) against the source. Arguments are deep-copied per test so a
 * function that mutates its input cannot change the next test. Never throws.
 */
export async function runTests({ source, entry, tests, reveal = true }) {
  const compiled = compile(source, entry)
  if (compiled.error) return { compiled: false, error: compiled.error, results: [], passed: 0, total: tests.length }
  const results = []
  for (const test of tests) {
    const started = Date.now()
    try {
      const args = JSON.parse(JSON.stringify(test.args))
      const actual = normalizeResult(await compiled.fn(...args))
      const passed = sameResult(actual, test.expect)
      results.push({ name: test.name, passed, ms: Date.now() - started, ...(reveal ? { actual, expect: test.expect } : {}) })
    } catch (error) {
      results.push({ name: test.name, passed: false, ms: Date.now() - started, error: `${error?.name ?? 'Error'}: ${error?.message ?? String(error)}` })
    }
  }
  return { compiled: true, results, passed: results.filter(result => result.passed).length, total: tests.length }
}

/** A console replacement that keeps at most LIMITS.logLines lines and LIMITS.logBytes characters. */
export function boundedConsole() {
  const lines = []
  let bytes = 0, truncated = false
  const format = value => {
    if (typeof value === 'string') return value
    try { return describe(value) } catch { return String(value) }
  }
  const push = (level, values) => {
    if (truncated) return
    const line = values.map(format).join(' ')
    if (lines.length >= LIMITS.logLines || bytes + line.length > LIMITS.logBytes) { truncated = true; return }
    lines.push({ level, line }); bytes += line.length
  }
  return {
    console: { log: (...values) => push('log', values), info: (...values) => push('log', values), warn: (...values) => push('warn', values), error: (...values) => push('error', values) },
    output: () => ({ lines: [...lines], truncated }),
  }
}
