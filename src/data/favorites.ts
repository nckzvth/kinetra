import { useLiveQuery } from 'dexie-react-hooks'
import { getMeta, setMeta } from './db'

/** Favourite and recently used exercises, kept on this device. Keys are app ids or `lib:<library id>`. */
const FAV = 'exercise_favorites'
const RECENT = 'exercise_recent'

export function useFavorites(): string[] {
  return useLiveQuery(async () => (await getMeta<string[]>(FAV)) ?? [], []) ?? []
}
export function useRecent(): string[] {
  return useLiveQuery(async () => (await getMeta<string[]>(RECENT)) ?? [], []) ?? []
}
export async function toggleFavorite(key: string) {
  const cur = (await getMeta<string[]>(FAV)) ?? []
  await setMeta(FAV, cur.includes(key) ? cur.filter((k) => k !== key) : [key, ...cur])
}
export async function noteRecent(key: string) {
  const cur = (await getMeta<string[]>(RECENT)) ?? []
  await setMeta(RECENT, [key, ...cur.filter((k) => k !== key)].slice(0, 12))
}
