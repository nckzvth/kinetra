import { describe, expect, it } from 'vitest'
import { instantiateProgram, TEMPLATES } from '../domain/program'
import type { PhaseNumber, SessionResult, WorkoutSession } from '../domain/types'
import { phaseProgressFromHistory } from './phases'

const program = instantiateProgram(TEMPLATES[0], 'p1')
const day = program.days[0].id

let n = 0
function session(phase: PhaseNumber, opts: { counted?: boolean; promoted?: boolean; at?: string; dayId?: string } = {}): WorkoutSession {
  n++
  const at = opts.at ?? new Date(Date.UTC(2026, 11, n)).toISOString()
  return {
    id: `s${n}`,
    session_date: at.slice(0, 10),
    program_phase: phase,
    rotation_code: opts.dayId ?? day,
    title: 'Push A',
    started_at: at,
    completed_at: at,
    duration_seconds: 3000,
    session_rpe: null,
    counted_toward_phase_gate: opts.counted ?? true,
    joint_pain: null,
    status: 'COMPLETED',
    notes: null,
    result_json: { phase_before: phase, counted_toward_gate: opts.counted ?? true, promoted: opts.promoted ?? false } as SessionResult,
    updated_at: at,
    dirty: 0,
  }
}

describe('phase progress from workout history', () => {
  it('counts gate workouts per phase, so jumping phases and back keeps progress', () => {
    const history = [session(1), session(1), session(1), session(1), session(1)]
    expect(phaseProgressFromHistory(history, program)[1]).toBe(5)
    // A manual jump to phase 2 and a workout there don't touch phase 1's count.
    const more = [...history, session(2)]
    expect(phaseProgressFromHistory(more, program)).toEqual({ 1: 5, 2: 1 })
  })

  it('ignores workouts that missed the target', () => {
    expect(phaseProgressFromHistory([session(1), session(1, { counted: false }), session(1)], program)[1]).toBe(2)
  })

  it('starts a phase over once it has been completed', () => {
    const h = [session(1), session(1), session(1, { promoted: true }), session(2)]
    expect(phaseProgressFromHistory(h, program)).toEqual({ 1: 0, 2: 1 })
  })

  it('ignores free workouts and workouts from before this copy of the program', () => {
    const h = [session(1, { at: '2026-01-01T10:00:00.000Z' }), session(1, { dayId: 'CUSTOM' }), session(1)]
    expect(phaseProgressFromHistory(h, program, '2026-06-01T00:00:00.000Z')[1]).toBe(1)
  })
})
