import { useMemo, useState } from 'react'
import { noteRecent, useFavorites, useRecent } from '../data/favorites'
import {
  appIdForLibrary,
  displayName,
  archetypeOf,
  ensureLibraryExercise,
  equipmentLabel,
  fitsPreset,
  libraryExerciseId,
  libraryItemFor,
  muscleLabel,
  useLibrary,
  type LibItem,
} from '../data/library'
import { saveCustomExercise, uuid } from '../data/repo'
import { allExercises } from '../domain/catalog'
import type { Category, Equipment, ExerciseDef, TrackingArchetype } from '../domain/types'
import { useCustomExercises, useProfile } from './data'
import { openExerciseInfo, Thumb } from './ExerciseInfo'
import { Icon } from './Icon'
import { Sheet } from './Sheet'

const GROUPS: { cat: Category; label: string }[] = [
  { cat: 'PUSH', label: 'Chest, shoulders and triceps' },
  { cat: 'PULL', label: 'Back and biceps' },
  { cat: 'LEGS', label: 'Legs' },
  { cat: 'MOBILITY', label: 'Core' },
]

const EQUIPMENT: { v: Equipment; label: string }[] = [
  { v: 'BARBELL', label: 'Barbell' },
  { v: 'DUMBBELL', label: 'Dumbbell' },
  { v: 'CABLE', label: 'Cable' },
  { v: 'MACHINE', label: 'Machine' },
  { v: 'BODYWEIGHT', label: 'Body' },
]

type Kind = 'strength' | 'activity'
const STRENGTH: TrackingArchetype[] = ['WEIGHT_REPS', 'BODYWEIGHT_REPS']
const fitsKind = (a: TrackingArchetype, kind: Kind) => (kind === 'strength' ? STRENGTH.includes(a) : a !== 'WEIGHT_REPS')

const MUSCLE_GROUPS: { key: string; label: string; muscles: string[] }[] = [
  { key: 'chest', label: 'Chest', muscles: ['chest'] },
  { key: 'back', label: 'Back', muscles: ['lats', 'middle back', 'lower back', 'traps', 'upper back'] },
  { key: 'shoulders', label: 'Shoulders', muscles: ['shoulders', 'delts', 'front delts'] },
  { key: 'arms', label: 'Arms', muscles: ['biceps', 'triceps', 'forearms', 'grip'] },
  { key: 'legs', label: 'Legs', muscles: ['quadriceps', 'quads', 'hamstrings', 'calves', 'adductors', 'abductors', 'posterior chain'] },
  { key: 'glutes', label: 'Glutes', muscles: ['glutes'] },
  { key: 'core', label: 'Core', muscles: ['abdominals', 'core'] },
]
const EQUIP_FILTERS: { key: string; label: string; match: string[] }[] = [
  { key: 'barbell', label: 'Barbell', match: ['barbell', 'e-z curl bar'] },
  { key: 'dumbbell', label: 'Dumbbell', match: ['dumbbell'] },
  { key: 'kettlebell', label: 'Kettlebell', match: ['kettlebells'] },
  { key: 'cable', label: 'Cable', match: ['cable'] },
  { key: 'machine', label: 'Machine', match: ['machine'] },
  { key: 'body', label: 'Bodyweight', match: ['body only', 'none'] },
  { key: 'bands', label: 'Bands', match: ['bands'] },
]
const DEF_EQUIP: Record<Equipment, string> = { BARBELL: 'barbell', DUMBBELL: 'dumbbell', CABLE: 'cable', MACHINE: 'machine', BODYWEIGHT: 'body only', NONE: 'none' }

interface Entry {
  /** App id once picked (built-in, custom, or lib_<id>). */
  id: string
  name: string
  item: LibItem | null
  def: ExerciseDef | null
  equipment: string
  muscles: string[]
  mine: boolean
}

const PAGE = 60

