import { useEffect, useState } from 'react'
import { checkForUpdate, useUpdateState } from './updates'

/** A small pill while a new version loads, so a reload never comes as a surprise. */
export function UpdateNotice() {
  const s = useUpdateState()
  if (s !== 'updating') return null
  return (
    <div className="update-pill" role="status">
      <span className="spinner" aria-hidden /> Updating Kinetra…
    </div>
  )
}

/** "Check for updates" under You, with the running version. */
export function VersionFooter() {
  const s = useUpdateState()
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    if (!asked || s === 'checking' || s === 'updating') return
    const t = window.setTimeout(() => setAsked(false), 4000)
    return () => window.clearTimeout(t)
  }, [asked, s])
  const status =
    s === 'checking' ? 'Checking…'
    : s === 'updating' ? 'Updating…'
    : asked && s === 'current' ? 'You’re up to date'
    : asked && s === 'offline' ? 'Can’t check while offline'
    : null
  return (
    <p className="group-footer" style={{ textAlign: 'center' }}>
      Kinetra · version {__APP_VERSION__}
      <br />
      {status ?? (
        <button
          className="link-btn"
          onClick={() => {
            setAsked(true)
            void checkForUpdate(true)
          }}
        >
          Check for updates
        </button>
      )}
    </p>
  )
}
