/**
 * The title page's pictures, painted in code (no image files): the valley at sunset with a fort on its hill,
 * in three layers with the clouds between them, the name in blocks, and a little picture for each way to play
 * and for each map. Plain pixels in small buffers (480 x 270 at most), shown big with hard edges: painted
 * once, a layer a step, then the browser only composites them. No 3D, nothing per frame.
 */
type Rgb = [number, number, number]

export const SCENE_W = 480
export const SCENE_H = 270

/** the same picture every time: a small hash as the only source of chance */
const rnd = (a: number, b = 0, c = 0) => {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
/** smooth chance along a line, 0 .. 1 */
const wave = (x: number, seed: number) => {
  const i = Math.floor(x)
  const f = x - i
  return lerp(rnd(i, seed, 5), rnd(i + 1, seed, 5), f * f * (3 - 2 * f))
}
const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const hex = (n: number): Rgb => [n >> 16, (n >> 8) & 255, n & 255]
export const canvasOf = (w: number, h: number, className: string) => {
  const el = document.createElement('canvas')
  el.width = w
  el.height = h
  el.className = className
  el.setAttribute('aria-hidden', 'true')
  return el
}

/** a picture being painted */
class Pix {
  readonly d: Uint8ClampedArray
  constructor(
    readonly w: number,
    readonly h: number
  ) {
    this.d = new Uint8ClampedArray(w * h * 4)
  }
  dot(x: number, y: number, c: Rgb, a = 1) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return
    const d = this.d
    const i = (y * this.w + x) * 4
    if (a >= 1 || !d[i + 3]) {
      d[i] = c[0]
      d[i + 1] = c[1]
      d[i + 2] = c[2]
      d[i + 3] = a >= 1 ? 255 : a * 255
      return
    }
    d[i] += (c[0] - d[i]) * a
    d[i + 1] += (c[1] - d[i + 1]) * a
    d[i + 2] += (c[2] - d[i + 2]) * a
    d[i + 3] = Math.max(d[i + 3], a * 255)
  }
  box(x: number, y: number, w: number, h: number, c: Rgb, a = 1) {
    x = Math.round(x)
    y = Math.round(y)
    const x1 = Math.min(this.w, x + Math.round(w))
    const y1 = Math.min(this.h, y + Math.round(h))
    for (let yy = Math.max(0, y); yy < y1; yy++) for (let xx = Math.max(0, x); xx < x1; xx++) this.dot(xx, yy, c, a)
  }
  /** light round a point, in rings of pixels */
  glow(x: number, y: number, r: number, c: Rgb, a: number) {
    for (let yy = Math.floor(y - r); yy <= y + r; yy++)
      for (let xx = Math.floor(x - r); xx <= x + r; xx++) {
        const t = 1 - Math.hypot(xx - x, yy - y) / r
        if (t > 0) this.dot(xx, yy, c, (Math.floor(t * t * 14 + dither(xx, yy)) / 14) * a)
      }
  }
  to(el: HTMLCanvasElement) {
    const g = el.getContext('2d')!
    const im = g.createImageData(this.w, this.h)
    im.data.set(this.d)
    g.putImageData(im, 0, 0)
  }
}
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
const dither = (x: number, y: number) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16

type Stops = [number, Rgb][]
const DUSK: Stops = [
  [0, [30, 34, 96]],
  [0.24, [70, 58, 144]],
  [0.48, [158, 86, 164]],
  [0.68, [238, 122, 138]],
  [0.86, [255, 176, 116]],
  [1, [255, 222, 152]]
]
const DAY: Stops = [[0, [64, 138, 230]], [0.65, [142, 204, 250]], [1, [222, 242, 252]]]
const VIOLET: Stops = [[0, [24, 22, 74]], [0.55, [84, 56, 136]], [1, [206, 112, 156]]]
const NIGHT: Stops = [[0, [10, 18, 56]], [0.6, [28, 62, 124]], [1, [70, 138, 190]]]
const colorAt = (stops: Stops, t: number): Rgb => {
  for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) return mix(stops[i - 1][1], stops[i][1], (t - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]))
  return stops[stops.length - 1][1]
}
/** a sky down to `h`: bands of colour, their edges dithered into each other */
const sky = (p: Pix, h: number, stops: Stops, bands: number) => {
  const table = Array.from({ length: bands + 2 }, (_, i) => colorAt(stops, i / bands))
  for (let y = 0; y < h; y++) for (let x = 0; x < p.w; x++) p.dot(x, y, table[Math.floor((y / h) * bands + dither(x, y))])
}
const stars = (p: Pix, n: number, h: number, seed: number) => {
  for (let i = 0; i < n; i++) {
    const x = Math.floor(rnd(i, seed, 1) * p.w)
    const y = Math.floor(rnd(i, seed, 2) ** 1.5 * h)
    const a = (1 - y / h) * (0.35 + rnd(i, seed, 3) * 0.65)
    p.dot(x, y, [255, 255, 255], a)
    if (rnd(i, seed, 4) > 0.9) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) p.dot(x + dx, y + dy, [200, 214, 255], a * 0.45)
  }
}
const disc = (p: Pix, x: number, y: number, r: number, top: Rgb, low: Rgb) => {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + 1) p.dot(x + dx, y + dy, mix(top, low, (dy + r) / (2 * r)))
}

