/**
 * The title page's lists of maps (their own chunk, loaded once the title has settled):
 * - Single Player: the maps on this device (solo/), a new one, rename, delete
 * - Private Room: the player's private maps, a new one, a friend's by its code
 * - Multiplayer: every public map, whoever made it (the busy ones first), the ones the player was on, a new
 *   one, Quick Join
 * Plain DOM, made when the page opens and changed only when what it shows does.
 */
import { boxity } from '../../bloxity'
import { ApiError, browseWorlds, forgetWorld, modeOfWorld, myWorlds, parseWorldCode, recentWorlds, worldInfo, type WorldInfo } from '../../network/api'
import { warmJoin } from '../../network'
import { listMaps, otherMaps, removeMap, renameMap } from '../../solo'
import { MAX_NAME } from '../../saves/format'
import { ROOM_SEATS } from '../../../../server/src/sim/ground.ts'
import { forgetOldPrivateRoom, oldPrivateRoom } from '../rooms'
import { THUMB_H, THUMB_W, canvasOf, paintMapArt } from './scene'
import type { TitleHost } from './index'

export type PageKind = 'single' | 'private' | 'multi'

/** the public list is asked for again this often while it is open (ms; the server keeps an answer 3 s) */
const REFRESH_MS = 5000
/** maps shown in a section at most; the list of every public map grows by this many (Show more) */
const SHOWN = 30
/** the list waits this long for the player's account (ms): later, it is filled again when the account comes */
const ACCOUNT_WAIT_MS = 1500

const div = (className: string, text = '') => {
  const d = document.createElement('div')
  d.className = className
  d.textContent = text
  return d
}
const button = (className: string, text: string, run: () => void) => {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = `button ${className}`
  b.textContent = text
  b.addEventListener('click', run)
  return b
}

/** a map in a list */
type Row = {
  id: string
  name: string
  about: string
  /** its picture (none: one made from its id) */
  thumb?: string
  /** players in it now (a private or public map) */
  online?: number
  go: string
  full?: boolean
  run(): void
  rename?(name: string): Promise<unknown>
  remove?: { ask: string; yes: string; run(): Promise<unknown> | void }
}
/** more: there are more maps than these (a Show more button under them) */
type Section = { title: string; empty: string; rows: Row[]; more?: boolean }

const DAY_MS = 86_400_000
const when = (at: number) => {
  if (!at) return 'Not played yet'
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / DAY_MS + 0.5)
  return days <= 0 ? 'Played today' : days === 1 ? 'Played yesterday' : days < 30 ? `Played ${days} days ago` : `Played ${new Date(at).toLocaleDateString()}`
}
const long = (s: number) => {
  const m = Math.round(s / 60)
  return m < 1 ? '' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}

export class MapsPage {
  readonly el = div('tp-page hidden')
  private heading = document.createElement('h2')
  private side = div('tp-side')
  private list = div('tp-list')
  private said = div('tp-said')
  private kind: PageKind = 'single'
  /** Multiplayer's two lists: every public map, or the ones the player was on */
  private tabs = div('tp-tabs')
  private view: 'all' | 'played' = 'all'
  /** how many of all the public maps are asked for */
  private count = SHOWN
  /** the page's fillings so far: an answer to an older one is dropped */
  private run = 0
  private timer: ReturnType<typeof setInterval> | null = null
  /** what the list shows (the same again: the page is not touched) */
  private shown = ''
  /** a row being renamed or removed: the list waits */
  private editing = false
  private arts = new Map<string, HTMLCanvasElement>()
  private warmedAt = -Infinity

  constructor(
    private host: TitleHost,
    back: () => void
  ) {
    const bar = div('tp-bar')
    bar.append(button('tp-back', 'Back', back), this.heading)
    const cols = div('tp-cols')
    cols.append(this.side, this.list)
    this.said.setAttribute('role', 'status')
    this.el.append(bar, this.said, cols)
    this.tabs.setAttribute('role', 'group')
    for (const [view, text] of [['all', 'All maps'], ['played', 'Maps I played']] as const) {
      const b = button('tp-small tp-tab', text, () => this.look(view))
      b.dataset.view = view
      this.tabs.append(b)
    }
    // signed in, or out, while a page is up: other maps are the player's
    boxity.onUser.on(() => !this.el.classList.contains('hidden') && !this.editing && void this.fill())
  }

