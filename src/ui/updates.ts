import { useSyncExternalStore } from 'react'
import { registerSW } from 'virtual:pwa-register'

/**
 * Keeps the installed app current.
 *
 * A home-screen app on iPhone usually *resumes* instead of restarting, and the service worker
 * serves the copy it already has, so a new version can sit unused for days. Every time the app
 * opens or comes back to the front we ask the server which version is live (`version.json`, never
 * cached). If it's newer than the one running, we fetch it and reload into it straight away. If
 * the normal service-worker update stalls (it can on iOS), we clear the old copy and load the new
 * one directly. Workouts in progress are saved on every tap, so a reload never loses anything.
 */

export type UpdateState = 'idle' | 'checking' | 'updating' | 'current' | 'offline'

let state: UpdateState = 'idle'
const listeners = new Set<() => void>()
function set(next: UpdateState) {
  state = next
  listeners.forEach((l) => l())
}
export function useUpdateState(): UpdateState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

let reg: ServiceWorkerRegistration | undefined
let lastCheck = 0
let busy = false

async function liveVersion(): Promise<string | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) return null
    const body = (await res.json()) as { version?: unknown }
    return typeof body.version === 'string' ? body.version : null
  } catch {
    return null
  }
}

/** Throw away the cached app (not exercise photos or your data) and load the live version. */
async function loadFresh(version: string) {
  // Only once per version per session, so a slow-to-refresh server can't cause a reload loop.
  const key = `fresh-load:${version}`
  if (sessionStorage.getItem(key)) {
    set('idle')
    busy = false
    return
  }
  sessionStorage.setItem(key, '1')
  try {
    const regs = await navigator.serviceWorker?.getRegistrations?.()
    await Promise.all((regs ?? []).map((r) => r.unregister()))
    const names = await caches.keys()
    await Promise.all(names.filter((n) => n.startsWith('workbox-precache')).map((n) => caches.delete(n)))
  } catch {
    // Reload anyway.
  }
  // The query makes the browser skip its own copy of the page too; the app tidies it away.
  const url = new URL(window.location.href)
  url.searchParams.set('v', version.replace(/\W+/g, ''))
  window.location.replace(url.toString())
}

/** Check for a new version now. `manual` shows "You're up to date" when there's nothing new. */
export async function checkForUpdate(manual = false) {
  if (busy || import.meta.env.DEV) return
  if (!manual && Date.now() - lastCheck < 30_000) return
  lastCheck = Date.now()
  if (!navigator.onLine) {
    if (manual) set('offline')
    return
  }
  busy = true
  if (manual) set('checking')
  const live = await liveVersion()
  if (!live) {
    busy = false
    set(manual ? 'offline' : 'idle')
    return
  }
  if (live === __APP_VERSION__) {
    busy = false
    set(manual ? 'current' : 'idle')
    return
  }
  set('updating')
  // The usual path: the new service worker installs, takes over and the page reloads into it.
  const sw = navigator.serviceWorker
  sw.addEventListener('controllerchange', () => window.location.reload(), { once: true })
  const activate = (w: ServiceWorker | null | undefined) => w?.postMessage({ type: 'SKIP_WAITING' })
  try {
    // An older app version may already have downloaded it and left it waiting.
    activate(reg?.waiting)
    await reg?.update()
    activate(reg?.waiting)
    reg?.installing?.addEventListener('statechange', (e) => {
      if ((e.target as ServiceWorker).state === 'installed') activate(reg?.waiting)
    })
  } catch {
    // Fall through to the direct load below.
  }
  window.setTimeout(() => void loadFresh(live), reg ? 15_000 : 0)
}

export function keepAppUpdated() {
  // Drop the cache-busting marker left by a fresh load.
  const url = new URL(window.location.href)
  if (url.searchParams.has('v')) {
    url.searchParams.delete('v')
    window.history.replaceState(window.history.state, '', url.toString())
  }
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return
  registerSW({
    immediate: true,
    onRegisteredSW(_url, r) {
      reg = r
      void checkForUpdate()
    },
    onRegisterError() {
      void checkForUpdate()
    },
  })
  const onFront = () => {
    if (document.visibilityState === 'visible') void checkForUpdate()
  }
  document.addEventListener('visibilitychange', onFront)
  window.addEventListener('focus', onFront)
  window.addEventListener('pageshow', onFront)
  window.addEventListener('online', onFront)
}