/** far hills in the haze: one colour, the side toward the sun a little lighter */
const range = (p: Pix, base: number, tall: number, to: number, seed: number, c: Rgb, haze: Rgb) => {
  let last = 0
  for (let x = 0; x < p.w; x += 2) {
    const n = 0.55 * wave(x / 58, seed) + 0.3 * wave(x / 21, seed + 1) + 0.15 * wave(x / 8, seed + 2)
    const top = Math.round((base - tall * n) / 2) * 2
    for (let y = top; y < to; y += 2) p.box(x, y, 2, 2, mix(mix(c, haze, clamp((y - top) / (to - top)) * 0.8), [255, 206, 170], last < top && y < top + 8 ? 0.22 : 0))
    last = top
  }
}

type Rock = { lit: Rgb; shade: Rgb; snowLit: Rgb; snowShade: Rgb; haze: Rgb }
const ROCK_DUSK: Rock = { lit: [206, 138, 140], shade: [82, 66, 124], snowLit: [255, 234, 214], snowShade: [158, 150, 214], haze: [226, 130, 150] }
const ROCK_DAY: Rock = { lit: [150, 158, 172], shade: [94, 106, 134], snowLit: [255, 255, 255], snowShade: [188, 208, 236], haze: [170, 206, 236] }
/** a mountain of blocks (s pixels each), snow on its head, the light from the right */
const mountain = (p: Pix, cx: number, top: number, base: number, half: number, seed: number, snow: number, k: Rock, s = 3) => {
  for (let x = cx - half; x <= cx + half; x += s) {
    const d = Math.abs(x - cx) / half
    const rise = (1 - d) ** 1.22 * (base - top) * (1 + 0.34 * (wave(x / (s * 4), seed) - 0.5) * Math.min(1, d * 6))
    for (let y = base - Math.round(rise / s) * s; y < base; y += s) {
      const deep = (y - top) / (base - top)
      const edge = cx + (wave(y / (s * 4), seed + 1) - 0.5) * half * 0.42 * (0.3 + deep)
      const spur = wave((x + y * 0.7) / (s * 3.4), seed + 2) + 0.5 * wave((x - y * 0.4) / (s * 2), seed + 4) - 0.75
      const light = Math.round(clamp((x > edge ? 0.7 : 0.22) + spur * 0.7) * 4) / 4
      const white = deep < snow + (wave(x / (s * 2), seed + 3) - 0.5) * 0.26
      const c = white ? mix(k.snowShade, k.snowLit, light) : mix(k.shade, k.lit, light * 0.9)
      p.box(x, y, s, s, mix(mix(c, k.haze, clamp(deep * deep * 0.5)), [20, 16, 50], rnd(x, y, seed) * 0.07))
    }
  }
}

/** a spruce: steps of needles, light on its right side */
const pine = (p: Pix, x: number, base: number, h: number, dark: Rgb, lit: Rgb) => {
  p.box(x, base - 3, 2, 3, mix(dark, [60, 34, 40], 0.6))
  const tiers = Math.max(3, Math.round(h / 4))
  for (let t = 0; t < tiers; t++) {
    const y = base - 3 - t * ((h - 3) / tiers)
    const half = Math.max(1, Math.round((1 - t / tiers) * h * 0.3 - (t & 1)))
    const th = Math.ceil((h - 3) / tiers)
    p.box(x + 1 - half, y - th, half * 2, th, dark)
    p.box(x + 1, y - th, half - 1, 1, mix(dark, lit, 0.55))
    p.box(x + half - 1, y - th, 2, 1, lit)
  }
  p.box(x, base - h - 1, 2, 2, mix(dark, lit, 0.35))
}
/** a leafy tree of blocks (s pixels each): a round crown with gaps, light on its right side */
const crown = (p: Pix, cx: number, cy: number, rx: number, ry: number, s: number, dark: Rgb, lit: Rgb, seed: number) => {
  for (let y = -ry; y <= ry; y += s)
    for (let x = -rx; x <= rx; x += s) {
      const d = Math.hypot(x / rx, y / ry) + (rnd(x, y, seed) - 0.5) * 0.34
      if (d > 1) continue
      const light = clamp(0.42 + (x / rx) * 0.42 - (y / ry) * 0.36 + (rnd(x, y, seed + 1) - 0.5) * 0.5)
      p.box(cx + x, cy + y, s, s, mix(dark, lit, Math.round(light * 4) / 4))
    }
}
const FLOWERS: Rgb[] = [hex(0xff6b6b), hex(0xffd45e), hex(0xffffff), hex(0xc58bff), hex(0xff9ed0)]
const flower = (p: Pix, x: number, y: number, c: Rgb, stem: Rgb) => {
  p.box(x, y - 3, 1, 3, stem)
  p.box(x - 1, y - 5, 3, 2, c)
  p.dot(x, y - 4, [255, 236, 150])
}
/** grass land from its edge line down: a bright lip, then steps of shade; blades and flowers on it */
const meadow = (p: Pix, line: (x: number) => number, to: number, s: number, light: Rgb, dark: Rgb, seed: number, growth = 0) => {
  for (let x = 0; x < p.w; x += s) {
    const top = Math.round(line(x) / s) * s
    for (let y = top; y < to; y += s) {
      const deep = clamp((y - top) / Math.max(18, to - top))
      p.box(x, y, s, s, mix(mix(light, dark, clamp(deep * 1.25 + (y === top ? 0 : 0.16))), dark, rnd(x, y, seed) * 0.3))
    }
    p.box(x, top, s, 1, mix(light, [255, 226, 150], 0.45))
    if (growth && rnd(x, 3, seed) < growth) p.box(x + Math.floor(rnd(x, 4, seed) * s), top - 1 - Math.floor(rnd(x, 5, seed) * 3), 1, 3, mix(light, dark, rnd(x, 6, seed) * 0.5))
  }
}

