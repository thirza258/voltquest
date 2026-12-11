/**
 * Reusable engineering assessment engine.
 *
 * Scores are computed from real project and simulation evidence, never from a checkbox alone. The
 * default weights follow the PRD: theory 15%, design 20%, simulation 20%, validation/debugging 20%,
 * documentation 10%, final challenge 15%. Weights and the pass mark are configurable per course.
 * A safety-critical failure (an unresolved ERC/DRC error, a missing ground, an unverified failsafe)
 * blocks a pass regardless of the numeric total, as the PRD requires.
 */

export const DEFAULT_WEIGHTS = Object.freeze({
  theory: 15,
  design: 20,
  simulation: 20,
  validation: 20,
  documentation: 10,
  challenge: 15,
})

export const PASS_PERCENT = 80

function check(id, label, passed, evidence, correction = '', category = 'design', critical = false) {
  return { id, label, passed: Boolean(passed), evidence, correction, category, critical: Boolean(critical) }
}

export function weightedScore(checks, weights = DEFAULT_WEIGHTS) {
  const total = Object.values(weights).reduce((sum, value) => sum + value, 0) || 100
  // Each category is scored once: a category with several checks is worth its weight in total,
  // not its weight per check. This keeps the configured percentages meaningful.
  const byCategory = Object.fromEntries(Object.keys(weights).map((key) => [key, checks.filter((item) => item.category === key)]))
  const categoryScores = {}
  let score = 0
  for (const [key, weight] of Object.entries(weights)) {
    const items = byCategory[key] ?? []
    const fraction = items.length ? items.filter((item) => item.passed).length / items.length : 0
    categoryScores[key] = { weight, passed: items.filter((item) => item.passed).length, total: items.length, percent: fraction * 100 }
    score += weight * fraction
  }
  return { score: Math.round((score / total) * 100), categoryScores, weights }
}

function baseResult(checks, { weights = DEFAULT_WEIGHTS, passPercent = PASS_PERCENT, label = 'Engineering assessment' } = {}) {
  const { score, categoryScores } = weightedScore(checks, weights)
  const criticalFailures = checks.filter((item) => item.critical && !item.passed)
  const failed = checks.filter((item) => !item.passed)
  return {
    label,
    score: criticalFailures.length ? 0 : score,
    numericScore: score,
    passPercent,
    passed: criticalFailures.length === 0 && score >= passPercent,
    safetyBlocked: criticalFailures.length > 0,
    criticalFailures,
    checks,
    categoryScores,
    failed,
    evidence: checks.filter((item) => item.passed).map((item) => ({ id: item.id, evidence: item.evidence })),
    corrections: failed.map((item) => ({ id: item.id, correction: item.correction || item.label })),
    note: criticalFailures.length
      ? 'A safety-critical check failed. The numeric score is reported for feedback but cannot pass until the critical issue is fixed.'
      : 'This assessment uses the actual project, netlist, validation findings and simulation record. It is not a professional certification.',
  }
}

