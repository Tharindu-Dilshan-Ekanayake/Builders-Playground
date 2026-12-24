/** What the page and single player's worker say to each other (solo/room.ts, solo/worker.ts). Types and one id: no code. */
import type { WorldSave } from '../saves/format'

/** the player's id in their own map */
export const SOLO_ID = 'me'

export type SoloRequest =
  /** open a map (save: null for a new one) */
  | { t: 'open'; seed: number; save: WorldSave | null }
  /** a room message (network/index.ts) */
  | { t: 'msg'; type: string; m: unknown }
  /** the map as it is now, please (answered with `save` and the same rid) */
  | { t: 'save'; rid: number }
  /** the clock runs, or stands still (a hidden page) */
  | { t: 'run'; on: boolean }

export type SoloMob = { id: string; type: number; x: number; y: number; z: number; ry: number; health: number; fuse: number; burning: boolean; flags: number; v: number; rider: string; /** hit since the last tick */ struck: boolean }
export type SoloItem = { id: string; x: number; y: number; z: number; item: string; count: number }

export type SoloEvent =
  | { t: 'ready'; seed: number; gen: number; time: number; signs: [string, string][] }
  | { t: 'msg'; type: string; m: unknown }
  | { t: 'tick'; time: number; mobs?: SoloMob[]; items?: SoloItem[] }
  | { t: 'sign'; key: string; text: string | null }
  | { t: 'save'; rid: number; save: WorldSave }
