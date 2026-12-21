import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { installMemoryStorage } from '../../../test-utils/localStorage.js'
import { STUDIOS, TOOLS, TOOL_BY_COURSE, loadTool } from './registry.js'
import { defaultParams, experimentExport, fieldVisible, parseExperiment, publicResult, readSaved, recordRun, resolveParams, saveExperiment } from './experiments.js'
import { runTool } from './useLab.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const contentFile = path.resolve(here, '../../../../../content/cryptography.json')
const content = fs.existsSync(contentFile) ? JSON.parse(fs.readFileSync(contentFile, 'utf8')) : null

// Markers of private key material that must never appear in an export.
const PRIVATE_MARKERS = [/PRIVATE KEY/, /"d"\s*:\s*"[A-Za-z0-9_-]{20,}"/, /"(privateKey|secretKey|sharedSecret)"\s*:/]

describe('laboratory registry', () => {
  it('has eight studios and one tool per course, each in a known studio', () => {
    expect(STUDIOS.map(studio => studio.letter).join('')).toBe('ABCDEFGH')
    expect(TOOLS).toHaveLength(32)
    expect(new Set(TOOLS.map(tool => tool.id)).size).toBe(32)
    expect(new Set(TOOLS.map(tool => tool.course)).size).toBe(32)
    for (const tool of TOOLS) {
      expect(STUDIOS.some(studio => studio.id === tool.studio), tool.id).toBe(true)
      for (const label of tool.labels) expect(['toy', 'model', 'standard', 'production']).toContain(label)
    }
  })
})

describe.each(TOOLS.map(tool => [tool.id, tool]))('tool %s', id => {
  it('defines typed parameters, runs with its defaults and exports no secrets', async () => {
    installMemoryStorage()
    const tool = await loadTool(id)
    expect(typeof tool.run, `${id} needs run()`).toBe('function')
    expect(Array.isArray(tool.explain) && tool.explain.length >= 2, `${id} needs 2+ explanation paragraphs`).toBe(true)
    for (const [key, field] of Object.entries(tool.params)) {
      expect(['text', 'textarea', 'number', 'select', 'tabs', 'checkbox', 'mapping'], `${id}.${key}`).toContain(field.type)
      expect(field.label, `${id}.${key} label`).toBeTruthy()
      expect(field.default, `${id}.${key} default`).not.toBeUndefined()
      if (field.when) expect(typeof field.when(defaultParams(tool))).toBe('boolean')
    }
    const { params, errors } = resolveParams(tool, {})
    expect(errors, `${id} defaults must be valid`).toEqual({})
    const result = await runTool(tool, params)
    expect(result.summary.length).toBeGreaterThan(10)
    for (const action of tool.actions ?? []) {
      if (action.when && !action.when(params)) continue
      const withAction = await runTool(tool, params, { action: action.id })
      expect(withAction.summary, `${id} action ${action.id}`).toBeTruthy()
    }
    const exported = JSON.stringify(experimentExport(tool, params, result))
    for (const marker of PRIVATE_MARKERS) expect(exported, `${id} export`).not.toMatch(marker)
    for (const secret of result.secrets ?? []) {
      expect(String(secret).length).toBeGreaterThan(7)
      expect(exported.includes(String(secret)), `${id} exported a secret value`).toBe(false)
    }
    expect(JSON.stringify(publicResult(result))).not.toContain('"secret":true')
    if (result.trace) for (const step of result.trace) expect(step.title, `${id} trace step title`).toBeTruthy()
  })
})

describe('experiments', () => {
  it('coerces parameters, rejects out-of-range values and drops unknown keys', async () => {
    const tool = await loadTool('ciphers')
    expect(resolveParams(tool, { shift: '7', extra: 1 }).params).toMatchObject({ shift: 7 })
    expect(resolveParams(tool, { shift: '7', extra: 1 }).params).not.toHaveProperty('extra')
    expect(resolveParams(tool, { shift: 40 }).errors.shift).toMatch(/maximum/)
    expect(resolveParams(tool, { algorithm: 'enigma' }).errors.algorithm).toBeTruthy()
    expect(resolveParams(tool, { algorithm: 'affine', a: 13 }).errors._).toMatch(/shares a factor/)
    expect(fieldVisible(tool.params.rails, { algorithm: 'caesar' })).toBe(false)
  })
  it('saves settings only, round-trips an export and keeps a bounded notebook', async () => {
    installMemoryStorage()
    const tool = await loadTool('compare')
    const { params } = resolveParams(tool, {})
    const result = await runTool(tool, params)
    saveExperiment({ tool: 'compare', params, name: 'mine' })
    expect(readSaved()[0]).toMatchObject({ tool: 'compare', name: 'mine', params })
    expect(readSaved()[0]).not.toHaveProperty('result')
    const exported = JSON.stringify(experimentExport(tool, params, result, 'note'))
    expect(parseExperiment(exported, ['compare'])).toEqual({ tool: 'compare', params, notes: 'note' })
    expect(() => parseExperiment('{"format":"x"}', ['compare'])).toThrow()
    expect(publicResult({ summary: 's', outputs: [{ label: 'key', value: 'abc', secret: true }, { label: 'ok', value: 1n }], visual: { x: 1 } })).toEqual({ summary: 's', outputs: [{ label: 'ok', value: '1' }] })
    for (let i = 0; i < 120; i++) recordRun({ tool: 'compare', params, result })
    const { readNotebook } = await import('./experiments.js')
    expect(readNotebook()).toHaveLength(100)
  })
})

describe.runIf(content)('course lab presets', () => {
  it.each((content?.courses ?? []).map(course => [course.id, course]))('%s preset is valid for its tool and runs', async (id, course) => {
    expect(TOOL_BY_COURSE[id].id).toBe(course.lab.tool)
    const tool = await loadTool(course.lab.tool)
    for (const key of Object.keys(course.lab.preset)) expect(Object.keys(tool.params), `${id} preset key ${key}`).toContain(key)
    const { params, errors } = resolveParams(tool, course.lab.preset)
    expect(errors, `${id} preset`).toEqual({})
    const result = await runTool(tool, params)
    expect(result.summary).toBeTruthy()
  })
})
