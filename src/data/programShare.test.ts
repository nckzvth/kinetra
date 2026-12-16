import { describe, expect, it } from 'vitest'
import { registerCustomExercises } from '../domain/catalog'
import { TEMPLATES } from '../domain/program'
import type { ExerciseDef, ProgramDef } from '../domain/types'
import { decodeProgram, encodeProgram } from './programShare'

const custom: ExerciseDef = {
  id: 'lib_Barbell_Curl', name: 'Barbell Curl', category: 'PULL', tracking_archetype: 'WEIGHT_REPS', equipment: 'BARBELL',
  primary_muscles: ['biceps'], progression_type: 'DOUBLE', default_rest_sec: 75, substitutions: [], library_id: 'Barbell_Curl',
}

describe('program links', () => {
  it('round-trips a template program with a library exercise', async () => {
    registerCustomExercises([custom])
    const p = structuredClone(TEMPLATES[0]) as ProgramDef
    p.id = '00000000-0000-0000-0000-000000000000'
    const day = p.days[0].id
    p.phases[0].workouts[day].push({ exercise_id: custom.id, name: '', sets: 3, reps_min: 8, reps_max: 12, amrap_last_set: false, rest_sec: 75, warmup_enabled: false })
    const code = await encodeProgram(p, 'Sam')
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(code.length).toBeLessThan(8000)
    const back = await decodeProgram(code)
    expect(back.by).toBe('Sam')
    expect(back.program.name).toBe(p.name)
    expect(back.program.days).toEqual(p.days)
    expect(back.program.phases[0].workouts[day]).toEqual(p.phases[0].workouts[day])
    expect(back.program.phases.length).toBe(p.phases.length)
    expect(back.exercises).toEqual([custom])
    expect(back.program.id).toBe('')
  })

  it('rejects damaged or hostile links', async () => {
    await expect(decodeProgram('not-a-real-code')).rejects.toThrow(/damaged/)
    const evil = async (o: unknown) => {
      const bytes = new TextEncoder().encode(JSON.stringify(o))
      const out = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())
      return btoa(String.fromCharCode(...out)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    }
    const base = { v: 1, by: null, exercises: [], program: { name: 'X', days: [{ id: 'A', name: 'A' }], phases: [{ name: 'P', schedule: { type: 'FLEXIBLE' }, days_per_week: 3, workouts: { A: [] } }] } }
    await expect(decodeProgram(await evil(base))).resolves.toBeTruthy()
    await expect(decodeProgram(await evil({ ...base, program: { ...base.program, days: [{ id: '../x"<script>', name: 'A' }] } }))).rejects.toThrow(/damaged/)
    await expect(decodeProgram(await evil({ ...base, exercises: [{ ...custom, id: 'barbell_deadlift' }] }))).rejects.toThrow(/damaged/)
    await expect(decodeProgram(await evil({ ...base, v: 99 }))).rejects.toThrow(/newer version/)
    // Out-of-range numbers are clamped, not trusted.
    const big = await decodeProgram(await evil({ ...base, program: { ...base.program, phases: [{ ...base.program.phases[0], workouts: { A: [{ exercise_id: 'plank', sets: 1e9, reps_min: 5, reps_max: 1, rest_sec: -5 }] } }] } }))
    expect(big.program.phases[0].workouts.A[0]).toMatchObject({ sets: 20, reps_min: 5, reps_max: 5, rest_sec: 0 })
  })
})
