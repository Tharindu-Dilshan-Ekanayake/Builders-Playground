/**
 * The valley: the build ground of every new map (the user, 2026-12-24: "the map is only a ground; make it
 * a beautiful small map, like the ones in Minecraft"). The same square as the flat ground (ground.ts:
 * 160 x 160 past the lobby's gate, all of it free to change), with land on it:
 *
 *      z = GROUND_Z0  +------------------------------------+
 *                     |  snowy mountain        spruce hills |
 *                     |   (crystal cave)                    |
 *                     |      waterfall  river               |
 *                     |  glade ~~~~~~~~~~~~~~~~~~~   lake   |
 *                     |                           (island)  |
 *                     |  maples                             |
 *                     |        open meadow       birches    |
 *      z = GROUND_Z1  +---------------[gate]----------------+
 *
 * Only nature: nothing on it is built (the user, the same day: "why are there buildings made already? not
 * like that"). No houses, bridges, paths or lamps here: those are the players' to make. And only trees grow
 * on it (the user, the same day: "grass lowers the performance, take the grass, flowers and plants out"): no
 * short grass, flowers, ferns, mushrooms or reeds.
 *
 * One land for every map: the lobby and the ground are made on the page before a room is joined
 * (client/src/ui/index.ts openLocalLobby), so nothing here depends on a seed. The meadow past the gate is
 * flat at GROUND_Y: the place to build, and what teleports and the lobby's boards rely on. The glade by the
 * mountain is a second flat place.
 *
 * Planned once, the first time a chunk of it is made (planValley: the height of every column, then the list
 * of everything that stands on it by chunk); a chunk then only copies its own part. Water is in its settled
 * shape (sim/water.ts): it never moves until somebody changes something beside it.
 */
import { B } from './content/ids.ts'
import { WOODS } from './content/index.ts'
import { CHUNK } from './constants.ts'
import { GROUND_SIZE, GROUND_X0, GROUND_Y, GROUND_Z0, GROUND_Z1 } from './ground.ts'
import { perlin } from './noise.ts'
import { hash3, rng } from './random.ts'
import { buildTree } from './trees.ts'

/** the land's columns: the ground and its border, one block wide (the border is land too, it cannot be changed) */
const X0 = GROUND_X0 - 1
const Z0 = GROUND_Z0 - 1
const X1 = GROUND_X0 + GROUND_SIZE
const Z1 = GROUND_Z1
const SIDE = GROUND_SIZE + 2
const at = (x: number, z: number) => (z - Z0) * SIDE + (x - X0)
const inLand = (x: number, z: number) => x >= X0 && x <= X1 && z >= Z0 && z <= Z1

const PLAIN = GROUND_Y
/** the top water block of the lake and the river (the shore's grass is one higher) */
const WATER_Y = PLAIN - 1
const SEED = 20261224

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
/** 0 at a, 1 at b, eased (a may be the larger one) */
const ease = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** smooth noise, about -1 .. 1, over `size` blocks */
const wave = (x: number, z: number, size: number, salt: number) => perlin(x / size + salt, salt * 1.37, z / size - salt)

type Line = [number, number][]
const lineDistance = (x: number, z: number, line: Line) => {
  let best = Infinity
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1]
    const [bx, bz] = line[i]
    const vx = bx - ax
    const vz = bz - az
    const t = clamp01(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz))
    best = Math.min(best, Math.hypot(ax + vx * t - x, az + vz * t - z))
  }
  return best
}

// ------------------------------------------------------------ where things are