/** a builder: head, shirt, legs (6 x 14) */
const person = (p: Pix, x: number, base: number, shirt: number, hair: number) => {
  p.box(x, base - 14, 6, 6, hex(0xe8b48e))
  p.box(x, base - 14, 6, 2, hex(hair))
  p.box(x, base - 12, 1, 1, hex(hair))
  p.box(x + 1, base - 11, 1, 1, hex(0x2b2230))
  p.box(x + 4, base - 11, 1, 1, hex(0x2b2230))
  p.box(x - 1, base - 8, 8, 5, hex(shirt))
  p.box(x - 1, base - 5, 1, 2, hex(0xe8b48e))
  p.box(x + 6, base - 5, 1, 2, hex(0xe8b48e))
  p.box(x, base - 3, 6, 3, hex(0x34405e))
  p.box(x + 3, base - 3, 1, 3, hex(0x232c46))
}

const flag = (p: Pix, x: number, y: number, h: number, c: Rgb) => {
  p.box(x, y - h, 1, h, hex(0x3b2a33))
  p.box(x + 1, y - h, 9, 2, c)
  p.box(x + 1, y - h + 2, 7, 2, mix(c, [60, 10, 40], 0.18))
  p.box(x + 1, y - h + 4, 4, 2, c)
}
/** a stone fort: two round-topped gate towers, a tall keep behind, its windows lit (64 wide, the keep 50 high) */
const fort = (p: Pix, x: number, base: number, light: Rgb) => {
  const stone = (bx: number, by: number, w: number, h: number, shade: number) => {
    for (let yy = 0; yy < h; yy += 3)
      for (let xx = 0; xx < w; xx += 4) {
        const v = rnd(xx + bx + (((yy / 3) & 1) ? 2 : 0), yy, 31)
        const c = mix(mix(hex(0x6e6a92), hex(0xa49ab4), v), light, clamp((xx / w) * 0.5 - 0.06))
        p.box(bx + xx, by + yy, Math.min(4, w - xx), Math.min(3, h - yy), mix(c, [34, 26, 66], shade + (xx < 3 ? 0.24 : 0)))
      }
    p.box(bx + w - 1, by, 1, h, mix(hex(0xa49ab4), light, 0.75))
  }
  const teeth = (bx: number, by: number, w: number, shade: number) => {
    for (let k = 0; k < w; k += 6) stone(bx + k, by - 4, Math.min(4, w - k), 4, shade)
  }
  const window = (wx: number, wy: number, h = 6) => {
    p.box(wx, wy, 3, h, hex(0xffd982))
    p.box(wx, wy, 3, 1, hex(0xfff2c4))
    p.glow(wx + 1, wy + h / 2, 7, [255, 206, 120], 0.4)
  }
  // the keep, the walls, the gate towers
  stone(x + 21, base - 46, 22, 46, 0.2)
  teeth(x + 20, base - 46, 24, 0.2)
  stone(x + 8, base - 22, 48, 22, 0.12)
  teeth(x + 8, base - 22, 48, 0.12)
  for (const k of [0, 50]) {
    stone(x + k, base - 34, 14, 34, 0)
    stone(x + k - 1, base - 37, 16, 3, 0)
    teeth(x + k - 1, base - 37, 16, 0)
  }
  for (const [wx, wy] of [[26, -38], [35, -38], [5, -26], [55, -26]]) window(x + wx, base + wy)
  // the gate
  p.box(x + 26, base - 15, 12, 15, hex(0x3a2230))
  p.box(x + 27, base - 16, 10, 1, hex(0x3a2230))
  for (let k = 0; k < 10; k += 2) p.box(x + 27 + k, base - 14, 1, 14, hex(0x8a5434))
  flag(p, x + 32, base - 50, 15, hex(0xff5b52))
  flag(p, x + 6, base - 41, 12, hex(0xffc94d))
  flag(p, x + 57, base - 41, 12, hex(0xffc94d))
}
/** a modern house: white boxes, a wood wall, big lit windows (62 wide, 40 high) */
const house = (p: Pix, x: number, base: number, glass: Rgb, wall: Rgb) => {
  const dark = mix(wall, [80, 70, 130], 0.28)
  p.box(x, base - 18, 54, 18, wall)
  p.box(x, base - 18, 10, 18, hex(0x9a623f))
  for (let k = 1; k < 10; k += 2) p.box(x + k, base - 18, 1, 18, hex(0x6f4530))
  p.box(x - 2, base - 21, 62, 3, mix(wall, [255, 255, 255], 0.5))
  p.box(x + 16, base - 37, 34, 16, dark)
  p.box(x + 12, base - 40, 44, 3, mix(wall, [255, 255, 255], 0.5))
  for (const [wx, wy, ww, wh] of [[14, -15, 18, 11], [20, -34, 12, 10], [35, -34, 11, 10]]) {
    p.box(x + wx, base + wy, ww, wh, glass)
    p.box(x + wx, base + wy, ww, 2, mix(glass, [255, 255, 255], 0.55))
    p.box(x + wx + (ww >> 1), base + wy, 1, wh, dark)
  }
  p.box(x + 38, base - 13, 8, 13, hex(0x3a3148))
  p.box(x + 44, base - 7, 1, 2, hex(0xffd982))
  p.box(x + 54, base - 18, 2, 18, dark)
}
/** a tower of a city: windows in rows, some with the lights on */
const tower = (p: Pix, x: number, w: number, top: number, base: number, wall: Rgb, seed: number, lit: number) => {
  p.box(x, top, w, base - top, wall)
  p.box(x + w - 2, top, 2, base - top, mix(wall, [255, 190, 150], 0.4))
  p.box(x, top, 2, base - top, mix(wall, [12, 12, 34], 0.35))
  for (let y = top + 3; y < base - 3; y += 5)
    for (let k = x + 3; k < x + w - 3; k += 4) p.box(k, y, 2, 3, rnd(k, y, seed) < lit ? (rnd(k, y, seed + 1) > 0.8 ? [150, 236, 255] : [255, 220, 134]) : mix(wall, [8, 10, 30], 0.42))
}

