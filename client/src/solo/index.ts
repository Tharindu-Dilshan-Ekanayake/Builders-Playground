/**
 * Single player's maps on this device (loaded with the maps page: ui/title/maps.ts): the list, a new one,
 * and the one being played, saved by itself (solo/worker.ts says when) under its name with a small picture.
 * Kept in the browser's own storage (saves/index.ts), so it all works with no internet.
 */
import Saves, { cleanWorldName, modeOf, newWorldId, scopeOf, type WorldMeta, type WorldSave } from '../saves'
import { boxity } from '../bloxity'
import { SoloRoom } from './room'

const saves = new Saves()
const scope = () => scopeOf(boxity.getUser()?._id)

/** time between two saves counts as played up to this long (s): longer, the page was away */
const PLAYED_MAX_S = 60

/** a map's list entry (what the list shows) */
export type SoloMap = Pick<WorldMeta, 'id' | 'name' | 'lastPlayed' | 'playTime' | 'thumb'>

/** something the player can be told as it is */
export class SoloError extends Error {
  name = 'SoloError'
}

/** the player's maps, the one played last first (single player's own kind only: older modes' worlds stay kept, unseen) */
export const listMaps = async (): Promise<SoloMap[]> => (await saves.list(scope())).filter(m => modeOf(m) === 'plots')
/** how many maps on this device belong to other accounts */
export const otherMaps = () => saves.othersCount(scope())
export const renameMap = (id: string, name: string) => saves.rename(id, name, scope())
export const removeMap = (id: string) => saves.remove(id, scope())

/** the map being played */
export type SoloGame = {
  room: SoloRoom
  name: string
  /** when the map's picture was last taken (ms, performance.now; -Infinity: never) */
  pictureAt: number
  /** the map's picture in the list (a small JPEG data URL); kept with the next save */
  picture(url: string): void
  /** save now; true once it is on the device */
  save(): Promise<boolean>
  /** the map may be opened elsewhere again (the room itself is left by the network layer) */
  close(): void
}

/** one map, one tab: two would save over each other. Null: it is open in another one */
const hold = (id: string) =>
  new Promise<(() => void) | null>(resolve => {
    // (no locks in an old browser, or a page served without https: played without one)
    if (!navigator.locks) return resolve(() => {})
    navigator.locks
      .request(`minebuild-map-${id}`, { ifAvailable: true }, lock => {
        if (!lock) return resolve(null)
        return new Promise<void>(done => resolve(() => done()))
      })
      .catch(() => resolve(() => {}))
  })

/**
 * A map, ready to play: `id` ('' makes a new one called `name`). `onTrouble`: a save did not go through
 * (the device is full, or its storage is blocked). Fails with a SoloError the player can read.
 */
export const openMap = async (id: string, name: string, onTrouble: () => void): Promise<SoloGame> => {
  let meta: WorldMeta
  let save: WorldSave | null = null
  if (id) {
    const known = (await saves.list(scope())).find(m => m.id === id)
    save = known ? await saves.load(id, scope()) : null
    // (never started afresh over a map that is there but cannot be read)
    if (!known || !save) throw new SoloError('This map could not be opened on this device.')
    meta = known
  } else {
    const now = Date.now()
    meta = { id: newWorldId(), owner: scope(), name: cleanWorldName(name, 'My Map'), mode: 'plots', seed: Math.random() || 0.5, created: now, lastPlayed: now, playTime: 0, thumb: '' }
  }
  const release = await hold(meta.id)
  if (!release) throw new SoloError('This map is open in another tab. Close it there first.')
  let countedAt = performance.now()
  let stored = false
  // one write at a time, in order: a later one never lands before an earlier one
  let line: Promise<unknown> = Promise.resolve()
  const keep = (world: WorldSave) => {
    const now = performance.now()
    meta.playTime += Math.min(PLAYED_MAX_S, (now - countedAt) / 1000)
    countedAt = now
    meta.lastPlayed = Date.now()
    const entry = { ...meta }
    const write = line.then(async () => {
      stored = await saves.put(entry, world)
      if (!stored) onTrouble()
    })
    line = write
    return write
  }
  try {
    const room = await SoloRoom.open(meta.seed, save, keep)
    saves.keep()
    const game: SoloGame = {
      room,
      name: meta.name,
      pictureAt: -Infinity,
      picture(url) {
        meta.thumb = url
        game.pictureAt = performance.now()
      },
      async save() {
        stored = false
        await room.saveNow()
        return stored
      },
      close: release
    }
    // a new map is in the list from the start, whatever happens next
    if (!id) void game.save()
    return game
  } catch (e) {
    release()
    console.error('[solo]', e)
    throw new SoloError('This map could not be opened on this device.')
  }
}
