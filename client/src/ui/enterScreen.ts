/**
 * The screen between choosing a world and playing in it. Before it, the player stood in an empty sky
 * while the land came in round them chunk by chunk; now this covers the wait until the whole land in view
 * is drawn with everything built on it (the user, 2026-12-24: into the lobby with the map loaded, no
 * waiting there while it comes; VoxelTerrain.workLeft), then fades out. A room: joined first (waitRoom),
 * its builds in. Nobody is kept long: a room slow to answer (ROOM_MS) lets the player walk in the lobby
 * made on this device meanwhile, a slow device (WHOLE_MS) lets them in with the land round them drawn.
 *
 * The boot screen's look (index.html): the sunset sky, the fort that builds up as the land comes in
 * (its rules are in index.html's style, kept with the page), the bar, with the world's name over it and
 * a tip at the bottom. It also covers a long jump (a respawn far away, an
 * Ember Gate, another island) when the land there is not drawn yet. Meanwhile the player waits on
 * their block (Control.held) and region uploads are not held back (VoxelTerrain.loading).
 */
import type Control from '../control'
import type VoxelTerrain from '../voxel'

/** the chunks drawn round the player before the screen goes: out to this many (or the view distance) */
const NEAR = 3
/** a room not in after this long (ms): into the local lobby (ui/index.ts openLocalLobby), the room comes in under the player */
const ROOM_MS = 8000
/** the whole land not in after this long (ms): in with the land round the player (NEAR) */
const WHOLE_MS = 10000
/** the bar's part for the land while the room is still being joined */
const LAND_PART = 0.6
/**
 * a long jump brings the screen up only when the land right round where it lands (out to this many
 * chunks) is not drawn: a jump within the land in view never flashes it (its edge comes in as on a walk)
 */
const JUMP_NEAR = 1.5
/** frames drawn with that land in before the screen fades (its buffers go up on the first) */
const SETTLE_FRAMES = 2
/** at most this long (ms) once the world is in: land that never comes still lets the player in (the pause menu works) */
const MAX_MS = 15000
/** up this long (ms) and the world never came (a failed start): away */
const NEVER_MS = 30000
/** the fade out (ms; style.css .enter-screen) */
const FADE_MS = 350

const TIPS = [
  'Tip: everything you build stays with the map, there the next time you come',
  'Tip: the first tab of the inventory has the new modern blocks: LED panels, marble, glass and more',
  'Tip: Build Ground takes you through the gate, Lobby brings you back',
  'Tip: the inventory has every block in the game',
  'Tip: double-tap Jump to fly',
  'Tip: sneak at an edge and you will not fall off',
  'Tip: levers, buttons and pressure plates power doors, lamps and pistons',
  'Tip: day and night take 10 minutes each: at night your lamps and lights shine',
  'Tip: rails and a cart make a ride round the whole map',
  'Tip: put a boat from the inventory on the lake, get in and row up the river',
  'Tip: a cave full of glowing crystals is hidden in the foot of the mountain',
  'Tip: the meadow past the gate is flat: a good place for a big build',
  'Tip: a Private Room is a map only you and your friends can open',
  'Tip: your Single Player maps save by themselves on this device',
  'Tip: castle stone, towers and gates: a fort is a great first build'
]

export default class EnterScreen {
  constructor(terrain: VoxelTerrain, control: Control) {
    this.terrain = terrain
    this.control = control
    const el = document.createElement('div')
    el.className = 'enter-screen hidden'
    el.setAttribute('aria-live', 'polite')
    el.innerHTML =
      '<div class="es-stars"></div><div class="es-hills"></div>' +
      '<div class="es-title"></div>' +
      '<div class="fort" aria-hidden="true"><div class="ghost"></div><div class="rise"><div class="stone"></div><i class="slit l"></i><i class="slit r"></i><i class="gate"></i></div><i class="flag l"></i><i class="flag r"></i><i class="drop"></i></div>' +
      '<div class="es-bar"><div></div></div>' +
      '<div class="es-info"><span class="es-step"></span><span class="es-pct"></span></div>' +
      '<div class="es-tip"></div>'
    document.body.appendChild(el)
    this.el = el
    this.titleEl = el.querySelector('.es-title') as HTMLElement
    this.barEl = el.querySelector('.es-bar > div') as HTMLElement
    this.stepEl = el.querySelector('.es-step') as HTMLElement
    this.pctEl = el.querySelector('.es-pct') as HTMLElement
    this.tipEl = el.querySelector('.es-tip') as HTMLElement
  }

  private terrain: VoxelTerrain
  private control: Control
  private el: HTMLElement
  private titleEl: HTMLElement
  private barEl: HTMLElement
  private stepEl: HTMLElement
  private pctEl: HTMLElement
  private tipEl: HTMLElement
  /** up (fading out included) */
  open = false
  private fading = false
  /** the world is in and the player placed (until then nothing round them counts: start) */
  private started = false
  private shownAt = 0
  private openAt = 0
  /** the bar's shown part (0..1): eases to the real one, never back */
  private shown = 0
  private pctShown = -1
  private stepShown = ''
  private readyFrames = 0
  private goneTimer: ReturnType<typeof setTimeout> | 0 = 0
  /** called as it starts to fade (the player can move) */
  onDone: (() => void) | null = null
  /** also waited for before it goes (main.ts: the shaders compiled, a program a task, as the local lobby opens) */
  waitFor: (() => boolean) | null = null
  /** a room being joined: is it in? (ui/index.ts enter; null: none, or no longer waited for) */
  waitRoom: (() => boolean) | null = null
  /** how joining goes, for the bar's line */
  roomStep = ''
  /** a world entered (all its land waited for), not a long jump in one */
  private whole = false
  /** the room is in: the bar goes on from `base`, `most` the most there was to do */
  private roomIn = false
  private base = 0
  private most = 0

