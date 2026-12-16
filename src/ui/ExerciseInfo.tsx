import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { db } from '../data/db'
import { toggleFavorite, useFavorites } from '../data/favorites'
import {
  alternativesFor,
  appIdForLibrary,
  displayName,
  ensureLibraryExercise,
  equipmentLabel,
  imageUrl,
  LEVEL_LABEL,
  libraryItemFor,
  muscleLabel,
  useLibrary,
  type LibItem,
  type Library,
} from '../data/library'
import { getExercise } from '../domain/catalog'
import { useProfile } from './data'
import { fmtWeight } from './hooks'
import { Icon } from './Icon'
import { Sheet } from './Sheet'

// ─── Open from anywhere ─────────────────────────────────────────────────────

export type InfoTarget = { exerciseId: string; libId?: undefined } | { libId: string; exerciseId?: undefined }
interface InfoRequest {
  target: InfoTarget
  /** Shown as the main button, e.g. "Add to workout" or "Swap in". Receives the app exercise id. */
  choose?: { label: string; run: (exerciseId: string) => void }
  /** Offer alternatives with a choose button each (for swapping). */
  chooseAlternatives?: boolean
  /** An extra action below the alternatives, e.g. "Search all exercises". */
  more?: { label: string; run: () => void }
}

let current: InfoRequest | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function openExerciseInfo(target: InfoTarget, opts: Omit<InfoRequest, 'target'> = {}) {
  current = { target, ...opts }
  emit()
}
export const closeExerciseInfo = () => {
  current = null
  emit()
}

/** Mount once near the app root. */
export function ExerciseInfoHost() {
  const req = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => current,
  )
  if (!req) return null
  return <ExerciseInfoSheet key={JSON.stringify(req.target)} req={req} onClose={closeExerciseInfo} />
}

/** An exercise name you can tap to see how it's done. */
export function ExName({ id, children, className, style }: { id: string; children?: ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <button
      type="button"
      className={`ex-link${className ? ` ${className}` : ''}`}
      style={style}
      onClick={(e) => {
        e.stopPropagation()
        openExerciseInfo({ exerciseId: id })
      }}
    >
      {children ?? getExercise(id).name}
    </button>
  )
}

// ─── Demo ───────────────────────────────────────────────────────────────────

/**
 * Video when there is one and we're online; otherwise the start and end photos, alternating like a GIF.
 * iOS (especially the installed app) only autoplays video that is muted as an attribute, and
 * Low Power Mode blocks autoplay entirely, so a tap-to-play button covers that case.
 */
export function Demo({ lib, item, compact }: { lib: Library; item: LibItem; compact?: boolean }) {
  const [videoFailed, setVideoFailed] = useState(false)
  const [paused, setPaused] = useState(false)
  const online = useOnline()
  const fail = useCallback(() => setVideoFailed(true), [])
  if (item.video && !videoFailed && !compact && online) {
    return <DemoVideo lib={lib} item={item} onFail={fail} />
  }
  if (!item.images) {
    return (
      <div className={`demo empty${compact ? ' compact' : ''}`}>
        <Icon name="image" size={compact ? 18 : 28} className="faint" />
        {!compact && <span className="small muted">No demo for this one yet</span>}
      </div>
    )
  }
  return (
    <button type="button" className={`demo${compact ? ' compact' : ''}${paused ? ' paused' : ''}`} onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Play demonstration' : 'Pause demonstration'} disabled={compact}>
      <img src={imageUrl(lib, item, 0)} crossOrigin="anonymous" alt={`${item.name}, start position`} decoding="async" />
      {item.images > 1 && <img className="b" src={imageUrl(lib, item, 1)} crossOrigin="anonymous" alt={`${item.name}, end position`} decoding="async" />}
      {paused && !compact && <span className="demo-play"><Icon name="play" size={22} /></span>}
    </button>
  )
}

