import { describe, expect, it, vi } from 'vitest'
import { LIMITS, boundedConsole, compile, describe as describeValue, normalizeResult, runTests, sameResult } from './harness.js'
import { explainError, runInWorker } from './runner.js'

describe('playground harness', () => {
  it('compiles only a named entry function from plain source', () => {
    expect(compile('function add(a, b) { return a + b }', 'add').fn(2, 3)).toBe(5)
    expect(compile('function add(a, b) { return a + b }', 'sum').error).toBe('Define a function named sum.')
    expect(compile('function add(a, b) { return a + }', 'add').error).toMatch(/^SyntaxError/)
    expect(compile('x', 'a; fetch("/")').error).toBe('The exercise names an invalid entry function.')
    expect(compile('x'.repeat(LIMITS.sourceBytes + 1), 'add').error).toMatch(/100,000/)
    expect(compile('import x from "y"\nfunction add() {}', 'add').error).toMatch(/remove import/)
    expect(compile('function add() { return import("https://example.test/x.js") }', 'add').error).toMatch(/remove import/)
    expect(compile('// imports are not needed\nfunction add() { return 1 }', 'add').fn()).toBe(1)
  })

  it('compares BigInt, bytes and objects in a canonical form', () => {
    expect(normalizeResult(12345678901234567890n)).toBe('12345678901234567890')
    expect(normalizeResult(new Uint8Array([0, 15, 255]))).toBe('000fff')
    expect(normalizeResult(new Uint8Array([1, 2, 3, 4]).subarray(1, 3))).toBe('0203')
    expect(normalizeResult({ b: 1n, a: [new Uint8Array([10])] })).toEqual({ a: ['0a'], b: '1' })
    expect(normalizeResult(undefined)).toBeNull()
    expect(sameResult({ x: 1, y: 2 }, { y: 2, x: 1 })).toBe(true)
    expect(sameResult(3n, '3')).toBe(true)
    expect(describeValue('x'.repeat(400))).toHaveLength(298)
  })

  it('runs every test, isolates arguments and hides hidden expectations', async () => {
    const source = 'async function pick(list, index) { list.push(99); return BigInt(list[index]) * 2n }'
    const tests = [{ name: 'first', args: [[1, 2], 0], expect: '2' }, { name: 'second', args: [[1, 2], 1], expect: '4' }, { name: 'wrong', args: [[5], 0], expect: '11' }, { name: 'throws', args: [null, 0], expect: '0' }]
    const report = await runTests({ source, entry: 'pick', tests })
    expect(report).toMatchObject({ compiled: true, passed: 2, total: 4 })
    expect(report.results[2]).toMatchObject({ passed: false, actual: '10', expect: '11' })
    expect(report.results[3].error).toMatch(/TypeError/)
    expect(tests[0].args[0]).toEqual([1, 2])
    const hidden = await runTests({ source, entry: 'pick', tests: tests.slice(0, 3), reveal: false })
    expect(hidden.results.every(result => !('expect' in result) && !('actual' in result))).toBe(true)
    expect((await runTests({ source: 'oops(', entry: 'pick', tests })).compiled).toBe(false)
  })

  it('bounds console output', () => {
    const bounded = boundedConsole()
    for (let index = 0; index < LIMITS.logLines + 50; index++) bounded.console.log('line', index, { index })
    const output = bounded.output()
    expect(output.lines).toHaveLength(LIMITS.logLines)
    expect(output.truncated).toBe(true)
    expect(output.lines[0].line).toBe('line 0 {"index":0}')
  })
})

function fakeWorker(behaviour) {
  const worker = { terminated: false, terminate: vi.fn(() => { worker.terminated = true }), postMessage: vi.fn(message => behaviour(worker, message)) }
  return worker
}

describe('playground runner', () => {
  it('resolves with the worker report and always terminates the worker', async () => {
    const worker = fakeWorker((self, message) => queueMicrotask(() => self.onmessage({ data: { compiled: true, passed: message.tests.length, total: message.tests.length } })))
    const { promise } = runInWorker({ source: 's', entry: 'f', tests: [{ name: 'a', args: [], expect: 1 }] }, { createWorker: () => worker })
    await expect(promise).resolves.toMatchObject({ passed: 1, total: 1 })
    expect(worker.terminate).toHaveBeenCalled()
  })

  it('stops a run that exceeds the time limit and supports cancel', async () => {
    vi.useFakeTimers()
    try {
      const stuck = fakeWorker(() => {})
      const run = runInWorker({ source: 's', entry: 'f', tests: [] }, { createWorker: () => stuck, timeoutMs: 1000 })
      const check = expect(run.promise).rejects.toThrow('Stopped after 1 seconds')
      vi.advanceTimersByTime(1001)
      await check
      expect(stuck.terminated).toBe(true)
      const other = fakeWorker(() => {})
      const cancelled = runInWorker({ source: 's', entry: 'f', tests: [] }, { createWorker: () => other })
      cancelled.cancel()
      await expect(cancelled.promise).rejects.toThrow('Run cancelled.')
      expect(other.terminated).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('refuses to run learner code without a worker', async () => {
    const original = globalThis.Worker
    delete globalThis.Worker
    try {
      await expect(runInWorker({ source: 's', entry: 'f', tests: [] }).promise).rejects.toThrow(/cannot run code in a separate worker/)
    } finally {
      if (original) globalThis.Worker = original
    }
  })

  it('explains common errors in plain language', () => {
    expect(explainError('ReferenceError: x is not defined')).toMatch(/declared/)
    expect(explainError('TypeError: Cannot mix BigInt and other types, use explicit conversions')).toMatch(/BigInt/)
    expect(explainError('Stopped after 4 seconds.')).toMatch(/loop/)
    expect(explainError('something else')).toBe('')
  })
})
