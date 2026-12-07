import { afterAll, describe, expect, it } from 'vitest'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyzeConfig } from '../../engine/labeling/config.js'
import { boxAgreement, choiceAgreement } from '../../engine/labeling/agreement.js'
import { CONFIGS, presetFor, PRESET_IDS } from '../../engine/labeling/presets.js'
import { AGREEMENT_PY, CONVERT_YOLO_PY, IMPORT_PREDICTIONS_PY, MODEL_PY, SDK_PY, TRAIN_PY, UNCERTAINTY_PY, WEBHOOK_PY } from './scripts.js'
import { getLabFiles } from './companions.js'

// These tests run the stdlib-only scripts that learners download, with a real Python 3 interpreter.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voltquest-labeling-'))
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))
const golden = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../engine/labeling/golden')
function write(name, text) { const file = path.join(dir, name); fs.writeFileSync(file, text); return file }
function python(args, options = {}) {
  const result = spawnSync('python3', args, { encoding: 'utf8', timeout: 30000, ...options })
  expect(result.status, result.stderr).toBe(0)
  return result.stdout
}

describe('lab pack scripts', () => {
  it('compiles every Python file shipped in any pack', () => {
    for (const [name, source] of Object.entries({ AGREEMENT_PY, CONVERT_YOLO_PY, UNCERTAINTY_PY, WEBHOOK_PY, TRAIN_PY, SDK_PY, MODEL_PY, IMPORT_PREDICTIONS_PY })) {
      python(['-m', 'py_compile', write(`${name}.py`, source)])
    }
  })

  it('agreement.py reports the same kappa and box F1 as the studio', () => {
    const tasks = presetFor('ls-agreement').tasks
    const output = python([write('agreement.py', AGREEMENT_PY), write('two.json', JSON.stringify(tasks))])
    const status = choiceAgreement(tasks, 'status', '2', '3'), boxes = boxAgreement(tasks, 'objects', '2', '3')
    expect(output).toContain(`annotators 2 vs 3: n=6 observed=${status.observed.toFixed(3)} chance=${status.expected.toFixed(3)} kappa=${status.kappa.toFixed(3)}`)
    expect(output).toContain(`annotators 2 vs 3: boxes 16/15 matched=${boxes.matched} precision=${boxes.precision.toFixed(3)} recall=${boxes.recall.toFixed(3)} f1=${boxes.f1.toFixed(3)} mean_iou=${boxes.meanIoU.toFixed(3)}`)
    const quality = python([write('agreement.py', AGREEMENT_PY), write('quality.json', JSON.stringify(presetFor('ls-quality').tasks))])
    expect(quality).toContain('gold accuracy 2: 6/8 = 0.750')
    expect(quality).toContain('gold accuracy 3: 4/8 = 0.500')
    const gold = JSON.parse(getLabFiles({ id: 'ls-quality', title: '', steps: [], expected: '' })['gold-tickets.json'])
    const mine = presetFor('ls-quality').tasks.map((task, index) => ({ ...task, annotations: [{ completed_by: 1, was_cancelled: false, result: [{ from_name: 'area', to_name: 'ticket', type: 'choices', value: { choices: [index === 2 ? 'Other' : gold[index].label] } }] }] }))
    const scored = python([path.join(dir, 'agreement.py'), write('mine.json', JSON.stringify(mine)), '--gold', write('gold.json', JSON.stringify(gold))])
    expect(scored).toContain(`miss 1: task 3 (${gold[2].ref_id}) chose Other, gold is ${gold[2].label}`)
    expect(scored).toContain('gold file accuracy 1: 19/20 = 0.950')
  })

  it('convert_yolo.py writes the numbers Label Studio 1.23.2 exported', () => {
    const out = path.join(dir, 'yolo')
    python([write('convert_yolo.py', CONVERT_YOLO_PY), path.join(golden, 'boxes', 'json.json'), out])
    expect(fs.readFileSync(path.join(out, 'classes.txt'), 'utf8')).toBe(fs.readFileSync(path.join(golden, 'boxes', 'yolo', 'classes.txt'), 'utf8'))
    for (const file of fs.readdirSync(path.join(golden, 'boxes', 'yolo', 'labels'))) {
      const parse = text => text.trim().split('\n').map(line => line.split(' ').map(Number))
      const ours = parse(fs.readFileSync(path.join(out, 'labels', file), 'utf8')), theirs = parse(fs.readFileSync(path.join(golden, 'boxes', 'yolo', 'labels', file), 'utf8'))
      expect(ours.length, file).toBe(theirs.length)
      ours.forEach((row, i) => row.forEach((value, j) => expect(value).toBeCloseTo(theirs[i][j], 12)))
    }
  })

  it('uncertainty_sampling.py ranks unlabeled tasks by ascending prediction score', () => {
    const tasks = [
      { id: 1, data: { text: 'a' }, annotations: [], predictions: [{ model_version: 'v1', score: 0.91, result: [] }] },
      { id: 2, data: { text: 'b' }, annotations: [], predictions: [{ model_version: 'v1', score: 0.42, result: [] }] },
      { id: 3, data: { text: 'c' }, annotations: [{ was_cancelled: false, result: [] }], predictions: [{ model_version: 'v1', score: 0.1, result: [] }] },
      { id: 4, data: { text: 'd' }, annotations: [{ was_cancelled: true, result: [] }], predictions: [{ model_version: 'v1', score: 0.55, result: [] }] },
    ]
    const output = python([write('uncertainty_sampling.py', UNCERTAINTY_PY), write('pred.json', JSON.stringify(tasks)), '--batch', '2'])
    expect(output.split('\n').slice(0, 3)).toEqual(['task 2\tscore 0.4200\tv1', 'task 4\tscore 0.5500\tv1', '3 unlabeled tasks with predictions; label the 2 least confident first'])
    // Label Studio 1.23.2's easy export lists predictions by id: the script explains, or reads predictions.json.
    const idOnly = tasks.map(task => ({ ...task, predictions: [task.id * 10] }))
    const refused = spawnSync('python3', [path.join(dir, 'uncertainty_sampling.py'), write('ids.json', JSON.stringify(idOnly))], { encoding: 'utf8' })
    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('lists predictions by id only')
    const file = write('predictions.json', JSON.stringify(tasks.map(task => ({ task: task.id, ...task.predictions[0] }))))
    expect(python([path.join(dir, 'uncertainty_sampling.py'), path.join(dir, 'ids.json'), '--predictions', file, '--batch', '1']).split('\n')[0]).toBe('task 2\tscore 0.4200\tv1')
  })

  it('webhook_receiver.py requires the secret, ignores duplicates and counts annotations', async () => {
    const port = 39000 + Math.floor(Math.random() * 2000)
    const server = spawn('python3', [write('webhook_receiver.py', WEBHOOK_PY), String(port)], { env: { ...process.env, WEBHOOK_SECRET: 'test-secret', TRAIN_EVERY: '2' } })
    try {
      await new Promise((resolve, reject) => { server.stdout.on('data', resolve); server.on('exit', code => reject(new Error(`exited ${code}`))); setTimeout(() => reject(new Error('timeout')), 10000) })
      const post = (body, auth = 'Bearer test-secret') => fetch(`http://127.0.0.1:${port}/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) }, body: JSON.stringify(body) })
      const created = { action: 'ANNOTATION_CREATED', annotation: { id: 7, updated_at: '2026-12-07T10:00:00Z', was_cancelled: false } }
      expect((await post(created, null)).status).toBe(401)
      expect((await post(created, 'Bearer wrong')).status).toBe(401)
      expect(await (await post(created)).json()).toMatchObject({ accepted: 'ANNOTATION_CREATED', annotations: 1, training_due: false })
      expect(await (await post(created)).json()).toMatchObject({ duplicate: true, annotations: 1 })
      expect(await (await post({ ...created, annotation: { ...created.annotation, id: 8 } })).json()).toMatchObject({ annotations: 2, training_due: true })
      expect(await (await post({ action: 'TASKS_CREATED' })).json()).toEqual({ ignored: 'TASKS_CREATED' })
    } finally { server.kill() }
  })
})

describe('lab pack contents', () => {
  it('ships a valid configuration and importable tasks for every course', () => {
    for (const id of PRESET_IDS) {
      const files = getLabFiles({ id, title: id, steps: ['a', 'b', 'c', 'd'], expected: 'x' })
      const report = analyzeConfig(files['label_config.xml'])
      expect(report.ok, id).toBe(true)
      const tasks = JSON.parse(files['tasks.json'])
      expect(tasks.length, id).toBeGreaterThan(0)
      for (const task of tasks) for (const annotation of task.annotations ?? []) expect(annotation, id).not.toHaveProperty('completed_by')
      expect(files['README.md']).toContain('Label Studio Community 1.23.2')
    }
    expect(analyzeConfig(getLabFiles({ id: 'ls-config', title: '', steps: [], expected: '' })['broken_config.xml']).ok).toBe(false)
    expect(getLabFiles({ id: 'ls-boxes', title: '', steps: [], expected: '' })['scenes/scene-01.svg']).toMatch(/^<svg /)
    expect(analyzeConfig(CONFIGS.entities).ok).toBe(true)
  })
})