const MEADOW = { x: 0, z: -38, rx: 46, rz: 28 }
/** a flat clearing by the mountain: nothing tall grows in it */
const GLADE = { x: -46, z: -82, y: PLAIN + 1, r: 19 }
const LAKE = { x: 42, z: -77, rx: 26, rz: 20 }
const ISLAND = { x: 47, z: -81, r: 6.5 }
/** the waterfall: three wide (FALL.x - 1 .. + 1), over a rock face looking south at z = FALL.z, from FALL.top */
const FALL = { x: -20, z: -128, top: PLAIN + 14 }
const POOL = { x: -20, z: -121, r: 6 }
/** the pool's stream, past the glade into the lake */
const RIVER: Line = [[-20, -121], [-15, -113], [-5, -110], [9, -110], [18, -103], [23, -92], [30, -84]]
/** a way into the mountain, and the crystal cave at its end: [x, y, z, across, up] */
const CAVE: [number, number, number, number, number][] = []
{
  const way: [number, number, number][] = [[-35, PLAIN + 3, -111], [-36, PLAIN + 3, -120], [-41, PLAIN + 3, -128], [-40, PLAIN + 2, -138], [-37, PLAIN + 3, -147]]
  for (let i = 1; i < way.length; i++)
    for (let k = 0; k < 8; k++) {
      const t = k / 8
      CAVE.push([mix(way[i - 1][0], way[i][0], t), mix(way[i - 1][1], way[i][1], t), mix(way[i - 1][2], way[i][2], t), 2.3, 2.3])
    }
  CAVE.push([-37, PLAIN + 5, -149, 8.5, 6])
}

// ------------------------------------------------------------ the land

/** how high the hills of the spruce wood are here (0 .. 1) */
const woods = (x: number, z: number) => clamp01(1 - Math.hypot((x - 46) / 48, (z + 152) / 38))

/** the land at (x, z) with no water in it: the height of its top block, not rounded */
const landHeight = (x: number, z: number) => {
  // rolling land, and hills along the west, north and east edges (they hide where the map ends)
  let h = PLAIN + 1.2 + 1.3 * wave(x, z, 32, 3.1)
  const edge = Math.min(x - X0, X1 - x, z - Z0)
  h += ease(24, 2, edge) * (6 + 3.5 * wave(x, z, 26, 7.7)) * mix(0.45, 1, ease(-20, -56, z))
  // the mountain, and the hills of the spruce wood
  const m = clamp01(1 - Math.hypot((x + 42) / 43, (z + 151) / 40))
  h += 43 * m ** 1.35 * (1 + 0.24 * wave(x, z, 11, 1.3))
  h += 13 * woods(x, z) ** 1.1 * (1 + 0.2 * wave(x, z, 20, 5.9))
  // the open meadow: flat
  h = mix(PLAIN, h, ease(0.84, 1.3, Math.hypot((x - MEADOW.x) / MEADOW.rx, (z - MEADOW.z) / MEADOW.rz)))
  h = mix(GLADE.y, h, ease(24, 36, Math.hypot(x - GLADE.x, z - GLADE.z)))
  // the spur the waterfall comes over: a rock face to the south, its stream's banks on top
  if (z <= FALL.z) {
    const off = Math.abs(x - FALL.x)
    const spur = FALL.top + 2.4 - Math.max(0, off - 4) * 1.5 + 1.4 * wave(x, z, 5, 9.4) - Math.max(0, FALL.z - 12 - z) * 0.5
    h = Math.max(h, spur, off <= 3 && z >= FALL.z - 9 ? FALL.top + 1 : 0)
  }
  return h
}

/** 0 in the middle of the lake, 1 on its shore, more past it */
const lakeAt = (x: number, z: number) => Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) + 0.13 * wave(x, z, 12, 2.2)
/** blocks from the river's (and the pool's) edge: under 0 is in the water */
const riverAt = (x: number, z: number) =>
  Math.min(lineDistance(x, z, RIVER) - 3.1 - 0.7 * wave(x, z, 9, 4.4), Math.hypot(x - POOL.x, z - POOL.z) - POOL.r)

/** kinds of top a column can have */
const GRASS = 0
const SAND = 1
const ROCK = 2
const SNOW = 3
const GRAVEL = 4
const CLAY = 5

type Plan = {
  /** each column's top solid block, its kind of top, the top water block over it (0: dry) */
  height: Int16Array
  top: Uint8Array
  water: Uint8Array
  /** everything standing on the land, by chunk: x, y, z, id each, in the order it was put (SOFT: only into air) */
  things: Map<number, number[]>
}
const SOFT = 1 << 14
const chunkId = (cx: number, cz: number) => (cx + 512) * 1024 + (cz + 512)

