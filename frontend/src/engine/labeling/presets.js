import { DIALOGUES, FEEDBACK, MAINTENANCE_LOGS, SCENES, SCENE_SIZE, SIGNALS, TICKETS, TICKET_LABELS } from './fixtures.js'
import { choicesResult, createIdGenerator, rectangleResult, relationResult, spanResult } from './results.js'

/**
 * One practice-studio preset per course: a labeling configuration, Label Studio-format tasks
 * (some carrying annotations from fictional annotators) and the panel the studio opens on.
 * Annotators use integer ids, as Label Studio exports `completed_by` by default.
 */
export const LEARNER = 1
export const ANNOTATORS = { 1: 'You', 2: 'Ana', 3: 'Budi', 9: 'Reviewer (gold)' }
export const GOLD = 9

export const CONFIGS = {
  tickets: `<View>
  <Header value="Which team should handle this ticket?"/>
  <Text name="ticket" value="$text"/>
  <Choices name="area" toName="ticket" choice="single" showInline="true" required="true">
    <Choice value="Battery" hotkey="1"/>
    <Choice value="Connectivity" hotkey="2"/>
    <Choice value="Sensor" hotkey="3"/>
    <Choice value="Other" hotkey="4"/>
  </Choices>
</View>`,
  sentiment: `<View>
  <Header value="Choose text sentiment:"/>
  <Text name="text" value="$text"/>
  <Choices name="sentiment" toName="text" choice="single">
    <Choice value="Positive"/>
    <Choice value="Negative"/>
    <Choice value="Neutral"/>
  </Choices>
</View>`,
  feedback: `<View>
  <Text name="review" value="$text"/>
  <Header value="Topics (choose all that apply)"/>
  <Choices name="topics" toName="review" choice="multiple" showInline="true">
    <Choice value="Battery"/>
    <Choice value="Connectivity"/>
    <Choice value="Sensor"/>
    <Choice value="App"/>
  </Choices>
  <Header value="Overall sentiment"/>
  <Choices name="sentiment" toName="review" choice="single-radio" showInline="true" required="true" requiredMessage="Choose the overall sentiment.">
    <Choice value="Positive"/>
    <Choice value="Neutral"/>
    <Choice value="Negative"/>
  </Choices>
</View>`,
  entities: `<View>
  <Labels name="entity" toName="log">
    <Label value="Device" background="#0F766E"/>
    <Label value="Component" background="#7C3AED"/>
    <Label value="Measurement" background="#B45309"/>
    <Label value="Location" background="#1D4ED8"/>
  </Labels>
  <Text name="log" value="$text" granularity="word"/>
  <Relations>
    <Relation value="located_at"/>
    <Relation value="measured_on"/>
  </Relations>
</View>`,
  boxes: `<View>
  <Image name="image" value="$image" zoom="true"/>
  <RectangleLabels name="objects" toName="image" canRotate="false">
    <Label value="Battery" background="#B45309"/>
    <Label value="Drone" background="#0F766E"/>
    <Label value="Sensor" background="#7C3AED"/>
  </RectangleLabels>
</View>`,
  shapes: `<View>
  <Image name="image" value="$image" zoom="true"/>
  <PolygonLabels name="panels" toName="image">
    <Label value="Solar panel" background="#1D4ED8"/>
  </PolygonLabels>
  <KeyPointLabels name="rotors" toName="image">
    <Label value="Rotor" background="#BE123C"/>
  </KeyPointLabels>
</View>`,
  inspection: `<View>
  <Image name="image" value="$image"/>
  <Choices name="status" toName="image" choice="single" showInline="true">
    <Choice value="Ready"/>
    <Choice value="Needs repair"/>
  </Choices>
  <RectangleLabels name="objects" toName="image" canRotate="false">
    <Label value="Battery"/>
    <Label value="Drone"/>
    <Label value="Sensor"/>
  </RectangleLabels>
</View>`,
  signals: `<View>
  <TimeSeries name="ts" value="$series" valueType="json" timeColumn="time">
    <Channel column="temperature" legend="Temperature (C)"/>
  </TimeSeries>
  <TimeSeriesLabels name="events" toName="ts">
    <Label value="Spike"/>
    <Label value="Dropout"/>
    <Label value="Drift"/>
  </TimeSeriesLabels>
</View>`,
  dialogues: `<View>
  <Paragraphs name="prompt" value="$prompt" layout="dialogue" nameKey="author" textKey="text"/>
  <Header value="Which answer is better?"/>
  <Pairwise name="preference" toName="answer_a,answer_b"/>
  <Text name="answer_a" value="$answer_a"/>
  <Text name="answer_b" value="$answer_b"/>
  <Rating name="helpfulness" toName="prompt" maxRating="5"/>
  <TextArea name="rationale" toName="prompt" rows="2" placeholder="Why is it better?"/>
</View>`,
  broken: `<View>
  <Text name="ticket" value="text"/>
  <Choices name="ticket" toName="tiket" choice="single">
    <Choice value="Battery"/>
    <Choice value="Connectivity"/>
    <Choice value="Sensor"/>
  </Choices>
</View>`,
}