function DemoVideo({ lib, item, onFail }: { lib: Library; item: LibItem; onFail: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [blocked, setBlocked] = useState(false)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    // React sets `muted` only as a property; iOS checks the attribute before allowing autoplay.
    v.muted = true
    v.defaultMuted = true
    v.setAttribute('muted', '')
    v.setAttribute('playsinline', '')
    v.setAttribute('webkit-playsinline', '')
    v.play().then(() => setBlocked(false), () => setBlocked(true))
    // If the video never starts (slow connection), fall back to photos.
    const t = window.setTimeout(() => { if (v.readyState < 2) onFail() }, 12000)
    return () => window.clearTimeout(t)
  }, [onFail])
  const play = () => {
    const v = ref.current
    if (!v) return
    if (v.paused) v.play().then(() => setBlocked(false), () => setBlocked(true))
    else v.pause()
  }
  return (
    <button type="button" className="demo" onClick={play} aria-label={`${item.name} demonstration video. Tap to play or pause`}>
      <video
        ref={ref}
        src={item.video!.url}
        poster={item.images ? imageUrl(lib, item, 0) : undefined}
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        disablePictureInPicture
        onPlaying={() => { setLoading(false); setBlocked(false) }}
        onPause={() => setBlocked(true)}
        onError={onFail}
      />
      {blocked ? <span className="demo-play"><Icon name="play" size={22} /></span> : loading ? <span className="demo-play"><span className="spinner" /></span> : null}
    </button>
  )
}

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  return online
}

export function Thumb({ lib, item }: { lib: Library | null; item: LibItem | null }) {
  if (!lib || !item?.images) return <span className="ex-thumb empty"><Icon name="dumbbell" size={16} /></span>
  return <img className="ex-thumb" src={imageUrl(lib, item, 0)} crossOrigin="anonymous" alt="" loading="lazy" decoding="async" />
}

// ─── Sheet ──────────────────────────────────────────────────────────────────

function ExerciseInfoSheet({ req, onClose }: { req: InfoRequest; onClose: () => void }) {
  const { lib, error } = useLibrary()
  const [target, setTarget] = useState<InfoTarget>(req.target)
  const [back, setBack] = useState<InfoTarget[]>([])
  useEffect(() => setTarget(req.target), [req.target])

  const item: LibItem | null = !lib ? null : target.libId ? (lib.byId.get(target.libId) ?? null) : libraryItemFor(lib, target.exerciseId!)
  const appId = target.exerciseId ?? (item ? appIdForLibrary(item) : null)
  const ex = appId ? getExercise(appId) : null
  const title = ex && (target.exerciseId || ex.library_id || item) ? (target.exerciseId ? ex.name : item && displayName(item.name)) : item && displayName(item.name)
  const favs = useFavorites()
  const fav = !!appId && favs.includes(appId)

  const go = (t: InfoTarget) => {
    setBack((b) => [...b, target])
    setTarget(t)
    document.querySelector('.sheet-body')?.scrollTo({ top: 0 })
  }
  const choose = async (it: LibItem | null) => {
    if (!req.choose) return
    const id = it ? await ensureLibraryExercise(it) : appId
    if (id) req.choose.run(id)
    onClose()
  }

  return (
    <Sheet
      title={title ?? 'Exercise'}
      onClose={onClose}
      left={
        back.length ? (
          <button className="btn ghost" onClick={() => { setTarget(back[back.length - 1]); setBack((b) => b.slice(0, -1)) }}>
            <Icon name="chevronLeft" /> Back
          </button>
        ) : undefined
      }
      right={
        <div className="row" style={{ gap: 0 }}>
          {appId && (
            <button className={`icon-btn fav${fav ? ' on' : ''}`} aria-pressed={fav} aria-label={fav ? 'Remove from favourites' : 'Add to favourites'} onClick={() => void toggleFavorite(appId)}>
              <Icon name="star" />
            </button>
          )}
          <button className="btn ghost" style={{ fontWeight: 600 }} onClick={onClose}>Done</button>
        </div>
      }
    >
      {!lib && !error && <div className="demo skeleton" />}
      {error && !lib && <p className="muted small">The exercise library needs a connection the first time. It’s saved for offline use after that.</p>}
      {lib && item && (
        <>
          <Demo lib={lib} item={item} />
          <Credit lib={lib} item={item} />
          <div className="row wrap" style={{ gap: 6, marginTop: 12 }}>
            <span className="chip">{LEVEL_LABEL[item.level]}</span>
            <span className="chip">{equipmentLabel(item.equipment)}</span>
            {item.mechanic && <span className="chip">{item.mechanic === 'compound' ? 'Compound' : 'Isolation'}</span>}
            {item.video && <span className="chip accent">Video</span>}
          </div>
          <Muscles item={item} />
        </>
      )}
      {lib && !item && ex && (
        <p className="muted small" style={{ marginTop: 4 }}>
          There’s no demo for “{ex.name}” in the library. {ex.primary_muscles.length ? `Works: ${ex.primary_muscles.join(', ')}.` : ''}
        </p>
      )}

      {req.choose && !(req.chooseAlternatives && back.length === 0) && (
        <button className="btn primary block" style={{ marginTop: 16 }} onClick={() => void choose(target.libId ? item : null)}>
          {req.choose.label}
        </button>
      )}

      {appId && <History exerciseId={appId} />}

      {item && item.steps.length > 0 && (
        <>
          <div className="group-header">How to do it</div>
          <ol className="steps">
            {item.steps.map((s, i) => <li key={i}>{s}</li>)}
          </ol>
        </>
      )}

      {lib && item && <Alternatives lib={lib} item={item} onOpen={(it) => go({ libId: it.id })} onChoose={req.chooseAlternatives && req.choose ? (it) => void choose(it) : undefined} chooseLabel={req.choose?.label} />}
      {req.more && (
        <div className="card" style={{ marginTop: 12 }}>
          <button className="cell" style={{ color: 'var(--tint)' }} onClick={() => { const m = req.more!; onClose(); m.run() }}>
            <Icon name="search" /> {req.more.label}
          </button>
        </div>
      )}
    </Sheet>
  )
}