const planLand = (p: Plan) => {
  for (let z = Z0; z <= Z1; z++)
    for (let x = X0; x <= X1; x++) {
      const i = at(x, z)
      let h = landHeight(x, z)
      let kind = GRASS
      let water = 0
      const lake = lakeAt(x, z)
      // (the pool reaches right up to the falling water)
      const river = z === FALL.z + 1 && Math.abs(x - FALL.x) <= 2 ? -1 : z >= FALL.z + 1 || Math.abs(x - POOL.x) > 9 ? riverAt(x, z) : 99
      // the land comes down to the water: a beach round the lake, low banks along the river
      h = mix(PLAIN, h, ease(1.06, 1.6, lake))
      h = mix(PLAIN, h, ease(1, 9, river))
      const isle = Math.hypot(x - ISLAND.x, z - ISLAND.z)
      if (lake < 1 && isle < ISLAND.r) {
        h = PLAIN + (isle < 2.5 ? 1 : 0)
        kind = isle > ISLAND.r - 1.6 ? SAND : GRASS
      } else if (lake < 1 || river < 0) {
        const deep = Math.max(lake < 1 ? 1 + 6 * (1 - lake) ** 0.75 * ease(ISLAND.r - 1, ISLAND.r + 4, isle) : 0, river < 0 ? 1 + Math.min(2, -river) : 0)
        h = WATER_Y - Math.max(1, Math.round(deep))
        water = WATER_Y
        const n = wave(x, z, 6, 8.1)
        kind = n > 0.28 ? CLAY : n < -0.25 ? GRAVEL : SAND
      } else if (lake < 1.13) kind = SAND
      else if (river < 1.1 && wave(x, z, 5, 6.6) > 0.05) kind = GRAVEL
      p.height[i] = Math.max(4, Math.round(h))
      p.top[i] = kind
      p.water[i] = water
    }
  // the stream on top of the rock face, and the rock under and beside the falling water
  for (let z = FALL.z - 8; z <= FALL.z; z++)
    for (let x = FALL.x - 1; x <= FALL.x + 1; x++) {
      const i = at(x, z)
      p.height[i] = z === FALL.z ? WATER_Y - 2 : FALL.top - 1
      p.top[i] = GRAVEL
      p.water[i] = z === FALL.z ? 0 : FALL.top
    }
  // bare rock where it is steep, snow on the heights
  for (let z = Z0; z <= Z1; z++)
    for (let x = X0; x <= X1; x++) {
      const i = at(x, z)
      if (p.top[i] !== GRASS || p.water[i]) continue
      const h = p.height[i]
      let steep = 0
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (inLand(x + dx, z + dz)) steep = Math.max(steep, h - p.height[at(x + dx, z + dz)])
      const n = 3 * wave(x, z, 8, 11.5)
      if (h > PLAIN + 27 + n && steep < 5) p.top[i] = SNOW
      else if (steep >= 3 || (h > PLAIN + 17 + n && steep >= 1) || h > PLAIN + 21 + n) p.top[i] = ROCK
    }
}

// ------------------------------------------------------------ what stands on it

const wood = (name: string) => WOODS.find(w => w.id === name)!

/** the plan's things */
class Builder {
  private p: Plan
  constructor(p: Plan) {
    this.p = p
  }
  /** put a block; soft: only where nothing is yet (leaves) */
  put(x: number, y: number, z: number, block: number, soft = false) {
    if (!inLand(x, z)) return
    const key = chunkId(Math.floor(x / CHUNK), Math.floor(z / CHUNK))
    let list = this.p.things.get(key)
    if (!list) this.p.things.set(key, (list = []))
    list.push(x, y, z, soft ? block | SOFT : block)
  }
  height(x: number, z: number) {
    return inLand(x, z) ? this.p.height[at(x, z)] : 0
  }
  kind(x: number, z: number) {
    return inLand(x, z) ? this.p.top[at(x, z)] : -1
  }
  wet(x: number, z: number) {
    return inLand(x, z) && this.p.water[at(x, z)] > 0
  }
}

