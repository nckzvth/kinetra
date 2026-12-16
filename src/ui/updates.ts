import { registerSW } from 'virtual:pwa-register'

/**
 * Keeps the installed app current. A home-screen app on iPhone usually *resumes* instead of
 * restarting, so a new version downloaded in the background would never be loaded. We check for
 * an update at launch and every time the app comes back to the foreground; when one is ready the
 * new service worker takes over and the page reloads into it (workouts in progress are saved, so
 * nothing is lost), right as you reopen the app.
 */
export function keepAppUpdated() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return
  let last = 0
  registerSW({
    immediate: true,
    onRegisteredSW(_url, reg) {
      if (!reg) return
      const check = () => {
        if (document.visibilityState !== 'visible' || !navigator.onLine) return
        if (Date.now() - last < 60_000) return
        last = Date.now()
        void reg.update().catch(() => {})
      }
      document.addEventListener('visibilitychange', check)
      window.addEventListener('focus', check)
      window.addEventListener('pageshow', check)
    },
  })
}
