import { getExercise, isCustomExercise } from '../domain/catalog'
import type { Category, Equipment, ExerciseDef, PhaseDef, PrescribedExercise, ProgramDef, ReadinessItem, ScheduleRule, TrackingArchetype } from '../domain/types'

/**
 * Programs travel as compact links: the program plus any custom exercises it uses,
 * as JSON → deflate → base64url in ?program=. Everything is validated on the way in,
 * since a link can come from anyone.
 */
export interface SharedProgram {
  program: ProgramDef
  exercises: ExerciseDef[]
  by: string | null
}

const VERSION = 1

// ─── Encoding ───────────────────────────────────────────────────────────────

const b64url = (bytes: Uint8Array) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const fromB64url = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}
async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream)
  return new Uint8Array(await new Response(out).arrayBuffer())
}

export function exerciseIdsIn(p: ProgramDef): string[] {
  return [...new Set(p.phases.flatMap((ph) => Object.values(ph.workouts).flat().map((e) => e.exercise_id)))]
}

export async function encodeProgram(program: ProgramDef, by: string | null): Promise<string> {
  const exercises = exerciseIdsIn(program).filter(isCustomExercise).map(getExercise)
  const { id: _id, ...rest } = program
  const json = JSON.stringify({ v: VERSION, by, program: rest, exercises })
  return b64url(await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw')))
}

export async function decodeProgram(code: string): Promise<SharedProgram> {
  if (code.length > 40_000) throw new Error('That link is too long to be a Kinetra program.')
  let raw: unknown
  try {
    const bytes = await pipe(fromB64url(code), new DecompressionStream('deflate-raw'))
    if (bytes.length > 400_000) throw new Error('too big')
    raw = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new Error("This program link is damaged. Ask for a fresh one.")
  }
  return validate(raw)
}

export function programLink(code: string): string {
  const url = new URL(import.meta.env.BASE_URL, location.origin)
  url.searchParams.set('program', code)
  return url.href
}

/** Reads ?program= once and tidies the URL; kept for the session so it survives onboarding or sign-in. */
export function consumeProgramParam(): string | null {
  const params = new URLSearchParams(location.search)
  const code = params.get('program')
  if (code && /^[A-Za-z0-9_-]+$/.test(code)) {
    params.delete('program')
    const rest = params.toString()
    history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash)
    try { sessionStorage.setItem('pending-program', code) } catch { /* ignore */ }
    return code
  }
  try { return sessionStorage.getItem('pending-program') } catch { return null }
}
export function clearPendingProgram() {
  try { sessionStorage.removeItem('pending-program') } catch { /* ignore */ }
}

// ─── Validation ─────────────────────────────────────────────────────────────

class Bad extends Error {}
const bad = (): never => { throw new Bad() }
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : bad())
const arr = (v: unknown, max: number): unknown[] => (Array.isArray(v) && v.length <= max ? v : bad())
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : bad())
const optStr = (v: unknown, max: number): string => (v == null ? '' : str(v, max))
const int = (v: unknown, min: number, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : bad())
const bool = (v: unknown): boolean => v === true
const ID = /^[A-Za-z0-9_-]{1,120}$/
const id = (v: unknown): string => (typeof v === 'string' && ID.test(v) ? v : bad())
const oneOf = <T extends string>(v: unknown, opts: readonly T[]): T => (opts.includes(v as T) ? (v as T) : bad())

const CATEGORIES = ['PUSH', 'PULL', 'LEGS', 'CARDIO', 'COMBAT', 'CLIMBING', 'MOBILITY'] as const satisfies readonly Category[]
const ARCHETYPES = ['WEIGHT_REPS', 'BODYWEIGHT_REPS', 'DURATION_HOLD', 'ROUNDS_INTERVAL', 'DISTANCE_PACE', 'CLIMB_BOULDER'] as const satisfies readonly TrackingArchetype[]
const EQUIPMENT = ['BARBELL', 'DUMBBELL', 'CABLE', 'MACHINE', 'BODYWEIGHT', 'NONE'] as const satisfies readonly Equipment[]

function schedule(v: unknown): ScheduleRule {
  const o = obj(v)
  const days = (x: unknown) => [...new Set(arr(x, 7).map((d) => int(d, 0, 6)))].sort()
  switch (o.type) {
    case 'WEEKDAYS': { const d = days(o.days); return { type: 'WEEKDAYS', days: d.length ? d : [1] } }
    case 'EVERY_N_DAYS': return { type: 'EVERY_N_DAYS', n: int(o.n, 1, 7) }
    case 'DAILY_EXCEPT': return { type: 'DAILY_EXCEPT', off: days(o.off) }
    default: return { type: 'FLEXIBLE' }
  }
}