// ------------------------------------------------------------ the picture behind the menu, far to near

const SUN = { x: 342, y: 108 }
/** the sky, the sun, the far hills */
export const paintSky = (el: HTMLCanvasElement) => {
  const p = new Pix(SCENE_W, SCENE_H)
  sky(p, 152, DUSK, 30)
  stars(p, 110, 92, 1)
  p.glow(SUN.x, SUN.y, 118, [255, 206, 150], 0.62)
  p.glow(SUN.x, SUN.y, 34, [255, 240, 200], 0.8)
  disc(p, SUN.x, SUN.y, 15, [255, 250, 222], [255, 206, 130])
  range(p, 142, 52, 176, 11, [188, 104, 158], [252, 168, 142])
  range(p, 156, 48, 190, 21, [142, 82, 150], [232, 136, 146])
  p.to(el)
}

/** the hill the fort stands on, and the land round the lake */
const FORT = { x: 256, y: 134 }
const midLand = (x: number) => {
  const hill = Math.max(0, 1 - Math.abs(x - FORT.x - 32) / 74)
  return 160 - 27 * Math.min(1, hill * 1.75) - 9 * wave(x / 40, 61) + 5
}
const LAKE = { x: 214, y: 168, to: 232 }
/** the mountains, the forest, the fort on its hill, the lake */
export const paintLand = (el: HTMLCanvasElement) => {
  const p = new Pix(SCENE_W, SCENE_H)
  mountain(p, 420, 84, 170, 104, 3, 0.26, ROCK_DUSK)
  mountain(p, 62, 74, 170, 112, 5, 0.3, ROCK_DUSK)
  mountain(p, 192, 38, 172, 126, 7, 0.36, ROCK_DUSK)
  // the waterfall down the mountain's side
  for (let y = 104; y < 160; y++)
    for (let x = 0; x < 5; x++) p.dot(228 + x + (y > 128 ? 1 : 0), y, mix([255, 238, 236], [148, 158, 226], clamp(rnd(x, y >> 2, 71) * 0.7 + (x === 0 ? 0.35 : 0))))
  // spruces on the feet of the mountains, the far ones in the haze
  for (const [row, y, h, dark, lit] of [
    [0, 152, 15, [104, 72, 124], [206, 124, 134]],
    [1, 159, 19, [66, 64, 104], [198, 128, 112]]
  ] as [number, number, number, Rgb, Rgb][])
    for (let x = -4; x < SCENE_W; x += 6 + Math.floor(rnd(x, row, 81) * 6)) {
      if (x > 222 && x < 240) continue
      pine(p, x, Math.round(y + 7 * wave(x / 30, 82 + row)), h + Math.round(rnd(x, row, 83) * 9), dark, lit)
    }
  meadow(p, midLand, 184, 3, [122, 158, 92], [44, 72, 88], 91)
  fort(p, FORT.x, FORT.y + 1, [255, 190, 140])
  for (const [x, h] of [[236, 20], [244, 26], [326, 27], [334, 21], [343, 24]]) pine(p, x, Math.round(midLand(x)) + 3, h, [40, 58, 84], [214, 150, 104])
  p.glow(232, 157, 12, [255, 236, 240], 0.55)
  // a path of lamps down from the gate
  for (const [x, y] of [[284, 144], [274, 152], [286, 160]]) {
    p.box(x, y - 7, 1, 7, hex(0x2c2444))
    p.box(x - 1, y - 9, 3, 3, hex(0xffe9a8))
    p.glow(x, y - 8, 8, [255, 210, 120], 0.5)
  }
  // the lake: the sky over again, the sun's road across it (the land goes on at both its ends)
  for (let x = 0; x < SCENE_W; x += 3) for (let y = 183; y < 240; y += 3) p.box(x, y, 3, 3, mix([52, 84, 92], [32, 50, 80], clamp((y - 183) / 50) * 0.8 + rnd(x, y, 92) * 0.2))
  for (let y = LAKE.y; y < LAKE.to; y++) {
    const t = (y - LAKE.y) / (LAKE.to - LAKE.y)
    const sheet = mix(colorAt(DUSK, 1 - t * 0.78), [38, 48, 124], 0.36 + t * 0.12)
    const wide = 190 + 70 * Math.sqrt(t)
    for (let x = 0; x < SCENE_W; x++) {
      const shore = Math.abs(x - LAKE.x - 40) - wide - 8 * wave(y / 7, 95)
      if (shore > 0) continue
      const ripple = wave(x / 9 + y * 1.7, 96 + (y >> 1))
      let c = ripple > 0.66 ? mix(sheet, [255, 214, 190], 0.28) : ripple < 0.2 ? mix(sheet, [40, 36, 110], 0.22) : sheet
      const road = Math.abs(x - SUN.x) / (7 + t * 26)
      if (road < 1 && wave(x / 5 + y * 2.3, 98 + y) > 0.3 + road * 0.5) c = mix(c, [255, 236, 180], 0.75 - road * 0.35)
      p.dot(x, y, t < 0.06 ? mix(c, [255, 232, 200], 0.4) : c)
    }
  }
  // a modern house on the right shore, its lights on the water
  meadow(p, x => (x < 386 ? 999 : 190 - 14 * clamp((x - 386) / 30)), 236, 3, [112, 146, 90], [36, 58, 80], 101)
  house(p, 414, 178, [255, 214, 138], [236, 214, 222])
  pine(p, 402, 182, 26, [34, 50, 78], [206, 142, 100])
  p.glow(436, 170, 24, [255, 206, 130], 0.24)
  p.to(el)
}

