import { CONFIGS, presetFor } from '../../engine/labeling/presets.js'
import { SCENES } from '../../engine/labeling/fixtures.js'
import { sceneSvg } from '../../engine/labeling/scenes.js'
import { AGREEMENT_PY, COMPOSE_YML, CONVERT_YOLO_PY, ENV_EXAMPLE, IMPORT_PREDICTIONS_PY, MODEL_PY, REQUIREMENTS, SDK_PY, TRAIN_PY, UNCERTAINTY_PY, WEBHOOK_PY } from './scripts.js'
import { TICKETS } from '../../engine/labeling/fixtures.js'

/**
 * Lab packs for local Label Studio work: README.md, label_config.xml, tasks.json and the course's
 * extra files. tasks.json holds data (and predictions where a course needs them) but no annotations:
 * learners label in their own project. Label Studio rejects imported annotations whose completed_by
 * names a user that does not exist in the organization (verified on 1.23.2).
 */
const GUIDELINES = `# Support ticket guideline v1 (VoltQuest practice)

Choose the team that must act first. One label per ticket.

- Battery: charging, capacity, power drain, cells, chargers, power supply of the device itself.
- Connectivity: Wi-Fi, Bluetooth, LoRa, cellular, MQTT/HTTP delivery, pairing, the app or dashboard not
  receiving data because the link fails.
- Sensor: wrong, stuck, drifting, noisy or saturated measurements; calibration.
- Other: billing, orders, accounts, shipping, documentation, cosmetic damage, feature requests.

Edge cases
1. Two problems in one ticket: choose the one the customer reports as blocking; if unclear, the first one.
2. A broken charging port is Battery (it stops charging), a cracked enclosure is Other.
3. App behaviour that is not about data arriving (crashes, logins, display format) is Other.
4. Skip a ticket only if it is unreadable or not a support request, and write why in your notes.

Change log: v1 (2026-12-07) first version for the pilot.
`
const START = `# Start Label Studio 1.23.2 locally

Python 3.10 or newer:

    python3 -m venv .venv
    source .venv/bin/activate        # Windows: .venv\\Scripts\\activate
    python -m pip install label-studio==1.23.2
    label-studio start               # opens http://localhost:8080

Docker (the container runs as UID 1001; the mounted folder must be writable for it):

    mkdir -p mydata
    docker run -it -p 8080:8080 -v $(pwd)/mydata:/label-studio/data heartexlabs/label-studio:1.23.2

Sign up on the first page to create your account. Record what you run:

    curl http://localhost:8080/api/version

The 1.23.2 image reports backend 1.23.2+0.gdf96d79 while its package metadata says 1.23.0.
Back up the data directory (SQLite database and uploads) before every upgrade.
`
const dataOnly = tasks => tasks.map(({ data, predictions }) => ({ data, ...(predictions?.length ? { predictions } : {}) }))
const json = value => `${JSON.stringify(value, null, 2)}\n`
const scenes = () => Object.fromEntries(SCENES.map(scene => [scene.file, sceneSvg(scene)]))
const IMAGE_COURSES = ['ls-boxes', 'ls-segmentation', 'ls-agreement', 'ls-production', 'ls-export']
const USAGE = {
  'agreement.py': 'python agreement.py export.json [--iou 0.5] [--gold gold-tickets.json]',
  'convert_yolo.py': 'python convert_yolo.py export.json [out_dir]',
  'train_classifier.py': 'python -m pip install -r requirements.txt && python train_classifier.py export.json [--control area --object ticket --data-key text] [--test-ids test_ids.txt] [--model-version tfidf-lr-v2]',
  'import_predictions.py': 'LABEL_STUDIO_URL=http://localhost:8080 LABEL_STUDIO_API_KEY=<token> python import_predictions.py predictions.json',
  'uncertainty_sampling.py': 'python uncertainty_sampling.py export.json --predictions predictions.json [--batch 10]   (export with all tasks)',
  'sdk_pipeline.py': 'LABEL_STUDIO_URL=http://localhost:8080 LABEL_STUDIO_API_KEY=<token> python sdk_pipeline.py label_config.xml tasks.json',
  'webhook_receiver.py': 'WEBHOOK_SECRET=change-me python webhook_receiver.py 9100',
  'model.py': 'see the instructions at the top of model.py (label-studio-ml-backend, class NewModel)',
  'docker-compose.yml': 'cp .env.example .env, edit it, mkdir -p mydata files, then docker compose up -d',
}