  private near() {
    return Math.min(NEAR, this.terrain.radius)
  }

  /**
   * Up at once, the bar empty (title: the world's name): as a world is chosen, before the heavy part of
   * starting it (so the screen shows at the tap, not after it). Already up: the same tip stays.
   */
  show(title: string) {
    if (this.goneTimer) clearTimeout(this.goneTimer)
    this.goneTimer = 0
    const again = this.open && !this.fading
    this.open = true
    this.fading = false
    this.started = false
    this.whole = true
    this.waitRoom = null
    this.roomStep = ''
    this.roomIn = false
    this.most = 0
    this.shownAt = performance.now()
    // (a room entered afresh after its local lobby: the bar goes on)
    if (!again) this.shown = 0
    this.base = this.shown
    this.pctShown = -1
    this.stepShown = ''
    this.readyFrames = 0
    this.titleEl.textContent = title
    this.titleEl.classList.toggle('hidden', !title)
    if (!again) this.tipEl.textContent = TIPS[Math.floor(Math.random() * TIPS.length)]
    this.paint(this.shown, 'Shaping the land')
    this.el.classList.remove('hidden', 'gone')
    this.control.held = true
    this.terrain.loading = true
  }

  /** a step of its own on the bar's line while the world is not started yet (its copy got from the account) */
  step(text: string) {
    if (this.open && !this.started && !this.fading) this.paint(this.shown, text)
  }

  /** the world is in and the player placed: from now the land round them counts */
  start() {
    if (!this.open || this.fading) return
    this.started = true
    this.openAt = performance.now()
    this.readyFrames = 0
  }

  /** a long jump to (x, z): up only if the land right there is not drawn yet */
  showIfNeeded(x: number, z: number) {
    if (this.open) return
    const s = this.terrain.landAround(x, z, Math.min(JUMP_NEAR, this.near()))
    if (s.near >= s.nearAll) return
    this.show('')
    this.whole = false
    this.start()
  }

  /** the part of the whole land in (0..1; what there is to do is counted as it turns up), the room's builds too once it is joined */
  private wholePart(left: number) {
    const inRoom = !this.waitRoom || this.waitRoom()
    if (inRoom && !this.roomIn) {
      this.roomIn = true
      this.most = 0
      this.base = this.shown
    }
    this.most = Math.max(this.most, left)
    const done = this.most ? 1 - left / this.most : 1
    return inRoom ? this.base + (1 - this.base) * done : LAND_PART * done
  }

  /** each frame, after the render: the bar, and away once the land is drawn */
  update() {
    if (!this.open || this.fading) return
    if (!this.started) {
      if (performance.now() - this.shownAt > NEVER_MS) this.hide()
      return
    }
    const b = this.control.body
    const s = this.terrain.landAround(b.x, b.z, this.near())
    // drawing is most of the wait (made: the chunks the near ones are meshed from)
    const left = this.whole ? this.terrain.workLeft() : 0
    const real = this.whole ? this.wholePart(left) : s.nearAll ? 0.35 * (s.made / s.madeAll) + 0.65 * (s.near / s.nearAll) : 1
    const waited = performance.now() - this.openAt
    const all = !this.whole || waited > WHOLE_MS || (this.roomIn ? left === 0 : waited > ROOM_MS)
    this.shown = Math.max(this.shown, this.shown + (real - this.shown) * 0.3)
    // in, and the player on their block (a paused single player world settles when it goes on)
    const ready = all && s.near >= s.nearAll && (!this.control.landWait || this.control.paused) && (!this.waitFor || this.waitFor())
    this.readyFrames = ready ? this.readyFrames + 1 : 0
    if (this.readyFrames > SETTLE_FRAMES || waited > MAX_MS) {
      this.finish()
      return
    }
    this.paint(this.shown, !this.whole ? 'Building around you' : !this.roomIn ? (left ? 'Shaping the land' : this.roomStep || 'Joining the map...') : 'Loading the whole map')
  }

  /** the bar, percent and step (the page only when they change) */
  private paint(part: number, step: string) {
    const pct = Math.floor(part * 100)
    if (pct !== this.pctShown) {
      this.pctShown = pct
      this.barEl.style.width = `${pct}%`
      this.el.style.setProperty('--p', `${Math.max(4, pct)}%`)
      this.pctEl.textContent = `${pct}%`
    }
    if (step !== this.stepShown) {
      this.stepShown = step
      this.stepEl.textContent = step
    }
  }

  /** the land is in: full bar, the player goes free, the screen fades */
  private finish() {
    this.fading = true
    this.paint(1, 'Ready!')
    performance.clearMarks('mb:shown')
    performance.mark('mb:shown')
    this.control.held = false
    this.terrain.loading = false
    this.el.classList.add('gone')
    this.goneTimer = setTimeout(() => {
      this.goneTimer = 0
      this.open = this.fading = false
      this.el.classList.add('hidden')
    }, FADE_MS)
    this.onDone?.()
  }

  /** away at once (back to the title) */
  hide() {
    if (this.goneTimer) clearTimeout(this.goneTimer)
    this.goneTimer = 0
    if (this.open) {
      this.control.held = false
      this.terrain.loading = false
    }
    this.open = this.fading = false
    this.el.classList.add('hidden', 'gone')
  }
}