/** the meadow the page stands on: tall trees at the sides, flowers, builders by a fire */
export const paintNear = (el: HTMLCanvasElement) => {
  const p = new Pix(SCENE_W, SCENE_H)
  const line = (x: number) => 238 - 22 * clamp((92 - x) / 92) ** 1.4 - 18 * clamp((x - 396) / 84) ** 1.4 - 4 * wave(x / 26, 111)
  // spruces and a maple at the sides
  for (const [x, h] of [[58, 58], [74, 40], [404, 44], [424, 66]]) pine(p, x, Math.round(line(x)) + 4, h, [28, 38, 70], [104, 78, 104])
  p.box(20, 150, 7, 82, hex(0x3b2438))
  p.box(26, 150, 2, 82, hex(0x9a5a4a))
  p.box(8, 168, 14, 3, hex(0x3b2438))
  crown(p, 22, 126, 40, 36, 4, [112, 38, 66], [255, 152, 74], 121)
  p.box(456, 160, 6, 74, hex(0x32233e))
  p.box(461, 160, 2, 74, hex(0x90584e))
  crown(p, 462, 140, 34, 32, 4, [34, 66, 74], [178, 190, 92], 123)
  meadow(p, line, SCENE_H, 3, [104, 156, 78], [24, 40, 66], 131, 0.55)
  for (let i = 0; i < 74; i++) {
    const x = Math.floor(rnd(i, 141) * SCENE_W)
    const y = Math.round(line(x) + 2 + rnd(i, 142) * 26)
    flower(p, x, y, mix(FLOWERS[Math.floor(rnd(i, 143) * 5)], [70, 40, 110], clamp((y - 246) / 60)), [64, 112, 66])
  }
  // builders by a fire
  p.glow(80, 250, 34, [255, 170, 80], 0.42)
  person(p, 60, 254, 0x3fa7ff, 0x4a3020)
  person(p, 94, 254, 0xff7a3c, 0x2b2230)
  p.box(76, 252, 9, 2, hex(0x5a3626))
  for (const [x, y, h, c] of [[77, 246, 6, 0xff7a2c], [80, 243, 9, 0xffa23c], [82, 247, 5, 0xff7a2c], [80, 247, 5, 0xffe08a]]) p.box(x, y, 2, h, hex(c))
  person(p, 398, 256, 0x6fd35a, 0x8a4b24)
  p.to(el)
}