function Credit({ lib, item }: { lib: Library; item: LibItem }) {
  const src = lib.sources.exercises
  return (
    <p className="tiny faint" style={{ marginTop: 6 }}>
      {item.video ? (
        <>Video by {item.video.by}, {item.video.license} via <a href={item.video.source} target="_blank" rel="noreferrer">wger</a>. </>
      ) : null}
      {item.images ? <>Photos and steps from <a href={src.url} target="_blank" rel="noreferrer">{src.name}</a>.</> : null}
    </p>
  )
}

function Muscles({ item }: { item: LibItem }) {
  if (!item.primary.length) return null
  return (
    <div className="card list" style={{ marginTop: 14 }}>
      <div className="cell">
        <span className="grow muted">Targets</span>
        <span style={{ fontWeight: 600, textAlign: 'right' }}>{item.primary.map(muscleLabel).join(', ')}</span>
      </div>
      {item.secondary.length > 0 && (
        <div className="cell">
          <span className="grow muted">Also works</span>
          <span style={{ textAlign: 'right' }}>{item.secondary.map(muscleLabel).join(', ')}</span>
        </div>
      )}
    </div>
  )
}

function History({ exerciseId }: { exerciseId: string }) {
  const profile = useProfile()
  const data = useLiveQuery(async () => {
    const entries = (await db.entries.where('exercise_id').equals(exerciseId).toArray()).filter((e) => e.set_type === 'WORKING' || e.set_type === 'AMRAP')
    if (!entries.length) return null
    const sessions = await db.sessions.bulkGet([...new Set(entries.map((e) => e.session_id))])
    const date = new Map(sessions.filter(Boolean).map((s) => [s!.id, s!.session_date]))
    const bySession = new Map<string, typeof entries>()
    for (const e of entries) if (date.has(e.session_id)) bySession.set(e.session_id, [...(bySession.get(e.session_id) ?? []), e])
    const rows = [...bySession.entries()]
      .map(([sid, es]) => ({ sid, date: date.get(sid)!, es: es.sort((a, b) => a.set_number - b.set_number) }))
      .sort((a, b) => b.date.localeCompare(a.date))
    const weighted = entries.filter((e) => e.actual_weight_lbs != null && e.actual_reps)
    const heaviest = weighted.reduce<(typeof entries)[number] | null>((m, e) => (!m || e.actual_weight_lbs! > m.actual_weight_lbs! ? e : m), null)
    const e1rm = weighted.reduce((m, e) => Math.max(m, e.e1rm_lbs ?? e.actual_weight_lbs! * (1 + e.actual_reps! / 30)), 0)
    const mostReps = entries.reduce((m, e) => Math.max(m, e.actual_reps ?? 0), 0)
    return { rows, heaviest, e1rm, mostReps, sessions: rows.length }
  }, [exerciseId])
  if (!data || !profile) return null
  const unit = profile.unit_system === 'METRIC' ? 'kg' : 'lb'
  const ex = getExercise(exerciseId)
  const weighted = ex.tracking_archetype === 'WEIGHT_REPS' && !!data.heaviest
  const setText = (e: (typeof data.rows)[number]['es'][number]) =>
    e.actual_reps == null ? (e.work_duration_sec ? `${e.work_duration_sec}s` : '—') : e.actual_weight_lbs ? `${fmtWeight(e.actual_weight_lbs)}×${e.actual_reps}` : `${e.actual_reps}`
  return (
    <>
      <div className="group-header">Your history</div>
      <div className="stat-row">
        {weighted ? (
          <>
            <div className="stat"><div className="v">{fmtWeight(data.heaviest!.actual_weight_lbs!)}<small> {unit}</small></div><div className="k">Heaviest</div></div>
            <div className="stat"><div className="v">{fmtWeight(Math.round(data.e1rm))}<small> {unit}</small></div><div className="k">Est. 1-rep max</div></div>
          </>
        ) : (
          <div className="stat"><div className="v">{data.mostReps || '—'}</div><div className="k">Most reps</div></div>
        )}
        <div className="stat"><div className="v">{data.sessions}</div><div className="k">Sessions</div></div>
      </div>
      <div className="card list" style={{ marginTop: 10 }}>
        {data.rows.slice(0, 5).map((r) => (
          <div className="cell" key={r.sid}>
            <span className="muted" style={{ minWidth: 64 }}>{new Date(r.date + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
            <span className="grow small" style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{r.es.map(setText).join(' · ')}</span>
          </div>
        ))}
      </div>
    </>
  )
}

function Alternatives({ lib, item, onOpen, onChoose, chooseLabel }: { lib: Library; item: LibItem; onOpen: (i: LibItem) => void; onChoose?: (i: LibItem) => void; chooseLabel?: string }) {
  const profile = useProfile()
  const alts = alternativesFor(lib, item, 12)
    .filter((a) => !profile || profile.equipment_preset === 'GYM' || a.equipment !== 'machine' && a.equipment !== 'cable')
    .slice(0, 6)
  if (!alts.length) return null
  return (
    <>
      <div className="group-header">{onChoose ? 'Or swap in' : 'Alternatives'}</div>
      <div className="card list">
        {alts.map((a) => (
          <div className="cell lib-row" key={a.id}>
            <button className="lib-row-main" onClick={() => onOpen(a)}>
              <Thumb lib={lib} item={a} />
              <span className="grow" style={{ textAlign: 'left' }}>
                <span style={{ display: 'block', fontWeight: 500 }}>{displayName(a.name)}</span>
                <span className="tiny muted">{equipmentLabel(a.equipment)} · {LEVEL_LABEL[a.level]}{a.video ? ' · Video' : ''}</span>
              </span>
            </button>
            {onChoose && <button className="btn sm" onClick={() => onChoose(a)}>{chooseLabel === 'Swap in' ? 'Swap' : 'Choose'}</button>}
          </div>
        ))}
      </div>
    </>
  )
}

/** Thumbnail for an app exercise; tapping it opens the how-to. */
export function ExThumb({ id }: { id: string }) {
  const { lib } = useLibrary()
  const item = lib ? libraryItemFor(lib, id) : null
  return (
    <button
      type="button"
      className="thumb-btn"
      aria-label={`How to do ${getExercise(id).name}`}
      onClick={(e) => {
        e.stopPropagation()
        openExerciseInfo({ exerciseId: id })
      }}
    >
      <Thumb lib={lib} item={item} />
    </button>
  )
}

/** Props that make a non-button element act like one (so it can hold tappable exercise names). */
export function pressable(onPress: () => void) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    onClick: onPress,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.target !== e.currentTarget) return
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onPress()
      }
    },
  }
}
