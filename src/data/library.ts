import { useEffect, useState } from 'react'
import { getExercise } from '../domain/catalog'
import { db } from './db'
import { saveCustomExercise } from './repo'
import type { Category, Equipment, ExerciseDef, TrackingArchetype } from '../domain/types'

/** One exercise from the open library (public/library/exercises.json, built by scripts/library.mjs). */
export interface LibItem {
  id: string
  name: string
  category: 'strength' | 'stretching' | 'plyometrics' | 'powerlifting' | 'olympic weightlifting' | 'cardio' | 'strongman'
  equipment: string
  level: 'beginner' | 'intermediate' | 'expert'
  force: 'push' | 'pull' | 'static' | null
  mechanic: 'compound' | 'isolation' | null
  primary: string[]
  secondary: string[]
  steps: string[]
  images: number
  video?: { url: string; by: string; license: string; license_url: string; source: string }
}

export interface Library {
  image_base: string
  sources: Record<string, { name: string; url: string; license: string }>
  items: LibItem[]
  byId: Map<string, LibItem>
  byName: Map<string, LibItem>
}

/** Built-in exercises → their library entry (checked by hand). */
export const BUILTIN_LIBRARY_ID: Record<string, string> = {
  barbell_bench_press_heavy: 'Barbell_Bench_Press_-_Medium_Grip',
  barbell_overhead_press_heavy: 'Standing_Military_Press',
  barbell_deadlift: 'Barbell_Deadlift',
  barbell_row: 'Bent_Over_Barbell_Row',
  barbell_back_squat: 'Barbell_Squat',
  barbell_bench_press_volume: 'Barbell_Bench_Press_-_Medium_Grip',
  dumbbell_overhead_press_volume: 'Dumbbell_Shoulder_Press',
  incline_dumbbell_press: 'Incline_Dumbbell_Press',
  triceps_rope_pushdown: 'Triceps_Pushdown_-_Rope_Attachment',
  overhead_triceps_extension: 'Cable_Rope_Overhead_Triceps_Extension',
  dumbbell_lateral_raise: 'Side_Lateral_Raise',
  lat_pulldown: 'Wide-Grip_Lat_Pulldown',
  seated_cable_row: 'Seated_Cable_Rows',
  face_pulls: 'Face_Pull',
  hammer_curls: 'Hammer_Curls',
  bicep_curls: 'Dumbbell_Bicep_Curl',
  romanian_deadlift: 'Romanian_Deadlift',
  leg_press: 'Leg_Press',
  leg_curls: 'Lying_Leg_Curls',
  calf_raises: 'Standing_Calf_Raises',
  front_squat: 'Front_Squat_Clean_Grip',
  goblet_squat: 'Goblet_Squat',
  bulgarian_split_squat: 'Split_Squat_with_Dumbbells',
  walking_lunge: 'Dumbbell_Lunges',
  hip_thrust: 'Barbell_Hip_Thrust',
  leg_extension: 'Leg_Extensions',
  dumbbell_bench_press: 'Dumbbell_Bench_Press',
  machine_chest_press: 'Machine_Bench_Press',
  cable_fly: 'Cable_Crossover',
  dumbbell_row: 'One-Arm_Dumbbell_Row',
  rear_delt_fly: 'Seated_Bent-Over_Rear_Delt_Raise',
  shrug: 'Dumbbell_Shrug',
  chin_up: 'Chin-Up',
  dip: 'Dips_-_Chest_Version',
  push_up: 'Pushups',
  hanging_leg_raise: 'Hanging_Leg_Raise',
  rowing: 'Rowing_Stationary',
  jump_rope: 'Rope_Jumping',
  plank: 'Plank',
  pull_up: 'Pullups',
  outdoor_run: 'Trail_Running_Walking',
}
/** Library entry → the built-in exercise that stands for it (the first one wins). */
const LIBRARY_TO_BUILTIN: Record<string, string> = {}
for (const [b, l] of Object.entries(BUILTIN_LIBRARY_ID)) LIBRARY_TO_BUILTIN[l] ??= b
export const builtinForLibrary = (libId: string): string | undefined => LIBRARY_TO_BUILTIN[libId]

/** "Running, Treadmill" → "Running (Treadmill)". */
export const displayName = (name: string) => name.replace(/^([^,]+), ([^,]+)$/, '$1 ($2)')

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