/** clouds that drift: drawn so that the right edge meets the left (the strip is shown twice, side by side) */
export const paintClouds = (el: HTMLCanvasElement) => {
  const p = new Pix(SCENE_W, SCENE_H)
  for (let i = 0; i < 9; i++) {
    const x = Math.round((i + rnd(i, 41) * 0.5) * (SCENE_W / 9))
    const y = Math.round(20 + rnd(i, 42) * 74)
    const w = 24 + Math.floor(rnd(i, 43) * 30)
    const high = 1 - y / 100
    const top = mix([255, 206, 190], [168, 126, 206], high)
    const low = mix([255, 164, 120], [214, 128, 176], high)
    for (const wrap of [0, -SCENE_W])
      for (let r = 0; r < 4; r++) {
        const half = (w / 2) * [0.42, 0.78, 1, 0.8][r] * (0.86 + rnd(i, r, 44) * 0.28)
        const at = x + wrap + w / 2 + (rnd(i, r, 45) - 0.5) * w * 0.24
        p.box(at - half, y + r * 3, half * 2, 3, mix(top, low, r / 3), 0.78)
      }
  }
  p.to(el)
}

// ------------------------------------------------------------ the name, in blocks

const GLYPHS: Record<string, string[]> = {
  A: ['..##..', '.####.', '##..##', '##..##', '######', '##..##', '##..##'],
  B: ['#####.', '##..##', '##..##', '#####.', '##..##', '##..##', '#####.'],
  D: ['####..', '##.##.', '##..##', '##..##', '##..##', '##.##.', '####..'],
  E: ['######', '##....', '##....', '#####.', '##....', '##....', '######'],
  G: ['.####.', '##..##', '##....', '##.###', '##..##', '##..##', '.####.'],
  I: ['####', '.##.', '.##.', '.##.', '.##.', '.##.', '####'],
  L: ['##...', '##...', '##...', '##...', '##...', '##...', '#####'],
  N: ['##..##', '###.##', '######', '######', '##.###', '##..##', '##..##'],
  O: ['.####.', '##..##', '##..##', '##..##', '##..##', '##..##', '.####.'],
  P: ['#####.', '##..##', '##..##', '#####.', '##....', '##....', '##....'],
  R: ['#####.', '##..##', '##..##', '#####.', '####..', '##.##.', '##..##'],
  S: ['.#####', '##....', '##....', '.####.', '....##', '....##', '#####.'],
  U: ['##..##', '##..##', '##..##', '##..##', '##..##', '##..##', '.####.'],
  Y: ['##..##', '##..##', '##..##', '.####.', '..##..', '..##..', '..##..']
}
const CELL = 6
/** a word of blocks standing out of the page, grass and a flower or two on their heads */
export const paintWord = (word: string, top: number, low: number, seed: number) => {
  const cells: [number, number][] = []
  let w = 0
  for (const ch of word) {
    const g = GLYPHS[ch]
    g.forEach((row, y) => [...row].forEach((c, x) => c === '#' && cells.push([w + x, y])))
    w += g[0].length + 1
  }
  const has = new Set(cells.map(([x, y]) => x * 16 + y))
  const pad = 3
  const head = 8
  const deep = 5
  const el = canvasOf((w - 1) * CELL + pad * 2, 7 * CELL + head + deep + pad, 'tp-word')
  const p = new Pix(el.width, el.height)
  const line: Rgb = [40, 20, 40]
  for (const [x, y] of cells) p.box(pad + x * CELL - 2, head + y * CELL - 2, CELL + 4, CELL + deep + 4, line)
  for (const [x, y] of cells) p.box(pad + x * CELL, head + y * CELL + 1, CELL, CELL + deep - 1, mix(hex(low), [70, 26, 40], 0.6))
  for (const [x, y] of cells) {
    const px = pad + x * CELL
    const py = head + y * CELL
    const c = mix(mix(hex(top), hex(low), y / 6), [90, 40, 40], rnd(x, y, seed) * 0.12)
    p.box(px, py, CELL, CELL, c)
    p.box(px, py, CELL, 1, mix(c, [255, 255, 255], 0.5))
    p.box(px, py, 1, CELL, mix(c, [255, 255, 255], 0.28))
    p.box(px, py + CELL - 1, CELL, 1, mix(c, [90, 40, 30], 0.34))
    p.box(px + CELL - 1, py + 1, 1, CELL - 1, mix(c, [90, 40, 30], 0.26))
  }
  for (const [x, y] of cells) {
    if (y || has.has(x * 16 - 1)) continue
    const px = pad + x * CELL
    for (let k = 0; k < CELL; k++) {
      const r = rnd(px + k, seed, 8)
      p.box(px + k, head - 2, 1, 3 + Math.floor(r * 3), mix(hex(0x8fd65a), hex(0x3f8f3a), r))
      if (r > 0.62) p.box(px + k, head - 4, 1, 2, hex(0x6cc24a))
    }
    p.box(px, head - 2, CELL, 1, hex(0xc2f08a))
    if (rnd(x, seed, 9) > 0.72) flower(p, px + 3, head - 2, FLOWERS[Math.floor(rnd(x, seed, 10) * 5)], hex(0x3f8f3a))
  }
  p.to(el)
  return el
}

// ------------------------------------------------------------ the little pictures

export const ART_W = 168
export const ART_H = 78
const cloud = (p: Pix, x: number, y: number, w: number) => {
  p.box(x + w * 0.2, y - 3, w * 0.5, 3, [255, 255, 255], 0.9)
  p.box(x, y, w, 3, [255, 255, 255], 0.9)
  p.box(x + w * 0.1, y + 3, w * 0.7, 2, [214, 232, 250], 0.85)
}

