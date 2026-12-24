/**
 * The title page (the user, 2026-12-24: "Multiplayer, Single Player and Private Room on the game's title
 * page"): three ways to play (in this order: the user, the same day), each opening its list of maps (./maps, loaded when the page has settled):
 * - Multiplayer: maps with other builders in them, or a new one for everyone
 * - Single Player: the player's own maps, run and saved on this device (solo/)
 * - Private Room: maps for up to 8, only with their code
 * An invite link or Boxity's Join button skips it (ui/index.ts). Behind it the valley at sunset, painted once
 * in layers (./scene): no 3D runs while it is up, so it costs a phone next to nothing. MEDIUM and HIGH move it
 * a little (clouds, the waterfall, lights on the lake, the layers with the mouse): transforms and opacity only.
 */
import './title.css'
import { ART_H, ART_W, SCENE_H, SCENE_W, canvasOf, paintArt, paintClouds, paintLand, paintNear, paintSky, paintWord, type ArtKind } from './scene'
import { quality } from '../../bloxity/quality'
import type { MapsPage, PageKind } from './maps'

export type TitleHost = {
  /** a single player map (id: '' for a new one with this name) */
  single(id: string, name: string): void
  /** into this map (invite: a private one's code) */
  join(worldId: string, invite?: string): void
  /** a new online map */
  create(name: string, isPrivate: boolean): void
  /** any public map with a free place */
  quick(): void
  options(): void
}

const div = (className: string) => {
  const d = document.createElement('div')
  d.className = className
  return d
}
/** lights on the lake and fireflies over the meadow: where (in the picture's pixels) and when each one shows */
const GLINTS = [[330, 176, 0], [346, 184, 1.1], [338, 196, 2.2], [356, 208, 0.6], [322, 214, 1.7], [292, 190, 2.8], [374, 194, 3.3], [148, 200, 0.9], [118, 186, 2.4]]
const FIREFLIES = [[40, 226, 0], [112, 238, 1.6], [150, 246, 3.1], [232, 250, 0.8], [300, 244, 2.3], [352, 250, 3.8], [412, 232, 1.2], [446, 222, 2.9]]

const CARDS: [PageKind, ArtKind, string, string][] = [
  ['multi', 'multi', 'Multiplayer', 'Join a map or start a new one: up to 8 players on each map.'],
  ['single', 'single', 'Single Player', 'Your own map: build alone, with every block. It saves by itself.'],
  ['private', 'private', 'Private Room', 'A map for you and your friends: 1 to 8 players, only with your code.']
]

export default class Title {
  readonly el = document.createElement('div')
  private home = document.createElement('div')
  private notice = document.createElement('div')
  private sky: HTMLElement
  private painted = false
  private maps: Promise<MapsPage> | null = null
  /** the page of maps showing (null: the three cards) */
  private page: MapsPage | null = null
  /** the list the player left for a map (back to it when that map did not open) */
  private last: PageKind | null = null
  open = false

