import { useEffect, useState, useSyncExternalStore } from 'react'
import { clearPendingProgram, decodeProgram, encodeProgram, exerciseIdsIn, programLink, type SharedProgram } from '../data/programShare'
import { adoptSharedProgram } from '../data/repo'
import { createPost, friendPrograms, isSignedIn, POST_MAX, sendProgramToApp, takeProgramFromInbox, type FriendProgram, type SharedProgramRef } from '../data/social'
import { getExercise } from '../domain/catalog'
import type { ExerciseDef, ProgramDef } from '../domain/types'
import { openExerciseInfo, Thumb } from './ExerciseInfo'
import { useLibrary, libraryItemFor } from '../data/library'
import { BrandMark } from './BrandMark'
import { Icon } from './Icon'
import { isStandalone } from './install'
import { Sheet } from './Sheet'

const countExercises = (p: ProgramDef) => exerciseIdsIn(p).length
const scheduleText = (p: ProgramDef) => {
  const ph = p.phases[0]
  return ph.schedule.type === 'EVERY_N_DAYS' ? `Every ${ph.schedule.n === 2 ? 'other' : `${ph.schedule.n}th`} day` : ph.schedule.type === 'FLEXIBLE' ? 'Train when you can' : `${ph.days_per_week} days a week`
}

// ─── Share ──────────────────────────────────────────────────────────────────

export function ShareProgramSheet({ program, by, signedIn, notify, onClose }: { program: ProgramDef; by: string | null; signedIn: boolean; notify: (m: string) => void; onClose: () => void }) {
  const [code, setCode] = useState<string | null>(null)
  const [posting, setPosting] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void encodeProgram(program, by).then(setCode)
  }, [program, by])
  const link = code ? programLink(code) : ''

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      notify('Link copied')
    } catch {
      notify("Couldn't copy. Long-press the link to copy it.")
    }
  }
  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: program.name, text: `Try my program “${program.name}” on Kinetra`, url: link })
      } catch {
        /* cancelled */
      }
    } else void copy()
  }
  const post = async () => {
    if (!code) return
    setBusy(true)
    try {
      const ref: SharedProgramRef = { code, name: program.name.slice(0, 60), days: program.days.length, exercises: countExercises(program) }
      await createPost({ body: message, gif: null, photo: null, program: ref })
      notify('Posted to your Feed')
      onClose()
    } catch (e) {
      notify(e instanceof Error ? e.message : "Couldn't post. Check your connection.")
    } finally {
      setBusy(false)
    }
  }

  if (posting)
    return (
      <Sheet
        title="Post to Feed"
        onClose={() => setPosting(false)}
        left={<button className="btn ghost" onClick={() => setPosting(false)}>Back</button>}
        right={<button className="btn ghost" style={{ fontWeight: 600 }} disabled={busy || !code} onClick={() => void post()}>{busy ? 'Posting…' : 'Post'}</button>}
      >
        <textarea className="input" rows={3} maxLength={POST_MAX} placeholder="Say something about it (optional)" value={message} onChange={(e) => setMessage(e.target.value)} style={{ resize: 'none', padding: 12, height: 'auto' }} />
        <div style={{ marginTop: 12 }}><ProgramCardView name={program.name} days={program.days.length} exercises={countExercises(program)} /></div>
        <p className="group-footer">Friends can open it and start it with one tap. Your weights and history aren’t included.</p>
      </Sheet>
    )

  return (
    <Sheet title="Share program" onClose={onClose} right={<button className="btn ghost" style={{ fontWeight: 600 }} onClick={onClose}>Done</button>}>
      <ProgramCardView name={program.name} days={program.days.length} exercises={countExercises(program)} sub={scheduleText(program)} />
      <div className="card list" style={{ marginTop: 16 }}>
        <button className="cell" disabled={!code} onClick={() => void share()}><Icon name="share" /> {typeof navigator.share === 'function' ? 'Share link…' : 'Copy link'}</button>
        {typeof navigator.share === 'function' && <button className="cell" disabled={!code} onClick={() => void copy()}><Icon name="link" /> Copy link</button>}
        {signedIn && <button className="cell" disabled={!code} onClick={() => setPosting(true)}><Icon name="list" /> Post to Feed</button>}
      </div>
      <p className="group-footer">
        The link holds the whole program: days, exercises, sets, reps and rest{program.phases.length > 1 ? ', and every phase' : ''}. Your weights and workout history stay private.
      </p>
    </Sheet>
  )
}

