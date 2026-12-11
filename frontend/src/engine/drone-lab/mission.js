/**
 * Autonomous mission planner and deterministic mission state machine.
 *
 * The planner validates waypoints and simulates the mission at the mission layer: takeoff, cruise,
 * waypoint sequencing, holds, landing, geofence, obstacles, receiver/GPS loss and failsafe. The
 * existing engine/drone module remains the high-fidelity flight model; this layer teaches mission
 * sequencing and lets a learner compare the planned path with the path actually flown.
 */

import { seededRandom } from '../pcb/units.js'

export const MISSION_STATES = ['preflight', 'takeoff', 'navigation', 'waypointReached', 'paused', 'landing', 'completed', 'failed', 'failsafe', 'returnToHome', 'emergencyLanding']
export const TRANSITIONS = {
  preflight: ['takeoff', 'failed'],
  takeoff: ['navigation', 'failsafe', 'failed'],
  navigation: ['waypointReached', 'paused', 'landing', 'failsafe', 'failed'],
  waypointReached: ['navigation', 'landing', 'paused', 'failsafe'],
  paused: ['navigation', 'landing', 'failsafe', 'failed'],
  landing: ['completed', 'failsafe'],
  failsafe: ['returnToHome', 'emergencyLanding', 'failed'],
  returnToHome: ['landing', 'emergencyLanding', 'failed'],
  emergencyLanding: ['completed', 'failed'],
  completed: [],
  failed: [],
}

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value))
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0))

export function validateMission(mission) {
  if (!mission || typeof mission !== 'object') throw new Error('A mission needs a specification.')
  if (!Array.isArray(mission.waypoints) || !mission.waypoints.length) throw new Error('Add at least one waypoint.')
  if (mission.waypoints.length > 24) throw new Error('The teaching planner holds at most 24 waypoints.')
  for (const [index, waypoint] of mission.waypoints.entries()) {
    if (!Number.isFinite(waypoint.x) || !Number.isFinite(waypoint.y) || !Number.isFinite(waypoint.z)) throw new Error(`Waypoint ${index + 1} needs finite X, Y and altitude.`)
    if (Math.abs(waypoint.x) > 100 || Math.abs(waypoint.y) > 100 || waypoint.z < 0 || waypoint.z > 120) throw new Error(`Waypoint ${index + 1} is outside the practice field.`)
    if (waypoint.speed != null && (!Number.isFinite(waypoint.speed) || waypoint.speed <= 0 || waypoint.speed > 25)) throw new Error(`Waypoint ${index + 1} has an invalid speed.`)
  }
  const fence = mission.geofence ?? {}
  if (fence.radiusM != null && (!Number.isFinite(fence.radiusM) || fence.radiusM < 2 || fence.radiusM > 100)) throw new Error('Geofence radius must be 2–100 m.')
  if (fence.maxAltitudeM != null && (!Number.isFinite(fence.maxAltitudeM) || fence.maxAltitudeM < 2 || fence.maxAltitudeM > 120)) throw new Error('Maximum altitude must be 2–120 m.')
  if (!Number.isFinite(mission.takeoffAltitudeM ?? 2) || mission.takeoffAltitudeM < 0.5 || mission.takeoffAltitudeM > 80) throw new Error('Takeoff altitude must be 0.5–80 m.')
  if (!Number.isFinite(mission.speed ?? 4) || mission.speed <= 0 || mission.speed > 25) throw new Error('Cruise speed must be 0–25 m/s.')
  if ((mission.obstacles ?? []).length > 20) throw new Error('At most 20 obstacles are supported.')
  return true
}

export function createMission(values = {}) {
  const mission = {
    home: { x: 0, y: 0, z: 0 },
    takeoffAltitudeM: 3,
    speed: 4,
    landingSpeed: 0.8,
    waypointRadiusM: 0.8,
    geofence: { radiusM: 40, maxAltitudeM: 60, minAltitudeM: 0 },
    obstacles: [],
    batteryMinutes: 6,
    receiverLossAt: null,
    gpsLossAt: null,
    pauseAt: null,
    resumeAt: null,
    wind: 0,
    seed: 42,
    ...values,
  }
  validateMission(mission)
  return mission
}

function makeState() {
  return {
    state: 'preflight', previousState: null, t: 0, position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 },
    heading: 0, waypointIndex: 0, reached: 0, events: [], samples: [], failsafeReason: null, batteryPercent: 100,
    signal: true, gps: true, paused: false, collision: false, geofenceBreach: false, landingReason: null,
  }
}

function event(state, type, message, extra = {}) { state.events.push({ t: state.t, type, message, ...extra }); if (state.events.length > 400) state.events.shift() }
function transition(state, next, message, extra = {}) {
  if (!TRANSITIONS[state.state]?.includes(next)) return false
  state.previousState = state.state; state.state = next
  event(state, 'state', message ?? `${state.previousState} → ${next}`, extra)
  return true
}