/** Searchable exercise list backed by the open library, with filters, favourites and "create your own". */
export function ExercisePicker({
  title = 'Add exercise',
  kind = 'strength',
  archetype,
  onPick,
  onClose,
}: {
  title?: string
  kind?: Kind
  /** Only exercises logged this way. */
  archetype?: TrackingArchetype
  onPick: (id: string) => void
  onClose: () => void
}) {
  const custom = useCustomExercises() // re-render when custom exercises change
  const { lib, error } = useLibrary()
  const profile = useProfile()
  const favs = useFavorites()
  const recent = useRecent()
  const [q, setQ] = useState('')
  const [muscle, setMuscle] = useState<string | null>(null)
  const [equip, setEquip] = useState<string | null>(null)
  const [mySetup, setMySetup] = useState<boolean | null>(null)
  const [shown, setShown] = useState(PAGE)
  const [creating, setCreating] = useState(false)
  const preset = profile?.equipment_preset ?? 'GYM'
  const onlyMine = mySetup ?? preset !== 'GYM'

  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = []
    const seen = new Set<string>()
    for (const def of allExercises()) {
      if (!fitsKind(def.tracking_archetype, kind) || (archetype && def.tracking_archetype !== archetype)) continue
      const item = lib ? libraryItemFor(lib, def.id) : null
      if (def.library_id && lib && !def.id.startsWith('custom_')) continue // listed from the library below
      out.push({ id: def.id, name: def.name, item, def, equipment: item?.equipment ?? DEF_EQUIP[def.equipment], muscles: item?.primary ?? def.primary_muscles, mine: def.id.startsWith('custom_') })
      seen.add(def.id)
      if (item) seen.add(libraryExerciseId(item.id))
    }
    for (const item of lib?.items ?? []) {
      const id = appIdForLibrary(item)
      if (seen.has(id) || seen.has(libraryExerciseId(item.id))) continue
      const arch = archetypeOf(item)
      if (!fitsKind(arch, kind) || (archetype && arch !== archetype)) continue
      seen.add(id)
      out.push({ id, name: displayName(item.name), item, def: null, equipment: item.equipment, muscles: item.primary, mine: false })
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
  }, [lib, kind, archetype, custom])

  const needle = q.trim().toLowerCase()
  const words = needle.split(/\s+/).filter(Boolean)
  const group = MUSCLE_GROUPS.find((g) => g.key === muscle)
  const eq = EQUIP_FILTERS.find((e) => e.key === equip)
  const filtered = entries.filter(
    (e) =>
      words.every((w) => e.name.toLowerCase().includes(w) || e.muscles.some((m) => m.includes(w))) &&
      (!group || e.muscles.some((m) => group.muscles.includes(m))) &&
      (!eq || eq.match.includes(e.equipment)) &&
      (!onlyMine || !e.item || fitsPreset(e.item, preset)),
  )
  // Simple exercises first when searching, so "bench" shows Bench Press before variations.
  if (words.length) filtered.sort((a, b) => Number(!a.name.toLowerCase().startsWith(words[0])) - Number(!b.name.toLowerCase().startsWith(words[0])) || a.name.length - b.name.length)

  const browsing = !words.length && !muscle && !equip
  const byId = new Map(entries.map((e) => [e.id, e]))
  const favEntries = favs.map((k) => byId.get(k)).filter((e): e is Entry => !!e)
  const recentEntries = recent.map((k) => byId.get(k)).filter((e): e is Entry => !!e && !favs.includes(e.id)).slice(0, 6)
  const mine = entries.filter((e) => e.mine)

  const pick = async (e: Entry) => {
    const id = e.def ? e.id : await ensureLibraryExercise(e.item!)
    void noteRecent(id)
    onPick(id)
  }
  const info = (e: Entry) =>
    openExerciseInfo(e.def ? { exerciseId: e.id } : { libId: e.item!.id }, { choose: { label: kind === 'strength' ? 'Add this exercise' : 'Log this', run: (id) => { void noteRecent(id); onPick(id) } } })

  if (creating) return <CreateExercise initialName={q} onClose={() => setCreating(false)} onCreated={(id) => onPick(id)} />

  const row = (e: Entry) => (
    <div className="cell lib-row" key={e.id}>
      <button className="lib-row-main" onClick={() => void pick(e)}>
        <Thumb lib={lib} item={e.item} />
        <span className="grow">
          <span style={{ display: 'block', fontWeight: 500 }}>{e.name}</span>
          <span className="tiny muted">
            {[equipmentLabel(e.equipment), e.muscles.slice(0, 2).map(muscleLabel).join(', '), e.item?.video ? 'Video' : ''].filter(Boolean).join(' · ')}
          </span>
        </span>
      </button>
      <button className="icon-btn info-btn" aria-label={`How to do ${e.name}`} onClick={() => info(e)}><Icon name="info" /></button>
    </div>
  )
  const section = (label: string, list: Entry[]) =>
    list.length > 0 && (
      <div key={label}>
        <div className="group-header">{label}</div>
        <div className="card list">{list.map(row)}</div>
      </div>
    )

  return (
    <Sheet title={title} onClose={onClose} right={<button className="btn ghost" onClick={onClose}>Cancel</button>}>
      <div className="row" style={{ background: 'var(--surface-3)', borderRadius: 10, padding: '0 10px', marginBottom: 10 }}>
        <Icon name="search" size={17} className="faint" />
        <input className="input" style={{ background: 'transparent', height: 38, padding: 0 }} placeholder={lib ? `Search ${entries.length} exercises` : 'Search'} value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE) }} />
        {q && <button className="icon-btn" aria-label="Clear search" onClick={() => setQ('')}><Icon name="x" size={16} /></button>}
      </div>
      <div className="chips-scroll" role="group" aria-label="Muscle">
        {MUSCLE_GROUPS.map((g) => (
          <button key={g.key} className="filter-chip" aria-pressed={muscle === g.key} onClick={() => { setMuscle(muscle === g.key ? null : g.key); setShown(PAGE) }}>{g.label}</button>
        ))}
      </div>
      <div className="chips-scroll" role="group" aria-label="Equipment">
        {preset !== 'GYM' && (
          <button className="filter-chip" aria-pressed={onlyMine} onClick={() => setMySetup(!onlyMine)}>Fits my setup</button>
        )}
        {EQUIP_FILTERS.map((f) => (
          <button key={f.key} className="filter-chip" aria-pressed={equip === f.key} onClick={() => { setEquip(equip === f.key ? null : f.key); setShown(PAGE) }}>{f.label}</button>
        ))}
      </div>
      {error && !lib && <p className="small muted" style={{ margin: '10px 4px 0' }}>Connect once to load the full exercise library. Your own exercises are below.</p>}

      {browsing && section('Favourites', favEntries)}
      {browsing && section('Recent', recentEntries)}
      {browsing && section('Your exercises', mine)}
      <div className="group-header">{browsing ? 'All exercises' : `${filtered.length} ${filtered.length === 1 ? 'match' : 'matches'}`}</div>
      {filtered.length > 0 ? (
        <div className="card list">{filtered.slice(0, shown).map(row)}</div>
      ) : (
        <p className="small muted" style={{ margin: '0 16px' }}>Nothing matches. Try fewer words or clear a filter.</p>
      )}
      {filtered.length > shown && (
        <button className="btn block" style={{ marginTop: 10 }} onClick={() => setShown((n) => n + PAGE * 2)}>Show more ({filtered.length - shown})</button>
      )}
      {kind === 'strength' && (
        <div className="card" style={{ marginTop: 16 }}>
          <button className="cell" style={{ color: 'var(--tint)' }} onClick={() => setCreating(true)}>
            <Icon name="plus" /> Create “{q.trim() || 'new exercise'}”
          </button>
        </div>
      )}
    </Sheet>
  )
}