export function ProgramCardView({ name, days, exercises, sub, onOpen }: { name: string; days: number; exercises: number; sub?: string; onOpen?: () => void }) {
  const body = (
    <>
      <span className="program-card-icon"><Icon name="calendar" size={20} /></span>
      <span className="grow" style={{ minWidth: 0 }}>
        <span className="program-card-name">{name}</span>
        <span className="tiny muted">{[sub, `${days} ${days === 1 ? 'day' : 'days'}`, `${exercises} exercises`].filter(Boolean).join(' · ')}</span>
      </span>
      {onOpen && <Icon name="chevronRight" className="chev" />}
    </>
  )
  return onOpen ? <button className="program-card" onClick={onOpen}>{body}</button> : <div className="program-card">{body}</div>
}

// ─── Preview & start ────────────────────────────────────────────────────────

let pending: string | null = null
const listeners = new Set<() => void>()
export function openProgramPreview(code: string) {
  pending = code
  listeners.forEach((l) => l())
}

/** Pulls a program code out of whatever was pasted: a full link, or just the code. */
export function parseProgramInput(text: string): string | null {
  const t = text.trim()
  if (!t) return null
  try {
    const code = new URL(t).searchParams.get('program')
    if (code && /^[A-Za-z0-9_-]+$/.test(code)) return code
  } catch {
    /* not a URL */
  }
  const m = t.match(/[?&]program=([A-Za-z0-9_-]+)/)
  if (m) return m[1]
  return /^[A-Za-z0-9_-]{40,}$/.test(t) ? t : null
}

/**
 * Shows a shared program from a link (?program=), a Feed post, a paste, or the browser → app inbox.
 * Mount once. Before onboarding, `canAdopt` is false: the preview still shows (and can be sent to
 * the installed app), and it opens again once setup is done.
 */
export function ProgramLinkHandler({ notify, initial, signedIn, canAdopt = true }: { notify: (m: string) => void; initial: string | null; signedIn: boolean; canAdopt?: boolean }) {
  const code = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => pending,
  )
  useEffect(() => {
    if (initial) openProgramPreview(initial)
  }, [initial])
  // The installed app checks for programs sent from the browser whenever it comes to the front.
  useEffect(() => {
    if (!signedIn || !isStandalone() || !canAdopt) return
    let busy = false
    const check = () => {
      if (busy || document.visibilityState !== 'visible') return
      busy = true
      void takeProgramFromInbox()
        .then((c) => c && openProgramPreview(c))
        .finally(() => { busy = false })
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [signedIn, canAdopt])
  if (!code) return null
  const close = () => {
    if (canAdopt) clearPendingProgram()
    pending = null
    listeners.forEach((l) => l())
  }
  return <ProgramPreviewSheet key={code} code={code} notify={notify} onClose={close} canAdopt={canAdopt} />
}

/** On a phone's browser (not the installed app), where a tapped link lands on iPhone. */
const inPhoneBrowser = () => !isStandalone() && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)

function OpenInApp({ code }: { code: string }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null)
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'copied' | 'error'>('idle')
  useEffect(() => {
    void isSignedIn().then(setSignedIn)
  }, [])
  const send = async () => {
    setState('sending')
    try {
      await sendProgramToApp(code)
      setState('sent')
    } catch {
      setState('error')
    }
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(programLink(code))
      setState('copied')
    } catch {
      setState('error')
    }
  }
  return (
    <div className="card card-pad open-in-app">
      <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
        <BrandMark size={34} />
        <div className="grow">
          <p style={{ fontWeight: 600 }}>Use the Kinetra app on your Home Screen?</p>
          {state === 'sent' ? (
            <p className="small" style={{ marginTop: 4 }}><b>Sent.</b> Open Kinetra from your Home Screen and the program will be waiting.</p>
          ) : state === 'copied' ? (
            <p className="small" style={{ marginTop: 4 }}><b>Link copied.</b> Open Kinetra, go to You → Program → Change program, and tap <b>Paste a program link</b>.</p>
          ) : (
            <p className="small muted" style={{ marginTop: 4 }}>
              {signedIn ? 'Links open in your browser. Send it to the app instead, where your workouts are.' : 'Links open in your browser. Copy it, then paste it in the app.'}
            </p>
          )}
          {state === 'error' && <p className="small" style={{ marginTop: 4, color: 'var(--danger)' }}>That didn’t work. Check your connection and try again.</p>}
        </div>
      </div>
      {state !== 'sent' && state !== 'copied' && (
        <button className="btn primary block" style={{ marginTop: 12 }} disabled={signedIn === null || state === 'sending'} onClick={() => void (signedIn ? send() : copy())}>
          {state === 'sending' ? 'Sending…' : signedIn ? 'Send to my Kinetra app' : 'Copy link for the app'}
        </button>
      )}
    </div>
  )
}

