/**
 * Single player's "room": it looks like a Colyseus room to the game (network/index.ts attach), but its
 * server is a worker on this device (solo/worker.ts), so a map plays offline with the same code as an
 * online one. Loaded when the first single player map opens.
 */
import type { Room } from '@colyseus/sdk'
import SoloWorker from './worker?worker'
import type { WorldSave } from '../saves/format'
import type { MobSnapshot, ItemSnapshot } from '../mobs'
import { SOLO_ID, type SoloEvent, type SoloRequest } from './protocol'

/** a save asked for is waited for this long at most (ms) */
const SAVE_WAIT_MS = 4000
/** a map that does not open in this time never will (ms) */
const OPEN_WAIT_MS = 20_000

type Mob = MobSnapshot & { rider: string }
type State = { seed: number; gen: number; time: number; mode: number; peaceful: boolean; online: number; players: Map<string, object>; mobs: Map<string, Mob>; items: Map<string, ItemSnapshot>; signs: Map<string, string> }

export class SoloRoom {
  readonly sessionId = SOLO_ID
  /** ('' : not a room anyone could join) */
  readonly roomId = ''
  readonly reconnection = { enabled: false }
  readonly state: State = { seed: 0, gen: 0, time: 0, mode: 1, peaceful: true, online: 1, players: new Map(), mobs: new Map(), items: new Map(), signs: new Map() }
  private worker = new SoloWorker()
  private handlers = new Map<string, (m: unknown) => void>()
  private stateCbs: ((s: State) => void)[] = []
  private waiting = new Map<number, () => void>()
  private nextRid = 1
  private opened: (() => void) | null = null
  private closed = false

  /** keep: puts a save away (the worker sends one by itself soon after anything changed) */
  private constructor(private keep: (save: WorldSave) => Promise<void>) {
    this.worker.onmessage = (e: MessageEvent<SoloEvent>) => this.hear(e.data)
  }

  /** a map from its save (null: a new one), ready to play */
  static open(seed: number, save: WorldSave | null, keep: (save: WorldSave) => Promise<void>) {
    const room = new SoloRoom(keep)
    return new Promise<SoloRoom>((resolve, reject) => {
      const fail = (why: string) => {
        room.leave()
        reject(new Error(why))
      }
      const timer = setTimeout(() => fail('the map did not open'), OPEN_WAIT_MS)
      room.worker.onerror = e => {
        console.error('[solo]', e.message)
        // (once open, an error in one action does not end the map)
        if (!room.opened) return
        clearTimeout(timer)
        fail('the map could not be opened')
      }
      room.opened = () => {
        clearTimeout(timer)
        room.opened = null
        resolve(room)
      }
      room.post({ t: 'open', seed, save })
      document.addEventListener('visibilitychange', room.onVisible)
      window.addEventListener('pagehide', room.onGone)
    })
  }

  private post(r: SoloRequest) {
    if (!this.closed) this.worker.postMessage(r)
  }

  private hear(e: SoloEvent) {
    const s = this.state
    switch (e.t) {
      case 'msg':
        this.handlers.get(e.type)?.(e.m)
        return
      case 'tick':
        s.time = e.time
        if (e.mobs) {
          s.mobs.forEach((_, id) => !e.mobs!.some(m => m.id === id) && s.mobs.delete(id))
          for (const { id, struck, ...m } of e.mobs) s.mobs.set(id, { ...m, hurtAt: struck ? Date.now() : (s.mobs.get(id)?.hurtAt ?? 0) })
        }
        if (e.items) {
          s.items.forEach((_, id) => !e.items!.some(i => i.id === id) && s.items.delete(id))
          for (const { id, ...it } of e.items) {
            const old = s.items.get(id)
            if (old) Object.assign(old, it)
            else s.items.set(id, it)
          }
        }
        for (const cb of this.stateCbs) cb(s)
        return
      case 'sign':
        if (e.text === null) s.signs.delete(e.key)
        else s.signs.set(e.key, e.text)
        return
      case 'save':
        void this.keep(e.save).finally(() => {
          this.waiting.get(e.rid)?.()
          this.waiting.delete(e.rid)
        })
        return
      case 'ready':
        s.seed = e.seed
        s.gen = e.gen
        s.time = e.time
        for (const [k, v] of e.signs) s.signs.set(k, v)
        this.opened?.()
    }
  }

  /** the page hides (another tab, the phone's home screen, closing): saved at once, and the clock stands still */
  private onVisible = () => {
    const hidden = document.visibilityState === 'hidden'
    if (hidden) this.post({ t: 'save', rid: 0 })
    this.post({ t: 'run', on: !hidden })
  }
  private onGone = () => this.post({ t: 'save', rid: 0 })

  /** save now; resolves once it is on the device (or it took too long) */
  saveNow() {
    if (this.closed) return Promise.resolve()
    const rid = this.nextRid++
    return new Promise<void>(resolve => {
      const done = () => {
        clearTimeout(t)
        resolve()
      }
      const t = setTimeout(() => {
        this.waiting.delete(rid)
        resolve()
      }, SAVE_WAIT_MS)
      this.waiting.set(rid, done)
      this.post({ t: 'save', rid })
    })
  }

  // ---- what the game asks of a room

  send(type: string, m?: unknown) {
    this.post({ t: 'msg', type, m })
  }
  onMessage(type: string, cb: (m: never) => void) {
    this.handlers.set(type, cb as (m: unknown) => void)
  }
  onStateChange(cb: (s: State) => void) {
    this.stateCbs.push(cb)
  }
  onLeave() {
    // (it never drops: leaving is always the player's)
  }
  leave() {
    if (this.closed) return
    this.closed = true
    document.removeEventListener('visibilitychange', this.onVisible)
    window.removeEventListener('pagehide', this.onGone)
    this.worker.terminate()
    this.handlers.clear()
    this.stateCbs.length = 0
  }

  /** as the network layer takes it */
  asRoom() {
    return this as unknown as Room
  }
}