function prescribed(v: unknown): PrescribedExercise {
  const o = obj(v)
  const reps_min = int(o.reps_min, 1, 100)
  return {
    exercise_id: id(o.exercise_id),
    name: optStr(o.name, 80),
    sets: int(o.sets, 1, 20),
    reps_min,
    reps_max: Math.max(reps_min, int(o.reps_max, 1, 100)),
    amrap_last_set: bool(o.amrap_last_set),
    rest_sec: int(o.rest_sec, 0, 900),
    warmup_enabled: bool(o.warmup_enabled),
    ...(o.superset_group != null ? { superset_group: str(o.superset_group, 8) } : {}),
  }
}

function exerciseDef(v: unknown): ExerciseDef {
  const o = obj(v)
  const exId = id(o.id)
  if (!exId.startsWith('custom_') && !exId.startsWith('lib_')) bad()
  const name = str(o.name, 80).trim() || bad()
  return {
    id: exId,
    name,
    category: oneOf(o.category, CATEGORIES),
    tracking_archetype: oneOf(o.tracking_archetype, ARCHETYPES),
    equipment: oneOf(o.equipment, EQUIPMENT),
    primary_muscles: arr(o.primary_muscles ?? [], 12).map((m) => str(m, 40)),
    progression_type: oneOf(o.progression_type, ['LINEAR', 'LINEAR_DEADLIFT', 'DOUBLE', 'NONE'] as const),
    default_rest_sec: int(o.default_rest_sec, 0, 900),
    substitutions: arr(o.substitutions ?? [], 12).map((m) => str(m, 80)),
    ...(o.increment_lbs != null ? { increment_lbs: int(o.increment_lbs, 1, 50) } : {}),
    ...(o.per_hand != null ? { per_hand: bool(o.per_hand) } : {}),
    ...(o.library_id != null ? { library_id: id(o.library_id) } : {}),
  }
}

function validate(raw: unknown): SharedProgram {
  try {
    const top = obj(raw)
    if (top.v !== VERSION) throw new Error('This program was shared from a newer version of Kinetra. Update the app and try again.')
    const p = obj(top.program)
    const days = arr(p.days, 7).map((d) => { const o = obj(d); return { id: id(o.id), name: str(o.name, 40).trim() || 'Day', focus: optStr(o.focus, 80) } })
    if (!days.length || new Set(days.map((d) => d.id)).size !== days.length) bad()
    const dayIds = new Set(days.map((d) => d.id))
    const phases: PhaseDef[] = arr(p.phases, 8).map((ph, i) => {
      const o = obj(ph)
      const w = obj(o.workouts)
      const workouts: PhaseDef['workouts'] = {}
      for (const d of dayIds) workouts[d] = arr(w[d] ?? [], 30).map(prescribed)
      return {
        phase: i + 1,
        name: str(o.name, 60) || `Phase ${i + 1}`,
        short_name: optStr(o.short_name, 20),
        summary: optStr(o.summary, 400),
        schedule: schedule(o.schedule),
        days_per_week: int(o.days_per_week, 1, 7),
        target_duration_minutes: int(o.target_duration_minutes ?? 60, 5, 300),
        gate_required: o.gate_required == null ? null : int(o.gate_required, 1, 200),
        amrap_enabled: bool(o.amrap_enabled),
        workouts,
      }
    })
    if (!phases.length) bad()
    phases[phases.length - 1].gate_required = null
    let readiness: ProgramDef['readiness']
    if (p.readiness != null) {
      const r = obj(p.readiness)
      readiness = {}
      for (const d of dayIds) {
        if (r[d] == null) continue
        readiness[d] = arr(r[d], 20).map((x): ReadinessItem => {
          const o = obj(x)
          return { id: id(o.id), label: str(o.label, 80), detail: optStr(o.detail, 300), ...(o.duration_sec != null ? { duration_sec: int(o.duration_sec, 1, 1800) } : {}) }
        })
      }
    }
    const program: ProgramDef = {
      id: '',
      template_id: p.template_id == null ? null : id(p.template_id),
      name: str(p.name, 60).trim() || 'Shared program',
      tagline: optStr(p.tagline, 140),
      icon: optStr(p.icon, 24) || 'dumbbell',
      days,
      phases,
      ...(readiness ? { readiness } : {}),
    }
    const exercises = arr(top.exercises ?? [], 200).map(exerciseDef)
    return { program, exercises, by: top.by == null ? null : str(top.by, 60) }
  } catch (e) {
    if (e instanceof Bad) throw new Error("This program link is damaged. Ask for a fresh one.")
    throw e
  }
}