function ProgramPreviewSheet({ code, notify, onClose, canAdopt }: { code: string; notify: (m: string) => void; onClose: () => void; canAdopt: boolean }) {
  const [shared, setShared] = useState<SharedProgram | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const { lib } = useLibrary()
  useEffect(() => {
    decodeProgram(code).then(setShared, (e: Error) => setError(e.message))
  }, [code])

  if (error)
    return (
      <Sheet title="Can’t open program" onClose={onClose}>
        <p className="muted" style={{ textAlign: 'center', margin: '0 8px 18px' }}>{error}</p>
        <button className="btn block" style={{ background: 'var(--surface)' }} onClick={onClose}>OK</button>
      </Sheet>
    )
  if (!shared)
    return (
      <Sheet onClose={onClose}>
        <div className="empty"><span className="spinner" style={{ margin: '0 auto' }} /></div>
      </Sheet>
    )

  const { program } = shared
  const phoneBrowser = inPhoneBrowser()
  const defs = new Map(shared.exercises.map((d) => [d.id, d]))
  const exName = (id: string) => defs.get(id)?.name ?? getExercise(id).name
  const phase = program.phases[0]
  const info = (id: string) => {
    const def: ExerciseDef | undefined = defs.get(id)
    if (def?.library_id) openExerciseInfo({ libId: def.library_id })
    else openExerciseInfo({ exerciseId: id })
  }
  const thumbItem = (id: string) => {
    if (!lib) return null
    const def = defs.get(id)
    return def?.library_id ? (lib.byId.get(def.library_id) ?? null) : libraryItemFor(lib, id)
  }
  const start = async () => {
    setBusy(true)
    try {
      await adoptSharedProgram(shared)
      notify(`Started ${program.name}`)
      onClose()
    } catch {
      notify("Couldn't start the program. Try again.")
      setBusy(false)
    }
  }

  return (
    <Sheet title="Shared program" onClose={onClose} right={<button className="btn ghost" onClick={onClose}>Close</button>}>
      {phoneBrowser && <OpenInApp code={code} />}
      <h2 className="program-title" style={phoneBrowser ? { marginTop: 18 } : undefined}>{program.name}</h2>
      {shared.by && <p className="small muted" style={{ marginTop: 2 }}>Shared by {shared.by}</p>}
      {program.tagline && <p className="muted" style={{ marginTop: 8 }}>{program.tagline}</p>}
      <div className="row wrap" style={{ gap: 6, marginTop: 12 }}>
        <span className="chip">{scheduleText(program)}</span>
        <span className="chip">{program.days.length} {program.days.length === 1 ? 'day' : 'days'}</span>
        {program.phases.length > 1 && <span className="chip accent">{program.phases.length} phases</span>}
      </div>

      {program.days.map((d) => {
        const list = phase.workouts[d.id] ?? []
        return (
          <div key={d.id}>
            <div className="group-header">{d.name}{d.focus ? ` · ${d.focus}` : ''}</div>
            <div className="card list">
              {list.length === 0 && <div className="cell muted small">Rest or free choice</div>}
              {list.map((p, i) => (
                <div key={`${p.exercise_id}-${i}`} className="cell lib-row">
                  <button className="lib-row-main" onClick={() => info(p.exercise_id)}>
                    <Thumb lib={lib} item={thumbItem(p.exercise_id)} />
                    <span className="grow">
                      <span style={{ display: 'block', fontWeight: 500 }}>{p.name || exName(p.exercise_id)}</span>
                      <span className="tiny muted num">{p.sets} × {p.reps_min === p.reps_max ? p.reps_min : `${p.reps_min}–${p.reps_max}`}{p.amrap_last_set ? ', last set max' : ''}</span>
                    </span>
                  </button>
                  <Icon name="info" className="faint" size={16} />
                </div>
              ))}
            </div>
          </div>
        )
      })}
      {program.phases.length > 1 && <p className="group-footer">Showing {phase.name}. Later phases unlock as you train.</p>}

      {!canAdopt ? (
        <p className="group-footer" style={{ marginTop: 20 }}>To use it in this browser instead, finish setting up Kinetra here. The program will open again when you’re done.</p>
      ) : confirming ? (
        <div className="card card-pad" style={{ marginTop: 20 }}>
          <p style={{ fontWeight: 600 }}>Switch to {program.name}?</p>
          <p className="small muted" style={{ marginTop: 4 }}>It becomes your active program from day one. Your workout history and weights stay as they are.</p>
          <div className="row" style={{ marginTop: 14 }}>
            <button className="btn grow" style={{ background: 'var(--surface-2)' }} onClick={() => setConfirming(false)}>Cancel</button>
            <button className="btn primary grow" disabled={busy} onClick={() => void start()}>{busy ? 'Starting…' : 'Start program'}</button>
          </div>
        </div>
      ) : (
        <button className={`btn ${phoneBrowser ? '' : 'primary '}lg block`} style={{ marginTop: 20, ...(phoneBrowser ? { background: 'var(--surface)' } : {}) }} onClick={() => setConfirming(true)}>
          {phoneBrowser ? 'Use it in this browser' : 'Use this program'}
        </button>
      )}
    </Sheet>
  )
}