  constructor(private host: TitleHost) {
    this.el.className = 'title-page hidden'
    this.sky = document.createElement('div')
    this.sky.className = 'tp-sky'
    this.home.className = 'tp-home'
    // the name, in blocks (paint())
    this.logo.className = 'tp-logo'
    this.logo.setAttribute('aria-label', 'Builders Playground')
    const line = document.createElement('div')
    line.className = 'tp-line'
    line.textContent = 'Build modern cities, homes and forts'
    this.notice.className = 'tp-notice hidden'
    this.notice.setAttribute('role', 'status')
    const cards = document.createElement('div')
    cards.className = 'tp-cards'
    for (const [kind, art, name, about] of CARDS) {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = `tp-card tp-${kind}`
      const pic = canvasOf(ART_W, ART_H, 'tp-art')
      const text = document.createElement('span')
      text.className = 'tp-text'
      const h = document.createElement('b')
      h.textContent = name
      const p = document.createElement('small')
      p.textContent = about
      text.append(h, p)
      b.append(pic, text)
      b.addEventListener('click', () => void this.show(kind))
      cards.append(b)
      this.arts.push([pic, art])
    }
    const opt = document.createElement('button')
    opt.type = 'button'
    opt.className = 'button tp-options'
    opt.textContent = 'Options'
    opt.addEventListener('click', () => host.options())
    // (the name over the picture's sky, the cards at its foot: the valley shows between them)
    const top = div('tp-top')
    top.append(this.logo, line, this.notice)
    const low = div('tp-low')
    low.append(cards, opt)
    this.home.append(top, low)
    this.el.append(this.sky, this.home)
    // (taps and keys here are not the game's)
    this.el.addEventListener('pointerdown', e => e.stopPropagation())
    this.el.addEventListener('touchstart', e => e.stopPropagation(), { passive: true })
    this.el.addEventListener('keydown', e => {
      e.stopPropagation()
      if (e.key === 'Escape' && this.page) this.back()
    })
    // the layers follow the mouse a little (a mouse only, not on LOW): a style change per event, no frame loop
    this.el.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse' || this.el.classList.contains('still')) return
      const x = 0.5 - e.clientX / innerWidth
      const y = 0.5 - e.clientY / innerHeight
      this.land.style.transform = `translate(${(x * 7).toFixed(1)}px, ${(y * 3).toFixed(1)}px)`
      this.near.style.transform = `translate(${(x * 18).toFixed(1)}px, ${(y * 7).toFixed(1)}px)`
    })
    document.body.appendChild(this.el)
  }
  private logo = document.createElement('h1')
  private land = div('tp-layer')
  private near = div('tp-layer')
  private arts: [HTMLCanvasElement, ArtKind][] = []

  /** the pictures, painted the first time the page shows (a step each, so none holds the page up) */
  private paint() {
    if (this.painted) return
    this.painted = true
    const world = div('tp-world')
    const layer = (draw: (el: HTMLCanvasElement) => void, into: HTMLElement) => {
      const c = canvasOf(SCENE_W, SCENE_H, 'tp-pic')
      draw(c)
      into.prepend(c)
    }
    const far = div('tp-layer')
    const clouds = div('tp-clouds')
    world.append(far, clouds, this.land, this.near)
    this.sky.append(world)
    const name = () => this.logo.append(paintWord('BUILDERS', 0xfffaf0, 0xf2c98c, 3), paintWord('PLAYGROUND', 0xffe88e, 0xf0962e, 8))
    const spark = (list: number[][], kind: string, into: HTMLElement) => {
      for (const [x, y, wait] of list) {
        const i = document.createElement('i')
        i.className = `tp-spark ${kind}`
        i.style.cssText = `left:${(x / SCENE_W) * 100}%;top:${(y / SCENE_H) * 100}%;animation-delay:-${wait}s`
        into.append(i)
      }
    }
    const steps = [
      () => layer(paintSky, far),
      name,
      () => layer(paintLand, this.land),
      () => layer(paintNear, this.near),
      () => {
        layer(paintClouds, clouds)
        const two = canvasOf(SCENE_W, SCENE_H, 'tp-pic')
        two.getContext('2d')!.drawImage(clouds.firstChild as HTMLCanvasElement, 0, 0)
        clouds.append(two)
        this.land.append(div('tp-fall'))
        spark(GLINTS, 'tp-glint', this.land)
        spark(FIREFLIES, 'tp-fly', this.near)
      },
      ...this.arts.map(([c, art]) => () => paintArt(c, art))
    ]
    for (const step of steps) setTimeout(step, 0)
    // the lists' code, once the page has settled: a tap opens them at once
    setTimeout(() => void this.load().catch(() => {}), 600)
  }

  private load() {
    return (this.maps ??= import('./maps')
      .then(m => {
        const page = new m.MapsPage(this.host, () => this.back())
        this.el.append(page.el)
        return page
      })
      .catch(e => {
        this.maps = null
        throw e
      }))
  }

  /** up, on the three cards; why: what brought the player back (a full map, a wrong code...), said on the list they came from */
  start(why = '') {
    this.paint()
    // (LOW: the picture stands still)
    this.el.classList.toggle('still', quality.get().name === 'LOW')
    this.notice.textContent = why
    this.notice.classList.toggle('hidden', !why)
    this.back()
    this.open = true
    this.el.classList.remove('hidden')
    if (why && this.last) void this.show(this.last, why)
    this.last = null
  }
  /** away: a map is opening */
  stop() {
    if (!this.open) return
    this.open = false
    this.page?.stop()
    if (!this.page) this.last = null
    this.page = null
    this.el.classList.add('hidden')
  }

  private back() {
    this.page?.stop()
    this.page = null
    this.home.classList.remove('hidden')
  }

  private async show(kind: PageKind, why = '') {
    try {
      const page = await this.load()
      if (!this.open) return
      this.page = page
      this.last = kind
      this.notice.classList.add('hidden')
      this.home.classList.add('hidden')
      page.start(kind)
      page.say(why)
    } catch {
      this.notice.textContent = 'That page could not be loaded. Check the internet connection and try again.'
      this.notice.classList.remove('hidden')
    }
  }

  /** something to say on the page that is up */
  say(text: string) {
    if (this.page) this.page.say(text)
    else this.start(text)
  }
}