function readme(course, files) {
  const images = IMAGE_COURSES.includes(course.id)
  return `# ${course.title}

VoltQuest lab pack for Label Studio Community 1.23.2. These files are for your own local Label Studio; VoltQuest's
browser studio is a teaching subset and does not run Label Studio.

## Files
${Object.keys(files).filter(name => !name.startsWith('scenes/')).map(name => `- ${name}`).join('\n')}${images ? '\n- scenes/*.svg — the 640 × 480 workbench images' : ''}

${Object.keys(files).some(name => USAGE[name]) ? `## Scripts
${Object.keys(files).filter(name => USAGE[name]).map(name => `- ${name}: ${USAGE[name]}`).join('\n')}
${files['gold-tickets.json'] ? '\ngold-tickets.json lists the reviewer answers for the practice tickets by ref_id. Label the tasks yourself, export JSON\nand run agreement.py with --gold to see your accuracy and every miss.\n' : ''}${files['import_predictions.py'] ? '\nA training round: export JSON → train_classifier.py writes predictions.json → import_predictions.py adds them →\nexport again with all tasks → uncertainty_sampling.py --predictions predictions.json lists the least confident\nunlabeled tasks (the easy export lists predictions by id only).\n' : ''}${files['webhook_receiver.py'] || files['model.py'] ? '\nLabel Studio 1.23.2 rejects ML backend and webhook URLs on loopback or private addresses by default\n(SSRF protection). For a local lab only, start it with ML_BLOCK_LOCAL_IP=false and USE_DEFAULT_BANNED_SUBNETS=false.\n' : ''}
` : ''}## Guided lab
${course.steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}

Expected result: ${course.expected}
${images ? `
## Serving the scene images
tasks.json points at /data/local-files/?d=voltquest/scenes/<scene>.svg. Start Label Studio with
LABEL_STUDIO_LOCAL_FILES_SERVING_ENABLED=true and LABEL_STUDIO_LOCAL_FILES_DOCUMENT_ROOT set to a folder that
contains voltquest/scenes/ (copy this pack's scenes/ there), then add a Local Files source storage in
Settings → Cloud Storage whose absolute path is that voltquest/scenes folder. Alternatively upload the SVGs
from the Data Manager for a small trial and keep the generated task URLs.
` : ''}
## Notes
- tasks.json contains data only: you create the annotations. If you import annotations from elsewhere, Label Studio
  rejects any whose completed_by names a user id or email that does not exist in your organization.
- Use a disposable project for experiments; delete it in Settings → Danger Zone when you are done.
`
}

/** @returns {Record<string, string>} exact filename-to-text entries for the course pack */
export function getLabFiles(course) {
  const preset = presetFor(course.id)
  const files = {}
  const config = course.id === 'ls-config' ? CONFIGS.tickets : preset.config
  files['label_config.xml'] = `${config}\n`
  const tasks = course.id === 'ls-import' ? presetFor('ls-foundations').tasks.slice(0, 4) : preset.tasks
  files['tasks.json'] = json(dataOnly(tasks))
  const extra = {
    'ls-foundations': { 'guidelines.md': GUIDELINES },
    'ls-install': { 'start-label-studio.md': START },
    'ls-import': {
      'tasks.csv': `text,ref_id,device\n${presetFor('ls-foundations').tasks.slice(0, 4).map(task => `"${task.data.text.replace(/"/g, '""')}",${task.data.ref_id},${task.data.device}`).join('\n')}\n`,
      'tasks-with-predictions.json': json(presetFor('ls-foundations').tasks.slice(0, 2).map(task => ({ data: task.data, predictions: [{ model_version: 'rules-v1', score: 0.55, result: [{ from_name: 'area', to_name: 'ticket', type: 'choices', value: { choices: [task.annotations[0].result[0].value.choices[0]] } }] }] }))),
    },
    'ls-config': { 'broken_config.xml': `${CONFIGS.broken}\n` },
    'ls-quality': { 'agreement.py': AGREEMENT_PY, 'guidelines.md': GUIDELINES, 'gold-tickets.json': json(presetFor('ls-quality').tasks.map(task => ({ ref_id: task.data.ref_id, label: TICKETS.find(ticket => ticket.id === task.data.ref_id).label }))) },
    'ls-agreement': { 'agreement.py': AGREEMENT_PY, 'two-annotators-export.json': json(presetFor('ls-agreement').tasks) },
    'ls-production': { 'docker-compose.yml': COMPOSE_YML, '.env.example': ENV_EXAMPLE },
    'ls-export': { 'convert_yolo.py': CONVERT_YOLO_PY, 'entities-tasks.json': json(dataOnly(presetFor('ls-export', 'entities').tasks)), 'entities_config.xml': `${CONFIGS.entities}\n` },
    'ls-training': { 'train_classifier.py': TRAIN_PY, 'requirements.txt': REQUIREMENTS },
    'ls-api': { 'sdk_pipeline.py': SDK_PY, 'webhook_receiver.py': WEBHOOK_PY },
    'ls-ml-assist': { 'model.py': MODEL_PY, 'predictions.json': json(presetFor('ls-ml-assist').tasks.slice(16, 20).map(task => ({ data: task.data, predictions: [{ model_version: 'keywords-v0', score: 0.5, result: [{ from_name: 'area', to_name: 'ticket', type: 'choices', value: { choices: ['Other'] } }] }] }))) },
    'ls-active-learning': { 'uncertainty_sampling.py': UNCERTAINTY_PY, 'train_classifier.py': TRAIN_PY, 'requirements.txt': REQUIREMENTS, 'import_predictions.py': IMPORT_PREDICTIONS_PY },
    'ls-capstone': { 'guidelines.md': GUIDELINES, 'agreement.py': AGREEMENT_PY, 'train_classifier.py': TRAIN_PY, 'requirements.txt': REQUIREMENTS, 'import_predictions.py': IMPORT_PREDICTIONS_PY, 'uncertainty_sampling.py': UNCERTAINTY_PY, 'sdk_pipeline.py': SDK_PY, 'webhook_receiver.py': WEBHOOK_PY, 'model.py': MODEL_PY, 'gold-tickets.json': json(presetFor('ls-capstone').tasks.filter(task => task.annotations.some(annotation => annotation.ground_truth)).map(task => ({ ref_id: task.data.ref_id, label: TICKETS.find(ticket => ticket.id === task.data.ref_id).label }))) },
  }[course.id] ?? {}
  Object.assign(files, extra)
  if (IMAGE_COURSES.includes(course.id)) Object.assign(files, scenes())
  return { 'README.md': readme(course, files), ...files }
}