// ─── More programs (Change program sheet) ───────────────────────────────────

/** Paste a shared link, plus programs you and your friends have posted. */
export function ProgramSources({ signedIn, onOpen }: { signedIn: boolean; onOpen: () => void }) {
  const [friends, setFriends] = useState<FriendProgram[] | null>(null)
  const [pasting, setPasting] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (signedIn) void friendPrograms().then(setFriends, () => setFriends([]))
  }, [signedIn])
  const open = (code: string) => {
    onOpen()
    openProgramPreview(code)
  }
  const paste = async () => {
    // Reading the clipboard shows iOS's own "Paste" button; if that's refused, type or paste by hand.
    try {
      const clip = await navigator.clipboard.readText()
      const code = parseProgramInput(clip)
      if (code) return open(code)
    } catch {
      /* fall through */
    }
    setPasting(true)
  }
  const submit = () => {
    const code = parseProgramInput(text)
    if (code) open(code)
    else setError('That doesn’t look like a Kinetra program link.')
  }
  return (
    <>
      <div className="group-header">Shared programs</div>
      <div className="card list">
        <button className="cell" onClick={() => void paste()}>
          <Icon name="link" />
          <span className="grow">
            <span style={{ display: 'block' }}>Paste a program link</span>
            <span className="tiny muted">From a message, email or note</span>
          </span>
        </button>
        {friends?.map((f) => (
          <button key={f.post_id} className="cell" onClick={() => open(f.code)}>
            <span className="program-card-icon" style={{ width: 32, height: 32, borderRadius: 9 }}><Icon name="calendar" size={16} /></span>
            <span className="grow">
              <span style={{ display: 'block' }}>{f.name}</span>
              <span className="tiny muted">{f.mine ? 'You' : f.by?.display_name || (f.by ? `@${f.by.username}` : 'A friend')} · {f.days} {f.days === 1 ? 'day' : 'days'} · {f.exercises} exercises</span>
            </span>
            <Icon name="chevronRight" className="chev" />
          </button>
        ))}
      </div>
      {signedIn && friends && friends.length === 0 && <p className="group-footer">Programs your friends post to the Feed show up here.</p>}
      {pasting && (
        <Sheet
          title="Paste a program link"
          onClose={() => setPasting(false)}
          left={<button className="btn ghost" onClick={() => setPasting(false)}>Cancel</button>}
          right={<button className="btn ghost" style={{ fontWeight: 600 }} disabled={!text.trim()} onClick={submit}>Open</button>}
        >
          <textarea
            className="input"
            rows={4}
            placeholder="Paste the link here"
            value={text}
            onChange={(e) => { setText(e.target.value); setError(null) }}
            style={{ resize: 'none', padding: 12, height: 'auto', fontSize: 16 }}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
          {error && <p className="small" style={{ margin: '8px 4px 0', color: 'var(--danger)' }}>{error}</p>}
          <p className="group-footer">Touch and hold in the box, then tap Paste.</p>
        </Sheet>
      )}
    </>
  )
}
