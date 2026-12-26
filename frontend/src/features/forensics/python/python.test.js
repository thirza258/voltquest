// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installMemoryStorage } from '../../../test-utils/localStorage.js'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import lab from '@content/digital-forensics-python.json'
import { createEditorKeys } from './editorKeys.js'
import { readPythonResults, savePythonResult } from './results.js'
import { loadMounts, runPython } from './runner.js'

const packs = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../content/digital-forensics/packs')
const fetchBytes = async id => new Uint8Array(fs.readFileSync(path.join(packs, `${id}.zip`)))
const fakeWorker = behaviour => { const worker = { terminate: vi.fn(), postMessage: vi.fn(message => behaviour?.(worker, message)) }; return worker }
const job = { url: '/pyodide/x/', modules: {}, mounts: [], mode: 'check' }

describe('evidence for the Python lab', () => {
  it('hands out every mounted file with the size and hash that the page shows', async () => {
    for (const exercise of lab.exercises) {
      const mounts = await loadMounts(exercise.mounts, { fetchBytes })
      expect(mounts.map(item => [item.name, item.bytes.length])).toEqual(exercise.mounts.map(item => [item.as, item.size]))
      expect(new Set(mounts.map(item => item.name)).size).toBe(mounts.length)
    }
  })
  it('does not start with evidence that differs from its record', async () => {
    const [mount] = lab.exercises[0].mounts
    await expect(loadMounts([{ ...mount, sha256: '0'.repeat(64) }], { fetchBytes })).rejects.toThrow(/does not match its recorded SHA-256/)
    await expect(loadMounts([{ ...mount, path: 'evidence/none' }], { fetchBytes })).rejects.toThrow(/is not in the evidence pack/)
  })
})

describe('Python runner', () => {
  it('reports each stage and ends the worker with the result', async () => {
    const stages = [], worker = fakeWorker((self, message) => queueMicrotask(() => { self.onmessage({ data: { stage: 'run' } }); self.onmessage({ data: { stage: 'done', report: { mode: message.mode } } }) }))
    await expect(runPython(job, { createWorker: () => worker, onStage: stage => stages.push(stage) }).promise).resolves.toMatchObject({ report: { mode: 'check' } })
    expect(stages).toEqual(['load', 'run'])
    expect(worker.terminate).toHaveBeenCalledOnce()
  })
  it('ends a run on failure, on a time limit and on request', async () => {
    const failing = fakeWorker(self => queueMicrotask(() => self.onmessage({ data: { stage: 'failed', message: 'No memory' } })))
    await expect(runPython(job, { createWorker: () => failing }).promise).rejects.toThrow('No memory')
    vi.useFakeTimers()
    try {
      const slow = fakeWorker(), loading = runPython(job, { createWorker: () => slow, limits: { loadMs: 100, runMs: 1000 } })
      const failed = expect(loading.promise).rejects.toThrow(/could not be loaded in time/)
      vi.advanceTimersByTime(101); await failed
      const looping = fakeWorker(self => self.onmessage({ data: { stage: 'run' } })), run = runPython(job, { createWorker: () => looping, limits: { loadMs: 100, runMs: 1000 } })
      const stopped = expect(run.promise).rejects.toThrow('Stopped after 1 seconds')
      vi.advanceTimersByTime(1001); await stopped
      for (const worker of [slow, looping]) expect(worker.terminate).toHaveBeenCalled()
    } finally { vi.useRealTimers() }
    const open = fakeWorker(), cancelled = runPython(job, { createWorker: () => open })
    cancelled.cancel()
    await expect(cancelled.promise).rejects.toThrow('Run stopped.')
    expect(open.terminate).toHaveBeenCalled()
  })
  it('does not run Python outside a worker', async () => {
    const original = globalThis.Worker
    delete globalThis.Worker
    try { await expect(runPython(job).promise).rejects.toThrow(/cannot run a separate worker/) } finally { if (original) globalThis.Worker = original }
  })
})

describe('results', () => {
  beforeEach(installMemoryStorage)
  it('keeps the best result of each exercise', () => {
    savePythonResult('a', { passed: true, hidden: false })
    savePythonResult('a', { passed: true, hidden: true })
    savePythonResult('a', { passed: false, hidden: false })
    expect(readPythonResults()).toEqual({ a: { passed: true, hidden: true } })
    localStorage.setItem('vq.forensics.python', '[1]')
    expect(readPythonResults()).toEqual({})
  })
})

describe('editor keys', () => {
  const press = (box, key, options = {}) => { const event = { key, target: box, preventDefault: vi.fn(), ...options }; return event }
  const box = (value, start, end = start) => { const element = document.createElement('textarea'); element.value = value; element.setSelectionRange(start, end); return element }

  it('indents to the next stop and by whole lines', () => {
    const keys = createEditorKeys(), one = box('  x', 2)
    keys(press(one, 'Tab')); expect(one.value).toBe('    x')
    const many = box('a\nb\nc', 0, 3)
    keys(press(many, 'Tab')); expect(many.value).toBe('    a\n    b\nc')
    keys(press(many, 'Tab', { shiftKey: true })); expect(many.value).toBe('a\nb\nc')
  })
  it('keeps the indentation on Enter and adds a level after a colon', () => {
    const keys = createEditorKeys(), body = box('    if x:', 9)
    keys(press(body, 'Enter')); expect(body.value).toBe('    if x:\n        ')
    const plain = box('x = 1', 5), event = press(plain, 'Enter')
    keys(event); expect(event.preventDefault).not.toHaveBeenCalled()
    const note = box('if x:  # why', 12)
    keys(press(note, 'Enter')); expect(note.value).toBe('if x:  # why\n    ')
  })
  it('lets the keyboard leave the editor after Escape', () => {
    const keys = createEditorKeys(), element = box('x', 1)
    keys(press(element, 'Escape'))
    const leaving = press(element, 'Tab'), next = press(element, 'Tab')
    keys(leaving); expect(leaving.preventDefault).not.toHaveBeenCalled()
    keys(next); expect(next.preventDefault).toHaveBeenCalled()
  })
})