/** Tickets the model is evaluated on; they never appear in a preset's task list. */
export const EVALUATION_TICKETS = TICKETS.slice(72)
const POOL = TICKETS.slice(0, 72)
const MISTAKE = { Battery: 'Other', Connectivity: 'Other', Sensor: 'Battery', Other: 'Connectivity' }

function stamp(minutes) {
  return new Date(Date.UTC(2026, 11, 1, 9, 0, 0) + minutes * 60000).toISOString()
}
function annotation(id, by, result, minutes, extra = {}) {
  return { id, completed_by: by, result, was_cancelled: false, ground_truth: by === GOLD, created_at: stamp(minutes), updated_at: stamp(minutes), lead_time: 20 + (id % 17), ...extra }
}

function ticketTasks(items, { labeledBy = null, labeledCount = 0, mistakes = [], gold = [], second = null } = {}) {
  const ids = createIdGenerator(101)
  let annotationId = 1000
  return items.map((ticket, index) => {
    const annotations = []
    const choice = (by, label, minutes) => annotations.push(annotation(++annotationId, by, [choicesResult({ id: ids(), control: 'area', object: 'ticket', choices: [label] })], minutes))
    if (labeledBy && index < labeledCount) choice(labeledBy, mistakes.includes(index) ? MISTAKE[ticket.label] : ticket.label, index)
    if (second && index < labeledCount) choice(second.by, second.mistakes.includes(index) ? MISTAKE[ticket.label] : ticket.label, 200 + index)
    if (gold.includes(index)) choice(GOLD, ticket.label, 400 + index)
    return { id: index + 1, data: { text: ticket.text, ref_id: ticket.id, device: ticket.device }, annotations, predictions: [] }
  })
}

function sceneTasks(scenes, build) {
  const ids = createIdGenerator(303)
  let annotationId = 3000
  return scenes.map((scene, index) => ({ id: index + 1, data: { image: scene.path, ref_id: scene.id },
    annotations: build(scene, index, ids).map(([by, result, minutes]) => annotation(++annotationId, by, result, minutes)), predictions: [] }))
}
const boxResults = (scene, ids, { control = 'objects', jitter = 0, drop = [], relabel = {} } = {}) => scene.boxes
  .map((box, index) => ({ box, index }))
  .filter(({ index }) => !drop.includes(index))
  .map(({ box, index }) => {
    const shift = jitter * ((index % 2) ? 1 : -1)
    const moved = { x: Math.max(0, box.x + shift), y: Math.max(0, box.y + shift / 2), width: box.width + Math.abs(shift), height: box.height }
    return rectangleResult({ id: ids(), control, object: 'image', size: SCENE_SIZE, box: moved, labels: [relabel[index] ?? box.label] })
  })