export type ArtKind = 'single' | 'private' | 'multi'
/** the picture on a way-to-play card */
export const paintArt = (el: HTMLCanvasElement, kind: ArtKind) => {
  const p = new Pix(ART_W, ART_H)
  if (kind === 'single') {
    // your own land by day: the mountain, a modern house, one builder with a block
    sky(p, 62, DAY, 16)
    p.glow(140, 14, 30, [255, 250, 210], 0.8)
    disc(p, 140, 14, 6, [255, 252, 224], [255, 236, 160])
    for (const [x, y, w] of [[14, 12, 26], [86, 9, 22], [112, 26, 18]]) cloud(p, x, y, w)
    mountain(p, 46, 12, 62, 50, 7, 0.4, ROCK_DAY, 2)
    mountain(p, 124, 28, 62, 42, 9, 0.3, ROCK_DAY, 2)
    for (let x = 0; x < ART_W; x += 7) pine(p, x + Math.floor(rnd(x, 1) * 4), 62, 11 + Math.floor(rnd(x, 2) * 7), hex(0x2f6a4e), hex(0x6fb45a))
    meadow(p, x => 61 - 2 * wave(x / 20, 4), ART_H, 3, hex(0x8ad45c), hex(0x3f8a44), 14, 0.4)
    house(p, 74, 65, hex(0x7fd4f6), hex(0xf6f4f2))
    p.box(140, 65, 22, 4, hex(0x58c8ea))
    p.box(142, 66, 8, 1, hex(0xc8f6ff))
    crown(p, 22, 46, 11, 10, 2, hex(0x2f7a3c), hex(0xa6dc5c), 5)
    p.box(21, 54, 3, 10, hex(0x6b452c))
    person(p, 48, 68, 0xff7a3c, 0x4a3020)
    p.box(57, 60, 6, 6, hex(0xe8a24a))
    p.box(57, 60, 6, 2, hex(0xffcf7a))
    for (const [x, c] of [[8, 0], [36, 1], [66, 3], [134, 4], [164, 1]]) flower(p, x, 72, FLOWERS[c], hex(0x3f8a44))
  } else if (kind === 'private') {
    // a fort at night, its gate locked, friends round the fire
    sky(p, 64, VIOLET, 16)
    stars(p, 46, 46, 6)
    p.glow(26, 16, 22, [214, 206, 255], 0.5)
    disc(p, 26, 16, 7, [250, 246, 255], [214, 206, 246])
    p.box(23, 13, 2, 2, [200, 192, 236])
    p.box(28, 18, 3, 2, [200, 192, 236])
    range(p, 62, 26, 70, 31, [92, 62, 138], [150, 84, 150])
    for (let x = -2; x < ART_W; x += 8) if (x < 42 || x > 116) pine(p, x + Math.floor(rnd(x, 3) * 4), 64, 16 + Math.floor(rnd(x, 4) * 12), hex(0x2a2a58), hex(0x6a5a96))
    meadow(p, x => 62 - 3 * wave(x / 30, 6), ART_H, 3, hex(0x4f8a62), hex(0x242a56), 15, 0.4)
    fort(p, 52, 65, [255, 176, 140])
    // the lock on the gate
    p.glow(84, 58, 14, [255, 214, 120], 0.6)
    p.box(78, 55, 12, 9, hex(0xffcf4d))
    p.box(78, 62, 12, 2, hex(0xc98a22))
    p.box(80, 50, 2, 5, hex(0xe4e4f0))
    p.box(86, 50, 2, 5, hex(0xe4e4f0))
    p.box(80, 49, 8, 2, hex(0xe4e4f0))
    p.box(83, 58, 2, 3, hex(0x6a4a12))
    p.glow(140, 66, 20, [255, 170, 80], 0.55)
    p.box(136, 68, 9, 2, hex(0x5a3626))
    for (const [x, y, h, c] of [[137, 63, 5, 0xff7a2c], [140, 60, 8, 0xffa23c], [142, 64, 4, 0xff7a2c], [140, 64, 4, 0xffe08a]]) p.box(x, y, 2, h, hex(c))
    person(p, 24, 70, 0x3fa7ff, 0x2b2230)
    person(p, 124, 70, 0x6fd35a, 0x8a4b24)
    person(p, 152, 70, 0xff6fa8, 0x2b2230)
  } else {
    // a town many build together, at sunset
    sky(p, 64, DUSK, 16)
    p.glow(84, 44, 52, [255, 226, 160], 0.7)
    disc(p, 84, 44, 11, [255, 250, 222], [255, 206, 130])
    range(p, 58, 28, 66, 41, [170, 92, 150], [240, 146, 142])
    for (let i = 0; i < 13; i++) {
      const w = 11 + Math.floor(rnd(i, 60) * 4)
      const side = Math.abs(i - 6) / 6
      tower(p, i * 13 - 2, w, 58 - Math.floor(6 + side * 26 + rnd(i, 61) * 14), 64, mix(hex(0x3c3a78), hex(0x7a5a9a), rnd(i, 62)), 60 + i, 0.5)
    }
    // a crane at work
    p.box(118, 12, 2, 50, hex(0xffc94d))
    p.box(98, 14, 40, 2, hex(0xffc94d))
    p.box(102, 16, 1, 10, hex(0x3a2a48))
    p.box(99, 26, 7, 6, hex(0xff7a5c))
    meadow(p, () => 63, ART_H, 3, hex(0x7ab45c), hex(0x2c4a56), 16, 0.3)
    p.box(0, 66, ART_W, 7, hex(0x4b4a66))
    for (let k = 3; k < ART_W; k += 12) p.box(k, 69, 6, 1, hex(0xffd64d))
    const shirts = [0xff7a3c, 0x3fa7ff, 0x6fd35a, 0xff6fa8, 0xffd24d, 0xa779ff, 0x3fe0d0, 0xf4f4f4]
    shirts.forEach((c, i) => person(p, 10 + i * 20 + Math.floor(rnd(i, 66) * 5), 67 + (i % 2) * 5, c, [0x2b2230, 0x7a4a2a, 0xd9a441][i % 3]))
  }
  p.to(el)
}