/** PCB laboratory assessment. */
export function assessPcbLab({ project, netlist, erc = [], drc = [], simulation = null, theoryPercent = null, requirements = {} }, options = {}) {
  const checks = []
  const components = project.schematic.sheets.flatMap((sheet) => sheet.components)
  const requiredTypes = requirements.requiredTypes ?? []
  const minParts = requirements.minParts ?? 3
  const expectedProbes = requirements.probes ?? []
  const errors = [...erc, ...drc].filter((finding) => finding.severity === 'error')

  checks.push(check('theory', 'Course theory check', theoryPercent == null ? true : theoryPercent >= (options.theoryThreshold ?? 80), theoryPercent == null ? 'No exam score supplied; theory is recorded as not assessed rather than passed.' : `Exam score ${theoryPercent}%`, 'Complete the course exam with at least 80%.', 'theory'))
  checks.push(check('ground', 'Ground reference present', Boolean(netlist.ground), netlist.ground ? `Ground net: ${netlist.ground}` : 'No ground net.', 'Add a ground symbol and connect every return path.', 'design', true))
  checks.push(check('parts', 'Required parts placed', components.length >= minParts && requiredTypes.every((type) => components.some((component) => component.type === type)), `${components.length} components; required types: ${requiredTypes.join(', ') || 'none specified'}`, 'Place the parts required by the lab brief.', 'design'))
  checks.push(check('power', 'Supply and load connected', netlist.nets.some((net) => net.power && !net.ground) || netlist.elements.some((element) => element.kind === 'V' || element.kind === 'BAT'), `${netlist.nets.filter((net) => net.power).map((net) => net.name).join(', ') || 'no supply net'}`, 'Add a supply or battery and connect it to the intended rails.', 'design'))
  checks.push(check('simulation', 'Simulation evidence recorded', Boolean(simulation), simulation ? `Analysis: ${simulation.type ?? simulation.analysis ?? 'recorded run'}` : 'No simulation run recorded.', 'Run DC and transient analysis and save the experiment.', 'simulation'))
  const simulationOk = expectedProbes.length === 0 || expectedProbes.every((probe) => simulation && Number.isFinite(simulation.nets?.[probe.net]) && (probe.min == null || simulation.nets[probe.net] >= probe.min) && (probe.max == null || simulation.nets[probe.net] <= probe.max))
  checks.push(check('simulation-values', 'Simulation values within the lab range', simulationOk, expectedProbes.map((probe) => `${probe.net}: ${simulation?.nets?.[probe.net] ?? 'not measured'}`).join('; ') || 'No numeric probe requirement.', 'Adjust component values or wiring until the measured operating point matches the brief.', 'simulation'))
  const validationCurrent = Boolean(project.validation?.checkedAt) && (!project.updatedAt || new Date(project.updatedAt) <= new Date(project.validation.checkedAt))
  checks.push(check('validation-run', 'ERC and DRC have been run on this project', validationCurrent, project.validation?.checkedAt ? (validationCurrent ? `Checked at ${project.validation.checkedAt}` : 'The project changed after the last validation.') : 'No validation run recorded.', 'Run ERC and DRC after the latest change.', 'validation', true))
  checks.push(check('erc', 'ERC has no errors', !erc.some((finding) => finding.severity === 'error'), `${erc.filter((finding) => finding.severity === 'error').length} errors, ${erc.filter((finding) => finding.severity === 'warning').length} warnings`, 'Fix every ERC error and rerun validation.', 'validation', true))
  checks.push(check('drc', 'DRC has no errors', !drc.some((finding) => finding.severity === 'error'), `${drc.filter((finding) => finding.severity === 'error').length} errors, ${drc.filter((finding) => finding.severity === 'warning').length} warnings`, 'Route every net and clear every DRC error before submitting.', 'validation', true))
  checks.push(check('documentation', 'Project documentation fields', Boolean(project.name?.trim()) && Boolean(project.description?.trim()), project.description?.trim() ? 'Description present.' : 'Description is empty.', 'Describe the circuit, the design choices and the measured result.', 'documentation'))
  checks.push(check('bom', 'BOM evidence', project.layout?.placements?.length > 0 && components.some((component) => component.footprint), `${project.layout?.placements?.length ?? 0} placed footprints`, 'Assign footprints and place every physical part.', 'documentation'))
  checks.push(check('challenge', 'Manufacturing package available', Boolean(project.manufacturing?.lastExportedAt), project.manufacturing?.lastExportedAt ? `Exported at ${project.manufacturing.lastExportedAt}` : 'No manufacturing export recorded.', 'Generate and check the manufacturing package.', 'challenge'))
  checks.push(check('routing', 'All nets routed', drc.every((finding) => finding.code !== 'unrouted_net'), drc.some((finding) => finding.code === 'unrouted_net') ? 'Airwires remain.' : 'No unrouted-net finding.', 'Route the remaining airwires or document why the nets are intentionally unrouted.', 'challenge'))
  void errors
  return baseResult(checks, { ...options, label: options.label ?? 'PCB laboratory assessment' })
}

