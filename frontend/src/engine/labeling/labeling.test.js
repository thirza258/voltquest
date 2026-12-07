import { describe, expect, it } from 'vitest'
import { analyzeConfig, checkTasks } from './config.js'
import { boxAgreement, choiceAgreement, cohenKappa, fleissKappa, goldAccuracy, iou, majorityVote, matchBoxes, spanAgreement } from './agreement.js'
import { DIALOGUES, MAINTENANCE_LOGS, SCENES, SCENE_SIZE, SIGNALS, TICKETS, TICKET_LABELS } from './fixtures.js'
import { evaluate, predictionFor, rankByUncertainty, simulateLearningCurve, STRATEGIES, stratifiedSplit, trainNaiveBayes } from './model.js'
import { CONFIGS, EVALUATION_TICKETS, GOLD, PRESET_IDS, presetFor } from './presets.js'
import { choicesResult, createIdGenerator, rectangleResult, spanResult, toPixels, validateResults } from './results.js'
import { sceneShapes, sceneSvg } from './scenes.js'
import { localFilesUrl, parseTasks } from './tasks.js'

describe('practice fixtures and presets', () => {
  it('has 96 distinct tickets, balanced classes and a balanced held-out evaluation set', () => {
    expect(TICKETS).toHaveLength(96)
    expect(new Set(TICKETS.map(ticket => ticket.text)).size).toBe(96)
    for (const label of TICKET_LABELS) {
      expect(TICKETS.filter(ticket => ticket.label === label)).toHaveLength(24)
      expect(EVALUATION_TICKETS.filter(ticket => ticket.label === label)).toHaveLength(6)
    }
  })

  it('keeps span, scene and signal gold data inside its source', () => {
    for (const log of MAINTENANCE_LOGS) for (const span of log.spans) expect(log.text.slice(span.start, span.end)).toBe(span.text)
    for (const scene of SCENES) {
      for (const box of scene.boxes) expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= SCENE_SIZE.width && box.y + box.height <= SCENE_SIZE.height, scene.id).toBe(true)
      expect(sceneSvg(scene)).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="640" height="480"/)
      expect(sceneShapes(scene).length).toBeGreaterThan(20)
    }
    for (const signal of SIGNALS) expect(signal.series.temperature).toHaveLength(120)
    expect(DIALOGUES.every(item => ['left', 'right'].includes(item.preferred))).toBe(true)
  })

  it('gives every course a preset whose configuration and tasks are consistent', () => {
    expect(PRESET_IDS).toHaveLength(19)
    for (const id of PRESET_IDS) {
      const preset = presetFor(id)
      const report = analyzeConfig(preset.config)
      if (id === 'ls-config') { expect(report.ok).toBe(false); continue }
      expect(report.ok, id).toBe(true)
      expect(report.warnings, id).toEqual([])
      expect(checkTasks(report, preset.tasks), id).toEqual([])
      for (const task of preset.tasks) for (const annotation of task.annotations) expect(validateResults(report, task, annotation.result), `${id} task ${task.id}`).toEqual([])
    }
    const exportPreset = presetFor('ls-export', 'entities')
    expect(exportPreset.variants.map(item => item.id)).toEqual(['boxes', 'entities'])
    expect(exportPreset.config).toBe(CONFIGS.entities)
    expect(presetFor('ls-quality').tasks.flatMap(task => task.annotations).some(annotation => annotation.completed_by === GOLD && annotation.ground_truth)).toBe(true)
    const copy = presetFor('ls-training'); copy.tasks.length = 0
    expect(presetFor('ls-training').tasks).toHaveLength(72)
  })

  it('reports the import mistakes planted in the import preset', () => {
    const preset = presetFor('ls-import')
    const report = analyzeConfig(preset.config)
    const broken = parseTasks(preset.draftTasks, report)
    expect(broken.tasks).toBeNull()
    expect(broken.findings[0].message).toBe('Task JSON is not valid JSON: line 7 ends with a trailing comma before ] or }, which JSON does not allow.')
    const fixed = parseTasks(preset.draftTasks.replace(/,\s*\]$/, ']'), report)
    expect(fixed.tasks).toHaveLength(4)
    expect(fixed.tasks[1].data).toEqual({ text: 'Battery drops to 20% overnight.', ref_id: 'T-102' })
    expect(fixed.findings.map(item => item.message)).toEqual([
      'Task 3: data.text is missing, so <Text name="ticket"> will be empty.',
      'Task 4 prediction: Result 1: from_name "category" is not a control in the configuration.',
    ])
    expect(localFilesUrl('/label-studio/files', '/label-studio/files/voltquest/scenes/scene-01.svg')).toEqual({ ok: true, url: '/data/local-files/?d=voltquest/scenes/scene-01.svg', relative: 'voltquest/scenes/scene-01.svg' })
    expect(localFilesUrl('/label-studio/files', '/home/me/scene-01.svg').ok).toBe(false)
  })
})