function withinFence(mission, position) {
  const fence = mission.geofence ?? {}
  const horizontal = Math.hypot(position.x, position.y)
  if (fence.radiusM != null && horizontal > fence.radiusM) return 'horizontal'
  if (fence.maxAltitudeM != null && position.z > fence.maxAltitudeM) return 'altitude'
  if (fence.minAltitudeM != null && position.z < fence.minAltitudeM) return 'floor'
  return null
}

function obstacleHit(mission, position) {
  for (const obstacle of mission.obstacles ?? []) {
    const radius = Math.max(0.2, obstacle.radiusM ?? 1)
    const height = Math.max(0, obstacle.heightM ?? 3)
    if (Math.hypot(position.x - obstacle.x, position.y - obstacle.y) < radius && position.z < height) return obstacle
  }
  return null
}

/** Simulate the mission; returns the state timeline, planned path, flown path and metrics. */
export function simulateMission(missionInput, options = {}) {
  const mission = createMission(missionInput)
  const random = seededRandom(mission.seed)
  const dt = options.dt ?? 0.1
  const maxSteps = Math.min(120000, Math.ceil((options.maxDuration ?? 240) / dt))
  const state = makeState()
  let holdUntil = 0
  const plannedPath = [{ x: mission.home.x, y: mission.home.y, z: mission.home.z }, ...mission.waypoints.map((waypoint) => ({ x: waypoint.x, y: waypoint.y, z: waypoint.z })), { x: mission.home.x, y: mission.home.y, z: 0 }]
  let totalDistance = 0
  let lastPosition = { ...state.position }

  event(state, 'mission', `Mission loaded: ${mission.waypoints.length} waypoint${mission.waypoints.length === 1 ? '' : 's'}.`)

  for (let step = 0; step < maxSteps; step += 1) {
    state.t = step * dt
    // Pause/resume is a mission action, not a physics accident.
    if (mission.pauseAt != null && state.t >= mission.pauseAt && state.state !== 'paused' && ['navigation', 'waypointReached'].includes(state.state)) transition(state, 'paused', 'Mission paused by the operator.')
    if (state.state === 'paused' && mission.resumeAt != null && state.t >= mission.resumeAt) { transition(state, 'navigation', 'Mission resumed.'); state.paused = false }
    if (state.state === 'paused') { record(state, lastPosition); continue }
    if (mission.receiverLossAt != null && state.t >= mission.receiverLossAt && state.signal) { state.signal = false; event(state, 'receiver_loss', 'Receiver signal lost. Failsafe monitors are active.'); triggerFailsafe(state, 'receiver loss') }
    if (mission.gpsLossAt != null && state.t >= mission.gpsLossAt && state.gps) { state.gps = false; event(state, 'gps_loss', 'GPS fix lost. Position hold degrades; return-to-home cannot rely on GPS.') }

    // Preflight checks happen once, then the aircraft climbs.
    if (state.state === 'preflight') {
      const failures = []
      if (mission.batteryMinutes <= 0) failures.push('battery is empty')
      if (!mission.waypoints.length) failures.push('no waypoints')
      if (failures.length) { state.state = 'failed'; event(state, 'failed', `Preflight failed: ${failures.join(', ')}.`); break }
      transition(state, 'takeoff', 'Preflight checks passed. Takeoff climbs to the first waypoint altitude.')
    }

    if (state.state === 'takeoff') {
      const goal = { x: mission.home.x, y: mission.home.y, z: Math.max(mission.takeoffAltitudeM, mission.waypoints[0].z ?? 0) }
      moveToward(state, goal, Math.min(mission.speed, 2.5), dt, mission, random)
      if (distance(state.position, goal) < 0.3) { transition(state, 'navigation', 'Takeoff complete. Navigation begins.'); state.waypointIndex = 0 }
    } else if (state.state === 'navigation') {
      const waypoint = mission.waypoints[state.waypointIndex]
      if (!waypoint) { transition(state, 'landing', 'All waypoints complete. Landing.'); continue }
      const speed = waypoint.speed ?? mission.speed
      moveToward(state, waypoint, speed, dt, mission, random)
      state.heading = Math.atan2(waypoint.y - state.position.y, waypoint.x - state.position.x)
      if (distance(state.position, waypoint) <= (mission.waypointRadiusM ?? 0.8)) {
        state.reached += 1
        transition(state, 'waypointReached', `Waypoint ${state.waypointIndex + 1} reached.`)
        holdUntil = state.t + (waypoint.holdSeconds ?? 0)
      }
    } else if (state.state === 'waypointReached') {
      if (state.t >= holdUntil) {
        state.waypointIndex += 1
        if (state.waypointIndex >= mission.waypoints.length) transition(state, 'landing', 'Mission complete. Returning to the landing point.')
        else { transition(state, 'navigation', `Proceeding to waypoint ${state.waypointIndex + 1}.`) }
      }
    } else if (state.state === 'landing') {
      const landing = { x: mission.home.x, y: mission.home.y, z: 0 }
      moveToward(state, landing, Math.min(mission.landingSpeed, 1.2), dt, mission, random)
      if (state.position.z <= 0.05) { state.position.z = 0; transition(state, 'completed', 'Landed and disarmed.'); break }
    } else if (state.state === 'failsafe') {
      if (state.failsafeReason?.includes('receiver') || state.failsafeReason?.includes('geofence')) transition(state, 'returnToHome', 'Returning to home.')
      else transition(state, 'emergencyLanding', 'Emergency landing at the current position.')
    } else if (state.state === 'returnToHome') {
      const home = { x: mission.home.x, y: mission.home.y, z: Math.max(1, state.position.z) }
      moveToward(state, home, mission.speed, dt, mission, random)
      if (Math.hypot(state.position.x, state.position.y) < 0.6) transition(state, 'landing', 'Home reached. Landing.')
    } else if (state.state === 'emergencyLanding') {
      moveToward(state, { x: state.position.x, y: state.position.y, z: 0 }, 1.0, dt, mission, random)
      if (state.position.z <= 0.05) { state.position.z = 0; event(state, 'emergency_landing', 'Emergency landing complete.'); transition(state, 'completed', 'Emergency landing complete. Treat the aircraft as unsafe until inspected.'); break }
    } else if (state.state === 'completed' || state.state === 'failed') break

    // Environmental and safety monitors.
    const fenceViolation = withinFence(mission, state.position)
    if (fenceViolation && !state.geofenceBreach) { state.geofenceBreach = true; event(state, 'geofence', `Geofence ${fenceViolation} limit exceeded.`); triggerFailsafe(state, `geofence ${fenceViolation}`) }
    const hit = obstacleHit(mission, state.position)
    if (hit && !state.collision) { state.collision = true; event(state, 'obstacle', `Obstacle collision at (${hit.x}, ${hit.y}, ${hit.z}).`); triggerFailsafe(state, 'obstacle collision') }
    // Battery drain: cruise and climb cost more than hovering.
    const speed = Math.hypot(state.velocity.x, state.velocity.y, state.velocity.z)
    const drain = (1 + speed * 0.06 + Math.max(0, state.velocity.z) * 0.12) * dt / Math.max(0.1, mission.batteryMinutes * 60) * 100
    state.batteryPercent = clamp(state.batteryPercent - drain, 0, 100)
    if (state.batteryPercent <= 8 && !state.failsafeReason) { event(state, 'battery_low', 'Battery below 8%. Emergency landing.'); triggerFailsafe(state, 'battery critical') }
    if (state.batteryPercent <= 0) { event(state, 'battery_empty', 'Battery exhausted.'); state.state = 'failed'; break }
    totalDistance += distance(state.position, lastPosition)
    lastPosition = { ...state.position }
    record(state, lastPosition)
  }

  if (state.state !== 'completed' && state.state !== 'failed') {
    // A run stopped by the time limit is honestly reported as incomplete.
    event(state, 'timeout', 'Mission did not finish within the simulation time limit.')
  }
  const metrics = missionMetrics(state, mission, totalDistance)
  return { version: 1, mission, state: state.state, events: state.events, samples: state.samples, plannedPath, flownPath: state.samples.map((sample) => sample.position), metrics, note: 'Mission-layer teaching simulation. It does not certify real flight or a real flight-controller mission.' }
}

