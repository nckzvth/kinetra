import type { PhaseNumber, ProgramDef, WorkoutSession } from '../domain/types'

/**
 * Gate progress in each phase of a program, rebuilt from finished workouts.
 *
 * Each completed workout records the phase it was trained in, whether it counted toward that
 * phase's gate and whether it promoted. Counting those per phase (and starting a phase over once
 * it has been completed) gives progress that survives jumping between phases by hand.
 * `since` scopes it to this copy of the program, so an earlier run of the same template is ignored.
 */
export function phaseProgressFromHistory(sessions: WorkoutSession[], program: ProgramDef, since?: string | null): Partial<Record<PhaseNumber, number>> {
  const dayIds = new Set(program.days.map((d) => d.id))
  const done = sessions
    .filter((s) => s.status === 'COMPLETED' && s.result_json && s.rotation_code && dayIds.has(s.rotation_code) && (!since || s.started_at >= since))
    .sort((a, b) => (a.completed_at ?? a.started_at).localeCompare(b.completed_at ?? b.started_at))
  const progress: Partial<Record<PhaseNumber, number>> = {}
  for (const s of done) {
    const r = s.result_json!
    const phase = r.phase_before
    if (r.promoted) progress[phase] = 0
    else if (r.counted_toward_gate) progress[phase] = (progress[phase] ?? 0) + 1
  }
  return progress
}