describe('results', () => {
  it('stores image geometry as percentages that convert back to the drawn pixels', () => {
    const id = createIdGenerator(1)
    const box = rectangleResult({ id: id(), control: 'objects', object: 'image', size: SCENE_SIZE, box: { x: 176, y: 120, width: 272, height: 196 }, labels: ['Drone'] })
    expect(box).toMatchObject({ type: 'rectanglelabels', original_width: 640, original_height: 480, value: { x: 27.5, y: 25, width: 42.5, rotation: 0 } })
    expect(toPixels(box.value.height, 480)).toBeCloseTo(196, 8)
    expect(id()).toMatch(/^[A-Za-z0-9_-]{10}$/)
  })
  it('rejects results that do not fit the configuration or the task text', () => {
    const report = analyzeConfig(CONFIGS.entities), task = { data: { text: MAINTENANCE_LOGS[0].text } }
    const span = spanResult({ id: 'a', control: 'entity', object: 'log', text: task.data.text, start: 24, end: 36, labels: ['Component'] })
    expect(validateResults(report, task, [span])).toEqual([])
    expect(validateResults(report, task, [{ ...span, value: { ...span.value, text: 'battery' } }])).toEqual(['Result 1: text[24:36] is "battery pack", not "battery".'])
    expect(validateResults(report, task, [{ ...span, value: { ...span.value, labels: ['Person'] } }])).toEqual(['Result 1: "Person" is not a label of entity.'])
    const tickets = analyzeConfig(CONFIGS.tickets)
    expect(validateResults(tickets, { data: { text: 'x' } }, [])).toEqual(['area is required but has no result.'])
    expect(validateResults(tickets, { data: { text: 'x' } }, [choicesResult({ id: 'c', control: 'area', object: 'ticket', choices: ['Battery', 'Sensor'] })])).toEqual(['Result 1: area allows one choice, but 2 are stored.'])
  })
})

describe('agreement measures', () => {
  it('computes Cohen\'s kappa, Fleiss\' kappa and IoU with textbook values', () => {
    // 20 items, 16 agreements, both annotators 10 yes / 10 no → p_o 0.8, p_e 0.5, kappa 0.6.
    const pairs = [...Array(8).fill(['yes', 'yes']), ...Array(8).fill(['no', 'no']), ...Array(2).fill(['yes', 'no']), ...Array(2).fill(['no', 'yes'])]
    const result = cohenKappa(pairs)
    expect(result.observed).toBeCloseTo(0.8, 10)
    expect(result.expected).toBeCloseTo(0.5, 10)
    expect(result.kappa).toBeCloseTo(0.6, 10)
    expect(cohenKappa([['a', null], ['a', 'a']]).excluded).toBe(1)
    expect(fleissKappa([['a', 'a', 'a'], ['b', 'b', 'b']])).toBe(1)
    expect(iou({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 0, width: 10, height: 10 })).toBeCloseTo(50 / 150, 12)
    const matched = matchBoxes([{ label: 'Drone', x: 0, y: 0, width: 10, height: 10 }], [{ label: 'Drone', x: 1, y: 0, width: 10, height: 10 }, { label: 'Battery', x: 0, y: 0, width: 10, height: 10 }])
    expect(matched.matches).toHaveLength(1)
    expect(matched.unmatchedRight).toHaveLength(1)
  })

  it('compares the agreement preset\'s two annotators on status and boxes', () => {
    const tasks = presetFor('ls-agreement').tasks
    const status = choiceAgreement(tasks, 'status', '2', '3')
    expect(status.n).toBe(6)
    expect(status.disagreements.map(item => item.task)).toEqual([2, 5])
    const boxes = boxAgreement(tasks, 'objects', '2', '3')
    expect(boxes.boxesA).toBe(16)
    expect(boxes.boxesB).toBe(15)
    expect(boxes.recall).toBeLessThan(1)
    expect(boxes.meanIoU).toBeGreaterThan(0.5)
  })

  it('scores gold tasks, spans and majority votes from the quality and entity presets', () => {
    const quality = presetFor('ls-quality').tasks
    const gold = goldAccuracy(quality, 'area')
    expect(gold['2']).toMatchObject({ correct: 6, total: 8 })
    expect(gold['3']).toMatchObject({ correct: 4, total: 8 })
    expect(majorityVote(quality, 'area').filter(item => item.tie).map(item => item.task)).toEqual([8, 12, 16, 19])
    const entities = presetFor('ls-ner').tasks.map(task => ({ ...task, annotations: [...task.annotations, { ...task.annotations[0], completed_by: 1, ground_truth: false }] }))
    expect(spanAgreement(entities, 'entity', '1', '9').exact.f1).toBe(1)
  })
})