export const THUMB_W = 72
export const THUMB_H = 40
/** a map with no picture of its own: a little land with something built on it, always the same for the same map */
export const paintMapArt = (el: HTMLCanvasElement, id: string) => {
  let seed = 7
  for (let i = 0; i < id.length; i++) seed = (Math.imul(seed, 31) + id.charCodeAt(i)) | 0
  const n = Math.abs(seed) % 9973
  const p = new Pix(THUMB_W, THUMB_H)
  const time = n % 4
  const day = !time
  sky(p, 32, [DAY, DUSK, VIOLET, NIGHT][time], 12)
  if (time > 1) stars(p, 24, 24, n)
  const sun = 12 + Math.floor(rnd(n, 70) * 48)
  p.glow(sun, 10, 16, day ? [255, 250, 210] : time === 1 ? [255, 226, 160] : [220, 214, 255], 0.6)
  disc(p, sun, 10, 3, day || time === 1 ? [255, 250, 214] : [246, 244, 255], day || time === 1 ? [255, 226, 140] : [214, 208, 246])
  const peak = 12 + Math.floor(rnd(n, 71) * 48)
  mountain(p, peak, 6 + Math.floor(rnd(n, 72) * 8), 32, 30, n, 0.38, day ? ROCK_DAY : ROCK_DUSK, 2)
  const [dark, lit]: Rgb[] = day ? [hex(0x2f6a4e), hex(0x6fb45a)] : [hex(0x2c3260), hex(0x8a6a8a)]
  for (let x = 0; x < THUMB_W; x += 6) if (rnd(x, n, 73) > 0.3) pine(p, x + Math.floor(rnd(x, n, 74) * 3), 32, 7 + Math.floor(rnd(x, n, 75) * 6), dark, lit)
  meadow(p, x => 31 - 2 * wave(x / 14, n), THUMB_H, 2, day ? hex(0x8ad45c) : hex(0x6a9a62), day ? hex(0x3f8a44) : hex(0x2a3a58), n, 0.3)
  const at = 8 + Math.floor(rnd(n, 76) * 26)
  const what = Math.floor(rnd(n, 77) * 4)
  if (what === 0) for (let i = 0; i < 3; i++) tower(p, at + i * 10, 9, 10 + Math.floor(rnd(n, i, 78) * 14), 33, mix(hex(0x3c3a78), hex(0xb0a4c8), rnd(n, i, 79)), n + i, 0.5)
  else if (what === 1) {
    // a hut
    p.box(at + 4, 24, 16, 10, hex(0xe8d2b0))
    for (let k = 0; k < 5; k++) p.box(at + 2 + k * 2, 23 - k * 2, 20 - k * 4, 2, hex(k & 1 ? 0xb84a3c : 0xd05a48))
    p.box(at + 10, 27, 4, 7, hex(0x5a3626))
    p.box(at + 16, 27, 3, 3, hex(0xffd982))
  } else if (what === 2) {
    // a watch tower
    p.box(at + 6, 14, 12, 20, hex(0x8a86a4))
    for (let y = 14; y < 34; y += 3) p.box(at + 6 + ((y / 3) & 1) * 3, y, 4, 1, hex(0x6e6a92))
    for (let k = 0; k < 3; k++) p.box(at + 4 + k * 6, 10, 4, 4, hex(0xa49ab4))
    p.box(at + 11, 18, 3, 5, hex(0xffd982))
    flag(p, at + 12, 11, 9, hex(0xff5b52))
  } else {
    // a modern house
    p.box(at, 24, 26, 10, day ? hex(0xf6f4f2) : hex(0xd8cce0))
    p.box(at - 1, 22, 29, 2, hex(0xffffff))
    p.box(at + 8, 14, 14, 8, day ? hex(0xdfe5ec) : hex(0xb8acc8))
    p.box(at + 6, 12, 19, 2, hex(0xffffff))
    for (const [wx, wy] of [[4, 26], [11, 26], [11, 16], [17, 16]]) p.box(at + wx, wy, 5, 5, day ? hex(0x7fd4f6) : hex(0xffd982))
    p.box(at + 20, 27, 4, 7, hex(0x3a3148))
  }
  p.to(el)
}