function record(state, position) {
  if (state.samples.length > 6000) return
  state.samples.push({ t: state.t, state: state.state, position: { ...position }, velocity: { ...state.velocity }, heading: state.heading, batteryPercent: state.batteryPercent, signal: state.signal, gps: state.gps })
}

function triggerFailsafe(state, reason) {
  if (state.failsafeReason) return
  state.failsafeReason = reason
  state.state = 'failsafe'
  event(state, 'failsafe', `Failsafe triggered: ${reason}.`)
}

function moveToward(state, goal, speed, dt, mission, random) {
  const dx = goal.x - state.position.x, dy = goal.y - state.position.y, dz = (goal.z ?? 0) - state.position.z
  const length = Math.hypot(dx, dy, dz)
  const step = Math.min(length, speed * dt)
  if (length > 1e-9) {
    const windX = mission.wind ? (random() * 2 - 1) * mission.wind * dt : 0
    const windY = mission.wind ? (random() * 2 - 1) * mission.wind * dt : 0
    state.velocity = { x: dx / length * speed, y: dy / length * speed, z: dz / length * speed }
    state.position = { x: state.position.x + dx / length * step + windX, y: state.position.y + dy / length * step + windY, z: Math.max(0, state.position.z + dz / length * step) }
  } else state.velocity = { x: 0, y: 0, z: 0 }
}

export function missionMetrics(state, mission, totalDistance) {
  const reached = state.reached
  const completed = state.state === 'completed' && !state.collision && !state.geofenceBreach
  const deviations = state.samples.filter((sample) => sample.state === 'navigation').map((sample) => Math.hypot(sample.position.x, sample.position.y))
  return {
    completed,
    reached,
    totalWaypoints: mission.waypoints.length,
    duration: state.t,
    distanceM: totalDistance,
    batteryEndPercent: state.batteryPercent,
    failsafe: Boolean(state.failsafeReason),
    failsafeReason: state.failsafeReason,
    geofenceBreach: state.geofenceBreach,
    collision: state.collision,
    events: state.events.length,
    maxRadiusM: deviations.length ? Math.max(...deviations) : 0,
    finalState: state.state,
  }
}