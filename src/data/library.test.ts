import { describe, expect, it } from 'vitest'
import { EXERCISES } from '../domain/catalog'
import raw from '../../public/library/exercises.json?raw'
import { alternativesFor, archetypeOf, BUILTIN_LIBRARY_ID, libraryToDef, type LibItem, type Library } from './library'

const data = JSON.parse(raw) as { image_base: string; sources: Library['sources']; items: LibItem[] }
const lib: Library = { ...data, byId: new Map(data.items.map((i) => [i.id, i])), byName: new Map() }

describe('exercise library', () => {
  it('maps every built-in id to a real library entry', () => {
    for (const [b, l] of Object.entries(BUILTIN_LIBRARY_ID)) {
      expect(EXERCISES.some((e) => e.id === b), b).toBe(true)
      expect(lib.byId.has(l), l).toBe(true)
    }
  })
  it('pins photos to a commit', () => {
    expect(data.image_base).toMatch(/^https:\/\/cdn\.jsdelivr\.net\/gh\/yuhonas\/free-exercise-db@[0-9a-f]{40}\/exercises\/$/)
  })
  it('turns entries into sensible exercises', () => {
    const def = (id: string) => libraryToDef(lib.byId.get(id)!)
    expect(def('Barbell_Curl')).toMatchObject({ id: 'lib_Barbell_Curl', tracking_archetype: 'WEIGHT_REPS', equipment: 'BARBELL', category: 'PULL', progression_type: 'DOUBLE' })
    expect(def('Pushups')).toMatchObject({ tracking_archetype: 'BODYWEIGHT_REPS', equipment: 'BODYWEIGHT' })
    expect(def('Running_Treadmill').tracking_archetype).toBe('DISTANCE_PACE')
    expect(def('Childs_Pose').tracking_archetype).toBe('DURATION_HOLD')
    expect(archetypeOf(lib.byId.get('Burpees')!)).toBe('ROUNDS_INTERVAL')
    expect(def('Dumbbell_Bench_Press').per_hand).toBe(true)
    expect(def('Goblet_Squat').per_hand).toBe(false)
  })
  it('suggests alternatives for the same muscle', () => {
    const alts = alternativesFor(lib, lib.byId.get('Barbell_Bench_Press_-_Medium_Grip')!)
    expect(alts.length).toBeGreaterThan(3)
    for (const a of alts) expect(a.primary[0]).toBe('chest')
  })
})
