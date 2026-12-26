/** Caps for browser-side analysis. A parser that stops at a cap reports it in `warnings`; it never truncates silently. */
export const LIMITS = Object.freeze({
  packBytes: 24 * 1024 * 1024,
  evidenceBytes: 64 * 1024 * 1024,
  inflatedBytes: 64 * 1024 * 1024,
  entries: 20000,
  rows: 5000,
  frames: 20000,
  records: 20000,
  strings: 5000,
  depth: 8,
  sliceBytes: 64 * 1024,
  textBytes: 2 * 1024 * 1024,
})