export function CreateExercise({ initialName = '', onClose, onCreated }: { initialName?: string; onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState(initialName)
  const [equipment, setEquipment] = useState<Equipment>('DUMBBELL')
  const [category, setCategory] = useState<Category>('PUSH')
  const save = async () => {
    const def: ExerciseDef = {
      id: `custom_${uuid()}`,
      name: name.trim(),
      category,
      tracking_archetype: equipment === 'BODYWEIGHT' ? 'BODYWEIGHT_REPS' : 'WEIGHT_REPS',
      equipment,
      primary_muscles: [],
      progression_type: equipment === 'BODYWEIGHT' ? 'NONE' : 'DOUBLE',
      default_rest_sec: equipment === 'BARBELL' ? 150 : 90,
      substitutions: [],
      per_hand: equipment === 'DUMBBELL',
    }
    await saveCustomExercise(def)
    onCreated(def.id)
  }
  return (
    <Sheet
      title="New exercise"
      onClose={onClose}
      left={<button className="btn ghost" onClick={onClose}>Cancel</button>}
      right={<button className="btn ghost" style={{ fontWeight: 600 }} disabled={!name.trim()} onClick={() => void save()}>Add</button>}
    >
      <input className="input" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      <div className="group-header">Equipment</div>
      <div className="seg block">
        {EQUIPMENT.map((e) => (
          <button key={e.v} aria-pressed={equipment === e.v} onClick={() => setEquipment(e.v)}>{e.label}</button>
        ))}
      </div>
      <div className="group-header">Body area</div>
      <div className="seg block">
        {GROUPS.map((g) => (
          <button key={g.cat} aria-pressed={category === g.cat} onClick={() => setCategory(g.cat)}>{g.label.split(',')[0].split(' and ')[0]}</button>
        ))}
      </div>
      <p className="group-footer">
        {equipment === 'BODYWEIGHT'
          ? 'Logged as reps. Add or subtract weight for assisted or weighted sets.'
          : 'Uses rep ranges: once every set hits the top of the range, the weight goes up.'}
      </p>
    </Sheet>
  )
}
