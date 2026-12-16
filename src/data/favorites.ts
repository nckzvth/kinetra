import { useLiveQuery } from 'dexie-react-hooks'
import { db, getMeta, setMeta } from './db'
import { updateProfile } from './repo'

/** Favourites live on the profile (synced); recents stay on this device. Keys are app exercise ids. */
const OLD_FAV = 'exercise_favorites'
const RECENT = 'exercise_recent'

export function useFavorites(): string[] {
  return useLiveQuery(async () => (await db.profile.get('me'))?.favorite_exercises ?? [], []) ?? []
}
export function useRecent(): string[] {
  return useLiveQuery(async () => (await getMeta<string[]>(RECENT)) ?? [], []) ?? []
}
export async function toggleFavorite(key: string) {
  const cur = (await db.profile.get('me'))?.favorite_exercises ?? []
  await updateProfile({ favorite_exercises: cur.includes(key) ? cur.filter((k) => k !== key) : [key, ...cur].slice(0, 300) })
}
export async function noteRecent(key: string) {
  const cur = (await getMeta<string[]>(RECENT)) ?? []
  await setMeta(RECENT, [key, ...cur.filter((k) => k !== key)].slice(0, 12))
}

/** Moves favourites saved by the first release (device-only) onto the synced profile. */
export async function migrateFavorites() {
  const old = await getMeta<string[]>(OLD_FAV)
  if (!old?.length) return
  const cur = (await db.profile.get('me'))?.favorite_exercises ?? []
  await updateProfile({ favorite_exercises: [...new Set([...cur, ...old])].slice(0, 300) })
  await setMeta(OLD_FAV, [])
}