function logTasks(withLearner = false, withGold = false) {
  const ids = createIdGenerator(505)
  let annotationId = 5000
  return MAINTENANCE_LOGS.map((log, index) => {
    const build = () => {
      const spans = log.spans.map(span => ({ span, result: spanResult({ id: ids(), control: 'entity', object: 'log', text: log.text, start: span.start, end: span.end, labels: [span.label] }) }))
      const relations = log.relations.map(relation => relationResult({ from: spans.find(item => item.span.text === relation.from).result.id, to: spans.find(item => item.span.text === relation.to).result.id, labels: [relation.label] }))
      return [...spans.map(item => item.result), ...relations]
    }
    const annotations = []
    if (withLearner) annotations.push(annotation(++annotationId, LEARNER, build(), index))
    if (withGold) annotations.push(annotation(++annotationId, GOLD, build(), 400 + index))
    return { id: index + 1, data: { text: log.text, ref_id: log.id }, annotations, predictions: [] }
  })
}

const BROKEN_TASKS = `[
  {"data": {"text": "Gateway loses Wi-Fi every evening.", "ref_id": "T-101"}},
  {"text": "Battery drops to 20% overnight.", "ref_id": "T-102"},
  {"data": {"ticket": "Humidity is stuck at 100 percent.", "ref_id": "T-103"}},
  {"data": {"text": "Please send an invoice for last month.", "ref_id": "T-104"},
   "predictions": [{"model_version": "rules-v1", "score": 0.55,
     "result": [{"from_name": "category", "to_name": "ticket", "type": "choices", "value": {"choices": ["Other"]}}]}]},
]`