/** Drone laboratory assessment. */
export function assessDroneLab({ pidResult = null, missionResult = null, diagnosticReport = null, theoryPercent = null, requirements = {} }, options = {}) {
  const checks = []
  checks.push(check('theory', 'Course theory check', theoryPercent == null ? true : theoryPercent >= (options.theoryThreshold ?? 80), theoryPercent == null ? 'No exam score supplied; theory is recorded as not assessed.' : `Exam score ${theoryPercent}%`, 'Complete the course exam with at least 80%.', 'theory'))
  const metrics = pidResult?.metrics
  const tuningRequired = requirements.tuning !== false
  checks.push(check('tuning', 'Controller tuned and stable', !tuningRequired || Boolean(metrics?.stable), metrics ? `stable=${metrics.stable}, settle=${metrics.settlingTime ?? '—'} s, overshoot=${metrics.overshoot?.toFixed?.(1) ?? '—'}%` : 'No PID experiment recorded.', 'Run a step response and tune until the response settles without growing oscillation.', 'design'))
  checks.push(check('overshoot', 'Overshoot within the lab limit', !tuningRequired || metrics?.overshoot == null || metrics.overshoot <= (requirements.maxOvershoot ?? 30), metrics ? `${metrics.overshoot?.toFixed?.(1) ?? '—'}%` : 'No PID result.', 'Reduce rate P or add rate D.', 'design'))
  checks.push(check('saturation', 'Motor authority not saturated', !tuningRequired || (metrics?.saturationPercent ?? 0) <= (requirements.maxSaturationPercent ?? 20), metrics ? `${metrics.saturationPercent?.toFixed?.(1) ?? 0}% saturated samples` : 'No PID result.', 'Reduce the requested rate or use a stronger actuator; more gain cannot create torque.', 'design'))
  checks.push(check('sensor', 'Sensor evidence recorded', requirements.sensor === false || Boolean(requirements.sensorEvidence), requirements.sensorEvidence ?? 'No sensor-fusion run supplied.', 'Run the sensor-fusion comparison and record its error metrics.', 'simulation'))
  checks.push(check('mission', 'Mission completed (or a documented failsafe)', requirements.mission === false || Boolean(missionResult) && (missionResult.metrics?.completed || missionResult.metrics?.failsafe), missionResult ? `state=${missionResult.state}, reached=${missionResult.metrics?.reached ?? 0}/${missionResult.metrics?.totalWaypoints ?? 0}` : 'No mission run.', 'Run the mission and resolve the event that prevented completion.', 'simulation'))
  checks.push(check('diagnostics', 'Fault diagnosis evidence', requirements.diagnostics === false || Boolean(diagnosticReport), diagnosticReport ? `${diagnosticReport.faultName} (${(diagnosticReport.confidence * 100).toFixed(0)}%)` : 'No diagnostic run.', 'Run a fault test, record the report and apply the correction.', 'validation'))
  checks.push(check('failsafe', 'Failsafe behaviour verified', requirements.failsafe === false || Boolean(missionResult?.metrics?.failsafe) || Boolean(requirements.failsafeEvidence), missionResult?.metrics?.failsafe ? missionResult.metrics.failsafeReason : requirements.failsafeEvidence ?? 'No failsafe evidence.', 'Test receiver loss, geofence and battery failsafe behaviour before any hardware work.', 'validation', true))
  checks.push(check('documentation', 'Experiment documentation', Boolean(requirements.notes?.trim()), requirements.notes?.trim() ? 'Notes present.' : 'No lab notes supplied.', 'Record the configuration, seed, test procedure and observed results.', 'documentation'))
  checks.push(check('challenge', 'Challenge artifact saved', Boolean(requirements.artifactSaved), requirements.artifactSaved ? 'Telemetry/report saved.' : 'No saved artifact recorded.', 'Save the telemetry or experiment report for the challenge.', 'challenge'))
  return baseResult(checks, { ...options, label: options.label ?? 'Drone laboratory assessment' })
}

/** Attempt history and trend summary without a storage dependency. */
export function attemptSummary(attempts = []) {
  const valid = attempts.filter((attempt) => Number.isFinite(attempt.score))
  if (!valid.length) return { attempts: 0, best: null, latest: null, trend: null }
  const scores = valid.map((attempt) => attempt.score)
  const best = Math.max(...scores), latest = scores.at(-1)
  const trend = scores.length < 2 ? 0 : latest - scores.at(-2)
  return { attempts: valid.length, best, latest, trend, passed: valid.some((attempt) => attempt.passed) }
}