const planThings = (p: Plan) => {
  const b = new Builder(p)
  // ---- the crystal cave: glowing stone growing out of its floor and down from its roof, ore round it, a
  // glow now and then on the way there (its hollow is cut out as the land is made)
  {
    const y = PLAIN + 1
    for (const [x, z, h] of [[-42, -151, 3], [-41, -152, 1], [-33, -153, 4], [-32, -152, 2], [-31, -147, 1], [-43, -146, 2], [-37, -155, 2]])
      for (let k = -1; k < h; k++) b.put(x, y + k, z, k === h - 1 ? B.glowcap : k < 1 ? B.glimmer_ore : B.jade_ore)
    const ores = [[-40, -153, B.diamond_ore], [-34, -154, B.ruby_ore], [-31, -150, B.gold_ore], [-43, -149, B.jade_ore], [-38, -156, B.azurite_ore], [-32, -145, B.glimmer_ore], [-36, -155, B.ruby_ore], [-42, -153, B.azurite_ore], [-30, -148, B.diamond_ore]]
    for (const [x, z, ore] of ores) b.put(x, y, z, ore)
    for (const [x, py, z] of [[-34, PLAIN + 1, -115], [-38, PLAIN + 1, -125], [-42, PLAIN, -133]]) b.put(x, py, z, B.glowcap)
  }

  // ---- trees: each part of the land its own kinds, further apart in the open
  const r = rng(SEED)
  const trunks: [number, number, number][] = []
  const plant = (kind: string, x: number, z: number, gap: number, extra = 0) => {
    if (x < X0 + 5 || x > X1 - 5 || z < Z0 + 5 || z > Z1 - 5) return false
    if (b.kind(x, z) !== GRASS) return false
    if (Math.hypot(x - GLADE.x, z - GLADE.z) < GLADE.r || Math.hypot(x - CAVE[0][0], z - CAVE[0][2] - 4) < 5) return false
    for (const [tx, tz, tg] of trunks) if (Math.hypot(tx - x, tz - z) < Math.max(gap, tg)) return false
    // (clear of water all round, and not on a cliff)
    for (let dz = -2; dz <= 2; dz++)
      for (let dx = -2; dx <= 2; dx++) {
        if (Math.abs(b.height(x + dx, z + dz) - b.height(x, z)) > 3) return false
        if (Math.abs(dx) < 2 && Math.abs(dz) < 2 && b.wet(x + dx, z + dz)) return false
      }
    const w = wood(kind)
    const [lo, hi] = w.height
    const y = b.height(x, z)
    b.put(x, y, z, B.dirt)
    buildTree(w, x, y + 1, z, lo + Math.floor(r() * (hi - lo + 1)) + extra, Math.floor(r() * 1e9), (tx, ty, tz, block, over) => b.put(tx, ty, tz, block, !over))
    trunks.push([x, z, gap])
    return true
  }
  // on the island, by the shore, the big oaks of the meadow's edge: set places
  plant('jacaranda', ISLAND.x, ISLAND.z, 3)
  for (const [x, z] of [[16, -84], [27, -59], [60, -60], [14, -77], [66, -92]]) plant('willow', x, z, 5)
  for (const [x, z] of [[-24, -49], [30, -50], [-30, -30], [40, -30], [-12, -74], [-18, -84]]) plant('oak', x, z, 5, 1)
  for (const [x, z] of [[20, -124], [63, -136], [36, -160], [68, -160]]) plant('redwood', x, z, 6)
  // the rest: many tries, each taken by its part of the land
  for (let k = 0; k < 2600; k++) {
    const x = X0 + Math.floor(r() * SIDE)
    const z = Z0 + Math.floor(r() * SIDE)
    const n = wave(x, z, 20, 15.2)
    if (Math.hypot((x - MEADOW.x) / MEADOW.rx, (z - MEADOW.z) / MEADOW.rz) < 1.02) continue
    const h = b.height(x, z)
    if (woods(x, z) > 0.12) plant('spruce', x, z, 6.8)
    else if (x < -28 && z > -62) plant('maple', x, z, 8.5)
    else if (x > 28 && z > -64) plant(n > 0.1 ? 'oak' : 'birch', x, z, 8.5)
    else if (z < -112 && x < 8) plant('spruce', x, z, h > PLAIN + 9 ? 8.5 : 10)
    else if (n > -0.1) plant(n > 0.25 ? 'birch' : 'oak', x, z, 11.5)
  }
}

let plan: Plan | null = null
const planValley = () => {
  if (plan) return plan
  const p: Plan = { height: new Int16Array(SIDE * SIDE), top: new Uint8Array(SIDE * SIDE), water: new Uint8Array(SIDE * SIDE), things: new Map() }
  planLand(p)
  planThings(p)
  return (plan = p)
}

