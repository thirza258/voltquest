import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyzeConfig } from './config.js'
import { exportCoco, exportConll, exportCsv, exportJsonMin, exportVoc, exportYolo, pythonFloat, tokensAndTags, treebankSpans, ujsonDumps } from './convert.js'

// golden/<case>/ holds real exports downloaded from Label Studio 1.23.2 (heartexlabs/label-studio:1.23.2,
// bundled converter 2.1.2) on 2026-12-07 after importing the studio preset tasks. json.json is Label Studio's own
// JSON export, which is the input here; every other file is what Label Studio produced from it.
const golden = path.join(path.dirname(fileURLToPath(import.meta.url)), 'golden')
const read = (...parts) => fs.readFileSync(path.join(golden, ...parts), 'utf8')
const exists = (...parts) => fs.existsSync(path.join(golden, ...parts))
const CASES = fs.readdirSync(golden).filter(name => fs.statSync(path.join(golden, name)).isDirectory()).sort()

function close(actual, expected, at = '$') {
  if (typeof actual === 'number' && typeof expected === 'number') {
    expect(Math.abs(actual - expected), `${at}: ${actual} vs ${expected}`).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(expected)))
  } else if (Array.isArray(expected)) {
    expect(actual, at).toHaveLength(expected.length)
    expected.forEach((item, index) => close(actual[index], item, `${at}[${index}]`))
  } else if (expected && typeof expected === 'object') {
    expect(Object.keys(actual).sort(), at).toEqual(Object.keys(expected).sort())
    for (const key of Object.keys(expected)) close(actual[key], expected[key], `${at}.${key}`)
  } else expect(actual, at).toEqual(expected)
}

describe('exports match Label Studio 1.23.2 on the same JSON export', () => {
  it('covers five projects and every format Label Studio enabled for them', () => {
    expect(CASES).toEqual(['boxes', 'entities', 'inspection', 'polygons', 'tickets'])
  })
  for (const name of CASES) {
    const report = analyzeConfig(read(name, 'config.xml'))
    const tasks = JSON.parse(read(name, 'json.json'))
    it(`${name}: JSON_MIN and CSV`, () => {
      close(exportJsonMin(tasks, report), JSON.parse(read(name, 'json_min.json')))
      expect(exportCsv(tasks, report).split('\r\n')).toEqual(read(name, 'csv.csv').split(/\r?\n/))
    })
    if (exists(name, 'yolo')) it(`${name}: YOLO classes and label files (exact text)`, () => {
      const { files } = exportYolo(tasks, report)
      expect(files['classes.txt']).toBe(read(name, 'yolo', 'classes.txt'))
      const expected = fs.readdirSync(path.join(golden, name, 'yolo', 'labels')).sort()
      expect(Object.keys(files).filter(file => file.startsWith('labels/')).map(file => file.slice(7)).sort()).toEqual(expected)
      for (const file of expected) expect(files[`labels/${file}`], file).toBe(read(name, 'yolo', 'labels', file))
    })
    if (exists(name, 'coco.json')) it(`${name}: COCO categories, annotations and image sizes`, () => {
      const ours = exportCoco(tasks, report), theirs = JSON.parse(read(name, 'coco.json'))
      close(ours.categories, theirs.categories)
      close(ours.annotations, theirs.annotations)
      // file_name is the converter's downloaded copy (images/<hash>__scene.svg); the studio keeps the task URL.
      close(ours.images.map(({ file_name: _ours, ...image }) => image), theirs.images.map(({ file_name: _theirs, ...image }) => image))
    })
    if (exists(name, 'voc')) it(`${name}: Pascal VOC files, sizes and integer boxes`, () => {
      const { files } = exportVoc(tasks, report)
      const expected = fs.readdirSync(path.join(golden, name, 'voc')).filter(file => file.endsWith('.xml')).sort()
      expect(Object.keys(files).map(file => file.slice('Annotations/'.length)).sort()).toEqual(expected)
      const strip = text => text.replace(/<filename>[^<]*<\/filename>/, '').replace(/\s+/g, '')
      for (const file of expected) expect(strip(files[`Annotations/${file}`])).toBe(strip(read(name, 'voc', file)))
    })
    if (exists(name, 'conll2003.conll')) it(`${name}: CONLL2003 text`, () => {
      expect(exportConll(tasks, report)).toBe(read(name, 'conll2003.conll'))
    })
  }

  it('reproduces the surprising cases learners must recognise', () => {
    // A Choices result listed before the boxes makes Label Studio's VOC export skip every image.
    expect(exists('inspection', 'voc', '.exported')).toBe(true)
    expect(Object.keys(exportVoc(JSON.parse(read('inspection', 'json.json')), analyzeConfig(read('inspection', 'config.xml'))).files)).toEqual([])
    // Skipped annotations disappear from converter formats; each remaining annotation is its own row.
    const tasks = JSON.parse(read('tickets', 'json.json')), report = analyzeConfig(read('tickets', 'config.xml'))
    const annotations = tasks.flatMap(task => task.annotations)
    expect(annotations.some(item => item.was_cancelled)).toBe(true)
    expect(exportJsonMin(tasks, report)).toHaveLength(annotations.filter(item => !item.was_cancelled).length)
  })
})

describe('Python-compatible formatting and tokenization', () => {
  it('prints floats the way Python repr does', () => {
    expect([0.5, 1, 0.3125, 1e-5, 0.0001, 2.5e-7, 12].map(pythonFloat)).toEqual(['0.5', '1.0', '0.3125', '1e-05', '0.0001', '2.5e-07', '12.0'])
    expect(ujsonDumps({ url: '/data/local-files/?d=a/b.svg', n: [1, 2] })).toBe('{"url":"\\/data\\/local-files\\/?d=a\\/b.svg","n":[1,2]}')
  })
  it('splits tokens like NLTK Treebank patched by Label Studio and tags spans with BIO', () => {
    const text = 'Soil Probe 3 in Greenhouse B reported 41% moisture.'
    expect(treebankSpans(text).map(([start, end]) => text.slice(start, end))).toEqual(['Soil', 'Probe', '3', 'in', 'Greenhouse', 'B', 'reported', '41', '%', 'moisture', '.'])
    expect(treebankSpans('Fan/pump: (spare), done').map(([s, e]) => 'Fan/pump: (spare), done'.slice(s, e))).toEqual(['Fan', '/', 'pump', ':', '(', 'spare', ')', ',', 'done'])
    const { tags } = tokensAndTags(text, [{ start: 0, end: 12, labels: ['Device'] }, { start: 38, end: 50, labels: ['Measurement'] }])
    expect(tags).toEqual(['B-Device', 'I-Device', 'I-Device', 'O', 'O', 'O', 'O', 'B-Measurement', 'I-Measurement', 'I-Measurement', 'O'])
  })
})