describe('text classifier and active learning', () => {
  const pool = TICKETS.slice(0, 72)
  it('trains deterministically and reports per-class metrics and a confusion matrix', () => {
    const model = trainNaiveBayes(pool)
    const score = evaluate(model, EVALUATION_TICKETS)
    expect(score.support).toBe(24)
    expect(score.accuracy).toBeCloseTo(0.75, 10)
    expect(score.confusion.matrix.flat().reduce((sum, value) => sum + value, 0)).toBe(24)
    expect(evaluate(trainNaiveBayes(pool), EVALUATION_TICKETS)).toEqual(score)
    expect(() => trainNaiveBayes([{ text: 'a', label: 'x' }])).toThrow(/two classes/)
  })
  it('loses accuracy when a fifth of the training labels are wrong', () => {
    const preset = presetFor('ls-training')
    const noisy = preset.tasks.filter(task => task.annotations.length).map(task => ({ text: task.data.text, label: task.annotations[0].result[0].value.choices[0] }))
    const clean = pool.slice(0, 40)
    const labels = ['Battery', 'Connectivity', 'Other', 'Sensor']
    expect(noisy.filter((item, index) => item.label !== clean[index].label)).toHaveLength(8)
    expect(evaluate(trainNaiveBayes(noisy, { labels }), EVALUATION_TICKETS).macroF1).toBeLessThan(evaluate(trainNaiveBayes(clean, { labels }), EVALUATION_TICKETS).macroF1)
  })
  it('ranks uncertain tasks first and builds Label Studio predictions', () => {
    const model = trainNaiveBayes(pool.slice(0, 16))
    for (const strategy of Object.keys(STRATEGIES)) {
      const ranked = rankByUncertainty(model, pool.slice(16), strategy)
      expect(ranked[0].uncertainty).toBeGreaterThanOrEqual(ranked.at(-1).uncertainty)
    }
    const prediction = predictionFor(model, pool[20].text, { control: 'area', object: 'ticket', modelVersion: 'studio-nb-v1', id: 'p1' })
    expect(prediction).toMatchObject({ model_version: 'studio-nb-v1', result: [{ from_name: 'area', to_name: 'ticket', type: 'choices' }] })
    expect(prediction.score).toBeCloseTo(Math.max(...Object.values(prediction.probabilities)), 4)
  })
  it('simulates equal label budgets for uncertainty and random sampling', () => {
    const split = stratifiedSplit(pool, item => item.label, 0.25, 3)
    expect(split.test).toHaveLength(20)
    const curve = simulateLearningCurve({ pool, test: EVALUATION_TICKETS, seedSize: 8, batchSize: 8, rounds: 6 })
    expect(curve.uncertainty.map(point => point.labeled)).toEqual([8, 16, 24, 32, 40, 48, 56])
    expect(curve.random.map(point => point.labeled)).toEqual([8, 16, 24, 32, 40, 48, 56])
  })
})