// ------------------------------------------------------------ a chunk of it

const TOPS = [B.grass_block, B.sand, B.stone, B.snow_block, B.gravel, B.clay]
/** a vein every so often in the rock: which ore, how many a chunk, up to which height */
const VEINS: [number, number, number][] = [[B.coal_ore, 5, 60], [B.iron_ore, 4, 40], [B.copper_ore, 3, 44], [B.gold_ore, 2, 20], [B.ruby_ore, 1, 18], [B.diamond_ore, 1, 14]]
const FALLING = B.water_flow + 7

/** the land of chunk (cx, cz) into `out` (index = y << 8 | z << 4 | x): what lies on the ground and its border */
export const valleyChunk = (cx: number, cz: number, out: Uint16Array, index: (x: number, y: number, z: number) => number) => {
  const p = planValley()
  const ox = cx * CHUNK
  const oz = cz * CHUNK
  if (ox > X1 || ox + CHUNK <= X0 || oz > Z1 || oz + CHUNK <= Z0) return
  for (let lz = 0; lz < CHUNK; lz++)
    for (let lx = 0; lx < CHUNK; lx++) {
      const x = ox + lx
      const z = oz + lz
      if (!inLand(x, z)) continue
      const i = at(x, z)
      const h = p.height[i]
      const kind = p.top[i]
      out[index(lx, 0, lz)] = B.bedrock
      const under = kind === ROCK ? B.stone : kind === SNOW ? B.stone : kind === SAND ? B.sand : kind === GRAVEL || kind === CLAY ? B.gravel : B.dirt
      for (let y = 1; y < h - 3; y++) out[index(lx, y, lz)] = B.stone
      for (let y = Math.max(1, h - 3); y < h; y++) out[index(lx, y, lz)] = under
      out[index(lx, h, lz)] = TOPS[kind]
      for (let y = h + 1; y <= p.water[i]; y++) out[index(lx, y, lz)] = B.water
      // the waterfall: running over the lip, then down into the pool (its settled shape: sim/water.ts)
      if (z === FALL.z && Math.abs(x - FALL.x) <= 1) {
        for (let y = h + 1; y < FALL.top; y++) out[index(lx, y, lz)] = FALLING
        out[index(lx, FALL.top, lz)] = B.water_flow + 6
      }
    }
  // ore, a few blocks a vein (inside the chunk: nothing depends on which chunk is made first)
  const r = rng(hash3(SEED, cx, cz, 8))
  for (const [ore, veins, top] of VEINS)
    for (let v = 0; v < veins; v++) {
      const vx = 1 + Math.floor(r() * 13)
      const vy = 2 + Math.floor(r() * (top - 2))
      const vz = 1 + Math.floor(r() * 13)
      for (let k = 0; k < 6; k++) {
        const q = index(vx + Math.floor(r() * 2), vy + Math.floor(r() * 2), vz + Math.floor(r() * 2))
        if (out[q] === B.stone) out[q] = ore
      }
    }
  // the way into the mountain and the cave at its end
  for (const [px, py, pz, across, up] of CAVE) {
    if (px + across < ox || px - across > ox + 15 || pz + across < oz || pz - across > oz + 15) continue
    for (let z = Math.max(oz, Math.ceil(pz - across)); z <= Math.min(oz + 15, pz + across); z++)
      for (let x = Math.max(ox, Math.ceil(px - across)); x <= Math.min(ox + 15, px + across); x++)
        for (let y = Math.max(PLAIN + 1, Math.ceil(py - up)); y <= py + up; y++) {
          const d = ((x - px) / across) ** 2 + ((y - py) / up) ** 2 + ((z - pz) / across) ** 2
          if (d <= 1) out[index(x - ox, y, z - oz)] = B.air
        }
  }
  // the trees and the cave's crystals
  const things = p.things.get(chunkId(cx, cz))
  if (!things) return
  for (let k = 0; k < things.length; k += 4) {
    const q = index(things[k] - ox, things[k + 1], things[k + 2] - oz)
    const block = things[k + 3]
    if (!(block & SOFT)) out[q] = block
    else if (out[q] === B.air) out[q] = block & (SOFT - 1)
  }
}