  start(kind: PageKind) {
    this.kind = kind
    this.el.dataset.kind = kind
    this.heading.textContent = kind === 'single' ? 'Single Player' : kind === 'private' ? 'Private Room' : 'Multiplayer'
    this.said.textContent = ''
    this.editing = false
    this.shown = ''
    this.count = SHOWN
    this.buildSide()
    this.look('all')
    this.el.classList.remove('hidden')
    // what joining a map needs, on its way while the player chooses
    if (kind !== 'single' && performance.now() - this.warmedAt > 15_000) {
      this.warmedAt = performance.now()
      warmJoin(kind === 'multi')
    }
    if (kind === 'multi') this.timer = setInterval(() => document.visibilityState === 'visible' && !this.editing && void this.fill(), REFRESH_MS)
  }

  /** the page's list from its start (Multiplayer: one of its two) */
  private look(view: 'all' | 'played') {
    this.view = view
    this.editing = false
    this.shown = ''
    for (const b of Array.from(this.tabs.children)) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.view === view))
    this.list.replaceChildren(...(this.kind === 'multi' ? [this.tabs] : []), div('tp-note', 'Looking for maps...'))
    void this.fill()
  }

  stop() {
    this.run++
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.el.classList.add('hidden')
  }

  say(text: string) {
    this.said.textContent = text
  }

  // ------------------------------------------------------------ making and joining

  private playerName() {
    const u = boxity.getUser()
    return (u?.displayName || u?.username || boxity.guestName()).slice(0, 20)
  }

  /** a line to type in and its button */
  private form(label: string, value: string, go: string, max: number, run: (text: string) => void, code = false) {
    const f = document.createElement('form')
    f.className = `tp-form${code ? ' tp-code' : ''}`
    const input = document.createElement('input')
    input.maxLength = max
    input.value = value
    input.autocomplete = 'off'
    input.spellcheck = false
    input.enterKeyHint = 'go'
    input.setAttribute('aria-label', label)
    if (code) {
      input.placeholder = 'W05-7KQ'
      input.autocapitalize = 'characters'
    } else input.addEventListener('focus', () => input.select())
    const b = document.createElement('button')
    b.className = 'button tp-go'
    b.textContent = go
    f.append(input, b)
    f.addEventListener('submit', e => {
      e.preventDefault()
      this.said.textContent = ''
      run(input.value.trim())
    })
    const box = div('tp-box')
    box.append(div('tp-label', label), f)
    return box
  }

  private buildSide() {
    const { host, kind } = this
    if (kind === 'single') {
      this.side.replaceChildren(
        this.form('New map', 'My Map', 'Create', MAX_NAME, name => host.single('', name || 'My Map')),
        div('tp-note', 'A small world with mountains, a waterfall and a lake, and every block to build with. It is saved on this device.')
      )
      return
    }
    if (kind === 'private') {
      const mine = `${this.playerName()}'s Room`
      this.side.replaceChildren(
        this.form('New private map', mine, 'Create', MAX_NAME, name => host.create(name || mine, true)),
        this.form(
          "A friend's code",
          '',
          'Join',
          12,
          text => {
            const code = parseWorldCode(text)
            if (code) host.join(code.worldId, code.invite)
            else this.say('Type the code your friend sent you, like W05-7KQ.')
          },
          true
        ),
        div('tp-note', `1 to ${ROOM_SEATS} players. Only friends with the code can come in. The map is saved.`)
      )
      return
    }
    const mine = `${this.playerName()}'s Map`
    const quick = div('tp-box')
    quick.append(button('tp-go tp-quick', 'Quick Join', () => host.quick()), div('tp-note', 'Straight into a map with other builders.'))
    this.side.replaceChildren(
      quick,
      this.form('New map for everyone', mine, 'Create', MAX_NAME, name => host.create(name || mine, false)),
      div('tp-note', `Up to ${ROOM_SEATS} players a map. Every map is saved: come back to it any time.`)
    )
  }

  // ------------------------------------------------------------ the list

  private async fill() {
    const run = ++this.run
    let sections: Section[]
    try {
      await Promise.race([boxity.ready, new Promise(r => setTimeout(r, ACCOUNT_WAIT_MS))])
      sections = this.kind === 'single' ? await this.single() : this.kind === 'private' ? await this.privates() : await this.multi()
    } catch (e) {
      if (run !== this.run) return
      const off = !navigator.onLine || (e instanceof ApiError && e.kind === 'offline')
      sections = [{ title: '', empty: off ? 'The game server cannot be reached right now. Single Player works without internet.' : 'The maps could not be listed right now.', rows: [] }]
    }
    if (run !== this.run || this.editing) return
    this.paint(sections)
  }

  private async single(): Promise<Section[]> {
    const maps = await listMaps()
    const others = await otherMaps()
    const rows = maps.map(
      (m): Row => ({
        id: m.id,
        name: m.name,
        about: [when(m.lastPlayed), long(m.playTime)].filter(Boolean).join(' - '),
        thumb: m.thumb,
        go: 'Play',
        run: () => this.host.single(m.id, m.name),
        rename: name => renameMap(m.id, name),
        remove: { ask: `Delete "${m.name}" and all that is built on it?`, yes: 'Delete', run: () => removeMap(m.id) }
      })
    )
    const out: Section[] = [{ title: 'Your maps', empty: 'No maps yet. Give your first one a name and press Create!', rows }]
    if (others) out.push({ title: '', empty: `${others} more ${others === 1 ? 'map belongs' : 'maps belong'} to another account on this device: sign in to it to play ${others === 1 ? 'it' : 'them'}.`, rows: [] })
    return out
  }

  /** the player's online maps: the account's, and the ones this device was on; private ones or public ones */
  private async mine(isPrivate: boolean): Promise<Row[]> {
    type Known = { worldId: string; name: string; at: number; online?: number; invite?: string; account: boolean }
    const known = new Map<string, Known>()
    const asked = boxity.getUser() ? await myWorlds().catch(() => null) : null
    for (const w of asked?.worlds ?? [])
      if (modeOfWorld(w) === 'plots' && !!w.private === isPrivate)
        known.set(w.worldId, { worldId: w.worldId, name: w.nickname || w.publicName, at: w.lastPlayed, online: w.online, invite: w.invite?.split('-')[1], account: true })
    const elsewhere = new Set(asked?.worlds.map(w => w.worldId))
    const recent = recentWorlds()
    const old = parseWorldCode(oldPrivateRoom())
    if (old?.invite && !recent.some(w => w.worldId === old.worldId)) recent.push({ worldId: old.worldId, at: 0, invite: old.invite, private: true })
    // (a failed look-up: the ones known to be of this kind still show, without their players)
    const ask = recent.slice(0, 20).map(w => w.worldId)
    const info = new Map<string, WorldInfo>()
    let answered = false
    if (ask.length)
      try {
        for (const w of (await worldInfo(ask)).worlds) info.set(w.worldId, w)
        answered = true
      } catch (e) {
        if (!known.size && !recent.some(w => w.private === isPrivate)) throw e
      }
    for (const w of recent) {
      const has = known.get(w.worldId)
      if (has) {
        has.invite ??= w.invite
        continue
      }
      const i = info.get(w.worldId)
      if (elsewhere.has(w.worldId) || (answered && !i) || (i && modeOfWorld(i) !== 'plots')) continue
      if ((w.private ?? i?.private ?? false) !== isPrivate) continue
      known.set(w.worldId, { worldId: w.worldId, name: i?.publicName || w.name || w.worldId, at: w.at, online: i?.online, invite: w.invite, account: false })
    }
    return [...known.values()]
      .sort((a, b) => b.at - a.at)
      .slice(0, SHOWN)
      .map(w => {
        const code = w.invite ? `${w.worldId}-${w.invite}` : w.worldId
        return {
          id: w.worldId,
          name: w.name,
          about: [isPrivate ? `Code ${code}` : '', w.at ? when(w.at) : ''].filter(Boolean).join(' - '),
          online: w.online ?? 0,
          full: (w.online ?? 0) >= ROOM_SEATS,
          go: 'Play',
          run: () => this.host.join(w.worldId, w.invite),
          // (an account's list is the server's; a map only this device remembers can be taken off it)
          ...(w.account
            ? {}
            : {
                remove: {
                  ask: isPrivate ? `Take "${w.name}" off your list? The map stays: keep its code ${code} to come back.` : `Take "${w.name}" off your list? The map stays.`,
                  yes: 'Take off',
                  run: () => {
                    forgetWorld(w.worldId)
                    if (old?.worldId === w.worldId) forgetOldPrivateRoom()
                  }
                }
              })
        }
      })
  }

  private async privates(): Promise<Section[]> {
    return [{ title: 'Your private maps', empty: 'No private maps yet. Create one, then send its code to your friends.', rows: await this.mine(true) }]
  }

  private async multi(): Promise<Section[]> {
    if (this.view === 'played') return [{ title: '', empty: 'No maps yet. Join one from All maps, or make a new one.', rows: await this.mine(false) }]
    const open = await browseWorlds(this.count)
    const rows = open.worlds
      .filter(w => modeOfWorld(w) === 'plots')
      .map(
        (w): Row => ({
          id: w.worldId,
          name: w.publicName || w.worldId,
          about: w.online ? 'Building now' : when(w.at ?? 0),
          online: w.online,
          full: w.online >= ROOM_SEATS,
          go: 'Join',
          run: () => this.host.join(w.worldId)
        })
      )
    return [{ title: '', empty: 'No maps yet. Make the first one: everybody can join it.', rows, more: open.more }]
  }

  private art(r: Row) {
    if (r.thumb) {
      const img = new Image(THUMB_W, THUMB_H)
      img.className = 'tp-thumb'
      img.alt = ''
      img.decoding = 'async'
      img.src = r.thumb
      return img
    }
    let c = this.arts.get(r.id)
    if (!c) {
      c = canvasOf(THUMB_W, THUMB_H, 'tp-thumb')
      paintMapArt(c, r.id)
      this.arts.set(r.id, c)
    }
    return c
  }

  private paint(sections: Section[]) {
    const now = JSON.stringify(sections)
    if (now === this.shown) return
    this.shown = now
    // (the list painted again under the player's finger keeps its place)
    const at = this.list.scrollTop
    const all: HTMLElement[] = []
    for (const s of sections) {
      if (s.title) all.push(div('tp-head', s.title))
      if (s.rows.length) all.push(...s.rows.map(r => this.row(r)))
      else if (s.empty) all.push(div('tp-note', s.empty))
      if (s.more) {
        const b = button('tp-small tp-more', 'Show more maps', () => {
          b.disabled = true
          this.count += SHOWN
          void this.fill()
        })
        all.push(b)
      }
    }
    // (the two buttons over Multiplayer's list stay where they are, with the focus)
    const first = this.kind === 'multi' ? 1 : 0
    while (this.list.children.length > first) this.list.lastChild!.remove()
    this.list.append(...all)
    this.list.scrollTop = at
  }

  private row(r: Row) {
    const el = div('tp-row')
    const show = () => {
      const who = div('tp-who')
      const name = div('tp-name', r.name)
      name.title = r.name
      who.append(name, div('tp-about', r.about))
      const tools = div('tp-tools')
      if (r.online !== undefined) {
        const n = div(`tp-online${r.online ? ' on' : ''}`, `${r.online}/${ROOM_SEATS}`)
        n.title = 'Players on it now'
        tools.append(n)
      }
      if (r.rename) tools.append(button('tp-small', 'Rename', () => rename()))
      if (r.remove) tools.append(button('tp-small tp-remove', r.remove.yes === 'Delete' ? 'Delete' : 'Hide', () => remove()))
      const go = button('tp-go', r.full ? 'Full' : r.go, () => {
        this.said.textContent = ''
        r.run()
      })
      go.disabled = !!r.full
      tools.append(go)
      el.className = 'tp-row'
      el.replaceChildren(this.art(r), who, tools)
    }
    /** back to the list: as it was, or read again after a change */
    const done = (again: boolean) => {
      this.editing = false
      if (!again) return show()
      this.shown = ''
      void this.fill()
    }
    const rename = () => {
      this.editing = true
      const input = document.createElement('input')
      input.maxLength = MAX_NAME
      input.value = r.name
      input.setAttribute('aria-label', 'New name')
      const save = () => void r.rename!(input.value.trim() || r.name).finally(() => done(true))
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') save()
        if (e.key === 'Escape') {
          e.stopPropagation()
          done(false)
        }
      })
      const tools = div('tp-tools')
      tools.append(button('tp-small', 'Cancel', () => done(false)), button('tp-go', 'Save', save))
      el.className = 'tp-row tp-edit'
      el.replaceChildren(input, tools)
      input.focus()
      input.select()
    }
    const remove = () => {
      this.editing = true
      const tools = div('tp-tools')
      const keep = button('tp-small', 'Keep', () => done(false))
      tools.append(keep, button('tp-small tp-remove tp-sure', r.remove!.yes, () => void Promise.resolve(r.remove!.run()).finally(() => done(true))))
      el.className = 'tp-row tp-edit'
      el.replaceChildren(div('tp-ask', r.remove!.ask), tools)
      keep.focus()
    }
    show()
    return el
  }
}
