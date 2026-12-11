import { describe, expect, it } from 'vitest'
import { createPcbProject } from '../pcb/project.js'
import { buildNetlist } from '../pcb/netlist.js'
import { runErc } from '../pcb/erc.js'
import { runOperatingPoint } from '../pcb/simulate.js'
import { simulateTuning } from '../drone-lab/control.js'
import { createMission, simulateMission } from '../drone-lab/mission.js'
import { diagnose, simulateFaultRun } from '../drone-lab/faults.js'
import { DEFAULT_WEIGHTS, assessDroneLab, assessPcbLab, attemptSummary, weightedScore } from './assessment.js'

function pcbEvidence() {
  const project = createPcbProject({ name: 'Assessment', description: 'A 5 V LED indicator with a series resistor.' })
  project.manufacturing.lastExportedAt = new Date().toISOString()
  project.validation = { ...project.validation, checkedAt: new Date().toISOString(), status: 'passed' }
  const netlist = buildNetlist(project.schematic)
  return { project, netlist, erc: runErc(project, netlist), drc: [], simulation: runOperatingPoint(netlist) }
}

describe('engineering assessment engine', () => {
  it('scores a complete PCB lab from real project evidence', () => {
    const result = assessPcbLab({ ...pcbEvidence(), theoryPercent: 100, requirements: { minParts: 3 } })
    expect(result.score).toBeGreaterThanOrEqual(80)
    expect(result.passed).toBe(true)
    expect(result.categoryScores.theory.weight).toBe(15)
    expect(result.corrections).toHaveLength(0)
  })

  it('blocks a pass on a critical ERC or DRC failure even with a high numeric score', () => {
    const evidence = pcbEvidence()
    const withError = { ...evidence, drc: [{ severity: 'error', code: 'unrouted_net', message: 'Unrouted net' }] }
    const result = assessPcbLab({ ...withError, theoryPercent: 100 })
    expect(result.safetyBlocked).toBe(true)
    expect(result.score).toBe(0)
    expect(result.passed).toBe(false)
    expect(result.note).toContain('safety-critical')
  })

  it('accepts configurable weights and applies category fractions once', () => {
    const checks = [
      { category: 'theory', passed: true }, { category: 'design', passed: false },
      { category: 'simulation', passed: true }, { category: 'validation', passed: true },
      { category: 'documentation', passed: false }, { category: 'challenge', passed: true },
    ]
    const result = weightedScore(checks, DEFAULT_WEIGHTS)
    expect(result.score).toBe(70)
    const custom = weightedScore(checks, { theory: 50, design: 50 })
    expect(custom.score).toBe(50)
  })

  it('scores a drone lab from PID, mission and diagnostic evidence', () => {
    const pid = simulateTuning({})
    const mission = simulateMission(createMission({ waypoints: [{ x: 8, y: 0, z: 4 }], geofence: { radiusM: 30 }, receiverLossAt: 1.5, batteryMinutes: 10 }))
    const diagnostic = simulateFaultRun('motor_failure')
    const result = assessDroneLab({ pidResult: pid, missionResult: mission, diagnosticReport: diagnose(diagnostic.series), theoryPercent: 100, requirements: { sensorEvidence: 'Complementary filter RMSE 0.03°', notes: 'Test notes', artifactSaved: true } })
    expect(result.categoryScores.simulation.weight).toBe(20)
    expect(result.checks.some((item) => item.id === 'failsafe' && item.passed)).toBe(true)
    expect(result.note).toContain('not a professional certification')
  })

  it('summarises attempts and trends', () => {
    expect(attemptSummary([{ score: 70, passed: false }, { score: 85, passed: true }])).toMatchObject({ attempts: 2, best: 85, latest: 85, trend: 15, passed: true })
    expect(attemptSummary([])).toMatchObject({ attempts: 0 })
  })
})