let cache: Library | null = null
let pending: Promise<Library> | null = null

export function loadLibrary(): Promise<Library> {
  if (cache) return Promise.resolve(cache)
  pending ??= fetch(`${import.meta.env.BASE_URL}library/exercises.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`Library ${r.status}`)
      return r.json() as Promise<{ image_base: string; sources: Library['sources']; items: LibItem[] }>
    })
    .then((d) => {
      cache = { ...d, byId: new Map(d.items.map((i) => [i.id, i])), byName: new Map(d.items.map((i) => [norm(i.name), i])) }
      return cache
    })
    .catch((e) => {
      pending = null
      throw e
    })
  return pending
}

/** The library, once loaded. `error` is set when it can't be fetched (offline on first use). */
export function useLibrary(): { lib: Library | null; error: boolean } {
  const [lib, setLib] = useState<Library | null>(cache)
  const [error, setError] = useState(false)
  useEffect(() => {
    if (lib) return
    let live = true
    loadLibrary().then((l) => live && setLib(l), () => live && setError(true))
    return () => { live = false }
  }, [lib])
  return { lib, error }
}

/**
 * Gets the library and this program's demo photos into the offline cache in the background,
 * so the installed app can show them at the gym without signal.
 */
export function warmLibrary(exerciseIds: string[]) {
  const run = async () => {
    const lib = await loadLibrary().catch(() => null)
    if (!lib || !navigator.onLine) return
    for (const id of exerciseIds) {
      const item = libraryItemFor(lib, id)
      if (!item) continue
      for (let n = 0; n < item.images; n++) {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.src = imageUrl(lib, item, n)
      }
    }
  }
  const idle = (window as { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback
  if (idle) idle(() => void run())
  else setTimeout(() => void run(), 2000)
}

export const imageUrl = (lib: Pick<Library, 'image_base'>, item: LibItem, n = 0) => `${lib.image_base}${item.id}/${n}.jpg`

/** The library entry that demonstrates an app exercise, if there is one. */
export function libraryItemFor(lib: Library, exerciseId: string): LibItem | null {
  const ex = getExercise(exerciseId)
  const id = ex.library_id ?? BUILTIN_LIBRARY_ID[exerciseId]
  if (id && lib.byId.has(id)) return lib.byId.get(id)!
  return lib.byName.get(norm(ex.name)) ?? null
}

// ─── Library entry → app exercise ───────────────────────────────────────────

const LEG_MUSCLES = new Set(['quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors'])
const DISTANCE = /run|jog|walk|row|bicycl|cycl|recumbent|swim|elliptical|stair|step mill|trail|skat|ski|sprint/i

export function equipmentOf(item: LibItem): Equipment {
  switch (item.equipment) {
    case 'barbell':
    case 'e-z curl bar':
      return 'BARBELL'
    case 'dumbbell':
    case 'kettlebells':
      return 'DUMBBELL'
    case 'cable':
      return 'CABLE'
    case 'machine':
      return 'MACHINE'
    case 'body only':
      return 'BODYWEIGHT'
    default:
      return 'NONE'
  }
}

export function archetypeOf(item: LibItem): TrackingArchetype {
  if (item.category === 'stretching') return 'DURATION_HOLD'
  if (item.category === 'cardio') return DISTANCE.test(item.name) ? 'DISTANCE_PACE' : 'ROUNDS_INTERVAL'
  if (item.category === 'plyometrics') return 'BODYWEIGHT_REPS'
  if (item.equipment === 'body only') return item.force === 'static' ? 'DURATION_HOLD' : 'BODYWEIGHT_REPS'
  return 'WEIGHT_REPS'
}

export function categoryOf(item: LibItem): Category {
  if (item.category === 'cardio') return 'CARDIO'
  if (item.category === 'stretching') return 'MOBILITY'
  const m = item.primary[0] ?? ''
  if (LEG_MUSCLES.has(m)) return 'LEGS'
  if (m === 'abdominals') return 'MOBILITY'
  if (item.force === 'pull' || ['lats', 'middle back', 'lower back', 'biceps', 'traps', 'forearms'].includes(m)) return 'PULL'
  return 'PUSH'
}

export const libraryExerciseId = (libId: string) => `lib_${libId}`

/** An app exercise built from a library entry, with sensible defaults. */
export function libraryToDef(item: LibItem): ExerciseDef {
  const arch = archetypeOf(item)
  const equipment = equipmentOf(item)
  const rest =
    arch === 'DISTANCE_PACE' ? 0
    : arch === 'ROUNDS_INTERVAL' || arch === 'DURATION_HOLD' ? 60
    : arch === 'BODYWEIGHT_REPS' ? 90
    : item.mechanic === 'compound' ? (equipment === 'BARBELL' ? 150 : 120)
    : 75
  return {
    id: libraryExerciseId(item.id),
    name: displayName(item.name),
    category: categoryOf(item),
    tracking_archetype: arch,
    equipment,
    primary_muscles: item.primary,
    progression_type: arch === 'WEIGHT_REPS' ? 'DOUBLE' : 'NONE',
    default_rest_sec: rest,
    substitutions: [],
    per_hand: item.equipment === 'dumbbell' && !/goblet|pullover|single dumbbell|one dumbbell/i.test(item.name),
    library_id: item.id,
  }
}

/** Library entries that work the same muscles in the same way, best matches first. */
export function alternativesFor(lib: Library, item: LibItem, limit = 8): LibItem[] {
  const main = item.primary[0]
  if (!main) return []
  const score = (o: LibItem) =>
    (o.force === item.force ? 2 : 0) + (o.mechanic === item.mechanic ? 1 : 0) + (o.category === item.category ? 1 : 0) + (o.level === 'beginner' ? 0.5 : 0) + (o.images ? 0.5 : 0) + (o.video ? 0.5 : 0)
  return lib.items
    .filter((o) => o.id !== item.id && o.primary[0] === main && (o.category === 'stretching') === (item.category === 'stretching'))
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))
    .slice(0, limit)
}

/** Friendly labels. */
export const MUSCLE_LABEL: Record<string, string> = {
  abdominals: 'Abs', abductors: 'Abductors', adductors: 'Adductors', biceps: 'Biceps', calves: 'Calves', chest: 'Chest',
  forearms: 'Forearms', glutes: 'Glutes', hamstrings: 'Hamstrings', lats: 'Lats', 'lower back': 'Lower back',
  'middle back': 'Upper back', neck: 'Neck', quadriceps: 'Quads', shoulders: 'Shoulders', traps: 'Traps', triceps: 'Triceps',
}
export const EQUIPMENT_LABEL: Record<string, string> = {
  barbell: 'Barbell', 'e-z curl bar': 'EZ bar', dumbbell: 'Dumbbell', kettlebells: 'Kettlebell', cable: 'Cable', machine: 'Machine',
  'body only': 'Bodyweight', bands: 'Bands', 'medicine ball': 'Medicine ball', 'exercise ball': 'Exercise ball', 'foam roll': 'Foam roller', other: 'Other', none: 'None',
}
export const LEVEL_LABEL = { beginner: 'Beginner', intermediate: 'Intermediate', expert: 'Advanced' } as const
export const muscleLabel = (m: string) => MUSCLE_LABEL[m] ?? m.replace(/\b\w/g, (c) => c.toUpperCase())
export const equipmentLabel = (e: string) => EQUIPMENT_LABEL[e] ?? e

/** Equipment a user can use with their setup. */
export function fitsPreset(item: LibItem, preset: 'GYM' | 'HOME' | 'NONE'): boolean {
  if (preset === 'GYM') return true
  if (preset === 'NONE') return ['body only', 'none', 'foam roll'].includes(item.equipment) || item.equipment === 'other' && item.category === 'stretching'
  return !['machine', 'cable'].includes(item.equipment)
}

/** The app id a library entry is (or will be) known by: its built-in twin, or `lib_<id>`. */
export const appIdForLibrary = (item: LibItem) => builtinForLibrary(item.id) ?? libraryExerciseId(item.id)

/** Makes a library entry usable in programs and workouts, and returns its app id. */
export async function ensureLibraryExercise(item: LibItem): Promise<string> {
  const builtin = builtinForLibrary(item.id)
  if (builtin) return builtin
  const id = libraryExerciseId(item.id)
  if (!(await db.custom_exercises.get(id))) await saveCustomExercise(libraryToDef(item))
  return id
}