function build(id) {
  switch (id) {
    case 'ls-foundations': return { config: CONFIGS.tickets, tasks: ticketTasks(POOL.slice(0, 12), { gold: [...Array(12).keys()] }), panel: 'quality' }
    case 'ls-install': return { config: CONFIGS.sentiment, tasks: FEEDBACK.slice(0, 5).map((item, index) => ({ id: index + 1, data: { text: item.text, ref_id: item.id }, annotations: [], predictions: [] })), panel: 'result' }
    case 'ls-import': return { config: CONFIGS.tickets, tasks: [], draftTasks: BROKEN_TASKS, panel: 'result', helper: 'local-files' }
    case 'ls-config': return { config: CONFIGS.broken, tasks: ticketTasks(POOL.slice(0, 3)), panel: 'result' }
    case 'ls-classification': return { config: CONFIGS.feedback, tasks: FEEDBACK.map((item, index) => ({ id: index + 1, data: { text: item.text, ref_id: item.id }, annotations: [], predictions: [] })), panel: 'result' }
    case 'ls-ner': return { config: CONFIGS.entities, tasks: logTasks(false, true), panel: 'quality' }
    case 'ls-boxes': return { config: CONFIGS.boxes, tasks: sceneTasks(SCENES, (scene, index, ids) => [[GOLD, boxResults(scene, ids), 400 + index]]), panel: 'quality' }
    case 'ls-segmentation': return { config: CONFIGS.shapes, tasks: sceneTasks(SCENES, () => []), panel: 'result' }
    case 'ls-media': return { config: CONFIGS.signals, tasks: SIGNALS.map((signal, index) => ({ id: index + 1, data: { series: signal.series, ref_id: signal.id }, annotations: [], predictions: [] })), panel: 'result' }
    case 'ls-llm': return { config: CONFIGS.dialogues, tasks: DIALOGUES.map((item, index) => ({ id: index + 1, data: { prompt: item.prompt, answer_a: item.answer_a, answer_b: item.answer_b, ref_id: item.id }, annotations: [], predictions: [] })), panel: 'result' }
    case 'ls-quality': return { config: CONFIGS.tickets, tasks: ticketTasks(POOL.slice(12, 32), { labeledBy: 2, labeledCount: 20, mistakes: [3, 11], second: { by: 3, mistakes: [3, 7, 15, 18] }, gold: [1, 3, 7, 9, 11, 15, 17, 18] }), panel: 'quality' }
    case 'ls-agreement': return { config: CONFIGS.inspection, panel: 'quality', tasks: sceneTasks(SCENES, (scene, index, ids) => {
      const status = value => choicesResult({ id: ids(), control: 'status', object: 'image', choices: [value] })
      const flip = value => value === 'Ready' ? 'Needs repair' : 'Ready'
      return [
        [2, [status(scene.status), ...boxResults(scene, ids, { jitter: 6 })], index],
        [3, [status([1, 4].includes(index) ? flip(scene.status) : scene.status), ...boxResults(scene, ids, { jitter: 18, drop: index === 2 ? [0] : [], relabel: index === 5 ? { 0: 'Sensor' } : {} })], 200 + index],
      ]
    }) }
    case 'ls-production': return { config: CONFIGS.boxes, tasks: [...sceneTasks(SCENES.slice(0, 3), () => []), { id: 4, data: { image: 's3://voltquest-labels/scenes/scene-07.svg', ref_id: 'scene-07' }, annotations: [], predictions: [] }], panel: 'result', helper: 'local-files' }
    case 'ls-export': return { panel: 'export', variants: [
      { id: 'boxes', title: 'Workbench inspection', config: CONFIGS.inspection, tasks: sceneTasks(SCENES, (scene, index, ids) => [[LEARNER, [choicesResult({ id: ids(), control: 'status', object: 'image', choices: [scene.status] }), ...boxResults(scene, ids)], index]]) },
      { id: 'entities', title: 'Maintenance log entities', config: CONFIGS.entities, tasks: logTasks(true, false) },
    ] }
    case 'ls-training': return { config: CONFIGS.tickets, tasks: ticketTasks(POOL, { labeledBy: 2, labeledCount: 40, mistakes: [2, 5, 9, 12, 17, 21, 26, 33] }), panel: 'model' }
    case 'ls-api': return { config: CONFIGS.tickets, tasks: ticketTasks(POOL.slice(0, 12)), panel: 'events' }
    case 'ls-ml-assist': return { config: CONFIGS.tickets, tasks: ticketTasks(POOL, { labeledBy: 2, labeledCount: 16 }), panel: 'model' }
    case 'ls-active-learning': return { config: CONFIGS.tickets, tasks: ticketTasks(POOL, { labeledBy: 2, labeledCount: 8 }), panel: 'model' }
    case 'ls-capstone': return { config: CONFIGS.tickets, tasks: ticketTasks(POOL, { labeledBy: 2, labeledCount: 8, gold: [8, 13, 19, 26, 31, 38, 44, 50, 57, 61, 66, 70] }), panel: 'model' }
    default: return null
  }
}

export const PRESET_IDS = ['ls-foundations', 'ls-install', 'ls-import', 'ls-config', 'ls-classification', 'ls-ner', 'ls-boxes', 'ls-segmentation',
  'ls-media', 'ls-llm', 'ls-quality', 'ls-agreement', 'ls-production', 'ls-export', 'ls-training', 'ls-api', 'ls-ml-assist', 'ls-active-learning', 'ls-capstone']

/** A fresh deep copy each call, so a studio can edit its tasks without changing the preset. */
export function presetFor(id, variant) {
  const preset = build(id)
  if (!preset) throw new Error(`Unknown practice preset ${id}`)
  const chosen = preset.variants ? preset.variants.find(item => item.id === variant) ?? preset.variants[0] : null
  return structuredClone({ id, variant: chosen?.id ?? null, variants: preset.variants?.map(item => ({ id: item.id, title: item.title })) ?? [],
    config: chosen?.config ?? preset.config, tasks: chosen?.tasks ?? preset.tasks, draftTasks: preset.draftTasks ?? null, panel: preset.panel, helper: preset.helper ?? null })
}

/** Gold label lookup for evaluation and the active learning oracle. */
export const TICKET_GOLD = Object.fromEntries(TICKETS.map(ticket => [ticket.id, ticket.label]))
export { TICKET_LABELS }
